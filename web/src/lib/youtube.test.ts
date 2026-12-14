import { describe, expect, it } from 'vitest';
import { parseYoutube, youtubeKey } from './youtube';

describe('parseYoutube', () => {
  it('영상 주소 여러 모양', () => {
    expect(parseYoutube('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toEqual({ kind: 'video', id: 'dQw4w9WgXcQ' });
    expect(parseYoutube('https://youtu.be/dQw4w9WgXcQ?t=90')).toEqual({ kind: 'video', id: 'dQw4w9WgXcQ', start: 90 });
    expect(parseYoutube('https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=1m5s')).toEqual({ kind: 'video', id: 'dQw4w9WgXcQ', start: 65 });
    expect(parseYoutube('https://www.youtube.com/shorts/dQw4w9WgXcQ')).toEqual({ kind: 'video', id: 'dQw4w9WgXcQ' });
    expect(parseYoutube('https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=PL1234567890')).toEqual({ kind: 'video', id: 'dQw4w9WgXcQ' });
  });
  it('재생목록', () => {
    const r = parseYoutube('https://www.youtube.com/playlist?list=PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG');
    expect(r).toEqual({ kind: 'playlist', list: 'PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG' });
    expect(youtubeKey(r!)).toBe('p:PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG');
  });
  it('유튜브가 아니거나 이상한 주소는 거절', () => {
    expect(parseYoutube('http://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(parseYoutube('https://evil.example/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(parseYoutube('https://www.youtube.com.evil.example/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(parseYoutube('https://www.youtube.com/watch?v=short')).toBeNull();
    expect(parseYoutube('https://www.youtube.com/channel/UC123')).toBeNull();
    expect(parseYoutube('javascript:alert(1)')).toBeNull();
  });
});
