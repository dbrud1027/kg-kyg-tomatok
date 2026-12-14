/**
 * 그룹 라운지(마을 맵) — 움직임·충돌·네트워크 전송 판단 (화면 없이 테스트할 수 있게 분리)
 * 좌표는 맵 그림 픽셀 기준(WORLD). 캐릭터 위치는 발밑 가운데.
 */
import type { LoungeMove, LoungePresence } from './api/types';

export const WORLD = { w: 1536, h: 1024 };
/** 초당 이동 거리(맵 픽셀) */
export const SPEED = 240;
/** 발밑 충돌 반지름 */
export const FOOT_R = 16;
/** 맵 가장자리(울타리·나무 줄) 안쪽 여백 */
export const EDGE = { left: 62, right: 70, top: 150, bottom: 34 };

export type Rect = { x: number; y: number; w: number; h: number };
export type Circle = { x: number; y: number; r: number };

const R = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h });
/** 지나갈 수 없는 곳 (집·나무·덤불·연못·분수·벤치·꽃밭·울타리) — public/lounge/map.webp 그림에 맞춰 잡음 */
export const OBSTACLES: { rects: Rect[]; circles: Circle[] } = {
  rects: [
    // 왼쪽 위 집과 덤불·작은 울타리
    R(80, 150, 240, 210), R(70, 300, 120, 90), R(300, 282, 100, 62), R(265, 160, 70, 55), R(315, 228, 70, 55),
    // 위쪽 가운데 집과 양옆 나무·덤불
    R(470, 120, 150, 100), R(600, 165, 80, 60), R(665, 30, 240, 205), R(885, 160, 85, 65), R(975, 120, 150, 100),
    // 오른쪽 위 집과 덤불
    R(1190, 175, 260, 205), R(1130, 282, 90, 68), R(1355, 320, 130, 85),
    // 오른쪽 나무, 오른쪽 아래 집, 꽃밭, 아래 덤불·울타리
    R(1395, 560, 140, 120), R(1190, 615, 260, 205), R(1060, 772, 195, 92),
    R(860, 825, 200, 150), R(1300, 845, 236, 179), R(855, 890, 681, 134),
    // 왼쪽 아래 울타리·나무·연못·덤불, 왼쪽 나무
    R(0, 885, 688, 139), R(455, 800, 190, 100), R(95, 690, 285, 140), R(135, 645, 160, 60), R(270, 815, 70, 45), R(10, 560, 125, 120),
    // 벤치 두 개, 가운데 분수
    R(293, 388, 132, 57), R(1135, 408, 128, 60), R(615, 405, 330, 140),
  ],
  circles: [],
};
export function setObstacles(o: { rects: Rect[]; circles: Circle[] }) {
  OBSTACLES.rects = o.rects;
  OBSTACLES.circles = o.circles;
}

/** 처음 들어오는 자리: 분수 아래 광장 */
export const SPAWN = { x: 768, y: 690 };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function hitsRect(x: number, y: number, r: number, b: Rect) {
  const cx = clamp(x, b.x, b.x + b.w);
  const cy = clamp(y, b.y, b.y + b.h);
  return (x - cx) ** 2 + (y - cy) ** 2 < r * r;
}

/** 그 자리에 설 수 없으면 true */
export function blocked(x: number, y: number, r = FOOT_R): boolean {
  if (x < EDGE.left || x > WORLD.w - EDGE.right || y < EDGE.top || y > WORLD.h - EDGE.bottom) return true;
  for (const b of OBSTACLES.rects) if (hitsRect(x, y, r, b)) return true;
  for (const c of OBSTACLES.circles) if ((x - c.x) ** 2 + (y - c.y) ** 2 < (r + c.r) ** 2) return true;
  return false;
}

/** WASD·방향키 → 길이 1 이하의 방향 (대각선도 같은 속도) */
export function inputVector(keys: ReadonlySet<string>): { dx: number; dy: number } {
  let dx = 0;
  let dy = 0;
  if (keys.has('left')) dx -= 1;
  if (keys.has('right')) dx += 1;
  if (keys.has('up')) dy -= 1;
  if (keys.has('down')) dy += 1;
  const len = Math.hypot(dx, dy);
  return len ? { dx: dx / len, dy: dy / len } : { dx: 0, dy: 0 };
}

const KEYMAP: Record<string, 'up' | 'down' | 'left' | 'right'> = {
  KeyW: 'up',
  KeyS: 'down',
  KeyA: 'left',
  KeyD: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
};
/** KeyboardEvent.code → 방향 (한글 입력 상태여도 code 는 같음) */
export const keyDir = (code: string) => KEYMAP[code] ?? null;

