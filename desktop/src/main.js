'use strict';
/**
 * tomatok 데스크톱 — 바탕화면 토마토
 *  - 캐릭터 창: 작업 표시줄 위에 서 있는 투명 창. 좌우로만 드래그. 새 메시지가 오면 머리 위 말풍선.
 *  - 채팅 창: 배포된 tomatok 웹앱을 그대로 띄움. 닫으면 숨겨지고(트레이에 남음) 알림은 계속 옴.
 *  - 말풍선을 누르면 채팅 창을 띄우고 그 메시지로 이동. 새 메시지마다 알림음(띠롱/뽀롱/딩동, 끌 수 있음).
 *  - 토마토 뮤직: 캐릭터의 ♪ 버튼으로 켜고 끄는 작은 유튜브 플레이어 패널(웹앱 주소의 /desktop-player.html).
 *    유튜브 정책상 재생 중에는 영상이 보여야 하므로, 끄면 멈추고 패널을 숨김.
 */
const { app, BrowserWindow, Menu, Tray, ipcMain, nativeImage, screen, session, shell } = require('electron');
const path = require('node:path');
const { MASCOT_SIZE, placeOnTaskbar, defaultX } = require('./geometry');
const { startLoopbackLogin } = require('./loopback');
const { cleanNotice, cleanTarget } = require('./notice');
const { createSettings } = require('./settings');
const { cleanYoutubeUrl, musicPanelBounds, MUSIC_PANEL } = require('./music');
const { overlayBadgeName, TRAY_BLINK } = require('./attention');

const PROD_URL = 'https://kg-kyg-tomatok.web.app';
/** 개발용: --app-url=http://localhost:5174 (이 컴퓨터 주소만 허용) */
function resolveAppUrl() {
  const arg = process.argv.find((a) => a.startsWith('--app-url='));
  if (arg) {
    try {
      const u = new URL(arg.slice('--app-url='.length));
      if (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) return u.origin;
    } catch {
      /* 무시 */
    }
    console.warn('[tomatok] --app-url 은 http://localhost 주소만 쓸 수 있어요. 배포 주소로 엽니다.');
  }
  return PROD_URL;
}
const APP_URL = resolveAppUrl();
const APP_ORIGIN = new URL(APP_URL).origin;
const START_HIDDEN = process.argv.includes('--hidden');
const SELF_TEST = process.argv.includes('--self-test');
/** 개발·테스트용: 로그인 주소를 브라우저로 열지 않고 출력만 (설치본에서는 무시) */
const NO_BROWSER = !app.isPackaged && process.argv.includes('--no-browser');
const ASSETS = path.join(__dirname, '..', 'assets');

// 개발·테스트용: --user-data=폴더 (설치본에서는 무시) — 테스트 로그인·설정이 실제 사용 기록과 섞이지 않게
const userDataArg = process.argv.find((a) => a.startsWith('--user-data='));
if (userDataArg && !app.isPackaged) app.setPath('userData', path.resolve(userDataArg.slice('--user-data='.length)));
// 자가 점검은 항상 임시 폴더에서 (실제 설정·로그인 기록을 건드리지 않음)
else if (SELF_TEST) app.setPath('userData', path.join(app.getPath('temp'), 'tomatok-selftest'));

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showChat());
}

/** @type {BrowserWindow | null} */ let chatWin = null;
/** @type {BrowserWindow | null} */ let mascotWin = null;
/** @type {BrowserWindow | null} */ let musicWin = null;
/** @type {Tray | null} */ let tray = null;
/** @type {ReturnType<typeof createSettings>} */ let settings;
let quitting = false;
let login = null;
let unread = 0;
let trayBlink = null;
let hintedHide = false;
/** 플레이어 페이지가 알려 주는 상태 */
let music = { playing: false, title: '', count: 0 };
let musicHeight = MUSIC_PANEL.height;
/** 페이지가 뜨기 전에 온 명령 */
let musicPending = [];

