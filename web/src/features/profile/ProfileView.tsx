import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, TOMATO_ID } from '../../lib/api';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { useMe } from '../../state/auth';
import { useData } from '../../state/data';
import { useUi } from '../../state/ui';
import { useShell } from '../shell/Shell';
import { EditProfileModal } from './EditProfileModal';

export function ProfileView({ uid, onClose }: { uid: string; onClose: () => void }) {
  const me = useMe();
  const { user, friendOf } = useData();
  const { openRoom } = useShell();
  const { toast } = useUi();
  const [editing, setEditing] = useState(false);
  const p = user(uid);
  const isMe = uid === me.uid;
  const isTomato = uid === TOMATO_ID;
  const edge = friendOf(uid);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !editing && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, editing]);

  if (!p) return null;

  async function go(fn: () => Promise<string>) {
    const id = await fn();
    onClose();
    openRoom(id);
  }

  return createPortal(
    <div className="profile-view" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="profile-sheet" role="dialog" aria-label={`${p.displayName} 프로필`}>
        <div
          className={`profile-bg${p.bgURL ? ' has-img' : ''}`}
          data-color={p.bgColor}
          style={p.bgURL ? { backgroundImage: `url("${p.bgURL}")` } : undefined}
        />
        <div className="profile-top">
          <button className="icon-btn" onClick={onClose} aria-label="닫기">
            <Icon name="close" />
          </button>
          {!isMe && !isTomato && edge && (
            <button
              className="icon-btn"
              aria-label={edge.favorite ? '즐겨찾기 해제' : '즐겨찾기'}
              onClick={() => api.updateFriend(uid, { favorite: !edge.favorite }).then(() => toast(edge.favorite ? '즐겨찾기 해제' : '즐겨찾기에 추가했어요'))}
            >
              <Icon name="star" fill={edge.favorite ? '#FF6F59' : 'none'} />
            </button>
          )}
        </div>
        <div className="profile-card">
          <Avatar user={p} size={96} />
          <div className="profile-name">{p.displayName}</div>
          {p.statusMessage && <div className="profile-status">{p.statusMessage}</div>}
          {!isTomato && <div className="profile-id">@{p.tomatokId}</div>}
        </div>
        <div className="profile-actions">
          {isMe ? (
            <>
              <button className="profile-action" onClick={() => go(() => api.openSelfRoom())}>
                <span className="ic">
                  <Icon name="chat" />
                </span>
                나와의 채팅
              </button>
              <button className="profile-action" onClick={() => setEditing(true)}>
                <span className="ic">
                  <Icon name="edit" />
                </span>
                프로필 편집
              </button>
            </>
          ) : isTomato ? (
            <button className="profile-action" onClick={() => go(() => api.openAiRoom())}>
              <span className="ic">
                <Icon name="chat" />
              </span>
              대화하기
            </button>
          ) : (
            <>
              <button className="profile-action" onClick={() => go(() => api.openDirectRoom(uid))}>
                <span className="ic">
                  <Icon name="chat" />
                </span>
                1:1 채팅
              </button>
              {!edge || edge.hidden || edge.blocked ? (
                <button
                  className="profile-action"
                  onClick={() =>
                    (edge ? api.updateFriend(uid, { hidden: false, blocked: false }) : api.addFriend(uid)).then(() => toast('친구로 추가했어요'))
                  }
                >
                  <span className="ic">
                    <Icon name="addPerson" />
                  </span>
                  친구 추가
                </button>
              ) : (
                <button className={`profile-action${edge.favorite ? ' on' : ''}`} onClick={() => api.updateFriend(uid, { favorite: !edge.favorite })}>
                  <span className="ic">
                    <Icon name="star" />
                  </span>
                  {edge.favorite ? '즐겨찾기됨' : '즐겨찾기'}
                </button>
              )}
            </>
          )}
        </div>
      </div>
      {editing && <EditProfileModal onClose={() => setEditing(false)} />}
    </div>,
    document.body,
  );
}
