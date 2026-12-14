/**
 * 친구 상호 등록 — 한쪽이 친구를 추가하면 상대 친구 목록에도 나를 넣는다.
 * 클라이언트 규칙은 본인 친구 목록만 쓸 수 있으므로(firestore.rules), 상대 목록은 Functions(Admin SDK)가 채운다.
 *  - 이미 상대 목록에 내가 있으면(숨김·차단 포함) 건드리지 않는다 → 상대가 숨기거나 차단한 상태를 되돌리지 않음
 *  - 내가 숨기거나 차단한 친구는 상대에게 추가하지 않는다
 */
import { FieldValue, type DocumentData } from 'firebase-admin/firestore';
import { getDb } from './db';
import { TOMATO_ID } from './ai/tomatoChat';

export const MAX_SYNC_FRIENDS = 300;

/** 이 친구 관계(owner → friend)를 상대에게도 반영해야 하는지 */
export function shouldMirrorFriend(ownerUid: string, friendUid: string, edge: DocumentData | undefined): boolean {
  if (!edge) return false;
  if (!ownerUid || !friendUid || ownerUid === friendUid) return false;
  if (ownerUid === TOMATO_ID || friendUid === TOMATO_ID) return false;
  return !edge.blocked && !edge.hidden;
}

export type MirrorResult = 'created' | 'exists' | 'no-user';

/** friendUid 의 친구 목록에 ownerUid 를 추가 (없을 때만) */
export async function mirrorFriendEdge(ownerUid: string, friendUid: string): Promise<MirrorResult> {
  const db = getDb();
  const reverse = db.doc(`users/${friendUid}/friends/${ownerUid}`);
  const profile = db.doc(`users/${friendUid}`);
  return db.runTransaction(async (tx) => {
    const [rev, prof] = await Promise.all([tx.get(reverse), tx.get(profile)]);
    if (!prof.exists) return 'no-user';
    if (rev.exists) return 'exists';
    tx.create(reverse, {
      uid: ownerUid,
      favorite: false,
      hidden: false,
      blocked: false,
      addedBack: true,
      addedAt: FieldValue.serverTimestamp(),
    });
    return 'created';
  });
}

/**
 * 로그인할 때 한 번: 기능이 생기기 전의 일방 친구 관계를 양쪽으로 맞춘다.
 *  1) 내가 추가한 친구 → 상대 목록에 나
 *  2) 나를 추가한 사람 → 내 목록에 그 사람 (collectionGroup friends.uid 색인 사용)
 */
export async function syncFriendsFor(uid: string): Promise<{ created: number }> {
  const db = getDb();
  let created = 0;

  const mine = await db.collection(`users/${uid}/friends`).limit(MAX_SYNC_FRIENDS).get();
  const myEdges = new Map(mine.docs.map((d) => [d.id, d.data()]));
  for (const [fid, edge] of myEdges) {
    if (shouldMirrorFriend(uid, fid, edge) && (await mirrorFriendEdge(uid, fid)) === 'created') created++;
  }

  const incoming = await db.collectionGroup('friends').where('uid', '==', uid).limit(MAX_SYNC_FRIENDS).get();
  for (const d of incoming.docs) {
    const owner = d.ref.parent.parent?.id;
    if (!owner || myEdges.has(owner)) continue;
    if (shouldMirrorFriend(owner, uid, d.data()) && (await mirrorFriendEdge(owner, uid)) === 'created') created++;
  }
  return { created };
}
