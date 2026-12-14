/**
 * 데모 백엔드 — Firebase 없이 브라우저 메모리에서 전체 UX를 체험하기 위한 구현.
 * 상대방의 읽음/입력 중/답장과 토마토 AI 스트리밍을 흉내 낸다. 새로고침하면 초기화된다.
 */
import type {
  AiImageRequest,
  AiImageResult,
  AiImageStage,
  Api,
  AuthUser,
  FriendEdge,
  LoungePresence,
  Message,
  MessageDraft,
  Profile,
  Room,
  RoomPrefs,
  TomatoChunk,
  Unsub,
} from './types';
import { TOMATO_ID } from './types';
import { WORLD, blocked, isMoving, spawnPoint, stepMove, toMove } from '../lounge';
import { previewText } from '../format';
import { plainText } from '../markdown';
import { uid8 } from '../text';
import { toggleReactionMap } from '../reactions';
import { PALETTE, demoAiImage, faceAvatar, sceneImage } from './demoAssets';

const ME = 'demo-me';
const now = Date.now();
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const todayMMDD = (() => {
  const d = new Date();
  return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
})();

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ── 이벤트 버스 ──────────────────────────────────────────
const listeners = new Map<string, Set<() => void>>();
function on(key: string, fn: () => void): Unsub {
  if (!listeners.has(key)) listeners.set(key, new Set());
  listeners.get(key)!.add(fn);
  return () => listeners.get(key)?.delete(fn);
}
function emit(...keys: string[]) {
  queueMicrotask(() => keys.forEach((k) => listeners.get(k)?.forEach((fn) => fn())));
}

// ── 시드 데이터 ──────────────────────────────────────────
function profile(uid: string, displayName: string, tomatokId: string, extra: Partial<Profile> = {}): Profile {
  return {
    uid,
    displayName,
    tomatokId,
    photoURL: null,
    bgURL: null,
    bgColor: 'peach',
    statusMessage: '',
    birthday: null,
    createdAt: now - 300 * DAY,
    profileUpdatedAt: now - 40 * DAY,
    ...extra,
  };
}

const users = new Map<string, Profile>(
  [
    profile(ME, '김토마', 'tomama', { statusMessage: '오늘도 싱싱하게 🍅', bgColor: 'peach' }),
    profile('u-minji', '이민지', 'minji.lee', {
      statusMessage: '주말엔 캠핑 ⛺',
      birthday: todayMMDD,
      photoURL: faceAvatar(PALETTE.mint, PALETTE.peach, 0),
      bgColor: 'mint',
      bgURL: sceneImage(3, 1200, 900),
    }),
    profile('u-junho', '박준호', 'junho_p', { statusMessage: '열일 중 💻', profileUpdatedAt: now - 2 * HOUR }),
    profile('u-seoyeon', '최서연', 'seoyeon', {
      statusMessage: '📚 시험기간',
      photoURL: faceAvatar(PALETTE.lemon, PALETTE.tomato, 1),
      bgColor: 'lemon',
    }),
    profile('u-dohyun', '정도현', 'dohyun.j', { statusMessage: '', profileUpdatedAt: now - 1 * DAY }),
    profile('u-haeun', '한하은', 'haeun', { statusMessage: '여행 가고 싶다 ✈️', photoURL: faceAvatar(PALETTE.peach, PALETTE.lemon, 2) }),
    profile('u-jiwoo', '윤지우', 'jiwoo.y', { statusMessage: '🎧' }),
    profile('u-sungmin', '강성민', 'sungmin.k', { statusMessage: '러닝 5km 완료!', profileUpdatedAt: now - 3 * DAY }),
    profile('u-yuna', '서유나', 'yuna.s', { statusMessage: 'ㅎㅎ', photoURL: faceAvatar(PALETTE.tomato, PALETTE.lemon, 0) }),
  ].map((p) => [p.uid, p]),
);

const friends = new Map<string, FriendEdge>(
  ['u-minji', 'u-junho', 'u-seoyeon', 'u-dohyun', 'u-haeun', 'u-jiwoo', 'u-sungmin', 'u-yuna'].map((uid, i) => [
    uid,
    { uid, favorite: uid === 'u-seoyeon' || uid === 'u-minji', hidden: false, blocked: false, addedAt: now - (100 - i) * DAY },
  ]),
);

const rooms = new Map<string, Room>();
const messages = new Map<string, Message[]>();
const prefs = new Map<string, RoomPrefs>();

