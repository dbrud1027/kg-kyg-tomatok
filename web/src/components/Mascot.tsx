/**
 * 토마토 캐릭터 (tomatok 오리지널) — ChatGPT로 만든 적갈색 크레용 선 손그림, 꼭지 대신 눕힌 8자 민트 리본.
 * 같은 그림을 토마톡 AI 프로필 사진(/tomato-ai.webp, 흰 배경)에도 씁니다.
 * 파일을 바꾸면 ?v= 값을 올려 브라우저 캐시를 갱신합니다.
 * mood는 예전 호출부 호환용: 'think'는 살짝 기울여 고민하는 느낌만 줍니다.
 */
export function Mascot({ className = 'mascot', mood = 'happy' }: { className?: string; mood?: 'happy' | 'wink' | 'think' }) {
  return (
    <img
      className={`${className} mascot-img${mood === 'think' ? ' is-thinking' : ''}`}
      src="/tomato-character.webp?v=3"
      alt="토마토 캐릭터"
      width={512}
      height={512}
      draggable={false}
      decoding="async"
    />
  );
}
