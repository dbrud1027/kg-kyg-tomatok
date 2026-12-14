import { useState, type FormEvent } from 'react';
import { api, type Profile } from '../../lib/api';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { Modal } from '../../components/Modal';
import { useMe } from '../../state/auth';
import { useData } from '../../state/data';
import { useUi } from '../../state/ui';

export function AddFriendModal({ onClose }: { onClose: () => void }) {
  const me = useMe();
  const { friendOf } = useData();
  const { toast } = useUi();
  const [id, setId] = useState('');
  const [result, setResult] = useState<Profile | null | 'none'>(null);
  const [busy, setBusy] = useState(false);

  async function search(e: FormEvent) {
    e.preventDefault();
    if (!id.trim()) return;
    setBusy(true);
    try {
      setResult((await api.findUserByTomatokId(id)) ?? 'none');
    } finally {
      setBusy(false);
    }
  }

  async function add(p: Profile) {
    await api.addFriend(p.uid);
    toast(`${p.displayName}님을 친구로 추가했어요`);
    onClose();
  }

  const edge = result && result !== 'none' ? friendOf(result.uid) : undefined;
  const already = !!edge && !edge.hidden && !edge.blocked;

  return (
    <Modal title="친구 추가" onClose={onClose}>
      <form onSubmit={search} className="field">
        <span>tomatok ID로 추가</span>
        <div style={{ display: 'flex', gap: 8 }}>
          <input
            className="input"
            autoFocus
            value={id}
            onChange={(e) => {
              setId(e.target.value.toLowerCase());
              setResult(null);
            }}
            placeholder="친구의 tomatok ID"
            autoCapitalize="none"
            spellCheck={false}
          />
          <button className="btn btn-primary" disabled={busy || !id.trim()}>
            <Icon name="search" size={18} />
          </button>
        </div>
        {api.mode === 'demo' && <span className="hint">데모: minji.lee, junho_p, newfriend 등을 검색해 보세요</span>}
      </form>

      {result === 'none' && <div className="empty">해당 ID의 사용자를 찾을 수 없어요.</div>}
      {result && result !== 'none' && (
        <div style={{ display: 'grid', justifyItems: 'center', gap: 10, padding: '8px 0 4px' }}>
          <Avatar user={result} size={88} />
          <strong style={{ fontSize: 'var(--fs-l)' }}>{result.displayName}</strong>
          {result.statusMessage && <span style={{ color: 'var(--ink-2)' }}>{result.statusMessage}</span>}
          {result.uid === me.uid ? (
            <span className="hint">내 프로필이에요</span>
          ) : already ? (
            <button className="btn" disabled>
              이미 친구예요
            </button>
          ) : (
            <button className="btn btn-primary" onClick={() => add(result)}>
              <Icon name="addPerson" size={18} /> 친구 추가
            </button>
          )}
        </div>
      )}

      <div className="divider-line" style={{ margin: '4px 0' }} />
      <div className="field">
        <span>내 tomatok ID</span>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <code style={{ flex: 1, fontSize: 'var(--fs-l)' }}>{me.tomatokId}</code>
          <button
            className="btn btn-sm"
            onClick={() => navigator.clipboard?.writeText(me.tomatokId).then(() => toast('ID를 복사했어요'))}
          >
            <Icon name="copy" size={16} /> 복사
          </button>
        </div>
      </div>
    </Modal>
  );
}
