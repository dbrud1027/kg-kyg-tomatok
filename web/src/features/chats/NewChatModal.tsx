import { useMemo, useState } from 'react';
import { api, type Profile } from '../../lib/api';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { Modal } from '../../components/Modal';
import { koCollator } from '../../lib/format';
import { useData } from '../../state/data';
import { useShell } from '../shell/Shell';

/** 친구 선택: 1명 → 1:1, 2명 이상 → 그룹 (exclude: 이미 방에 있는 멤버) */
export function FriendPicker({
  selected,
  onChange,
  exclude = [],
}: {
  selected: string[];
  onChange: (uids: string[]) => void;
  exclude?: string[];
}) {
  const { friends, user } = useData();
  const [q, setQ] = useState('');
  const list = useMemo(
    () =>
      friends
        .filter((f) => !f.blocked && !exclude.includes(f.uid))
        .map((f) => user(f.uid))
        .filter((p): p is Profile => !!p)
        .filter((p) => !q.trim() || p.displayName.toLowerCase().includes(q.trim().toLowerCase()))
        .sort((a, b) => koCollator.compare(a.displayName, b.displayName)),
    [friends, user, q, exclude],
  );
  return (
    <>
      <div className="search-box" style={{ margin: 0 }}>
        <Icon name="search" size={16} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름 검색" autoFocus />
      </div>
      {selected.length > 0 && (
        <div className="chips">
          {selected.map((uid) => (
            <button key={uid} className="chip active" onClick={() => onChange(selected.filter((u) => u !== uid))}>
              {user(uid)?.displayName} <Icon name="close" size={12} />
            </button>
          ))}
        </div>
      )}
      <div className="forward-list scroll">
        {list.map((p) => {
          const on = selected.includes(p.uid);
          return (
            <button key={p.uid} className="row" onClick={() => onChange(on ? selected.filter((u) => u !== p.uid) : [...selected, p.uid])}>
              <Avatar user={p} size={40} />
              <span className="row-body">
                <span className="row-title">{p.displayName}</span>
              </span>
              <span className={`check${on ? ' on' : ''}`}>
                <Icon name="check" size={14} stroke={3} />
              </span>
            </button>
          );
        })}
        {!list.length && <div className="empty">선택할 수 있는 친구가 없어요</div>}
      </div>
    </>
  );
}

export function NewChatModal({ onClose }: { onClose: () => void }) {
  const { openRoom } = useShell();
  const [selected, setSelected] = useState<string[]>([]);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  async function create() {
    setBusy(true);
    try {
      const id = selected.length === 1 ? await api.openDirectRoom(selected[0]) : await api.createGroupRoom(selected, name);
      onClose();
      openRoom(id);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="대화상대 선택"
      onClose={onClose}
      footer={
        <button className="btn btn-primary btn-block" disabled={!selected.length || busy} onClick={create}>
          {selected.length > 1 ? `그룹채팅 만들기 (${selected.length + 1}명)` : '1:1 채팅 시작'}
        </button>
      }
    >
      <div className="chips">
        <button
          className="chip"
          onClick={async () => {
            const id = await api.openAiRoom();
            onClose();
            openRoom(id);
          }}
        >
          🍅 토마토 AI와 대화
        </button>
        <button
          className="chip"
          onClick={async () => {
            const id = await api.openSelfRoom();
            onClose();
            openRoom(id);
          }}
        >
          나와의 채팅
        </button>
      </div>
      {selected.length > 1 && (
        <label className="field">
          <span>그룹 이름 (선택)</span>
          <input className="input" value={name} maxLength={30} onChange={(e) => setName(e.target.value)} placeholder="비워두면 참여자 이름으로 표시돼요" />
        </label>
      )}
      <FriendPicker selected={selected} onChange={setSelected} />
    </Modal>
  );
}
