import type { LastMessage, MessageType, Millis } from './api/types';

const DAY = 24 * 60 * 60 * 1000;

function startOfDay(t: Millis): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** 말풍선 시각: "오후 3:12" */
export function formatClock(t: Millis): string {
  const d = new Date(t);
  const h = d.getHours();
  const m = d.getMinutes();
  const ampm = h < 12 ? '오전' : '오후';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${ampm} ${h12}:${String(m).padStart(2, '0')}`;
}

/** 채팅 목록 시각: 오늘 → 시각, 어제 → "어제", 올해 → "12월 8일", 그 외 → "2025. 12. 8." */
export function formatListTime(t: Millis, now: Millis = Date.now()): string {
  if (!t) return '';
  const today = startOfDay(now);
  const day = startOfDay(t);
  if (day === today) return formatClock(t);
  if (day === today - DAY) return '어제';
  const d = new Date(t);
  if (d.getFullYear() === new Date(now).getFullYear()) return `${d.getMonth() + 1}월 ${d.getDate()}일`;
  return `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}.`;
}

const WEEK = ['일', '월', '화', '수', '목', '금', '토'];

/** 날짜 구분선: "2026년 12월 10일 수요일" */
export function formatDateDivider(t: Millis): string {
  const d = new Date(t);
  return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 ${WEEK[d.getDay()]}요일`;
}

export function sameDay(a: Millis, b: Millis): boolean {
  return startOfDay(a) === startOfDay(b);
}

export function sameMinute(a: Millis, b: Millis): boolean {
  return Math.floor(a / 60000) === Math.floor(b / 60000);
}

/** 마지막 메시지 미리보기 문구 */
export function previewText(type: MessageType, text: string, imageCount = 0): string {
  switch (type) {
    case 'images':
      return imageCount > 1 ? `사진 ${imageCount}장` : '사진';
    case 'video':
      return '동영상';
    case 'emoticon':
      return text.trim() ? `(이모티콘) ${text.replace(/\s+/g, ' ').trim()}` : '이모티콘';
    case 'ai_image':
      return '🍅 AI 이미지';
    case 'poll':
      return `📊 투표: ${text}`;
    default:
      return text.replace(/\s+/g, ' ').trim() || (type === 'text' ? '링크' : '');
  }
}

export function lastMessageLabel(lm: LastMessage | null): string {
  if (!lm) return '';
  return lm.text;
}

/** 동영상 길이: 0:07, 1:05, 1:02:03 */
export function formatDuration(sec: number): string {
  const t = Math.max(0, Math.round(sec || 0));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** 안읽음 배지: 999 초과는 "999+" */
export function badge(n: number): string {
  return n > 999 ? '999+' : String(n);
}

/** 오늘 생일인지 (birthday 'MM-DD') */
export function isBirthdayToday(birthday: string | null, now: Millis = Date.now()): boolean {
  if (!birthday) return false;
  const d = new Date(now);
  const mmdd = `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return birthday === mmdd;
}

/** 한국어 이름 정렬 */
export const koCollator = new Intl.Collator('ko', { sensitivity: 'base', numeric: true });
