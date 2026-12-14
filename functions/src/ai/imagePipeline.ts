/**
 * 이미지 하네스(런타임 품질 게이트)
 *   plan → render → generate(n) → review → (기준 미달 시) refine → regenerate … → 최고점 반환
 */
import { toFile } from 'openai';
import type { AiClient, ImageEditParams, ImageGenerateParams, ImagesResponse } from './openaiClient';
import { describeApiError } from './openaiClient';
import type { AiConfig } from './config';
import {
  type Aspect,
  type ImageMode,
  type ImageSpec,
  type StyleId,
  aspectForDimensions,
  fallbackPrompt,
  planImageSpec,
  renderPrompt,
  sizeFor,
} from './imagePrompt';
import { type ImageReview, reviewImage } from './imageJudge';
import { detectMime, extensionFor, imageSize } from './imageUtil';

export type PipelineStage = 'planning' | 'generating' | 'reviewing' | 'refining' | 'saving';

export interface PipelineInput {
  mode: ImageMode;
  prompt: string;
  style: StyleId;
  aspect: Aspect;
  sourceImage?: Buffer;
  mask?: Buffer;
  /** 프롬프트 자동 설계(기본 true) */
  enhance?: boolean;
  /** 품질 게이트 사용(기본 true). false면 1회 생성 후 심사도 생략 */
  gate?: boolean;
  /** 심사는 하되 재시도는 하지 않음(벤치마크 비교용) */
  reviewOnly?: boolean;
  safetyId?: string;
  onStage?: (stage: PipelineStage, attempt: number) => void;
}

export interface AttemptRecord {
  attempt: number;
  prompt: string;
  score: number | null;
  issues: string[];
}

export interface PipelineResult {
  image: Buffer;
  w: number;
  h: number;
  finalPrompt: string;
  spec: ImageSpec | null;
  size: string;
  style: StyleId;
  model: string;
  score: number | null;
  review: ImageReview | null;
  attempts: number;
  history: AttemptRecord[];
}

type PipelineConfig = Pick<
  AiConfig,
  'chatModel' | 'imageModel' | 'judgeModel' | 'imageQuality' | 'maxAttempts' | 'threshold' | 'candidates' | 'inputFidelity'
>;

interface Candidate {
  image: Buffer;
  prompt: string;
  spec: ImageSpec | null;
  review: ImageReview | null;
  attempt: number;
}

/** 일부 모델이 지원하지 않는 선택 파라미터 — 400 오류 시 제거하고 재시도 */
const OPTIONAL_PARAMS = ['complexity', 'input_fidelity', 'safety_identifier', 'moderation'] as const;

export async function callWithParamFallback<P extends object>(
  fn: (params: P) => Promise<ImagesResponse>,
  params: P,
): Promise<ImagesResponse> {
  let current: Record<string, unknown> = { ...(params as Record<string, unknown>) };
  for (let i = 0; i <= OPTIONAL_PARAMS.length; i++) {
    try {
      return await fn(current as P);
    } catch (err) {
      const { status, message } = describeApiError(err);
      const offending = OPTIONAL_PARAMS.find((p) => p in current && message.includes(p));
      if (status === 400 && offending) {
        const { [offending]: _removed, ...rest } = current;
        current = rest;
        continue;
      }
      throw err;
    }
  }
  return fn(current as P);
}

function decodeImages(res: ImagesResponse): Buffer[] {
  const out: Buffer[] = [];
  for (const d of res.data ?? []) {
    if (d.b64_json) out.push(Buffer.from(d.b64_json, 'base64'));
  }
  if (out.length === 0) throw new Error('이미지 모델이 결과를 반환하지 않았습니다.');
  return out;
}

