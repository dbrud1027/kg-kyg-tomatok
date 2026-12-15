'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { placeOnTaskbar, MASCOT_SIZE, CHAR_HALF, RIGHT_EXTRA } = require('../src/geometry');
const { overlayBadgeName } = require('../src/attention');
const { startLoopbackLogin } = require('../src/loopback');
const { cleanNotice, cleanTarget } = require('../src/notice');

const WA = { x: 0, y: 0, width: 1920, height: 1040 }; // 1080 화면 - 작업 표시줄 40

test('캐릭터 창은 작업 표시줄 바로 위에 붙는다', () => {
  const p = placeOnTaskbar(WA, 500);
  assert.equal(p.y + p.height, WA.y + WA.height);
  assert.equal(p.x, 500);
  assert.deepEqual([p.offLeft, p.offRight], [0, 0]);
});

test('가장자리에서는 캐릭터만 화면 안, 말풍선은 안쪽으로 밀 만큼 알려 줌', () => {
  const left = placeOnTaskbar(WA, -5000);
  assert.equal(left.x + MASCOT_SIZE.width / 2, WA.x + CHAR_HALF); // 캐릭터 중심
  assert.equal(left.offLeft, -left.x);
  const right = placeOnTaskbar(WA, 99999);
  assert.equal(right.x + MASCOT_SIZE.width / 2, WA.width - CHAR_HALF - RIGHT_EXTRA); // 오른쪽 아래 뮤직 단추 자리까지
  assert.ok(right.offRight > 0);
  // 화면 안에 남는 폭이 말풍선 최대폭(280)보다 넓어야 함
  assert.ok(MASCOT_SIZE.width - left.offLeft >= 280 + 12);
});

test('두 번째 모니터·위쪽 작업 표시줄 등 작업 영역 기준', () => {
  const wa = { x: 1920, y: 40, width: 1280, height: 984 };
  const p = placeOnTaskbar(wa, 2500);
  assert.equal(p.y, 40 + 984 - MASCOT_SIZE.height);
});

test('알림 값 정리: 길이 제한·사진 주소 검사', () => {
  const n = cleanNotice(
    { roomId: 'r1', messageId: 'm1', roomTitle: 'x'.repeat(200), group: true, senderName: '민지', senderPhoto: 'javascript:alert(1)', text: 'a'.repeat(999), at: 5 },
    'https://kg-kyg-tomatok.web.app',
  );
  assert.equal(n.roomTitle.length, 80);
  assert.equal(n.text.length, 300);
  assert.equal(n.senderPhoto, null);
  assert.equal(
    cleanNotice({ roomId: 'r', senderPhoto: '/tomato-ai.webp?v=3' }, 'https://kg-kyg-tomatok.web.app').senderPhoto,
    'https://kg-kyg-tomatok.web.app/tomato-ai.webp?v=3',
  );
  assert.equal(cleanNotice({ roomId: 'r', senderPhoto: 'http://evil.example/a.png' }, 'https://kg-kyg-tomatok.web.app').senderPhoto, null);
  assert.equal(cleanNotice({ text: 'no room' }, 'https://a.b'), null);
  assert.deepEqual(cleanTarget({ roomId: 'r', messageId: 7 }), { roomId: 'r', messageId: null });
});

async function post(url, body, origin) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...(origin ? { Origin: origin } : {}) },
    body: new URLSearchParams(body),
  });
  return res.status;
}

test('로그인 중계: state·Origin 이 맞을 때만 토큰을 받는다', async () => {
  let opened = '';
  const appOrigin = 'https://kg-kyg-tomatok.web.app';
  const login = startLoopbackLogin({ appUrl: appOrigin, appOrigin, openExternal: (u) => (opened = u) });
  for (let i = 0; i < 50 && !opened; i++) await new Promise((r) => setTimeout(r, 10));
  const u = new URL(opened);
  assert.equal(u.origin + u.pathname, `${appOrigin}/desktop-login`);
  const port = u.searchParams.get('port');
  const state = u.searchParams.get('state');
  assert.match(state, /^[A-Za-z0-9_-]{20,}$/);
  const cb = `http://127.0.0.1:${port}/callback`;
  assert.equal(await post(cb, { state, idToken: 't' }, 'https://evil.example'), 403);
  assert.equal(await post(cb, { state, idToken: 't' }, null), 403);
  assert.equal(await post(cb, { state: 'wrong', idToken: 't' }, appOrigin), 400);
  assert.equal(await post(cb, { state: 'wrong', idToken: 't' }, 'null'), 400); // 출처를 숨긴 요청도 state 가 맞아야
  assert.equal(await post(cb, { state, idToken: 'google-id-token' }, appOrigin), 200);
  assert.equal(await login.promise, 'google-id-token');
});

test('로그인 중계: 취소하면 거절', async () => {
  const login = startLoopbackLogin({ appUrl: 'https://a.example', appOrigin: 'https://a.example', openExternal: () => {} });
  login.cancel();
  await assert.rejects(login.promise, /cancelled/);
});

// ── 토마토 뮤직 ──
const { cleanYoutubeUrl, musicPanelBounds, MUSIC_PANEL } = require('../src/music');

test('유튜브 주소만 플레이어로 넘김', () => {
  assert.equal(cleanYoutubeUrl('https://www.youtube.com/watch?v=aqz-KE-bpKQ'), 'https://www.youtube.com/watch?v=aqz-KE-bpKQ');
  assert.equal(cleanYoutubeUrl('https://youtu.be/aqz-KE-bpKQ'), 'https://youtu.be/aqz-KE-bpKQ');
  assert.equal(cleanYoutubeUrl('http://www.youtube.com/watch?v=aqz-KE-bpKQ'), null);
  assert.equal(cleanYoutubeUrl('https://www.youtube.com.evil.example/watch?v=x'), null);
  assert.equal(cleanYoutubeUrl('javascript:alert(1)'), null);
  assert.equal(cleanYoutubeUrl(42), null);
  assert.equal(cleanYoutubeUrl(`https://youtu.be/${'a'.repeat(500)}`), null);
});

test('음악 패널은 작업 표시줄 위, 말풍선을 가리지 않게 캐릭터 옆', () => {
  const wa = { x: 0, y: 0, width: 1707, height: 1019 };
  const mid = musicPanelBounds(900, wa);
  assert.equal(mid.side, 'left');
  assert.ok(mid.x + mid.width <= 900 - 140, '말풍선(가운데 ±140) 밖');
  assert.equal(mid.y + mid.height, 1019 - 6);
  const nearLeft = musicPanelBounds(200, wa);
  assert.equal(nearLeft.side, 'right');
  assert.ok(nearLeft.x >= 200 + 140);
  const tall = musicPanelBounds(900, wa, 9999);
  assert.equal(tall.height, MUSIC_PANEL.maxHeight);
  const small = musicPanelBounds(900, { x: 1707, y: 0, width: 1280, height: 400 });
  assert.ok(small.height <= 400 - 16 && small.x >= 1707 + 6);
});

test('작업 표시줄 배지: 0은 없음, 1~9는 숫자, 10 이상은 9+', () => {
  assert.equal(overlayBadgeName(0), null);
  assert.equal(overlayBadgeName(-3), null);
  assert.equal(overlayBadgeName('x'), null);
  assert.equal(overlayBadgeName(1), '1');
  assert.equal(overlayBadgeName(9), '9');
  assert.equal(overlayBadgeName(10), '9plus');
  assert.equal(overlayBadgeName(12345), '9plus');
});
