import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

type Theme = 'system' | 'light' | 'dark';

interface UiState {
  toast(msg: string): void;
  theme: Theme;
  setTheme(t: Theme): void;
}

const Ctx = createContext<UiState>({ toast: () => {}, theme: 'system', setTheme: () => {} });

function readTheme(): Theme {
  try {
    const v = localStorage.getItem('tomatok.theme');
    if (v === 'light' || v === 'dark' || v === 'system') return v;
  } catch {
    /* 저장소 접근 불가 */
  }
  return 'system';
}

export function UiProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<{ id: number; msg: string }[]>([]);
  const [theme, setThemeState] = useState<Theme>(readTheme);
  const seq = useRef(0);

  const toast = useCallback((msg: string) => {
    const id = ++seq.current;
    setToasts((t) => [...t.slice(-2), { id, msg }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 2200);
  }, []);

  const setTheme = useCallback((t: Theme) => {
    setThemeState(t);
    try {
      localStorage.setItem('tomatok.theme', t);
    } catch {
      /* 무시 */
    }
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'system') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', theme);
  }, [theme]);

  return (
    <Ctx.Provider value={{ toast, theme, setTheme }}>
      {children}
      <div className="toast-stack" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className="toast">
            {t.msg}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export function useUi() {
  return useContext(Ctx);
}
