import type { EmoticonRef } from './api';

/**
 * tomatok 이모티콘 — 토마토 캐릭터 감정 6종 (web/public/emoticons/tomato/*.webp, ChatGPT로 그린 오리지널)
 * 카카오톡 이모티콘의 흐름을 참고: 입력창 오른쪽 버튼 → 이모티콘 판(최근/팩 탭) → 누르면 입력창 위에 크게 미리보기 → 보내기.
 * 보낸 이모티콘은 말풍선 없이 크게 보이고, 함께 쓴 글은 아래 말풍선으로 붙는다.
 * 입력한 말에 감정 단어가 있으면 어울리는 이모티콘을 추천한다(키워드 추천).
 */
export interface EmoticonDef extends EmoticonRef {
  keywords: string[];
}

export const EMOTICON_VERSION = 1;

export const TOMATO_PACK: { id: string; title: string; items: EmoticonDef[] } = {
  id: 'tomato',
  title: '토마토',
  items: [
    { pack: 'tomato', id: 'smile', label: '웃음', keywords: ['ㅋㅋ', 'ㅎㅎ', '웃겨', '웃기', '좋아', '행복', '기뻐', '하하', '고마워', '감사'] },
    { pack: 'tomato', id: 'sad', label: '슬픔', keywords: ['ㅠㅠ', 'ㅜㅜ', '슬퍼', '슬프', '속상', '우울', '눈물', '서운'] },
    { pack: 'tomato', id: 'angry', label: '화남', keywords: ['화나', '화났', '짜증', '열받', '빡치', '빡쳐', '분노'] },
    { pack: 'tomato', id: 'excited', label: '신남', keywords: ['신나', '신난', '야호', '최고', '대박', '축하', '와아', '오예'] },
    { pack: 'tomato', id: 'tired', label: '지침', keywords: ['피곤', '졸려', '졸리', '지쳐', '지친', '힘들', '퇴근', '녹초'] },
    { pack: 'tomato', id: 'despair', label: '절망', keywords: ['망했', '망함', '절망', '끝났', '멘붕', '어떡해', '어떻게해', '헐'] },
  ],
};

export const PACKS = [TOMATO_PACK];

export function emoticonUrl(e: Pick<EmoticonRef, 'pack' | 'id'>): string {
  return `/emoticons/${encodeURIComponent(e.pack)}/${encodeURIComponent(e.id)}.webp?v=${EMOTICON_VERSION}`;
}

export function findEmoticon(pack: string, id: string): EmoticonDef | undefined {
  return PACKS.find((p) => p.id === pack)?.items.find((e) => e.id === id);
}

/** 입력 중인 글에 맞는 이모티콘 추천 (최대 3개) */
export function suggestEmoticons(text: string): EmoticonDef[] {
  const t = text.replace(/\s+/g, '');
  if (!t || t.length > 60) return [];
  return PACKS.flatMap((p) => p.items)
    .filter((e) => e.keywords.some((k) => t.includes(k)))
    .slice(0, 3);
}

// ── 최근 사용 (기기에 저장) ──
const RECENT_KEY = 'tomatok.recentEmoticons';
const RECENT_MAX = 12;

export function readRecent(): EmoticonDef[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as { pack: string; id: string }[];
    return raw.map((r) => findEmoticon(r.pack, r.id)).filter((e): e is EmoticonDef => !!e);
  } catch {
    return [];
  }
}

export function pushRecent(e: EmoticonRef): void {
  try {
    const next = [{ pack: e.pack, id: e.id }, ...readRecent().filter((r) => !(r.pack === e.pack && r.id === e.id)).map((r) => ({ pack: r.pack, id: r.id }))];
    localStorage.setItem(RECENT_KEY, JSON.stringify(next.slice(0, RECENT_MAX)));
  } catch {
    /* 저장소 접근 불가 */
  }
}
