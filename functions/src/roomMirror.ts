/**
 * 방 멤버 명단 복사본 — Storage 보안 규칙용
 *
 * Storage 규칙의 firestore.get()은 (default) Firestore DB만 읽을 수 있습니다.
 * 이 프로젝트의 채팅 데이터는 이름 있는 DB(kg-kyg-tomatok)에 있으므로,
 * rooms/{roomId}.members 를 (default) DB의 roomMembers/{roomId} 로 복사해 두고
 * storage.rules 의 방 멤버 확인은 이 복사본을 읽습니다.
 *
 * - 쓰기: Functions(Admin SDK)만. 클라이언트는 (default) DB에 접근할 수 없습니다(firestore.default.rules).
 * - 갱신: rooms 문서가 바뀔 때 트리거(syncRoomMembers). 멤버가 그대로여도 복사본이 없으면(예전 방) 채웁니다.
 *   방금 만든 방처럼 업로드가 트리거보다 빠르면, 업로드가 거부될 때 콜러블(ensureRoomMembers)이
 *   원본을 확인한 뒤 채웁니다.
 */
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { getDb } from './db';

export const MIRROR_COLLECTION = 'roomMembers';

export type MirrorAction = { kind: 'sync' } | { kind: 'skip' };

/** 문서 데이터에서 멤버 목록(문자열만, 중복 제거·정렬)을 꺼냅니다. 문서가 없으면 null */
export function membersOf(data: unknown): string[] | null {
  if (!data || typeof data !== 'object') return null;
  const raw = (data as { members?: unknown }).members;
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((m): m is string => typeof m === 'string' && m.length > 0))].sort();
}

/** 멤버가 바뀌었거나 방이 생기거나 지워졌을 때만 복사본을 다시 맞춥니다(메시지마다 쓰지 않도록) */
export function mirrorAction(before: string[] | null, after: string[] | null): MirrorAction {
  if (before === null && after === null) return { kind: 'skip' };
  if (before === null || after === null) return { kind: 'sync' };
  if (before.length !== after.length) return { kind: 'sync' };
  return before.every((m, i) => m === after[i]) ? { kind: 'skip' } : { kind: 'sync' };
}

/** 복사본이 이미 있는지 (복사본 도입 전에 만든 방은 없음) */
export async function mirrorExists(roomId: string): Promise<boolean> {
  return (await getFirestore().doc(`${MIRROR_COLLECTION}/${roomId}`).get()).exists;
}

/**
 * 원본(rooms/{roomId})의 지금 상태를 다시 읽어 복사본에 반영합니다.
 * 트리거 이벤트 순서가 뒤바뀌어도 항상 최신 원본을 따르도록 이벤트 데이터 대신 원본을 읽습니다.
 * @returns 반영한 멤버 목록(방이 없으면 null)
 */
export async function syncRoomMirror(roomId: string): Promise<string[] | null> {
  const snap = await getDb().doc(`rooms/${roomId}`).get();
  const ref = getFirestore().doc(`${MIRROR_COLLECTION}/${roomId}`);
  if (!snap.exists) {
    await ref.delete();
    return null;
  }
  const members = membersOf(snap.data()) ?? [];
  await ref.set({ members, updatedAt: FieldValue.serverTimestamp() });
  return members;
}
