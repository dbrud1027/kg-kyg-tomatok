import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  getAuth,
  onAuthStateChanged,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as fbSignOut,
} from 'firebase/auth';
import {
  Timestamp,
  arrayRemove,
  arrayUnion,
  collection,
  connectFirestoreEmulator,
  deleteDoc,
  deleteField,
  doc,
  documentId,
  getDoc,
  increment,
  initializeFirestore,
  limit,
  onSnapshot,
  orderBy,
  persistentLocalCache,
  persistentMultipleTabManager,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type DocumentSnapshot,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { connectStorageEmulator, getDownloadURL, getStorage, ref, uploadBytesResumable } from 'firebase/storage';
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions';
import type {
  AiImageRequest,
  AiImageResult,
  AiImageStage,
  Api,
  FriendEdge,
  LoungeEmote,
  LoungeMove,
  LoungePresence,
  Message,
  MessageDraft,
  Notice,
  Profile,
  Room,
  RoomPrefs,
  TomatoChunk,
  Unsub,
} from './types';
import { SYSTEM_ID, TOMATO_ID } from './types';
import { previewText } from '../format';
import { uid8 } from '../text';
import { toggleReactionMap } from '../reactions';
import { firebaseConfig, firestoreDatabaseId, functionsRegion, useEmulators } from '../firebaseConfig';

// ── 초기화 ────────────────────────────────────────────────
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = initializeFirestore(app, {
  ignoreUndefinedProperties: true,
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
}, firestoreDatabaseId);
const storage = getStorage(app);
const functions = getFunctions(app, functionsRegion);

if (useEmulators) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  connectStorageEmulator(storage, '127.0.0.1', 9199);
  connectFunctionsEmulator(functions, '127.0.0.1', 5001);
}

const CALL_TIMEOUT = 540_000;

function me(): string {
  const u = auth.currentUser;
  if (!u) throw new Error('로그인이 필요합니다');
  return u.uid;
}

// ── 변환기 ───────────────────────────────────────────────
function ms(v: unknown): number {
  if (v instanceof Timestamp) return v.toMillis();
  if (typeof v === 'number') return v;
  if (v && typeof (v as { toMillis?: () => number }).toMillis === 'function') {
    return (v as { toMillis: () => number }).toMillis();
  }
  return 0;
}

function msMap(v: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (v && typeof v === 'object') for (const [k, val] of Object.entries(v)) out[k] = ms(val);
  return out;
}

function toProfile(snap: DocumentSnapshot<DocumentData>): Profile | null {
  const d = snap.data({ serverTimestamps: 'estimate' });
  if (!d) return null;
  return {
    uid: snap.id,
    displayName: d.displayName ?? '이름 없음',
    tomatokId: d.tomatokId ?? '',
    photoURL: d.photoURL ?? null,
    bgURL: d.bgURL ?? null,
    bgColor: d.bgColor ?? 'peach',
    statusMessage: d.statusMessage ?? '',
    birthday: d.birthday ?? null,
    createdAt: ms(d.createdAt),
    profileUpdatedAt: ms(d.profileUpdatedAt),
  };
}

function toRoom(snap: DocumentSnapshot<DocumentData>): Room | null {
  const d = snap.data({ serverTimestamps: 'estimate' });
  if (!d) return null;
  return {
    id: snap.id,
    type: d.type,
    members: d.members ?? [],
    name: d.name ?? null,
    createdBy: d.createdBy ?? '',
    createdAt: ms(d.createdAt),
    lastMessage: d.lastMessage
      ? {
          id: typeof d.lastMessage.id === 'string' ? d.lastMessage.id : undefined,
          text: d.lastMessage.text ?? '',
          type: d.lastMessage.type,
          senderId: d.lastMessage.senderId,
          createdAt: ms(d.lastMessage.createdAt),
        }
      : null,
    lastMessageAt: ms(d.lastMessageAt),
    reads: msMap(d.reads),
    unread: (d.unread ?? {}) as Record<string, number>,
    notice: d.notice ? { ...d.notice, createdAt: ms(d.notice.createdAt) } : null,
    typing: msMap(d.typing),
  };
}

