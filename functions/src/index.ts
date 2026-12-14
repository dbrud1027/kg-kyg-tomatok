/**
 * tomatok Cloud Functions
 *  - tomatoChat : 토마토 AI 챗봇 (스트리밍 콜러블)
 *  - aiImage    : AI 이미지 생성/수정 + 품질 게이트 (스트리밍 콜러블, post:true면 완성본을 바로 채팅방에 보냄, 사용자당 1개씩)
 *  - syncRoomMembers   : 방 멤버 명단을 (default) DB에 복사 (Storage 규칙용 Firestore 트리거)
 *  - ensureRoomMembers : 복사본이 아직 없을 때 원본을 확인하고 채우는 콜러블 (사진 업로드 재시도용)
 *  - mirrorFriend      : 친구 추가 시 상대 친구 목록에도 나를 추가 (Firestore 트리거)
 *  - syncFriends       : 로그인 때 예전 일방 친구 관계를 양쪽으로 맞추는 콜러블
 * 계약: docs/architecture.md §4
 */
import { initializeApp } from 'firebase-admin/app';
import { HttpsError, onCall, type CallableOptions } from 'firebase-functions/v2/https';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { defineSecret } from 'firebase-functions/params';
import * as logger from 'firebase-functions/logger';

import { MissingApiKeyError, requireAiConfig, type AiConfig } from './ai/config';
import { createAiClient, describeApiError, type AiClient } from './ai/openaiClient';
import { normalizeAspect, normalizeStyle, type ImageMode } from './ai/imagePrompt';
import { runImagePipeline, type PipelineStage } from './ai/imagePipeline';
import {
  CONTEXT_MESSAGES,
  TOMATO_ID,
  buildChatInput,
  runTomatoChat,
  shouldRespond,
  type ChatChunk,
} from './ai/tomatoChat';
import {
  consumeQuota,
  getDisplayNames,
  getMessage,
  getRecentMessages,
  getRoomForMember,
  acquireAiLock,
  markTomatoRead,
  postBotMessage,
  postUserMessage,
  safetyIdFor,
} from './rooms';
import { StoragePathError, readImage, saveAiImage } from './storage';
import { membersOf, mirrorAction, mirrorExists, syncRoomMirror } from './roomMirror';
import { mirrorFriendEdge, shouldMirrorFriend, syncFriendsFor } from './friends';
import { withLinkPreviews } from './linkPreview';

initializeApp();

const REGION = 'asia-northeast3';

/**
 * OpenAI API 키 — Google Secret Manager에 암호화 저장, 이 키를 쓰는 함수가 실행될 때만 주입됩니다.
 * 배포: scripts/set-openai-secret.ps1 (또는 firebase functions:secrets:set OPENAI_API_KEY)
 * 로컬 에뮬레이터: functions/.secret.local 의 OPENAI_API_KEY
 */
const OPENAI_API_KEY = defineSecret('OPENAI_API_KEY');

const callableOpts: CallableOptions = {
  region: REGION,
  timeoutSeconds: 540,
  memory: '1GiB',
  cors: true,
  secrets: [OPENAI_API_KEY],
};

// ---------------------------------------------------------------------------
// 공통
// ---------------------------------------------------------------------------

function loadAi(): { cfg: AiConfig; client: AiClient } {
  try {
    let apiKey = '';
    try {
      apiKey = OPENAI_API_KEY.value();
    } catch {
      // 시크릿이 연결되지 않은 환경 → 아래에서 MissingApiKeyError
    }
    const cfg = requireAiConfig({ ...process.env, OPENAI_API_KEY: apiKey });
    return { cfg, client: createAiClient(cfg) };
  } catch (err) {
    if (err instanceof MissingApiKeyError) throw new HttpsError('failed-precondition', err.message);
    throw err;
  }
}

function requireUid(auth: { uid: string } | undefined): string {
  if (!auth?.uid) throw new HttpsError('unauthenticated', '로그인이 필요합니다.');
  return auth.uid;
}

