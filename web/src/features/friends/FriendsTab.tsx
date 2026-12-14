import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, type Profile } from '../../lib/api';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { longPress, useContextMenu } from '../../components/Menu';
import { isBirthdayToday, koCollator } from '../../lib/format';
import { useMe } from '../../state/auth';
import { TOMATO_PROFILE, useData } from '../../state/data';
import { useUi } from '../../state/ui';
import { useShell } from '../shell/Shell';
import { AddFriendModal } from './AddFriendModal';

const UPDATED_WINDOW = 7 * 24 * 60 * 60 * 1000;
const NEW_BADGE_WINDOW = 24 * 60 * 60 * 1000;
/** 마우스 환경: 한 번 클릭 = 프로필, 더블클릭 = 1:1 채팅. 프로필을 이만큼 늦게 열어 두 번째 클릭이 프로필 창에 막히지 않게 함 */
const DOUBLE_CLICK_WAIT = 230;

function Section({ id, title, count, collapsed, onToggle, children }: { id: string; title: string; count?: number; collapsed: boolean; onToggle: (id: string) => void; children: ReactNode }) {
  return (
    <div>
      <button className={`section-head${collapsed ? ' collapsed' : ''}`} onClick={() => onToggle(id)} aria-expanded={!collapsed}>
        {title}
        {count != null && <span>{count}</span>}
        <span className="chev">
          <Icon name="chevDown" size={16} />
        </span>
      </button>
      {!collapsed && children}
    </div>
  );
}

