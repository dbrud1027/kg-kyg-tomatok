import { describe, expect, it } from 'vitest';
import {
  ASPECT_SIZES,
  STYLE_IDS,
  STYLE_PRESETS,
  aspectForDimensions,
  fallbackPrompt,
  normalizeAspect,
  normalizeStyle,
  parseSpec,
  renderPrompt,
  sizeFor,
} from './imagePrompt';
import { specJson } from './testUtil';

describe('aspect sizes', () => {
  it('satisfy gpt-image size constraints', () => {
    for (const s of Object.values(ASPECT_SIZES)) {
      expect(s.w % 16).toBe(0);
      expect(s.h % 16).toBe(0);
      expect(s.w * s.h).toBeGreaterThanOrEqual(655_360);
      expect(Math.max(s.w, s.h) / Math.min(s.w, s.h)).toBeLessThanOrEqual(3);
      expect(Math.max(s.w, s.h)).toBeLessThanOrEqual(3840);
    }
    expect(sizeFor('landscape')).toBe('1536x1024');
    expect(sizeFor('portrait')).toBe('1024x1536');
    expect(sizeFor('square')).toBe('1024x1024');
  });

  it('maps source dimensions to the nearest standard aspect', () => {
    expect(aspectForDimensions(1920, 1080)).toBe('landscape');
    expect(aspectForDimensions(1080, 1920)).toBe('portrait');
    expect(aspectForDimensions(1000, 1050)).toBe('square');
  });
});

describe('renderPrompt', () => {
  const userPrompt = '빨간 토마토 캐릭터가 "안녕 토마톡!" 이라고 적힌 팻말을 들고 있는 모습';

  it('keeps requested Korean text verbatim and appends the original request', () => {
    const spec = parseSpec(specJson({ text_in_image: ['안녕 토마톡!'] }));
    const p = renderPrompt(spec, 'sticker', 'generate', { userPrompt, aspect: 'square' });
    expect(p).toContain('“안녕 토마톡!”');
    expect(p).toContain(userPrompt);
    expect(p).toContain('do not translate');
    expect(p).toContain(STYLE_PRESETS.sticker.direction);
    expect(p).not.toContain('No text, letters');
  });

  it('forbids text when none is requested and is deterministic', () => {
    const spec = parseSpec(specJson());
    const a = renderPrompt(spec, 'photo', 'generate', { userPrompt: '고양이', aspect: 'landscape' });
    const b = renderPrompt(spec, 'photo', 'generate', { userPrompt: '고양이', aspect: 'landscape' });
    expect(a).toBe(b);
    expect(a).toContain('No text, letters');
    expect(a).toContain('a landscape (3:2)');
    expect(a).toContain('Quality direction:');
    expect(a).toMatch(/Avoid: .*no extra characters/);
  });

  it('edit mode lists preserved elements and the change', () => {
    const spec = parseSpec(specJson({ preserve: ['the person face', 'background'], edit_instructions: 'Change the shirt to mint green.' }));
    const p = renderPrompt(spec, 'auto', 'edit', { userPrompt: '셔츠를 민트색으로 바꿔줘', aspect: 'square' });
    expect(p.startsWith('Edit the provided image.')).toBe(true);
    expect(p).toContain('Change: Change the shirt to mint green.');
    expect(p).toContain('the person face');
    expect(p).toContain('셔츠를 민트색으로 바꿔줘');
  });

  it('fallback prompt contains the user request and preset', () => {
    const p = fallbackPrompt('바다 위 노을', 'watercolor', 'generate', 'portrait');
    expect(p).toContain('바다 위 노을');
    expect(p).toContain(STYLE_PRESETS.watercolor.direction);
  });
});

describe('normalizers & parser', () => {
  it('normalize unknown values to defaults', () => {
    expect(normalizeStyle('nope')).toBe('auto');
    for (const id of STYLE_IDS) expect(normalizeStyle(id)).toBe(id);
    expect(normalizeAspect('wide')).toBe('square');
  });

  it('rejects an empty spec', () => {
    expect(() => parseSpec(specJson({ subject: '', edit_instructions: '' }))).toThrow();
  });
});
