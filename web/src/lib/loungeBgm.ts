/**
 * 라운지 BGM — 크레용 마을에 어울리는 오르골·마림바 느낌의 짧은 반복곡.
 *  - tomatok 을 위해 새로 쓴 곡(외부 음원·샘플 없음). 소리 파일 없이 Web Audio 로 그때그때 합성 → 내려받을 것도, 저작권 문제도 없음
 *  - 100 BPM, 4/4, C장조 16마디(A 8마디 + B 8마디) ≈ 38.4초를 끊김 없이 반복
 *  - 악기: 오르골 멜로디(+ 살짝 메아리) · 마림바 펼친화음 · 통통 베이스 · 엇박 셰이커
 */

export const BPM = 100;
/** 8분음표 길이(초) */
export const EIGHTH = 60 / BPM / 2;
export const BAR_EIGHTHS = 8;

/** [음 이름 또는 쉼표(null), 8분음표 몇 개] */
type Note = [string | null, number];

// prettier-ignore
export const MELODY: Note[][] = [
  // A — 광장 산책
  [['E5', 2], ['G5', 2], ['E5', 1], ['D5', 1], ['C5', 2]],
  [['A4', 2], ['C5', 2], ['E5', 4]],
  [['F5', 2], ['E5', 1], ['D5', 1], ['C5', 2], ['A4', 2]],
  [['B4', 2], ['D5', 2], ['G5', 4]],
  [['E5', 1], ['F5', 1], ['G5', 2], ['E5', 2], ['C5', 2]],
  [['C5', 1], ['D5', 1], ['E5', 2], ['A5', 2], ['G5', 2]],
  [['F5', 2], ['E5', 1], ['D5', 1], ['B4', 2], ['D5', 2]],
  [['C5', 6], [null, 2]],
  // B — 분수 옆에서 한 바퀴
  [['A5', 2], ['G5', 1], ['F5', 1], ['E5', 2], ['F5', 2]],
  [['G5', 2], ['D5', 2], ['B4', 4]],
  [['E5', 2], ['G5', 1], ['F5', 1], ['E5', 2], ['B4', 2]],
  [['C5', 2], ['E5', 2], ['A5', 4]],
  [['A5', 1], ['G5', 1], ['F5', 1], ['E5', 1], ['F5', 2], ['A5', 2]],
  [['G5', 2], ['F5', 1], ['E5', 1], ['D5', 2], ['B4', 2]],
  [['C5', 2], ['E5', 2], ['G5', 2], ['E5', 2]],
  [['C5', 4], [null, 4]],
];

/** 마디별 화음(두 개면 반 마디씩) */
// prettier-ignore
export const CHORDS: string[][] = [
  ['C'], ['Am'], ['F'], ['G'], ['C'], ['Am'], ['Dm', 'G'], ['C'],
  ['F'], ['G'], ['Em'], ['Am'], ['F'], ['G'], ['C'], ['C'],
];

/** 화음 → [베이스 근음, 베이스 5도, 펼친화음 3음] */
const VOICING: Record<string, [string, string, string, string, string]> = {
  C: ['C3', 'G2', 'E4', 'G4', 'C5'],
  Am: ['A2', 'E3', 'C4', 'E4', 'A4'],
  F: ['F2', 'C3', 'A3', 'C4', 'F4'],
  G: ['G2', 'D3', 'B3', 'D4', 'G4'],
  Dm: ['D3', 'A2', 'F4', 'A4', 'D5'],
  Em: ['E3', 'B2', 'G3', 'B3', 'E4'],
};

export const LOOP_SECONDS = MELODY.length * BAR_EIGHTHS * EIGHTH;