const SOUNDS = [
  { id: 'ttirong', label: '띠롱' },
  { id: 'ppyorong', label: '뽀롱' },
  { id: 'dingdong', label: '딩동' },
  { id: 'off', label: '끄기' },
];
const soundKind = () => {
  const v = settings.get('sound', 'ttirong');
  return SOUNDS.some((s) => s.id === v) ? v : 'ttirong';
};

const originOf = (url) => {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
};
const fromChat = (e) => !!chatWin && !chatWin.isDestroyed() && e.sender === chatWin.webContents && originOf(e.senderFrame?.url ?? '') === APP_ORIGIN;
const fromMascot = (e) => !!mascotWin && e.sender === mascotWin.webContents;
const fromMusic = (e) =>
  !!musicWin && !musicWin.isDestroyed() && e.sender === musicWin.webContents && originOf(e.senderFrame?.url ?? '') === APP_ORIGIN;

function openExternalSafe(url) {
  try {
    const u = new URL(url);
    if (u.protocol === 'https:' || u.protocol === 'http:') shell.openExternal(u.href);
  } catch {
    /* 무시 */
  }
}

// ── 채팅 창 ─────────────────────────────────────────────
function createChatWindow({ hidden = START_HIDDEN } = {}) {
  const bounds = settings.get('chatBounds', { width: 1040, height: 740 });
  chatWin = new BrowserWindow({
    ...bounds,
    minWidth: 360,
    minHeight: 520,
    show: false,
    title: 'tomatok',
    icon: path.join(ASSETS, 'icon.png'),
    backgroundColor: '#FFD7A5',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload-chat.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      // 숨겨 둔 동안에도 새 메시지 구독이 늦어지지 않게
      backgroundThrottling: false,
      additionalArguments: [`--tomatok-origin=${APP_ORIGIN}`, `--tomatok-version=${app.getVersion()}`],
    },
  });
  chatWin.loadURL(`${APP_URL}/chats`);

  chatWin.once('ready-to-show', () => {
    if (!hidden) chatWin.show();
  });
  // 어떤 이유로든 창이 없어지면(예: 페이지가 스스로 닫음) 숨긴 채로 다시 만들어 알림이 끊기지 않게
  chatWin.on('closed', () => {
    chatWin = null;
    if (!quitting) setImmediate(() => !chatWin && !quitting && createChatWindow({ hidden: true }));
  });

  // 웹앱 밖 주소는 기본 브라우저로
  chatWin.webContents.on('will-navigate', (e, url) => {
    if (originOf(url) !== APP_ORIGIN) {
      e.preventDefault();
      openExternalSafe(url);
    }
  });
  chatWin.webContents.setWindowOpenHandler(({ url }) => {
    openExternalSafe(url);
    return { action: 'deny' };
  });

  const saveBounds = () => {
    if (chatWin && !chatWin.isMaximized() && !chatWin.isMinimized()) settings.set('chatBounds', chatWin.getNormalBounds());
  };
  chatWin.on('resize', saveBounds);
  chatWin.on('move', saveBounds);
  // 작업 표시줄 단추: 창을 보면 깜빡임을 멈추고, 다시 나타날 때 숫자 배지를 다시 붙임
  chatWin.on('focus', () => chatWin?.flashFrame(false));
  chatWin.on('show', updateTaskbarBadge);
  chatWin.once('ready-to-show', updateTaskbarBadge);

  // 닫기 = 숨기기 (트레이·캐릭터가 계속 알려 줌). 종료는 트레이/캐릭터 메뉴에서
  chatWin.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    chatWin.hide();
    if (!hintedHide && mascotWin && settings.get('showMascot', true)) {
      hintedHide = true;
      mascotWin.webContents.send('mascot:hint', '여기 있을게요! 새 메시지가 오면 알려 줄게요 🍅');
    }
  });
}

