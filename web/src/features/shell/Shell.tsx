import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Icon } from '../../components/Icon';
import { Mascot } from '../../components/Mascot';
import { badge } from '../../lib/format';
import { useData } from '../../state/data';
import { AI_STAGE_LABEL, useAiJobs } from '../../state/aiJobs';
import { FriendsTab } from '../friends/FriendsTab';
import { ChatsTab } from '../chats/ChatsTab';
import { MoreTab } from '../more/MoreTab';
import { ChatRoom } from '../chat/ChatRoom';
import { ProfileView } from '../profile/ProfileView';
import { DesktopNotifier } from './DesktopNotifier';
import { desktop } from '../../lib/desktop';

type Tab = 'friends' | 'chats' | 'more';

interface ShellApi {
  /** messageId 를 주면 방을 연 뒤 그 메시지로 이동 */
  openRoom(roomId: string, messageId?: string | null): void;
  closeRoom(): void;
  openProfile(uid: string): void;
  currentRoomId: string | null;
}

const Ctx = createContext<ShellApi | null>(null);
export function useShell(): ShellApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('Shell missing');
  return v;
}

function AiJobPill({ onOpen }: { onOpen: (roomId: string) => void }) {
  const { job } = useAiJobs();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!job) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [job]);
  if (!job) return null;
  const sec = Math.max(0, Math.round((now - job.startedAt) / 1000));
  return (
    <button className="ai-job-pill" onClick={() => onOpen(job.roomId)} title={`${job.roomTitle} · ${job.prompt}`}>
      <span className="spinner" style={{ width: 14, height: 14, borderWidth: 2 }} />
      <b>AI 이미지 {job.mode === 'edit' ? '수정' : '생성'}</b>
      <span>
        {AI_STAGE_LABEL[job.stage]}
        {job.stage === 'generating' && job.attempt > 1 ? ` (${job.attempt}번째)` : ''} · {sec}초
      </span>
    </button>
  );
}

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'friends', label: '친구', icon: 'person' },
  { id: 'chats', label: '채팅', icon: 'chat' },
  { id: 'more', label: '더보기', icon: 'more' },
];

export function Shell() {
  const location = useLocation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { totalUnread } = useData();
  const [profileUid, setProfileUid] = useState<string | null>(null);

  const tab = (location.pathname.split('/')[1] || '') as Tab;
  const roomId = params.get('room');

  const openRoom = useCallback(
    (id: string, messageId?: string | null) => {
      const t = tab === 'more' || !tab ? 'chats' : tab;
      const msg = messageId ? `&msg=${encodeURIComponent(messageId)}` : '';
      navigate(`/${t}?room=${encodeURIComponent(id)}${msg}`, { replace: !!roomId && window.innerWidth >= 900 });
    },
    [navigate, tab, roomId],
  );
  const closeRoom = useCallback(() => {
    if (window.history.state?.idx > 0) navigate(-1);
    else navigate(`/${tab || 'chats'}`, { replace: true });
  }, [navigate, tab]);

  const shell = useMemo<ShellApi>(
    () => ({ openRoom, closeRoom, openProfile: setProfileUid, currentRoomId: roomId }),
    [openRoom, closeRoom, roomId],
  );

  useEffect(() => {
    document.title = totalUnread > 0 ? `(${badge(totalUnread)}) tomatok` : 'tomatok';
  }, [totalUnread]);

  if (!TABS.some((t) => t.id === tab)) return <Navigate to="/friends" replace />;

  const goTab = (t: Tab) => navigate(roomId && window.innerWidth >= 900 ? `/${t}?room=${roomId}` : `/${t}`);

  return (
    <Ctx.Provider value={shell}>
      <div className={`app${roomId ? ' room-open' : ''}`}>
        <nav className="rail" aria-label="메인 메뉴">
          <img className="rail-logo" src="/tomato-character.webp?v=3" alt="tomatok" />
          {TABS.map((t) => (
            <button key={t.id} className={`rail-btn${tab === t.id ? ' active' : ''}`} onClick={() => goTab(t.id)} aria-label={t.label} title={t.label}>
              <Icon name={t.icon} size={26} stroke={tab === t.id ? 2.3 : 1.8} />
              {t.id === 'chats' && totalUnread > 0 && <span className="badge">{badge(totalUnread)}</span>}
            </button>
          ))}
          <div className="rail-spacer" />
        </nav>

        <section className="panel">
          {tab === 'friends' && <FriendsTab />}
          {tab === 'chats' && <ChatsTab />}
          {tab === 'more' && <MoreTab />}
        </section>

        <main className="main">
          {roomId ? (
            <ChatRoom key={roomId} roomId={roomId} />
          ) : (
            <div className="main-empty">
              <Mascot />
              <strong>대화를 선택해 주세요</strong>
              <span>친구를 더블클릭하거나 채팅 목록에서 방을 열어보세요.</span>
            </div>
          )}
        </main>

        <nav className="tabbar" aria-label="하단 탭">
          {TABS.map((t) => (
            <button key={t.id} className={`tab-btn${tab === t.id ? ' active' : ''}`} onClick={() => goTab(t.id)}>
              <Icon name={t.icon} size={24} stroke={tab === t.id ? 2.3 : 1.8} />
              {t.label}
              {t.id === 'chats' && totalUnread > 0 && <span className="badge">{badge(totalUnread)}</span>}
            </button>
          ))}
        </nav>
      </div>
      <AiJobPill onOpen={openRoom} />
      {desktop && <DesktopNotifier bridge={desktop} currentRoomId={roomId} openRoom={openRoom} />}
      {profileUid && <ProfileView uid={profileUid} onClose={() => setProfileUid(null)} />}
    </Ctx.Provider>
  );
}
