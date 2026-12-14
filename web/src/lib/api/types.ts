// tomatok 도메인 타입 & 백엔드 인터페이스 — 스키마 원본: docs/architecture.md

export type Unsub = () => void;

/** 밀리초 epoch. Firestore Timestamp는 어댑터에서 변환한다. */
export type Millis = number;

export type BgColor = 'tomato' | 'peach' | 'lemon' | 'mint';

export interface AuthUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
}

export interface Profile {
  uid: string;
  displayName: string;
  tomatokId: string;
  photoURL: string | null;
  bgURL: string | null;
  bgColor: BgColor;
  statusMessage: string;
  birthday: string | null; // 'MM-DD'
  createdAt: Millis;
  profileUpdatedAt: Millis;
}

export interface FriendEdge {
  uid: string;
  favorite: boolean;
  hidden: boolean;
  blocked: boolean;
  addedAt: Millis;
}

export type RoomType = 'direct' | 'group' | 'ai' | 'self';
export type MessageType = 'text' | 'images' | 'video' | 'emoticon' | 'ai_image' | 'system' | 'poll';

/** 토마토 답장 속 링크 미리보기 (서버가 og 태그를 읽어 붙임) */
export interface LinkPreview {
  url: string;
  title: string;
  description: string;
  image: string | null;
  siteName: string;
}

/** 이모티콘 (pack/id 로 /emoticons/{pack}/{id}.webp 를 가리킴) */
export interface EmoticonRef {
  pack: string;
  id: string;
  label: string;
}

export interface LastMessage {
  /** 그 메시지 문서 id (이전에 저장된 방에는 없음) */
  id?: string;
  text: string;
  type: MessageType;
  senderId: string;
  createdAt: Millis;
}

export interface Notice {
  messageId: string;
  text: string;
  senderId: string;
  createdAt: Millis;
}

export interface Room {
  id: string;
  type: RoomType;
  members: string[];
  name: string | null;
  createdBy: string;
  createdAt: Millis;
  lastMessage: LastMessage | null;
  lastMessageAt: Millis;
  reads: Record<string, Millis>;
  unread: Record<string, number>;
  notice: Notice | null;
  typing: Record<string, Millis>;
}

export interface RoomPrefs {
  pinned: boolean;
  pinnedAt: Millis | null;
  muted: boolean;
  hidden: boolean;
  clearedAt: Millis | null;
}

export interface ImageRef {
  url: string;
  path: string;
  w: number;
  h: number;
}

export interface VideoRef {
  url: string;
  path: string;
  /** 원본 해상도(측정 실패 시 0) */
  w: number;
  h: number;
  /** 초 단위 길이(측정 실패 시 0) */
  duration: number;
  /** 바이트 */
  size: number;
  contentType: string;
  /** 첫 장면 미리보기(없을 수 있음) */
  poster: { url: string; path: string } | null;
}

export interface AiMeta {
  mode: 'generate' | 'edit';
  prompt: string;
  finalPrompt: string;
  style: string;
  size: string;
  score: number | null;
  model: string;
}

export interface ReplyRef {
  id: string;
  senderId: string;
  text: string;
  type: MessageType;
}

export interface Poll {
  options: { id: string; text: string }[];
  votes: Record<string, string[]>;
  multi: boolean;
  closed: boolean;
}

export interface Message {
  id: string;
  senderId: string;
  type: MessageType;
  text: string;
  images?: ImageRef[];
  video?: VideoRef;
  emoticon?: EmoticonRef;
  links?: LinkPreview[];
  ai?: AiMeta;
  replyTo?: ReplyRef | null;
  mentions?: string[];
  reactions?: Record<string, string[]>;
  poll?: Poll;
  edited?: boolean;
  editedAt?: Millis;
  deleted?: boolean;
  hiddenFor?: string[];
  clientId: string;
  createdAt: Millis;
  pending?: boolean; // 서버 반영 전(로컬 쓰기)
  /** 그룹 라운지에서 보낸 메시지 */
  via?: 'lounge';
}

export interface MessageDraft {
  type: MessageType;
  text: string;
  images?: ImageRef[];
  video?: VideoRef;
  emoticon?: EmoticonRef;
  ai?: AiMeta;
  replyTo?: ReplyRef | null;
  mentions?: string[];
  poll?: Poll;
  via?: 'lounge';
}

/** 그룹 라운지(마을 맵)에서 내 캐릭터의 위치·속도 — 다른 사람은 속도로 사이 움직임을 추측해 부드럽게 그림 */
export interface LoungeMove {
  x: number;
  y: number;
  vx: number;
  vy: number;
  dir: 'left' | 'right';
}
/** 라운지 상호작용: 가까이 있는 친구에게 인사(Space). n 은 보낼 때마다 바뀌는 번호(받는 쪽은 바뀐 것만 보여 줌) */
export interface LoungeEmote {
  k: 'wave';
  to: string;
  n: number;
}
export interface LoungePresence extends LoungeMove {
  uid: string;
  at: Millis;
  emote?: LoungeEmote;
}

export type AiStyle =
  | 'auto' | 'photo' | 'illustration' | '3d' | 'anime' | 'watercolor' | 'cinematic' | 'sticker' | 'minimal';
export type AiAspect = 'square' | 'landscape' | 'portrait';

export interface AiImageRequest {
  roomId: string;
  mode: 'generate' | 'edit';
  prompt: string;
  style: AiStyle;
  aspect: AiAspect;
  sourcePath?: string;
  maskPath?: string;
  enhance?: boolean;
  /** true: 완성되면 서버가 바로 채팅방에 보냄 (사용자 검토 단계 없음) */
  post?: boolean;
}

