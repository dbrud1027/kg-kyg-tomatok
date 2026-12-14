import { useEffect, useRef } from 'react';
import { defaultAvatarFor } from '../../components/Avatar';
import type { DesktopBridge } from '../../lib/desktop';
import { plainText } from '../../lib/markdown';
import { useMe } from '../../state/auth';
import { useData } from '../../state/data';

/** 오프라인 동안 쌓인 오래된 메시지는 말풍선으로 띄우지 않음 */
const FRESH_MS = 5 * 60_000;

/**
 * 데스크톱 앱 안에서만 동작: 새 메시지를 바탕화면 캐릭터 말풍선으로 보내고, 말풍선을 누르면 그 메시지를 연다.
 * 방 목록 구독(lastMessage)만 보고 판단하므로 추가 읽기 비용이 없다.
 */
export function DesktopNotifier({
  bridge,
  currentRoomId,
  openRoom,
}: {
  bridge: DesktopBridge;
  currentRoomId: string | null;
  openRoom: (roomId: string, messageId?: string | null) => void;
}) {
  const me = useMe();
  const { rooms, prefsOf, user, roomTitle, totalUnread } = useData();
  const seen = useRef<Map<string, number> | null>(null);
  const current = useRef(currentRoomId);
  current.current = currentRoomId;

  useEffect(() => bridge.setUnread(totalUnread), [bridge, totalUnread]);

  useEffect(() => bridge.onOpenMessage(({ roomId, messageId }) => openRoom(roomId, messageId)), [bridge, openRoom]);

  useEffect(() => {
    const prev = seen.current;
    seen.current = new Map(rooms.map((r) => [r.id, r.lastMessageAt]));
    if (!prev) return; // 처음 받은 목록은 기준만 잡고 알리지 않음
    for (const r of rooms) {
      const lm = r.lastMessage;
      if (!lm || r.lastMessageAt <= (prev.get(r.id) ?? 0)) continue;
      if (lm.senderId === me.uid || lm.type === 'system') continue;
      if (prefsOf(r.id).muted) continue;
      if (Date.now() - lm.createdAt > FRESH_MS) continue;
      // 지금 보고 있는 방이면 띄우지 않음
      if (current.current === r.id && document.visibilityState === 'visible' && document.hasFocus()) continue;
      const sender = user(lm.senderId);
      bridge.notify({
        roomId: r.id,
        messageId: lm.id ?? null,
        roomTitle: roomTitle(r),
        group: r.type === 'group',
        senderName: sender?.displayName ?? '알 수 없음',
        // 사진이 없으면 채팅 화면과 같은 기본 토마토 그림(같은 출처 주소라 데스크톱 앱이 받아 줌)
        senderPhoto: sender?.photoURL ?? defaultAvatarFor(lm.senderId),
        text: plainText(lm).replace(/\s*\n\s*/g, ' ').slice(0, 300),
        at: lm.createdAt,
      });
    }
  }, [rooms]); // eslint-disable-line react-hooks/exhaustive-deps

  return null;
}
