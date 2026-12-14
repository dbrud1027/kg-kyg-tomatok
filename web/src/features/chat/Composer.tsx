import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { plainText } from '../../lib/markdown';
import type { EmoticonRef, Message, Profile, Room } from '../../lib/api';
import { PACKS, emoticonUrl, pushRecent, readRecent, suggestEmoticons, type EmoticonDef } from '../../lib/emoticons';
import { MAX_BUNDLE, TOMATO_ID } from '../../lib/api';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { TOMATO_PROFILE } from '../../state/data';
import { mentionQuery } from '../../lib/text';
import { previewText } from '../../lib/format';
import { joinDictation, speechErrorText, speechSupported, startDictation, type Dictation } from '../../lib/speech';
import { useUi } from '../../state/ui';

export const MAX_TEXT = 4000;
export const MAX_ATTACH = 120;

export interface Attachment {
  id: string;
  file: File;
  url: string;
  kind: 'image' | 'video';
}

/** 사진·동영상 파일만 (붙여넣기·끌어다 놓기·앨범 공통) */
export const isMediaFile = (f: File) => f.type.startsWith('image/') || f.type.startsWith('video/');

export interface SendImageOpts {
  original: boolean;
  bundle: boolean;
}

interface Props {
  room: Room;
  /** 멘션 후보 (나 제외) */
  members: Profile[];
  replyTo: Message | null;
  replyName: string;
  onCancelReply(): void;
  editing: Message | null;
  onCancelEdit(): void;
  attachments: Attachment[];
  onAddFiles(files: File[]): void;
  onRemoveAttachment(id: string): void;
  onSubmitText(text: string, mentions: string[]): void;
  onSubmitEdit(text: string): void;
  onSendImages(opts: SendImageOpts, caption: string): void;
  /** 이모티콘(+함께 쓴 말) 보내기 */
  onSendEmoticon(e: EmoticonRef, caption: string): void;
  onTyping(active: boolean): void;
  onOpenAi(mode: 'generate' | 'edit'): void;
  onOpenPoll(): void;
  quickChips?: string[];
  /** 입력창 요소 (그룹방: 💬 로 채팅 창을 열면 바로 이리 오게) */
  inputRef?: { current: HTMLTextAreaElement | null };
  /** 취소할 것(이모티콘·멘션·수정·답장)이 없을 때 Esc (그룹방: 채팅 창 닫기) */
  onEscape?(): void;
}

const EMOJIS = ['😀', '😂', '🥹', '😍', '🥰', '😎', '🤔', '😭', '😡', '👍', '👏', '🙏', '🎉', '❤️', '🔥', '✨', '🍅', '🍀', '☕', '🍰', '🌙', '⭐', '💯', '✅'];

const coarse = () => window.matchMedia?.('(pointer: coarse)').matches ?? false;