export type AiImageStage = 'planning' | 'generating' | 'reviewing' | 'refining' | 'saving';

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
  review: { scores: Record<string, number | null>; issues: string[] } | null;
  attempts: number;
  /** post:true 로 보낸 메시지 id */
  messageId?: string;
}

export type TomatoChunk =
  | { type: 'delta'; text: string }
  | { type: 'status'; stage: 'thinking' | 'searching' | 'drawing' };

export interface UploadProgress {
  (done: number, total: number): void;
}

/** 백엔드 추상화: Firebase 구현(firebaseApi)과 데모 구현(demoApi)이 동일한 계약을 따른다. */
export interface Api {
  readonly mode: 'firebase' | 'demo';

  // ── 인증 ──
  onAuth(cb: (user: AuthUser | null) => void): Unsub;
  signUpEmail(email: string, password: string): Promise<void>;
  signInEmail(email: string, password: string): Promise<void>;
  signInGoogle(): Promise<void>;
  /** 데스크톱 앱 로그인 중계: 이 브라우저에서 Google 로그인 후 Google ID 토큰을 돌려줌 */
  googleIdTokenForDesktop(): Promise<string>;
  /** 데스크톱 앱 안에서: 브라우저가 넘겨준 Google ID 토큰으로 로그인 */
  signInWithGoogleIdToken(idToken: string): Promise<void>;
  signOut(): Promise<void>;

  // ── 프로필 ──
  watchProfile(uid: string, cb: (p: Profile | null) => void): Unsub;
  watchUsers(uids: string[], cb: (users: Profile[]) => void): Unsub;
  isTomatokIdAvailable(id: string): Promise<boolean>;
  createProfile(input: { displayName: string; tomatokId: string }): Promise<void>;
  updateProfile(patch: Partial<Pick<Profile, 'displayName' | 'statusMessage' | 'birthday' | 'bgColor' | 'photoURL' | 'bgURL'>>): Promise<void>;
  uploadProfileImage(file: Blob, kind: 'photo' | 'bg'): Promise<string>;
  findUserByTomatokId(id: string): Promise<Profile | null>;

  // ── 친구 ──
  watchFriends(cb: (friends: FriendEdge[]) => void): Unsub;
  addFriend(uid: string): Promise<void>;
  updateFriend(uid: string, patch: Partial<Omit<FriendEdge, 'uid' | 'addedAt'>>): Promise<void>;
  /** 일방 친구 관계를 양쪽으로 맞춤 (로그인 때 한 번, 서버에서 처리) */
  syncFriends(): Promise<void>;

  // ── 채팅방 ──
  watchRooms(cb: (rooms: Room[]) => void): Unsub;
  watchRoomPrefs(cb: (prefs: Record<string, RoomPrefs>) => void): Unsub;
  setRoomPref(roomId: string, patch: Partial<RoomPrefs>): Promise<void>;
  watchRoom(roomId: string, cb: (room: Room | null) => void): Unsub;
  openDirectRoom(otherUid: string): Promise<string>;
  openSelfRoom(): Promise<string>;
  openAiRoom(): Promise<string>;
  createGroupRoom(memberUids: string[], name: string | null): Promise<string>;
  renameRoom(roomId: string, name: string | null): Promise<void>;
  inviteToRoom(room: Room, uids: string[], myName: string, names: string[]): Promise<void>;
  leaveRoom(room: Room, myName: string): Promise<void>;
  markRead(roomId: string): Promise<void>;
  setTyping(roomId: string, typing: boolean): Promise<void>;
  setNotice(roomId: string, notice: Notice | null): Promise<void>;

  // ── 메시지 ──
  watchMessages(roomId: string, limit: number, cb: (msgs: Message[]) => void): Unsub;

  // 그룹 라운지 (rooms/{id}/lounge/{uid})
  watchLounge(roomId: string, cb: (people: LoungePresence[]) => void): Unsub;
  setLoungePresence(roomId: string, move: LoungeMove): Promise<void>;
  leaveLounge(roomId: string): Promise<void>;
  /** 가까이 있는 친구에게 인사 — 내 위치 문서의 emote 를 바꿈 */
  sendLoungeEmote(roomId: string, emote: LoungeEmote): Promise<void>;
  sendMessage(room: Room, draft: MessageDraft): Promise<string>;
  uploadChatImages(roomId: string, images: { blob: Blob; w: number; h: number }[], onProgress?: UploadProgress): Promise<ImageRef[]>;
  uploadChatVideo(
    roomId: string,
    video: { blob: Blob; w: number; h: number; duration: number; poster: Blob | null },
    onProgress?: UploadProgress,
  ): Promise<VideoRef>;
  editMessage(roomId: string, messageId: string, text: string): Promise<void>;
  deleteMessage(roomId: string, messageId: string, scope: 'me' | 'all'): Promise<void>;
  toggleReaction(roomId: string, messageId: string, emoji: string): Promise<void>;
  votePoll(roomId: string, messageId: string, optionIds: string[]): Promise<void>;
  closePoll(roomId: string, messageId: string): Promise<void>;

  // ── AI ──
  askTomato(roomId: string, messageId: string, onChunk: (c: TomatoChunk) => void): Promise<void>;
  generateAiImage(req: AiImageRequest, onStage: (stage: AiImageStage, attempt: number) => void): Promise<AiImageResult>;
  uploadAiSource(file: Blob, kind: 'source' | 'mask'): Promise<string>;
}

export const TOMATO_ID = 'tomato';
export const SYSTEM_ID = 'system';
export const REACTIONS = ['❤️', '👍', '✅', '😂', '😮', '😢'] as const;
export const EDIT_WINDOW_MS = 24 * 60 * 60 * 1000;
export const MAX_BUNDLE = 30;
