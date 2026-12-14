import { memo, type MouseEvent } from 'react';
import type { ImageRef, LinkPreview, Message, Profile, Room } from '../../lib/api';
import { emoticonUrl } from '../../lib/emoticons';
import { TOMATO_ID } from '../../lib/api';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { longPress } from '../../components/Menu';
import { formatClock } from '../../lib/format';
import { fitSize, gridRows } from '../../lib/imageGrid';
import { formatDuration } from '../../lib/format';
import { isEmojiOnly } from '../../lib/text';
import { stripMarkdown } from '../../lib/markdown';
import { MarkdownText, Text } from './RichText';
import { unreadCountFor } from '../../lib/grouping';

const MAX_GRID_CELLS = 12;

export interface MessageHandlers {
  onMenu(x: number, y: number, m: Message): void;
  onReact(m: Message, emoji: string): void;
  onReply(m: Message): void;
  onOpenImages(images: ImageRef[], index: number, m: Message): void;
  onOpenProfile(uid: string): void;
  onJump(messageId: string): void;
  onVote(m: Message, optionIds: string[]): void;
  onClosePoll(m: Message): void;
  onShowPrompt(m: Message): void;
}

interface Props extends MessageHandlers {
  message: Message;
  room: Room;
  me: string;
  sender: Profile | undefined;
  showProfile: boolean;
  showTime: boolean;
  isMine: boolean;
  highlight: string;
  mentionNames: string[];
  replySenderName: string;
  flash: boolean;
}

