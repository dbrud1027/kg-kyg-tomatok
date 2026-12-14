/** Firestore 헬퍼 — 방/메시지/사용량 (docs/architecture.md 계약 준수) */
import { createHash, randomUUID } from 'node:crypto';
import { stripMarkdown } from './markdownText';
import { FieldValue, type DocumentData } from 'firebase-admin/firestore';
import { getDb as getFirestore } from './db';
import { HttpsError } from 'firebase-functions/v2/https';
import { TOMATO_ID, type ChatMessageLike, type RoomType } from './ai/tomatoChat';

export interface RoomDoc {
  type: RoomType;
  members: string[];
  name: string | null;
}

export async function getRoomForMember(roomId: string, uid: string): Promise<RoomDoc> {
  if (typeof roomId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(roomId)) {
    throw new HttpsError('invalid-argument', '잘못된 채팅방입니다.');
  }
  const snap = await getFirestore().doc(`rooms/${roomId}`).get();
  if (!snap.exists) throw new HttpsError('not-found', '채팅방을 찾을 수 없습니다.');
  const data = snap.data() as DocumentData;
  const members: string[] = Array.isArray(data.members) ? data.members : [];
  if (!members.includes(uid)) throw new HttpsError('permission-denied', '이 채팅방의 멤버가 아닙니다.');
  return { type: data.type as RoomType, members, name: (data.name as string | null) ?? null };
}

function previewText(type: string, text: string): string {
  if (type === 'ai_image') return 'AI 이미지';
  if (type === 'images') return '사진';
  if (type === 'video') return '동영상';
  if (type === 'emoticon') return '이모티콘';
  if (type === 'text' && !text.trim()) return '링크'; // 주소만 있던 답장(본문은 미리보기 카드)
  return text.length > 100 ? `${text.slice(0, 100)}…` : text;
}

/** 봇 메시지 저장 + 방 lastMessage/lastMessageAt/unread 갱신 (batch) */
export async function postBotMessage(roomId: string, room: RoomDoc, data: Record<string, unknown> & { type: string; text: string }): Promise<string> {
  const db = getFirestore();
  const roomRef = db.doc(`rooms/${roomId}`);
  const msgRef = roomRef.collection('messages').doc();
  const batch = db.batch();
  batch.set(msgRef, {
    ...data,
    senderId: TOMATO_ID,
    clientId: randomUUID(),
    createdAt: FieldValue.serverTimestamp(),
  });
  const update: Record<string, unknown> = {
    lastMessage: {
      id: msgRef.id,
      text: previewText(data.type, stripMarkdown(data.text)),
      type: data.type,
      senderId: TOMATO_ID,
      createdAt: FieldValue.serverTimestamp(),
    },
    lastMessageAt: FieldValue.serverTimestamp(),
  };
  for (const m of room.members) {
    if (m !== TOMATO_ID) update[`unread.${m}`] = FieldValue.increment(1);
  }
  if (room.members.includes(TOMATO_ID)) update[`reads.${TOMATO_ID}`] = FieldValue.serverTimestamp();
  batch.update(roomRef, update);
  await batch.commit();
  return msgRef.id;
}

/**
 * 사용자 이름으로 메시지 저장 (AI 이미지 자동 전송용) — 클라이언트 sendMessage 와 같은 필드·방 갱신
 * 호출 전에 getRoomForMember 로 멤버 확인을 마쳐야 한다.
 */
export async function postUserMessage(roomId: string, room: RoomDoc, uid: string, data: Record<string, unknown> & { type: string; text: string }): Promise<string> {
  const db = getFirestore();
  const roomRef = db.doc(`rooms/${roomId}`);
  const msgRef = roomRef.collection('messages').doc();
  const batch = db.batch();
  batch.set(msgRef, {
    ...data,
    senderId: uid,
    replyTo: null,
    reactions: {},
    clientId: randomUUID(),
    createdAt: FieldValue.serverTimestamp(),
  });
  const update: Record<string, unknown> = {
    lastMessage: {
      id: msgRef.id,
      text: previewText(data.type, data.text),
      type: data.type,
      senderId: uid,
      createdAt: FieldValue.serverTimestamp(),
    },
    lastMessageAt: FieldValue.serverTimestamp(),
    [`reads.${uid}`]: FieldValue.serverTimestamp(),
  };
  for (const m of room.members) {
    if (m !== uid && m !== TOMATO_ID) update[`unread.${m}`] = FieldValue.increment(1);
  }
  batch.update(roomRef, update);
  await batch.commit();
  return msgRef.id;
}

