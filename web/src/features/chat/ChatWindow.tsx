/**
 * 그룹방 채팅 창 — 그룹방은 라운지가 기본 화면이고, 채팅은 💬 를 눌러 라운지 위에 띄우는 창 (2026-12-14 사용자 요청)
 *  - 제목줄을 끌어서 옮기고, 오른쪽 아래 모서리로 크기 조절. 자리·크기는 기기에 기억 (tomatok-chat-window)
 *  - 좁은 화면(휴대폰)은 방 화면을 꽉 채움
 *  - ✕·뒤로 가기(?chat=1)·입력창에서 Esc = 닫기
 *  - 닫아도 내용은 그대로 두고 숨기기만 → 쓰던 글·스크롤 위치·답장 대상이 남아 있음
 */
import { useCallback, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { Icon } from '../../components/Icon';
import { CHAT_WIN_FILL_BELOW, clampChatWindow, defaultChatWindow, type WinRect } from '../../lib/lounge';

const KEY = 'tomatok-chat-window';

function readSaved(): WinRect | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<WinRect> | null;
    if (!v || ![v.x, v.y, v.w, v.h].every((n) => typeof n === 'number' && Number.isFinite(n))) return null;
    return v as WinRect;
  } catch {
    return null;
  }
}
function save(r: WinRect) {
  try {
    localStorage.setItem(KEY, JSON.stringify(r));
  } catch {
    /* 저장 못 해도 이번엔 적용 */
  }
}

/** 요소 크기(px) — 요소가 그려진 뒤에 붙도록 요소 자체를 받음 */
export function useElementSize(el: HTMLElement | null): { w: number; h: number } {
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    if (!el) return;
    const read = () => {
      const w = Math.round(el.clientWidth);
      const h = Math.round(el.clientHeight);
      setSize((s) => (s.w === w && s.h === h ? s : { w, h }));
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return size;
}

type Props = {
  open: boolean;
  title: string;
  /** 방 화면(라운지) 크기 */
  area: { w: number; h: number };
  onClose(): void;
  children: ReactNode;
};

export function ChatWindow({ open, title, area, onClose, children }: Props) {
  const fill = area.w > 0 && area.w < CHAT_WIN_FILL_BELOW;
  const [want, setWant] = useState<WinRect | null>(readSaved);
  const rect = area.w && area.h ? clampChatWindow(want ?? defaultChatWindow(area), area) : null;
  const drag = useRef<{ kind: 'move' | 'size'; sx: number; sy: number; start: WinRect } | null>(null);

  const begin = useCallback(
    (kind: 'move' | 'size') => (e: PointerEvent<HTMLElement>) => {
      if (fill || !rect || e.button !== 0) return;
      if (kind === 'move' && e.target instanceof HTMLElement && e.target.closest('button')) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { kind, sx: e.clientX, sy: e.clientY, start: rect };
    },
    [fill, rect],
  );
  const move = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    const next = d.kind === 'move' ? { ...d.start, x: d.start.x + dx, y: d.start.y + dy } : { ...d.start, w: d.start.w + dx, h: d.start.h + dy };
    setWant(clampChatWindow(next, area));
  };
  const end = () => {
    if (!drag.current) return;
    drag.current = null;
    if (rect) save(rect);
  };
  const reset = () => {
    if (fill) return;
    setWant(null);
    try {
      localStorage.removeItem(KEY);
    } catch {
      /* 무시 */
    }
  };

  return (
    <div
      className={`chat-window${open ? ' open' : ''}${fill ? ' fill' : ''}`}
      style={!fill && rect ? { left: rect.x, top: rect.y, width: rect.w, height: rect.h } : undefined}
      role="dialog"
      aria-label={`${title} 채팅`}
      aria-hidden={!open}
      inert={!open}
    >
      <div
        className="chat-window-bar"
        onPointerDown={begin('move')}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        onDoubleClick={reset}
        title={fill ? undefined : '끌어서 옮기기 · 두 번 누르면 처음 자리'}
      >
        <span className="chat-window-title">
          <Icon name="chat" size={18} /> 채팅
        </span>
        <button className="icon-btn sm" onClick={onClose} aria-label="채팅 창 닫기" title="닫기 (라운지로)">
          <Icon name="close" size={18} />
        </button>
      </div>
      <div className="room-chat">{children}</div>
      {!fill && (
        <div
          className="chat-window-size"
          onPointerDown={begin('size')}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
          aria-hidden
          title="끌어서 크기 조절"
        />
      )}
    </div>
  );
}
