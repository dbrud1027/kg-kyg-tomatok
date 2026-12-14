/** 토마토 답변의 마크다운 기호를 지운 읽기용 글 (채팅 목록 미리보기용, 웹의 lib/markdown.ts stripMarkdown 과 같은 결과를 목표로 한 간단판) */
export function stripMarkdown(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/^[ \t]*```[^\n]*\n?/gm, '') // 코드 블록 울타리
    .replace(/^[ \t]{0,3}#{1,6}[ \t]+(.+?)[ \t]*#*[ \t]*$/gm, '$1') // 제목
    .replace(/^[ \t]{0,3}([-*_])([ \t]*\1){2,}[ \t]*$/gm, '') // 구분선
    .replace(/^[ \t]{0,3}>[ \t]?/gm, '') // 인용
    .replace(/^([ \t]*)[-*+•][ \t]+/gm, '$1• ') // 글머리표
    .replace(/^[ \t]*\|?[ \t]*:?-{2,}:?[ \t]*(\|[ \t]*:?-{2,}:?[ \t]*)*\|?[ \t]*$/gm, '') // 표 구분줄
    .replace(/^[ \t]*\|(.*)\|[ \t]*$/gm, (_m, row: string) => row.split('|').map((c) => c.trim()).join(' · ')) // 표 행
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1') // 링크
    .replace(/`([^`\n]+)`/g, '$1') // 코드
    .replace(/(\*\*|__|~~)(?=\S)([\s\S]*?\S)\1/g, '$2') // 굵게·취소선
    .replace(/(^|[^\p{L}\p{N}_*])([*_])(?=[^\s*_])([^*_\n]*?[^\s*_])\2(?![*_])/gu, '$1$3') // 기울임
    .replace(/\n{2,}/g, '\n')
    .trim();
}
