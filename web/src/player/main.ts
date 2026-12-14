/**
 * 토마토 뮤직 — 데스크톱 토마토 옆에 뜨는 작은 유튜브 플레이어 (desktop-player.html)
 *  - 유튜브 IFrame Player API 사용 (youtube-nocookie). 재생 중에는 영상이 항상 보임(정책: 최소 200×200)
 *  - 곡 목록은 이 컴퓨터(localStorage)에만 저장
 *  - 데스크톱 앱 안이면 window.tomatokMusic 으로 상태를 알리고 명령(켜기·끄기·링크 추가)을 받음
 */
import './player.css';
import { parseYoutube, youtubeKey, type YoutubeRef } from '../lib/youtube';

type Track = { key: string; ref: YoutubeRef; title: string };
type Command = { type: 'play' | 'pause' | 'toggle' } | { type: 'add'; url: string; play?: boolean };
interface MusicBridge {
  state(s: { playing: boolean; title: string; count: number }): void;
  resize(height: number): void;
  hide(): void;
  onCommand(cb: (cmd: Command) => void): () => void;
}

/* 유튜브 IFrame API 에서 쓰는 부분만 */
interface YTPlayer {
  loadVideoById(o: { videoId: string; startSeconds?: number }): void;
  cueVideoById(o: { videoId: string; startSeconds?: number }): void;
  loadPlaylist(o: { list: string; listType: 'playlist'; index?: number }): void;
  cuePlaylist(o: { list: string; listType: 'playlist'; index?: number }): void;
  playVideo(): void;
  pauseVideo(): void;
  nextVideo(): void;
  previousVideo(): void;
  getPlayerState(): number;
  getVideoData(): { title?: string; video_id?: string };
  getPlaylist(): string[] | null;
  getPlaylistIndex(): number;
}
declare global {
  interface Window {
    tomatokMusic?: MusicBridge;
    YT?: { Player: new (el: HTMLElement | string, opts: unknown) => YTPlayer };
    onYouTubeIframeAPIReady?: () => void;
  }
}

const S = { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 } as const;
const STORE = 'tomatok-music-v1';
const MAX_TRACKS = 50;

const bridge = window.tomatokMusic;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const panel = $('panel');
const nowEl = $('now');
const playBtn = $<HTMLButtonElement>('play');
const listBtn = $<HTMLButtonElement>('list-btn');
const listEl = $<HTMLUListElement>('list');
const urlInput = $<HTMLInputElement>('url');
const msgEl = $('msg');
const emptyEl = $('empty');
$<HTMLImageElement>('head-icon').addEventListener('error', (e) => {
  (e.currentTarget as HTMLImageElement).src = '/tomato-character.webp';
});
if (!bridge) $('close').hidden = true;

// ── 곡 목록 ──
function load(): { tracks: Track[]; index: number } {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) ?? 'null') as { tracks?: unknown; index?: unknown } | null;
    const tracks = Array.isArray(raw?.tracks)
      ? (raw.tracks as Track[]).filter((t) => t && typeof t.key === 'string' && t.ref && typeof t.title === 'string').slice(0, MAX_TRACKS)
      : [];
    const index = typeof raw?.index === 'number' && raw.index >= 0 && raw.index < tracks.length ? raw.index : 0;
    return { tracks, index };
  } catch {
    return { tracks: [], index: 0 };
  }
}
let { tracks, index } = load();
const save = () => localStorage.setItem(STORE, JSON.stringify({ tracks, index }));

let player: YTPlayer | null = null;
let playerReady = false;
let apiLoading = false;
let state: number = S.UNSTARTED;
let loadedKey = '';
let errorsInRow = 0;
let msgTimer = 0;

const current = (): Track | undefined => tracks[index];
const isPlaying = () => state === S.PLAYING || state === S.BUFFERING;

function say(text: string, ms = 4000) {
  msgEl.textContent = text;
  clearTimeout(msgTimer);
  if (text) msgTimer = window.setTimeout(() => (msgEl.textContent = ''), ms);
}

function report() {
  const t = current();
  bridge?.state({ playing: isPlaying(), title: t?.title ?? '', count: tracks.length });
}