function showChat() {
  if (!chatWin || chatWin.isDestroyed()) createChatWindow({ hidden: false });
  if (chatWin.isMinimized()) chatWin.restore();
  chatWin.show();
  chatWin.focus();
}

// ── 캐릭터 창 ───────────────────────────────────────────
function mascotPlacement(x, display) {
  return placeOnTaskbar(display.workArea, x, MASCOT_SIZE);
}

function placeMascot(x, display) {
  if (!mascotWin) return;
  const p = mascotPlacement(x, display);
  mascotWin.setBounds({ x: p.x, y: p.y, width: p.width, height: p.height });
  mascotWin.webContents.send('mascot:edge', { offLeft: p.offLeft, offRight: p.offRight });
  if (musicWin && !musicWin.isDestroyed() && musicWin.isVisible()) musicWin.setBounds(musicBounds());
  return p;
}

function createMascotWindow() {
  const saved = settings.get('mascot', null);
  const display = saved ? screen.getDisplayNearestPoint({ x: saved.x + MASCOT_SIZE.width / 2, y: saved.y }) : screen.getPrimaryDisplay();
  const p = mascotPlacement(saved ? saved.x : defaultX(display.workArea), display);

  mascotWin = new BrowserWindow({
    x: p.x,
    y: p.y,
    width: p.width,
    height: p.height,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    // 캐릭터를 눌러도 쓰던 창의 입력 포커스를 뺏지 않게
    focusable: false,
    title: 'tomatok 토마토',
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload-mascot.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      // 알림음은 사용자가 누르지 않아도 울려야 함
      autoplayPolicy: 'no-user-gesture-required',
    },
  });
  mascotWin.setAlwaysOnTop(true, 'floating');
  // 투명한 곳은 클릭이 뒤 창으로 통과, 캐릭터·말풍선 위에서만 받음 (렌더러가 mascot:hit 로 알려 줌)
  mascotWin.setIgnoreMouseEvents(true, { forward: true });
  // 숨긴 상태(작은 아이콘)는 주소로 넘겨서 처음 뜰 때 큰 토마토가 잠깐 보이지 않게
  mascotWin.loadFile(path.join(__dirname, '..', 'renderer', 'mascot.html'), { query: { mini: settings.get('showMascot', true) ? '0' : '1' } });
  mascotWin.webContents.on('will-navigate', (e) => e.preventDefault());
  mascotWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mascotWin.once('ready-to-show', () => {
    mascotWin.webContents.send('mascot:edge', { offLeft: p.offLeft, offRight: p.offRight });
    mascotWin.webContents.send('mascot:unread', unread);
    mascotWin.webContents.send('mascot:sound', { kind: soundKind(), preview: false });
    sendMusicState();
    // 숨겨도 작은 아이콘으로 남으므로 창은 항상 보임
    mascotWin.showInactive();
  });
}

/** 숨기기 = 작은 토마토 아이콘으로 줄어듦(누르면 다시 커짐). 창을 아예 감추지는 않음 (2026-12-14 사용자 요청) */
function setMascotVisible(v) {
  settings.set('showMascot', v);
  if (!mascotWin) return;
  mascotWin.webContents.send('mascot:mini', !v);
  if (!mascotWin.isVisible()) mascotWin.showInactive();
  refreshTrayMenu();
}

/** 작업 표시줄 위치·화면 배율이 바뀌면 다시 붙임 */
function resnapMascot() {
  if (!mascotWin) return;
  const [x, y] = mascotWin.getPosition();
  placeMascot(x, screen.getDisplayNearestPoint({ x: x + MASCOT_SIZE.width / 2, y: y + MASCOT_SIZE.height - 1 }));
}

