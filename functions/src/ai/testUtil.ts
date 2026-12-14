/* 테스트 전용 가짜 OpenAI 클라이언트 (빌드에서 제외되지 않아도 무해) */
import type { AiClient, ImagesResponse, ResponseObject, ResponseStreamEvent } from './openaiClient';

/** 1x1 PNG */
export const TINY_PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

export interface FakeCalls {
  responses: Array<Record<string, unknown>>;
  generate: Array<Record<string, unknown>>;
  edit: Array<Record<string, unknown>>;
}

export interface FakeOptions {
  /** createResponse 가 json_schema 이름별로 반환할 텍스트(순서대로 소비, 마지막 값 반복) */
  structured?: Record<string, Array<string | Error>>;
  imagesPerCall?: number;
  streams?: Array<ResponseStreamEvent[]>;
  generateError?: Error[];
}

export function fakeResponse(output_text: string, extra: Partial<ResponseObject> = {}): ResponseObject {
  return { id: `resp_${Math.random().toString(36).slice(2)}`, output_text, output: [], ...extra } as unknown as ResponseObject;
}

export function createFakeClient(opts: FakeOptions = {}): { client: AiClient; calls: FakeCalls } {
  const calls: FakeCalls = { responses: [], generate: [], edit: [] };
  const counters: Record<string, number> = {};
  let streamIdx = 0;
  const genErrors = [...(opts.generateError ?? [])];
  const images = (n: number): ImagesResponse =>
    ({ created: 0, data: Array.from({ length: n }, () => ({ b64_json: TINY_PNG_B64 })) }) as ImagesResponse;

  const client: AiClient = {
    async createResponse(body) {
      calls.responses.push(body as unknown as Record<string, unknown>);
      const name = (body.text?.format as { name?: string } | undefined)?.name ?? 'default';
      const list = opts.structured?.[name] ?? ['{}'];
      const i = counters[name] ?? 0;
      counters[name] = i + 1;
      const v = list[Math.min(i, list.length - 1)];
      if (v instanceof Error) throw v;
      return fakeResponse(v);
    },
    async streamResponse(body) {
      calls.responses.push(body as unknown as Record<string, unknown>);
      const events = opts.streams?.[Math.min(streamIdx++, (opts.streams?.length ?? 1) - 1)] ?? [];
      return (async function* () {
        for (const e of events) yield e;
      })();
    },
    async generateImage(body) {
      calls.generate.push(body as unknown as Record<string, unknown>);
      const err = genErrors.shift();
      if (err) throw err;
      return images(Number(body.n ?? opts.imagesPerCall ?? 1));
    },
    async editImage(body) {
      calls.edit.push(body as unknown as Record<string, unknown>);
      return images(Number(body.n ?? 1));
    },
  };
  return { client, calls };
}

export function specJson(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    language: 'ko',
    intent_summary: 'A cute tomato character waving.',
    subject: 'a cute round tomato character',
    subject_details: ['small green leaf on top', 'big shiny eyes'],
    action: 'waving hello',
    setting: 'sunny kitchen windowsill',
    style_medium: 'stylized 3D render',
    composition: 'centered, subject fills 60% of frame',
    camera: 'eye level, 50mm',
    lighting: 'soft window light from left with warm bounce',
    color_palette: 'tomato red, cream, mint green',
    mood: 'cheerful',
    text_in_image: [],
    negative: ['no extra characters'],
    complexity: 'low',
    preserve: [],
    edit_instructions: '',
    ...overrides,
  });
}

export function reviewJson(score: number, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    scores: { adherence: score, aesthetics: score, technical: score, composition: score, text_accuracy: null, preservation: null },
    issues: score < 88 ? ['lighting is flat'] : [],
    fix_instructions: score < 88 ? 'Add a warm rim light.' : '',
    ...extra,
  });
}
