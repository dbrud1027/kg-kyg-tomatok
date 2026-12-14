/**
 * 비전 심사관 — 생성 결과를 루브릭으로 채점합니다.
 * 보정 기준: 90 = 흠 없는 전문가 쇼케이스, 75 = 좋은 스톡 이미지, 60 = 눈에 띄는 결함.
 */
import type { AiClient } from './openaiClient';
import type { AiConfig } from './config';
import type { ImageMode, ImageSpec } from './imagePrompt';
import { toDataUrl } from './imageUtil';

export interface ReviewScores {
  adherence: number;
  aesthetics: number;
  technical: number;
  composition: number;
  text_accuracy: number | null;
  preservation: number | null;
}

export interface ImageReview {
  scores: ReviewScores;
  overall: number;
  issues: string[];
  fix_instructions: string;
}

export const SCORE_WEIGHTS: Record<keyof ReviewScores, number> = {
  adherence: 0.3,
  aesthetics: 0.25,
  technical: 0.2,
  composition: 0.15,
  text_accuracy: 0.1,
  preservation: 0.1,
};

/** 가중 평균. null 항목은 제외하고 남은 가중치로 재정규화합니다. */
export function computeOverall(scores: ReviewScores): number {
  let sum = 0;
  let weight = 0;
  for (const key of Object.keys(SCORE_WEIGHTS) as (keyof ReviewScores)[]) {
    const v = scores[key];
    if (v === null || v === undefined || !Number.isFinite(v)) continue;
    const clamped = Math.max(0, Math.min(100, v));
    sum += clamped * SCORE_WEIGHTS[key];
    weight += SCORE_WEIGHTS[key];
  }
  if (weight === 0) return 0;
  return Math.round((sum / weight) * 10) / 10;
}

const scoreInt = { type: 'integer', minimum: 0, maximum: 100 } as const;
const nullableScore = { type: ['integer', 'null'], minimum: 0, maximum: 100 } as const;

export const REVIEW_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['scores', 'issues', 'fix_instructions'],
  properties: {
    scores: {
      type: 'object',
      additionalProperties: false,
      required: ['adherence', 'aesthetics', 'technical', 'composition', 'text_accuracy', 'preservation'],
      properties: {
        adherence: scoreInt,
        aesthetics: scoreInt,
        technical: scoreInt,
        composition: scoreInt,
        text_accuracy: nullableScore,
        preservation: nullableScore,
      },
    },
    issues: { type: 'array', items: { type: 'string' } },
    fix_instructions: { type: 'string' },
  },
} as const;

export const JUDGE_CALIBRATION = `Score each criterion 0–100 using this calibration:
- 95–100: flawless, would be featured in a top art-director showcase.
- 90: professional showcase quality — striking, polished, no visible flaws.
- 80: very good commercial quality, minor weaknesses a professional would notice.
- 75: good stock-image quality; competent but generic.
- 60: noticeable flaws (anatomy, artifacts, muddy lighting, wrong details).
- 40 or below: major failures or the request is not fulfilled.
Be strict and consistent; do not inflate scores.`;

export const JUDGE_INSTRUCTIONS = `You are a strict senior art director reviewing an AI-generated image.
${JUDGE_CALIBRATION}

Criteria:
- adherence: does the image contain everything the client asked for (subject, count, attributes, style, mood) and nothing contradicting it?
- aesthetics: lighting quality, color harmony, mood, artistic appeal compared to professional showcase work.
- technical: anatomy/hands/faces, perspective, artifacts, sharpness, rendering coherence.
- composition: focal point, balance, framing, depth, readability.
- text_accuracy: ONLY if text was requested — exact spelling/legibility of the requested text (Korean must be correct Hangul). Otherwise null.
- preservation: ONLY for edits — how well everything that should stay unchanged (identity, composition, background, lighting) was preserved versus the ORIGINAL image. Otherwise null.

issues: short concrete problems (max 6). fix_instructions: concrete art-direction changes for the next attempt (English, max 3 sentences). If no issues, return [] and "".`;

export interface ReviewRequest {
  image: Buffer;
  userPrompt: string;
  mode: ImageMode;
  spec?: ImageSpec | null;
  /** 수정 모드 원본 */
  source?: Buffer;
  safetyId?: string;
}

export async function reviewImage(client: AiClient, cfg: Pick<AiConfig, 'judgeModel'>, req: ReviewRequest): Promise<ImageReview> {
  const expectsText = (req.spec?.text_in_image.length ?? 0) > 0;
  const brief = [
    `Mode: ${req.mode}`,
    `Client request (verbatim): """${req.userPrompt}"""`,
    req.spec ? `Art-direction intent: ${req.spec.intent_summary}` : '',
    expectsText ? `Text that must appear exactly: ${req.spec!.text_in_image.map((t) => `“${t}”`).join(', ')}` : 'No text was requested (text_accuracy must be null).',
    req.mode === 'edit'
      ? `Must preserve: ${(req.spec?.preserve ?? []).join('; ') || 'everything not mentioned in the request'}. The FIRST image is the ORIGINAL, the SECOND is the EDITED result.`
      : 'This is a generation (preservation must be null). The image below is the result.',
  ]
    .filter(Boolean)
    .join('\n');

  const content: Array<{ type: 'input_text'; text: string } | { type: 'input_image'; image_url: string; detail: 'high' | 'low' }> = [
    { type: 'input_text', text: brief },
  ];
  if (req.mode === 'edit' && req.source) {
    content.push({ type: 'input_image', image_url: toDataUrl(req.source), detail: 'low' });
  }
  content.push({ type: 'input_image', image_url: toDataUrl(req.image), detail: 'high' });

  const res = await client.createResponse({
    model: cfg.judgeModel,
    instructions: JUDGE_INSTRUCTIONS,
    input: [{ role: 'user', content }],
    reasoning: { effort: 'low' },
    text: { format: { type: 'json_schema', name: 'image_review', schema: REVIEW_SCHEMA as unknown as Record<string, unknown>, strict: true } },
    ...(req.safetyId ? { safety_identifier: req.safetyId } : {}),
  });
  return parseReview(res.output_text, { expectsText, isEdit: req.mode === 'edit' });
}

export function parseReview(text: string, ctx: { expectsText: boolean; isEdit: boolean }): ImageReview {
  const raw = JSON.parse(text) as { scores?: Partial<ReviewScores>; issues?: unknown; fix_instructions?: unknown };
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 0);
  const nn = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : null);
  const s = raw.scores ?? {};
  const scores: ReviewScores = {
    adherence: n(s.adherence),
    aesthetics: n(s.aesthetics),
    technical: n(s.technical),
    composition: n(s.composition),
    text_accuracy: ctx.expectsText ? nn(s.text_accuracy) : null,
    preservation: ctx.isEdit ? nn(s.preservation) : null,
  };
  return {
    scores,
    overall: computeOverall(scores),
    issues: Array.isArray(raw.issues) ? raw.issues.filter((x): x is string => typeof x === 'string').slice(0, 6) : [],
    fix_instructions: typeof raw.fix_instructions === 'string' ? raw.fix_instructions : '',
  };
}