/** OpenAI/스토리지 오류 → 사용자에게 보여줄 HttpsError */
function toHttpsError(err: unknown, fallback: string): HttpsError {
  if (err instanceof HttpsError) return err;
  if (err instanceof StoragePathError) return new HttpsError('invalid-argument', err.message);
  if (err instanceof MissingApiKeyError) return new HttpsError('failed-precondition', err.message);
  const { status, code, message } = describeApiError(err);
  logger.error('AI call failed', { status, code, message });
  if (status === 401) return new HttpsError('failed-precondition', 'OpenAI API 키가 올바르지 않습니다. Secret Manager의 OPENAI_API_KEY(로컬은 functions/.secret.local)를 확인하세요.');
  if (status === 403) return new HttpsError('permission-denied', 'OpenAI 프로젝트에 이 모델 사용 권한이 없습니다.');
  if (status === 404) return new HttpsError('failed-precondition', '설정된 OpenAI 모델을 찾을 수 없습니다. 모델 이름을 확인하세요.');
  if (status === 429) return new HttpsError('resource-exhausted', '요청이 많아 잠시 후 다시 시도해 주세요.');
  if (code === 'moderation_blocked' || code === 'content_policy_violation' || /safety|moderation|policy/i.test(message)) {
    return new HttpsError('invalid-argument', '안전 정책에 따라 처리할 수 없는 요청이에요. 표현을 바꿔서 다시 시도해 주세요.');
  }
  if (status === 400) return new HttpsError('invalid-argument', `요청을 처리할 수 없어요: ${message}`);
  return new HttpsError('internal', fallback);
}

// ---------------------------------------------------------------------------
// aiImage
// ---------------------------------------------------------------------------

export interface AiImageRequest {
  roomId: string;
  mode: ImageMode;
  prompt: string;
  style: string;
  aspect: 'square' | 'landscape' | 'portrait';
  sourcePath?: string;
  maskPath?: string;
  enhance?: boolean;
  /** true면 완성된 이미지를 서버가 바로 채팅방에 보냄(새 클라이언트). 없으면 예전처럼 결과만 반환 */
  post?: boolean;
}

export type AiImageChunk = { type: 'stage'; stage: PipelineStage; attempt: number };

export interface AiImageResult {
  url: string;
  path: string;
  w: number;
  h: number;
  finalPrompt: string;
  style: string;
  size: string;
  model: string;
  score: number | null;
  review: { scores: Record<string, number>; issues: string[] } | null;
  attempts: number;
  /** post:true 일 때 보낸 메시지 id */
  messageId?: string;
}

