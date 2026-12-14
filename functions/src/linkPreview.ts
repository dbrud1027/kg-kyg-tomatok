/**
 * 토마토 답장의 링크 → 미리보기 카드(사진·제목·설명)
 *  - 답장 글에서 주소(마크다운 링크 포함)를 뽑아 본문에서는 지우고, 각 주소의 og:title/og:description/og:image 를 읽는다.
 *  - 서버가 임의 주소를 여는 기능이라 SSRF를 막는다: http/https·기본 포트만, 사설·루프백·링크로컬(메타데이터 서버 포함) 주소 차단,
 *    리다이렉트마다 다시 검사, 시간·크기 제한.
 *  - 미리보기를 못 읽어도 카드는 만든다(도메인·주소만) → 채팅에는 주소 대신 카드가 보인다.
 */
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

export interface LinkPreview {
  url: string;
  title: string;
  description: string;
  image: string | null;
  siteName: string;
}

export const MAX_LINKS = 4;
const FETCH_TIMEOUT_MS = 4000;
const TOTAL_BUDGET_MS = 6000;
const MAX_HTML_BYTES = 600 * 1024;
const MAX_REDIRECTS = 4;

/** 추적용 파라미터 제거 (web_search 인용에 붙는 utm_source=openai 등) */
export function normalizeUrl(raw: string): string | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    for (const k of [...u.searchParams.keys()]) if (/^utm_/i.test(k)) u.searchParams.delete(k);
    u.hash = '';
    return u.toString();
  } catch {
    return null;
  }
}

const MD_LINK = /\[([^\]\n]{0,300})\]\((https?:\/\/[^\s)]+)\)/g;
const BARE_URL = /https?:\/\/[^\s<>()"'\]\[]+[^\s<>()"'\]\[.,!?;:。、]/g;
const DOMAIN_LIKE = /^[\w.-]+\.[a-z]{2,}(\/\S*)?$/i;

/** 글에서 링크를 뽑고, 본문에서는 주소를 지운 글을 돌려준다 */
export function extractLinks(text: string): { text: string; urls: string[] } {
  const urls: string[] = [];
  const add = (raw: string) => {
    const n = normalizeUrl(raw);
    if (n && !urls.includes(n)) urls.push(n);
  };
  // 마크다운 링크와 맨 주소를 한 번에 훑어 나온 순서대로 모은다
  const any = new RegExp(`${MD_LINK.source}|${BARE_URL.source}`, 'g');
  let out = text.replace(any, (m, label: string | undefined, mdUrl: string | undefined) => {
    if (mdUrl === undefined) {
      add(m);
      return '';
    }
    add(mdUrl);
    const l = (label ?? '').trim();
    // [naver.com](…) 같은 출처 표기는 통째로 지우고, 설명 글이면 글만 남긴다
    return !l || DOMAIN_LIKE.test(l) || /^https?:\/\//.test(l) ? '' : l;
  });
  out = out
    .replace(/\(\s*[,·]?\s*\)/g, '') // 비어 버린 괄호
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+([.,!?)])/g, '$1')
    .split('\n')
    .map((l) => l.replace(/[ \t]+$/g, ''))
    .filter((l) => !/^\s*([-•*]|\d+\.)?\s*(링크|주소|출처|URL)?\s*[:：]?\s*$/i.test(l) || l.trim() === '')
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { text: out, urls: urls.slice(0, MAX_LINKS) };
}

// ── SSRF 방어 ─────────────────────────────────────────────

function ipv4ToInt(ip: string): number {
  return ip.split('.').reduce((n, p) => (n << 8) + Number(p), 0) >>> 0;
}
const V4_BLOCKS: [string, number][] = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3], // 멀티캐스트·예약(224~255)
];

export function isPrivateAddress(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const n = ipv4ToInt(ip);
    return V4_BLOCKS.some(([base, bits]) => {
      const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
      return (n & mask) === (ipv4ToInt(base) & mask);
    });
  }
  if (v === 6) {
    const s = ip.toLowerCase();
    const mapped = s.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateAddress(mapped[1]);
    return s === '::' || s === '::1' || /^f[cd]/.test(s) || /^fe[89ab]/.test(s) || s.startsWith('ff') || s.startsWith('64:ff9b:') || s.startsWith('2001:db8');
  }
  return true;
}

async function assertPublic(u: URL): Promise<void> {
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('scheme');
  if (u.port && u.port !== '80' && u.port !== '443') throw new Error('port');
  if (u.username || u.password) throw new Error('credentials');
  const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal') || host.endsWith('.local')) throw new Error('host');
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true, verbatim: true });
  if (!addrs.length || addrs.some((a) => isPrivateAddress(a.address))) throw new Error('private');
}

// ── HTML 읽기 ─────────────────────────────────────────────

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+|#39);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

