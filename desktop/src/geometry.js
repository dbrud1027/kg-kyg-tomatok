'use strict';
/**
 * 바탕화면 토마토 창 위치 계산.
 * 창은 작업 영역(화면에서 작업 표시줄을 뺀 부분) 맨 아래에 붙어서 캐릭터가 작업 표시줄 위에 서 있게 한다.
 * 창은 말풍선 자리 때문에 캐릭터보다 넓어서, 화면 가장자리에서는 창 일부가 화면 밖으로 나가도 된다(캐릭터만 화면 안).
 */

/** 캐릭터 창 크기 (말풍선이 가장자리에서도 잘리지 않을 만큼 넓게) */
const MASCOT_SIZE = { width: 460, height: 300 };
/** 캐릭터 폭의 절반 + 여유 — 캐릭터 중심이 화면 가장자리에서 이만큼은 떨어지게 */
const CHAR_HALF = 64;
/** 오른쪽 아래 토마토 뮤직 단추(26px)까지 화면 안에 들어오도록 오른쪽 가장자리에서만 더 띄우는 폭 */
const RIGHT_EXTRA = 30;

/**
 * @param {{x:number,y:number,width:number,height:number}} workArea
 * @param {number} x 원하는 창 왼쪽 x
 * @returns {{x:number,y:number,width:number,height:number,offLeft:number,offRight:number}}
 */
function placeOnTaskbar(workArea, x, size = MASCOT_SIZE) {
  const half = size.width / 2;
  const minX = workArea.x + CHAR_HALF - half;
  const maxX = workArea.x + workArea.width - CHAR_HALF - RIGHT_EXTRA - half;
  const nx = Math.round(Math.min(Math.max(x, minX), maxX));
  return {
    x: nx,
    y: Math.round(workArea.y + workArea.height - size.height),
    width: size.width,
    height: size.height,
    // 화면 밖으로 나간 폭 → 말풍선을 화면 안쪽으로 밀어 줌
    offLeft: Math.max(0, workArea.x - nx),
    offRight: Math.max(0, nx + size.width - (workArea.x + workArea.width)),
  };
}

/** 처음 실행: 오른쪽 아래(알림 영역 근처)에서 조금 왼쪽 */
function defaultX(workArea, size = MASCOT_SIZE) {
  return workArea.x + workArea.width - size.width / 2 - 220;
}

module.exports = { MASCOT_SIZE, CHAR_HALF, RIGHT_EXTRA, placeOnTaskbar, defaultX };
