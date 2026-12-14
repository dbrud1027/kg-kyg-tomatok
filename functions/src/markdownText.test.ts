import { describe, expect, it } from 'vitest';
import { stripMarkdown } from './markdownText';

describe('stripMarkdown (서버 미리보기)', () => {
  it('강조·목록·제목 기호를 지움', () => {
    expect(stripMarkdown('**맛집** 3곳 추천해요!\n- *을지로* 노포\n- ~~성수~~ 카페')).toBe('맛집 3곳 추천해요!\n• 을지로 노포\n• 성수 카페');
    expect(stripMarkdown('## 정리\n`코드`와 [메뉴](https://example.com)')).toBe('정리\n코드와 메뉴');
  });
  it('강조가 아닌 기호는 그대로', () => {
    expect(stripMarkdown('3*4*5 = 60, snake_case_name')).toBe('3*4*5 = 60, snake_case_name');
    expect(stripMarkdown('그냥 글이에요 🍅')).toBe('그냥 글이에요 🍅');
  });
  it('표는 한 줄씩', () => {
    expect(stripMarkdown('| 이름 | 평점 |\n|---|---|\n| 토마토집 | 4.8 |')).toBe('이름 · 평점\n토마토집 · 4.8');
  });
});
