'use strict';
/**
 * 개발용 자가 점검 (--self-test --self-test-out=폴더): 캐릭터 창에 예시 말풍선을 띄우고
 * 창 자체만 캡처(capturePage)해서 PNG 로 저장한 뒤 위치 정보를 출력하고 끝낸다. 화면 전체는 찍지 않는다.
 */
const fs = require('node:fs');
const path = require('node:path');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function run({ mascotWin, placeMascot, screen, quit, attentionSelfCheck }) {
  const outArg = process.argv.find((a) => a.startsWith('--self-test-out='));
  const out = outArg ? outArg.slice('--self-test-out='.length) : null;
  const report = { ok: true, steps: [] };
  try {
    if (mascotWin.webContents.isLoading()) await new Promise((r) => mascotWin.webContents.once('did-finish-load', r));
    await wait(800);
    const display = screen.getPrimaryDisplay();
    const shot = async (name) => {
      await wait(450);
      const img = await mascotWin.webContents.capturePage();
      if (out) fs.writeFileSync(path.join(out, `${name}.png`), img.toPNG());
      report.steps.push({ name, bounds: mascotWin.getBounds(), workArea: display.workArea, visible: mascotWin.isVisible() });
    };
    const notice = {
      roomId: 'grp-camping',
      messageId: 'm1',
      roomTitle: '주말 캠핑 🏕️',
      group: true,
      senderName: '이민지',
      senderPhoto: null,
      text: '텐트는 내가 가져갈게! 토요일 아침 9시에 역 앞에서 만나자 🍅 늦으면 커피 사기~',
      at: Date.now(),
    };
    placeMascot(display.workArea.x + display.workArea.width / 2 - 230, display);
    mascotWin.webContents.send('mascot:unread', 3);
    mascotWin.webContents.send('mascot:notify', notice);
    await shot('1-center');
    placeMascot(-99999, display);
    mascotWin.webContents.send('mascot:notify', { ...notice, group: false, senderName: '토마토', text: '왼쪽 끝에서도 말풍선이 화면 안에 있어요' });
    await shot('2-left-edge');
    placeMascot(99999, display);
    mascotWin.webContents.send('mascot:hint', '여기 있을게요! 새 메시지가 오면 알려 줄게요 🍅');
    await shot('3-right-edge-hint');
    // 숨기기 = 작은 아이콘: 새 메시지가 와도 말풍선 없이 아이콘만 (숫자 유지), 다시 보이면 원래 토마토
    placeMascot(display.workArea.x + display.workArea.width / 2 - 230, display);
    mascotWin.webContents.send('mascot:mini', true);
    mascotWin.webContents.send('mascot:notify', notice);
    await shot('4-mini');
    report.mini = await mascotWin.webContents.executeJavaScript(
      `({ mini: document.getElementById('stage').classList.contains('is-mini'), bubble: !document.getElementById('bubble').hidden, badge: document.getElementById('mini-badge').textContent, charShown: getComputedStyle(document.getElementById('char')).display !== 'none', iconBottom: Math.round(innerHeight - document.getElementById('mini').getBoundingClientRect().bottom) })`,
    );
    mascotWin.webContents.send('mascot:mini', false);
    await shot('5-back');
    report.back = await mascotWin.webContents.executeJavaScript(
      `({ mini: document.getElementById('stage').classList.contains('is-mini'), charBottom: Math.round(innerHeight - document.getElementById('char').getBoundingClientRect().bottom) })`,
    );
    // 토마토 뮤직 단추: 마우스를 올린 상태(켜기 ♫) → 음악이 나오는 상태(일시정지 + 음표)
    const musicState = `(() => { const b = document.getElementById('music-btn'); const r = b.getBoundingClientRect(); const vis = (s) => { const i = b.querySelector(s); return i.complete && i.naturalWidth > 0 && getComputedStyle(i).display !== 'none'; }; return { opacity: getComputedStyle(b).opacity, size: Math.round(r.width), bottom: Math.round(innerHeight - r.bottom), play: vis('.mb-play'), pause: vis('.mb-pause'), label: b.getAttribute('aria-label') }; })()`;
    // 실제 코드 경로대로: 캐릭터 한가운데에 마우스가 올라온 것처럼 mousemove 를 보냄
    report.hover = await mascotWin.webContents.executeJavaScript(`(() => { const r = document.getElementById('char').getBoundingClientRect(); window.dispatchEvent(new MouseEvent('mousemove', { clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 })); const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return { near: document.getElementById('stage').classList.contains('near'), at: el ? (el.id || el.className) : null }; })()`);
    await shot('6-music-near');
    report.musicNear = await mascotWin.webContents.executeJavaScript(musicState);
    await mascotWin.webContents.executeJavaScript(`document.documentElement.dispatchEvent(new MouseEvent('mouseleave'))`);
    mascotWin.webContents.send('mascot:music', { playing: true, title: '토마토 라디오' });
    await wait(900);
    await shot('7-music-on');
    report.musicOn = await mascotWin.webContents.executeJavaScript(musicState);
    // 작업 표시줄 배지·트레이 점 (0.3.3): 그림이 불러와지는지, 깜빡임이 돌고 끝나는지
    if (attentionSelfCheck) {
      report.attention = attentionSelfCheck();
      await wait(3200);
      report.attention.blinkEnded = !attentionSelfCheck.blinking?.();
    }
  } catch (e) {
    report.ok = false;
    report.error = String(e && e.stack ? e.stack : e);
  }
  console.log(`SELFTEST ${JSON.stringify(report)}`);
  quit();
}

module.exports = { run };