/** 한 프레임 이동 — 벽에 막히면 가로·세로를 따로 시도해 미끄러지듯 */
export function stepMove(pos: { x: number; y: number }, dx: number, dy: number, dt: number): { x: number; y: number } {
  const step = Math.min(dt, 0.05) * SPEED;
  let { x, y } = pos;
  const nx = x + dx * step;
  const ny = y + dy * step;
  if (!blocked(nx, ny)) return { x: nx, y: ny };
  if (dx && !blocked(nx, y)) x = nx;
  else if (dy && !blocked(x, ny)) y = ny;
  return { x, y };
}

/** 겹치지 않는 시작 자리 (광장 근처에서 나선형으로 찾기) */
export function spawnPoint(seed: string): { x: number; y: number } {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const a0 = (h % 360) * (Math.PI / 180);
  for (let i = 0; i < 400; i++) {
    const r = 30 + i * 4;
    const a = a0 + i * 0.7;
    const x = SPAWN.x + Math.cos(a) * r;
    const y = SPAWN.y + Math.sin(a) * r * 0.7;
    if (!blocked(x, y)) return { x: Math.round(x), y: Math.round(y) };
  }
  return { x: SPAWN.x, y: SPAWN.y };
}

/** 이 시간보다 오래 소식이 없으면 나간 것으로 봄 (가만히 있어도 15초마다 알림) */
export const STALE_MS = 45_000;
export const HEARTBEAT_MS = 15_000;
/** 움직이는 동안 위치를 보내는 간격 */
export const SEND_EVERY_MS = 350;

export const isMoving = (m: Pick<LoungeMove, 'vx' | 'vy'>) => Math.abs(m.vx) > 1 || Math.abs(m.vy) > 1;

/** 방금 보낸 것과 비교해 지금 보내야 하는지 */
export function shouldSend(prev: { move: LoungeMove; at: number } | null, next: LoungeMove, now: number): boolean {
  if (!prev) return true;
  const was = isMoving(prev.move);
  const is = isMoving(next);
  if (was !== is) return true;
  if (prev.move.dir !== next.dir) return true;
  if (is && (Math.sign(prev.move.vx) !== Math.sign(next.vx) || Math.sign(prev.move.vy) !== Math.sign(next.vy))) return true;
  if (is) return now - prev.at >= SEND_EVERY_MS;
  return now - prev.at >= HEARTBEAT_MS;
}

/** 위치를 0.1픽셀 단위로 정리 (규칙의 범위 안으로) */
export function toMove(pos: { x: number; y: number }, dx: number, dy: number, dir: 'left' | 'right'): LoungeMove {
  const r = (v: number) => Math.round(v * 10) / 10;
  return {
    x: r(clamp(pos.x, 0, WORLD.w)),
    y: r(clamp(pos.y, 0, WORLD.h)),
    vx: r(dx * SPEED),
    vy: r(dy * SPEED),
    dir,
  };
}

/**
 * 다른 사람의 지금 위치 추측: 받은 위치에서 속도만큼 조금 더 (최대 0.6초, 그다음엔 멈춤)
 * receivedAt 은 이 기기 시계 기준(서버 시각과 어긋나도 괜찮게)
 */
export function predict(p: LoungeMove, receivedAt: number, now: number): { x: number; y: number } {
  const dt = clamp((now - receivedAt) / 1000, 0, 0.6);
  const x = clamp(p.x + p.vx * dt, EDGE.left, WORLD.w - EDGE.right);
  const y = clamp(p.y + p.vy * dt, EDGE.top, WORLD.h - EDGE.bottom);
  return { x, y };
}

/** 지금 라운지에 있는 사람 (오래된 문서·방 멤버가 아닌 사람 제외) */
export function presentPeople(list: LoungePresence[], members: readonly string[], now: number): LoungePresence[] {
  const set = new Set(members);
  return list.filter((p) => set.has(p.uid) && now - p.at < STALE_MS);
}

/** 친구가 이 거리 안에 오면 Space(인사)가 켜짐. 꺼지는 거리는 조금 더 넓게 잡아 경계에서 깜빡이지 않게 */
export const NEAR_R = 110;
export const NEAR_OUT = 140;

