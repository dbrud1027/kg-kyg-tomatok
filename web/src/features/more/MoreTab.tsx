import { useState } from 'react';
import { api, type Profile } from '../../lib/api';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { Modal } from '../../components/Modal';
import { useMe } from '../../state/auth';
import { useData } from '../../state/data';
import { useUi } from '../../state/ui';
import { useShell } from '../shell/Shell';

function ManageFriends({ kind, onClose }: { kind: 'hidden' | 'blocked'; onClose: () => void }) {
  const { friends, user } = useData();
  const { toast } = useUi();
  const list = friends.filter((f) => f[kind]).map((f) => user(f.uid)).filter((p): p is Profile => !!p);
  return (
    <Modal title={kind === 'hidden' ? '숨김 친구 관리' : '차단 친구 관리'} onClose={onClose}>
      {list.map((p) => (
        <div key={p.uid} className="row" style={{ padding: '6px 0' }}>
          <Avatar user={p} size={40} />
          <span className="row-body">
            <span className="row-title">{p.displayName}</span>
          </span>
          <button
            className="btn btn-sm"
            onClick={() => api.updateFriend(p.uid, { [kind]: false }).then(() => toast(kind === 'hidden' ? '친구 목록으로 복원했어요' : '차단을 해제했어요'))}
          >
            {kind === 'hidden' ? '친구로 복원' : '차단 해제'}
          </button>
        </div>
      ))}
      {!list.length && <div className="empty">{kind === 'hidden' ? '숨긴 친구가 없어요' : '차단한 친구가 없어요'}</div>}
    </Modal>
  );
}

export function MoreTab() {
  const me = useMe();
  const { openProfile } = useShell();
  const { theme, setTheme } = useUi();
  const [manage, setManage] = useState<'hidden' | 'blocked' | null>(null);
  const themeLabel = { system: '시스템 설정', light: '라이트', dark: '다크' }[theme];
  const nextTheme = { system: 'light', light: 'dark', dark: 'system' } as const;

  return (
    <>
      <div className="panel-head">
        <h1>더보기</h1>
      </div>
      <div className="panel-body scroll">
        <button className="row row-me" onClick={() => openProfile(me.uid)}>
          <Avatar user={me} size={56} />
          <span className="row-body">
            <span className="row-title">{me.displayName}</span>
            <span className="row-sub">@{me.tomatokId}</span>
          </span>
          <Icon name="chevRight" size={18} />
        </button>

        <div className="settings-label">화면</div>
        <div className="settings-group">
          <button className="settings-item" onClick={() => setTheme(nextTheme[theme])}>
            <Icon name="moon" />
            <span className="grow">테마</span>
            <span className="sub">{themeLabel}</span>
          </button>
        </div>

        <div className="settings-label">친구</div>
        <div className="settings-group">
          <button className="settings-item" onClick={() => setManage('hidden')}>
            <Icon name="eyeOff" />
            <span className="grow">숨김 친구 관리</span>
            <Icon name="chevRight" size={18} />
          </button>
          <button className="settings-item" onClick={() => setManage('blocked')}>
            <Icon name="block" />
            <span className="grow">차단 친구 관리</span>
            <Icon name="chevRight" size={18} />
          </button>
        </div>

        <div className="settings-label">계정</div>
        <div className="settings-group">
          <button className="settings-item" onClick={() => api.signOut()}>
            <Icon name="logout" />
            <span className="grow">로그아웃</span>
          </button>
        </div>

        <div className="about">
          tomatok v0.1.0 · {api.mode === 'demo' ? '데모 모드 (브라우저 메모리)' : 'Firebase 연결됨'}
          <br />
          AI 대화: gpt-6.1-terra · AI 이미지: gpt-image-2.6-sunburst
          <br />
          tomatok은 독립적으로 개발된 서비스이며 다른 메신저 서비스와 제휴 관계가 없습니다.
        </div>
      </div>
      {manage && <ManageFriends kind={manage} onClose={() => setManage(null)} />}
    </>
  );
}
