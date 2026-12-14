import { describe, expect, it } from 'vitest';
import { gridRows, fitSize } from './imageGrid';
import { badge, formatClock, formatDuration, formatListTime, isBirthdayToday, previewText, sameMinute } from './format';
import { toggleReactionMap, MAX_REACTIONS_PER_USER } from './reactions';
import { isEmojiOnly, mentionQuery, tokenize } from './text';
import { buildList, unreadCountFor, visibleMessages } from './grouping';
import type { Message, Room } from './api/types';

const at = (h: number, m: number, d = 10) => new Date(2026, 11, d, h, m, 0).getTime();

function msg(id: string, senderId: string, createdAt: number, extra: Partial<Message> = {}): Message {
  return { id, senderId, type: 'text', text: id, clientId: id, createdAt, ...extra };
}

describe('gridRows (묶어보내기 그리드)', () => {
  it('한 줄 최대 3장, 남는 1장 없이 2+2로 채운다', () => {
    expect(gridRows(1)).toEqual([1]);
    expect(gridRows(3)).toEqual([3]);
    expect(gridRows(4)).toEqual([2, 2]);
    expect(gridRows(5)).toEqual([3, 2]);
    expect(gridRows(7)).toEqual([3, 2, 2]);
    expect(gridRows(10)).toEqual([3, 3, 2, 2]);
  });
  it('모든 칸 수의 합이 사진 수와 같고 1장짜리 줄이 없다', () => {
    for (let n = 2; n <= 30; n++) {
      const rows = gridRows(n);
      expect(rows.reduce((a, b) => a + b, 0)).toBe(n);
      expect(rows.every((r) => r >= 2 && r <= 3)).toBe(true);
    }
  });
  it('fitSize는 비율을 유지하고 확대하지 않는다', () => {
    expect(fitSize(4000, 2000)).toEqual({ w: 240, h: 120 });
    expect(fitSize(100, 50)).toEqual({ w: 100, h: 50 });
  });
});

describe('format', () => {
  it('오전/오후 시각', () => {
    expect(formatClock(at(0, 5))).toBe('오전 12:05');
    expect(formatClock(at(15, 12))).toBe('오후 3:12');
  });
  it('목록 시각: 오늘/어제/올해/작년', () => {
    const now = at(18, 0);
    expect(formatListTime(at(9, 30), now)).toBe('오전 9:30');
    expect(formatListTime(at(9, 30, 9), now)).toBe('어제');
    expect(formatListTime(new Date(2026, 2, 3).getTime(), now)).toBe('3월 3일');
    expect(formatListTime(new Date(2025, 0, 2).getTime(), now)).toBe('2025. 1. 2.');
  });
  it('동영상 길이', () => {
    expect(formatDuration(7.4)).toBe('0:07');
    expect(formatDuration(65)).toBe('1:05');
    expect(formatDuration(3723)).toBe('1:02:03');
    expect(formatDuration(NaN)).toBe('0:00');
  });
  it('미리보기와 배지', () => {
    expect(previewText('images', '', 5)).toBe('사진 5장');
    expect(previewText('video', '')).toBe('동영상');
    expect(previewText('text', '안녕\n  하세요')).toBe('안녕 하세요');
    expect(badge(1000)).toBe('999+');
    expect(isBirthdayToday('12-10', at(12, 0))).toBe(true);
    expect(sameMinute(at(10, 1) + 1000, at(10, 1) + 59000)).toBe(true);
  });
});

describe('toggleReactionMap (공감)', () => {
  it('이모지마다 독립적으로 켜고 끈다', () => {
    let r = toggleReactionMap({}, '❤️', 'a');
    r = toggleReactionMap(r, '👍', 'a');
    expect(r).toEqual({ '❤️': ['a'], '👍': ['a'] });
    r = toggleReactionMap(r, '❤️', 'a');
    expect(r).toEqual({ '👍': ['a'] });
  });
  it(`한 사람당 최대 ${MAX_REACTIONS_PER_USER}개`, () => {
    let r: Record<string, string[]> = {};
    for (const e of ['1', '2', '3', '4', '5', '6', '7']) r = toggleReactionMap(r, e, 'a');
    expect(Object.keys(r)).toHaveLength(MAX_REACTIONS_PER_USER);
    expect(r['7']).toBeUndefined();
  });
});

describe('text', () => {
  it('링크·멘션·하이라이트 토큰화', () => {
    const t = tokenize('@민지 https://a.io 캠핑 가자', ['민지'], '캠핑');
    expect(t.map((x) => x.t)).toEqual(['mention', 'text', 'link', 'text', 'mark', 'text']);
  });
  it('이모지만 있는 메시지', () => {
    expect(isEmojiOnly('🍅🍅')).toBe(true);
    expect(isEmojiOnly('ㅋㅋ🍅')).toBe(false);
  });
  it('입력 중 @검색어', () => {
    expect(mentionQuery('안녕 @토', 5)).toEqual({ start: 3, query: '토' });
    expect(mentionQuery('mail@x', 6)).toBeNull();
  });
});

describe('grouping (말풍선 묶음·안읽음)', () => {
  const room: Room = {
    id: 'r',
    type: 'group',
    members: ['me', 'a', 'b', 'tomato'],
    name: null,
    createdBy: 'me',
    createdAt: 0,
    lastMessage: null,
    lastMessageAt: 0,
    reads: { me: at(10, 5), a: at(10, 1), b: 0 },
    unread: {},
    notice: null,
    typing: {},
  };

  it('같은 사람·같은 분이면 첫 말풍선에만 프로필, 마지막에만 시각', () => {
    const list = buildList([msg('1', 'a', at(10, 0) + 1000), msg('2', 'a', at(10, 0) + 5000), msg('3', 'a', at(10, 1))], 'me');
    const items = list.filter((i) => i.kind === 'message');
    expect(items.map((i) => (i.kind === 'message' ? [i.showProfile, i.showTime] : null))).toEqual([
      [true, false],
      [false, true],
      [true, true],
    ]);
    expect(list[0].kind).toBe('date');
  });
  it('‘여기까지 읽었습니다’는 내가 읽은 이후 남이 보낸 첫 메시지 위에', () => {
    const list = buildList([msg('1', 'a', at(9, 0)), msg('2', 'me', at(10, 0)), msg('3', 'b', at(10, 3))], 'me', { unreadAfter: at(9, 30) });
    const idx = list.findIndex((i) => i.kind === 'unread-divider');
    expect(list[idx + 1]).toMatchObject({ kind: 'message', key: '3' });
  });
  it('말풍선 옆 숫자는 보낸 사람·토마토를 뺀 안 읽은 사람 수', () => {
    expect(unreadCountFor(msg('x', 'me', at(10, 3)), room)).toBe(2); // a, b
    expect(unreadCountFor(msg('y', 'a', at(10, 0)), room)).toBe(1); // b
  });
  it('나에게서 삭제·대화 지우기 이전 메시지는 숨긴다', () => {
    const list = [msg('1', 'a', 100), msg('2', 'a', 200, { hiddenFor: ['me'] }), msg('3', 'a', 300)];
    expect(visibleMessages(list, 'me', 150).map((m) => m.id)).toEqual(['3']);
  });
});
