/**
 * 토마토 AI 답변용 마크다운 해석기 (작은 부분집합, HTML 생성 없음 → React 요소로만 그림).
 *
 * 블록: 문단(줄바꿈 유지) · 제목(#) · 글머리표(- * + •) · 번호 목록(1. / 1)) · 인용(>) · 구분선(---) · 코드 블록(```) · 표(| a | b |)
 * 인라인: **굵게** __굵게__ · *기울임* _기울임_ · ~~취소선~~ · `코드` · [글](https://주소)
 *
 * 정규식에 lookbehind를 쓰지 않는다(구형 Safari에서 정규식 생성 자체가 실패해 앱이 멈춤).
 */
import { TOMATO_ID } from './api/types';

export type Inline =
  | { k: 'text'; v: string }
  | { k: 'code'; v: string }
  | { k: 'strong' | 'em' | 'del'; c: Inline[] }
  | { k: 'link'; href: string; c: Inline[] };

export type Block =
  | { k: 'p'; lines: Inline[][] }
  | { k: 'h'; level: number; c: Inline[] }
  | { k: 'ul'; items: { depth: number; c: Inline[] }[] }
  | { k: 'ol'; start: number; items: { depth: number; c: Inline[] }[] }
  | { k: 'quote'; lines: Inline[][] }
  | { k: 'hr' }
  | { k: 'code'; v: string }
  | { k: 'table'; head: Inline[][]; rows: Inline[][][] };

// ── 인라인 ───────────────────────────────────────────────

const WORD = /[\p{L}\p{N}_]/u;
const isWord = (ch: string | undefined) => !!ch && WORD.test(ch);
const isSpace = (ch: string | undefined) => !ch || /\s/.test(ch);

interface Hit {
  start: number;
  end: number;
  node: Inline;
}

/** 감싸는 기호(**, __, ~~, *, _)의 다음 짝을 찾는다. 여는 기호 뒤·닫는 기호 앞은 공백이 아니어야 함 */
function findWrapped(s: string, from: number, mark: string, kind: 'strong' | 'em' | 'del'): Hit | null {
  const single = mark.length === 1;
  for (let i = s.indexOf(mark, from); i !== -1; i = s.indexOf(mark, i + 1)) {
    const before = s[i - 1];
    const after = s[i + mark.length];
    if (isSpace(after)) continue;
    if (single && (before === mark || after === mark)) continue; // ** 의 일부
    if (single && isWord(before)) continue; // 3*4*5, snake_case 보호
    for (let j = s.indexOf(mark, i + mark.length + 1); j !== -1; j = s.indexOf(mark, j + 1)) {
      const inner = s.slice(i + mark.length, j);
      if (single && inner.includes('\n')) break;
      if (isSpace(s[j - 1])) continue;
      if (single && (s[j + 1] === mark || s[j - 1] === mark)) continue;
      if (mark === '_' && isWord(s[j + 1])) continue;
      if (!inner.trim()) break;
      return { start: i, end: j + mark.length, node: { k: kind, c: parseInline(inner) } };
    }
  }
  return null;
}

const CODE_RE = /`([^`\n]+)`/g;
const LINK_RE = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g;

function findRe(s: string, from: number, re: RegExp, make: (m: RegExpExecArray) => Inline): Hit | null {
  re.lastIndex = from;
  const m = re.exec(s);
  return m ? { start: m.index, end: m.index + m[0].length, node: make(m) } : null;
}

export function parseInline(s: string): Inline[] {
  const out: Inline[] = [];
  let pos = 0;
  const pushText = (v: string) => {
    if (!v) return;
    const last = out[out.length - 1];
    if (last?.k === 'text') last.v += v;
    else out.push({ k: 'text', v });
  };
  while (pos < s.length) {
    // 가장 먼저 나오는 것, 같은 자리면 앞쪽 후보(긴 기호) 우선
    const hits = [
      findRe(s, pos, CODE_RE, (m) => ({ k: 'code', v: m[1] })),
      findRe(s, pos, LINK_RE, (m) => ({ k: 'link', href: m[2], c: parseInline(m[1]) })),
      findWrapped(s, pos, '**', 'strong'),
      findWrapped(s, pos, '__', 'strong'),
      findWrapped(s, pos, '~~', 'del'),
      findWrapped(s, pos, '*', 'em'),
      findWrapped(s, pos, '_', 'em'),
    ].filter((h): h is Hit => h !== null);
    if (!hits.length) break;
    const best = hits.reduce((a, b) => (b.start < a.start ? b : a));
    pushText(s.slice(pos, best.start));
    out.push(best.node);
    pos = best.end;
  }
  pushText(s.slice(pos));
  return out;
}

// ── 블록 ─────────────────────────────────────────────────

const FENCE = /^\s*```/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/;
const HR = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const QUOTE = /^\s{0,3}>\s?(.*)$/;
const UL = /^(\s*)[-*+•]\s+(.*)$/;
const OL = /^(\s*)(\d{1,3})[.)]\s+(.*)$/;
const TABLE_ROW = /^\s*\|.*\|\s*$/;
const TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

