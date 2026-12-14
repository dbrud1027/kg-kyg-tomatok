'use strict';
/**
 * 데스크톱 앱 Google 로그인 중계 (루프백).
 * Google 은 앱에 넣은 브라우저(Electron) 안에서의 로그인을 막기 때문에:
 *   1) 이 컴퓨터(127.0.0.1)의 임의 포트에서 잠깐 기다리고
 *   2) 기본 브라우저로 {웹앱}/desktop-login?port=…&state=… 를 열면
 *   3) 그 페이지가 Google 로그인 후 Google ID 토큰을 POST /callback 으로 보내 준다.
 * state(무작위 값)와 Origin 이 맞아야만 받고, 한 번 받으면 바로 닫는다. 5분이 지나면 취소.
 */
const http = require('node:http');
const crypto = require('node:crypto');

const MAX_BODY = 64 * 1024;

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function page(title, body) {
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>tomatok</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#FFD7A5;font-family:'Malgun Gothic',system-ui,sans-serif;color:#000}
main{background:#fff;border-radius:20px;padding:28px 32px;max-width:360px;text-align:center;box-shadow:0 8px 24px rgba(0,0,0,.08)}h1{margin:0 0 8px;font-size:20px}p{margin:0;line-height:1.6}</style></head>
<body><main><h1>${title}</h1><p>${body}</p></main></body></html>`;
}

/**
 * @param {{ appUrl: string, appOrigin: string, openExternal: (url: string) => unknown, timeoutMs?: number }} opts
 * @returns {{ promise: Promise<string>, cancel: () => void }}
 */
function startLoopbackLogin({ appUrl, appOrigin, openExternal, timeoutMs = 5 * 60_000 }) {
  const state = crypto.randomBytes(24).toString('base64url');
  let settle;
  const promise = new Promise((resolve, reject) => {
    settle = { resolve, reject };
  });
  let done = false;

  const server = http.createServer((req, res) => {
    const reply = (code, title, body) => {
      res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
      res.end(page(title, body));
    };
    if (req.method !== 'POST' || req.url !== '/callback') return reply(404, '없는 주소예요', '');
    // 웹앱 페이지에서 보낸 것만 (다른 사이트가 보낸 요청은 거절).
    // 브라우저가 https → http 이동에서 출처를 숨기면 'null' 로 오므로 그건 허용하고, 그때는 무작위 state 로만 확인
    const origin = req.headers.origin;
    if (origin !== appOrigin && origin !== 'null') return reply(403, '거절했어요', '다른 곳에서 온 요청이에요. tomatok 앱에서 로그인을 다시 눌러 주세요.');

    let body = '';
    let size = 0;
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      size += Buffer.byteLength(chunk);
      if (size > MAX_BODY) {
        reply(413, '너무 커요', '');
        req.destroy();
      } else body += chunk;
    });
    req.on('end', () => {
      if (size > MAX_BODY || done) return;
      const form = new URLSearchParams(body);
      const token = form.get('idToken') ?? '';
      if (!safeEqual(form.get('state') ?? '', state) || !token) {
        return reply(400, '로그인 정보가 맞지 않아요', 'tomatok 앱에서 로그인 버튼을 다시 눌러 주세요.');
      }
      reply(200, '로그인 완료! 🍅', '이 탭은 닫아도 돼요.<br>tomatok 앱으로 돌아가세요.');
      finish(null, token);
    });
  });

  const timer = setTimeout(() => finish(new Error('timeout')), timeoutMs);

  function finish(err, token) {
    if (done) return;
    done = true;
    clearTimeout(timer);
    server.close();
    if (err) settle.reject(err);
    else settle.resolve(token);
  }

  server.on('error', (e) => finish(e));
  server.listen(0, '127.0.0.1', () => {
    const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
    const url = new URL('/desktop-login', appUrl);
    url.searchParams.set('port', String(port));
    url.searchParams.set('state', state);
    Promise.resolve(openExternal(url.href)).catch((e) => finish(e));
  });

  return { promise, cancel: () => finish(new Error('cancelled')) };
}

module.exports = { startLoopbackLogin };
