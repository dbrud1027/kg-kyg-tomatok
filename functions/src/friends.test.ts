import { describe, expect, it } from 'vitest';
import { shouldMirrorFriend } from './friends';

describe('shouldMirrorFriend', () => {
  it('mirrors a normal edge', () => {
    expect(shouldMirrorFriend('a', 'b', { favorite: true, hidden: false, blocked: false })).toBe(true);
  });
  it('skips hidden, blocked, self, tomato and deleted edges', () => {
    expect(shouldMirrorFriend('a', 'b', { hidden: true })).toBe(false);
    expect(shouldMirrorFriend('a', 'b', { blocked: true })).toBe(false);
    expect(shouldMirrorFriend('a', 'a', {})).toBe(false);
    expect(shouldMirrorFriend('a', 'tomato', {})).toBe(false);
    expect(shouldMirrorFriend('a', 'b', undefined)).toBe(false);
  });
});
