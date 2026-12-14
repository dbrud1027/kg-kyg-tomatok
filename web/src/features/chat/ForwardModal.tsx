import { useMemo, useState } from 'react';
import { plainText } from '../../lib/markdown';
import { api, type Message, type MessageDraft } from '../../lib/api';
import { Modal } from '../../components/Modal';
import { Icon } from '../../components/Icon';
import { useData } from '../../state/data';
import { useUi } from '../../state/ui';
import { RoomAvatar } from '../chats/RoomAvatar';

const MAX_TARGETS = 10;

/** 메시지 전달: 최대 10개 방에 한 번에 */
export function ForwardModal({ message, onClose }: { message: Message; onClose: () => void }) {
  const { visibleRooms, roomTitle } = useData();
  const { toast } = useUi();
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const list = useMemo(() => {
    const k = q.trim().toLowerCase();
    return visibleRooms.filter((r) => !k || roomTitle(r).toLowerCase().includes(k));
  }, [visibleRooms, roomTitle, q]);

  async function send() {
    setBusy(true);
    const draft: MessageDraft =
      message.type === 'poll'
        ? { type: 'text', text: `📊 ${message.text}\n${message.poll?.options.map((o) => `· ${o.text}`).join('\n') ?? ''}` }
        : {
            type: message.type,
            // 토마토 답장의 링크는 본문에서 빠져 카드로만 있으므로 전달할 때 주소를 다시 붙인다
            text: message.links?.length ? [plainText(message), ...message.links.map((l) => l.url)].filter(Boolean).join('\n') : plainText(message),
            images: message.images,
            video: message.video,
            emoticon: message.emoticon,
            ai: message.ai,
          };
    try {
      const rooms = visibleRooms.filter((r) => sel.includes(r.id));
      await Promise.all(rooms.map((r) => api.sendMessage(r, draft)));
      toast(`${rooms.length}개 채팅방에 전달했어요`);
      onClose();
    } catch {
      toast('전달하지 못했어요');
      setBusy(false);
    }
  }

  return (
    <Modal
      title="전달하기"
      onClose={onClose}
      footer={
        <button className="btn btn-primary btn-block" disabled={!sel.length || busy} onClick={send}>
          {busy ? '보내는 중…' : `보내기${sel.length ? ` (${sel.length})` : ''}`}
        </button>
      }
    >
      <div className="search-box" style={{ marginBottom: 8 }}>
        <Icon name="search" size={18} />
        <input placeholder="채팅방 이름 검색" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="forward-list scroll">
        {list.map((r) => {
          const on = sel.includes(r.id);
          return (
            <button
              key={r.id}
              className="row"
              onClick={() => {
                if (on) setSel(sel.filter((x) => x !== r.id));
                else if (sel.length >= MAX_TARGETS) toast(`최대 ${MAX_TARGETS}개 방까지 선택할 수 있어요`);
                else setSel([...sel, r.id]);
              }}
            >
              <RoomAvatar room={r} size={40} />
              <span className="row-body">
                <span className="row-title">{roomTitle(r)}</span>
              </span>
              <span className={`check${on ? ' on' : ''}`}>
                <Icon name="check" size={14} stroke={3} />
              </span>
            </button>
          );
        })}
        {!list.length && <div className="empty">검색 결과가 없어요</div>}
      </div>
    </Modal>
  );
}
