import { Fragment, memo, useMemo, type ReactNode } from 'react';
import { listMarkers, parseMarkdown, type Block, type Inline } from '../../lib/markdown';
import { tokenize } from '../../lib/text';
import { desktop } from '../../lib/desktop';
import { parseYoutube } from '../../lib/youtube';

interface TextOpts {
  mentionNames: string[];
  highlight: string;
}

/** 데스크톱 앱이면 유튜브 링크 옆에 "토마토로 듣기" (바탕화면 토마토 뮤직에서 재생) */
function ListenButton({ href }: { href: string }) {
  if (!desktop?.playMusic || !parseYoutube(href)) return null;
  return (
    <button
      type="button"
      className="listen-chip"
      title="바탕화면 토마토 뮤직에서 듣기"
      onClick={(e) => {
        e.stopPropagation();
        desktop?.playMusic?.(href);
      }}
    >
      🍅 토마토로 듣기
    </button>
  );
}

/** 일반 글: 주소 링크 · @멘션 · 검색 하이라이트 */
export function Text({ text, mentionNames, highlight }: { text: string } & TextOpts) {
  return (
    <>
      {tokenize(text, mentionNames, highlight).map((t, i) =>
        t.t === 'link' ? (
          <Fragment key={i}>
            <a className="link" href={t.v} target="_blank" rel="noopener noreferrer">
              {t.v}
            </a>
            <ListenButton href={t.v} />
          </Fragment>
        ) : t.t === 'mention' ? (
          <span key={i} className="mention">
            {t.v}
          </span>
        ) : t.t === 'mark' ? (
          <mark key={i}>{t.v}</mark>
        ) : (
          <span key={i}>{t.v}</span>
        ),
      )}
    </>
  );
}

function inlines(nodes: Inline[], o: TextOpts, inLink = false): ReactNode {
  return nodes.map((n, i) => {
    switch (n.k) {
      case 'text':
        // 링크 안의 글은 다시 링크로 만들지 않음(a 안에 a 금지)
        return inLink ? <Fragment key={i}>{n.v}</Fragment> : <Text key={i} text={n.v} {...o} />;
      case 'code':
        return <code key={i}>{n.v}</code>;
      case 'strong':
        return <strong key={i}>{inlines(n.c, o, inLink)}</strong>;
      case 'em':
        return <em key={i}>{inlines(n.c, o, inLink)}</em>;
      case 'del':
        return <del key={i}>{inlines(n.c, o, inLink)}</del>;
      case 'link':
        return inLink ? (
          <Fragment key={i}>{inlines(n.c, o, true)}</Fragment>
        ) : (
          <Fragment key={i}>
            <a className="link" href={n.href} target="_blank" rel="noopener noreferrer">
              {inlines(n.c, o, true)}
            </a>
            <ListenButton href={n.href} />
          </Fragment>
        );
    }
  });
}

const lines = (ls: Inline[][], o: TextOpts) =>
  ls.map((l, i) => (
    <Fragment key={i}>
      {i > 0 && <br />}
      {inlines(l, o)}
    </Fragment>
  ));

function block(b: Block, i: number, o: TextOpts): ReactNode {
  switch (b.k) {
    case 'p':
      return <p key={i}>{lines(b.lines, o)}</p>;
    case 'h':
      return (
        <p key={i} className={`md-h md-h${Math.min(b.level, 3)}`} role="heading" aria-level={Math.min(b.level + 2, 6)}>
          {inlines(b.c, o)}
        </p>
      );
    case 'ul':
    case 'ol': {
      const marks = b.k === 'ol' ? listMarkers(b) : b.items.map((it) => (it.depth ? '◦' : '•'));
      const items = b.items.map((it, j) => (
        <li key={j} style={it.depth ? { marginLeft: `${it.depth * 1.1}em` } : undefined}>
          <span className="md-marker" aria-hidden="true">
            {marks[j]}
          </span>
          <span className="md-li">{inlines(it.c, o)}</span>
        </li>
      ));
      return b.k === 'ol' ? (
        <ol key={i} className="md-list" start={b.start}>
          {items}
        </ol>
      ) : (
        <ul key={i} className="md-list">
          {items}
        </ul>
      );
    }
    case 'quote':
      return <blockquote key={i}>{lines(b.lines, o)}</blockquote>;
    case 'hr':
      return <hr key={i} />;
    case 'code':
      return (
        <pre key={i}>
          <code>{b.v}</code>
        </pre>
      );
    case 'table':
      return (
        <div key={i} className="md-table">
          <table>
            <thead>
              <tr>
                {b.head.map((c, j) => (
                  <th key={j}>{inlines(c, o)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {b.rows.map((r, j) => (
                <tr key={j}>
                  {r.map((c, k) => (
                    <td key={k}>{inlines(c, o)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
  }
}

/** 토마토 AI 답변: 마크다운(굵게·목록·표 등)을 실제 서식으로. HTML을 만들지 않고 React 요소로만 그림 */
export const MarkdownText = memo(function MarkdownText({ text, mentionNames, highlight }: { text: string } & TextOpts) {
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  const o = { mentionNames, highlight };
  return <div className="md">{blocks.map((b, i) => block(b, i, o))}</div>;
});
