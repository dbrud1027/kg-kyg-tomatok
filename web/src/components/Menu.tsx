import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';

export interface MenuItem {
  label: string;
  icon?: string;
  danger?: boolean;
  onClick: () => void;
  hidden?: boolean;
}

export interface MenuState {
  x: number;
  y: number;
  items: (MenuItem | 'sep')[];
  header?: ReactNode;
}

/** 우클릭/롱프레스 컨텍스트 메뉴 */
export function ContextMenu({ state, onClose }: { state: MenuState; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: state.x, top: state.y });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    setPos({
      left: Math.max(8, Math.min(state.x, window.innerWidth - width - 8)),
      top: Math.max(8, Math.min(state.y, window.innerHeight - height - 8)),
    });
  }, [state]);

  useEffect(() => {
    const close = (e: Event) => {
      if (ref.current && e.target instanceof Node && ref.current.contains(e.target)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    const t = setTimeout(() => {
      window.addEventListener('pointerdown', close);
      window.addEventListener('wheel', close, { passive: true });
      window.addEventListener('resize', close);
    });
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('wheel', close);
      window.removeEventListener('resize', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  return createPortal(
    <div ref={ref} className="menu" style={pos} role="menu">
      {state.header}
      {state.items
        .filter((i) => i === 'sep' || !i.hidden)
        .map((item, idx) =>
          item === 'sep' ? (
            <div key={`s${idx}`} className="menu-sep" />
          ) : (
            <button
              key={item.label}
              role="menuitem"
              className={`menu-item${item.danger ? ' danger' : ''}`}
              onClick={() => {
                onClose();
                item.onClick();
              }}
            >
              {item.icon && <Icon name={item.icon} size={18} />}
              {item.label}
            </button>
          ),
        )}
    </div>,
    document.body,
  );
}

/** 컨텍스트 메뉴 상태 훅 + 롱프레스(모바일) 지원 */
export function useContextMenu() {
  const [menu, setMenu] = useState<MenuState | null>(null);
  const close = useCallback(() => setMenu(null), []);
  const open = useCallback((x: number, y: number, items: MenuState['items'], header?: ReactNode) => {
    setMenu({ x, y, items, header });
  }, []);
  const element = menu ? <ContextMenu state={menu} onClose={close} /> : null;
  return { open, close, element };
}

/** 롱프레스 핸들러: 터치 500ms 유지 시 콜백 (스크롤 시 취소) */
export function longPress(cb: (x: number, y: number) => void) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let sx = 0;
  let sy = 0;
  const cancel = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  return {
    onTouchStart: (e: React.TouchEvent) => {
      const t = e.touches[0];
      sx = t.clientX;
      sy = t.clientY;
      timer = setTimeout(() => {
        navigator.vibrate?.(12);
        cb(sx, sy);
      }, 480);
    },
    onTouchMove: (e: React.TouchEvent) => {
      const t = e.touches[0];
      if (Math.abs(t.clientX - sx) > 8 || Math.abs(t.clientY - sy) > 8) cancel();
    },
    onTouchEnd: cancel,
    onTouchCancel: cancel,
  };
}