// 좌우 드래그: 렌더러는 시작/끝만 알리고, 위치는 메인에서 실제 커서를 따라감 (화면 배율·다중 모니터에 안전)
let drag = null;
function startDrag() {
  if (!mascotWin || drag) return;
  const cursor = screen.getCursorScreenPoint();
  const [wx] = mascotWin.getPosition();
  drag = { dx: cursor.x - wx, timer: setInterval(dragTick, 16) };
}
function dragTick() {
  if (!drag || !mascotWin) return;
  const c = screen.getCursorScreenPoint();
  placeMascot(c.x - drag.dx, screen.getDisplayNearestPoint(c));
}
function endDrag() {
  if (!drag) return;
  clearInterval(drag.timer);
  drag = null;
  if (mascotWin) {
    const [x, y] = mascotWin.getPosition();
    settings.set('mascot', { x, y });
  }
}

function setSound(kind) {
  settings.set('sound', kind);
  mascotWin?.webContents.send('mascot:sound', { kind, preview: true });
  refreshTrayMenu();
}
const soundMenu = () => ({
  label: '알림음',
  submenu: SOUNDS.map((s) => ({ label: s.label, type: 'radio', checked: soundKind() === s.id, click: () => setSound(s.id) })),
});
const musicMenuItem = () => ({ label: music.playing ? '음악 끄기' : '음악 켜기', click: toggleMusic });
const musicVisible = () => !!musicWin && !musicWin.isDestroyed() && musicWin.isVisible();
/** 음악이 나오는데 창을 닫아 둔 경우에만: 다시 열기 */
const musicPanelItems = () => (music.playing && !musicVisible() ? [{ label: '음악 창 열기', click: showMusic }] : []);

function mascotMenu() {
  return Menu.buildFromTemplate([
    { label: '채팅 열기', click: showChat },
    musicMenuItem(),
    ...musicPanelItems(),
    soundMenu(),
    settings.get('showMascot', true)
      ? { label: '토마토 숨기기 (작은 아이콘으로)', click: () => setMascotVisible(false) }
      : { label: '토마토 다시 크게', click: () => setMascotVisible(true) },
    { type: 'separator' },
    { label: 'tomatok 끝내기', click: quit },
  ]);
}

// ── 토마토 뮤직 (유튜브 플레이어 패널) ──────────────────
function musicBounds() {
  const [mx, my] = mascotWin ? mascotWin.getPosition() : [0, 0];
  const cx = mx + MASCOT_SIZE.width / 2;
  const wa = screen.getDisplayNearestPoint({ x: cx, y: my + MASCOT_SIZE.height - 1 }).workArea;
  const b = musicPanelBounds(cx, wa, musicHeight);
  return { x: b.x, y: b.y, width: b.width, height: b.height };
}

function createMusicWindow() {
  musicWin = new BrowserWindow({
    ...musicBounds(),
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    title: 'tomatok 토마토 뮤직',
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload-music.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required',
      additionalArguments: [`--tomatok-origin=${APP_ORIGIN}`],
    },
  });
  musicWin.setAlwaysOnTop(true, 'floating');
  musicWin.loadURL(`${APP_URL}/desktop-player.html`);
  const wc = musicWin.webContents;
  wc.on('will-navigate', (e, url) => {
    if (originOf(url) !== APP_ORIGIN) {
      e.preventDefault();
      openExternalSafe(url);
    }
  });
  // 유튜브 로고·제목을 누르면 기본 브라우저로
  wc.setWindowOpenHandler(({ url }) => {
    openExternalSafe(url);
    return { action: 'deny' };
  });
  wc.on('did-finish-load', () => {
    const pending = musicPending;
    musicPending = [];
    pending.forEach((cmd) => wc.send('music:cmd', cmd));
  });
  musicWin.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    closeMusicPanel();
  });
  musicWin.on('closed', () => {
    musicWin = null;
    musicPending = [];
    setMusicState({ playing: false, title: '', count: music.count });
  });
}

