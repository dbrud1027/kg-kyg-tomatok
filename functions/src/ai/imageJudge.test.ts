import { describe, expect, it } from 'vitest';
import { computeOverall, parseReview } from './imageJudge';

describe('computeOverall', () => {
  it('renormalizes when text and preservation are null', () => {
    // 0.3*100 + 0.25*80 + 0.2*60 + 0.15*40 = 68 ; / 0.9 = 75.6
    expect(
      computeOverall({ adherence: 100, aesthetics: 80, technical: 60, composition: 40, text_accuracy: null, preservation: null }),
    ).toBeCloseTo(75.6, 1);
  });

  it('includes text accuracy when present', () => {
    const all90 = { adherence: 90, aesthetics: 90, technical: 90, composition: 90, text_accuracy: 90, preservation: null };
    expect(computeOverall(all90)).toBe(90);
    const badText = { ...all90, text_accuracy: 0 };
    // (0.9*90)/(1.0) = 81
    expect(computeOverall(badText)).toBe(81);
  });

  it('weights everything when both optional scores exist', () => {
    const s = { adherence: 100, aesthetics: 100, technical: 100, composition: 100, text_accuracy: 0, preservation: 0 };
    // 90 / 1.1 = 81.8
    expect(computeOverall(s)).toBeCloseTo(81.8, 1);
  });
});

describe('parseReview', () => {
  it('nulls optional scores that do not apply and clamps', () => {
    const r = parseReview(
      JSON.stringify({
        scores: { adherence: 120, aesthetics: 80, technical: 80, composition: 80, text_accuracy: 50, preservation: 70 },
        issues: ['a', 'b'],
        fix_instructions: 'x',
      }),
      { expectsText: false, isEdit: false },
    );
    expect(r.scores.adherence).toBe(100);
    expect(r.scores.text_accuracy).toBeNull();
    expect(r.scores.preservation).toBeNull();
    expect(r.issues).toEqual(['a', 'b']);
  });
});