export const aiImage = onCall<AiImageRequest, Promise<AiImageResult>, AiImageChunk>(callableOpts, async (request, response) => {
  const uid = requireUid(request.auth);
  const data = request.data ?? ({} as AiImageRequest);
  const mode: ImageMode = data.mode === 'edit' ? 'edit' : 'generate';
  const prompt = typeof data.prompt === 'string' ? data.prompt.trim() : '';
  if (!prompt) throw new HttpsError('invalid-argument', '프롬프트를 입력해 주세요.');
  if (prompt.length > 4000) throw new HttpsError('invalid-argument', '프롬프트가 너무 길어요(최대 4000자).');
  if (mode === 'edit' && !data.sourcePath) throw new HttpsError('invalid-argument', '수정할 원본 이미지를 선택해 주세요.');

  const room = await getRoomForMember(data.roomId, uid);
  const { cfg, client } = loadAi();
  const release = await acquireAiLock(uid);

  try {
    await consumeQuota(uid, 'images', cfg.dailyImageLimit);
    const ctx = { uid, roomId: data.roomId };
    const sourceImage = mode === 'edit' && data.sourcePath ? await readImage(data.sourcePath, ctx) : undefined;
    const mask = mode === 'edit' && data.maskPath ? await readImage(data.maskPath, ctx) : undefined;

    const result = await runImagePipeline(client, cfg, {
      mode,
      prompt,
      style: normalizeStyle(data.style),
      aspect: normalizeAspect(data.aspect),
      sourceImage,
      mask,
      enhance: data.enhance !== false,
      safetyId: safetyIdFor(uid),
      onStage: (stage, attempt) => {
        void response?.sendChunk({ type: 'stage', stage, attempt });
      },
    });

    void response?.sendChunk({ type: 'stage', stage: 'saving', attempt: result.attempts });
    const saved = await saveAiImage(data.roomId, result.image, { createdBy: uid, mode });
    logger.info('aiImage done', { roomId: data.roomId, roomType: room.type, mode, score: result.score, attempts: result.attempts });

    let messageId: string | undefined;
    if (data.post === true) {
      messageId = await postUserMessage(data.roomId, room, uid, {
        type: 'ai_image',
        text: prompt,
        images: [{ url: saved.url, path: saved.path, w: result.w, h: result.h }],
        ai: {
          mode,
          prompt,
          finalPrompt: result.finalPrompt,
          style: result.style,
          size: result.size,
          score: result.score,
          model: result.model,
        },
      });
    }

    return {
      messageId,
      url: saved.url,
      path: saved.path,
      w: result.w,
      h: result.h,
      finalPrompt: result.finalPrompt,
      style: result.style,
      size: result.size,
      model: result.model,
      score: result.score,
      review: result.review
        ? {
            scores: Object.fromEntries(
              Object.entries(result.review.scores).filter((e): e is [string, number] => typeof e[1] === 'number'),
            ),
            issues: result.review.issues,
          }
        : null,
      attempts: result.attempts,
    };
  } catch (err) {
    throw toHttpsError(err, '이미지를 만들지 못했어요. 잠시 후 다시 시도해 주세요.');
  } finally {
    await release().catch((e) => logger.warn('aiImage lock release failed', { message: String(e) }));
  }
});

// ---------------------------------------------------------------------------
// tomatoChat
// ---------------------------------------------------------------------------

export interface TomatoChatRequest {
  roomId: string;
  messageId: string;
}

export interface TomatoChatResult {
  messageIds: string[];
}

export const tomatoChat = onCall<TomatoChatRequest, Promise<TomatoChatResult>, ChatChunk>(callableOpts, async (request, response) => {
  const uid = requireUid(request.auth);
  const { roomId, messageId } = request.data ?? ({} as TomatoChatRequest);
  const room = await getRoomForMember(roomId, uid);
  const trigger = await getMessage(roomId, messageId);
  if (trigger.senderId !== uid) throw new HttpsError('permission-denied', '본인이 보낸 메시지에만 토마토를 부를 수 있어요.');
  if (!shouldRespond(room.type, trigger.text)) return { messageIds: [] };

  const { cfg, client } = loadAi();
  await consumeQuota(uid, 'chats', cfg.dailyChatLimit);
  await markTomatoRead(roomId, room);

  try {
    const [recent, names] = await Promise.all([getRecentMessages(roomId, CONTEXT_MESSAGES), getDisplayNames(room.members)]);
    const input = buildChatInput(recent, { roomType: room.type, names, viewerUid: uid });
    const safetyId = safetyIdFor(uid);

    const messageIds = await runTomatoChat(
      {
        client,
        cfg,
        safetyId,
        emit: (chunk) => response?.sendChunk(chunk),
        // 답장 속 주소는 본문에서 빼고 미리보기 카드(links)로 붙인다 — AI 방·@토마토 호출 공통
        persistText: async (text) => {
          const { text: body, links } = await withLinkPreviews(text);
          return postBotMessage(roomId, room, { type: 'text', text: body, ...(links.length ? { links } : {}) });
        },
        createImage: async (args) => {
          await consumeQuota(uid, 'images', cfg.dailyImageLimit);
          const result = await runImagePipeline(client, cfg, {
            mode: 'generate',
            prompt: args.prompt,
            style: normalizeStyle(args.style),
            aspect: normalizeAspect(args.aspect),
            enhance: true,
            safetyId,
          });
          const saved = await saveAiImage(roomId, result.image, { createdBy: TOMATO_ID, requestedBy: uid, mode: 'generate' });
          const id = await postBotMessage(roomId, room, {
            type: 'ai_image',
            text: '',
            images: [{ url: saved.url, path: saved.path, w: result.w, h: result.h }],
            ai: {
              mode: 'generate',
              prompt: args.prompt,
              finalPrompt: result.finalPrompt,
              style: result.style,
              size: result.size,
              score: result.score,
              model: result.model,
            },
          });
          return { ok: true, messageId: id, score: result.score };
        },
      },
      { roomType: room.type, input, userName: names[uid] },
    );
    return { messageIds };
  } catch (err) {
    const httpsErr = toHttpsError(err, '토마토가 잠시 답할 수 없어요. 잠시 후 다시 시도해 주세요.');
    // 대화가 끊기지 않도록 실패를 봇 메시지로도 남김(설정 오류 제외)
    if (httpsErr.code !== 'failed-precondition') {
      await postBotMessage(roomId, room, { type: 'text', text: '앗, 지금은 답장이 어려워요. 잠시 후에 다시 말 걸어 줄래요? 🍅' }).catch(() => undefined);
    }
    throw httpsErr;
  }
});