export function FriendsTab() {
  const me = useMe();
  const { friends, user } = useData();
  const { openRoom, openProfile } = useShell();
  const { toast } = useUi();
  const menu = useContextMenu();
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const toggle = (id: string) => setCollapsed((c) => ({ ...c, [id]: !c[id] }));
  const clickTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(clickTimer.current), []);

  function clickRow(uid: string) {
    window.clearTimeout(clickTimer.current);
    if (!window.matchMedia?.('(hover: hover)').matches) return openProfile(uid);
    clickTimer.current = window.setTimeout(() => openProfile(uid), DOUBLE_CLICK_WAIT);
  }
  function doubleClickRow(uid: string) {
    window.clearTimeout(clickTimer.current);
    void startChat(uid);
  }

  const list = useMemo(() => {
    return friends
      .filter((f) => !f.hidden && !f.blocked)
      .map((f) => ({ edge: f, p: user(f.uid) }))
      .filter((x): x is { edge: typeof x.edge; p: Profile } => !!x.p)
      .sort((a, b) => koCollator.compare(a.p.displayName, b.p.displayName));
  }, [friends, user]);

  const now = Date.now();
  const favorites = list.filter((x) => x.edge.favorite);
  const birthdays = list.filter((x) => isBirthdayToday(x.p.birthday, now));
  const updated = list
    .filter((x) => now - x.p.profileUpdatedAt < UPDATED_WINDOW && x.p.profileUpdatedAt > x.edge.addedAt)
    .sort((a, b) => b.p.profileUpdatedAt - a.p.profileUpdatedAt);
  const query = q.trim().toLowerCase();
  const results = query ? list.filter((x) => x.p.displayName.toLowerCase().includes(query) || x.p.statusMessage.toLowerCase().includes(query)) : [];

  async function startChat(uid: string) {
    openRoom(await api.openDirectRoom(uid));
  }
  async function openTomato() {
    openRoom(await api.openAiRoom());
  }

  function showMenu(x: number, y: number, p: Profile, favorite: boolean) {
    menu.open(x, y, [
      { label: '1:1 채팅', icon: 'chat', onClick: () => startChat(p.uid) },
      { label: '프로필 보기', icon: 'user', onClick: () => openProfile(p.uid) },
      'sep',
      {
        label: favorite ? '즐겨찾기 해제' : '즐겨찾기에 추가',
        icon: 'star',
        onClick: () => api.updateFriend(p.uid, { favorite: !favorite }).then(() => toast(favorite ? '즐겨찾기에서 뺐어요' : '즐겨찾기에 추가했어요')),
      },
      { label: '숨김', icon: 'eyeOff', onClick: () => api.updateFriend(p.uid, { hidden: true }).then(() => toast(`${p.displayName}님을 숨겼어요 (더보기 > 숨김 친구)`)) },
      { label: '차단', icon: 'block', danger: true, onClick: () => api.updateFriend(p.uid, { blocked: true }).then(() => toast(`${p.displayName}님을 차단했어요`)) },
    ]);
  }

  const row = (p: Profile, favorite: boolean, key: string) => {
    const isNew = now - p.profileUpdatedAt < NEW_BADGE_WINDOW && p.profileUpdatedAt > 0;
    return (
      <button
        key={key}
        className="row"
        onClick={(e) => e.detail < 2 && clickRow(p.uid)}
        onDoubleClick={() => doubleClickRow(p.uid)}
        onContextMenu={(e) => {
          e.preventDefault();
          showMenu(e.clientX, e.clientY, p, favorite);
        }}
        {...longPress((x, y) => showMenu(x, y, p, favorite))}
      >
        <Avatar user={p} size={44} />
        <span className="row-body">
          <span className="row-title">
            {p.displayName}
            {isNew && <span className="new-dot" aria-label="새 업데이트" />}
          </span>
          {p.statusMessage && <span className="row-sub">{p.statusMessage}</span>}
        </span>
      </button>
    );
  };

  return (
    <>
      <div className="panel-head">
        <h1>친구</h1>
        <button className="icon-btn" onClick={() => setAdding(true)} aria-label="친구 추가" title="친구 추가">
          <Icon name="addPerson" />
        </button>
      </div>
      <div className="search-box">
        <Icon name="search" size={16} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름, 상태메시지 검색" aria-label="친구 검색" />
      </div>
      <div className="panel-body scroll">
        {query ? (
          <>
            <div className="section-head">검색 결과 {results.length}</div>
            {results.map((x) => row(x.p, x.edge.favorite, `s-${x.p.uid}`))}
            {!results.length && <div className="empty">일치하는 친구가 없어요</div>}
          </>
        ) : (
          <>
            <button className="row row-me" onClick={() => openProfile(me.uid)}>
              <Avatar user={me} size={56} />
              <span className="row-body">
                <span className="row-title">{me.displayName}</span>
                <span className="row-sub">{me.statusMessage || '상태메시지를 입력해 보세요'}</span>
              </span>
            </button>

            <div className="divider-line" />
            <button className="row" onClick={openTomato} onDoubleClick={openTomato}>
              <Avatar user={TOMATO_PROFILE} size={44} />
              <span className="row-body">
                <span className="row-title">
                  토마토 <span className="tag">AI</span>
                </span>
                <span className="row-sub">{TOMATO_PROFILE.statusMessage}</span>
              </span>
              <span className="row-right">
                <Icon name="chevRight" size={18} />
              </span>
            </button>

            {birthdays.length > 0 && (
              <Section id="bday" title="🎂 생일인 친구" count={birthdays.length} collapsed={!!collapsed.bday} onToggle={toggle}>
                {birthdays.map((x) => row(x.p, x.edge.favorite, `b-${x.p.uid}`))}
              </Section>
            )}

            {updated.length > 0 && (
              <Section id="upd" title="업데이트한 프로필" count={updated.length} collapsed={!!collapsed.upd} onToggle={toggle}>
                <div className="updated-strip">
                  {updated.map((x) => (
                    <button key={x.p.uid} className="mini-profile" onClick={() => openProfile(x.p.uid)}>
                      <Avatar user={x.p} size={48} ring />
                      <span>{x.p.displayName}</span>
                    </button>
                  ))}
                </div>
              </Section>
            )}

            {favorites.length > 0 && (
              <Section id="fav" title="즐겨찾기" count={favorites.length} collapsed={!!collapsed.fav} onToggle={toggle}>
                {favorites.map((x) => row(x.p, true, `f-${x.p.uid}`))}
              </Section>
            )}

            <Section id="all" title="친구" count={list.length} collapsed={!!collapsed.all} onToggle={toggle}>
              {list.map((x) => row(x.p, x.edge.favorite, `a-${x.p.uid}`))}
              {!list.length && (
                <div className="empty">
                  아직 친구가 없어요.
                  <button className="btn btn-soft btn-sm" onClick={() => setAdding(true)}>
                    ID로 친구 추가
                  </button>
                </div>
              )}
            </Section>
            <div style={{ height: 24 }} />
          </>
        )}
      </div>
      {menu.element}
      {adding && <AddFriendModal onClose={() => setAdding(false)} />}
    </>
  );
}
