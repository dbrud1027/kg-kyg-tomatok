import { describe, expect, it } from 'vitest';
import { buildChatInput, runTomatoChat, shouldRespond, stripMention, type ChatChunk, type ChatMessageLike } from './tomatoChat';
import { readConfig } from './config';
import { createFakeClient } from './testUtil';
import type { ResponseStreamEvent } from './openaiClient';

const cfg = readConfig({ OPENAI_API_KEY: 'test' });

describe('buildChatInput', () => {
  const msgs: ChatMessageLike[] = [
    { senderId: 'system', type: 'system', text: '민지님이 들어왔습니다.' },
    { senderId: 'u1', type: 'text', text: '@토마토 오늘 뭐 먹지?' },
    { senderId: 'tomato', type: 'text', text: '김치찌개 어때요?' },
    { senderId: 'u2', type: 'images', text: '', images: [{}, {}, {}] },
    { senderId: 'u2', type: 'video', text: '바다 영상' },
    { senderId: 'u2', type: 'text', text: '지운 메시지', deleted: true },
    { senderId: 'tomato', type: 'ai_image', text: '', ai: { prompt: '김치찌개 그림' } },
    { senderId: 'u1', type: 'text', text: '나만 지움', hiddenFor: ['u1'] },
  ];

  it('maps group messages with name prefixes and skips system/deleted', () => {
    const input = buildChatInput(msgs, { roomType: 'group', names: { u1: '민지', u2: '준호' }, viewerUid: 'u1' });
    expect(input).toEqual([
      { role: 'user', content: '민지: 오늘 뭐 먹지?' },
      { role: 'assistant', content: '김치찌개 어때요?' },
      { role: 'user', content: '준호: [사진 3장]' },
      { role: 'user', content: '준호: [동영상] 바다 영상' },
      { role: 'assistant', content: '(내가 그려서 보낸 이미지) [AI 이미지: 김치찌개 그림]' },
    ]);
  });

  it('omits name prefixes in the AI room', () => {
    const input = buildChatInput([{ senderId: 'u1', type: 'text', text: '안녕' }], { roomType: 'ai', names: { u1: '민지' } });
    expect(input).toEqual([{ role: 'user', content: '안녕' }]);
  });

  it('mention rules', () => {
    expect(shouldRespond('ai', '아무 말')).toBe(true);
    expect(shouldRespond('group', '아무 말')).toBe(false);
    expect(shouldRespond('group', '  @토마토 안녕')).toBe(true);
    expect(stripMention('@토마토 날씨 알려줘')).toBe('날씨 알려줘');
  });
});

function ev(e: Record<string, unknown>): ResponseStreamEvent {
  return e as unknown as ResponseStreamEvent;
}

describe('runTomatoChat', () => {
  it('streams deltas and persists the final text', async () => {
    const { client } = createFakeClient({
      streams: [
        [
          ev({ type: 'response.output_text.delta', delta: '안녕' }),
          ev({ type: 'response.output_text.delta', delta: '하세요!' }),
          ev({ type: 'response.completed', response: { id: 'r1', output_text: '안녕하세요!', output: [] } }),
        ],
      ],
    });
    const chunks: ChatChunk[] = [];
    const saved: string[] = [];
    const ids = await runTomatoChat(
      {
        client,
        cfg,
        emit: (c) => void chunks.push(c),
        persistText: async (t) => {
          saved.push(t);
          return `m${saved.length}`;
        },
        createImage: async () => ({ ok: true }),
      },
      { roomType: 'ai', input: [{ role: 'user', content: '안녕' }] },
    );
    expect(ids).toEqual(['m1']);
    expect(saved).toEqual(['안녕하세요!']);
    expect(chunks.filter((c) => c.type === 'delta').map((c) => (c as { text: string }).text).join('')).toBe('안녕하세요!');
  });

  it('runs the create_image tool loop with previous_response_id', async () => {
    const { client, calls } = createFakeClient({
      streams: [
        [
          ev({ type: 'response.output_text.delta', delta: '바로 그려볼게요!' }),
          ev({
            type: 'response.completed',
            response: {
              id: 'r1',
              output_text: '바로 그려볼게요!',
              output: [{ type: 'function_call', name: 'create_image', call_id: 'c1', arguments: JSON.stringify({ prompt: '우주 고양이', style: 'auto', aspect: 'square' }) }],
            },
          }),
        ],
        [
          ev({ type: 'response.output_text.delta', delta: '우주 고양이예요 🍅' }),
          ev({ type: 'response.completed', response: { id: 'r2', output_text: '우주 고양이예요 🍅', output: [] } }),
        ],
      ],
    });
    const chunks: ChatChunk[] = [];
    let n = 0;
    const requested: string[] = [];
    const ids = await runTomatoChat(
      {
        client,
        cfg,
        emit: (c) => void chunks.push(c),
        persistText: async () => `text${++n}`,
        createImage: async (args) => {
          requested.push(args.prompt);
          return { ok: true, messageId: 'img1', score: 91 };
        },
      },
      { roomType: 'ai', input: [{ role: 'user', content: '우주 고양이 그려줘' }] },
    );
    expect(requested).toEqual(['우주 고양이']);
    expect(ids).toEqual(['text1', 'img1', 'text2']);
    expect(chunks).toContainEqual({ type: 'status', stage: 'drawing' });
    expect(calls.responses[1].previous_response_id).toBe('r1');
    expect(JSON.stringify(calls.responses[1].input)).toContain('function_call_output');
    const tools = calls.responses[0].tools as Array<{ type: string }>;
    expect(tools.map((t) => t.type)).toEqual(['web_search', 'function']);
  });
});
