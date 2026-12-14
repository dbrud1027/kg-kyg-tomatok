/**
 * tomatok 데스크톱 앱(Electron, desktop/) 연결.
 * 데스크톱 앱이 이 웹앱을 창에 띄울 때만 preload 가 window.tomatokDesktop 을 넣어 준다. 일반 브라우저에서는 undefined.
 */

/** 바탕화면 캐릭터 말풍선에 띄울 새 메시지 */
export interface DesktopNotice {
  roomId: string;
  messageId: string | null;
  roomTitle: string;
  /** 그룹방이면 true → 말풍선에 방 이름도 보여 줌 */
  group: boolean;
  senderName: string;
  senderPhoto: string | null;
  text: string;
  at: number;
}

export interface DesktopBridge {
  readonly version: string;
  /** 새 메시지 알림 → 바탕화면 캐릭터 말풍선 */
  notify(n: DesktopNotice): void;
  /** 안 읽은 메시지 수 (캐릭터 배지·트레이 툴팁) */
  setUnread(count: number): void;
  /** 말풍선을 눌렀을 때: 그 방·메시지를 열어 달라는 요청 */
  onOpenMessage(cb: (target: { roomId: string; messageId: string | null }) => void): () => void;
  /** 기본 브라우저에서 Google 로그인 → Google ID 토큰을 받아 옴 */
  googleSignIn(): Promise<string>;
  cancelGoogleSignIn(): Promise<void>;
  /** 유튜브 링크를 바탕화면 토마토 뮤직에서 재생 (0.2.0 이후 앱에만 있음) */
  playMusic?(url: string): void;
}

export const desktop: DesktopBridge | undefined =
  typeof window !== 'undefined' ? (window as unknown as { tomatokDesktop?: DesktopBridge }).tomatokDesktop : undefined;

/** /desktop-login?port=…&state=… 값 검사 (브라우저 → 데스크톱 앱 로그인 중계 페이지) */
export function parseDesktopLogin(search: string): { port: number; state: string } | null {
  const p = new URLSearchParams(search);
  const port = Number(p.get('port'));
  const state = p.get('state') ?? '';
  if (!Number.isInteger(port) || port < 1024 || port > 65535) return null;
  if (!/^[A-Za-z0-9_-]{20,128}$/.test(state)) return null;
  return { port, state };
}
