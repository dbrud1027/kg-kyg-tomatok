/** 데모 모드용 일러스트(SVG data URL). 팔레트 + 흑백만 사용한다. */

const P = { tomato: '#FF6F59', peach: '#FFD7A5', lemon: '#FCFFB5', mint: '#CCFFC0' };

function svgUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** 풍경 사진 대용 일러스트 */
export function sceneImage(seed: number, w = 960, h = 720): string {
  const palettes = [
    [P.peach, P.lemon, P.tomato, P.mint],
    [P.mint, P.lemon, P.tomato, P.peach],
    [P.lemon, P.peach, P.mint, P.tomato],
    [P.peach, P.mint, P.lemon, P.tomato],
  ];
  const [sky, glow, sun, hill] = palettes[seed % palettes.length];
  const sx = 200 + ((seed * 137) % (w - 400));
  const sy = 140 + ((seed * 53) % 160);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <rect width="${w}" height="${h}" fill="${sky}"/>
  <circle cx="${sx}" cy="${sy}" r="${h * 0.22}" fill="${glow}"/>
  <circle cx="${sx}" cy="${sy}" r="${h * 0.12}" fill="${sun}"/>
  <path d="M0 ${h * 0.7} Q ${w * 0.25} ${h * 0.5} ${w * 0.5} ${h * 0.68} T ${w} ${h * 0.62} V ${h} H 0 Z" fill="${hill}"/>
  <path d="M0 ${h * 0.82} Q ${w * 0.35} ${h * 0.7} ${w * 0.7} ${h * 0.84} T ${w} ${h * 0.8} V ${h} H 0 Z" fill="#fff" opacity=".55"/>
  <path d="M0 ${h * 0.92} Q ${w * 0.4} ${h * 0.86} ${w} ${h * 0.95} V ${h} H 0 Z" fill="#000" opacity=".12"/>
</svg>`;
  return svgUrl(svg);
}

/** 간단한 캐릭터 아바타 */
export function faceAvatar(bg: string, accent: string, variant: number): string {
  const ears =
    variant % 3 === 0
      ? `<path d="M30 40 38 18 52 34Z M90 40 82 18 68 34Z" fill="${accent}" stroke="#000" stroke-width="3" stroke-linejoin="round"/>`
      : variant % 3 === 1
        ? `<circle cx="34" cy="32" r="12" fill="${accent}" stroke="#000" stroke-width="3"/><circle cx="86" cy="32" r="12" fill="${accent}" stroke="#000" stroke-width="3"/>`
        : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">
  <rect width="120" height="120" fill="${bg}"/>
  ${ears}
  <circle cx="60" cy="66" r="34" fill="${accent}" stroke="#000" stroke-width="3"/>
  <circle cx="48" cy="62" r="4" fill="#000"/><circle cx="72" cy="62" r="4" fill="#000"/>
  <path d="M52 76 q8 6 16 0" fill="none" stroke="#000" stroke-width="3" stroke-linecap="round"/>
</svg>`;
  return svgUrl(svg);
}

/** 데모 AI 이미지(실제 생성 아님) */
export function demoAiImage(prompt: string, seed: number, aspect: 'square' | 'landscape' | 'portrait'): { url: string; w: number; h: number } {
  const [w, h] = aspect === 'landscape' ? [1536, 1024] : aspect === 'portrait' ? [1024, 1536] : [1024, 1024];
  const base = decodeURIComponent(sceneImage(seed, w, h).split(',')[1]);
  const label = prompt.replace(/[<>&"]/g, '').slice(0, 28);
  const svg = base.replace(
    '</svg>',
    `<g transform="translate(${w / 2} ${h * 0.5})">
       <path d="M0 -70c-50 0-88 32-88 78 0 44 38 72 88 72s88-28 88-72c0-46-38-78-88-78z" fill="${P.tomato}" stroke="#000" stroke-width="7"/>
       <path d="M-42 -62 -14 -74 -22 -96 0 -82 22 -96 14 -74 42 -62 10 -62 0 -48 -10 -62z" fill="${P.mint}" stroke="#000" stroke-width="6" stroke-linejoin="round"/>
       <ellipse cx="-26" cy="4" rx="9" ry="12" fill="#000"/><ellipse cx="26" cy="4" rx="9" ry="12" fill="#000"/>
       <path d="M-12 30q12 12 24 0" fill="none" stroke="#000" stroke-width="6" stroke-linecap="round"/>
     </g>
     <rect x="${w * 0.08}" y="${h * 0.86}" width="${w * 0.84}" height="${h * 0.08}" rx="${h * 0.04}" fill="#fff" opacity=".85"/>
     <text x="${w / 2}" y="${h * 0.915}" font-size="${h * 0.035}" text-anchor="middle" font-family="sans-serif" fill="#000">DEMO · ${label}</text>
   </svg>`,
  );
  return { url: svgUrl(svg), w, h };
}

export const PALETTE = P;