export async function runImagePipeline(client: AiClient, cfg: PipelineConfig, input: PipelineInput): Promise<PipelineResult> {
  const enhance = input.enhance !== false;
  const gate = input.gate !== false;
  const stage = (s: PipelineStage, a: number) => input.onStage?.(s, a);

  if (input.mode === 'edit' && !input.sourceImage) throw new Error('수정 모드에는 원본 이미지가 필요합니다.');

  // 수정 모드는 원본 비율을 유지
  let aspect = input.aspect;
  if (input.mode === 'edit' && input.sourceImage) {
    const dims = imageSize(input.sourceImage);
    if (dims) aspect = aspectForDimensions(dims.w, dims.h);
  }
  const size = sizeFor(aspect);

  // 1) PLAN
  let attempt = 1;
  stage('planning', attempt);
  let spec: ImageSpec | null = null;
  if (enhance) {
    try {
      spec = await planImageSpec(client, cfg, {
        userPrompt: input.prompt,
        mode: input.mode,
        style: input.style,
        aspect,
        hasMask: !!input.mask,
        sourceImage: input.mode === 'edit' ? input.sourceImage : undefined,
        safetyId: input.safetyId,
      });
    } catch {
      spec = null; // 플래너 실패는 치명적이지 않음 → 템플릿으로 진행
    }
  }
  let prompt = spec
    ? renderPrompt(spec, input.style, input.mode, { userPrompt: input.prompt, aspect })
    : fallbackPrompt(input.prompt, input.style, input.mode, aspect);

  const history: AttemptRecord[] = [];
  let best: Candidate | null = null;
  const maxAttempts = gate && !input.reviewOnly ? Math.max(1, cfg.maxAttempts) : 1;

  for (;;) {
    // 2) GENERATE
    stage('generating', attempt);
    const images = await generateOnce(client, cfg, input, prompt, size, spec);

    // 3) REVIEW
    const candidates: Candidate[] = [];
    if (gate) {
      stage('reviewing', attempt);
      const reviews = await Promise.all(
        images.map((img) =>
          reviewImage(client, cfg, {
            image: img,
            userPrompt: input.prompt,
            mode: input.mode,
            spec,
            source: input.sourceImage,
            safetyId: input.safetyId,
          }).catch(() => null),
        ),
      );
      images.forEach((img, i) => candidates.push({ image: img, prompt, spec, review: reviews[i], attempt }));
    } else {
      images.forEach((img) => candidates.push({ image: img, prompt, spec, review: null, attempt }));
    }

    const attemptBest = pickBest(candidates);
    history.push({
      attempt,
      prompt,
      score: attemptBest.review?.overall ?? null,
      issues: attemptBest.review?.issues ?? [],
    });
    best = best ? pickBest([best, attemptBest]) : attemptBest;

    const score = attemptBest.review?.overall;
    const passed = score === undefined || score === null || score >= cfg.threshold;
    if (!gate || passed || attempt >= maxAttempts) break;

    // 4) REFINE
    attempt += 1;
    stage('refining', attempt);
    const issues = attemptBest.review?.issues ?? [];
    const fix = attemptBest.review?.fix_instructions ?? '';
    try {
      spec = await planImageSpec(client, cfg, {
        userPrompt: input.prompt,
        mode: input.mode,
        style: input.style,
        aspect,
        hasMask: !!input.mask,
        sourceImage: input.mode === 'edit' ? input.sourceImage : undefined,
        refine: { previousSpec: spec, issues, fixInstructions: fix },
        safetyId: input.safetyId,
      });
      prompt = renderPrompt(spec, input.style, input.mode, { userPrompt: input.prompt, aspect });
    } catch {
      // 재설계 실패 시 심사 피드백을 프롬프트에 직접 덧붙임
      if (fix || issues.length) {
        prompt = `${prompt}\nRevision notes (fix these): ${[fix, ...issues].filter(Boolean).join(' ')}`;
      }
    }
  }

  const finalBest = best!;
  const dims = imageSize(finalBest.image) ?? { w: Number(size.split('x')[0]), h: Number(size.split('x')[1]) };
  return {
    image: finalBest.image,
    w: dims.w,
    h: dims.h,
    finalPrompt: finalBest.prompt,
    spec: finalBest.spec,
    size,
    style: input.style,
    model: cfg.imageModel,
    score: finalBest.review?.overall ?? null,
    review: finalBest.review,
    attempts: attempt,
    history,
  };
}

/** 점수 최고 후보. 점수 없는 후보는 점수 있는 후보보다 뒤. 동점이면 먼저 생성된 것. */
export function pickBest<T extends { review: ImageReview | null }>(cands: T[]): T {
  let best = cands[0];
  for (const c of cands.slice(1)) {
    const a = best.review?.overall ?? -1;
    const b = c.review?.overall ?? -1;
    if (b > a) best = c;
  }
  return best;
}

async function generateOnce(
  client: AiClient,
  cfg: PipelineConfig,
  input: PipelineInput,
  prompt: string,
  size: string,
  spec: ImageSpec | null,
): Promise<Buffer[]> {
  const common = {
    model: cfg.imageModel,
    prompt,
    n: cfg.candidates,
    size,
    quality: cfg.imageQuality,
    output_format: 'png' as const,
    moderation: 'auto' as const,
    ...(spec?.complexity ? { complexity: spec.complexity } : {}),
    ...(input.safetyId ? { safety_identifier: input.safetyId } : {}),
  };

  if (input.mode === 'generate') {
    const params: ImageGenerateParams = common;
    return decodeImages(await callWithParamFallback((p) => client.generateImage(p), params));
  }

  const src = input.sourceImage!;
  const mime = detectMime(src) ?? 'image/png';
  const image = await toFile(src, `source.${extensionFor(mime)}`, { type: mime });
  const params: ImageEditParams = {
    ...common,
    image,
    ...(input.mask ? { mask: await toFile(input.mask, 'mask.png', { type: 'image/png' }) } : {}),
    ...(cfg.inputFidelity ? { input_fidelity: cfg.inputFidelity } : {}),
  };
  return decodeImages(await callWithParamFallback((p) => client.editImage(p), params));
}