function mkRoom(id: string, type: Room['type'], members: string[], name: string | null = null): Room {
  const r: Room = {
    id,
    type,
    members,
    name,
    createdBy: ME,
    createdAt: now - 30 * DAY,
    lastMessage: null,
    lastMessageAt: now - 30 * DAY,
    reads: Object.fromEntries(members.map((m) => [m, now])),
    unread: {},
    notice: null,
    typing: {},
  };
  rooms.set(id, r);
  messages.set(id, []);
  return r;
}

function seedMsg(roomId: string, senderId: string, at: number, part: Partial<Message>): Message {
  const m: Message = {
    id: uid8(),
    senderId,
    type: 'text',
    text: '',
    clientId: uid8(),
    createdAt: at,
    reactions: {},
    ...part,
  };
  messages.get(roomId)!.push(m);
  const r = rooms.get(roomId)!;
  if (m.type !== 'system') {
    r.lastMessage = { text: previewText(m.type, m.text, m.images?.length ?? 0), type: m.type, senderId, createdAt: at };
    r.lastMessageAt = at;
  }
  return m;
}

const photos = (n: number, offset = 0) =>
  Array.from({ length: n }, (_, i) => ({ url: sceneImage(i + offset), path: `demo/${i + offset}`, w: 960, h: 720 }));

(function seed() {
  // 1:1 — 이민지
  const dm1 = mkRoom('dm_demo-me_u-minji', 'direct', [ME, 'u-minji']);
  seedMsg(dm1.id, 'u-minji', now - DAY - 3 * HOUR, { text: '토마야 이번 주말 캠핑 장소 정했어?' });
  seedMsg(dm1.id, ME, now - DAY - 3 * HOUR + 2 * MIN, { text: '아직! 가평 vs 양양 고민 중 🤔' });
  seedMsg(dm1.id, 'u-minji', now - DAY - 3 * HOUR + 3 * MIN, { text: '지난번 사진 보내줄게' });
  seedMsg(dm1.id, 'u-minji', now - DAY - 3 * HOUR + 3 * MIN + 5000, { type: 'images', text: '', images: photos(5) });
  const liked = seedMsg(dm1.id, ME, now - 40 * MIN, { text: '와 노을 미쳤다… 양양으로 가자!!' });
  liked.reactions = { '❤️': ['u-minji'] };
  seedMsg(dm1.id, 'u-minji', now - 38 * MIN, {
    text: '좋아 그럼 금요일 저녁 출발?',
    replyTo: { id: liked.id, senderId: ME, text: liked.text, type: 'text' },
  });
  dm1.reads['u-minji'] = now - 38 * MIN;
  dm1.reads[ME] = now - 39 * MIN;
  dm1.unread[ME] = 1;

  // 그룹 — 주말 캠핑
  const g = mkRoom('grp-camping', 'group', [ME, 'u-minji', 'u-junho', 'u-seoyeon'], '주말 캠핑 🏕️');
  seedMsg(g.id, 'system', now - 2 * DAY, { type: 'system', text: '김토마님이 이민지, 박준호, 최서연님을 초대했습니다.' });
  const notice = seedMsg(g.id, ME, now - 2 * DAY + 5 * MIN, { text: '📌 금요일 19시 합정역 2번 출구 집합! 각자 침낭 챙기기' });
  g.notice = { messageId: notice.id, text: notice.text, senderId: ME, createdAt: now - 2 * DAY + 6 * MIN };
  seedMsg(g.id, 'u-junho', now - 2 * DAY + 8 * MIN, { text: '고기는 내가 살게 🥩' });
  seedMsg(g.id, 'u-seoyeon', now - 2 * DAY + 9 * MIN, { text: '나는 과일이랑 음료!' });
  seedMsg(g.id, ME, now - 3 * HOUR, {
    type: 'poll',
    text: '저녁 메뉴 투표 🍖',
    poll: {
      options: [
        { id: 'a', text: '삼겹살 + 목살' },
        { id: 'b', text: '부대찌개' },
        { id: 'c', text: '바비큐 꼬치' },
      ],
      votes: { 'u-junho': ['a'], 'u-minji': ['a'], 'u-seoyeon': ['c'] },
      multi: false,
      closed: false,
    },
  });
  seedMsg(g.id, 'u-minji', now - 2 * HOUR, { text: '@김토마 텐트는 네가 가져오는 거 맞지?', mentions: [ME] });
  seedMsg(g.id, 'u-junho', now - 2 * HOUR + 20_000, { text: 'ㅋㅋㅋ 토마 텐트 4인용이라 딱이야' });
  seedMsg(g.id, 'u-junho', now - 2 * HOUR + 40_000, { text: '날씨도 맑대!' });
  g.reads = { [ME]: now - 3 * HOUR, 'u-minji': now - 2 * HOUR, 'u-junho': now - 2 * HOUR + 40_000, 'u-seoyeon': now - 2 * HOUR - 1 };
  g.unread[ME] = 3;

  // 1:1 — 박준호
  const dm2 = mkRoom('dm_demo-me_u-junho', 'direct', [ME, 'u-junho']);
  seedMsg(dm2.id, 'u-junho', now - 5 * DAY, { text: '자료 공유해줘서 고마워!' });
  seedMsg(dm2.id, ME, now - 5 * DAY + MIN, { text: '별말씀을 👍' });
  dm2.reads['u-junho'] = now - 5 * DAY + MIN;

  // 1:1 — 최서연 (알림 끔 예시)
  const dm3 = mkRoom('dm_demo-me_u-seoyeon', 'direct', [ME, 'u-seoyeon']);
  seedMsg(dm3.id, 'u-seoyeon', now - 26 * HOUR, { text: '시험 끝나면 맛집 가자 🍜' });
  dm3.reads[ME] = now - 27 * HOUR;
  dm3.unread[ME] = 1;
  prefs.set(dm3.id, { pinned: false, pinnedAt: null, muted: true, hidden: false, clearedAt: null });

  // 토마토 AI
  const ai = mkRoom(`ai_${ME}`, 'ai', [ME, TOMATO_ID]);
  seedMsg(ai.id, TOMATO_ID, now - 7 * DAY, {
    text: '안녕! 나는 토마토야 🍅 궁금한 거, 고민, 심심할 때 아무 말이나 걸어줘. "그림 그려줘"라고 하면 이미지도 만들어 줄게!',
  });
  prefs.set(ai.id, { pinned: true, pinnedAt: now - 7 * DAY, muted: false, hidden: false, clearedAt: null });

  // 나와의 채팅
  const self = mkRoom(`me_${ME}`, 'self', [ME]);
  seedMsg(self.id, ME, now - 9 * DAY, { text: '장보기: 방울토마토, 바질, 모짜렐라' });
})();

