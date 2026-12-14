import OpenAI from 'openai';
import type { AiConfig } from './config';

type ResponseCreateParams = OpenAI.Responses.ResponseCreateParamsNonStreaming;
export type ResponseObject = OpenAI.Responses.Response;
export type ResponseStreamEvent = OpenAI.Responses.ResponseStreamEvent;
export type ImageGenerateParams = OpenAI.Images.ImageGenerateParamsNonStreaming;
export type ImageEditParams = OpenAI.Images.ImageEditParamsNonStreaming;
export type ImagesResponse = OpenAI.Images.ImagesResponse;

/**
 * 파이프라인이 의존하는 최소 OpenAI 표면. 테스트에서는 가짜 구현을 주입합니다.
 */
export interface AiClient {
  createResponse(body: ResponseCreateParams): Promise<ResponseObject>;
  streamResponse(body: ResponseCreateParams): Promise<AsyncIterable<ResponseStreamEvent>>;
  generateImage(body: ImageGenerateParams): Promise<ImagesResponse>;
  editImage(body: ImageEditParams): Promise<ImagesResponse>;
}

export function createAiClient(cfg: Pick<AiConfig, 'apiKey'>): AiClient {
  // 이미지 생성은 수십 초~수 분이 걸릴 수 있어 타임아웃을 넉넉히 둡니다.
  const openai = new OpenAI({ apiKey: cfg.apiKey, timeout: 300_000, maxRetries: 2 });
  return fromOpenAI(openai);
}

export function fromOpenAI(openai: OpenAI): AiClient {
  return {
    createResponse: (body) => openai.responses.create(body),
    streamResponse: async (body) => openai.responses.create({ ...body, stream: true }),
    generateImage: (body) => openai.images.generate(body),
    editImage: (body) => openai.images.edit(body),
  };
}

/** OpenAI SDK 오류에서 status/code/message 를 안전하게 꺼냅니다. */
export function describeApiError(err: unknown): { status?: number; code?: string; message: string } {
  if (err && typeof err === 'object') {
    const e = err as { status?: unknown; code?: unknown; message?: unknown; error?: { code?: unknown; message?: unknown } };
    const status = typeof e.status === 'number' ? e.status : undefined;
    const code =
      typeof e.code === 'string' ? e.code : typeof e.error?.code === 'string' ? (e.error.code as string) : undefined;
    const message = typeof e.message === 'string' ? e.message : String(err);
    return { status, code, message };
  }
  return { message: String(err) };
}