function toMessage(snap: QueryDocumentSnapshot<DocumentData>): Message {
  const d = snap.data({ serverTimestamps: 'estimate' });
  return {
    id: snap.id,
    senderId: d.senderId,
    type: d.type,
    text: d.text ?? '',
    images: d.images,
    video: d.video,
    emoticon: d.emoticon,
    links: Array.isArray(d.links) ? d.links : undefined,
    ai: d.ai,
    replyTo: d.replyTo ?? null,
    mentions: d.mentions,
    reactions: d.reactions,
    poll: d.poll,
    edited: d.edited,
    editedAt: d.editedAt ? ms(d.editedAt) : undefined,
    deleted: d.deleted,
    hiddenFor: d.hiddenFor,
    clientId: d.clientId ?? snap.id,
    createdAt: ms(d.createdAt),
    pending: snap.metadata.hasPendingWrites,
    via: d.via === 'lounge' ? 'lounge' : undefined,
  };
}

function toPrefs(d: DocumentData): RoomPrefs {
  return {
    pinned: !!d.pinned,
    pinnedAt: d.pinnedAt ? ms(d.pinnedAt) : null,
    muted: !!d.muted,
    hidden: !!d.hidden,
    clearedAt: d.clearedAt ? ms(d.clearedAt) : null,
  };
}

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

function newRoomBase(type: Room['type'], members: string[], name: string | null) {
  return {
    type,
    members,
    name,
    createdBy: me(),
    createdAt: serverTimestamp(),
    lastMessage: null,
    lastMessageAt: serverTimestamp(),
    reads: { [me()]: serverTimestamp() },
    unread: {},
    notice: null,
    typing: {},
  };
}

function systemMessage(text: string) {
  return {
    senderId: me(), // 규칙상 본인 명의로 쓰고 type으로 시스템 표시
    type: 'system' as const,
    text,
    clientId: uid8(),
    createdAt: serverTimestamp(),
  };
}

async function uploadBlob(path: string, blob: Blob, onBytes?: (sent: number) => void, contentType?: string): Promise<string> {
  const r = ref(storage, path);
  const task = uploadBytesResumable(r, blob, { contentType: contentType || blob.type || 'image/png', cacheControl: 'public,max-age=31536000' });
  await new Promise<void>((resolve, reject) => {
    task.on('state_changed', (s) => onBytes?.(s.bytesTransferred), reject, () => resolve());
  });
  return await getDownloadURL(r);
}

/** 동영상 contentType: 일부 기기는 type 을 비워 두므로 mp4 로 간주 */
function videoTypeOf(blob: Blob): string {
  return blob.type.startsWith('video/') ? blob.type : 'video/mp4';
}

/**
 * 채팅방 경로 업로드. Storage 규칙은 (default) DB의 방 멤버 복사본을 읽으므로, 방금 만든 방이거나 예전 방이라
 * 복사본이 없으면 거부됩니다. 그때는 서버에 복사본을 채워 달라고 한 번 요청하고(방마다 한 번) 다시 올립니다.
 */
function roomUploader(roomId: string) {
  let access: Promise<unknown> | null = null;
  const ensureAccess = () => (access ??= httpsCallable<{ roomId: string }, { ok: true }>(functions, 'ensureRoomMembers')({ roomId }));
  return async (path: string, blob: Blob, onBytes?: (sent: number) => void, contentType?: string): Promise<string> => {
    try {
      return await uploadBlob(path, blob, onBytes, contentType);
    } catch (e) {
      if ((e as { code?: string })?.code !== 'storage/unauthorized') throw e;
      await ensureAccess();
      return await uploadBlob(path, blob, onBytes, contentType);
    }
  };
}

function extOf(blob: Blob): string {
  const t = blob.type;
  if (t.startsWith('video/')) return t.includes('quicktime') ? 'mov' : t.includes('webm') ? 'webm' : 'mp4';
  if (t.includes('webp')) return 'webp';
  if (t.includes('png')) return 'png';
  if (t.includes('gif')) return 'gif';
  return 'jpg';
}

