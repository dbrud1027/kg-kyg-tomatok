/** 메시지 본문 토큰화: URL 링크, @멘션, 검색 하이라이트 */

export type TextToken =
  | { t: 'text'; v: string }
  | { t: 'link'; v: string }
  | { t: 'mention'; v: string }
  | { t: 'mark'; v: string };

const URL_RE = /(https?:\/\/[^\s<>"']+)/g;

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function tokenize(text: string, mentionNames: string[] = [], highlight = ''): TextToken[] {
  const names = mentionNames.filter(Boolean).sort((a, b) => b.length - a.length).map(escapeRe);
  const parts: string[] = [URL_RE.source];
  if (names.length) parts.push(`@(?:${names.join('|')})`);
  if (highlight.trim()) parts.push(escapeRe(highlight.trim()));
  const re = new RegExp(parts.map((p) => `(${p})`).join('|'), 'gi');

  const out: TextToken[] = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    const idx = m.index ?? 0;
    if (idx > last) out.push({ t: 'text', v: text.slice(last, idx) });
    const v = m[0];
    if (/^https?:\/\//i.test(v)) out.push({ t: 'link', v });
    else if (v.startsWith('@') && names.length) out.push({ t: 'mention', v });
    else out.push({ t: 'mark', v });
    last = idx + v.length;
  }
  if (last < text.length) out.push({ t: 'text', v: text.slice(last) });
  return out;
}

export function extractLinks(text: string): string[] {
  return [...text.matchAll(URL_RE)].map((m) => m[0]);
}

/** 이모지만 1~3개인 메시지는 크게 보여준다 */
export function isEmojiOnly(text: string): boolean {
  const t = text.trim();
  if (!t || t.length > 16) return false;
  const stripped = t.replace(/[\p{Extended_Pictographic}‍️\u{1F3FB}-\u{1F3FF}\s]/gu, '');
  if (stripped.length > 0) return false;
  const count = [...t.matchAll(/\p{Extended_Pictographic}/gu)].length;
  return count >= 1 && count <= 3;
}

export function uid8(): string {
  const a = new Uint8Array(8);
  crypto.getRandomValues(a);
  return [...a].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** 입력 중 텍스트 끝의 "@검색어" 추출 */
export function mentionQuery(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const m = /(^|\s)@([^\s@]{0,20})$/.exec(before);
  if (!m) return null;
  return { start: caret - m[2].length - 1, query: m[2] };
}
