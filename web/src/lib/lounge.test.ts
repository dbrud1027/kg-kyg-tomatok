import { describe, expect, it } from 'vitest';
import {
  EDGE,
  SEND_EVERY_MS,
  HEARTBEAT_MS,
  SPEED,
  WORLD,
  blocked,
  cameraOffset,
  inputVector,
  keyDir,
  predict,
  presentPeople,
  shouldSend,
  spawnPoint,
  stepMove,
  toMove,
  nearestFriend,
  NEAR_R,
  NEAR_OUT,
  recordGreet,
  FIVE_WINDOW_MS,
  defaultChatWindow,
  clampChatWindow,
  CHAT_WIN_MIN,
} from './lounge';

describe('lounge movement', () => {
  it('WASD·방향키 → 방향, 대각선도 같은 속도', () => {
    expect(keyDir('KeyW')).toBe('up');
    expect(keyDir('ArrowLeft')).toBe('left');
    expect(keyDir('KeyQ')).toBeNull();
    const v = inputVector(new Set(['up', 'right']));
    expect(Math.hypot(v.dx, v.dy)).toBeCloseTo(1);
    expect(inputVector(new Set(['left', 'right']))).toEqual({ dx: 0, dy: 0 });
  });

  it('시작 자리는 막힌 곳이 아니고, 사람마다 조금씩 다름', () => {
    const a = spawnPoint('alice');
    const b = spawnPoint('bob');
    expect(blocked(a.x, a.y)).toBe(false);
    expect(blocked(b.x, b.y)).toBe(false);
    expect(a).not.toEqual(b);
  });

  it('맵 밖·분수·집으로는 못 들어감, 벽을 따라 미끄러짐', () => {
    expect(blocked(10, 500)).toBe(true); // 왼쪽 울타리
    expect(blocked(780, 470)).toBe(true); // 분수
    expect(blocked(780, 120)).toBe(true); // 위 가운데 집
    expect(blocked(768, 690)).toBe(false); // 광장
    // 분수 바로 아래에서 위로 걸으면 멈추고, 대각선이면 옆으로 미끄러짐
    let p = { x: 780, y: 545 + 17 };
    p = stepMove(p, 0, -1, 0.05);
    expect(p.y).toBeGreaterThanOrEqual(545 + 16);
    const q = stepMove({ x: 780, y: 562 }, Math.SQRT1_2, -Math.SQRT1_2, 0.05);
    expect(q.x).toBeGreaterThan(780);
    // 한 프레임 이동 거리 = 속도 × 시간 (최대 0.05초)
    const r = stepMove({ x: 768, y: 690 }, 1, 0, 1);
    expect(r.x - 768).toBeCloseTo(SPEED * 0.05);
  });
});

describe('lounge network', () => {
  const still = toMove({ x: 768, y: 690 }, 0, 0, 'right');
  const walk = toMove({ x: 768, y: 690 }, 1, 0, 'right');
  it('처음, 멈춤↔걷기, 방향 바뀜은 바로 보냄', () => {
    expect(shouldSend(null, still, 0)).toBe(true);
    expect(shouldSend({ move: still, at: 0 }, walk, 10)).toBe(true);
    expect(shouldSend({ move: walk, at: 0 }, still, 10)).toBe(true);
    expect(shouldSend({ move: walk, at: 0 }, toMove({ x: 770, y: 690 }, -1, 0, 'left'), 10)).toBe(true);
  });
  it('걷는 중엔 일정 간격, 가만히 있으면 가끔만', () => {
    expect(shouldSend({ move: walk, at: 0 }, walk, SEND_EVERY_MS - 1)).toBe(false);
    expect(shouldSend({ move: walk, at: 0 }, walk, SEND_EVERY_MS)).toBe(true);
    expect(shouldSend({ move: still, at: 0 }, still, HEARTBEAT_MS - 1)).toBe(false);
    expect(shouldSend({ move: still, at: 0 }, still, HEARTBEAT_MS)).toBe(true);
  });
  it('보내는 값은 규칙 범위 안', () => {
    const m = toMove({ x: -50, y: 99999 }, 1, 0, 'left');
    expect(m.x).toBe(0);
    expect(m.y).toBe(WORLD.h);
    expect(Math.abs(m.vx)).toBeLessThanOrEqual(600);
  });
  it('다른 사람 위치는 최대 0.6초까지만 앞으로 추측', () => {
    const p = { x: 500, y: 500, vx: 100, vy: 0, dir: 'right' as const };
    expect(predict(p, 1000, 1300).x).toBeCloseTo(530);
    expect(predict(p, 1000, 5000).x).toBeCloseTo(560);
    expect(predict({ ...p, x: WORLD.w }, 1000, 1600).x).toBe(WORLD.w - EDGE.right);
  });
  it('오래된 사람·방 멤버 아닌 사람은 뺌', () => {
    const now = 100_000;
    const base = { x: 1, y: 1, vx: 0, vy: 0, dir: 'right' as const };
    const list = [
      { ...base, uid: 'a', at: now - 1000 },
      { ...base, uid: 'b', at: now - 60_000 },
      { ...base, uid: 'x', at: now },
    ];
    expect(presentPeople(list, ['a', 'b'], now).map((p) => p.uid)).toEqual(['a']);
  });
  it('카메라는 맵 밖을 보여 주지 않음', () => {
    expect(cameraOffset({ x: 60, y: 60 }, { w: 800, h: 600 }, 1)).toEqual({ x: 0, y: 0 });
    expect(cameraOffset({ x: WORLD.w, y: WORLD.h }, { w: 800, h: 600 }, 1)).toEqual({ x: 800 - WORLD.w, y: 600 - WORLD.h });
    const c = cameraOffset({ x: 768, y: 512 }, { w: 3000, h: 2000 }, 1);
    expect(c).toEqual({ x: (3000 - WORLD.w) / 2, y: (2000 - WORLD.h) / 2 });
  });
});