// ---------------------------------------------------------------------------
// 방 멤버 명단 복사본 (Storage 규칙은 (default) DB만 읽을 수 있음 — functions/src/roomMirror.ts)
// ---------------------------------------------------------------------------

/** 채팅 데이터가 있는 DB. functions/.env 의 FIRESTORE_DATABASE_ID (비우면 (default)) */
const ROOMS_DATABASE = process.env.FIRESTORE_DATABASE_ID?.trim() || '(default)';

export const syncRoomMembers = onDocumentWritten(
  { document: 'rooms/{roomId}', database: ROOMS_DATABASE, region: REGION, retry: false },
  async (event) => {
    const before = membersOf(event.data?.before.data());
    const after = membersOf(event.data?.after.data());
    const roomId = event.params.roomId;
    if (mirrorAction(before, after).kind === 'skip') {
      // 멤버가 그대로여도 복사본 도입 전에 만든 방이면 이번 쓰기(메시지 등) 때 채워 둡니다
      if (after === null || (await mirrorExists(roomId))) return;
    }
    const members = await syncRoomMirror(roomId);
    logger.info('room members mirrored', { roomId, count: members?.length ?? 0 });
  },
);

export const ensureRoomMembers = onCall<{ roomId?: unknown }, Promise<{ ok: true }>>(
  { region: REGION, cors: true, memory: '256MiB', timeoutSeconds: 30 },
  async (request) => {
    const uid = requireUid(request.auth);
    const roomId = typeof request.data?.roomId === 'string' ? request.data.roomId : '';
    await getRoomForMember(roomId, uid); // 원본 DB에서 형식·멤버 여부 확인
    await syncRoomMirror(roomId);
    return { ok: true };
  },
);

// ---------------------------------------------------------------------------
// 친구 상호 등록
// ---------------------------------------------------------------------------

export const mirrorFriend = onDocumentWritten(
  { document: 'users/{uid}/friends/{friendUid}', database: ROOMS_DATABASE, region: REGION, retry: false },
  async (event) => {
    const { uid, friendUid } = event.params;
    const edge = event.data?.after.data();
    if (!shouldMirrorFriend(uid, friendUid, edge)) return;
    const result = await mirrorFriendEdge(uid, friendUid);
    if (result === 'created') logger.info('friend added back', { uid, friendUid });
  },
);

export const syncFriends = onCall<unknown, Promise<{ created: number }>>(
  { region: REGION, cors: true, memory: '256MiB', timeoutSeconds: 60 },
  async (request) => syncFriendsFor(requireUid(request.auth)),
);