function render() {
  const t = current();
  emptyEl.hidden = tracks.length > 0;
  nowEl.textContent = t ? t.title : '재생할 곡이 없어요';
  nowEl.title = t ? t.title : '';
  playBtn.textContent = isPlaying() ? '❚❚' : '▶';
  playBtn.setAttribute('aria-label', isPlaying() ? '일시 정지' : '재생');
  playBtn.title = isPlaying() ? '일시 정지' : '재생';
  listBtn.textContent = `목록 ${tracks.length}`;
  listEl.replaceChildren(
    ...tracks.map((tr, i) => {
      const li = document.createElement('li');
      li.className = i === index ? 'on' : '';
      const pick = document.createElement('button');
      pick.type = 'button';
      pick.className = 'pick';
      pick.textContent = `${tr.ref.kind === 'playlist' ? '📃 ' : ''}${tr.title}`;
      pick.title = tr.title;
      pick.addEventListener('click', () => playAt(i));
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'icon-btn del';
      del.textContent = '×';
      del.setAttribute('aria-label', `${tr.title} 목록에서 빼기`);
      del.addEventListener('click', () => removeAt(i));
      li.append(pick, del);
      return li;
    }),
  );
  report();
}

// ── 유튜브 플레이어 ──
function ensureApi(): Promise<void> {
  if (window.YT?.Player) return Promise.resolve();
  return new Promise((resolve) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve();
    };
    if (!apiLoading) {
      apiLoading = true;
      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      s.onerror = () => say('유튜브에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.', 8000);
      document.head.appendChild(s);
    }
  });
}

let readyWaiters: Array<() => void> = [];
async function ensurePlayer(): Promise<YTPlayer> {
  await ensureApi();
  if (!player) {
    player = new window.YT!.Player('yt', {
      width: 356,
      height: 200,
      host: 'https://www.youtube-nocookie.com',
      playerVars: { playsinline: 1, rel: 0, fs: 0, modestbranding: 1, origin: window.location.origin },
      events: {
        onReady: () => {
          playerReady = true;
          readyWaiters.forEach((fn) => fn());
          readyWaiters = [];
        },
        onStateChange: (e: { data: number }) => onState(e.data),
        onError: (e: { data: number }) => onError(e.data),
      },
    });
  }
  if (!playerReady) await new Promise<void>((r) => readyWaiters.push(r));
  return player;
}

function onState(s: number) {
  state = s;
  if (s === S.PLAYING) {
    errorsInRow = 0;
    const t = current();
    const title = player?.getVideoData().title;
    if (t && title && t.ref.kind === 'video' && t.title !== title) {
      t.title = title;
      save();
    }
  }
  if (s === S.ENDED) {
    const t = current();
    // 재생목록은 끝까지 간 뒤에만 다음 곡으로
    const pl = player?.getPlaylist();
    const atEnd = !pl || player!.getPlaylistIndex() >= pl.length - 1;
    if (t && (t.ref.kind === 'video' || atEnd)) next();
  }
  render();
  if (s === S.PLAYING && current()?.ref.kind === 'playlist') {
    const title = player?.getVideoData().title;
    if (title) nowEl.textContent = `${current()!.title} · ${title}`;
  }
}

function onError(code: number) {
  erroredAt = Date.now();
  errorsInRow += 1;
  const why =
    code === 101 || code === 150
      ? '이 영상은 올린 사람이 다른 곳에서 재생하지 못하게 막아 뒀어요.'
      : code === 100
        ? '영상을 찾을 수 없어요. 지워졌거나 비공개일 수 있어요.'
        : '이 영상을 재생하지 못했어요.';
  if (errorsInRow >= Math.max(1, tracks.length)) {
    say(why, 8000);
    state = S.PAUSED;
    render();
    return;
  }
  say(`${why} 다음 곡으로 넘어갈게요.`);
  window.setTimeout(next, 1500);
}

/**
 * 플레이어를 막 만든 직후 첫 loadVideoById 는 영상만 불러 놓고 0초에서 멈춰 있는 경우가 있음(새로 뜬 창에서 자주).
 * 재생을 부탁했는데 1.5초 뒤에도 '시작 전/대기' 상태면 playVideo 로 한 번 더 밀어 줌(최대 3번).
 * 사용자가 멈췄거나(PAUSED) 오류가 났으면 건드리지 않음.
 */
let kickTimer = 0;
let erroredAt = 0;
function ensureStarted(p: YTPlayer) {
  window.clearTimeout(kickTimer);
  const since = Date.now();
  let tries = 0;
  const check = () => {
    if (erroredAt >= since) return;
    if (state !== S.UNSTARTED && state !== S.CUED) return;
    if (++tries > 3) return;
    p.playVideo();
    kickTimer = window.setTimeout(check, 1500);
  };
  kickTimer = window.setTimeout(check, 1500);
}