const SEMI: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** 'A4' → 440Hz, 'C#5' 같은 올림표도 받음 */
export function noteFreq(name: string): number {
  const m = /^([A-G])(#|b)?(\d)$/.exec(name);
  if (!m) throw new Error(`음 이름이 이상해요: ${name}`);
  const semis = SEMI[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + (Number(m[3]) + 1) * 12;
  return 440 * 2 ** ((semis - 69) / 12);
}

export type Voice = 'bell' | 'mallet' | 'bass' | 'shaker';
export type BgmEvent = { t: number; voice: Voice; freq: number; dur: number };

/** 한 바퀴(16마디) 동안 울릴 소리를 시간순으로 */
export function songEvents(): BgmEvent[] {
  const ev: BgmEvent[] = [];
  MELODY.forEach((bar, b) => {
    const bar0 = b * BAR_EIGHTHS;
    let i = 0;
    for (const [note, len] of bar) {
      if (note) ev.push({ t: (bar0 + i) * EIGHTH, voice: 'bell', freq: noteFreq(note), dur: len * EIGHTH });
      i += len;
    }
    const chords = CHORDS[b];
    const per = BAR_EIGHTHS / chords.length;
    chords.forEach((c, k) => {
      const [root, fifth, a, bb, cc] = VOICING[c];
      const s = bar0 + k * per;
      // 베이스: 화음이 하나면 1·3박에 근음·5도, 둘이면 각 화음 첫 박에 근음
      ev.push({ t: s * EIGHTH, voice: 'bass', freq: noteFreq(root), dur: 3 * EIGHTH });
      if (per === 8) ev.push({ t: (s + 4) * EIGHTH, voice: 'bass', freq: noteFreq(fifth), dur: 3 * EIGHTH });
      // 마림바 펼친화음: 낮은음·가운데·높은음·가운데 …
      const arp = [a, bb, cc, bb];
      for (let j = 0; j < per; j++) ev.push({ t: (s + j) * EIGHTH, voice: 'mallet', freq: noteFreq(arp[j % 4]), dur: EIGHTH });
    });
    // 엇박 셰이커(마지막 마디 끝 두 박은 쉬어서 한 바퀴가 끝났다는 느낌)
    for (let j = 1; j < BAR_EIGHTHS; j += 2) {
      if (b === MELODY.length - 1 && j > 4) continue;
      ev.push({ t: (bar0 + j) * EIGHTH, voice: 'shaker', freq: 0, dur: 0.05 });
    }
  });
  return ev.sort((x, y) => x.t - y.t);
}

/** 소리 합성 회로: 악기 → (오르골만 메아리) → 전체 볼륨 → 스피커 */
export type BgmBus = { input: AudioNode; echo: AudioNode; noise: AudioBuffer };

export function createBus(ctx: BaseAudioContext, out: AudioNode): BgmBus {
  const mix = ctx.createGain();
  mix.gain.value = 1;
  mix.connect(out);
  // 메아리: 1.5박 뒤, 높은 소리를 조금 깎아 부드럽게
  const echo = ctx.createGain();
  echo.gain.value = 0.2;
  const delay = ctx.createDelay(1);
  delay.delayTime.value = EIGHTH * 3;
  const fb = ctx.createGain();
  fb.gain.value = 0.3;
  const tone = ctx.createBiquadFilter();
  tone.type = 'lowpass';
  tone.frequency.value = 3200;
  echo.connect(delay);
  delay.connect(tone);
  tone.connect(fb);
  fb.connect(delay);
  tone.connect(mix);
  // 셰이커용 잡음 0.2초
  const noise = ctx.createBuffer(1, Math.round(ctx.sampleRate * 0.2), ctx.sampleRate);
  const d = noise.getChannelData(0);
  let seed = 7;
  for (let i = 0; i < d.length; i++) {
    seed = (seed * 16807) % 2147483647;
    d[i] = (seed / 2147483647) * 2 - 1;
  }
  return { input: mix, echo, noise };
}

function env(ctx: BaseAudioContext, when: number, peak: number, attack: number, decay: number) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, when);
  g.gain.linearRampToValueAtTime(peak, when + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, when + attack + decay);
  return g;
}

function tone(ctx: BaseAudioContext, type: OscillatorType, freq: number, when: number, stop: number, to: AudioNode) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  o.connect(to);
  o.start(when);
  o.stop(stop);
}

/** 소리 하나를 when(초, ctx 시간)에 울림 */
export function playEvent(ctx: BaseAudioContext, bus: BgmBus, e: BgmEvent, when: number) {
  switch (e.voice) {
    case 'bell': {
      // 오르골: 맑은 기본음 + 아주 작은 높은 배음(딸랑), 길게 사라짐
      const decay = 0.7 + e.dur * 0.6;
      const g = env(ctx, when, 0.2, 0.004, decay);
      g.connect(bus.input);
      g.connect(bus.echo);
      tone(ctx, 'sine', e.freq, when, when + decay + 0.05, g);
      const hi = env(ctx, when, 0.035, 0.002, 0.25);
      hi.connect(bus.input);
      tone(ctx, 'sine', e.freq * 4, when, when + 0.3, hi);
      break;
    }
    case 'mallet': {
      // 마림바: 둥근 기본음 + 4배 배음이 빨리 사라짐
      const g = env(ctx, when, 0.06, 0.005, 0.32);
      g.connect(bus.input);
      tone(ctx, 'sine', e.freq, when, when + 0.4, g);
      const hi = env(ctx, when, 0.012, 0.002, 0.06);
      hi.connect(bus.input);
      tone(ctx, 'sine', e.freq * 4, when, when + 0.1, hi);
      break;
    }
    case 'bass': {
      // 통통 튀는 베이스: 세모파를 낮게 걸러 부드럽게
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 520;
      lp.connect(bus.input);
      const g = env(ctx, when, 0.17, 0.01, e.dur * 0.95);
      g.connect(lp);
      tone(ctx, 'triangle', e.freq, when, when + e.dur + 0.05, g);
      break;
    }
    case 'shaker': {
      const src = ctx.createBufferSource();
      src.buffer = bus.noise;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 6500;
      const g = env(ctx, when, 0.035, 0.003, 0.045);
      src.connect(hp);
      hp.connect(g);
      g.connect(bus.input);
      src.start(when);
      src.stop(when + 0.06);
      break;
    }
  }
}

