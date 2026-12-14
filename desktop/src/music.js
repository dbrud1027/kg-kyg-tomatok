'use strict';
/** 토마토 뮤직 — 주소 확인과 패널 위치 계산 (Electron 없이 테스트할 수 있게 분리) */

const YT_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be']);

/** 유튜브 주소만 통과 (https, 알려진 호스트, 길이 제한). 실제 영상/재생목록 해석은 플레이어 페이지가 함 */
function cleanYoutubeUrl(raw) {
  if (typeof raw !== 'string' || raw.length > 400) return null;
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:' || !YT_HOSTS.has(u.hostname)) return null;
    return u.href;
  } catch {
    return null;
  }
}

const MUSIC_PANEL = { width: 384, height: 356, minHeight: 300, maxHeight: 620 };
/** 말풍선(캐릭터 가운데 ±140px)을 가리지 않도록 캐릭터에서 이만큼 떨어뜨림 */
const PANEL_GAP = 150;

/**
 * 작업 표시줄 바로 위, 캐릭터 옆(왼쪽 우선, 자리가 없으면 오른쪽)에 패널을 둠
 * @param {number} centerX 캐릭터 가운데 화면 x
 * @param {{x:number,y:number,width:number,height:number}} wa 작업 영역
 */
function musicPanelBounds(centerX, wa, height = MUSIC_PANEL.height) {
  const width = MUSIC_PANEL.width;
  const h = Math.max(MUSIC_PANEL.minHeight, Math.min(MUSIC_PANEL.maxHeight, Math.round(height), wa.height - 16));
  let x = centerX - PANEL_GAP - width;
  let side = 'left';
  if (x < wa.x + 6) {
    x = centerX + PANEL_GAP;
    side = 'right';
  }
  x = Math.max(wa.x + 6, Math.min(x, wa.x + wa.width - width - 6));
  return { x: Math.round(x), y: Math.round(wa.y + wa.height - h - 6), width, height: h, side };
}

module.exports = { cleanYoutubeUrl, musicPanelBounds, MUSIC_PANEL };
