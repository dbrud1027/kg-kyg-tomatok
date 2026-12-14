import { describe, expect, it } from 'vitest';
import { BAR_EIGHTHS, CHORDS, EIGHTH, LOOP_SECONDS, MELODY, noteFreq, songEvents } from './loungeBgm';

describe('라운지 BGM 악보', () => {
  it('마디마다 8분음표 8개(4/4)가 꽉 참', () => {
    MELODY.forEach((bar, i) => expect(bar.reduce((n, [, len]) => n + len, 0), `${i + 1}마디`).toBe(BAR_EIGHTHS));
    expect(CHORDS).toHaveLength(MELODY.length);
  });

  it('음 높이 계산', () => {
    expect(noteFreq('A4')).toBeCloseTo(440, 6);
    expect(noteFreq('C4')).toBeCloseTo(261.626, 2);
    expect(noteFreq('C#4')).toBeCloseTo(277.183, 2);
    expect(() => noteFreq('H2')).toThrow();
  });

  it('멜로디는 C장조 음만, 오르골이 예쁘게 나는 높이(A4~A5)', () => {
    const notes = MELODY.flat().map(([n]) => n).filter((n): n is string => !!n);
    for (const n of notes) {
      expect(n).toMatch(/^[A-G]\d$/);
      expect(noteFreq(n)).toBeGreaterThanOrEqual(noteFreq('A4') - 0.01);
      expect(noteFreq(n)).toBeLessThanOrEqual(noteFreq('A5') + 0.01);
    }
  });

  it('한 바퀴 38.4초, 소리는 시간순이고 모두 그 안에서 시작', () => {
    expect(LOOP_SECONDS).toBeCloseTo(16 * 8 * EIGHTH, 9);
    expect(LOOP_SECONDS).toBeCloseTo(38.4, 9);
    const ev = songEvents();
    expect(ev.length).toBeGreaterThan(200);
    for (let i = 1; i < ev.length; i++) expect(ev[i].t).toBeGreaterThanOrEqual(ev[i - 1].t);
    for (const e of ev) {
      expect(e.t).toBeGreaterThanOrEqual(0);
      expect(e.t).toBeLessThan(LOOP_SECONDS);
    }
    // 마지막 마디 끝은 조용히 → 다시 처음으로 이어질 때 숨 쉴 틈
    const tail = ev.filter((e) => e.voice === 'bell' && e.t >= LOOP_SECONDS - 4 * EIGHTH);
    expect(tail).toHaveLength(0);
  });
});
