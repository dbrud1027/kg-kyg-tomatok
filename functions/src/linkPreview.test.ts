import { describe, expect, it } from 'vitest';
import { decodeEntities, extractLinks, isPrivateAddress, normalizeUrl, parseMeta, withLinkPreviews } from './linkPreview';

describe('extractLinks', () => {
  it('removes bare and markdown links and citation parentheses', () => {
    const r = extractLinks(
      '을지로 맛집 두 곳 추천해요!\n1. 을지면옥 — 평양냉면 https://example.com/a?utm_source=openai\n2. [우래옥 홈페이지](https://example.org/b) 도 좋아요 ([diningcode.com](https://www.diningcode.com/x?utm_source=openai))',
    );
    expect(r.urls).toEqual(['https://example.com/a', 'https://example.org/b', 'https://www.diningcode.com/x']);
    expect(r.text).toBe('을지로 맛집 두 곳 추천해요!\n1. 을지면옥 — 평양냉면\n2. 우래옥 홈페이지 도 좋아요');
  });
  it('drops "링크:" lines that become empty and dedupes', () => {
    const r = extractLinks('여기예요\n링크: https://a.com/x\nhttps://a.com/x');
    expect(r.urls).toEqual(['https://a.com/x']);
    expect(r.text).toBe('여기예요');
  });
  it('leaves text without links untouched', () => {
    expect(extractLinks('안녕! 3.5km 정도예요.').urls).toEqual([]);
  });
});

describe('normalizeUrl', () => {
  it('rejects non-http schemes', () => {
    expect(normalizeUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeUrl('https://a.com/p?utm_medium=x&id=3#top')).toBe('https://a.com/p?id=3');
  });
});

describe('isPrivateAddress', () => {
  it('blocks loopback, private, link-local and metadata ranges', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.0.10', '169.254.169.254', '100.64.1.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1'])
      expect(isPrivateAddress(ip), ip).toBe(true);
  });
  it('allows public addresses', () => {
    for (const ip of ['223.130.200.104', '8.8.8.8', '2404:6800:4004:80f::200e']) expect(isPrivateAddress(ip), ip).toBe(false);
  });
});

describe('parseMeta', () => {
  it('reads og tags, resolves relative images and decodes entities', () => {
    const html = `<html><head><title>기본 제목</title>
      <meta content="을지면옥 &amp; 냉면" property="og:title">
      <meta property="og:description" content='60년 전통 평양냉면 &#39;맛집&#39;'>
      <meta property="og:image" content="/img/main.jpg"><meta property="og:site_name" content="다이닝코드"></head></html>`;
    expect(parseMeta(html, 'https://www.diningcode.com/p/1')).toEqual({
      url: 'https://www.diningcode.com/p/1',
      title: '을지면옥 & 냉면',
      description: "60년 전통 평양냉면 '맛집'",
      image: 'https://www.diningcode.com/img/main.jpg',
      siteName: '다이닝코드',
    });
  });
  it('falls back to <title> and hostname', () => {
    const p = parseMeta('<title> 그냥 페이지 </title>', 'http://m.example.co.kr/x');
    expect(p.title).toBe('그냥 페이지');
    expect(p.siteName).toBe('example.co.kr');
    expect(p.image).toBeNull();
  });
  it('decodes numeric entities', () => {
    expect(decodeEntities('&#x1F345; &#54620;')).toBe('🍅 한');
  });
});

describe('withLinkPreviews', () => {
  it('uses fetched metadata and keeps a card even when fetching fails', async () => {
    const fake = (async (input: URL | string) => {
      const u = String(input);
      if (u.includes('ok.example')) return new Response('<meta property="og:title" content="좋은 가게">', { headers: { 'content-type': 'text/html' } });
      throw new Error('down');
    }) as typeof fetch;
    // 공개 IP 리터럴을 써서 DNS 조회 없이 테스트
    const r = await withLinkPreviews('추천: https://8.8.8.8/ok.example 그리고 https://1.1.1.1/down', fake);
    expect(r.text).toBe('추천: 그리고');
    expect(r.links.map((l) => l.title)).toEqual(['좋은 가게', '1.1.1.1']);
  });
  it('never fetches private addresses', async () => {
    let called = false;
    const fake = (async () => {
      called = true;
      return new Response('');
    }) as unknown as typeof fetch;
    const r = await withLinkPreviews('http://169.254.169.254/latest/meta-data', fake);
    expect(called).toBe(false);
    expect(r.links[0].image).toBeNull();
  });
});