function ImagesView({ m, onOpen }: { m: Message; onOpen: (i: number) => void }) {
  const imgs = m.images ?? [];
  if (imgs.length === 1) {
    const s = fitSize(imgs[0].w, imgs[0].h);
    return (
      <div className="img-single" style={{ width: s.w, height: s.h }}>
        <img src={imgs[0].url} alt="사진" loading="lazy" onClick={() => onOpen(0)} />
      </div>
    );
  }
  const shown = imgs.slice(0, MAX_GRID_CELLS);
  const rows = gridRows(shown.length);
  let idx = 0;
  return (
    <div className="img-grid" role="group" aria-label={`사진 ${imgs.length}장`}>
      {rows.map((n, r) => (
        <div key={r} className="img-row" style={{ gridTemplateColumns: `repeat(${n}, 1fr)` }}>
          {Array.from({ length: n }, () => {
            const i = idx++;
            const isLast = i === shown.length - 1 && imgs.length > shown.length;
            return (
              <div key={i} className="img-cell">
                <img src={shown[i].url} alt={`사진 ${i + 1}`} loading="lazy" onClick={() => onOpen(i)} />
                {isLast && <span className="img-more">+{imgs.length - shown.length}</span>}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function VideoView({ m }: { m: Message }) {
  const v = m.video!;
  const s = fitSize(v.w || 16, v.h || 9, 240, 320);
  return (
    <div className="vid-single" style={{ width: s.w, height: s.h }}>
      <video src={v.url} poster={v.poster?.url} controls playsInline preload="metadata" aria-label="동영상" />
      {v.duration > 0 && <span className="vid-len">{formatDuration(v.duration)}</span>}
    </div>
  );
}

/** 링크 미리보기 카드 — 누르면 새 탭으로 이동 */
function LinkCards({ links }: { links: LinkPreview[] }) {
  return (
    <div className="link-cards">
      {links.map((l) => (
        <a key={l.url} className="link-card" href={l.url} target="_blank" rel="noopener noreferrer" title={l.url}>
          {l.image ? (
            <img
              className="link-card-img"
              src={l.image}
              alt=""
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={(e) => ((e.currentTarget as HTMLImageElement).style.display = 'none')}
            />
          ) : (
            <span className="link-card-img empty" aria-hidden="true">
              <Icon name="link" size={22} />
            </span>
          )}
          <span className="link-card-body">
            <b>{l.title || l.siteName}</b>
            {l.description && <span className="desc">{l.description}</span>}
            <span className="site">{l.siteName}</span>
          </span>
        </a>
      ))}
    </div>
  );
}

function PollView({ m, me, onVote, onClose }: { m: Message; me: string; onVote: (ids: string[]) => void; onClose: () => void }) {
  const poll = m.poll!;
  const voters = Object.keys(poll.votes).filter((u) => poll.votes[u]?.length);
  const mine = poll.votes[me] ?? [];
  const counts = Object.fromEntries(poll.options.map((o) => [o.id, voters.filter((u) => poll.votes[u].includes(o.id)).length]));
  const max = Math.max(1, voters.length);
  return (
    <div className="poll-card">
      <h4>
        <Icon name="poll" size={18} /> {m.text}
      </h4>
      <div className="poll-sub">
        {poll.multi ? '복수 선택' : '단일 선택'} · {voters.length}명 참여{poll.closed ? ' · 종료됨' : ''}
      </div>
      {poll.options.map((o) => {
        const on = mine.includes(o.id);
        return (
          <button
            key={o.id}
            className={`poll-opt${on ? ' voted' : ''}`}
            disabled={poll.closed}
            onClick={() => {
              if (poll.multi) onVote(on ? mine.filter((x) => x !== o.id) : [...mine, o.id]);
              else onVote(on ? [] : [o.id]);
            }}
          >
            <span className="fill" style={{ width: `${(counts[o.id] / max) * 100}%` }} />
            <span className={`check${on ? ' on' : ''}`}>
              <Icon name="check" size={12} stroke={3} />
            </span>
            <span className="grow">{o.text}</span>
            <b>{counts[o.id]}</b>
          </button>
        );
      })}
      {m.senderId === me && !poll.closed && (
        <button className="btn btn-sm" onClick={onClose}>
          투표 종료
        </button>
      )}
    </div>
  );
}

export const MessageItem = memo(function MessageItem(p: Props) {
  const { message: m, room, me, sender, showProfile, showTime, isMine } = p;

  if (m.deleted) return <div className="deleted-line">메시지가 삭제되었습니다.</div>;

  const unread = unreadCountFor(m, room);
  const onCtx = (e: MouseEvent) => {
    e.preventDefault();
    p.onMenu(e.clientX, e.clientY, m);
  };
  const lp = longPress((x, y) => p.onMenu(x, y, m));
  const reactions = Object.entries(m.reactions ?? {}).filter(([, l]) => l.length);

  let content;
  switch (m.type) {
    case 'images':
      content = (
        <div className="bubble bare">
          <ImagesView m={m} onOpen={(i) => p.onOpenImages(m.images ?? [], i, m)} />
          {m.text && <div className="bubble caption">{m.text}</div>}
        </div>
      );
      break;
    case 'video':
      content = m.video ? (
        <div className="bubble bare">
          <VideoView m={m} />
          {m.text && <div className="bubble caption">{m.text}</div>}
        </div>
      ) : (
        <div className="bubble">동영상</div>
      );
      break;
    case 'emoticon':
      content = (
        <div className="bubble bare emoticon-msg">
          {m.emoticon ? (
            <img className="emoticon-img" src={emoticonUrl(m.emoticon)} alt={`이모티콘: ${m.emoticon.label}`} title={m.emoticon.label} draggable={false} />
          ) : (
            <div className="bubble">이모티콘</div>
          )}
          {m.text && <div className="bubble caption">{m.text}</div>}
        </div>
      );
      break;
    case 'ai_image': {
      const img = m.images?.[0];
      const s = img ? fitSize(img.w, img.h, 260, 340) : { w: 260, h: 260 };
      content = (
        <div className="ai-card">
          {img && (
            <div className="img-single" style={{ width: 260, height: Math.round((s.h / s.w) * 260) }}>
              <img src={img.url} alt={m.ai?.prompt ?? 'AI 이미지'} loading="lazy" onClick={() => p.onOpenImages(m.images ?? [], 0, m)} />
            </div>
          )}
          <div className="ai-card-foot">
            <span className="tag">AI {m.ai?.mode === 'edit' ? '수정' : '생성'}</span>
            <span className="prompt">{m.ai?.prompt}</span>
            {m.ai?.score != null && <b title="품질 게이트 점수">{m.ai.score}점</b>}
            <button className="icon-btn sm" onClick={() => p.onShowPrompt(m)} aria-label="프롬프트 보기">
              <Icon name="sparkle" size={16} />
            </button>
          </div>
        </div>
      );
      break;
    }
    case 'poll':
      content = <PollView m={m} me={me} onVote={(ids) => p.onVote(m, ids)} onClose={() => p.onClosePoll(m)} />;
      break;
    default: {
      const emoji = !m.replyTo && isEmojiOnly(m.text);
      const links = m.links ?? [];
      const textBubble = (
        <div className={`bubble${emoji ? ' emoji' : ''}${showProfile ? ' tail' : ''}`}>
          {m.replyTo && (
            <button className="reply-quote" onClick={() => p.onJump(m.replyTo!.id)}>
              <b>{p.replySenderName}에게 답장</b>
              <span>
                {m.replyTo.type === 'text'
                  ? m.replyTo.senderId === TOMATO_ID
                    ? stripMarkdown(m.replyTo.text)
                    : m.replyTo.text
                  : m.replyTo.type === 'poll'
                    ? `투표: ${m.replyTo.text}`
                    : m.replyTo.type === 'video'
                      ? '동영상'
                      : m.replyTo.type === 'emoticon'
                        ? '이모티콘'
                        : '사진'}
              </span>
            </button>
          )}
          {m.senderId === TOMATO_ID ? (
            <MarkdownText text={m.text} mentionNames={p.mentionNames} highlight={p.highlight} />
          ) : (
            <Text text={m.text} mentionNames={p.mentionNames} highlight={p.highlight} />
          )}
          {m.edited && <span className="edited">수정됨</span>}
          {m.via === 'lounge' && (
            <span className="edited via-lounge" title="라운지에서 보낸 메시지">
              🏡 라운지
            </span>
          )}
        </div>
      );
      content = links.length ? (
        <div className="msg-stack">
          {(m.text.trim() || m.replyTo) && textBubble}
          <LinkCards links={links} />
        </div>
      ) : (
        textBubble
      );
    }
  }

  const name = m.senderId === TOMATO_ID ? '토마토' : sender?.displayName ?? '알 수 없음';

  return (
    <div className={`msg-row ${isMine ? 'mine' : 'other'}${showProfile ? ' first' : ''}${p.flash ? ' flash' : ''}`} data-mid={m.id}>
      {!isMine && (
        <div className="msg-avatar">
          {showProfile && (
            <button onClick={() => p.onOpenProfile(m.senderId)} aria-label={`${name} 프로필`}>
              <Avatar user={sender ?? { uid: m.senderId, displayName: name, photoURL: null }} size={40} />
            </button>
          )}
        </div>
      )}
      <div className="msg-col">
        {!isMine && showProfile && <div className="msg-name">{name}</div>}
        <div className="msg-line" onContextMenu={onCtx} {...lp}>
          {content}
          <div className="msg-meta">
            {m.pending && <span className="msg-pending">전송 중</span>}
            {!m.pending && unread > 0 && <span className="msg-unread">{unread > 99 ? '99+' : unread}</span>}
            {showTime && <span>{formatClock(m.createdAt)}</span>}
          </div>
          <div className="hover-actions">
            <div className="hover-bar">
            <button className="icon-btn sm" onClick={() => p.onReply(m)} aria-label="답장" title="답장">
              <Icon name="reply" size={16} />
            </button>
            {!isMine && (
              <button className="icon-btn sm" onClick={() => p.onReact(m, '❤️')} aria-label="하트 공감" title="공감">
                <span style={{ fontSize: 14 }}>❤️</span>
              </button>
            )}
            <button
              className="icon-btn sm"
              onClick={(e) => {
                const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                p.onMenu(r.left, r.bottom + 4, m);
              }}
              aria-label="더보기"
              title="더보기"
            >
              <Icon name="more" size={16} stroke={3} />
            </button>
            </div>
          </div>
        </div>
        {reactions.length > 0 && (
          <div className="reactions">
            {reactions.map(([emoji, list]) =>
              isMine ? (
                // 내 메시지에 달린 공감은 보기만 (눌러서 내가 공감할 수 없음)
                <span key={emoji} className="reaction-chip static" aria-label={`${emoji} ${list.length}명`}>
                  {emoji} {list.length}
                </span>
              ) : (
                <button key={emoji} className={`reaction-chip${list.includes(me) ? ' mine' : ''}`} onClick={() => p.onReact(m, emoji)}>
                  {emoji} {list.length}
                </button>
              ),
            )}
          </div>
        )}
      </div>
    </div>
  );
});