// ── 헬퍼 ─────────────────────────────────────────────────
let authUser: AuthUser | null = { uid: ME, email: 'demo@tomatok.app', displayName: '김토마', photoURL: null };

function clone<T>(v: T): T {
  return structuredClone(v);
}

function pushMessage(roomId: string, senderId: string, draft: MessageDraft): Message {
  const r = rooms.get(roomId)!;
  const at = Date.now();
  const m: Message = {
    id: uid8(),
    senderId,
    type: draft.type,
    text: draft.text,
    images: draft.images,
    video: draft.video,
    ai: draft.ai,
    replyTo: draft.replyTo ?? null,
    mentions: draft.mentions,
    poll: draft.poll,
    via: draft.via,
    reactions: {},
    clientId: uid8(),
    createdAt: at,
  };
  messages.get(roomId)!.push(m);
  if (draft.type !== 'system') {
    r.lastMessage = { id: m.id, text: previewText(draft.type, plainText({ senderId, text: draft.text }), draft.images?.length ?? 0), type: draft.type, senderId, createdAt: at };
    r.lastMessageAt = at;
    for (const u of r.members) if (u !== senderId && u !== TOMATO_ID) r.unread[u] = (r.unread[u] ?? 0) + 1;
    r.reads[senderId] = at;
  }
  delete r.typing[senderId];
  emit(`messages:${roomId}`, `room:${roomId}`, 'rooms');
  return m;
}

// ── 그룹 라운지 흉내: 다른 멤버 캐릭터가 마을을 돌아다니고 가끔 말함 ──
const LOUNGE_LINES = ['여기 분수 예쁘다 ⛲', '안녕 다들 ㅎㅎ', '나 여기 있어!', '산책 중 🍅', '저 집 들어가 보고 싶다', 'ㅋㅋㅋ 귀여워'];
const lounges = new Map<
  string,
  {
    people: Map<string, LoungePresence>;
    goals: Map<string, { x: number; y: number; wait: number }>;
    timer: number;
    watchers: number;
    talkAt: number;
    /** 친구가 나에게 먼저 인사한 시각 (너무 자주 하지 않게) */
    greetedAt: Map<string, number>;
    /** 친구가 실제로 나에게 인사한 시각 */
    wavedAt: Map<string, number>;
    /** 내 옆에서 잠깐 멈춰 있는 친구: until 까지 멈춤, cool 까지는 다시 멈추지 않음(계속 붙어 있지 않게) */
    pause: Map<string, { until: number; cool: number }>;
  }
