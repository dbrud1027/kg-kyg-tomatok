/**
 * 벤치마크 전용 심사: (1) 샘플 간 일관성 (2) 튜닝 제안
 * 품질 점수는 런타임과 같은 독립 심사(reviewImage, 절대 루브릭)를 그대로 씁니다.
 */
import type { AiClient } from '../src/ai/openaiClient';
import type { AiConfig } from '../src/ai/config';
import { toDataUrl } from '../src/ai/imageUtil';

type Content = Array<{ type: 'input_text'; text: string } | { type: 'input_image'; image_url: string; detail: 'high' | 'low' }>;

const core = { type: 'integer', minimum: 0, maximum: 100 } as const;

const CONSISTENCY_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['consistency', 'subject', 'style', 'palette', 'notes'],
  properties: {
    consistency: core,
    subject: core,
    style: core,
    palette: core,
    notes: { type: 'string' },
  },
} as const;

export interface ConsistencyResult {
  consistency: number;
  subject: number;
  style: number;
  palette: number;
  notes: string;
}

/** 같은 프롬프트로 만든 K장의 결과가 한 작가의 시리즈처럼 일관적인지 평가 */
export async function rateConsistency(
  client: AiClient,
  cfg: Pick<AiConfig, 'judgeModel'>,
  args: { prompt: string; images: Buffer[] },
): Promise<ConsistencyResult> {
  const content: Content = [
    {
      type: 'input_text',
      text: `These ${args.images.length} images were generated independently from the same request: """${args.prompt}"""
Rate how consistent they are with each other (not their absolute quality):
- subject: same subject identity/design/attributes across images (for a character: same face, proportions, colors, outfit).
- style: same medium, rendering and level of finish.
- palette: same color palette and lighting mood.
- consistency: overall 0–100. Calibration: 90 = reads like one professional artist's coherent series (fixed style/character reference); 75 = clearly the same brief but noticeably different interpretations; 50 = inconsistent.`,
    },
    ...args.images.map((img) => ({ type: 'input_image' as const, image_url: toDataUrl(img), detail: 'low' as const })),
  ];
  const res = await client.createResponse({
    model: cfg.judgeModel,
    instructions: 'You are a strict art director auditing visual consistency of an image series. Be calibrated and do not inflate scores.',
    input: [{ role: 'user', content }],
    reasoning: { effort: 'low' },
    text: { format: { type: 'json_schema', name: 'consistency_review', schema: CONSISTENCY_SCHEMA as unknown as Record<string, unknown>, strict: true } },
  });
  return JSON.parse(res.output_text) as ConsistencyResult;
}

/** 반복 이슈를 모아 프리셋/템플릿 수정안을 제안 */
export async function suggestTuning(
  client: AiClient,
  cfg: Pick<AiConfig, 'chatModel'>,
  digest: string,
  currentPresets: string,
): Promise<string> {
  const res = await client.createResponse({
    model: cfg.chatModel,
    instructions: `You are a prompt engineer tuning an image-generation harness so that its outputs score ≥ 90 for quality (absolute, calibrated rubric) and ≥ 90 for consistency.
Given benchmark results and the current style presets / quality direction, propose CONCRETE edits in Korean markdown:
1) 반복 이슈 Top 5 (근거 케이스 id 포함)
2) STYLE_PRESETS 수정안 (프리셋 id별 before → after 문장)
3) QUALITY_DIRECTION / PLANNER_INSTRUCTIONS 수정안
4) 파라미터 제안 (IMAGE_QUALITY, IMAGE_CANDIDATES, IMAGE_MAX_ATTEMPTS, IMAGE_QUALITY_THRESHOLD, complexity)
5) 다음 벤치마크에서 확인할 가설
Keep it actionable; do not invent results not present in the data.`,
    input: [{ role: 'user', content: `## Benchmark digest\n${digest}\n\n## Current presets & direction\n${currentPresets}` }],
    reasoning: { effort: 'medium' },
  });
  return res.output_text;
}