function sendMusic(cmd) {
  if (!musicWin || musicWin.isDestroyed()) return;
  const wc = musicWin.webContents;
  if (wc.isLoading()) musicPending.push(cmd);
  else wc.send('music:cmd', cmd);
}

function showMusic() {
  if (!musicWin || musicWin.isDestroyed()) createMusicWindow();
  musicWin.setBounds(musicBounds());
  musicWin.webContents.setAudioMuted(false);
  if (!musicWin.isVisible()) musicWin.showInactive();
  refreshTrayMenu();
}

/** 패널 닫기(×·Esc) = 창만 숨김, 음악은 계속 (사용자 선택: 2026-12-14) */
function closeMusicPanel() {
  if (!musicWin || musicWin.isDestroyed()) return;
  musicWin.hide();
  refreshTrayMenu();
}

/** 끄기 = 멈추고 숨김. 토마토의 ■ 버튼·메뉴 '음악 끄기'에서만 (그리고 tomatok 끝내기) */
function stopMusic() {
  if (!musicWin || musicWin.isDestroyed()) return;
  sendMusic({ type: 'pause' });
  musicWin.webContents.setAudioMuted(true); // 혹시 못 멈춰도 소리는 안 나게
  musicWin.hide();
  setMusicState({ ...music, playing: false });
  refreshTrayMenu();
}

function toggleMusic() {
  if (music.playing) return stopMusic();
  showMusic();
  sendMusic({ type: 'play' });
}

function sendMusicState() {
  mascotWin?.webContents.send('mascot:music', { playing: music.playing, title: music.title });
}
function setMusicState(next) {
  const changed = next.playing !== music.playing || next.title !== music.title;
  music = next;
  if (changed) {
    sendMusicState();
    refreshTrayMenu();
  }
}

// ── 트레이 ──────────────────────────────────────────────
function refreshTrayMenu() {
  if (!tray) return;
  const items = [
    { label: '채팅 열기', click: showChat },
    { label: '바탕화면 토마토 크게 보이기 (끄면 작은 아이콘)', type: 'checkbox', checked: settings.get('showMascot', true), click: (i) => setMascotVisible(i.checked) },
    musicMenuItem(),
    ...musicPanelItems(),
    soundMenu(),
  ];
  if (app.isPackaged) {
    items.push({
      label: 'Windows 시작할 때 실행',
      type: 'checkbox',
      checked: app.getLoginItemSettings({ args: ['--hidden'] }).openAtLogin,
      click: (i) => app.setLoginItemSettings({ openAtLogin: i.checked, args: ['--hidden'] }),
    });
  }
  items.push({ type: 'separator' }, { label: 'tomatok 끝내기', click: quit });
  tray.setContextMenu(Menu.buildFromTemplate(items));
  tray.setToolTip(unread > 0 ? `tomatok · 안 읽은 메시지 ${unread > 999 ? '999+' : unread}개` : 'tomatok');
}

// ── 작업 표시줄·트레이 알림 (0.3.3) ─────────────────────
const trayImage = (dot) => nativeImage.createFromPath(path.join(ASSETS, dot ? 'tray-unread.png' : 'tray.png'));

/** 채팅 창 작업 표시줄 단추 오른쪽 아래 안 읽은 수 배지 (Windows) */
function updateTaskbarBadge() {
  if (process.platform !== 'win32' || !chatWin || chatWin.isDestroyed()) return;
  const name = overlayBadgeName(unread);
  chatWin.setOverlayIcon(name ? nativeImage.createFromPath(path.join(ASSETS, 'badge', `${name}.png`)) : null, name ? `안 읽은 메시지 ${unread}개` : '');
}

/** 트레이 토마토: 깜빡이는 중이 아니면 안 읽은 메시지가 있을 때 점 */
function updateTrayImage() {
  if (tray && !trayBlink) tray.setImage(trayImage(unread > 0));
}