>();
/** 데모 친구가 나에게 인사 (bot → ME) */
function botGreet(roomId: string, uid: string) {
  const L = lounges.get(roomId);
  const p = L?.people.get(uid);
  if (!L || !p || !L.people.has(ME)) return;
  L.wavedAt.set(uid, Date.now());
  L.people.set(uid, { ...p, at: Date.now(), emote: { k: 'wave', to: ME, n: Date.now() } });
  emit(`lounge:${roomId}`);
}

/** 맵 안에서 걸어갈 수 있는 아무 곳 */
function randomSpot(): { x: number; y: number } {
  for (let i = 0; i < 40; i++) {
    const x = 120 + Math.random() * (WORLD.w - 240);
    const y = 200 + Math.random() * (WORLD.h - 300);
    if (!blocked(x, y)) return { x, y };
  }
  return spawnPoint(String(Math.random()));
}

function loungeTick(roomId: string) {
  const L = lounges.get(roomId);
  const r = rooms.get(roomId);
  if (!L || !r) return;
  const now = Date.now();
  for (const uid of r.members) {
    if (uid === ME || uid === TOMATO_ID) continue;
    let p = L.people.get(uid);
    if (!p) {
      p = { uid, ...toMove(spawnPoint(uid), 0, 0, 'right'), at: now };
      L.people.set(uid, p);
    }
    // 내가 가까이 오면 잠깐(5초) 멈춰서 기다림 (인사할 수 있게). 처음 만나면 가끔 먼저 인사
    const mine = L.people.get(ME);
    const ps = L.pause.get(uid);
    if (mine && Math.hypot(mine.x - p.x, mine.y - p.y) < 130 && (!ps || now > ps.cool)) {
      L.pause.set(uid, { until: now + 5000, cool: now + 14_000 });
      if (now - (L.greetedAt.get(uid) ?? 0) > 30_000) {
        L.greetedAt.set(uid, now);
        if (Math.random() < 0.6) window.setTimeout(() => botGreet(roomId, uid), 700 + Math.random() * 900);
      }
    }
    if (now < (L.pause.get(uid)?.until ?? 0)) {
      L.goals.delete(uid);
      if (isMoving(p)) L.people.set(uid, { ...p, vx: 0, vy: 0, at: now });
      continue;
    }
    let g = L.goals.get(uid);
    if (!g || (Math.hypot(g.x - p.x, g.y - p.y) < 12 && now > g.wait)) {
      const t = randomSpot();
      g = { x: t.x, y: t.y, wait: now + 1500 + Math.random() * 3000 };
      L.goals.set(uid, g);
    }
    const d = Math.hypot(g.x - p.x, g.y - p.y);
    const moving = d >= 12;
    const dx = moving ? (g.x - p.x) / d : 0;
    const dy = moving ? (g.y - p.y) / d : 0;
    const next = moving ? stepMove(p, dx, dy, 0.3) : p;
    if (moving && next.x === p.x && next.y === p.y) L.goals.delete(uid); // 막히면 다른 곳으로
    L.people.set(uid, { uid, ...toMove(next, dx, dy, dx < 0 ? 'left' : dx > 0 ? 'right' : p.dir), at: now, emote: p.emote });
  }
  if (now > L.talkAt) {
    L.talkAt = now + 9000 + Math.random() * 9000;
    const peers = r.members.filter((u) => u !== ME && u !== TOMATO_ID);
    const who = peers[Math.floor(Math.random() * peers.length)];
    if (who) pushMessage(roomId, who, { type: 'text', text: LOUNGE_LINES[Math.floor(Math.random() * LOUNGE_LINES.length)], via: 'lounge' });
  }
  emit(`lounge:${roomId}`);
}

function findMsg(roomId: string, id: string): Message {
  const m = messages.get(roomId)?.find((x) => x.id === id);
  if (!m) throw new Error('메시지를 찾을 수 없어요');
  return m;
}

const CANNED = [
  '오 좋다 ㅎㅎ',
  'ㅇㅋㅇㅋ 👍',
  '헐 대박',
  '잠깐만 확인해볼게!',
  'ㅋㅋㅋㅋ 인정',
  '그거 완전 좋은 생각이다',
  '나중에 자세히 얘기해줘~',
];

