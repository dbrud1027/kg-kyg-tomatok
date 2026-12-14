import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { MarkdownText } from './RichText';
import type { Message, Profile, Room } from '../../lib/api';
import { TOMATO_ID } from '../../lib/api';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { Mascot } from '../../components/Mascot';
import { buildList } from '../../lib/grouping';
import { formatDateDivider, previewText } from '../../lib/format';
import { MessageItem, type MessageHandlers } from './MessageItem';

export interface OutboxItem {
  id: string;
  previews: string[];
  progress: number; // 0..1
  /** 동영상 한 개 (previews[0] = 로컬 동영상 주소) */
  video?: boolean;
}

export interface StreamState {
  text: string;
  stage: 'thinking' | 'searching' | 'drawing' | null;
}

const STAGE_LABEL = { thinking: '생각하는 중…', searching: '웹에서 찾아보는 중…', drawing: '그림 그리는 중… 🎨' };

interface Props {
  room: Room;
  messages: Message[];
  me: string;
  user: (uid: string) => Profile | undefined;
  handlers: MessageHandlers;
  highlight: string;
  flashId: string | null;
  initialRead: number | null;
  hasMore: boolean;
  onLoadMore: () => void;
  outbox: OutboxItem[];
  /** 이 방으로 보낼 AI 이미지를 만드는 중 */
  aiJob?: { label: string; mode: 'generate' | 'edit'; prompt: string } | null;
  stream: StreamState | null;
  typingUids: string[];
  /** 외부에서 특정 메시지로 스크롤 요청 */
  scrollTarget: { id: string; seq: number } | null;
  bottomSignal: number;
}