/** 가장 가까운 친구 (없으면 null). 지금 고른 친구는 NEAR_OUT 까지 유지 — 다른 친구가 확실히(20px) 더 가까우면 바꿈 */
export function nearestFriend(
  me: { x: number; y: number },
  others: Iterable<{ uid: string; x: number; y: number }>,
  current: string | null,
): string | null {
  let best: string | null = null;
  let bestD = Infinity;
  let curD = Infinity;
  for (const o of others) {
    const d = Math.hypot(o.x - me.x, o.y - me.y);
    if (o.uid === current) curD = d;
    if (d < bestD) {
      bestD = d;
      best = o.uid;
    }
  }
  if (current && curD <= NEAR_OUT && !(best !== current && bestD <= NEAR_R && bestD < curD - 20)) return current;
  return bestD <= NEAR_R ? best : null;
}

/** 인사 연타 막기 (네트워크 쓰기도 이만큼만) */
export const GREET_COOLDOWN_MS = 900;
/** 서로 이 시간 안에 인사하면 하이파이브 */
export const FIVE_WINDOW_MS = 4000;

/**
 * 인사 기록: from→to 인사를 남기고, 4초 안에 to→from 인사가 있었으면 true(하이파이브).
 * 하이파이브가 되면 두 기록 모두 지워 한 번만 터지게. 시각은 이 기기 기준(기기마다 시계가 달라도 괜찮게)
 */
export function recordGreet(log: Map<string, number>, from: string, to: string, at: number): boolean {
  for (const [k, t] of log) if (at - t > FIVE_WINDOW_MS) log.delete(k);
  const back = log.get(`${to}>${from}`);
  if (back != null && at - back <= FIVE_WINDOW_MS) {
    log.delete(`${to}>${from}`);
    log.delete(`${from}>${to}`);
    return true;
  }
  log.set(`${from}>${to}`, at);
  return false;
}

/**
 * 그룹방 채팅 창 — 라운지 위에 떠 있는 창의 자리(px, 방 화면 기준). 2026-12-14 사용자 요청:
 * 그룹방은 라운지가 기본이고 채팅은 💬 로 띄우는 창. 좁은 화면(휴대폰)은 창 대신 방 화면을 꽉 채움
 */
export type WinRect = { x: number; y: number; w: number; h: number };
/** 이보다 좁은 방 화면(휴대폰)은 꽉 채움 — 데스크톱 앱 기본 크기(방 화면 약 610px)에서도 떠 있는 창이 되게 */
export const CHAT_WIN_FILL_BELOW = 480;
export const CHAT_WIN_MIN = { w: 320, h: 340 };
/** 처음 자리: 오른쪽 위. 아래 라운지 말하기 칸(약 57px)은 끌거나 키워도 가리지 않게 늘 비워 둠 */
const WIN_GAP = 12;
const WIN_BOTTOM = 68;
export function defaultChatWindow(area: { w: number; h: number }): WinRect {
  const w = Math.min(440, area.w - WIN_GAP * 2);
  const h = Math.max(CHAT_WIN_MIN.h, area.h - WIN_GAP - WIN_BOTTOM);
  return clampChatWindow({ x: area.w - w - WIN_GAP, y: WIN_GAP, w, h }, area);
}
/** 방 화면 안(아래 말하기 칸 위)에 다 들어오게 — 크기는 최소~들어갈 수 있는 만큼, 자리는 가장자리 8px 안쪽 */
export function clampChatWindow(r: WinRect, area: { w: number; h: number }): WinRect {
  const m = 8;
  const maxW = Math.max(0, area.w - m * 2);
  const maxH = Math.max(0, area.h - m - WIN_BOTTOM);
  const w = Math.round(clamp(r.w, Math.min(CHAT_WIN_MIN.w, maxW), maxW));
  const h = Math.round(clamp(r.h, Math.min(CHAT_WIN_MIN.h, maxH), maxH));
  return {
    x: Math.round(clamp(r.x, m, Math.max(m, area.w - w - m))),
    y: Math.round(clamp(r.y, m, Math.max(m, area.h - WIN_BOTTOM - h))),
    w,
    h,
  };
}

/** 카메라: 내 캐릭터를 가운데 두되 맵 밖은 보이지 않게 */
export function cameraOffset(me: { x: number; y: number }, view: { w: number; h: number }, scale: number): { x: number; y: number } {
  const ww = WORLD.w * scale;
  const wh = WORLD.h * scale;
  const x = ww <= view.w ? (view.w - ww) / 2 : clamp(view.w / 2 - me.x * scale, view.w - ww, 0);
  const y = wh <= view.h ? (view.h - wh) / 2 : clamp(view.h / 2 - me.y * scale, view.h - wh, 0);
  return { x, y };
}
