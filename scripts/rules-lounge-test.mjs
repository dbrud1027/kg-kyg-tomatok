// 라운지·라운지 메시지 규칙 점검 (Firestore 에뮬레이터 REST, 서명 없는 테스트 토큰)
// 실행: Firestore 에뮬레이터를 켠 뒤 node scripts/rules-lounge-test.mjs
// 주의: 에뮬레이터는 firebase.json 의 여러 DB 규칙을 읽지 못하고, REST 로 올린 규칙도 (default) DB 에만 적용된다.
//       그래서 이 스크립트가 firestore.rules 를 올린 뒤 (default) DB 경로로 점검한다(규칙은 DB 이름과 무관하게 같음).
import fs from 'node:fs';
const rulesFile = new URL('../firestore.rules', import.meta.url);
const up = await fetch('http://127.0.0.1:8080/emulator/v1/projects/kg-kyg-tomatok:securityRules', {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ rules: { files: [{ name: 'firestore.rules', content: fs.readFileSync(rulesFile, 'utf8') }] } }),
});
if (!up.ok) throw new Error(`규칙을 올리지 못했어요: ${up.status}`);
const root = 'http://127.0.0.1:8080/v1/projects/kg-kyg-tomatok/databases/(default)/documents';
const tok = (uid) => {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  return `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: uid, user_id: uid, iat: now, exp: now + 3600, aud: 'kg-kyg-tomatok', iss: 'https://securetoken.google.com/kg-kyg-tomatok', auth_time: now, firebase: { sign_in_provider: 'google.com' } })}.`;
};
const v = (x) => {
  if (Array.isArray(x)) return { arrayValue: { values: x.map(v) } };
  if (x && typeof x === 'object') return { mapValue: { fields: Object.fromEntries(Object.entries(x).map(([k, y]) => [k, v(y)])) } };
  if (typeof x === 'number') return Number.isInteger(x) ? { integerValue: String(x) } : { doubleValue: x };
  if (typeof x === 'boolean') return { booleanValue: x };
  return { stringValue: String(x) };
};
const fields = (o) => Object.fromEntries(Object.entries(o).map(([k, y]) => [k, v(y)]));
const name = (p) => `projects/kg-kyg-tomatok/databases/(default)/documents/${p}`;
async function commit(uid, path, data, { serverTime = [], del = false, mask = null } = {}) {
  const write = del
    ? { delete: name(path) }
    : {
        update: { name: name(path), fields: fields(data) },
        // mask: 그 필드만 바꿈 (merge·updateDoc 와 같음)
        ...(mask ? { updateMask: { fieldPaths: mask } } : {}),
        updateTransforms: serverTime.map((f) => ({ fieldPath: f, setToServerValue: 'REQUEST_TIME' })),
      };
  const r = await fetch(`${root}:commit`, { method: 'POST', headers: { Authorization: `Bearer ${uid === 'owner' ? 'owner' : tok(uid)}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ writes: [write] }) });
  return r.status;
}
async function list(uid, path) {
  const r = await fetch(`${root}/${path}`, { headers: { Authorization: `Bearer ${tok(uid)}` } });
  return r.status;
}
const results = [];
const expect = async (label, p, want) => {
  const got = await p;
  results.push(`${got === want ? 'PASS' : 'FAIL'} ${label}: ${got} (want ${want})`);
};
// 준비 (관리자)
await commit('owner', 'rooms/grp1', { type: 'group', members: ['alice', 'bob'], createdBy: 'alice', name: 'g' });
await commit('owner', 'rooms/dm_alice_carol', { type: 'direct', members: ['alice', 'carol'], createdBy: 'alice' });
const pos = { x: 768.5, y: 690, vx: 240, vy: 0, dir: 'right' };
await expect('본인 위치 쓰기', commit('alice', 'rooms/grp1/lounge/alice', pos, { serverTime: ['at'] }), 200);
await expect('남의 위치 쓰기', commit('alice', 'rooms/grp1/lounge/bob', pos, { serverTime: ['at'] }), 403);
await expect('멤버 아닌 사람', commit('carol', 'rooms/grp1/lounge/carol', pos, { serverTime: ['at'] }), 403);
await expect('1:1 방 라운지', commit('alice', 'rooms/dm_alice_carol/lounge/alice', pos, { serverTime: ['at'] }), 403);
await expect('다른 필드 추가', commit('alice', 'rooms/grp1/lounge/alice', { ...pos, name: 'x' }, { serverTime: ['at'] }), 403);
await expect('맵 밖 좌표', commit('alice', 'rooms/grp1/lounge/alice', { ...pos, x: 99999 }, { serverTime: ['at'] }), 403);
await expect('너무 빠른 속도', commit('alice', 'rooms/grp1/lounge/alice', { ...pos, vx: 5000 }, { serverTime: ['at'] }), 403);
await expect('이상한 방향', commit('alice', 'rooms/grp1/lounge/alice', { ...pos, dir: 'up' }, { serverTime: ['at'] }), 403);
await expect('기기 시각(at) 위조', commit('alice', 'rooms/grp1/lounge/alice', { ...pos, at: 1 }), 403);
await expect('멤버 목록 보기', list('bob', 'rooms/grp1/lounge'), 200);
await expect('멤버 아닌 사람 목록 보기', list('carol', 'rooms/grp1/lounge'), 403);
// 인사(상호작용) — emote: { k: 'wave', to, n }
const wave = { k: 'wave', to: 'bob', n: 1765700000000 };
await expect('위치 + 인사 쓰기', commit('alice', 'rooms/grp1/lounge/alice', { ...pos, emote: wave }, { serverTime: ['at'] }), 200);
await expect('인사만 바꾸기(at 함께)', commit('alice', 'rooms/grp1/lounge/alice', { emote: { ...wave, n: wave.n + 1 } }, { serverTime: ['at'], mask: ['emote'] }), 200);
await expect('인사만 바꾸기(at 없이)', commit('alice', 'rooms/grp1/lounge/alice', { emote: { ...wave, n: wave.n + 2 } }, { mask: ['emote'] }), 403);
await expect('위치만 바꾸기(인사는 남음)', commit('alice', 'rooms/grp1/lounge/alice', { ...pos, x: 700 }, { serverTime: ['at'], mask: ['x', 'y', 'vx', 'vy', 'dir'] }), 200);
await expect('이상한 인사 종류', commit('alice', 'rooms/grp1/lounge/alice', { emote: { ...wave, k: 'punch' } }, { serverTime: ['at'], mask: ['emote'] }), 403);
await expect('인사에 다른 필드', commit('alice', 'rooms/grp1/lounge/alice', { emote: { ...wave, msg: 'hi' } }, { serverTime: ['at'], mask: ['emote'] }), 403);
await expect('인사 번호가 정수 아님', commit('alice', 'rooms/grp1/lounge/alice', { emote: { ...wave, n: 1.5 } }, { serverTime: ['at'], mask: ['emote'] }), 403);
await expect('인사 받는 사람 비움', commit('alice', 'rooms/grp1/lounge/alice', { emote: { ...wave, to: '' } }, { serverTime: ['at'], mask: ['emote'] }), 403);
await expect('인사가 글자', commit('alice', 'rooms/grp1/lounge/alice', { emote: 'wave' }, { serverTime: ['at'], mask: ['emote'] }), 403);
await expect('남의 문서에 인사', commit('bob', 'rooms/grp1/lounge/alice', { emote: { ...wave, to: 'alice' } }, { serverTime: ['at'], mask: ['emote'] }), 403);
await expect('본인 위치 지우기', commit('alice', 'rooms/grp1/lounge/alice', null, { del: true }), 200);
await expect('남의 위치 지우기', commit('bob', 'rooms/grp1/lounge/alice', null, { del: true }), 403);
const msg = { senderId: 'alice', type: 'text', text: '안녕', clientId: 'c1' };
await expect('그룹 방 라운지 메시지', commit('alice', 'rooms/grp1/messages/m1', { ...msg, via: 'lounge' }, { serverTime: ['createdAt'] }), 200);
await expect('1:1 방 라운지 메시지', commit('alice', 'rooms/dm_alice_carol/messages/m2', { ...msg, via: 'lounge' }, { serverTime: ['createdAt'] }), 403);
await expect('via 다른 값', commit('alice', 'rooms/grp1/messages/m3', { ...msg, via: 'bot' }, { serverTime: ['createdAt'] }), 403);
await expect('보통 메시지(그대로)', commit('alice', 'rooms/dm_alice_carol/messages/m4', msg, { serverTime: ['createdAt'] }), 200);
console.log(results.join('\n'));
console.log(results.every((r) => r.startsWith('PASS')) ? 'ALL_PASS' : 'SOME_FAIL');
