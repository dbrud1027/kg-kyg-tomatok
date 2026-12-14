import { useMemo, useState } from 'react';
import { api, TOMATO_ID, type ImageRef, type Message, type Room } from '../../lib/api';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { Confirm, Modal } from '../../components/Modal';
import { useMe } from '../../state/auth';
import { useData } from '../../state/data';
import { useUi } from '../../state/ui';
import { extractLinks } from '../../lib/text';
import { formatListTime, koCollator } from '../../lib/format';
import { FriendPicker } from '../chats/NewChatModal';
import { useShell } from '../shell/Shell';

type Tab = 'photos' | 'links' | 'people';

interface Props {
  room: Room;
  messages: Message[];
  onClose(): void;
  onOpenImages(images: ImageRef[], index: number): void;
  onSearch(): void;
}

/** 채팅방 서랍: 사진·링크 모아보기, 대화상대, 방 설정 */
export function RoomDrawer({ room, messages, onClose, onOpenImages, onSearch }: Props) {
  const me = useMe();
  const { user, prefsOf, roomTitle } = useData();
  const { openProfile, openRoom, closeRoom } = useShell();
  const { toast } = useUi();
  const [tab, setTab] = useState<Tab>(room.type === 'group' ? 'people' : 'photos');
  const [inviting, setInviting] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(room.name ?? '');
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const prefs = prefsOf(room.id);

  const photos = useMemo(
    () =>
      messages
        .filter((m) => !m.deleted && (m.type === 'images' || m.type === 'ai_image'))
        .flatMap((m) => m.images ?? [])
        .reverse(),
    [messages],
  );
  const links = useMemo(
    () =>
      messages
        .filter((m) => !m.deleted && m.type === 'text')
        .flatMap((m) => extractLinks(m.text).map((url) => ({ url, m })))
        .reverse(),
    [messages],
  );
  const people = useMemo(() => {
    const list = room.members.filter((u) => u !== me.uid).map((u) => user(u)).filter((u): u is NonNullable<typeof u> => !!u);
    list.sort((a, b) => koCollator.compare(a.displayName, b.displayName));
    return [me, ...list];
  }, [room.members, user, me]);

  const canInvite = room.type === 'group' || room.type === 'direct';
  const canLeave = room.type === 'group' || room.type === 'direct';

  async function invite() {
    if (!picked.length) return;
    try {
      if (room.type === 'direct') {
        // 1:1에서 초대하면 기존 대화는 그대로 두고 새 그룹방을 만든다
        const others = room.members.filter((u) => u !== me.uid);
        const id = await api.createGroupRoom([...others, ...picked], null);
        setInviting(false);
        onClose();
        openRoom(id);
      } else {
        const names = picked.map((u) => user(u)?.displayName ?? '친구');
        await api.inviteToRoom(room, picked, me.displayName, names);
        toast(`${names.join(', ')}님을 초대했어요`);
        setInviting(false);
      }
      setPicked([]);
    } catch {
      toast('초대하지 못했어요');
    }
  }

  return (
    <aside className="drawer" aria-label="채팅방 서랍">
      <div className="panel-head">
        <h2 style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{roomTitle(room)}</h2>
        <button className="icon-btn" onClick={onSearch} aria-label="대화 검색">
          <Icon name="search" />
        </button>
        <button className="icon-btn" onClick={onClose} aria-label="닫기">
          <Icon name="close" />
        </button>
      </div>

      <div className="drawer-tabs">
        {(
          [
            ['photos', `사진 ${photos.length}`],
            ['links', `링크 ${links.length}`],
            ['people', `대화상대 ${room.type === 'ai' ? 2 : room.members.length}`],
          ] as [Tab, string][]
        ).map(([id, label]) => (
          <button key={id} className={`chip${tab === id ? ' active' : ''}`} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>

      <div className="scroll" style={{ flex: 1, minHeight: 0 }}>
        {tab === 'photos' &&
          (photos.length ? (
            <div className="drawer-grid">
              {photos.map((img, i) => (
                <button key={`${img.path}-${i}`} onClick={() => onOpenImages(photos, i)} aria-label={`사진 ${i + 1}`}>
                  <img src={img.url} alt="" loading="lazy" />
                </button>
              ))}
            </div>
          ) : (
            <div className="empty">주고받은 사진이 여기에 모여요</div>
          ))}

        {tab === 'links' &&
          (links.length ? (
            links.map(({ url, m }, i) => (
              <a key={`${m.id}-${i}`} className="link-item" href={url} target="_blank" rel="noopener noreferrer">
                <b>{url}</b>
                <span>
                  {m.senderId === me.uid ? '나' : user(m.senderId)?.displayName ?? ''} · {formatListTime(m.createdAt)}
                </span>
              </a>
            ))
          ) : (
            <div className="empty">공유된 링크가 없어요</div>
          ))}

        {tab === 'people' && (
          <div style={{ paddingBottom: 8 }}>
            {canInvite && (
              <button className="row" onClick={() => setInviting(true)}>
                <span className="avatar" style={{ width: 40, height: 40, display: 'grid', placeItems: 'center', background: 'var(--c-mint)', color: '#000' }}>
                  <Icon name="addPerson" size={20} />
                </span>
                <span className="row-body">
                  <span className="row-title">대화상대 초대</span>
                  {room.type === 'direct' && <span className="row-sub">새 그룹 채팅방이 만들어져요</span>}
                </span>
              </button>
            )}
            {room.type === 'ai' && (
              <button className="row" onClick={() => openProfile(TOMATO_ID)}>
                <Avatar user={user(TOMATO_ID)} size={40} />
                <span className="row-body">
                  <span className="row-title">토마토</span>
                  <span className="row-sub">AI 친구</span>
                </span>
              </button>
            )}
            {people.map((u) => (
              <button key={u.uid} className="row" onClick={() => openProfile(u.uid)}>
                <Avatar user={u} size={40} />
                <span className="row-body">
                  <span className="row-title">
                    {u.uid === me.uid && <span className="tag">나</span>}
                    {u.displayName}
                  </span>
                  {u.statusMessage && <span className="row-sub">{u.statusMessage}</span>}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="settings-group" style={{ margin: 12 }}>
        {room.type === 'group' && (
          <button className="settings-item" onClick={() => setRenaming(true)}>
            <Icon name="edit" size={20} />
            <span style={{ flex: 1 }}>채팅방 이름</span>
            <span style={{ color: 'var(--ink-3)', fontSize: 'var(--fs-s)' }}>{room.name || '설정 안 함'}</span>
          </button>
        )}
        <label className="settings-item toggle">
          <Icon name={prefs.muted ? 'bellOff' : 'bell'} size={20} />
          <span style={{ flex: 1 }}>알림</span>
          <input type="checkbox" checked={!prefs.muted} onChange={(e) => api.setRoomPref(room.id, { muted: !e.target.checked })} />
          <span className="track" />
        </label>
        <label className="settings-item toggle">
          <Icon name="pin" size={20} />
          <span style={{ flex: 1 }}>채팅방 상단 고정</span>
          <input
            type="checkbox"
            checked={prefs.pinned}
            onChange={(e) => api.setRoomPref(room.id, { pinned: e.target.checked, pinnedAt: e.target.checked ? Date.now() : null })}
          />
          <span className="track" />
        </label>
        {canLeave ? (
          <button className="settings-item" style={{ color: 'var(--accent)' }} onClick={() => setConfirmLeave(true)}>
            <Icon name="logout" size={20} />
            채팅방 나가기
          </button>
        ) : (
          <button className="settings-item" style={{ color: 'var(--accent)' }} onClick={() => setConfirmClear(true)}>
            <Icon name="trash" size={20} />
            대화 내용 모두 지우기
          </button>
        )}
      </div>

      {inviting && (
        <Modal
          title="대화상대 초대"
          onClose={() => setInviting(false)}
          footer={
            <button className="btn btn-primary btn-block" disabled={!picked.length} onClick={invite}>
              {picked.length ? `${picked.length}명 초대` : '친구를 골라 주세요'}
            </button>
          }
        >
          <FriendPicker selected={picked} onChange={setPicked} exclude={room.members} />
        </Modal>
      )}
      {renaming && (
        <Modal
          title="채팅방 이름"
          onClose={() => setRenaming(false)}
          sheet={false}
          footer={
            <button
              className="btn btn-primary btn-block"
              onClick={async () => {
                await api.renameRoom(room.id, name.trim() || null);
                setRenaming(false);
              }}
            >
              저장
            </button>
          }
        >
          <input className="input" maxLength={30} value={name} placeholder="비워두면 참여자 이름으로 표시돼요" onChange={(e) => setName(e.target.value)} autoFocus />
        </Modal>
      )}
      {confirmLeave && (
        <Confirm
          title="채팅방 나가기"
          message={room.type === 'group' ? '나가면 대화 내용이 모두 사라지고 채팅 목록에서도 삭제돼요.' : '대화 내용이 모두 사라지고 채팅 목록에서 삭제돼요.'}
          confirmLabel="나가기"
          danger
          onConfirm={async () => {
            await api.leaveRoom(room, me.displayName);
            onClose();
            closeRoom();
          }}
          onClose={() => setConfirmLeave(false)}
        />
      )}
      {confirmClear && (
        <Confirm
          title="대화 내용 지우기"
          message="이 기기와 내 계정에서 지금까지의 대화가 보이지 않게 돼요."
          confirmLabel="지우기"
          danger
          onConfirm={() => api.setRoomPref(room.id, { clearedAt: Date.now() })}
          onClose={() => setConfirmClear(false)}
        />
      )}
    </aside>
  );
}