const depthOf = (indent: string) => Math.min(3, Math.floor(indent.replace(/\t/g, '  ').length / 2));
const cells = (row: string) =>
  row
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((c) => parseInline(c.trim()));

export function parseMarkdown(text: string): Block[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const blocks: Block[] = [];
  let para: Inline[][] = [];
  const flush = () => {
    if (para.length) blocks.push({ k: 'p', lines: para });
    para = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (FENCE.test(line)) {
      flush();
      const body: string[] = [];
      for (i++; i < lines.length && !FENCE.test(lines[i]); i++) body.push(lines[i]);
      blocks.push({ k: 'code', v: body.join('\n') });
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    if (TABLE_ROW.test(line) && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1])) {
      flush();
      const head = cells(line);
      const rows: Inline[][][] = [];
      for (i += 2; i < lines.length && TABLE_ROW.test(lines[i]); i++) rows.push(cells(lines[i]));
      i--;
      blocks.push({ k: 'table', head, rows });
      continue;
    }
    let m: RegExpExecArray | null;
    if ((m = HEADING.exec(line))) {
      flush();
      blocks.push({ k: 'h', level: m[1].length, c: parseInline(m[2]) });
      continue;
    }
    if (HR.test(line)) {
      flush();
      blocks.push({ k: 'hr' });
      continue;
    }
    if ((m = QUOTE.exec(line))) {
      flush();
      const q: Inline[][] = [parseInline(m[1])];
      for (; i + 1 < lines.length && (m = QUOTE.exec(lines[i + 1])); i++) q.push(parseInline(m[1]));
      blocks.push({ k: 'quote', lines: q });
      continue;
    }
    if (UL.test(line) || OL.test(line)) {
      flush();
      const ordered = !UL.test(line);
      const items: { depth: number; c: Inline[] }[] = [];
      let start = 1;
      for (; i < lines.length; i++) {
        const u = UL.exec(lines[i]);
        const o = u ? null : OL.exec(lines[i]);
        if (u && !ordered) items.push({ depth: depthOf(u[1]), c: parseInline(u[2]) });
        else if (o && ordered) {
          if (!items.length) start = Number(o[2]);
          items.push({ depth: depthOf(o[1]), c: parseInline(o[3]) });
        } else if ((u || o) && items.length && /^\s{2,}/.test(lines[i])) {
          // 번호 목록 안에 들여 쓴 글머리표(또는 그 반대)는 하위 항목으로
          const mm = (u ?? o)!;
          items.push({ depth: Math.max(1, depthOf(mm[1])), c: parseInline(u ? u[2] : o![3]) });
        } else if (lines[i].trim() && /^\s{2,}\S/.test(lines[i]) && items.length) {
          // 들여 쓴 이어지는 줄은 앞 항목에 붙임
          const last = items[items.length - 1];
          last.c = [...last.c, { k: 'text', v: '\n' }, ...parseInline(lines[i].trim())];
        } else break;
      }
      i--;
      blocks.push(ordered ? { k: 'ol', start, items } : { k: 'ul', items });
      continue;
    }
    para.push(parseInline(line));
  }
  flush();
  return blocks;
}

// ── 평문 (목록 미리보기·답장 인용·복사·전달용) ─────────────────

function inlineText(nodes: Inline[]): string {
  return nodes.map((n) => (n.k === 'text' || n.k === 'code' ? n.v : inlineText(n.c))).join('');
}

/** 번호 목록 표시: 맨 위 항목만 번호, 들여 쓴 항목은 글머리표 */
export function listMarkers(b: Extract<Block, { k: 'ol' }>): string[] {
  let n = b.start;
  return b.items.map((it) => (it.depth ? '•' : `${n++}.`));
}

/** 마크다운 기호를 지운 읽기용 글. 목록은 "• ", 번호는 "1. "로 남긴다 */
export function stripMarkdown(text: string): string {
  return parseMarkdown(text)
    .map((b) => {
      switch (b.k) {
        case 'p':
        case 'quote':
          return b.lines.map(inlineText).join('\n');
        case 'h':
          return inlineText(b.c);
        case 'ul':
          return b.items.map((it) => `${'  '.repeat(it.depth)}• ${inlineText(it.c)}`).join('\n');
        case 'ol': {
          const marks = listMarkers(b);
          return b.items.map((it, n) => `${'  '.repeat(it.depth)}${marks[n]} ${inlineText(it.c)}`).join('\n');
        }
        case 'hr':
          return '';
        case 'code':
          return b.v;
        case 'table':
          return [b.head, ...b.rows].map((r) => r.map(inlineText).join(' · ')).join('\n');
      }
    })
    .filter(Boolean)
    .join('\n')
    .trim();
}

/** 토마토 답변이면 마크다운 기호를 지운 글, 사람이 쓴 글은 그대로 */
export function plainText(m: { senderId: string; text: string }): string {
  return m.senderId === TOMATO_ID ? stripMarkdown(m.text) : m.text;
}
