import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { plainText } from '../../lib/markdown';
import {
  api,
  EDIT_WINDOW_MS,
  MAX_BUNDLE,
  REACTIONS,
  TOMATO_ID,
  type ImageRef,
  type Message,
  type MessageDraft,
  type EmoticonRef,
  type Room,
} from '../../lib/api';
import { Icon } from '../../components/Icon';
import { Mascot } from '../../components/Mascot';
import { Confirm, Modal } from '../../components/Modal';
import { useContextMenu } from '../../components/Menu';
import { useMe } from '../../state/auth';
import { useData } from '../../state/data';
import { useUi } from '../../state/ui';
import { visibleMessages } from '../../lib/grouping';
import { prepareChatImage } from '../../lib/image';
import { MAX_VIDEO_MB, prepareChatVideo } from '../../lib/video';
import { uid8 } from '../../lib/text';
import { useShell } from '../shell/Shell';
import { RoomAvatar } from '../chats/RoomAvatar';
import { MessageList, type OutboxItem, type StreamState } from './MessageList';
import type { MessageHandlers } from './MessageItem';
import { Composer, MAX_ATTACH, isMediaFile, type Attachment, type SendImageOpts } from './Composer';
import { RoomDrawer } from './RoomDrawer';
import { ImageViewer } from './ImageViewer';
import { ForwardModal } from './ForwardModal';
import { PollModal, type PollInput } from './PollModal';
import { AiImageSheet, type AiSheetInit } from '../ai/AiImageSheet';
import { AI_STAGE_LABEL, useAiJobs } from '../../state/aiJobs';
import { Lounge } from '../lounge/Lounge';
import { ChatWindow, useElementSize } from './ChatWindow';

const PAGE = 60;
const MAX_LOADED = 1200;
const TYPING_TTL = 6000;

const AI_CHIPS = ['오늘 저녁 뭐 먹지? 🍜', '이번 주말 서울 날씨 알려줘', '이 문장 자연스럽게 다듬어줘', '귀여운 토마토 그림 그려줘 🎨'];

function errMessage(e: unknown, fallback: string): string {
  const m = (e as { message?: string })?.message;
  return m && /[가-힣]/.test(m) ? m : fallback;
}

