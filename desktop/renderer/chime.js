'use strict';
/* 알림음 — 파일 없이 Web Audio로 직접 만든 짧은 효과음 (띠롱 / 뽀롱 / 딩동) */
(() => {
  /** @type {AudioContext | null} */
  let ctx = null;
  let lastAt = 0;
  const VOLUME = 0.28;
  const GAP_MS = 1200; // 메시지가 몰려 와도 소리는 1.2초에 한 번만

  function audio() {
    if (!ctx) ctx = new AudioContext();
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  /** 마림바·실로폰 느낌의 한 음: 기본음 + 빨리 사라지는 배음 */
  function note(c, out, freq, at, len, { bright = 0.35, type = 'sine' } = {}) {
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(1, at + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    g.connect(out);
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, at);
    o.connect(g);
    o.start(at);
    o.stop(at + len + 0.02);
    if (bright > 0) {
      const g2 = c.createGain();
      g2.gain.setValueAtTime(0.0001, at);
      g2.gain.exponentialRampToValueAtTime(bright, at + 0.004);
      g2.gain.exponentialRampToValueAtTime(0.0001, at + Math.min(0.12, len));
      g2.connect(out);
      const o2 = c.createOscillator();
      o2.type = 'sine';
      o2.frequency.setValueAtTime(freq * 4, at);
      o2.connect(g2);
      o2.start(at);
      o2.stop(at + 0.15);
    }
  }

  const SOUNDS = {
    // 띠롱: 높은 음 짧게 → 한 옥타브 아래로 동글게 울림
    ttirong(c, out, t) {
      note(c, out, 1567.98, t, 0.16);
      note(c, out, 1046.5, t + 0.09, 0.55);
    },
    // 뽀롱: 물방울처럼 위로 튀는 소리 두 번
    ppyorong(c, out, t) {
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.9, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
      g.connect(out);
      const o = c.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(520, t);
      o.frequency.exponentialRampToValueAtTime(1500, t + 0.12);
      o.connect(g);
      o.start(t);
      o.stop(t + 0.18);
      note(c, out, 1975.5, t + 0.13, 0.35, { bright: 0.2 });
    },
    // 딩동: 종소리처럼 두 음이 내려옴
    dingdong(c, out, t) {
      note(c, out, 1318.5, t, 0.7, { bright: 0.5, type: 'triangle' });
      note(c, out, 1046.5, t + 0.32, 0.9, { bright: 0.5, type: 'triangle' });
    },
  };

  /** @param {string} kind ttirong | ppyorong | dingdong | off @param {boolean} [force] 미리 듣기는 간격 무시 */
  function play(kind, force = false) {
    const fn = SOUNDS[kind];
    if (!fn) return;
    const now = Date.now();
    if (!force && now - lastAt < GAP_MS) return;
    lastAt = now;
    try {
      const c = audio();
      const out = c.createGain();
      out.gain.value = VOLUME;
      out.connect(c.destination);
      fn(c, out, c.currentTime + 0.02);
    } catch {
      /* 소리 장치가 없으면 조용히 넘어감 */
    }
  }

  window.tomatoChime = { play, kinds: Object.keys(SOUNDS) };
})();