export function MessageList(p: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);
  const firstRender = useRef(true);
  const prevLastId = useRef<string | null>(null);
  const prevFirstId = useRef<string | null>(null);
  const loadAnchor = useRef<{ height: number; top: number } | null>(null);
  const [newMsg, setNewMsg] = useState<Message | null>(null);
  const [showDown, setShowDown] = useState(false);

  const memberNames = useMemo(
    () => [...p.room.members.map((u) => p.user(u)?.displayName ?? ''), '토마토'].filter(Boolean),
    [p.room.members, p.user],
  );
  const items = useMemo(() => buildList(p.messages, p.me, { unreadAfter: p.initialRead }), [p.messages, p.me, p.initialRead]);

  const scrollBottom = (smooth = false) => {
    const el = ref.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    setNewMsg(null);
  };

  // 메시지 변경 시 스크롤 정책
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !p.messages.length) return;
    const first = p.messages[0].id;
    const last = p.messages[p.messages.length - 1];

    if (firstRender.current) {
      firstRender.current = false;
      const divider = el.querySelector('.unread-divider');
      if (divider) (divider as HTMLElement).scrollIntoView({ block: 'center' });
      else el.scrollTop = el.scrollHeight;
    } else if (loadAnchor.current && first !== prevFirstId.current) {
      // 이전 메시지 로드: 보던 위치 유지
      el.scrollTop = el.scrollHeight - loadAnchor.current.height + loadAnchor.current.top;
      loadAnchor.current = null;
    } else if (last.id !== prevLastId.current) {
      if (nearBottom.current || last.senderId === p.me) scrollBottom(true);
      else if (last.senderId !== p.me) setNewMsg(last);
    }
    prevFirstId.current = first;
    prevLastId.current = last.id;
  }, [p.messages, p.me]);

  // 스트리밍/업로드/입력중 표시가 바뀌면 바닥 유지
  useLayoutEffect(() => {
    if (nearBottom.current) {
      const el = ref.current;
      if (el) el.scrollTop = el.scrollHeight;
    }
  }, [p.stream?.text, p.stream?.stage, p.outbox.length, p.typingUids.length, !!p.aiJob]);

  useEffect(() => {
    if (p.bottomSignal) scrollBottom(true);
  }, [p.bottomSignal]);

  useEffect(() => {
    if (!p.scrollTarget) return;
    const el = ref.current?.querySelector(`[data-mid="${CSS.escape(p.scrollTarget.id)}"]`);
    if (el) (el as HTMLElement).scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [p.scrollTarget]);

  function onScroll() {
    const el = ref.current;
    if (!el) return;
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    nearBottom.current = dist < 120;
    setShowDown(dist > 600);
    if (nearBottom.current && newMsg) setNewMsg(null);
    if (el.scrollTop < 80 && p.hasMore && !loadAnchor.current) {
      loadAnchor.current = { height: el.scrollHeight, top: el.scrollTop };
      p.onLoadMore();
    }
  }

  const sender = newMsg ? (newMsg.senderId === TOMATO_ID ? undefined : p.user(newMsg.senderId)) : undefined;
  const isAi = p.room.type === 'ai';

  return (
    <>
      <div ref={ref} className="msg-list scroll" onScroll={onScroll} role="log" aria-live="polite">
        <div className="msg-list-inner">
          {p.hasMore && (
            <button className="btn btn-sm btn-ghost load-more" onClick={() => p.onLoadMore()}>
              이전 대화 더 보기
            </button>
          )}
          {!p.messages.length && (
            <div className="empty">
              <Mascot mood={isAi ? 'wink' : 'happy'} />
              {isAi ? '토마토에게 아무 말이나 걸어보세요!' : '첫 메시지를 보내보세요 👋'}
            </div>
          )}
          {items.map((it) => {
            if (it.kind === 'date') return <div key={it.key} className="date-divider">{formatDateDivider(it.at)}</div>;
            if (it.kind === 'unread-divider')
              return (
                <div key={it.key} className="unread-divider">
                  여기까지 읽었습니다
                </div>
              );
            if (it.kind === 'system')
              return (
                <div key={it.key} className="system-msg">
                  {it.message.text}
                </div>
              );
            const m = it.message;
            const replyName = m.replyTo
              ? m.replyTo.senderId === p.me
                ? '나'
                : m.replyTo.senderId === TOMATO_ID
                  ? '토마토'
                  : p.user(m.replyTo.senderId)?.displayName ?? '알 수 없음'
              : '';
            return (
              <MessageItem
                key={it.key}
                message={m}
                room={p.room}
                me={p.me}
                sender={p.user(m.senderId)}
                showProfile={it.showProfile}
                showTime={it.showTime}
                isMine={it.isMine}
                highlight={p.highlight}
                mentionNames={memberNames}
                replySenderName={replyName}
                flash={p.flashId === m.id}
                {...p.handlers}
              />
            );
          })}

          {p.outbox.map((o) => (
            <div key={o.id} className="msg-row mine first">
              <div className="msg-col">
                <div className="msg-line">
                  <div className="img-grid" style={{ width: o.previews.length === 1 ? 200 : 252 }}>
                    <div className="img-row" style={{ gridTemplateColumns: `repeat(${Math.min(3, o.previews.length)}, 1fr)` }}>
                      {o.previews.slice(0, 6).map((u, i) => (
                        <div key={i} className="img-cell">
                          {o.video ? <video src={u} muted playsInline preload="metadata" /> : <img src={u} alt="" />}
                        </div>
                      ))}
                    </div>
                    <div className="upload-veil" style={{ position: 'absolute' }} />
                  </div>
                  <div className="msg-meta">
                    <span className="msg-pending">{Math.round(o.progress * 100)}%</span>
                  </div>
                </div>
              </div>
            </div>
          ))}

          {p.aiJob && (
            <div className="msg-row mine first">
              <div className="msg-col">
                <div className="msg-line">
                  <div className="ai-pending-card" aria-live="polite">
                    <span className="spinner" style={{ width: 22, height: 22, borderWidth: 3 }} />
                    <b>AI 이미지 {p.aiJob.mode === 'edit' ? '수정' : '생성'} 중</b>
                    <span className="prompt">{p.aiJob.prompt}</span>
                    <span className="stage">{p.aiJob.label} · 다 되면 바로 보내요</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {p.stream && (
            <div className="msg-row other first">
              <div className="msg-avatar">
                <Avatar user={p.user(TOMATO_ID)} size={40} />
              </div>
              <div className="msg-col">
                <div className="msg-name">토마토</div>
                <div className="msg-line">
                  {p.stream.text ? (
                    <div className="bubble tail streaming">
                      <MarkdownText text={p.stream.text} mentionNames={[]} highlight="" />
                    </div>
                  ) : (
                    <div className="dots" aria-label="토마토가 입력 중">
                      <i />
                      <i />
                      <i />
                    </div>
                  )}
                </div>
                {p.stream.stage && p.stream.stage !== 'thinking' && (
                  <span className="bot-status" style={{ marginTop: 4 }}>
                    <span className="spinner" style={{ width: 12, height: 12, borderWidth: 2 }} /> {STAGE_LABEL[p.stream.stage]}
                  </span>
                )}
              </div>
            </div>
          )}

          {p.typingUids.length > 0 && (
            <div className="typing-row">
              <span className="dots">
                <i />
                <i />
                <i />
              </span>
              {p.typingUids.map((u) => p.user(u)?.displayName).filter(Boolean).join(', ')}님이 입력 중
            </div>
          )}
        </div>
      </div>
      <div style={{ position: 'relative' }}>
        <div className="float-zone">
          {newMsg ? (
            <button className="new-msg-chip" onClick={() => scrollBottom(true)}>
              <Avatar user={sender ?? p.user(TOMATO_ID)} size={26} />
              <span>
                <b>{newMsg.senderId === TOMATO_ID ? '토마토' : sender?.displayName}</b>{' '}
                {previewText(newMsg.type, newMsg.text, newMsg.images?.length ?? 0)}
              </span>
              <Icon name="chevDown" size={16} />
            </button>
          ) : (
            showDown && (
              <button className="scroll-down" onClick={() => scrollBottom(true)} aria-label="맨 아래로">
                <Icon name="chevDown" />
              </button>
            )
          )}
        </div>
      </div>
    </>
  );
}
