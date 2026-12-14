/**
 * 그룹 라운지 — 귀여운 마을 맵을 WASD(방향키)로 돌아다니며 실시간으로 이야기하는 공간
 *  - 그룹방을 열면 이 라운지가 방 화면 전체를 채우는 기본 화면. 채팅은 아래 💬 버튼으로 라운지 위에 띄우는 창
 *    (features/chat/ChatWindow.tsx, ?chat=1). 2026-12-14 사용자 요청 — 그 전의 '채팅 위에 붙는 칸' 방식은 걷어 냄
 *  - 키보드: WASD·방향키 걷기, Enter → 아래 말하기 칸, Space → 인사, Esc → 채팅 창 닫기.
 *    입력칸·채팅 창·다른 창(대화상자) 안에 있을 때는 라운지로 가지 않음
 *  - 말하기 칸: 보낸 뒤에도 그대로 있어 계속 이어서 말할 수 있고, 빈 칸에서 Enter·Esc 를 누르면 다시 걷기
 *  - 위치: rooms/{id}/lounge/{uid} (움직일 때 0.35초마다, 가만히 있으면 15초마다). 다른 사람은 속도로 사이를 추측해 부드럽게
 *  - 말하기: 그 방의 일반 메시지 → 채팅창에도 그대로 남음. 라운지에선 머리 위 말풍선으로
 *  - 상호작용: 친구 가까이 가면 Space(터치 화면은 인사 버튼)로 인사. 서로 4초 안에 인사하면 하이파이브
 *  - 그림(맵·캐릭터·아이콘)은 ChatGPT로 만든 것 (web/public/lounge/)
 *  - 배경음악: lib/loungeBgm.ts (직접 작곡·합성한 오르골 곡). 들어오면 바로(브라우저가 막으면 첫 클릭·키 입력 때),
 *    ♪ 버튼으로 끄고 켬, 기기에 기억
 */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { api, type LoungeMove, type LoungePresence, type Message, type Room } from '../../lib/api';
import { Avatar, defaultAvatarFor } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { useMe } from '../../state/auth';
import { useData } from '../../state/data';
import { useUi } from '../../state/ui';
import { plainText } from '../../lib/markdown';
import {
  GREET_COOLDOWN_MS,
  WORLD,
  cameraOffset,
  inputVector,
  isMoving,
  keyDir,
  nearestFriend,
  predict,
  presentPeople,
  recordGreet,
  shouldSend,
  spawnPoint,
  stepMove,
  toMove,
} from '../../lib/lounge';
import { createLoungeBgm, type LoungeBgm } from '../../lib/loungeBgm';
import '../../styles/lounge.css';

const ASSET = {
  map: '/lounge/map.webp?v=2',
  front: '/lounge/avatar-front.png?v=1',
  side: '/lounge/avatar-side.png?v=1',
  icon: '/lounge/icon.png?v=1',
  greet: '/lounge/greet.png?v=1', // 손 흔드는 토마토색 크레용 벙어리장갑 (인사 표시·인사 버튼·인사할 때 머리 위)
};
const BUBBLE_MS = 6500;
const BGM_KEY = 'tomatok-lounge-bgm';
const readBgmPref = () => {
  try {
    return localStorage.getItem(BGM_KEY) !== 'off';
  } catch {
    return true;
  }
};
type Dir = 'up' | 'down' | 'left' | 'right';
type Remote = { p: LoungePresence; recvAt: number; x: number; y: number };
type Bubble = { id: string; text: string; until: number };
type Emote = { id: number; kind: 'wave' | 'five' };
type Burst = { id: number; x: number; y: number };
/** from: 나에게 인사한 사람 — 그 사람이 지금 가까이 있는지에 따라 안내가 바뀜 */
type Notice = { id: number; text: string; from?: string };

/** 화면에 맵을 얼마나 크게: 약 980×640 이 보이게, 세로 화면(휴대폰)은 맵 높이를 꽉 채움 */
const scaleFor = (w: number, h: number) => Math.min(1.15, Math.max(0.5, Math.min(w / 980, h / 640), Math.min(h / WORLD.h, 1.15)));

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
/** 채팅 창·대화상자(모달·이모티콘·사진 보기 등) 안 — 키를 라운지로 보내지 않음 */
const elsewhere = (t: EventTarget | null) => t instanceof Element && !!t.closest('.chat-window, [role="dialog"]');

