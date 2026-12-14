import { describe, expect, it } from 'vitest';
import { lockIsActive, AI_LOCK_MS } from './rooms';
describe('lockIsActive', () => {
  it('treats a recent lock as busy and an old or missing one as free', () => {
    expect(lockIsActive(1000, 1000 + 5000)).toBe(true);
    expect(lockIsActive(1000, 1000 + AI_LOCK_MS + 1)).toBe(false);
    expect(lockIsActive(null, 5000)).toBe(false);
  });
});
