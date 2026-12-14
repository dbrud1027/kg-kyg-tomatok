import { describe, expect, it } from 'vitest';
import { parseInline, parseMarkdown, stripMarkdown } from './markdown';

describe('인라인 마크다운', () => {
  it('굵게·기울임·취소선·코드', () => {
    expect(parseInline('**맛집** 추천')).toEqual([{ k: 'strong', c: [{ k: 'text', v: '맛집' }] }, { k: 'text', v: ' 추천' }]);
    expect(parseInline('**토마토**는 빨개요')[0]).toEqual({ k: 'strong', c: [{ k: 'text', v: '토마토' }] });
    expect(parseInline('정말 *좋아요*')[1]).toEqual({ k: 'em', c: [{ k: 'text', v: '좋아요' }] });
    expect(parseInline('~~품절~~')[0]).toEqual({ k: 'del', c: [{ k: 'text', v: '품절' }] });
    expect(parseInline('`npm i`')[0]).toEqual({ k: 'code', v: 'npm i' });
  });
  it('겹친 강조와 링크', () => {
    expect(parseInline('**아주 *많이* 좋아**')).toEqual([
      { k: 'strong', c: [{ k: 'text', v: '아주 ' }, { k: 'em', c: [{ k: 'text', v: '많이' }] }, { k: 'text', v: ' 좋아' }] },
    ]);
    expect(parseInline('[메뉴판](https://example.com/menu)')).toEqual([{ k: 'link', href: 'https://example.com/menu', c: [{ k: 'text', v: '메뉴판' }] }]);
  });
  it('강조가 아닌 별표·밑줄은 그대로', () => {
    expect(parseInline('3*4*5 = 60')).toEqual([{ k: 'text', v: '3*4*5 = 60' }]);
    expect(parseInline('snake_case_name')).toEqual([{ k: 'text', v: 'snake_case_name' }]);
    expect(parseInline('별점 * 4.5')).toEqual([{ k: 'text', v: '별점 * 4.5' }]);
    expect(parseInline('** 띄어쓴 별 **')).toEqual([{ k: 'text', v: '** 띄어쓴 별 **' }]);
    expect(parseInline('`코드 안 **별**`')).toEqual([{ k: 'code', v: '코드 안 **별**' }]);
    expect(parseInline('[글](javascript:alert(1))')).toEqual([{ k: 'text', v: '[글](javascript:alert(1))' }]);
  });
});

describe('블록 마크다운', () => {
  it('제목·목록·번호·인용·구분선·코드', () => {
    const b = parseMarkdown('### 오늘의 추천\n- **을지로** 노포\n- 성수 카페\n\n1. 예약\n2. 방문\n> 참고하세요\n---\n```\ncode **x**\n```');
    expect(b.map((x) => x.k)).toEqual(['h', 'ul', 'ol', 'quote', 'hr', 'code']);
    expect(b[1]).toMatchObject({ k: 'ul', items: [{ depth: 0 }, { depth: 0 }] });
    expect(b[5]).toEqual({ k: 'code', v: 'code **x**' });
  });
  it('하위 목록과 이어지는 줄', () => {
    const [ol] = parseMarkdown('1. 서울\n   - 을지로\n   - 성수\n2. 부산');
    expect(ol).toMatchObject({ k: 'ol', start: 1, items: [{ depth: 0 }, { depth: 1 }, { depth: 1 }, { depth: 0 }] });
  });
  it('표', () => {
    const [t] = parseMarkdown('| 이름 | 평점 |\n|---|---|\n| 토마토집 | 4.8 |');
    expect(t).toMatchObject({ k: 'table' });
    if (t.k === 'table') expect(t.rows).toHaveLength(1);
  });
  it('문단 줄바꿈 유지', () => {
    const [p] = parseMarkdown('첫 줄\n둘째 줄');
    expect(p).toMatchObject({ k: 'p' });
    if (p.k === 'p') expect(p.lines).toHaveLength(2);
  });
});

describe('평문으로', () => {
  it('기호를 지우고 목록 표시는 남김', () => {
    expect(stripMarkdown('**맛집** 3곳 추천해요!\n- *을지로* 노포\n- ~~성수~~ 카페')).toBe('맛집 3곳 추천해요!\n• 을지로 노포\n• 성수 카페');
    expect(stripMarkdown('## 정리\n1. 예약\n   - 2인\n2. 방문')).toBe('정리\n1. 예약\n  • 2인\n2. 방문');
    expect(stripMarkdown('그냥 글이에요 🍅')).toBe('그냥 글이에요 🍅');
  });
});