function bubbleText(m: Message): string {
  if (m.type === 'emoticon') return '(이모티콘)';
  if (m.type === 'images') return '(사진)';
  const t = plainText(m).replace(/\s+/g, ' ').trim();
  return t.length > 90 ? `${t.slice(0, 89)}…` : t;
}

export interface LoungeProps {
  room: Room;
  /** 💬 채팅 창이 떠 있는지 */
  chatOpen: boolean;
  /** 채팅 창이 닫혀 있는 동안 온 메시지 수 (💬 배지) */
  chatUnread: number;
  onToggleChat(): void;
}

export function Lounge({ room, chatOpen, chatUnread, onToggleChat }: LoungeProps) {
  const me = useMe();
  const { user, roomTitle } = useData();
  const { toast } = useUi();
  const title = roomTitle(room);

  const viewRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const avatarEls = useRef(new Map<string, HTMLDivElement>());
  const bubbleEls = useRef(new Map<string, HTMLDivElement>());
  const keys = useRef(new Set<Dir>());
  const pos = useRef(spawnPoint(me.uid));
  const facing = useRef<'left' | 'right'>('right');
  const remotes = useRef(new Map<string, Remote>());
  const lastList = useRef<LoungePresence[]>([]);
  const lastSent = useRef<{ move: LoungeMove; at: number } | null>(null);
  const sendFailed = useRef(false);
  const enteredAt = useRef(Date.now());
  const bubbled = useRef(new Set<string>());
  const greetLog = useRef(new Map<string, number>());
  const lastGreetAt = useRef(0);
  const sentAt = useRef(0);
  const seq = useRef(0);
  const nearRef = useRef<string | null>(null);

  const [present, setPresent] = useState<string[]>([]);
  const [log, setLog] = useState<Message[]>([]);
  const [bubbles, setBubbles] = useState<Record<string, Bubble>>({});
  const [emotes, setEmotes] = useState<Record<string, Emote>>({});
  const [bursts, setBursts] = useState<Burst[]>([]);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [near, setNear] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [hint, setHint] = useState(true);
  /** 지금 키가 지도로 가는지 (입력칸·채팅 창에 있으면 아님) — Space 인사 표시용 */
  const [keysHere, setKeysHere] = useState(true);
  // 터치 화면은 방향 버튼·인사 버튼과 겹치지 않게 대화 기록을 접어 둔 채 시작 (💬 로 채팅 창을 열면 다 보임)
  const [logOpen, setLogOpen] = useState(() => !(window.matchMedia?.('(pointer: coarse)').matches ?? false));
  const [bgmOn, setBgmOn] = useState(readBgmPref);
  const bgm = useRef<LoungeBgm | null>(null);
  const bgmOnRef = useRef(bgmOn);
  const coarse = useMemo(() => window.matchMedia?.('(pointer: coarse)').matches ?? false, []);
  const membersKey = room.members.join(',');

  const nameOf = useCallback((uid: string) => (uid === me.uid ? me.displayName : (user(uid)?.displayName ?? '친구')), [me, user]);

  // 키보드·네트워크 콜백에서 최신 값을 쓰려고 ref 로 들고 있음
  const live = useRef({ chatOpen, onToggleChat, nameOf, greet: () => {}, onGreet: (_from: string, _to: string) => {} });
  useEffect(() => {
    live.current.chatOpen = chatOpen;
    live.current.onToggleChat = onToggleChat;
    live.current.nameOf = nameOf;
  });

  // ── 인사·하이파이브 표시 ──
  const showEmote = useCallback((uid: string, kind: Emote['kind']) => {
    const id = ++seq.current;
    setEmotes((cur) => ({ ...cur, [uid]: { id, kind } }));
    window.setTimeout(
      () =>
        setEmotes((cur) => {
          if (cur[uid]?.id !== id) return cur;
          const next = { ...cur };
          delete next[uid];
          return next;
        }),
      kind === 'five' ? 1700 : 1500,
    );
  }, []);
  const say = useCallback((t: string, from?: string) => {
    const id = ++seq.current;
    setNotice({ id, text: t, from });
    window.setTimeout(() => setNotice((cur) => (cur?.id === id ? null : cur)), 3400);
  }, []);
  const where = useCallback(
    (uid: string) => (uid === me.uid ? pos.current : remotes.current.get(uid) ?? null),
    [me.uid],
  );
  const onGreet = useCallback(
    (from: string, to: string) => {
      showEmote(from, 'wave');
      const mutual = recordGreet(greetLog.current, from, to, Date.now());
      const name = live.current.nameOf;
      if (mutual) {
        window.setTimeout(() => {
          showEmote(from, 'five');
          showEmote(to, 'five');
          const a = where(from);
          const b = where(to);
          if (a && b) {
            const id = ++seq.current;
            setBursts((cur) => [...cur, { id, x: (a.x + b.x) / 2, y: Math.min(a.y, b.y) - 70 }]);
            window.setTimeout(() => setBursts((cur) => cur.filter((x) => x.id !== id)), 1300);
          }
          if (from === me.uid || to === me.uid) say(`🙌 ${name(from === me.uid ? to : from)}님과 하이파이브!`);
        }, 380);
      } else if (to === me.uid) {
        say(`👋 ${name(from)}님이 인사했어요`, from);
      }
    },
    [showEmote, say, where, me.uid],
  );

  const greet = useCallback(() => {
    const to = nearRef.current;
    if (!to) return;
    const now = Date.now();
    if (now - lastGreetAt.current < GREET_COOLDOWN_MS) return;
    lastGreetAt.current = now;
    setHint(false);
    onGreet(me.uid, to);
    api.sendLoungeEmote(room.id, { k: 'wave', to, n: now }).catch(() => {});
  }, [onGreet, me.uid, room.id]);
  useEffect(() => {
    live.current.greet = greet;
    live.current.onGreet = onGreet;
  }, [greet, onGreet]);

  // ── 접속한 사람들 ──
  const applyPresence = useCallback(
    (list: LoungePresence[]) => {
      lastList.current = list;
      const now = performance.now();
      const fresh = presentPeople(list, room.members, Date.now()).filter((p) => p.uid !== me.uid);
      const map = remotes.current;
      const seen = new Set<string>();
      for (const p of fresh) {
        seen.add(p.uid);
        const prev = map.get(p.uid);
        if (!prev) {
          map.set(p.uid, { p, recvAt: now, x: p.x, y: p.y }); // 처음 보는 사람의 지난 인사는 다시 보여 주지 않음
          continue;
        }
        const waved = !!p.emote && p.emote.n !== prev.p.emote?.n;
        if (waved || prev.p.at !== p.at || prev.p.x !== p.x || prev.p.y !== p.y || prev.p.vx !== p.vx || prev.p.vy !== p.vy) {
          prev.p = p;
          prev.recvAt = now;
        }
        if (waved && p.emote) live.current.onGreet(p.uid, p.emote.to);
      }
      for (const uid of [...map.keys()]) if (!seen.has(uid)) map.delete(uid);
      const next = [...seen].sort();
      setPresent((cur) => (cur.join(',') === next.join(',') ? cur : next));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [membersKey, me.uid],
  );
  useEffect(() => api.watchLounge(room.id, applyPresence), [room.id, applyPresence]);
  // 소식이 끊긴 사람(창을 그냥 닫은 경우 등)은 주기적으로 걸러 냄
  useEffect(() => {
    const t = window.setInterval(() => applyPresence(lastList.current), 5000);
    return () => clearInterval(t);
  }, [applyPresence]);

  // ── 메시지: 아래 대화 기록 + 라운지에 들어온 뒤 온 말은 머리 위 말풍선 ──
  useEffect(
    () =>
      api.watchMessages(room.id, 40, (msgs) => {
        const vis = msgs.filter((m) => !m.deleted && m.type !== 'system' && !m.hiddenFor?.includes(me.uid));
        setLog(vis.slice(-30));
        const now = Date.now();
        const fresh = vis.filter((m) => !bubbled.current.has(m.id) && m.createdAt >= enteredAt.current - 1500);
        if (!fresh.length) return;
        fresh.forEach((m) => bubbled.current.add(m.id));
        setBubbles((cur) => {
          const next = { ...cur };
          for (const m of fresh) next[m.senderId] = { id: m.id, text: bubbleText(m), until: now + BUBBLE_MS };
          return next;
        });
      }),
    [room.id, me.uid],
  );
  useEffect(() => {
    const t = window.setInterval(() => {
      const now = Date.now();
      setBubbles((cur) => {
        const keep = Object.entries(cur).filter(([, b]) => b.until > now);
        return keep.length === Object.keys(cur).length ? cur : Object.fromEntries(keep);
      });
    }, 500);
    return () => clearInterval(t);
  }, []);

  // ── 배경음악 ──
  // 방을 연 동작으로 바로 시작. 브라우저가 막았으면(새로고침 등) 첫 클릭·키 입력 때 시작
  useEffect(() => {
    const b = createLoungeBgm();
    bgm.current = b;
    if (bgmOnRef.current) b.start();
    const unlock = () => {
      if (bgmOnRef.current && b.state() !== 'running') b.start();
    };
    const onVis = () => b.setPaused(document.hidden);
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      document.removeEventListener('visibilitychange', onVis);
      b.dispose();
      bgm.current = null;
    };
  }, []);
  const toggleBgm = () => {
    const on = !bgmOn;
    setBgmOn(on);
    bgmOnRef.current = on;
    try {
      localStorage.setItem(BGM_KEY, on ? 'on' : 'off');
    } catch {
      /* 저장 못 해도 이번엔 적용 */
    }
    bgm.current?.setMuted(!on);
    if (on) bgm.current?.start();
  };

  // ── 걷기 ↔ 말하기 ──
  const walk = useCallback(() => {
    keys.current.clear();
    viewRef.current?.focus({ preventScroll: true });
  }, []);
  // 처음 들어왔을 때·채팅 창을 닫았을 때 → 바로 걸을 수 있게 지도로 (터치 화면은 화면 키보드가 뜨지 않게 그대로)
  useEffect(() => {
    if (!chatOpen && !coarse) walk();
  }, [chatOpen, coarse, walk]);
  useEffect(() => {
    const check = () =>
      window.setTimeout(() => {
        const a = document.activeElement;
        setKeysHere(!(typing(a) || elsewhere(a)));
      }, 0);
    document.addEventListener('focusin', check);
    document.addEventListener('focusout', check);
    return () => {
      document.removeEventListener('focusin', check);
      document.removeEventListener('focusout', check);
    };
  }, []);

  // ── 키보드: WASD·방향키로 이동, Enter 로 말하기, Space 로 인사, Esc 로 채팅 창 닫기 ──
  // 어디서든 동작하되 입력칸·채팅 창·대화상자 안에서는 그쪽 키로 둠
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (typing(e.target) || elsewhere(e.target)) return;
      const L = live.current;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target instanceof HTMLButtonElement && (e.key === 'Enter' || e.code === 'Space')) return; // 버튼은 버튼대로
      const d = keyDir(e.code);
      if (d) {
        e.preventDefault();
        keys.current.add(d);
        setHint(false);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        keys.current.clear();
        inputRef.current?.focus();
      } else if (e.code === 'Space') {
        e.preventDefault();
        if (!e.repeat) L.greet();
      } else if (e.key === 'Escape' && L.chatOpen) {
        e.preventDefault();
        L.onToggleChat();
      }
    };
    const up = (e: KeyboardEvent) => {
      const d = keyDir(e.code);
      if (d) keys.current.delete(d);
    };
    const clear = () => keys.current.clear();
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', clear);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', clear);
    };
  }, []);

  // ── 나가기: 내 위치 문서 지움 ──
  useEffect(() => {
    const leave = () => {
      lastSent.current = null;
      void api.leaveLounge(room.id).catch(() => {});
    };
    window.addEventListener('pagehide', leave);
    return () => {
      window.removeEventListener('pagehide', leave);
      leave();
    };
  }, [room.id]);

  // ── 매 프레임: 이동·카메라·위치 보내기·가까운 친구 ──
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const place = (uid: string, x: number, y: number, walking: boolean, dir: 'left' | 'right', face: 'side' | 'front') => {
      const el = avatarEls.current.get(uid);
      if (el) {
        el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
        const z = String(Math.round(y));
        if (el.style.zIndex !== z) el.style.zIndex = z;
        const w = walking ? '1' : '0';
        if (el.dataset.walk !== w) el.dataset.walk = w;
        if (el.dataset.dir !== dir) el.dataset.dir = dir;
        if (el.dataset.face !== face) el.dataset.face = face;
      }
      const b = bubbleEls.current.get(uid);
      if (b) b.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    };
    const frame = (t: number) => {
      const dt = Math.min(0.05, Math.max(0, (t - last) / 1000));
      last = t;
      const view = viewRef.current;
      const world = worldRef.current;
      if (view && world) {
        const { dx, dy } = inputVector(keys.current);
        const moving = dx !== 0 || dy !== 0;
        if (moving) {
          pos.current = stepMove(pos.current, dx, dy, dt);
          if (dx) facing.current = dx < 0 ? 'left' : 'right';
        }
        place(me.uid, pos.current.x, pos.current.y, moving, facing.current, moving && Math.abs(dx) >= Math.abs(dy) ? 'side' : 'front');

        const now = performance.now();
        const k = 1 - Math.exp(-14 * dt);
        const others: { uid: string; x: number; y: number }[] = [];
        for (const [uid, r] of remotes.current) {
          const target = predict(r.p, r.recvAt, now);
          if (Math.hypot(target.x - r.x, target.y - r.y) > 320) {
            r.x = target.x;
            r.y = target.y;
          } else {
            r.x += (target.x - r.x) * k;
            r.y += (target.y - r.y) * k;
          }
          const walking = isMoving(r.p) && now - r.recvAt < 900;
          place(uid, r.x, r.y, walking, r.p.dir, walking && Math.abs(r.p.vx) >= Math.abs(r.p.vy) ? 'side' : 'front');
          others.push({ uid, x: r.x, y: r.y });
        }
        const n = nearestFriend(pos.current, others, nearRef.current);
        if (n !== nearRef.current) {
          nearRef.current = n;
          setNear(n);
        }

        const vw = view.clientWidth;
        const vh = view.clientHeight;
        if (vw > 0 && vh > 0) {
          const s = scaleFor(vw, vh);
          const cam = cameraOffset(pos.current, { w: vw, h: vh }, s);
          world.style.transform = `translate(${cam.x.toFixed(1)}px, ${cam.y.toFixed(1)}px) scale(${s.toFixed(3)})`;
        }

        const mv = toMove(pos.current, dx, dy, facing.current);
        const nowMs = Date.now();
        if (shouldSend(lastSent.current, mv, nowMs)) {
          lastSent.current = { move: mv, at: nowMs };
          api.setLoungePresence(room.id, mv).catch(() => {
            if (sendFailed.current) return;
            sendFailed.current = true;
            toast('라운지 위치를 보내지 못했어요. 다른 사람에게 내 캐릭터가 안 보일 수 있어요');
          });
        }
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [room.id, me.uid, toast]);

  // 안내 문구: 들어오자마자 보여 주고 9초 뒤(또는 처음 움직일 때) 숨김
  useEffect(() => {
    if (!hint) return;
    const t = window.setTimeout(() => setHint(false), 9000);
    return () => clearTimeout(t);
  }, [hint]);

  async function send() {
    const t = text.trim();
    if (!t) return;
    setText(''); // 입력창은 그대로 — 계속 이어서 말할 수 있게 (빈 칸에서 Enter 를 누르면 다시 걷기)
    sentAt.current = Date.now();
    try {
      await api.sendMessage(room, { type: 'text', text: t.slice(0, 1000), via: 'lounge' });
    } catch {
      toast('메시지를 보내지 못했어요');
      setText(t);
    }
  }
  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void send();
    inputRef.current?.focus();
  }
  function onInputKey(e: ReactKeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return; // 한글 조합 중
    if (e.key === 'Enter') {
      e.preventDefault();
      if (text.trim()) void send();
      else if (Date.now() - sentAt.current > 300) walk(); // (한글 입력기에서 Enter 가 두 번 들어오는 경우는 무시)
    } else if (e.key === 'Escape') {
      e.preventDefault();
      walk();
    }
  }

  const people = [me.uid, ...present];
  const bindAvatar = (uid: string) => (el: HTMLDivElement | null) => {
    if (!el) return void avatarEls.current.delete(uid);
    avatarEls.current.set(uid, el);
    const r = uid === me.uid ? pos.current : remotes.current.get(uid);
    if (r) el.style.transform = `translate(${r.x}px, ${r.y}px)`;
  };
  const bindBubble = (uid: string) => (el: HTMLDivElement | null) => {
    if (!el) return void bubbleEls.current.delete(uid);
    bubbleEls.current.set(uid, el);
    const r = uid === me.uid ? pos.current : remotes.current.get(uid);
    if (r) el.style.transform = `translate(${r.x}px, ${r.y}px)`;
  };
  const press = (d: Dir, on: boolean) => {
    if (on) keys.current.add(d);
    else keys.current.delete(d);
    setHint(false);
  };
  /** 라운지 버튼은 마우스로 눌러도 포커스를 가져가지 않게 (Space·WASD 가 계속 지도로 가도록) */
  const keepFocus = (e: { preventDefault(): void }) => e.preventDefault();

  const bgmButton = (
    <button
      className={`lounge-bgm${bgmOn ? ' on' : ''}`}
      onClick={toggleBgm}
      onMouseDown={keepFocus}
      aria-pressed={bgmOn}
      aria-label={bgmOn ? '배경음악 끄기' : '배경음악 켜기'}
      title={bgmOn ? '배경음악 끄기' : '배경음악 켜기'}
    >
      <span aria-hidden>♪</span>
      {!bgmOn && <i aria-hidden />}
    </button>
  );
  const faces = (size: number) => (
    <div className="lounge-faces" aria-label="접속한 사람">
      {people.slice(0, 6).map((uid) => (
        <Avatar key={uid} user={uid === me.uid ? me : (user(uid) ?? { uid, displayName: nameOf(uid), photoURL: null })} size={size} />
      ))}
    </div>
  );

  return (
    <div className="lounge" role="region" aria-label={`${title} 라운지`}>
      <div
        className="lounge-view"
        ref={viewRef}
        tabIndex={0}
        aria-label="라운지 지도 — 방향키·WASD 로 걷기, Enter 로 말하기, 친구 옆에서 Space 로 인사"
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) keys.current.clear();
        }}
        onPointerDown={(e) => {
          if (e.target instanceof HTMLElement && e.target.closest('button')) return;
          if (document.activeElement !== viewRef.current) walk();
        }}
      >
        <div className="lounge-world" ref={worldRef} style={{ width: WORLD.w, height: WORLD.h }}>
          <img className="lounge-map" src={ASSET.map} alt="" draggable={false} />
          {people.map((uid) => {
            const prof = uid === me.uid ? me : user(uid);
            const em = emotes[uid];
            return (
              <div
                key={uid}
                ref={bindAvatar(uid)}
                className={`lg-avatar${uid === me.uid ? ' me' : ''}`}
                data-face="front"
                data-dir="right"
                data-emote={em?.kind}
              >
                <div className="lg-body" key={em ? `e${em.id}` : 'body'}>
                  <img className="lg-front" src={ASSET.front} alt="" draggable={false} />
                  <img className="lg-side" src={ASSET.side} alt="" draggable={false} />
                </div>
                {em && (
                  <div key={em.id} className={`lg-emote ${em.kind}`} aria-hidden>
                    {em.kind === 'wave' ? <img src={ASSET.greet} alt="" draggable={false} /> : '🙌'}
                  </div>
                )}
                <div className="lg-name">
                  <img src={prof?.photoURL || defaultAvatarFor(uid)} alt="" draggable={false} />
                  <span>{uid === me.uid ? `${nameOf(uid)} (나)` : nameOf(uid)}</span>
                </div>
                {uid === near && (keysHere || coarse) && (
                  <div className="lg-prompt" aria-hidden>
                    <img src={ASSET.greet} alt="" draggable={false} />
                    인사
                    {!coarse && <small>Space</small>}
                  </div>
                )}
              </div>
            );
          })}
          {bursts.map((b) => (
            <div key={b.id} className="lg-burst" style={{ transform: `translate(${b.x}px, ${b.y}px)` }} aria-hidden>
              <span className="lg-burst-ring" />
              <b>하이파이브!</b>
            </div>
          ))}
          <div className="lg-bubbles">
            {people.map((uid) =>
              bubbles[uid] ? (
                <div key={uid} ref={bindBubble(uid)} className="lg-bubble-anchor">
                  <div key={bubbles[uid].id} className="lg-bubble">
                    {bubbles[uid].text}
                  </div>
                </div>
              ) : null,
            )}
          </div>
        </div>

        <div className="lounge-bar">
          <span className="lounge-chip">
            <img src={ASSET.icon} alt="" onError={(e) => (e.currentTarget.hidden = true)} />
            라운지 · {people.length}명
            {faces(22)}
          </span>
          {bgmButton}
        </div>

        {notice && (
          <div key={notice.id} className="lounge-notice" role="status">
            {notice.text}
            {notice.from && <small>{near === notice.from ? (coarse ? '인사 버튼으로 답해 봐요' : 'Space 로 답해 봐요') : '가까이 가서 답해 봐요'}</small>}
          </div>
        )}

        {hint && !notice && (
          <div className="lounge-hint">
            <b>{coarse ? '◀▲▶' : 'WASD'}</b> 걷기 · <b>Enter</b> 말하기 · 친구 옆에서 <b>{coarse ? '인사 버튼' : 'Space'}</b> 인사
          </div>
        )}

        <section className={`lounge-log${logOpen ? '' : ' folded'}`} aria-label="라운지 대화">
          <button className="lounge-log-toggle" onClick={() => setLogOpen((v) => !v)} onMouseDown={keepFocus} aria-expanded={logOpen}>
            대화 {logOpen ? '접기' : '보기'}
          </button>
          {logOpen && (
            <ol>
              {log.slice(-6).map((m) => (
                <li key={m.id}>
                  <b>{nameOf(m.senderId)}</b> {bubbleText(m)}
                </li>
              ))}
            </ol>
          )}
        </section>

        {coarse && (
          <div className="lounge-pad" aria-label="이동 버튼">
            {(['up', 'left', 'right', 'down'] as Dir[]).map((d) => (
              <button
                key={d}
                className={`pad-${d}`}
                aria-label={{ up: '위로', down: '아래로', left: '왼쪽으로', right: '오른쪽으로' }[d]}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  press(d, true);
                }}
                onPointerUp={() => press(d, false)}
                onPointerCancel={() => press(d, false)}
                onContextMenu={(e) => e.preventDefault()}
              >
                {{ up: '▲', down: '▼', left: '◀', right: '▶' }[d]}
              </button>
            ))}
          </div>
        )}
        {coarse && near && (
          <button className="lounge-greet" onClick={greet} aria-label={`${nameOf(near)}님에게 인사`}>
            <img src={ASSET.greet} alt="" draggable={false} />
            <span>인사</span>
          </button>
        )}
      </div>

      <form className="lounge-input" onSubmit={onSubmit}>
        <button
          type="button"
          className={`lounge-chat-btn${chatOpen ? ' on' : ''}`}
          onClick={onToggleChat}
          onMouseDown={keepFocus}
          aria-pressed={chatOpen}
          aria-label={chatOpen ? '채팅 창 닫기' : `채팅 창 열기${chatUnread ? ` · 새 메시지 ${chatUnread}개` : ''}`}
          title={chatOpen ? '채팅 창 닫기' : '채팅 창 열기 — 지난 대화·사진·이모티콘'}
        >
          <Icon name="chat" size={20} />
          <span className="lbl">채팅</span>
          {!chatOpen && chatUnread > 0 && <i className="lounge-chat-badge">{chatUnread > 99 ? '99+' : chatUnread}</i>}
        </button>
        <input
          ref={inputRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onInputKey}
          onFocus={() => keys.current.clear()}
          placeholder="말하기 — 계속 이어서 칠 수 있어요 (빈 칸에서 Enter = 다시 걷기)"
          maxLength={1000}
          aria-label="라운지에서 말하기"
          enterKeyHint="send"
        />
        <button className={`send-btn${text.trim() ? ' ready' : ''}`} type="submit" disabled={!text.trim()} onMouseDown={keepFocus} aria-label="보내기">
          <Icon name="send" size={20} stroke={2.4} />
        </button>
      </form>
    </div>
  );
}