export function ChatRoom({ roomId }: { roomId: string }) {
  const me = useMe();
  const { user, prefsOf, roomTitle } = useData();
  const { closeRoom, openProfile } = useShell();
  const { toast } = useUi();
  const menu = useContextMenu();

  const [room, setRoom] = useState<Room | null | undefined>(undefined);
  const [limit, setLimit] = useState(PAGE);
  const [raw, setRaw] = useState<Message[]>([]);
  /** raw 가 어떤 limit 으로 받은 목록인지 (더 불러오는 중인지 판단용) */
  const [rawLimit, setRawLimit] = useState(PAGE);
  const [loaded, setLoaded] = useState(false);
  const [initialRead, setInitialRead] = useState<number | null | undefined>(undefined);

  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editing, setEditing] = useState<Message | null>(null);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [outbox, setOutbox] = useState<OutboxItem[]>([]);
  const [stream, setStream] = useState<StreamState | null>(null);
  const [bottomSignal, setBottomSignal] = useState(0);
  const [scrollTarget, setScrollTarget] = useState<{ id: string; seq: number } | null>(null);
  const [flashId, setFlashId] = useState<string | null>(null);
  const pendingJump = useRef<string | null>(null);

  const [drawer, setDrawer] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [q, setQ] = useState('');
  const [qi, setQi] = useState(0);
  const [noticeFolded, setNoticeFolded] = useState(false);
  const [viewer, setViewer] = useState<{ images: ImageRef[]; index: number; caption?: string } | null>(null);
  const [forward, setForward] = useState<Message | null>(null);
  const [pollOpen, setPollOpen] = useState(false);
  const [aiSheet, setAiSheet] = useState<AiSheetInit | null>(null);
  const aiJobs = useAiJobs();
  // 이미 만들고 있는 AI 이미지가 있으면 창을 열지 않고 안내만
  const openAiSheet = useCallback((init: AiSheetInit) => !aiJobs.guardBusy() && setAiSheet(init), [aiJobs]);
  const [promptOf, setPromptOf] = useState<Message | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Message | null>(null);
  const [dragging, setDragging] = useState(false);
  const [visible, setVisible] = useState(isActivePage);
  const [now, setNow] = useState(Date.now());

  // ── 구독 ──
  useEffect(() => api.watchRoom(roomId, setRoom), [roomId]);
  useEffect(
    () =>
      api.watchMessages(roomId, limit, (m) => {
        setRaw(m);
        setRawLimit(limit);
        setLoaded(true);
      }),
    [roomId, limit],
  );
  useEffect(() => {
    // ‘여기까지 읽었습니다’는 방을 열 때 이미 안 읽은 메시지가 있었을 때만 표시
    if (room && initialRead === undefined) setInitialRead((room.unread[me.uid] ?? 0) > 0 ? (room.reads[me.uid] ?? 0) : null);
  }, [room, initialRead, me.uid]);

  const prefs = prefsOf(roomId);
  const messages = useMemo(() => visibleMessages(raw, me.uid, prefs.clearedAt), [raw, me.uid, prefs.clearedAt]);
  const hasMore = raw.length >= limit && limit < MAX_LOADED;

  // ── 읽음 처리: 창이 보이고 '활성'일 때만 (2026-12-15) ──
  // 화면에 보이기만 하고 다른 프로그램을 쓰는 중(포커스 없음)이면 읽지 않은 채로 둠 → 바탕화면 토마토 숫자·작업 표시줄 알림이 쌓임.
  // 창을 누르거나 돌아오면(focus) 그때 읽음. 메신저 PC 앱과 같은 동작
  useEffect(() => {
    const on = () => setVisible(isActivePage());
    document.addEventListener('visibilitychange', on);
    window.addEventListener('focus', on);
    window.addEventListener('blur', on);
    return () => {
      document.removeEventListener('visibilitychange', on);
      window.removeEventListener('focus', on);
      window.removeEventListener('blur', on);
    };
  }, []);
  const markedFor = useRef(-1);
  const lastAt = room?.lastMessageAt ?? 0;
  const myUnread = room?.unread[me.uid] ?? 0;
  const myRead = room?.reads[me.uid] ?? 0;
  useEffect(() => {
    if (!room || !visible) return;
    if ((myUnread > 0 || lastAt > myRead) && markedFor.current !== lastAt) {
      markedFor.current = lastAt;
      api.markRead(roomId).catch(() => {});
    }
  }, [room, visible, lastAt, myUnread, myRead, roomId]);

  // ── 입력 중 표시 ──
  const typingSentAt = useRef(0);
  const onTyping = useCallback(
    (active: boolean) => {
      if (!room || room.type === 'ai' || room.type === 'self') return;
      const t = Date.now();
      if (active) {
        if (t - typingSentAt.current > TYPING_TTL - 2000) {
          typingSentAt.current = t;
          api.setTyping(roomId, true).catch(() => {});
        }
      } else if (typingSentAt.current) {
        typingSentAt.current = 0;
        api.setTyping(roomId, false).catch(() => {});
      }
    },
    [room, roomId],
  );
  useEffect(
    () => () => {
      if (typingSentAt.current) api.setTyping(roomId, false).catch(() => {});
    },
    [roomId],
  );
  const typingEntries = Object.entries(room?.typing ?? {}).filter(([u]) => u !== me.uid);
  useEffect(() => {
    if (!typingEntries.length) return;
    const t = setInterval(() => setNow(Date.now()), 2000);
    return () => clearInterval(t);
  }, [typingEntries.length]);
  const typingUids = typingEntries.filter(([, at]) => at > now - TYPING_TTL).map(([u]) => u);

  // ── 메시지로 이동 (답장 원문, 공지, 검색) ──
  const jumpTo = useCallback(
    (id: string) => {
      if (messages.some((m) => m.id === id)) {
        setScrollTarget({ id, seq: Date.now() });
        setFlashId(id);
        setTimeout(() => setFlashId((f) => (f === id ? null : f)), 1600);
      } else if (limit < MAX_LOADED) {
        pendingJump.current = id;
        setLimit((l) => Math.min(MAX_LOADED, l + 300));
      } else {
        toast('너무 오래된 메시지라 찾을 수 없어요');
      }
    },
    [messages, limit, toast],
  );
  useEffect(() => {
    const id = pendingJump.current;
    if (!id || rawLimit !== limit) return; // 더 불러온 목록이 아직 안 왔으면 기다림
    if (messages.some((m) => m.id === id)) {
      pendingJump.current = null;
      jumpTo(id);
    } else if (!hasMore) {
      pendingJump.current = null;
      toast('메시지를 찾을 수 없어요');
    }
  }, [messages, hasMore, jumpTo, toast, rawLimit, limit]);

  // ── ?msg= 로 열렸을 때 (바탕화면 캐릭터 말풍선 등) 그 메시지로 이동 ──
  // 방금 온 메시지는 캐시에 아직 없을 수 있어 목록에 나타날 때까지 잠깐 기다리고, 없으면 예전 메시지로 보고 더 불러옴
  const [params, setParams] = useSearchParams();
  const msgParam = params.get('msg');
  const navigate = useNavigate();
  // 그룹방: 라운지가 기본 화면, 채팅은 💬 로 라운지 위에 띄우는 창 — ?chat=1 (뒤로 가기로 닫힘). 2026-12-14 사용자 요청
  const chatOpen = params.get('chat') === '1';
  const openChat = useCallback(() => {
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        n.set('chat', '1');
        return n;
      },
      { state: { chat: true } },
    );
  }, [setParams]);
  const closeChat = useCallback(() => {
    if ((window.history.state as { usr?: { chat?: boolean } } | null)?.usr?.chat) navigate(-1);
    else
      setParams(
        (p) => {
          const n = new URLSearchParams(p);
          n.delete('chat');
          return n;
        },
        { replace: true },
      );
  }, [navigate, setParams]);
  const isGroup = room?.type === 'group';
  const [bodyEl, setBodyEl] = useState<HTMLDivElement | null>(null);
  const bodySize = useElementSize(bodyEl);
  const chatInput = useRef<HTMLTextAreaElement | null>(null);
  const coarse = useMemo(() => window.matchMedia?.('(pointer: coarse)').matches ?? false, []);
  /** 💬 로 열었을 때만 입력창으로 (검색·이동으로 열릴 때는 그쪽 포커스를 빼앗지 않게) */
  const focusOnOpen = useRef(false);
  const toggleChat = useCallback(() => {
    if (chatOpen) return closeChat();
    focusOnOpen.current = !coarse;
    openChat();
  }, [chatOpen, closeChat, openChat, coarse]);
  useEffect(() => {
    if (!chatOpen || !focusOnOpen.current) return;
    focusOnOpen.current = false;
    chatInput.current?.focus();
  }, [chatOpen]);
  /** 메시지로 이동(검색·공지·답장 원문·바탕화면 말풍선)·사진 끌어 놓기는 채팅 창에서 → 닫혀 있으면 엶 */
  const ensureChat = useCallback(() => {
    if (isGroup && !chatOpen) openChat();
  }, [isGroup, chatOpen, openChat]);
  useEffect(() => {
    if (scrollTarget) ensureChat();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollTarget]);
  // 💬 배지: 채팅 창이 닫혀 있는 동안 남이 보낸 메시지 수 (처음엔 방을 열 때 안 읽은 것부터)
  const latestAt = messages.length ? messages[messages.length - 1].createdAt : 0;
  const [seenAt, setSeenAt] = useState<number | null>(null);
  useEffect(() => {
    if (initialRead === undefined || !loaded) return;
    if (seenAt === null) setSeenAt(initialRead ?? latestAt);
    else if (chatOpen && latestAt > seenAt) setSeenAt(latestAt);
  }, [initialRead, loaded, seenAt, chatOpen, latestAt]);
  const chatUnread = useMemo(
    () => (seenAt === null ? 0 : messages.filter((m) => m.createdAt > seenAt && m.senderId !== me.uid && m.type !== 'system' && !m.deleted).length),
    [messages, seenAt, me.uid],
  );
  const wantMsg = useRef<string | null>(null);
  useEffect(() => {
    if (!msgParam) return;
    wantMsg.current = msgParam;
    setParams(
      (p) => {
        p.delete('msg');
        return p;
      },
      { replace: true },
    );
  }, [msgParam, setParams]);
  useEffect(() => {
    const id = wantMsg.current;
    if (!id || !loaded) return;
    if (messages.some((m) => m.id === id)) {
      wantMsg.current = null;
      jumpTo(id);
      return;
    }
    const t = setTimeout(() => {
      if (wantMsg.current !== id) return;
      wantMsg.current = null;
      jumpTo(id);
    }, 2500);
    return () => clearTimeout(t);
  }, [messages, loaded, jumpTo, msgParam]);

  // ── 대화 검색 ──
  const matches = useMemo(() => {
    const k = q.trim().toLowerCase();
    if (!k) return [];
    return messages
      .filter((m) => !m.deleted && m.type !== 'system' && m.text.toLowerCase().includes(k))
      .map((m) => m.id)
      .reverse(); // 최신부터
  }, [messages, q]);
  useEffect(() => {
    setQi(0);
    if (matches[0]) jumpTo(matches[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);
  function stepSearch(d: number) {
    if (!matches.length) return;
    const next = (qi + d + matches.length) % matches.length;
    setQi(next);
    jumpTo(matches[next]);
  }
  function openSearch() {
    ensureChat();
    setDrawer(false);
    setSearchOpen(true);
    setLimit((l) => Math.max(l, 400));
  }

  // ── 토마토 AI 응답 (스트리밍) ──
  const runTomato = useCallback(
    async (messageId: string) => {
      setStream({ text: '', stage: 'thinking' });
      try {
        await api.askTomato(roomId, messageId, (c) => {
          if (c.type === 'delta') setStream((s) => ({ text: (s?.text ?? '') + c.text, stage: null }));
          else setStream((s) => ({ text: s?.text ?? '', stage: c.stage }));
        });
      } catch (e) {
        toast(errMessage(e, '토마토가 지금은 대답하기 어려워요'));
      } finally {
        setStream(null);
      }
    },
    [roomId, toast],
  );

  // ── 보내기 ──
  const replyRef = (m: Message | null) =>
    m ? { id: m.id, senderId: m.senderId, text: plainText(m).slice(0, 200), type: m.type } : null;

  async function sendText(text: string, mentions: string[]) {
    if (!room) return;
    const reply = replyRef(replyTo);
    setReplyTo(null);
    setBottomSignal((s) => s + 1);
    try {
      const id = await api.sendMessage(room, { type: 'text', text, replyTo: reply, mentions });
      if (room.type === 'ai' || text.trimStart().startsWith('@토마토')) void runTomato(id);
    } catch {
      toast('메시지를 보내지 못했어요');
    }
  }

  async function sendEmoticon(emoticon: EmoticonRef, text: string) {
    if (!room) return;
    const reply = replyRef(replyTo);
    setReplyTo(null);
    setBottomSignal((s) => s + 1);
    try {
      const id = await api.sendMessage(room, { type: 'emoticon', text, emoticon, replyTo: reply });
      // AI 방에서는 토마토가 이모티콘에도 반응
      if (room.type === 'ai') void runTomato(id);
    } catch {
      toast('이모티콘을 보내지 못했어요');
    }
  }

  async function submitEdit(text: string) {
    const m = editing;
    setEditing(null);
    if (!m) return;
    try {
      await api.editMessage(roomId, m.id, text);
    } catch {
      toast('수정하지 못했어요');
    }
  }

  function addFiles(files: File[]) {
    const media = files.filter(isMediaFile);
    if (!media.length) return toast('사진이나 동영상만 보낼 수 있어요');
    const tooBig = media.filter((f) => f.type.startsWith('video/') && f.size >= MAX_VIDEO_MB * 1024 * 1024);
    if (tooBig.length) toast(`동영상은 ${MAX_VIDEO_MB}MB 미만만 보낼 수 있어요`);
    const ok = media.filter((f) => !tooBig.includes(f));
    if (!ok.length) return;
    ensureChat();
    setAttachments((cur) => {
      const room = MAX_ATTACH - cur.length;
      if (ok.length > room) toast(`한 번에 최대 ${MAX_ATTACH}개까지 보낼 수 있어요`);
      return [
        ...cur,
        ...ok.slice(0, Math.max(0, room)).map((file) => ({
          id: uid8(),
          file,
          url: URL.createObjectURL(file),
          kind: file.type.startsWith('video/') ? ('video' as const) : ('image' as const),
        })),
      ];
    });
  }
  function removeAttachment(id: string) {
    setAttachments((cur) => {
      const a = cur.find((x) => x.id === id);
      if (a) URL.revokeObjectURL(a.url);
      return cur.filter((x) => x.id !== id);
    });
  }

  async function sendImages(opts: SendImageOpts, caption: string) {
    if (!room) return;
    const files = attachments;
    setAttachments([]);
    setBottomSignal((s) => s + 1);
    const images = files.filter((a) => a.kind === 'image');
    const videos = files.filter((a) => a.kind === 'video');
    const groups: Attachment[][] = [];
    if (opts.bundle) for (let i = 0; i < images.length; i += MAX_BUNDLE) groups.push(images.slice(i, i + MAX_BUNDLE));
    else images.forEach((f) => groups.push([f]));
    // 사진 묶음 먼저, 동영상은 한 개씩 각자 메시지로
    const jobs = [
      ...groups.map((g) => ({ id: uid8(), kind: 'images' as const, g })),
      ...videos.map((v) => ({ id: uid8(), kind: 'video' as const, g: [v] })),
    ];
    setOutbox((o) => [
      ...o,
      ...jobs.map((j) => ({ id: j.id, previews: j.g.map((a) => a.url), progress: 0, video: j.kind === 'video' })),
    ]);
    const progress = (id: string) => (done: number, total: number) =>
      setOutbox((o) => o.map((x) => (x.id === id ? { ...x, progress: done / total } : x)));

    // 압축·업로드는 병렬로, 메시지는 고른 순서대로 보낸다
    const uploads = jobs.map(async (j): Promise<MessageDraft> => {
      if (j.kind === 'video') {
        const prepared = await prepareChatVideo(j.g[0].file);
        const video = await api.uploadChatVideo(roomId, prepared, progress(j.id));
        return { type: 'video', text: '', video };
      }
      const prepared = await Promise.all(j.g.map((a) => prepareChatImage(a.file, opts.original)));
      const refs = await api.uploadChatImages(roomId, prepared, progress(j.id));
      return { type: 'images', text: '', images: refs };
    });
    // 설명 글: 묶어 보내기거나 첨부가 하나면 마지막 메시지에 붙이고, 아니면 따로 보낸다
    const captionOnLast = opts.bundle || jobs.length === 1;
    let failedImages = 0;
    let failedVideos = 0;
    for (let i = 0; i < jobs.length; i++) {
      try {
        const draft = await uploads[i];
        if (captionOnLast && i === jobs.length - 1) draft.text = caption;
        await api.sendMessage(room, draft);
      } catch (e) {
        console.error(`[tomatok] ${jobs[i].kind === 'video' ? '동영상' : '사진'} 전송 실패`, (e as { code?: string })?.code ?? '', e);
        if (jobs[i].kind === 'video') failedVideos++;
        else failedImages++;
      } finally {
        setOutbox((o) => o.filter((x) => x.id !== jobs[i].id));
      }
    }
    files.forEach((a) => URL.revokeObjectURL(a.url));
    if (failedImages) toast(`사진 ${failedImages}건을 보내지 못했어요`);
    if (failedVideos) toast(`동영상 ${failedVideos}개를 보내지 못했어요`);
    if (caption && !captionOnLast) await sendText(caption, []);
  }

  async function createPoll(p: PollInput) {
    if (!room) return;
    await api.sendMessage(room, {
      type: 'poll',
      text: p.title,
      poll: { options: p.options.map((text, i) => ({ id: `o${i + 1}`, text })), votes: {}, multi: p.multi, closed: false },
    });
    setBottomSignal((s) => s + 1);
  }

  // ── 메시지 동작 ──
  const react = useCallback(
    (m: Message, emoji: string) => {
      if (m.senderId === me.uid) return; // 내 메시지에는 공감을 남기지 않음
      api.toggleReaction(roomId, m.id, emoji).catch((e) => toast(errMessage(e, '공감을 남기지 못했어요')));
    },
    [roomId, toast, me.uid],
  );

  const openMenu = useCallback(
    (x: number, y: number, m: Message) => {
      if (m.pending || !room) return;
      const mine = m.senderId === me.uid;
      const fresh = Date.now() - m.createdAt < EDIT_WINDOW_MS;
      const imgs = m.images ?? [];
      const header = mine ? undefined : (
        <div className="menu-emoji-row">
          {REACTIONS.map((e) => (
            <button
              key={e}
              className={m.reactions?.[e]?.includes(me.uid) ? 'on' : ''}
              onClick={() => {
                react(m, e);
                menu.close();
              }}
              aria-label={`${e} 공감`}
            >
              {e}
            </button>
          ))}
        </div>
      );
      menu.open(
        x,
        y,
        [
          { label: '답장', icon: 'reply', onClick: () => setReplyTo(m) },
          {
            label: '복사',
            icon: 'copy',
            hidden: !m.text,
            onClick: () =>
              navigator.clipboard
                ?.writeText(m.links?.length ? [plainText(m), ...m.links.map((l) => l.url)].filter(Boolean).join('\n') : plainText(m))
                .then(() => toast('복사했어요')),
          },
          {
            label: '공지로 등록',
            icon: 'megaphone',
            hidden: m.type !== 'text' || room.type === 'ai' || room.type === 'self',
            onClick: () => {
              api.setNotice(roomId, { messageId: m.id, text: m.text, senderId: m.senderId, createdAt: m.createdAt });
              setNoticeFolded(false);
            },
          },
          { label: '전달', icon: 'forward', hidden: m.type === 'system', onClick: () => setForward(m) },
          {
            label: 'AI로 수정',
            icon: 'wand',
            hidden: !imgs.length,
            onClick: () => openAiSheet({ mode: 'edit', source: { url: imgs[0].url, path: imgs[0].path, w: imgs[0].w, h: imgs[0].h } }),
          },
          {
            label: imgs.length > 1 ? '사진 보기·저장' : '저장',
            icon: 'download',
            hidden: !imgs.length,
            onClick: () => setViewer({ images: imgs, index: 0, caption: m.text || undefined }),
          },
          'sep',
          { label: '수정', icon: 'edit', hidden: !(mine && m.type === 'text' && fresh), onClick: () => setEditing(m) },
          {
            label: '나에게서 삭제',
            icon: 'eyeOff',
            onClick: () => api.deleteMessage(roomId, m.id, 'me').catch(() => toast('삭제하지 못했어요')),
          },
          { label: '모두에게서 삭제', icon: 'trash', danger: true, hidden: !(mine && fresh), onClick: () => setConfirmDelete(m) },
        ],
        header,
      );
    },
    [room, me.uid, menu, react, roomId, toast],
  );

  const handlers = useMemo<MessageHandlers>(
    () => ({
      onMenu: openMenu,
      onReact: react,
      onReply: (m) => setReplyTo(m),
      onOpenImages: (images, index, m) => setViewer({ images, index, caption: m.text || undefined }),
      onOpenProfile: (uid) => openProfile(uid),
      onJump: jumpTo,
      onVote: (m, ids) => api.votePoll(roomId, m.id, ids).catch(() => toast('투표하지 못했어요')),
      onClosePoll: (m) => api.closePoll(roomId, m.id).catch(() => toast('투표를 종료하지 못했어요')),
      onShowPrompt: (m) => setPromptOf(m),
    }),
    [openMenu, react, openProfile, jumpTo, roomId, toast],
  );

  // ── 드래그 앤 드롭 ──
  const dragDepth = useRef(0);
  const hasFiles = (e: DragEvent) => [...e.dataTransfer.types].includes('Files');

  // ── 렌더 ──
  if (room === undefined || (!loaded && room)) {
    return (
      <section className="room">
        <div className="main-empty">
          <span className="spinner" />
        </div>
      </section>
    );
  }
  if (room === null || !room.members.includes(me.uid)) {
    return (
      <section className="room">
        <div className="main-empty">
          <Mascot mood="think" />
          <p>채팅방을 찾을 수 없어요</p>
          <button className="btn" onClick={closeRoom}>
            돌아가기
          </button>
        </div>
      </section>
    );
  }

  const others = room.members.filter((u) => u !== me.uid && u !== TOMATO_ID);
  const otherProfiles = others.map((u) => user(u)).filter((u): u is NonNullable<typeof u> => !!u);
  const sub =
    room.type === 'ai'
      ? 'AI 친구 · 대화도 정보도, 그림도 OK'
      : room.type === 'self'
        ? '나만 보는 메모 공간'
        : room.type === 'direct'
          ? user(others[0])?.statusMessage ?? ''
          : `${room.members.length}명`;
  const replyName = replyTo
    ? replyTo.senderId === me.uid
      ? '나'
      : replyTo.senderId === TOMATO_ID
        ? '토마토'
        : user(replyTo.senderId)?.displayName ?? '알 수 없음'
    : '';

  // 메시지 목록 + 입력창: 그룹방은 떠 있는 채팅 창 안, 다른 방은 방 화면 그대로
  const chatBody = (
    <>
      <MessageList
        room={room}
        messages={messages}
        me={me.uid}
        user={user}
        handlers={handlers}
        highlight={searchOpen ? q : ''}
        flashId={flashId}
        initialRead={initialRead ?? null}
        hasMore={hasMore}
        onLoadMore={() => setLimit((l) => Math.min(MAX_LOADED, l + PAGE))}
        outbox={outbox}
        aiJob={aiJobs.job?.roomId === roomId ? { label: AI_STAGE_LABEL[aiJobs.job.stage], mode: aiJobs.job.mode, prompt: aiJobs.job.prompt } : null}
        stream={stream}
        typingUids={typingUids}
        scrollTarget={scrollTarget}
        bottomSignal={bottomSignal}
      />

      <Composer
        room={room}
        members={otherProfiles}
        replyTo={replyTo}
        replyName={replyName}
        onCancelReply={() => setReplyTo(null)}
        editing={editing}
        onCancelEdit={() => setEditing(null)}
        attachments={attachments}
        onAddFiles={addFiles}
        onRemoveAttachment={removeAttachment}
        onSubmitText={sendText}
        onSubmitEdit={submitEdit}
        onSendImages={sendImages}
        onSendEmoticon={sendEmoticon}
        onTyping={onTyping}
        onOpenAi={(mode) => openAiSheet({ mode })}
        onOpenPoll={() => setPollOpen(true)}
        quickChips={AI_CHIPS}
        inputRef={chatInput}
        onEscape={room.type === 'group' ? closeChat : undefined}
      />
    </>
  );

  return (
    <section
      className="room"
      aria-label={`${roomTitle(room)} 채팅방`}
      onDragEnter={(e) => {
        if (!hasFiles(e)) return;
        dragDepth.current++;
        setDragging(true);
      }}
      onDragOver={(e) => hasFiles(e) && e.preventDefault()}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (!dragDepth.current) setDragging(false);
      }}
      onDrop={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        dragDepth.current = 0;
        setDragging(false);
        addFiles([...e.dataTransfer.files]);
      }}
    >
      <header className="room-head">
        <button className="icon-btn back-btn" onClick={closeRoom} aria-label="뒤로">
          <Icon name="back" />
        </button>
        <button onClick={() => (room.type === 'direct' ? openProfile(others[0]) : room.type === 'ai' ? openProfile(TOMATO_ID) : setDrawer(true))}>
          <RoomAvatar room={room} size={38} />
        </button>
        <div className="titles">
          <span className="room-title">
            {roomTitle(room)}
            {room.type === 'group' && <span style={{ color: 'var(--ink-3)', fontWeight: 500, marginLeft: 6 }}>{room.members.length}</span>}
            {prefs.muted && (
              <span style={{ marginLeft: 4, verticalAlign: -1, color: 'var(--ink-3)' }}>
                <Icon name="bellOff" size={14} />
              </span>
            )}
          </span>
          {sub && <span className="room-sub">{sub}</span>}
        </div>
        {room.notice && noticeFolded && (
          <button className="icon-btn" onClick={() => setNoticeFolded(false)} aria-label="공지 펼치기">
            <Icon name="megaphone" />
          </button>
        )}
        <button className="icon-btn" onClick={() => (searchOpen ? setSearchOpen(false) : openSearch())} aria-label="대화 검색">
          <Icon name="search" />
        </button>
        <button className="icon-btn" onClick={() => setDrawer(true)} aria-label="채팅방 서랍">
          <Icon name="menu" />
        </button>
      </header>

      {searchOpen && (
        <div className="chat-search">
          <input autoFocus placeholder="대화 내용 검색" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && stepSearch(e.shiftKey ? -1 : 1)} />
          <span className="count">{q.trim() ? (matches.length ? `${qi + 1}/${matches.length}` : '0건') : ''}</span>
          <button className="icon-btn sm" onClick={() => stepSearch(1)} disabled={!matches.length} aria-label="이전 결과">
            <Icon name="chevUp" size={18} />
          </button>
          <button className="icon-btn sm" onClick={() => stepSearch(-1)} disabled={!matches.length} aria-label="다음 결과">
            <Icon name="chevDown" size={18} />
          </button>
          <button
            className="btn btn-sm btn-ghost"
            onClick={() => {
              setSearchOpen(false);
              setQ('');
            }}
          >
            닫기
          </button>
        </div>
      )}

      {room.notice && !noticeFolded && (
        <div className="notice-banner">
          <Icon name="megaphone" size={18} />
          <button className="txt" onClick={() => jumpTo(room.notice!.messageId)} title="공지 메시지로 이동">
            {room.notice.text}
          </button>
          <button className="icon-btn sm" onClick={() => setNoticeFolded(true)} aria-label="공지 접기" title="접기">
            <Icon name="chevUp" size={16} />
          </button>
          <button className="icon-btn sm" onClick={() => api.setNotice(roomId, null)} aria-label="공지 내리기" title="공지 내리기">
            <Icon name="close" size={16} />
          </button>
        </div>
      )}

      <div className="room-body" ref={setBodyEl}>
        {room.type === 'group' && <Lounge room={room} chatOpen={chatOpen} chatUnread={chatUnread} onToggleChat={toggleChat} />}
        {room.type === 'group' ? (
          <ChatWindow open={chatOpen} title={roomTitle(room)} area={bodySize} onClose={closeChat}>
            {chatBody}
          </ChatWindow>
        ) : (
          <div className="room-chat">{chatBody}</div>
        )}
      </div>

      {dragging && (
        <div className="drop-veil">
          <Icon name="image" size={36} />
          놓으면 사진을 첨부해요
        </div>
      )}

      {drawer && (
        <RoomDrawer
          room={room}
          messages={messages}
          onClose={() => setDrawer(false)}
          onOpenImages={(images, index) => setViewer({ images, index })}
          onSearch={openSearch}
        />
      )}

      {menu.element}
      {viewer && (
        <ImageViewer
          images={viewer.images}
          index={viewer.index}
          caption={viewer.caption}
          onClose={() => setViewer(null)}
          onEditAi={(img) => {
            setViewer(null);
            openAiSheet({ mode: 'edit', source: { url: img.url, path: img.path, w: img.w, h: img.h } });
          }}
        />
      )}
      {forward && <ForwardModal message={forward} onClose={() => setForward(null)} />}
      {pollOpen && <PollModal onClose={() => setPollOpen(false)} onCreate={createPoll} />}
      {aiSheet && <AiImageSheet room={room} roomTitle={roomTitle(room)} init={aiSheet} onClose={() => setAiSheet(null)} />}
      {promptOf && (
        <Modal
          title="AI 이미지 정보"
          onClose={() => setPromptOf(null)}
          footer={
            <button
              className="btn btn-primary btn-block"
              onClick={() => {
                const ai = promptOf.ai;
                setPromptOf(null);
                openAiSheet({ mode: 'generate', prompt: ai?.prompt ?? promptOf.text });
              }}
            >
              <Icon name="refresh" size={16} /> 이 프롬프트로 다시 만들기
            </button>
          }
        >
          <div style={{ display: 'grid', gap: 10, fontSize: 'var(--fs-s)' }}>
            <div>
              <b>요청</b>
              <p style={{ margin: '4px 0 0' }}>{promptOf.ai?.prompt ?? promptOf.text}</p>
            </div>
            <div className="chips">
              <span className="tag">{promptOf.ai?.mode === 'edit' ? '수정' : '생성'}</span>
              {promptOf.ai?.style && <span className="tag">스타일 {promptOf.ai.style}</span>}
              {promptOf.ai?.size && <span className="tag">{promptOf.ai.size}</span>}
              {promptOf.ai?.score != null && <span className="tag">검수 {promptOf.ai.score}점</span>}
              {promptOf.ai?.model && <span className="tag">{promptOf.ai.model}</span>}
            </div>
            {promptOf.ai?.finalPrompt && (
              <details className="prompt-details" open>
                <summary>실제로 쓰인 프롬프트</summary>
                <p>{promptOf.ai.finalPrompt}</p>
              </details>
            )}
          </div>
        </Modal>
      )}
      {confirmDelete && (
        <Confirm
          title="모두에게서 삭제"
          message="대화상대의 화면에서도 ‘메시지가 삭제되었습니다’로 바뀌어요."
          confirmLabel="삭제"
          danger
          onConfirm={() => api.deleteMessage(roomId, confirmDelete.id, 'all').catch(() => toast('삭제하지 못했어요'))}
          onClose={() => setConfirmDelete(null)}
        />
      )}
    </section>
  );
}

/** 페이지가 보이고 이 창에 포커스가 있을 때만 true — 읽음 처리 기준 */
function isActivePage() {
  return document.visibilityState === 'visible' && document.hasFocus();
}