/** 상대방 반응 흉내: 읽음 → 입력 중 → 답장 */
function simulatePeers(room: Room) {
  if (room.type !== 'direct' && room.type !== 'group') return;
  const peers = room.members.filter((u) => u !== ME);
  peers.forEach((p, i) => {
    setTimeout(() => {
      room.reads[p] = Date.now();
      emit(`room:${room.id}`);
    }, 900 + i * 700 + Math.random() * 800);
  });
  if (Math.random() < 0.65) {
    const who = peers[Math.floor(Math.random() * peers.length)];
    setTimeout(() => {
      room.typing[who] = Date.now();
      emit(`room:${room.id}`);
    }, 1800);
    setTimeout(() => {
      pushMessage(room.id, who, { type: 'text', text: CANNED[Math.floor(Math.random() * CANNED.length)] });
    }, 3600 + Math.random() * 1500);
  }
}

function tomatoReply(text: string): { reply: string; image?: string } {
  const t = text.replace(/^@토마토\s*/, '');
  if (/그려|그림|이미지|만들어/.test(t)) return { reply: '좋아, 바로 그려볼게! 🎨 잠깐만 기다려줘~', image: t };
  if (/안녕|하이|hello|hi/i.test(t)) return { reply: '안녕안녕! 🍅 오늘 하루는 어땠어? 맛있는 거 먹었어?' };
  if (/날씨/.test(t)) return { reply: '데모 모드라 실시간 검색은 꺼져 있어! 실제 버전에서는 웹 검색으로 지금 날씨를 찾아서 알려줄게 ☀️' };
  if (/뭐 먹|메뉴|배고/.test(t))
    return {
      reply:
        '오늘은 이런 메뉴 어때요? 🍝\n- **토마토 파스타**: 상큼하고 든든해요\n- **김치전**: 비 오는 날엔 *최고*예요\n- ~~라면~~ 어제 먹었잖아요 ㅎㅎ\n\n고르면 `1인분` 레시피도 알려줄게요!',
    };
  if (/비교|정리/.test(t))
    return {
      reply:
        '### 토마토 품종 비교\n| 품종 | 맛 | 추천 요리 |\n|---|---|---|\n| 방울토마토 | 달콤 | 샐러드 |\n| 완숙토마토 | 진한 감칠맛 | 파스타 소스 |\n\n1. 생으로 먹을 땐 **방울토마토**\n2. 익혀 먹을 땐 **완숙토마토**\n   - 소스는 약불에서 오래\n\n> 데모 모드 예시 답변이에요 🍅',
    };
  if (/영어|번역|translate/i.test(t)) return { reply: '문장을 보내주면 자연스럽게 다듬어줄게! 예: "I am so exciting" → "I\'m so excited" ✨' };
  if (/고마|땡큐|thx/i.test(t)) return { reply: '천만에! 언제든 불러줘 🍅' };
  return { reply: `"${t.slice(0, 30)}" 흥미로운 얘기다! 조금 더 들려줄래? (데모 모드 응답이에요 — OpenAI 키를 설정하면 진짜 토마토와 대화할 수 있어요)` };
}