/** [from, to) 초 구간(곡 시작 기준, 반복 포함)의 소리를 startAt(ctx 시간)에 맞춰 예약 — 미리 듣기·점검(OfflineAudioContext)용 */
export function scheduleRange(ctx: BaseAudioContext, bus: BgmBus, events: BgmEvent[], startAt: number, from: number, to: number) {
  for (let loop = Math.floor(from / LOOP_SECONDS); loop * LOOP_SECONDS < to; loop++) {
    for (const e of events) {
      const t = loop * LOOP_SECONDS + e.t;
      if (t >= from && t < to) playEvent(ctx, bus, e, startAt + t - from);
    }
  }
}

/** 전체 볼륨(0~1). 대화를 방해하지 않을 만큼 작게 */
export const BGM_VOLUME = 0.7;
const LOOKAHEAD = 0.6;
const TICK_MS = 150;

export type LoungeBgm = {
  /** 재생 시작(브라우저가 막아 두었으면 다음 클릭·키 입력 때 다시 부르면 됨) */
  start(): void;
  /** 볼륨을 줄였다 키움(정지가 아니라 소리만) */
  setMuted(muted: boolean): void;
  /** 탭이 가려졌을 때 멈추고 돌아오면 이어서 */
  setPaused(paused: boolean): void;
  /** 끝내기: 0.4초 동안 줄이고 정리 */
  dispose(): void;
  readonly state: () => AudioContextState | 'none';
};

export function createLoungeBgm(): LoungeBgm {
  const Ctx: typeof AudioContext | undefined =
    typeof window === 'undefined' ? undefined : (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let bus: BgmBus | null = null;
  const events = songEvents();
  let idx = 0;
  let loopStart = 0;
  let timer: number | null = null;
  let muted = false;
  let paused = false;
  let disposed = false;

  const tick = () => {
    if (!ctx || !bus || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    // 오래 멈췄다 돌아오면(예약이 너무 밀렸으면) 지금부터 다시
    if (loopStart + events[idx].t < now - 1) {
      loopStart = now + 0.1 - events[idx].t;
    }
    for (;;) {
      const e = events[idx];
      const t = loopStart + e.t;
      if (t > now + LOOKAHEAD) break;
      if (t >= now - 0.02) playEvent(ctx, bus, e, t);
      idx++;
      if (idx >= events.length) {
        idx = 0;
        loopStart += LOOP_SECONDS;
      }
    }
  };

  const target = () => (muted || paused ? 0 : BGM_VOLUME);
  let sleepTimer: number | null = null;
  /** 볼륨을 target 으로 0.4초 동안 옮기고, 0이 되면 오디오를 잠재움(CPU 아끼기) */
  const fadeTo = () => {
    if (!ctx || !master) return;
    const c = ctx;
    if (sleepTimer !== null) window.clearTimeout(sleepTimer);
    sleepTimer = null;
    const v = target();
    if (v > 0 && c.state === 'suspended') void c.resume().catch(() => undefined);
    const now = c.currentTime;
    master.gain.cancelScheduledValues(now);
    master.gain.setValueAtTime(master.gain.value, now);
    master.gain.linearRampToValueAtTime(v, now + 0.4);
    if (v === 0) sleepTimer = window.setTimeout(() => void c.suspend().catch(() => undefined), 450);
  };

  return {
    start() {
      if (disposed || !Ctx) return;
      if (!ctx) {
        ctx = new Ctx();
        master = ctx.createGain();
        master.gain.value = 0;
        master.connect(ctx.destination);
        bus = createBus(ctx, master);
        loopStart = ctx.currentTime + 0.15;
        // 들어올 때 1.5초에 걸쳐 살며시 커짐
        master.gain.setValueAtTime(0, ctx.currentTime);
        master.gain.linearRampToValueAtTime(target(), ctx.currentTime + 1.5);
        timer = window.setInterval(tick, TICK_MS);
      }
      if (ctx.state === 'suspended' && target() > 0) void ctx.resume().catch(() => undefined);
      tick();
    },
    setMuted(m) {
      muted = m;
      fadeTo();
    },
    setPaused(p) {
      paused = p;
      fadeTo();
    },
    dispose() {
      disposed = true;
      if (timer !== null) window.clearInterval(timer);
      if (sleepTimer !== null) window.clearTimeout(sleepTimer);
      timer = null;
      const c = ctx;
      if (!c || !master) return;
      const now = c.currentTime;
      master.gain.cancelScheduledValues(now);
      master.gain.setValueAtTime(master.gain.value, now);
      master.gain.linearRampToValueAtTime(0, now + 0.4);
      window.setTimeout(() => void c.close().catch(() => undefined), 500);
      ctx = null;
    },
    state: () => ctx?.state ?? 'none',
  };
}