// ── 구현 ─────────────────────────────────────────────────
export const firebaseApi: Api = {
  mode: 'firebase',

  onAuth(cb) {
    return onAuthStateChanged(auth, (u) =>
      cb(u ? { uid: u.uid, email: u.email, displayName: u.displayName, photoURL: u.photoURL } : null),
    );
  },
  async signUpEmail(email, password) {
    await createUserWithEmailAndPassword(auth, email, password);
  },
  async signInEmail(email, password) {
    await signInWithEmailAndPassword(auth, email, password);
  },
  async signInGoogle() {
    await signInWithPopup(auth, new GoogleAuthProvider());
  },
  async googleIdTokenForDesktop() {
    const result = await signInWithPopup(auth, new GoogleAuthProvider());
    const idToken = GoogleAuthProvider.credentialFromResult(result)?.idToken;
    if (!idToken) throw new Error('Google 로그인 정보를 받지 못했어요.');
    return idToken;
  },
  async signInWithGoogleIdToken(idToken) {
    await signInWithCredential(auth, GoogleAuthProvider.credential(idToken));
  },
  async signOut() {
    await fbSignOut(auth);
  },

  // ── 프로필 ──
  watchProfile(uid, cb) {
    return onSnapshot(doc(db, 'users', uid), (s) => cb(toProfile(s)), () => cb(null));
  },
  watchUsers(uids, cb) {
    const unique = [...new Set(uids)].filter((u) => u && u !== TOMATO_ID && u !== SYSTEM_ID);
    if (!unique.length) {
      cb([]);
      return () => {};
    }
    const parts = chunk(unique, 30);
    const results = new Map<number, Profile[]>();
    const unsubs = parts.map((ids, i) =>
      onSnapshot(query(collection(db, 'users'), where(documentId(), 'in', ids)), (snap) => {
        results.set(i, snap.docs.map((d) => toProfile(d)!).filter(Boolean));
        cb([...results.values()].flat());
      }),
    );
    return () => unsubs.forEach((u) => u());
  },
  async isTomatokIdAvailable(id) {
    const s = await getDoc(doc(db, 'tomatokIds', id.toLowerCase()));
    return !s.exists();
  },
  async createProfile({ displayName, tomatokId }) {
    const uid = me();
    const id = tomatokId.toLowerCase();
    await runTransaction(db, async (tx) => {
      const idRef = doc(db, 'tomatokIds', id);
      if ((await tx.get(idRef)).exists()) throw new Error('이미 사용 중인 ID입니다');
      tx.set(idRef, { uid });
      tx.set(doc(db, 'users', uid), {
        uid,
        displayName: displayName.trim().slice(0, 20),
        tomatokId: id,
        photoURL: auth.currentUser?.photoURL ?? null,
        bgURL: null,
        bgColor: 'peach',
        statusMessage: '',
        birthday: null,
        createdAt: serverTimestamp(),
        profileUpdatedAt: serverTimestamp(),
      });
    });
  },
  async updateProfile(patch) {
    await updateDoc(doc(db, 'users', me()), { ...patch, profileUpdatedAt: serverTimestamp() });
  },
  async uploadProfileImage(file, kind) {
    return uploadBlob(`users/${me()}/profile/${kind}_${Date.now()}.${extOf(file)}`, file);
  },
  async findUserByTomatokId(id) {
    const s = await getDoc(doc(db, 'tomatokIds', id.trim().toLowerCase()));
    if (!s.exists()) return null;
    return toProfile(await getDoc(doc(db, 'users', s.data().uid)));
  },

  // ── 친구 ──
  watchFriends(cb) {
    return onSnapshot(collection(db, 'users', me(), 'friends'), (snap) =>
      cb(
        snap.docs.map((d) => {
          const v = d.data({ serverTimestamps: 'estimate' });
          return { uid: d.id, favorite: !!v.favorite, hidden: !!v.hidden, blocked: !!v.blocked, addedAt: ms(v.addedAt) } as FriendEdge;
        }),
      ),
    );
  },
  async addFriend(uid) {
    if (uid === me()) throw new Error('나 자신은 친구로 추가할 수 없어요');
    await setDoc(
      doc(db, 'users', me(), 'friends', uid),
      { uid, favorite: false, hidden: false, blocked: false, addedAt: serverTimestamp() },
      { merge: true },
    );
  },
  async updateFriend(uid, patch) {
    await setDoc(doc(db, 'users', me(), 'friends', uid), patch, { merge: true });
  },
  async syncFriends() {
    await httpsCallable(functions, 'syncFriends')({});
  },

  // ── 채팅방 ──
  watchRooms(cb) {
    const q = query(collection(db, 'rooms'), where('members', 'array-contains', me()), orderBy('lastMessageAt', 'desc'), limit(300));
    return onSnapshot(q, (snap) => cb(snap.docs.map((d) => toRoom(d)!).filter(Boolean)));
  },
  watchRoomPrefs(cb) {
    return onSnapshot(collection(db, 'users', me(), 'roomPrefs'), (snap) => {
      const out: Record<string, RoomPrefs> = {};
      snap.docs.forEach((d) => (out[d.id] = toPrefs(d.data({ serverTimestamps: 'estimate' }))));
      cb(out);
    });
  },
  async setRoomPref(roomId, patch) {
    const data: Record<string, unknown> = { ...patch };
    if ('pinned' in patch) data.pinnedAt = patch.pinned ? serverTimestamp() : null;
    if (patch.clearedAt !== undefined) data.clearedAt = patch.clearedAt ? serverTimestamp() : null;
    await setDoc(doc(db, 'users', me(), 'roomPrefs', roomId), data, { merge: true });
  },
  watchRoom(roomId, cb) {
    return onSnapshot(doc(db, 'rooms', roomId), (s) => cb(toRoom(s)), () => cb(null));
  },
  async openDirectRoom(otherUid) {
    const [a, b] = [me(), otherUid].sort();
    const id = `dm_${a}_${b}`;
    const r = doc(db, 'rooms', id);
    if (!(await getDoc(r)).exists()) await setDoc(r, newRoomBase('direct', [a, b], null));
    await setDoc(doc(db, 'users', me(), 'roomPrefs', id), { hidden: false }, { merge: true });
    return id;
  },
  async openSelfRoom() {
    const id = `me_${me()}`;
    const r = doc(db, 'rooms', id);
    if (!(await getDoc(r)).exists()) await setDoc(r, newRoomBase('self', [me()], null));
    return id;
  },
  async openAiRoom() {
    const id = `ai_${me()}`;
    const r = doc(db, 'rooms', id);
    if (!(await getDoc(r)).exists()) await setDoc(r, newRoomBase('ai', [me(), TOMATO_ID], null));
    await setDoc(doc(db, 'users', me(), 'roomPrefs', id), { hidden: false }, { merge: true });
    return id;
  },
  async createGroupRoom(memberUids, name) {
    const r = doc(collection(db, 'rooms'));
    const batch = writeBatch(db);
    batch.set(r, newRoomBase('group', [me(), ...memberUids.filter((u) => u !== me())], name?.trim() || null));
    await batch.commit();
    return r.id;
  },
  async renameRoom(roomId, name) {
    await updateDoc(doc(db, 'rooms', roomId), { name: name?.trim() || null });
  },
  async inviteToRoom(room, uids, myName, names) {
    const batch = writeBatch(db);
    const msgRef = doc(collection(db, 'rooms', room.id, 'messages'));
    batch.set(msgRef, systemMessage(`${myName}님이 ${names.join(', ')}님을 초대했습니다.`));
    batch.update(doc(db, 'rooms', room.id), { members: arrayUnion(...uids) });
    await batch.commit();
  },
  async leaveRoom(room, myName) {
    const uid = me();
    if (room.type === 'group') {
      const batch = writeBatch(db);
      batch.set(doc(collection(db, 'rooms', room.id, 'messages')), systemMessage(`${myName}님이 나갔습니다.`));
      batch.update(doc(db, 'rooms', room.id), { members: arrayRemove(uid), [`unread.${uid}`]: deleteField(), [`reads.${uid}`]: deleteField() });
      await batch.commit();
    }
    await setDoc(
      doc(db, 'users', uid, 'roomPrefs', room.id),
      { hidden: true, clearedAt: serverTimestamp(), pinned: false },
      { merge: true },
    );
  },
  async markRead(roomId) {
    await updateDoc(doc(db, 'rooms', roomId), { [`reads.${me()}`]: serverTimestamp(), [`unread.${me()}`]: 0 });
  },
  async setTyping(roomId, typing) {
    await updateDoc(doc(db, 'rooms', roomId), { [`typing.${me()}`]: typing ? serverTimestamp() : deleteField() });
  },
  async setNotice(roomId, notice: Notice | null) {
    await updateDoc(doc(db, 'rooms', roomId), { notice: notice ? { ...notice, createdAt: serverTimestamp() } : null });
  },

  // ── 메시지 ──
  watchMessages(roomId, n, cb) {
    const q = query(collection(db, 'rooms', roomId, 'messages'), orderBy('createdAt', 'desc'), limit(n));
    return onSnapshot(q, { includeMetadataChanges: true }, (snap) => cb(snap.docs.map(toMessage).reverse()));
  },
  // ── 그룹 라운지: 접속한 멤버의 위치 (오래된 문서는 화면에서 거름) ──
  watchLounge(roomId, cb) {
    return onSnapshot(
      collection(db, 'rooms', roomId, 'lounge'),
      (snap) =>
        cb(
          snap.docs.map((d): LoungePresence => {
            const v = d.data({ serverTimestamps: 'estimate' });
            const e = v.emote;
            return {
              uid: d.id,
              x: Number(v.x) || 0,
              y: Number(v.y) || 0,
              vx: Number(v.vx) || 0,
              vy: Number(v.vy) || 0,
              dir: v.dir === 'left' ? 'left' : 'right',
              at: ms(v.at),
              emote: e && e.k === 'wave' && typeof e.to === 'string' ? { k: 'wave', to: e.to, n: Number(e.n) || 0 } : undefined,
            };
          }),
        ),
      () => cb([]),
    );
  },
  async setLoungePresence(roomId, m: LoungeMove) {
    // merge: 위치만 바꾸고 마지막 인사(emote)는 남겨 둠
    await setDoc(doc(db, 'rooms', roomId, 'lounge', me()), { x: m.x, y: m.y, vx: m.vx, vy: m.vy, dir: m.dir, at: serverTimestamp() }, { merge: true });
  },
  async sendLoungeEmote(roomId, e: LoungeEmote) {
    await updateDoc(doc(db, 'rooms', roomId, 'lounge', me()), { emote: { k: e.k, to: e.to, n: Math.round(e.n) }, at: serverTimestamp() });
  },
  async leaveLounge(roomId) {
    await deleteDoc(doc(db, 'rooms', roomId, 'lounge', me()));
  },
  async sendMessage(room, draft: MessageDraft) {
    const uid = me();
    const msgRef = doc(collection(db, 'rooms', room.id, 'messages'));
    const batch = writeBatch(db);
    batch.set(msgRef, {
      senderId: uid,
      type: draft.type,
      text: draft.text,
      images: draft.images,
      video: draft.video,
      emoticon: draft.emoticon,
      ai: draft.ai,
      replyTo: draft.replyTo ?? null,
      mentions: draft.mentions?.length ? draft.mentions : undefined,
      poll: draft.poll,
      via: draft.via,
      reactions: {},
      clientId: uid8(),
      createdAt: serverTimestamp(),
    });
    const update: Record<string, unknown> = {
      lastMessage: {
        id: msgRef.id,
        text: previewText(draft.type, draft.text, draft.images?.length ?? 0),
        type: draft.type,
        senderId: uid,
        createdAt: serverTimestamp(),
      },
      lastMessageAt: serverTimestamp(),
      [`reads.${uid}`]: serverTimestamp(),
      [`typing.${uid}`]: deleteField(),
    };
    for (const m of room.members) if (m !== uid && m !== TOMATO_ID) update[`unread.${m}`] = increment(1);
    batch.update(doc(db, 'rooms', room.id), update);
    await batch.commit();
    return msgRef.id;
  },
  async uploadChatImages(roomId, images, onProgress) {
    const uid = me();
    const total = images.reduce((s, i) => s + i.blob.size, 0) || 1;
    const sent = new Array(images.length).fill(0);
    const upload = roomUploader(roomId);
    return await Promise.all(
      images.map(async (img, i) => {
        const path = `rooms/${roomId}/${uid}/${Date.now()}_${uid8()}.${extOf(img.blob)}`;
        const onBytes = (b: number) => {
          sent[i] = b;
          onProgress?.(sent.reduce((a, c) => a + c, 0), total);
        };
        const url = await upload(path, img.blob, onBytes);
        return { url, path, w: img.w, h: img.h };
      }),
    );
  },
  async uploadChatVideo(roomId, video, onProgress) {
    const uid = me();
    const upload = roomUploader(roomId);
    const base = `rooms/${roomId}/${uid}/${Date.now()}_${uid8()}`;
    const contentType = videoTypeOf(video.blob);
    const total = video.blob.size + (video.poster?.size ?? 0) || 1;
    const sent = [0, 0];
    const report = () => onProgress?.(sent[0] + sent[1], total);
    // 포스터를 먼저 올려 두면(작음) 복사본 확인·재시도를 큰 동영상 전에 끝낼 수 있다
    let poster: { url: string; path: string } | null = null;
    if (video.poster) {
      const posterPath = `${base}_poster.${extOf(video.poster)}`;
      try {
        poster = { url: await upload(posterPath, video.poster, (b) => ((sent[1] = b), report())), path: posterPath };
      } catch {
        poster = null; // 포스터는 없어도 전송
      }
    }
    const path = `${base}.${extOf(new Blob([], { type: contentType }))}`;
    const url = await upload(path, video.blob, (b) => ((sent[0] = b), report()), contentType);
    return { url, path, w: video.w, h: video.h, duration: video.duration, size: video.blob.size, contentType, poster };
  },
  async editMessage(roomId, messageId, text) {
    await updateDoc(doc(db, 'rooms', roomId, 'messages', messageId), { text, edited: true, editedAt: serverTimestamp() });
  },
  async deleteMessage(roomId, messageId, scope) {
    const r = doc(db, 'rooms', roomId, 'messages', messageId);
    if (scope === 'me') await updateDoc(r, { hiddenFor: arrayUnion(me()) });
    else await updateDoc(r, { deleted: true, text: '', images: deleteField(), video: deleteField(), ai: deleteField(), poll: deleteField() });
  },
  async toggleReaction(roomId, messageId, emoji) {
    const uid = me();
    const r = doc(db, 'rooms', roomId, 'messages', messageId);
    await runTransaction(db, async (tx) => {
      const s = await tx.get(r);
      const cur = (s.data()?.reactions ?? {}) as Record<string, string[]>;
      tx.update(r, { reactions: toggleReactionMap(cur, emoji, uid) });
    });
  },
  async votePoll(roomId, messageId, optionIds) {
    const uid = me();
    const r = doc(db, 'rooms', roomId, 'messages', messageId);
    await runTransaction(db, async (tx) => {
      const s = await tx.get(r);
      const poll = s.data()?.poll;
      if (!poll || poll.closed) return;
      tx.update(r, { poll: { ...poll, votes: { ...(poll.votes ?? {}), [uid]: optionIds } } });
    });
  },
  async closePoll(roomId, messageId) {
    const r = doc(db, 'rooms', roomId, 'messages', messageId);
    await runTransaction(db, async (tx) => {
      const s = await tx.get(r);
      const poll = s.data()?.poll;
      if (poll) tx.update(r, { poll: { ...poll, closed: true } });
    });
  },

  // ── AI ──
  async askTomato(roomId, messageId, onChunk) {
    const fn = httpsCallable<{ roomId: string; messageId: string }, { messageIds: string[] }, TomatoChunk>(
      functions,
      'tomatoChat',
      { timeout: CALL_TIMEOUT },
    );
    const { stream, data } = await fn.stream({ roomId, messageId });
    for await (const c of stream) onChunk(c);
    await data;
  },
  async generateAiImage(req: AiImageRequest, onStage: (s: AiImageStage, attempt: number) => void): Promise<AiImageResult> {
    const fn = httpsCallable<AiImageRequest, AiImageResult, { type: 'stage'; stage: AiImageStage; attempt: number }>(
      functions,
      'aiImage',
      { timeout: CALL_TIMEOUT },
    );
    const { stream, data } = await fn.stream(req);
    for await (const c of stream) if (c?.type === 'stage') onStage(c.stage, c.attempt);
    return await data;
  },
  async uploadAiSource(file, kind) {
    const path = `users/${me()}/ai-src/${Date.now()}_${uid8()}_${kind}.png`;
    await uploadBlob(path, file);
    return path;
  },
};

export type { Unsub };