/** 새 메시지: 작업 표시줄 단추 깜빡임(창을 누를 때까지) + 트레이 토마토 몇 번 깜빡 */
function attention() {
  if (chatWin && !chatWin.isDestroyed() && !chatWin.isFocused()) chatWin.flashFrame(true);
  if (!tray) return;
  clearInterval(trayBlink);
  let i = 0;
  trayBlink = setInterval(() => {
    i++;
    if (i > TRAY_BLINK.times || !tray) {
      clearInterval(trayBlink);
      trayBlink = null;
      updateTrayImage();
      return;
    }
    tray.setImage(trayImage(i % 2 === 1));
  }, TRAY_BLINK.intervalMs);
}

/** 자가 점검용: 배지·트레이 그림이 패키지 안에서 제대로 불러와지는지 + 알림 흐름이 예외 없이 도는지 */
function attentionSelfCheck() {
  const img = (rel) => nativeImage.createFromPath(path.join(ASSETS, rel));
  const one = img('badge/1.png');
  unread = 12;
  updateTaskbarBadge();
  updateTrayImage();
  attention();
  return {
    badgeName12: overlayBadgeName(12),
    badgeMissing: ['1', '5', '9', '9plus'].filter((n) => img(`badge/${n}.png`).isEmpty()),
    badgeScales: one.getScaleFactors(),
    trayDotMissing: img('tray-unread.png').isEmpty(),
    trayDotScales: img('tray-unread.png').getScaleFactors(),
    blinking: !!trayBlink,
  };
}
attentionSelfCheck.blinking = () => !!trayBlink;

function createTray() {
  tray = new Tray(trayImage(unread > 0));
  tray.on('click', showChat);
  refreshTrayMenu();
}

function quit() {
  quitting = true;
  app.quit();
}

// ── IPC: 채팅 창(웹앱) ───────────────────────────────────
ipcMain.on('chat:notify', (e, raw) => {
  if (!fromChat(e) || !mascotWin) return;
  const n = cleanNotice(raw, APP_URL);
  if (!n) return;
  // 작은 아이콘일 때는 말풍선 없이 아이콘이 폴짝 + 알림음 (렌더러가 판단)
  mascotWin.webContents.send('mascot:notify', n);
  attention();
});

ipcMain.on('chat:unread', (e, n) => {
  if (!fromChat(e)) return;
  unread = Math.max(0, Math.min(99999, Number(n) || 0));
  mascotWin?.webContents.send('mascot:unread', unread);
  refreshTrayMenu();
  updateTaskbarBadge();
  updateTrayImage();
});

ipcMain.handle('chat:google-sign-in', async (e) => {
  if (!fromChat(e)) throw new Error('forbidden');
  login?.cancel();
  login = startLoopbackLogin({
    appUrl: APP_URL,
    appOrigin: APP_ORIGIN,
    openExternal: (url) => (NO_BROWSER ? console.log(`LOGIN_URL ${url}`) : shell.openExternal(url)),
  });
  const current = login;
  try {
    const token = await current.promise;
    showChat();
    return token;
  } finally {
    if (login === current) login = null;
  }
});
ipcMain.handle('chat:google-sign-in-cancel', (e) => {
  if (fromChat(e)) login?.cancel();
});
// 채팅의 유튜브 링크 → 토마토 뮤직에서 재생
ipcMain.on('chat:music-play', (e, raw) => {
  if (!fromChat(e)) return;
  const url = cleanYoutubeUrl(raw);
  if (!url) return;
  showMusic();
  sendMusic({ type: 'add', url, play: true });
});