describe('lounge interaction', () => {
  const me = { x: 500, y: 500 };
  it('가까운 친구만 고르고, 고른 친구는 조금 멀어져도 유지 (경계 깜빡임 방지)', () => {
    expect(nearestFriend(me, [{ uid: 'a', x: 500 + NEAR_R + 5, y: 500 }], null)).toBe(null);
    expect(nearestFriend(me, [{ uid: 'a', x: 580, y: 500 }, { uid: 'b', x: 540, y: 500 }], null)).toBe('b');
    // 고른 친구(a)는 NEAR_OUT 까지 유지
    expect(nearestFriend(me, [{ uid: 'a', x: 500 + NEAR_R + 20, y: 500 }], 'a')).toBe('a');
    expect(nearestFriend(me, [{ uid: 'a', x: 500 + NEAR_OUT + 1, y: 500 }], 'a')).toBe(null);
    // 다른 친구가 확실히 더 가까우면 바꿈, 비슷하면 그대로
    expect(nearestFriend(me, [{ uid: 'a', x: 600, y: 500 }, { uid: 'b', x: 530, y: 500 }], 'a')).toBe('b');
    expect(nearestFriend(me, [{ uid: 'a', x: 590, y: 500 }, { uid: 'b', x: 580, y: 500 }], 'a')).toBe('a');
  });
  it('서로 4초 안에 인사하면 하이파이브, 한 번만', () => {
    const log = new Map<string, number>();
    expect(recordGreet(log, 'me', 'a', 1000)).toBe(false);
    expect(recordGreet(log, 'a', 'me', 1000 + FIVE_WINDOW_MS - 1)).toBe(true);
    expect(recordGreet(log, 'me', 'a', 6000)).toBe(false); // 지난 기록은 지워져서 새로 시작
    expect(recordGreet(log, 'b', 'me', 20_000)).toBe(false);
    expect(recordGreet(log, 'me', 'b', 20_000 + FIVE_WINDOW_MS + 1)).toBe(false); // 너무 늦음
    expect(recordGreet(log, 'c', 'a', 30_000)).toBe(false);
    expect(recordGreet(log, 'a', 'c', 31_000)).toBe(true); // 다른 두 사람끼리도
  });
});

describe('group chat window', () => {
  it('처음엔 오른쪽 위, 아래 말하기 칸은 가리지 않음', () => {
    const r = defaultChatWindow({ w: 1000, h: 700 });
    expect(r).toEqual({ x: 1000 - 440 - 12, y: 12, w: 440, h: 700 - 12 - 68 });
  });
  it('끌거나 키워도 방 화면 안, 아래 말하기 칸 위에', () => {
    const area = { w: 900, h: 600 };
    expect(clampChatWindow({ x: -200, y: -50, w: 400, h: 400 }, area)).toEqual({ x: 8, y: 8, w: 400, h: 400 });
    expect(clampChatWindow({ x: 800, y: 500, w: 400, h: 400 }, area)).toEqual({ x: 900 - 400 - 8, y: 600 - 68 - 400, w: 400, h: 400 });
    expect(clampChatWindow({ x: 0, y: 0, w: 5000, h: 5000 }, area)).toEqual({ x: 8, y: 8, w: 900 - 16, h: 600 - 8 - 68 });
    expect(clampChatWindow({ x: 100, y: 100, w: 10, h: 10 }, area)).toMatchObject({ w: CHAT_WIN_MIN.w, h: CHAT_WIN_MIN.h });
  });
  it('방 화면이 줄면(창 크기 바꿈) 저장된 자리도 따라 들어옴', () => {
    expect(clampChatWindow({ x: 700, y: 20, w: 440, h: 600 }, { w: 700, h: 500 })).toEqual({ x: 700 - 440 - 8, y: 8, w: 440, h: 500 - 8 - 68 });
  });
});