async function start(t: Track, autoplay: boolean) {
  const p = await ensurePlayer();
  loadedKey = t.key;
  if (autoplay) ensureStarted(p);
  if (t.ref.kind === 'video') {
    const o = { videoId: t.ref.id, startSeconds: t.ref.start };
    if (autoplay) p.loadVideoById(o);
    else p.cueVideoById(o);
  } else {
    const o = { list: t.ref.list, listType: 'playlist' as const };
    if (autoplay) p.loadPlaylist(o);
    else p.cuePlaylist(o);
  }
}

async function play() {
  const t = current();
  if (!t) {
    say('유튜브 링크를 먼저 넣어 주세요.');
    urlInput.focus();
    return;
  }
  if (player && playerReady && loadedKey === t.key && state !== S.ENDED && state !== S.UNSTARTED) player.playVideo();
  else await start(t, true);
}
function pause() {
  window.clearTimeout(kickTimer);
  if (player && playerReady) player.pauseVideo();
}
function playAt(i: number) {
  if (i < 0 || i >= tracks.length) return;
  index = i;
  save();
  render();
  void start(tracks[i], true);
}
function next() {
  const t = current();
  if (t?.ref.kind === 'playlist' && player && playerReady) {
    const pl = player.getPlaylist();
    if (pl && player.getPlaylistIndex() < pl.length - 1) return player.nextVideo();
  }
  if (tracks.length) playAt((index + 1) % tracks.length);
}
function prev() {
  const t = current();
  if (t?.ref.kind === 'playlist' && player && playerReady && player.getPlaylistIndex() > 0) return player.previousVideo();
  if (tracks.length) playAt((index - 1 + tracks.length) % tracks.length);
}
function removeAt(i: number) {
  const wasCurrent = i === index;
  tracks.splice(i, 1);
  if (i < index || index >= tracks.length) index = Math.max(0, index - 1);
  save();
  if (wasCurrent) {
    pause();
    loadedKey = '';
    if (tracks.length) void start(tracks[index], false);
  }
  render();
}

/** 링크 추가 — 이미 있는 곡이면 그 곡으로 */
function add(url: string, autoplay: boolean): boolean {
  const ref = parseYoutube(url);
  if (!ref) {
    say('유튜브 영상·쇼츠·재생목록 주소만 넣을 수 있어요.');
    return false;
  }
  const key = youtubeKey(ref);
  let i = tracks.findIndex((t) => t.key === key);
  if (i < 0) {
    tracks.push({ key, ref, title: ref.kind === 'playlist' ? '유튜브 재생목록' : '유튜브 영상' });
    if (tracks.length > MAX_TRACKS) tracks.shift();
    i = tracks.length - 1;
    say('목록에 넣었어요.');
  }
  if (autoplay) playAt(i);
  else {
    save();
    render();
  }
  return true;
}

// ── 화면 조작 ──
playBtn.addEventListener('click', () => (isPlaying() ? pause() : void play()));
$('next').addEventListener('click', next);
$('prev').addEventListener('click', prev);
// 창 닫기 = 숨기기만 (음악은 계속). 멈추는 건 토마토의 ■ 버튼이나 tomatok 끝내기
$('close').addEventListener('click', () => bridge?.hide());
listBtn.addEventListener('click', () => {
  listEl.hidden = !listEl.hidden;
  listBtn.setAttribute('aria-expanded', String(!listEl.hidden));
});
$<HTMLFormElement>('add').addEventListener('submit', (e) => {
  e.preventDefault();
  if (add(urlInput.value, true)) urlInput.value = '';
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && bridge) bridge.hide();
});

// 패널 높이가 바뀌면(목록 열기 등) 창 크기도 맞춤
if (bridge) {
  new ResizeObserver(() => bridge.resize(Math.ceil(panel.getBoundingClientRect().height) + 12)).observe(panel);
  bridge.onCommand((cmd) => {
    if (cmd.type === 'play') void play();
    else if (cmd.type === 'pause') pause();
    else if (cmd.type === 'toggle') isPlaying() ? pause() : void play();
    else if (cmd.type === 'add' && typeof cmd.url === 'string') add(cmd.url, cmd.play !== false);
  });
}

render();
// 목록이 있으면 미리 띄워 둠 (재생은 켜기를 눌렀을 때)
if (current()) void start(current()!, false);
