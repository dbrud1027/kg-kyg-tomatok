/**
 * 토마토 AI 챗봇 — Responses API 스트리밍 + 도구(web_search, create_image) 루프
 * Firestore 의존성 없이 순수 로직만 담아 테스트 가능하게 유지합니다.
 */
import type OpenAI from 'openai';
import type { AiClient, ResponseObject } from './openaiClient';
import type { AiConfig } from './config';
import { TOMATO_MENTION, tomatoInstructions } from './tomatoPersona';
import { STYLE_IDS } from './imagePrompt';

export const TOMATO_ID = 'tomato';
export const CONTEXT_MESSAGES = 30;

export type RoomType = 'direct' | 'group' | 'ai' | 'self';

/** Firestore 메시지 중 챗봇 맥락에 필요한 필드만 */
export interface ChatMessageLike {
  id?: string;
  senderId: string;
  type: 'text' | 'images' | 'video' | 'emoticon' | 'ai_image' | 'system' | 'poll';
  text?: string;
  emoticon?: { id?: string; label?: string } | null;
  links?: { title?: string; url?: string }[];
  images?: unknown[];
  ai?: { prompt?: string } | null;
  deleted?: boolean;
  hiddenFor?: string[];
}

export type ChatChunk = { type: 'delta'; text: string } | { type: 'status'; stage: 'thinking' | 'searching' | 'drawing' };

type InputMessage = OpenAI.Responses.EasyInputMessage;

export function stripMention(text: string): string {
  const t = text.trimStart();
  return t.startsWith(TOMATO_MENTION) ? t.slice(TOMATO_MENTION.length).trimStart() : text;
}

export function shouldRespond(roomType: RoomType, text: string | undefined): boolean {
  if (roomType === 'ai') return true;
  return (text ?? '').trimStart().startsWith(TOMATO_MENTION);
}

function describe(m: ChatMessageLike): string {
  const text = (m.text ?? '').trim();
  switch (m.type) {
    case 'images': {
      const n = Array.isArray(m.images) ? m.images.length : 1;
      return `[사진 ${n}장]${text ? ` ${text}` : ''}`;
    }
    case 'video':
      return `[동영상]${text ? ` ${text}` : ''}`;
    case 'emoticon':
      return `[이모티콘${m.emoticon?.label ? `: ${m.emoticon.label}` : ''}]${text ? ` ${text}` : ''}`;
    case 'ai_image':
      return `[AI 이미지${m.ai?.prompt ? `: ${m.ai.prompt}` : ''}]`;
    case 'poll':
      return `[투표: ${text}]`;
    default: {
      // 토마토가 보낸 링크는 본문에서 빠져 있으므로 맥락용으로 제목·주소를 덧붙인다
      const links = (m.links ?? []).filter((l) => l?.url).map((l) => `${l.title ?? ''} ${l.url}`.trim());
      return links.length ? `${text}${text ? '\n' : ''}${links.join('\n')}` : text;
    }
  }
}

/** 최근 메시지(오래된 → 최신 순)를 Responses API 입력으로 변환 */
export function buildChatInput(
  messages: ChatMessageLike[],
  opts: { roomType: RoomType; names: Record<string, string>; viewerUid?: string },
): InputMessage[] {
  const out: InputMessage[] = [];
  for (const m of messages.slice(-CONTEXT_MESSAGES)) {
    if (m.type === 'system' || m.deleted) continue;
    if (opts.viewerUid && m.hiddenFor?.includes(opts.viewerUid)) continue;
    let body = describe(m);
    if (!body) continue;
    if (m.senderId === TOMATO_ID) {
      if (m.type === 'ai_image') body = `(내가 그려서 보낸 이미지) ${body}`;
      out.push({ role: 'assistant', content: body });
      continue;
    }
    body = stripMention(body);
    if (!body) continue;
    if (opts.roomType !== 'ai') {
      const name = opts.names[m.senderId] ?? '친구';
      body = `${name}: ${body}`;
    }
    out.push({ role: 'user', content: body });
  }
  return out;
}

export const CREATE_IMAGE_TOOL: OpenAI.Responses.FunctionTool = {
  type: 'function',
  name: 'create_image',
  description:
    '사용자가 그림/이미지 생성을 요청했을 때 호출. 결과 이미지는 채팅방에 자동으로 전송된다. prompt에는 사용자의 요청 내용을 빠짐없이 담는다.',
  strict: true,
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['prompt', 'style', 'aspect'],
    properties: {
      prompt: { type: 'string', description: '그릴 내용(사용자 언어 그대로, 구체적으로)' },
      style: { type: 'string', enum: [...STYLE_IDS], description: '스타일 프리셋. 언급 없으면 auto' },
      aspect: { type: 'string', enum: ['square', 'landscape', 'portrait'], description: '비율. 언급 없으면 square' },
    },
  },
};