function attr(tag: string, name: string): string | null {
  const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  return m ? (m[2] ?? m[3] ?? m[4] ?? '') : null;
}

function clip(s: string, n: number): string {
  const t = decodeEntities(s).replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
}

export function siteNameOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '').replace(/^m\./, '');
  } catch {
    return url;
  }
}

/** HTML 의 og/twitter/기본 메타 태그에서 미리보기 정보 추출 */
export function parseMeta(html: string, pageUrl: string): LinkPreview {
  const head = html.slice(0, 300 * 1024);
  const meta: Record<string, string> = {};
  for (const tag of head.match(/<meta\b[^>]*>/gi) ?? []) {
    const key = (attr(tag, 'property') ?? attr(tag, 'name') ?? attr(tag, 'itemprop'))?.toLowerCase();
    const content = attr(tag, 'content');
    if (key && content != null && !(key in meta)) meta[key] = content;
  }
  const titleTag = head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '';
  const title = clip(meta['og:title'] || meta['twitter:title'] || titleTag || siteNameOf(pageUrl), 120);
  const description = clip(meta['og:description'] || meta['twitter:description'] || meta['description'] || '', 200);
  let image: string | null = null;
  const rawImage = meta['og:image:secure_url'] || meta['og:image'] || meta['og:image:url'] || meta['twitter:image'] || meta['twitter:image:src'] || meta['image'];
  if (rawImage) {
    try {
      const u = new URL(decodeEntities(rawImage.trim()), pageUrl);
      if (u.protocol === 'http:') u.protocol = 'https:'; // 혼합 콘텐츠 방지
      image = u.protocol === 'https:' ? u.toString() : null;
    } catch {
      image = null;
    }
  }
  const siteName = clip(meta['og:site_name'] || siteNameOf(pageUrl), 60);
  return { url: pageUrl, title, description, image, siteName };
}

function charsetOf(contentType: string | null, head: Uint8Array): string {
  const fromHeader = contentType?.match(/charset=["']?([\w-]+)/i)?.[1];
  if (fromHeader) return fromHeader.toLowerCase();
  const ascii = new TextDecoder('latin1').decode(head.slice(0, 4096));
  return ascii.match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1]?.toLowerCase() ?? 'utf-8';
}

async function readLimited(res: Response): Promise<Uint8Array> {
  const reader = res.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (total < MAX_HTML_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
  }
  await reader.cancel().catch(() => undefined);
  const out = new Uint8Array(Math.min(total, MAX_HTML_BYTES));
  let off = 0;
  for (const c of chunks) {
    const part = c.subarray(0, out.length - off);
    out.set(part, off);
    off += part.byteLength;
    if (off >= out.length) break;
  }
  return out;
}

export async function fetchPreview(url: string, fetchImpl: typeof fetch = fetch): Promise<LinkPreview> {
  const fallback: LinkPreview = { url, title: siteNameOf(url), description: '', image: null, siteName: siteNameOf(url) };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    let current = new URL(url);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      await assertPublic(current);
      const res = await fetchImpl(current, {
        redirect: 'manual',
        signal: ctrl.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; tomatokLinkPreview/1.0; +https://kg-kyg-tomatok.web.app)',
          Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
          'Accept-Language': 'ko-KR,ko;q=0.9,en;q=0.6',
        },
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        await res.body?.cancel().catch(() => undefined);
        if (!loc) return fallback;
        current = new URL(loc, current);
        continue;
      }
      const type = res.headers.get('content-type');
      if (!res.ok || (type && !/html|xml/i.test(type))) {
        await res.body?.cancel().catch(() => undefined);
        return fallback;
      }
      const bytes = await readLimited(res);
      let html: string;
      try {
        html = new TextDecoder(charsetOf(type, bytes)).decode(bytes);
      } catch {
        html = new TextDecoder('utf-8').decode(bytes);
      }
      return { ...parseMeta(html, current.toString()), url };
    }
    return fallback;
  } catch {
    return fallback;
  } finally {
    clearTimeout(timer);
  }
}

/** 토마토 답장 저장 직전: 본문에서 주소를 걷어내고 카드 정보를 붙인다 */
export async function withLinkPreviews(text: string, fetchImpl: typeof fetch = fetch): Promise<{ text: string; links: LinkPreview[] }> {
  const { text: clean, urls } = extractLinks(text);
  if (!urls.length) return { text, links: [] };
  const fallbacks = urls.map((u) => ({ url: u, title: siteNameOf(u), description: '', image: null, siteName: siteNameOf(u) }) as LinkPreview);
  const results = await Promise.race([
    Promise.all(urls.map((u) => fetchPreview(u, fetchImpl))),
    new Promise<LinkPreview[]>((r) => setTimeout(() => r(fallbacks), TOTAL_BUDGET_MS)),
  ]);
  return { text: clean, links: results };
}
