/** 유튜브 주소 해석 — 채팅 링크의 "토마토로 듣기"와 데스크톱 토마토 뮤직 플레이어가 같이 씀 */

export type YoutubeRef = { kind: 'video'; id: string; start?: number } | { kind: 'playlist'; list: string };

const HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be']);
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const LIST_ID = /^[A-Za-z0-9_-]{10,64}$/;

/** "90", "1m30s", "1h2m3s" → 초 */
function parseStart(v: string | null): number | undefined {
  if (!v) return undefined;
  if (/^\d+$/.test(v)) return Number(v) || undefined;
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(v);
  if (!m || !m[0]) return undefined;
  const sec = Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
  return sec || undefined;
}

/** https 유튜브 영상·쇼츠·재생목록 주소만. 그 밖은 null */
export function parseYoutube(raw: string): YoutubeRef | null {
  if (typeof raw !== 'string' || raw.length > 400) return null;
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || !HOSTS.has(u.hostname.toLowerCase())) return null;
  let id: string | null = null;
  if (u.hostname === 'youtu.be') id = u.pathname.slice(1).split('/')[0] ?? null;
  else if (u.pathname === '/watch') id = u.searchParams.get('v');
  else {
    const m = /^\/(?:shorts|embed|live)\/([^/]+)/.exec(u.pathname);
    if (m) id = m[1];
  }
  if (id && VIDEO_ID.test(id)) {
    const start = parseStart(u.searchParams.get('t') ?? u.searchParams.get('start'));
    return start ? { kind: 'video', id, start } : { kind: 'video', id };
  }
  const list = u.searchParams.get('list');
  if (list && LIST_ID.test(list) && (u.pathname === '/playlist' || u.pathname === '/watch')) return { kind: 'playlist', list };
  return null;
}

export const youtubeKey = (r: YoutubeRef) => (r.kind === 'video' ? `v:${r.id}` : `p:${r.list}`);
