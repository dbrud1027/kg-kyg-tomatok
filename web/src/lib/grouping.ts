import type { Message, Millis, Room } from './api/types';
import { SYSTEM_ID } from './api/types';
import { sameDay, sameMinute } from './format';

/**
 * 말풍선 묶음 규칙 (카카오톡식 가독성 패턴을 재해석)
 * - 같은 사람이 같은 '분'에 연속으로 보낸 메시지는 한 묶음
 * - 묶음의 첫 메시지에만 프로필/이름, 마지막 메시지에만 시각 표시
 * - 날짜가 바뀌면 구분선, 시스템 메시지는 묶음을 끊는다
 */
export type ListItem =
  | { kind: 'date'; key: string; at: Millis }
  | { kind: 'unread-divider'; key: string }
  | { kind: 'system'; key: string; message: Message }
  | {
      kind: 'message';
      key: string;
      message: Message;
      showProfile: boolean; // 그룹 첫 메시지 (상대방)
      showTime: boolean; // 그룹 마지막 메시지
      isMine: boolean;
    };

export function buildList(
  messages: Message[],
  me: string,
  opts: { unreadAfter?: Millis | null } = {},
): ListItem[] {
  const out: ListItem[] = [];
  let unreadInserted = false;
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    const prev = messages[i - 1];
    const next = messages[i + 1];

    if (!prev || !sameDay(prev.createdAt, m.createdAt)) {
      out.push({ kind: 'date', key: `d-${m.id}`, at: m.createdAt });
    }

    if (
      !unreadInserted &&
      opts.unreadAfter != null &&
      m.createdAt > opts.unreadAfter &&
      m.senderId !== me &&
      prev // 첫 메시지 위에는 표시하지 않음
    ) {
      out.push({ kind: 'unread-divider', key: `u-${m.id}` });
      unreadInserted = true;
    }

    if (m.type === 'system' || m.senderId === SYSTEM_ID) {
      out.push({ kind: 'system', key: m.id, message: m });
      continue;
    }

    const continuesPrev =
      !!prev &&
      prev.type !== 'system' &&
      prev.senderId === m.senderId &&
      sameMinute(prev.createdAt, m.createdAt) &&
      sameDay(prev.createdAt, m.createdAt) &&
      out[out.length - 1]?.kind === 'message';
    const continuesNext =
      !!next &&
      next.type !== 'system' &&
      next.senderId === m.senderId &&
      sameMinute(next.createdAt, m.createdAt);

    out.push({
      kind: 'message',
      key: m.id,
      message: m,
      isMine: m.senderId === me,
      showProfile: !continuesPrev,
      showTime: !continuesNext,
    });
  }
  return out;
}

/** 말풍선 옆 숫자: 보낸 사람을 제외하고 아직 읽지 않은 멤버 수 */
export function unreadCountFor(message: Message, room: Room): number {
  if (message.type === 'system') return 0;
  let n = 0;
  for (const uid of room.members) {
    if (uid === message.senderId || uid === 'tomato') continue;
    const read = room.reads[uid] ?? 0;
    if (read < message.createdAt) n++;
  }
  return n;
}

/** 나에게서 삭제된 메시지 / clearedAt 이전 메시지 필터 */
export function visibleMessages(messages: Message[], me: string, clearedAt: Millis | null): Message[] {
  return messages.filter(
    (m) => !(m.hiddenFor?.includes(me)) && (clearedAt == null || m.createdAt > clearedAt),
  );
}
