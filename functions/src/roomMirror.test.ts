import { describe, expect, it } from 'vitest';
import { membersOf, mirrorAction } from './roomMirror';

describe('membersOf', () => {
  it('문서가 없으면 null', () => {
    expect(membersOf(undefined)).toBeNull();
    expect(membersOf(null)).toBeNull();
  });
  it('문자열만 남기고 중복 제거·정렬', () => {
    expect(membersOf({ members: ['b', 'a', 'b', 3, '', null] })).toEqual(['a', 'b']);
  });
  it('members 필드가 배열이 아니면 빈 목록', () => {
    expect(membersOf({ members: 'a' })).toEqual([]);
    expect(membersOf({})).toEqual([]);
  });
});

describe('mirrorAction', () => {
  it('방 생성·삭제는 동기화', () => {
    expect(mirrorAction(null, ['a'])).toEqual({ kind: 'sync' });
    expect(mirrorAction(['a'], null)).toEqual({ kind: 'sync' });
  });
  it('멤버 변화(초대·나가기)는 동기화', () => {
    expect(mirrorAction(['a', 'b'], ['a', 'b', 'c'])).toEqual({ kind: 'sync' });
    expect(mirrorAction(['a', 'b'], ['a'])).toEqual({ kind: 'sync' });
    expect(mirrorAction(['a', 'b'], ['a', 'c'])).toEqual({ kind: 'sync' });
  });
  it('메시지·읽음 표시처럼 멤버가 같으면 건너뜀', () => {
    expect(mirrorAction(['a', 'b'], ['a', 'b'])).toEqual({ kind: 'skip' });
    expect(mirrorAction(null, null)).toEqual({ kind: 'skip' });
  });
});