// ── IPC: 토마토 뮤직 패널 ────────────────────────────────
ipcMain.on('music:state', (e, raw) => {
  if (!fromMusic(e) || !raw || typeof raw !== 'object') return;
  setMusicState({
    // 창을 닫아 둬도 음악이 나오면 '켜짐' (토마토가 헤드폰을 쓰고 ■ 버튼으로 끔)
    playing: raw.playing === true && !musicWin.webContents.isAudioMuted(),
    title: typeof raw.title === 'string' ? raw.title.slice(0, 120) : '',
    count: Math.max(0, Math.min(999, Number(raw.count) || 0)),
  });
});
ipcMain.on('music:resize', (e, h) => {
  if (!fromMusic(e)) return;
  const n = Number(h);
  if (!Number.isFinite(n)) return;
  musicHeight = Math.max(MUSIC_PANEL.minHeight, Math.min(MUSIC_PANEL.maxHeight, Math.round(n)));
  musicWin.setBounds(musicBounds());
});
ipcMain.on('music:hide', (e) => {
  if (fromMusic(e)) closeMusicPanel();
});

// ── IPC: 캐릭터 창 ───────────────────────────────────────
ipcMain.on('mascot:hit', (e, hit) => {
  if (!fromMascot(e)) return;
  if (hit) mascotWin.setIgnoreMouseEvents(false);
  else if (!drag) mascotWin.setIgnoreMouseEvents(true, { forward: true });
});
ipcMain.on('mascot:drag', (e, what) => {
  if (!fromMascot(e)) return;
  if (what === 'start') startDrag();
  else endDrag();
});
ipcMain.on('mascot:open', (e, raw) => {
  if (!fromMascot(e)) return;
  const t = cleanTarget(raw);
  showChat();
  if (!t || !chatWin) return;
  // 창을 막 다시 만든 경우엔 페이지가 뜬 뒤에 보냄 (preload 가 웹앱 준비될 때까지 들고 있음)
  const wc = chatWin.webContents;
  if (wc.isLoading()) wc.once('did-finish-load', () => wc.send('desktop:open-message', t));
  else wc.send('desktop:open-message', t);
});
ipcMain.on('mascot:show', (e) => {
  if (fromMascot(e)) setMascotVisible(true);
});
ipcMain.on('mascot:open-chat', (e) => {
  if (fromMascot(e)) showChat();
});
ipcMain.on('mascot:music', (e) => {
  if (fromMascot(e)) toggleMusic();
});
ipcMain.on('mascot:menu', (e) => {
  if (!fromMascot(e)) return;
  // 캐릭터 창은 포커스를 받지 않는 창이라 그 창에 띄운 메뉴는 Windows에서 클릭이 먹지 않음 → 트레이 메뉴 방식으로 커서 위치에 띄움
  if (tray && process.platform === 'win32') tray.popUpContextMenu(mascotMenu());
  else mascotMenu().popup();
});

// ── 시작 ────────────────────────────────────────────────
app.whenReady().then(() => {
  if (process.platform === 'win32') app.setAppUserModelId('app.tomatok.desktop');
  settings = createSettings(app.getPath('userData'));
  Menu.setApplicationMenu(null);

  // 웹앱에 필요한 권한만 (복사, 동영상 전체 화면)
  const ALLOWED = new Set(['clipboard-sanitized-write', 'fullscreen']);
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb, details) =>
    cb(originOf(details.requestingUrl) === APP_ORIGIN && ALLOWED.has(permission)),
  );
  session.defaultSession.setPermissionCheckHandler((_wc, permission, origin) => originOf(origin) === APP_ORIGIN && ALLOWED.has(permission));

  createChatWindow();
  createMascotWindow();
  createTray();

  screen.on('display-metrics-changed', resnapMascot);
  screen.on('display-added', resnapMascot);
  screen.on('display-removed', resnapMascot);

  if (SELF_TEST) require('./selfTest').run({ mascotWin, chatWin, placeMascot, screen, quit, attentionSelfCheck });
});

app.on('before-quit', () => {
  quitting = true;
  login?.cancel();
});
// 창을 모두 숨겨도 트레이에 남아 있음
app.on('window-all-closed', () => {
  /* 끝내기는 트레이 메뉴에서 */
});