// ── 구현 ─────────────────────────────────────────────────
export const demoApi: Api = {
  mode: 'demo',

  onAuth(cb) {
    queueMicrotask(() => cb(authUser));
    return on('auth', () => cb(authUser));
  },
  async signUpEmail(email) {
    authUser = { uid: ME, email, displayName: null, photoURL: null };
    emit('auth');
  },
  async signInEmail(email) {
    authUser = { uid: ME, email, displayName: null, photoURL: null };
    emit('auth');
  },
  async signInGoogle() {
    authUser = { uid: ME, email: 'demo@tomatok.app', displayName: '김토마', photoURL: null };
    emit('auth');
  },
  async googleIdTokenForDesktop() {
    return 'demo-id-token';
  },
  async signInWithGoogleIdToken() {
    authUser = { uid: ME, email: 'demo@tomatok.app', displayName: '김토마', photoURL: null };
    emit('auth');
  },
  async signOut() {
    authUser = null;
    emit('auth');
  },

  watchProfile(uid, cb) {
    const fire = () => cb(users.has(uid) ? clone(users.get(uid)!) : null);
    queueMicrotask(fire);
    return on(`user:${uid}`, fire);
  },
  watchUsers(uids, cb) {
    const set = new Set(uids);
    const fire = () => cb([...users.values()].filter((u) => set.has(u.uid)).map(clone));
    queueMicrotask(fire);
    return on('users', fire);
  },
  async isTomatokIdAvailable(id) {
    return ![...users.values()].some((u) => u.tomatokId === id.toLowerCase());
  },
  async createProfile({ displayName, tomatokId }) {
    users.set(ME, profile(ME, displayName, tomatokId));
    emit(`user:${ME}`, 'users');
  },
  async updateProfile(patch) {
    const p = users.get(ME)!;
    users.set(ME, { ...p, ...patch, profileUpdatedAt: Date.now() });
    emit(`user:${ME}`, 'users');
  },
  async uploadProfileImage(file) {
    await sleep(300);
    return URL.createObjectURL(file);
  },
  async findUserByTomatokId(id) {
    await sleep(250);
    const q = id.trim().toLowerCase();
    const found = [...users.values()].find((u) => u.tomatokId === q);
    if (found) return clone(found);
    if (q === 'newfriend') {
      const p = profile('u-new', '새친구', 'newfriend', { statusMessage: '반가워요!' });
      users.set(p.uid, p);
      emit('users');
      return clone(p);
    }
    return null;
  },

  watchFriends(cb) {
    const fire = () => cb([...friends.values()].map(clone));
    queueMicrotask(fire);
    return on('friends', fire);
  },
  async addFriend(uid) {
    if (uid === ME) throw new Error('나 자신은 친구로 추가할 수 없어요');
    friends.set(uid, { uid, favorite: false, hidden: false, blocked: false, addedAt: Date.now() });
    emit('friends');
  },
  async syncFriends() {
    /* 데모: 친구 목록이 브라우저 안에만 있어 맞출 상대가 없음 */
  },
  async updateFriend(uid, patch) {
    const f = friends.get(uid);
    if (f) friends.set(uid, { ...f, ...patch });
    emit('friends');
  },

  watchRooms(cb) {
    const fire = () =>
      cb(
        [...rooms.values()]
          .filter((r) => r.members.includes(ME))
          .sort((a, b) => b.lastMessageAt - a.lastMessageAt)
          .map(clone),
      );
    queueMicrotask(fire);
    return on('rooms', fire);
  },
  watchRoomPrefs(cb) {
    const fire = () => cb(Object.fromEntries([...prefs.entries()].map(([k, v]) => [k, clone(v)])));
    queueMicrotask(fire);
    return on('prefs', fire);
  },
  async setRoomPref(roomId, patch) {
    const cur = prefs.get(roomId) ?? { pinned: false, pinnedAt: null, muted: false, hidden: false, clearedAt: null };
    const next = { ...cur, ...patch };
    if ('pinned' in patch) next.pinnedAt = patch.pinned ? Date.now() : null;
    if (patch.clearedAt !== undefined) next.clearedAt = patch.clearedAt ? Date.now() : null;
    prefs.set(roomId, next);
    emit('prefs');
  },
  watchRoom(roomId, cb) {
    const fire = () => cb(rooms.has(roomId) ? clone(rooms.get(roomId)!) : null);
    queueMicrotask(fire);
    return on(`room:${roomId}`, fire);
  },
  async openDirectRoom(other) {
    const [a, b] = [ME, other].sort();
    const id = `dm_${a}_${b}`;
    if (!rooms.has(id)) {
      mkRoom(id, 'direct', [a, b]);
      rooms.get(id)!.lastMessageAt = Date.now();
      emit('rooms');
    }
    if (prefs.get(id)?.hidden) await this.setRoomPref(id, { hidden: false });
    return id;
  },
  async openSelfRoom() {
    return `me_${ME}`;
  },
  async openAiRoom() {
    return `ai_${ME}`;
  },
  async createGroupRoom(memberUids, name) {
    const id = `grp-${uid8()}`;
    const r = mkRoom(id, 'group', [ME, ...memberUids], name?.trim() || null);
    r.lastMessageAt = Date.now();
    r.createdAt = Date.now();
    emit('rooms');
    return id;
  },
  async renameRoom(roomId, name) {
    rooms.get(roomId)!.name = name?.trim() || null;
    emit(`room:${roomId}`, 'rooms');
  },
  async inviteToRoom(room, uids, myName, names) {
    const r = rooms.get(room.id)!;
    r.members = [...new Set([...r.members, ...uids])];
    pushMessage(room.id, ME, { type: 'system', text: `${myName}님이 ${names.join(', ')}님을 초대했습니다.` });
  },
  async leaveRoom(room, myName) {
    if (room.type === 'group') {
      pushMessage(room.id, ME, { type: 'system', text: `${myName}님이 나갔습니다.` });
      const r = rooms.get(room.id)!;
      r.members = r.members.filter((u) => u !== ME);
    }
    await this.setRoomPref(room.id, { hidden: true, clearedAt: Date.now(), pinned: false });
    emit('rooms');
  },
  async markRead(roomId) {
    const r = rooms.get(roomId);
    if (!r) return;
    r.reads[ME] = Date.now();
    r.unread[ME] = 0;
    emit(`room:${roomId}`, 'rooms');
  },
  async setTyping() {
    /* 데모에서는 내 입력 상태를 전파하지 않음 */
  },
  async setNotice(roomId, notice) {
    rooms.get(roomId)!.notice = notice ? { ...notice, createdAt: Date.now() } : null;
    emit(`room:${roomId}`);
  },

  watchMessages(roomId, n, cb) {
    const fire = () => cb((messages.get(roomId) ?? []).slice(-n).map(clone));
    queueMicrotask(fire);
    return on(`messages:${roomId}`, fire);
  },
  watchLounge(roomId, cb) {
    const r = rooms.get(roomId);
    if (!r || r.type !== 'group') {
      queueMicrotask(() => cb([]));
      return () => {};
    }
    let L = lounges.get(roomId);
    if (!L) {
      L = { people: new Map(), goals: new Map(), timer: 0, watchers: 0, talkAt: Date.now() + 4000, greetedAt: new Map(), wavedAt: new Map(), pause: new Map() };
      lounges.set(roomId, L);
    }
    const lounge = L;
    lounge.watchers += 1;
    if (!lounge.timer) lounge.timer = window.setInterval(() => loungeTick(roomId), 300);
    const fire = () => cb([...lounge.people.values()].map((p) => ({ ...p })));
    queueMicrotask(() => {
      loungeTick(roomId);
      fire();
    });
    const off = on(`lounge:${roomId}`, fire);
    return () => {
      off();
      lounge.watchers -= 1;
      if (lounge.watchers <= 0) {
        clearInterval(lounge.timer);
        lounge.timer = 0;
      }
    };
  },
  async setLoungePresence(roomId, move) {
    const L = lounges.get(roomId);
    if (!L) return;
    L.people.set(ME, { uid: ME, ...move, at: Date.now(), emote: L.people.get(ME)?.emote });
    emit(`lounge:${roomId}`);
  },
  async sendLoungeEmote(roomId, emote) {
    const L = lounges.get(roomId);
    const mine = L?.people.get(ME);
    if (!L || !mine) return;
    L.people.set(ME, { ...mine, at: Date.now(), emote: { ...emote } });
    emit(`lounge:${roomId}`);
    // 데모 친구는 인사를 받으면 곧 답인사 → 하이파이브
    // (친구가 방금 먼저 인사했다면 이번 인사로 하이파이브가 됐으니 답인사는 생략)
    if (emote.to !== ME && L.people.has(emote.to) && Date.now() - (L.wavedAt.get(emote.to) ?? 0) > 4000) {
      L.greetedAt.set(emote.to, Date.now());
      L.pause.set(emote.to, { until: Date.now() + 3500, cool: Date.now() + 12_000 }); // 답인사할 동안 멈춤
      window.setTimeout(() => botGreet(roomId, emote.to), 650 + Math.random() * 700);
    }
  },
  async leaveLounge(roomId) {
    lounges.get(roomId)?.people.delete(ME);
    emit(`lounge:${roomId}`);
  },
  async sendMessage(room, draft) {
    const m = pushMessage(room.id, ME, draft);
    simulatePeers(rooms.get(room.id)!);
    return m.id;
  },
  async uploadChatImages(_roomId, images, onProgress) {
    const total = images.length;
    const out = [];
    for (let i = 0; i < images.length; i++) {
      await sleep(120);
      onProgress?.(i + 1, total);
      out.push({ url: URL.createObjectURL(images[i].blob), path: `demo/upload/${uid8()}`, w: images[i].w, h: images[i].h });
    }
    return out;
  },
  async uploadChatVideo(_roomId, video, onProgress) {
    const total = video.blob.size || 1;
    for (const f of [0.35, 0.7, 1]) {
      await sleep(150);
      onProgress?.(total * f, total);
    }
    const contentType = video.blob.type.startsWith('video/') ? video.blob.type : 'video/mp4';
    return {
      url: URL.createObjectURL(video.blob),
      path: `demo/upload/${uid8()}`,
      w: video.w,
      h: video.h,
      duration: video.duration,
      size: video.blob.size,
      contentType,
      poster: video.poster ? { url: URL.createObjectURL(video.poster), path: `demo/upload/${uid8()}` } : null,
    };
  },
  async editMessage(roomId, id, text) {
    Object.assign(findMsg(roomId, id), { text, edited: true, editedAt: Date.now() });
    emit(`messages:${roomId}`);
  },
  async deleteMessage(roomId, id, scope) {
    const m = findMsg(roomId, id);
    if (scope === 'me') m.hiddenFor = [...(m.hiddenFor ?? []), ME];
    else Object.assign(m, { deleted: true, text: '', images: undefined, video: undefined, ai: undefined, poll: undefined });
    emit(`messages:${roomId}`);
  },
  async toggleReaction(roomId, id, emoji) {
    const m = findMsg(roomId, id);
    m.reactions = toggleReactionMap(m.reactions ?? {}, emoji, ME);
    emit(`messages:${roomId}`);
  },
  async votePoll(roomId, id, optionIds) {
    const m = findMsg(roomId, id);
    if (m.poll && !m.poll.closed) m.poll.votes = { ...m.poll.votes, [ME]: optionIds };
    emit(`messages:${roomId}`);
  },
  async closePoll(roomId, id) {
    const m = findMsg(roomId, id);
    if (m.poll) m.poll.closed = true;
    emit(`messages:${roomId}`);
  },

  async askTomato(roomId, messageId, onChunk: (c: TomatoChunk) => void) {
    const src = findMsg(roomId, messageId);
    const { reply, image } = tomatoReply(src.text);
    onChunk({ type: 'status', stage: 'thinking' });
    await sleep(500);
    let acc = '';
    for (const ch of reply) {
      acc += ch;
      onChunk({ type: 'delta', text: ch });
      await sleep(18);
    }
    if (image) {
      onChunk({ type: 'status', stage: 'drawing' });
      await sleep(1600);
      const img = demoAiImage(image, Math.floor(Math.random() * 8), 'square');
      pushMessage(roomId, TOMATO_ID, {
        type: 'ai_image',
        text: '',
        images: [{ url: img.url, path: 'demo/ai', w: img.w, h: img.h }],
        ai: { mode: 'generate', prompt: image, finalPrompt: '(데모) ' + image, style: 'auto', size: '1024x1024', score: 91, model: 'demo' },
      });
    }
    pushMessage(roomId, TOMATO_ID, { type: 'text', text: acc });
  },
  async generateAiImage(req: AiImageRequest, onStage: (s: AiImageStage, attempt: number) => void): Promise<AiImageResult> {
    const stages: AiImageStage[] = ['planning', 'generating', 'reviewing', 'saving'];
    for (const s of stages) {
      onStage(s, 1);
      await sleep(s === 'generating' ? 1800 : 700);
    }
    const img = demoAiImage(req.prompt, Math.floor(Math.random() * 8), req.aspect);
    const score = 88 + Math.floor(Math.random() * 7);
    const finalPrompt = `[데모 모드] ${req.mode === 'edit' ? 'Edit' : 'Create'}: ${req.prompt} — style=${req.style}, aspect=${req.aspect}. 실제 버전에서는 gpt-6.1-terra가 설계한 아트 디렉션 프롬프트가 표시됩니다.`;
    let messageId: string | undefined;
    if (req.post && rooms.has(req.roomId)) {
      messageId = pushMessage(req.roomId, ME, {
        type: 'ai_image',
        text: req.prompt,
        images: [{ url: img.url, path: `demo/ai/${uid8()}`, w: img.w, h: img.h }],
        ai: { mode: req.mode, prompt: req.prompt, finalPrompt, style: req.style, size: `${img.w}x${img.h}`, score, model: 'demo' },
      }).id;
    }
    return {
      messageId,
      url: img.url,
      path: `demo/ai/${uid8()}`,
      w: img.w,
      h: img.h,
      finalPrompt,
      style: req.style,
      size: `${img.w}x${img.h}`,
      model: 'demo',
      score,
      review: { scores: { adherence: score + 2, aesthetics: score, technical: score + 1, composition: score - 1 }, issues: [] },
      attempts: 1,
    };
  },
  async uploadAiSource(file) {
    return URL.createObjectURL(file);
  },
};