export interface CreateImageArgs {
  prompt: string;
  style: string;
  aspect: string;
}

export interface CreateImageOutcome {
  ok: boolean;
  messageId?: string;
  score?: number | null;
  error?: string;
}

export interface TomatoChatDeps {
  client: AiClient;
  cfg: Pick<AiConfig, 'chatModel' | 'chatReasoningEffort'>;
  emit: (chunk: ChatChunk) => void | Promise<unknown>;
  /** 텍스트 메시지를 방에 저장하고 id 반환 */
  persistText: (text: string) => Promise<string>;
  createImage: (args: CreateImageArgs) => Promise<CreateImageOutcome>;
  safetyId?: string;
  now?: Date;
}

export interface TomatoChatRun {
  roomType: RoomType;
  input: InputMessage[];
  userName?: string;
}

const MAX_TOOL_ROUNDS = 4;

/**
 * 스트리밍 응답을 실행합니다. 도구 호출이 있으면 실행 후 previous_response_id 로 이어서 진행합니다.
 * 도구 호출 전에 나온 텍스트는 별도 메시지로 먼저 저장해 대화 순서(텍스트 → 이미지 → 텍스트)를 지킵니다.
 */
export async function runTomatoChat(deps: TomatoChatDeps, run: TomatoChatRun): Promise<string[]> {
  const messageIds: string[] = [];
  const instructions = tomatoInstructions({ roomType: run.roomType, userName: run.userName, now: deps.now });
  const tools: OpenAI.Responses.Tool[] = [{ type: 'web_search' }, CREATE_IMAGE_TOOL];

  let previousResponseId: string | undefined;
  let nextInput: OpenAI.Responses.ResponseInput = run.input;

  await deps.emit({ type: 'status', stage: 'thinking' });

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const stream = await deps.client.streamResponse({
      model: deps.cfg.chatModel,
      instructions,
      input: nextInput,
      tools,
      reasoning: { effort: deps.cfg.chatReasoningEffort },
      max_output_tokens: 4000,
      ...(previousResponseId ? { previous_response_id: previousResponseId } : {}),
      ...(deps.safetyId ? { safety_identifier: deps.safetyId } : {}),
    });

    let text = '';
    let final: ResponseObject | null = null;
    for await (const event of stream) {
      switch (event.type) {
        case 'response.output_text.delta':
          text += event.delta;
          await deps.emit({ type: 'delta', text: event.delta });
          break;
        case 'response.web_search_call.in_progress':
        case 'response.web_search_call.searching':
          await deps.emit({ type: 'status', stage: 'searching' });
          break;
        case 'response.completed':
          final = event.response;
          break;
        case 'response.failed':
        case 'error':
          throw new Error(
            event.type === 'error' ? event.message : (event.response.error?.message ?? '응답 생성에 실패했습니다.'),
          );
        default:
          break;
      }
    }

    if (!final) throw new Error('응답 스트림이 완료되지 않았습니다.');
    if (!text && final.output_text) text = final.output_text;

    const calls = final.output.filter((o): o is OpenAI.Responses.ResponseFunctionToolCall => o.type === 'function_call');

    if (text.trim()) {
      messageIds.push(await deps.persistText(text.trim()));
    }
    if (calls.length === 0) break;

    const outputs: OpenAI.Responses.ResponseInputItem.FunctionCallOutput[] = [];
    for (const call of calls) {
      let output: CreateImageOutcome | { ok: false; error: string };
      if (call.name === 'create_image') {
        await deps.emit({ type: 'status', stage: 'drawing' });
        try {
          const args = JSON.parse(call.arguments) as CreateImageArgs;
          output = await deps.createImage(args);
          if (output.ok && output.messageId) messageIds.push(output.messageId);
        } catch (err) {
          output = { ok: false, error: err instanceof Error ? err.message : String(err) };
        }
      } else {
        output = { ok: false, error: `unknown tool ${call.name}` };
      }
      outputs.push({
        type: 'function_call_output',
        call_id: call.call_id,
        output: JSON.stringify(
          output.ok
            ? { ok: true, note: '이미지를 채팅방에 보냈어요. 한두 문장으로 짧게 소개해 주세요.', quality_score: (output as CreateImageOutcome).score ?? null }
            : { ok: false, error: output.error, note: '실패 사실을 짧게 사과하고 다른 표현으로 다시 요청해 달라고 안내하세요.' },
        ),
      });
    }
    previousResponseId = final.id;
    nextInput = outputs;
  }

  return messageIds;
}
