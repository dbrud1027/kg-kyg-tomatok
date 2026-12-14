import { useMemo, useState } from 'react';
import { plainText } from '../../lib/markdown';
import { api, type Room } from '../../lib/api';
import { Icon } from '../../components/Icon';
import { longPress, useContextMenu } from '../../components/Menu';
import { Confirm } from '../../components/Modal';
import { badge, formatListTime } from '../../lib/format';
import { useMe } from '../../state/auth';
import { useData } from '../../state/data';
import { useUi } from '../../state/ui';
import { useShell } from '../shell/Shell';
import { NewChatModal } from './NewChatModal';
import { RoomAvatar } from './RoomAvatar';

type Folder = 'all' | 'unread' | 'direct' | 'group' | 'ai';
const FOLDERS: { id: Folder; label: string }[] = [
  { id: 'all', label: '전체' },
  { id: 'unread', label: '안읽음' },
  { id: 'direct', label: '1:1' },
  { id: 'group', label: '그룹' },
  { id: 'ai', label: '토마토 AI' },
];

export function ChatsTab() {
  const me = useMe();
  const { visibleRooms, roomTitle, prefsOf, user } = useData();
  const { openRoom, currentRoomId } = useShell();
  const { toast } = useUi();
  const menu = useContextMenu();
  const [folder, setFolder] = useState<Folder>('all');
  const [q, setQ] = useState('');
  const [creating, setCreating] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [leaving, setLeaving] = useState<Room[] | null>(null);

  const unreadOf = (r: Room) => r.unread[me.uid] ?? 0;

  const rooms = useMemo(() => {
    const query = q.trim().toLowerCase();
    return visibleRooms.filter((r) => {
      if (folder === 'unread' && unreadOf(r) === 0) return false;
      if (folder === 'direct' && r.type !== 'direct' && r.type !== 'self') return false;
      if (folder === 'group' && r.type !== 'group') return false;
      if (folder === 'ai' && r.type !== 'ai') return false;
      if (query) {
        const hay = `${roomTitle(r)} ${r.lastMessage?.text ?? ''}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleRooms, folder, q, roomTitle, me.uid]);

  const folderCount = (f: Folder) => (f === 'unread' ? visibleRooms.filter((r) => unreadOf(r) > 0).length : 0);

  function showMenu(x: number, y: number, r: Room) {
    const p = prefsOf(r.id);
    menu.open(x, y, [
      { label: p.pinned ? '상단 고정 해제' : '상단 고정', icon: 'pin', onClick: () => api.setRoomPref(r.id, { pinned: !p.pinned }) },
      { label: p.muted ? '알림 켜기' : '알림 끄기', icon: p.muted ? 'bell' : 'bellOff', onClick: () => api.setRoomPref(r.id, { muted: !p.muted }) },
      { label: '읽음 처리', icon: 'check', hidden: unreadOf(r) === 0, onClick: () => api.markRead(r.id) },
      'sep',
      { label: '나가기', icon: 'logout', danger: true, onClick: () => setLeaving([r]) },
    ]);
  }

  async function leave(list: Room[]) {
    for (const r of list) await api.leaveRoom(r, me.displayName);
    toast(list.length > 1 ? `${list.length}개 채팅방에서 나갔어요` : '채팅방에서 나갔어요');
    setSelected(new Set());
    setEditMode(false);
  }

  function lastLine(r: Room): string {
    const lm = r.lastMessage;
    if (!lm) return r.type === 'ai' ? '토마토에게 말을 걸어보세요 🍅' : '대화를 시작해 보세요';
    const text = plainText(lm).replace(/\s*\n\s*/g, ' ');
    if (r.type === 'group' && lm.senderId !== me.uid && lm.type !== 'system') {
      const n = user(lm.senderId)?.displayName;
      return n ? `${n}: ${text}` : text;
    }
    return text;
  }

  return (
    <>
      <div className="panel-head">
        <h1>채팅</h1>
        <button className="icon-btn" onClick={() => setCreating(true)} aria-label="새 채팅" title="새 채팅">
          <Icon name="newChat" />
        </button>
        <button
          className="icon-btn"
          onClick={() => {
            setEditMode((v) => !v);
            setSelected(new Set());
          }}
          aria-label="편집"
          title="편집"
          style={editMode ? { color: 'var(--accent)' } : undefined}
        >
          <Icon name={editMode ? 'close' : 'check'} />
        </button>
      </div>
      <div className="search-box">
        <Icon name="search" size={16} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="채팅방 이름, 메시지 검색" aria-label="채팅방 검색" />
      </div>
      <div className="folder-tabs" role="tablist">
        {FOLDERS.map((f) => (
          <button key={f.id} role="tab" aria-selected={folder === f.id} className={`chip${folder === f.id ? ' active' : ''}`} onClick={() => setFolder(f.id)}>
            {f.label}
            {folderCount(f.id) > 0 && <span className="badge">{folderCount(f.id)}</span>}
          </button>
        ))}
      </div>

      <div className="panel-body scroll">
        {rooms.map((r) => {
          const p = prefsOf(r.id);
          const unread = unreadOf(r);
          const isSel = selected.has(r.id);
          return (
            <button
              key={r.id}
              className={`row${currentRoomId === r.id ? ' selected' : ''}`}
              onClick={() => {
                if (editMode) {
                  const next = new Set(selected);
                  if (isSel) next.delete(r.id);
                  else next.add(r.id);
                  setSelected(next);
                } else openRoom(r.id);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                if (!editMode) showMenu(e.clientX, e.clientY, r);
              }}
              {...longPress((x, y) => !editMode && showMenu(x, y, r))}
            >
              {editMode && (
                <span className={`check${isSel ? ' on' : ''}`}>
                  <Icon name="check" size={14} stroke={3} />
                </span>
              )}
              <RoomAvatar room={r} />
              <span className="row-body">
                <span className="row-title">
                  {r.type === 'self' && <span className="tag peach">나</span>}
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{roomTitle(r)}</span>
                  {r.type === 'group' && <span className="count">{r.members.length}</span>}
                  {r.type === 'ai' && <span className="tag">AI</span>}
                  <span className="room-icons">
                    {p.pinned && <Icon name="pin" size={13} />}
                    {p.muted && <Icon name="bellOff" size={13} />}
                  </span>
                </span>
                <span className="row-sub">{lastLine(r)}</span>
              </span>
              <span className="row-right">
                <span className="row-time">{formatListTime(r.lastMessage?.createdAt ?? 0)}</span>
                {unread > 0 ? <span className={`badge${p.muted ? ' muted' : ''}`}>{badge(unread)}</span> : <span style={{ height: 18 }} />}
              </span>
            </button>
          );
        })}
        {!rooms.length && (
          <div className="empty">
            {folder === 'unread' ? '안 읽은 대화가 없어요 🎉' : q ? '검색 결과가 없어요' : '아직 대화가 없어요'}
            {folder === 'all' && !q && (
              <button className="btn btn-soft btn-sm" onClick={() => setCreating(true)}>
                새 채팅 시작
              </button>
            )}
          </div>
        )}
      </div>

      {editMode && (
        <div className="edit-bar">
          <button
            className="btn"
            disabled={!selected.size}
            onClick={async () => {
              for (const id of selected) await api.markRead(id);
              toast('읽음 처리했어요');
              setSelected(new Set());
              setEditMode(false);
            }}
          >
            읽음 ({selected.size})
          </button>
          <button className="btn btn-primary" disabled={!selected.size} onClick={() => setLeaving(visibleRooms.filter((r) => selected.has(r.id)))}>
            나가기
          </button>
        </div>
      )}

      {menu.element}
      {creating && <NewChatModal onClose={() => setCreating(false)} />}
      {leaving && (
        <Confirm
          title="채팅방 나가기"
          danger
          confirmLabel="나가기"
          message={
            leaving.length > 1
              ? `${leaving.length}개 채팅방에서 나갈까요? 대화 내용이 내 목록에서 삭제돼요.`
              : leaving[0].type === 'group'
                ? '나가면 대화 내용이 모두 삭제되고 다시 초대받기 전까지 들어올 수 없어요.'
                : '대화 내용이 내 목록에서 삭제돼요. 상대가 새 메시지를 보내면 다시 나타나요.'
          }
          onConfirm={() => leave(leaving)}
          onClose={() => setLeaving(null)}
        />
      )}
    </>
  );
}
