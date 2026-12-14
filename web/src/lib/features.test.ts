import { describe, expect, it } from 'vitest';
import { emoticonUrl, findEmoticon, suggestEmoticons, TOMATO_PACK } from './emoticons';
import { joinDictation } from './speech';
import { previewText } from './format';

describe('이모티콘', () => {
  it('감정 6종과 파일 주소', () => {
    expect(TOMATO_PACK.items.map((e) => e.label)).toEqual(['웃음', '슬픔', '화남', '신남', '지침', '절망']);
    expect(emoticonUrl({ pack: 'tomato', id: 'sad' })).toMatch(/^\/emoticons\/tomato\/sad\.webp\?v=\d+$/);
    expect(findEmoticon('tomato', 'tired')?.label).toBe('지침');
  });
  it('입력한 말로 추천', () => {
    expect(suggestEmoticons('오늘 진짜 피곤하다').map((e) => e.id)).toEqual(['tired']);
    expect(suggestEmoticons('ㅋㅋㅋ 대박').map((e) => e.id)).toEqual(['smile', 'excited']);
    expect(suggestEmoticons('회의 3시에 해요')).toEqual([]);
  });
  it('목록 미리보기 문구', () => {
    expect(previewText('emoticon', '')).toBe('이모티콘');
    expect(previewText('emoticon', '잘 자')).toBe('(이모티콘) 잘 자');
    expect(previewText('text', '')).toBe('링크');
  });
});

describe('음성 입력', () => {
  it('기존 글 뒤에 띄어 붙임', () => {
    expect(joinDictation('', ' 안녕하세요 ')).toBe('안녕하세요');
    expect(joinDictation('내일', '만나요')).toBe('내일 만나요');
    expect(joinDictation('내일 ', '만나요')).toBe('내일 만나요');
    expect(joinDictation('그대로', '')).toBe('그대로');
  });
});
