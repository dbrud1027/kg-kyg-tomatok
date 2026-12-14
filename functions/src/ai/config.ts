/**
 * AI 설정 — 호출 시점에 지연 로딩합니다(모듈 로드 시 읽지 않음).
 * 모델·한도 값은 functions/.env (배포 시 런타임 환경변수로 업로드)에서,
 * OPENAI_API_KEY는 Secret Manager(로컬은 functions/.secret.local)에서 옵니다 — index.ts 의 defineSecret 참고.
 */

export type ImageQuality = 'low' | 'medium' | 'high' | 'xhigh' | 'max' | 'auto';
export type ReasoningEffortSetting = 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export interface AiConfig {
  apiKey: string;
  chatModel: string;
  imageModel: string;
  judgeModel: string;
  imageQuality: ImageQuality;
  /** 품질 게이트 최대 시도 횟수(최초 생성 포함). 1이면 재시도 없음 */
  maxAttempts: number;
  /** 품질 게이트 통과 기준(0~100) */
  threshold: number;
  /** 시도당 후보 이미지 수(n) */
  candidates: number;
  chatReasoningEffort: ReasoningEffortSetting;
  /** images.edit 의 input_fidelity. 비우면 파라미터를 보내지 않음(gpt-image-2 계열 권장) */
  inputFidelity: 'high' | 'low' | null;
  /** 사용자별 일일 사용 한도 (0 = 무제한) */
  dailyImageLimit: number;
  dailyChatLimit: number;
}

export class MissingApiKeyError extends Error {
  constructor() {
    super('OPENAI_API_KEY가 설정되지 않았습니다. 배포 환경은 scripts/set-openai-secret.ps1 로 Secret Manager에 올린 뒤 다시 배포하고, 로컬 에뮬레이터는 functions/.secret.local 에 OPENAI_API_KEY=sk-... 를 넣고 재시작하세요.');
    this.name = 'MissingApiKeyError';
  }
}

const QUALITIES: ImageQuality[] = ['low', 'medium', 'high', 'xhigh', 'max', 'auto'];
const EFFORTS: ReasoningEffortSetting[] = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];

function str(env: NodeJS.ProcessEnv, key: string, fallback: string): string {
  const v = env[key]?.trim();
  return v ? v : fallback;
}

function int(env: NodeJS.ProcessEnv, key: string, fallback: number, min: number, max: number): number {
  const raw = env[key]?.trim();
  if (!raw) return fallback;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function oneOf<T extends string>(env: NodeJS.ProcessEnv, key: string, allowed: readonly T[], fallback: T): T {
  const v = env[key]?.trim() as T | undefined;
  return v && allowed.includes(v) ? v : fallback;
}

/** API 키 없이도 읽을 수 있는 설정(테스트/하네스용). */
export function readConfig(env: NodeJS.ProcessEnv = process.env): AiConfig {
  const fidelity = env.IMAGE_INPUT_FIDELITY?.trim();
  return {
    apiKey: env.OPENAI_API_KEY?.trim() ?? '',
    chatModel: str(env, 'OPENAI_CHAT_MODEL', 'gpt-6.1-terra'),
    imageModel: str(env, 'OPENAI_IMAGE_MODEL', 'gpt-image-2.6-sunburst'),
    judgeModel: str(env, 'OPENAI_JUDGE_MODEL', 'gpt-6.1-terra'),
    imageQuality: oneOf(env, 'IMAGE_QUALITY', QUALITIES, 'high'),
    maxAttempts: int(env, 'IMAGE_MAX_ATTEMPTS', 2, 1, 4),
    threshold: int(env, 'IMAGE_QUALITY_THRESHOLD', 88, 0, 100),
    candidates: int(env, 'IMAGE_CANDIDATES', 1, 1, 4),
    chatReasoningEffort: oneOf(env, 'CHAT_REASONING_EFFORT', EFFORTS, 'low'),
    inputFidelity: fidelity === 'high' || fidelity === 'low' ? fidelity : null,
    dailyImageLimit: int(env, 'AI_IMAGE_DAILY_LIMIT', 40, 0, 100000),
    dailyChatLimit: int(env, 'AI_CHAT_DAILY_LIMIT', 400, 0, 1000000),
  };
}

/** 실제 호출용: API 키가 없으면 MissingApiKeyError. */
export function requireAiConfig(env: NodeJS.ProcessEnv = process.env): AiConfig {
  const cfg = readConfig(env);
  if (!cfg.apiKey) throw new MissingApiKeyError();
  return cfg;
}