/** 사용자당 AI 이미지 작업 1개 — 잠금 문서 aiUsage/lock_{uid} (클라이언트 접근 불가 컬렉션) */
export const AI_LOCK_MS = 10 * 60 * 1000;
export const AI_BUSY_MESSAGE = '아직 만들고 있는 이미지가 있어요. 끝나면 다시 시도해 주세요.';

export function lockIsActive(startedAtMs: number | null, nowMs: number): boolean {
  return startedAtMs != null && nowMs - startedAtMs < AI_LOCK_MS;
}

export async function acquireAiLock(uid: string): Promise<() => Promise<void>> {
  const db = getFirestore();
  const ref = db.doc(`aiUsage/lock_${uid}`);
  const token = randomUUID();
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const started = snap.get('startedAt')?.toMillis?.() ?? null;
    if (lockIsActive(started, Date.now())) throw new HttpsError('already-exists', AI_BUSY_MESSAGE);
    tx.set(ref, { uid, token, startedAt: FieldValue.serverTimestamp() });
  });
  return async () => {
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (snap.get('token') === token) tx.delete(ref);
    });
  };
}

/** AI 방에서 토마토가 메시지를 "읽음" 처리 → 사용자 말풍선의 안읽음 1이 사라짐 */
export async function markTomatoRead(roomId: string, room: RoomDoc): Promise<void> {
  if (!room.members.includes(TOMATO_ID)) return;
  await getFirestore()
    .doc(`rooms/${roomId}`)
    .update({ [`reads.${TOMATO_ID}`]: FieldValue.serverTimestamp() });
}

export async function getMessage(roomId: string, messageId: string): Promise<ChatMessageLike & { createdAt?: unknown }> {
  if (typeof messageId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(messageId)) {
    throw new HttpsError('invalid-argument', '잘못된 메시지입니다.');
  }
  const snap = await getFirestore().doc(`rooms/${roomId}/messages/${messageId}`).get();
  if (!snap.exists) throw new HttpsError('not-found', '메시지를 찾을 수 없습니다.');
  return snap.data() as ChatMessageLike;
}

export async function getRecentMessages(roomId: string, limit: number): Promise<ChatMessageLike[]> {
  const snap = await getFirestore()
    .collection(`rooms/${roomId}/messages`)
    .orderBy('createdAt', 'desc')
    .limit(limit)
    .get();
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as ChatMessageLike) })).reverse();
}

export async function getDisplayNames(uids: string[]): Promise<Record<string, string>> {
  const db = getFirestore();
  const humans = uids.filter((u) => u !== TOMATO_ID).slice(0, 100);
  if (humans.length === 0) return {};
  const snaps = await db.getAll(...humans.map((u) => db.doc(`users/${u}`)));
  const names: Record<string, string> = {};
  for (const s of snaps) {
    const n = s.get('displayName');
    if (typeof n === 'string') names[s.id] = n;
  }
  return names;
}

/** OpenAI safety_identifier — uid 를 해시해서 전송(원본 식별자 비전송) */
export function safetyIdFor(uid: string): string {
  return createHash('sha256').update(`tomatok:${uid}`).digest('hex').slice(0, 32);
}

/** 사용자별 일일 사용량 제한 (aiUsage/{uid}_{yyyymmdd}, 클라이언트 접근 불가 컬렉션) */
export async function consumeQuota(uid: string, kind: 'images' | 'chats', limit: number): Promise<void> {
  if (limit <= 0) return;
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date())
    .replace(/-/g, '');
  const db = getFirestore();
  const ref = db.doc(`aiUsage/${uid}_${day}`);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const used = Number(snap.get(kind) ?? 0);
    if (used >= limit) {
      throw new HttpsError('resource-exhausted', kind === 'images' ? `오늘의 AI 이미지 사용량(${limit}회)을 모두 썼어요. 내일 다시 시도해 주세요.` : `오늘의 토마토 대화 사용량(${limit}회)을 모두 썼어요.`);
    }
    tx.set(ref, { uid, day, [kind]: used + 1, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  });
}