export function Composer(p: Props) {
  const [text, setText] = useState('');
  const [plus, setPlus] = useState(false);
  const [emoji, setEmoji] = useState(false);
  const [emoTab, setEmoTab] = useState<string>('recent');
  const [picked, setPicked] = useState<EmoticonDef | null>(null);
  const [recent, setRecent] = useState<EmoticonDef[]>(() => readRecent());
  const [original, setOriginal] = useState(false);
  const [bundle, setBundle] = useState(true);
  const [mq, setMq] = useState<{ start: number; query: string } | null>(null);
  const [mi, setMi] = useState(0);
  const ta = useRef<HTMLTextAreaElement>(null);
  const album = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const { toast } = useUi();
  const [listening, setListening] = useState(false);
  const dictation = useRef<Dictation | null>(null);

  useEffect(() => () => dictation.current?.stop(), []);

  function stopListening() {
    dictation.current?.stop();
    dictation.current = null;
    setListening(false);
  }

  /** 마우스 환경에서는 마이크 버튼 대신 입력창에 포커스를 돌려, Enter가 '보내기'로 동작하게 함 (모바일은 키보드가 뜨지 않게 그대로) */
  function refocusInput() {
    if (window.matchMedia?.('(hover: hover)').matches) ta.current?.focus();
  }

  function toggleMic() {
    if (listening) {
      stopListening();
      return refocusInput();
    }
    if (!speechSupported())
      return toast(
        'tomatokDesktop' in window
          ? '데스크톱 앱에서는 Windows 음성 입력(Win + H)으로 말해 주세요.'
          : '이 브라우저는 음성 입력을 지원하지 않아요. Chrome·Edge·Safari에서 써 주세요.',
      );
    const base = text;
    const d = startDictation({
      onText: (finalText, interim) => {
        setText(joinDictation(base, finalText + interim).slice(0, MAX_TEXT));
        p.onTyping(true);
      },
      onError: (code) => toast(speechErrorText(code)),
      onEnd: () => {
        dictation.current = null;
        setListening(false);
      },
    });
    if (!d) return toast('음성 입력을 시작하지 못했어요.');
    dictation.current = d;
    setListening(true);
    setEmoji(false);
    setPlus(false);
    refocusInput();
  }

  const isAi = p.room.type === 'ai';
  const isGroup = p.room.type === 'group';
  const canMention = p.room.type === 'group' || p.room.type === 'direct';

  // 수정 모드 진입 시 본문 채우기
  useEffect(() => {
    if (p.editing) {
      setText(p.editing.text);
      requestAnimationFrame(() => {
        ta.current?.focus();
        ta.current?.setSelectionRange(p.editing!.text.length, p.editing!.text.length);
      });
    }
  }, [p.editing]);

  useEffect(() => {
    if (p.replyTo) ta.current?.focus();
  }, [p.replyTo]);

  // 자동 높이
  useLayoutEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(140, el.scrollHeight)}px`;
  }, [text]);

  const candidates = useMemo(() => {
    if (!mq || !canMention) return [];
    const pool = [TOMATO_PROFILE, ...(isGroup ? p.members : [])];
    const q = mq.query.toLowerCase();
    return pool.filter((u) => !q || u.displayName.toLowerCase().includes(q) || u.tomatokId.toLowerCase().includes(q)).slice(0, 8);
  }, [mq, p.members, isGroup, canMention]);

  function updateMention(value: string, caret: number) {
    const m = canMention ? mentionQuery(value, caret) : null;
    setMq(m);
    setMi(0);
  }

  function insertMention(u: Profile) {
    if (!mq) return;
    const before = text.slice(0, mq.start);
    const after = text.slice(mq.start + 1 + mq.query.length);
    // 토마토 호출은 문장 맨 앞이어야 응답하므로 앞으로 옮긴다
    const next = u.uid === TOMATO_ID ? `@토마토 ${(before + after).trimStart()}` : `${before}@${u.displayName} ${after}`;
    setText(next);
    setMq(null);
    requestAnimationFrame(() => {
      const pos = u.uid === TOMATO_ID ? 5 : before.length + u.displayName.length + 2;
      ta.current?.focus();
      ta.current?.setSelectionRange(pos, pos);
    });
  }

  function insertText(s: string) {
    const el = ta.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    const next = (text.slice(0, start) + s + text.slice(end)).slice(0, MAX_TEXT);
    setText(next);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + s.length, start + s.length);
    });
  }

  function openEmoticons() {
    setEmoji((v) => {
      if (!v) setEmoTab(readRecent().length ? 'recent' : PACKS[0].id);
      return !v;
    });
    setRecent(readRecent());
    setPlus(false);
  }

  function pickEmoticon(e: EmoticonDef) {
    // 같은 이모티콘을 한 번 더 누르면 바로 보내기 (미리보기 → 확인)
    if (picked && picked.pack === e.pack && picked.id === e.id) return submit();
    setPicked(e);
    requestAnimationFrame(() => ta.current?.focus());
  }

  function submit() {
    if (listening) stopListening();
    const value = text.trim();
    if (picked && !p.editing) {
      if (p.attachments.length) p.onSendImages({ original, bundle }, '');
      p.onSendEmoticon({ pack: picked.pack, id: picked.id, label: picked.label }, value);
      pushRecent(picked);
      setRecent(readRecent());
      setPicked(null);
      setEmoji(false);
    } else if (p.attachments.length) {
      p.onSendImages({ original, bundle }, value);
    } else if (!value) {
      return;
    } else if (p.editing) {
      if (value !== p.editing.text) p.onSubmitEdit(value);
      else p.onCancelEdit();
    } else {
      const mentions = p.members.filter((u) => value.includes(`@${u.displayName}`)).map((u) => u.uid);
      if (value.startsWith('@토마토')) mentions.push(TOMATO_ID);
      p.onSubmitText(value, mentions);
    }
    setText('');
    setMq(null);
    setEmoji(false);
    p.onTyping(false);
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return; // 한글 조합 중
    if (candidates.length) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setMi((i) => (i + 1) % candidates.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setMi((i) => (i - 1 + candidates.length) % candidates.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        insertMention(candidates[mi]);
        return;
      }
    }
    if (e.key === 'Escape') {
      if (picked) setPicked(null);
      else if (mq) setMq(null);
      else if (p.editing) {
        p.onCancelEdit();
        setText('');
      } else if (p.replyTo) p.onCancelReply();
      else p.onEscape?.();
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey && !coarse()) {
      e.preventDefault();
      submit();
    }
  }

  function pickFiles(list: FileList | null) {
    if (!list?.length) return;
    p.onAddFiles([...list]);
    setPlus(false);
  }

  const ready = !!text.trim() || p.attachments.length > 0 || !!picked;
  const suggestions = !picked && !p.editing && !p.attachments.length ? suggestEmoticons(text) : [];
  const emoItems = emoTab === 'recent' ? recent : (PACKS.find((pk) => pk.id === emoTab)?.items ?? []);
  const imageCount = p.attachments.filter((a) => a.kind === 'image').length;
  const videoCount = p.attachments.length - imageCount;
  const chunks = Math.ceil(imageCount / MAX_BUNDLE);
  const attachLabel = [imageCount && `사진 ${imageCount}장`, videoCount && `동영상 ${videoCount}개`].filter(Boolean).join(' · ');

  const emoPreview = picked && (
    <div className={`emo-preview${emoji ? ' in-panel' : ''}`}>
      <button className="emo-preview-img" onClick={submit} aria-label={`이모티콘 ${picked.label} 보내기`} title="누르면 보내요">
        <img src={emoticonUrl(picked)} alt="" />
      </button>
      <span className="emo-preview-hint">{picked.label} · 보내기를 누르거나 한 번 더 누르면 보내요</span>
      <button className="icon-btn sm" onClick={() => setPicked(null)} aria-label="이모티콘 취소">
        <Icon name="close" size={16} />
      </button>
    </div>
  );

  return (
    <div className="composer">
      {candidates.length > 0 && (
        <div className="suggest" role="listbox" aria-label="멘션할 사람">
          {candidates.map((u, i) => (
            <button
              key={u.uid}
              className={`row${i === mi ? ' active' : ''}`}
              role="option"
              aria-selected={i === mi}
              onMouseDown={(e) => {
                e.preventDefault();
                insertMention(u);
              }}
            >
              <Avatar user={u} size={30} />
              <span className="row-body">
                <span className="row-title">{u.displayName}</span>
                {u.uid === TOMATO_ID && <span className="row-sub">AI에게 물어보기</span>}
              </span>
            </button>
          ))}
        </div>
      )}

      {emoji && (
        <div className="emo-panel" role="dialog" aria-label="이모티콘">
          <div className="emo-tabs" role="tablist">
            <button role="tab" aria-selected={emoTab === 'recent'} className={emoTab === 'recent' ? 'on' : ''} onClick={() => setEmoTab('recent')} title="최근 사용" aria-label="최근 사용">
              <Icon name="clock" size={20} />
            </button>
            {PACKS.map((pk) => (
              <button key={pk.id} role="tab" aria-selected={emoTab === pk.id} className={emoTab === pk.id ? 'on' : ''} onClick={() => setEmoTab(pk.id)} title={`${pk.title} 이모티콘`} aria-label={`${pk.title} 이모티콘`}>
                <img src={emoticonUrl(pk.items[0])} alt="" />
              </button>
            ))}
            <button role="tab" aria-selected={emoTab === 'emoji'} className={emoTab === 'emoji' ? 'on' : ''} onClick={() => setEmoTab('emoji')} title="이모지" aria-label="이모지">
              <span style={{ fontSize: 18 }}>😀</span>
            </button>
          </div>
          {/* 판 안 미리보기: 판은 아래쪽에 붙어 있어 위로만 커지므로, 다시 눌러 보낼 칸이 제자리에 있어요 */}
          {picked && emoPreview}
          {emoTab === 'emoji' ? (
            <div className="emoji-grid">
              {EMOJIS.map((e) => (
                <button key={e} onClick={() => insertText(e)}>
                  {e}
                </button>
              ))}
            </div>
          ) : emoItems.length === 0 ? (
            <div className="emo-empty">최근 보낸 이모티콘이 없어요</div>
          ) : (
            <div className="emo-grid">
              {emoItems.map((e) => (
                <button
                  key={`${e.pack}/${e.id}`}
                  className={picked?.pack === e.pack && picked.id === e.id ? 'on' : ''}
                  onClick={() => pickEmoticon(e)}
                  title={e.label}
                  aria-label={`이모티콘 ${e.label}`}
                >
                  <img src={emoticonUrl(e)} alt="" draggable={false} />
                  <span>{e.label}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {picked && !emoji && emoPreview}

      {suggestions.length > 0 && (
        <div className="emo-suggest" aria-label="추천 이모티콘">
          <span>추천</span>
          {suggestions.map((e) => (
            <button key={e.id} onClick={() => setPicked(e)} title={e.label} aria-label={`추천 이모티콘 ${e.label}`}>
              <img src={emoticonUrl(e)} alt="" />
            </button>
          ))}
        </div>
      )}

      {p.replyTo && (
        <div className="reply-preview">
          <Icon name="reply" size={18} />
          <div className="body">
            <b>{p.replyName}에게 답장</b>
            <span>{previewText(p.replyTo.type, plainText(p.replyTo), p.replyTo.images?.length ?? 0)}</span>
          </div>
          <button className="icon-btn sm" onClick={p.onCancelReply} aria-label="답장 취소">
            <Icon name="close" size={16} />
          </button>
        </div>
      )}
      {p.editing && (
        <div className="edit-preview">
          <Icon name="edit" size={18} />
          <div className="body">
            <b>메시지 수정</b>
            <span>{p.editing.text}</span>
          </div>
          <button
            className="icon-btn sm"
            onClick={() => {
              p.onCancelEdit();
              setText('');
            }}
            aria-label="수정 취소"
          >
            <Icon name="close" size={16} />
          </button>
        </div>
      )}

      {p.attachments.length > 0 && (
        <div className="attach-tray">
          <div className="attach-thumbs">
            {p.attachments.map((a) => (
              <div key={a.id} className="attach-thumb">
                {a.kind === 'video' ? (
                  <>
                    <video src={a.url} muted playsInline preload="metadata" />
                    <span className="attach-play" aria-label="동영상">
                      <Icon name="play" size={12} stroke={2} fill="currentColor" />
                    </span>
                  </>
                ) : (
                  <img src={a.url} alt="" />
                )}
                <button onClick={() => p.onRemoveAttachment(a.id)} aria-label="첨부 빼기">
                  <Icon name="close" size={12} stroke={3} />
                </button>
              </div>
            ))}
          </div>
          <div className="attach-opts">
            <b style={{ color: 'var(--ink)' }}>{attachLabel}</b>
            {imageCount > 1 && (
              <label>
                <input type="checkbox" checked={bundle} onChange={(e) => setBundle(e.target.checked)} />
                묶어 보내기{bundle && chunks > 1 ? ` (${chunks}개로 나눠서)` : ''}
              </label>
            )}
            {imageCount > 0 && (
              <label>
                <input type="checkbox" checked={original} onChange={(e) => setOriginal(e.target.checked)} />
                원본 화질
              </label>
            )}
          </div>
        </div>
      )}

      {isAi && !text && !p.replyTo && !p.attachments.length && p.quickChips && (
        <div className="quick-chips">
          {p.quickChips.map((c) => (
            <button key={c} className="chip" onClick={() => p.onSubmitText(c, [])}>
              {c}
            </button>
          ))}
        </div>
      )}

      <div className="composer-row">
        <button
          className={`plus-btn${plus ? ' open' : ''}`}
          onClick={() => {
            setPlus((v) => !v);
            setEmoji(false);
          }}
          aria-label="더보기 메뉴"
          aria-expanded={plus}
        >
          <Icon name="plus" size={24} />
        </button>
        <textarea
          ref={(el) => {
            ta.current = el;
            if (p.inputRef) p.inputRef.current = el;
          }}
          rows={1}
          value={text}
          maxLength={MAX_TEXT}
          placeholder={listening ? '듣고 있어요… 말하면 글자로 적혀요' : p.attachments.length ? '함께 보낼 말 (선택)' : isAi ? '토마토에게 무엇이든 물어보세요' : '메시지 입력'}
          aria-label="메시지 입력"
          onChange={(e) => {
            setText(e.target.value);
            updateMention(e.target.value, e.target.selectionStart);
            p.onTyping(e.target.value.length > 0);
          }}
          onKeyDown={onKeyDown}
          onClick={(e) => updateMention(text, e.currentTarget.selectionStart)}
          onBlur={() => {
            setTimeout(() => setMq(null), 120);
            p.onTyping(false);
          }}
          onPaste={(e) => {
            const files = [...e.clipboardData.files].filter(isMediaFile);
            if (files.length) {
              e.preventDefault();
              p.onAddFiles(files);
            }
          }}
        />
        <button
          className={`plus-btn mic-btn${listening ? ' on' : ''}`}
          onClick={toggleMic}
          aria-label={listening ? '음성 입력 끝내기' : '음성으로 입력'}
          aria-pressed={listening}
          title={listening ? '듣는 중… 누르면 멈춰요' : '음성으로 입력'}
        >
          <Icon name="mic" size={22} />
        </button>
        <button className={`plus-btn${emoji ? ' open-emo' : ''}`} onClick={openEmoticons} aria-label="이모티콘" aria-expanded={emoji} title="이모티콘">
          <Icon name="smile" size={22} />
        </button>
        <button className={`send-btn${ready ? ' ready' : ''}`} onClick={submit} disabled={!ready} aria-label="보내기">
          <Icon name="send" size={20} stroke={2.4} />
        </button>
      </div>
      {text.length > MAX_TEXT - 500 && (
        <div style={{ textAlign: 'right', padding: '0 14px 6px', fontSize: 'var(--fs-xs)', color: 'var(--ink-3)' }}>
          {text.length} / {MAX_TEXT}
        </div>
      )}

      {plus && (
        <div className="plus-panel">
          <button className="plus-item" onClick={() => album.current?.click()}>
            <span className="ic peach">
              <Icon name="image" />
            </span>
            앨범
          </button>
          <button className="plus-item" onClick={() => camera.current?.click()}>
            <span className="ic lemon">
              <Icon name="camera" />
            </span>
            카메라
          </button>
          <button
            className="plus-item"
            onClick={() => {
              setPlus(false);
              p.onOpenAi('generate');
            }}
          >
            <span className="ic tomato">
              <Icon name="sparkle" />
            </span>
            AI 이미지
          </button>
          <button
            className="plus-item"
            onClick={() => {
              setPlus(false);
              p.onOpenAi('edit');
            }}
          >
            <span className="ic mint">
              <Icon name="wand" />
            </span>
            AI 사진 수정
          </button>
          {isGroup && (
            <button
              className="plus-item"
              onClick={() => {
                setPlus(false);
                p.onOpenPoll();
              }}
            >
              <span className="ic lemon">
                <Icon name="poll" />
              </span>
              투표
            </button>
          )}
          {canMention && (
            <button
              className="plus-item"
              onClick={() => {
                setPlus(false);
                setText((t) => (t.startsWith('@토마토') ? t : `@토마토 ${t}`));
                requestAnimationFrame(() => ta.current?.focus());
              }}
            >
              <span className="ic ink">
                <Icon name="at" />
              </span>
              토마토 부르기
            </button>
          )}
        </div>
      )}
      <input ref={album} type="file" accept="image/*,video/*" multiple hidden onChange={(e) => (pickFiles(e.target.files), (e.target.value = ''))} />
      <input
        ref={camera}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => (pickFiles(e.target.files), (e.target.value = ''))}
      />
    </div>
  );
}
