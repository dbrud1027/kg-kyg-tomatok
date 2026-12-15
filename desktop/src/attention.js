'use strict';
/**
 * 작업 표시줄·트레이 알림 (0.3.3, 2026-12-15 사용자 요청: "메시지가 오면 작업 표시줄의 토마토도 깜빡이게")
 * - 채팅 창 작업 표시줄 단추: 새 메시지면 깜빡임(창을 누르면 멈춤) + 오른쪽 아래 안 읽은 수 배지(1~9, 9+)
 * - 트레이(알림 영역) 토마토: 새 메시지면 몇 번 깜빡인 뒤, 안 읽은 메시지가 있는 동안 오른쪽 위에 토마토색 점
 */

/** 안 읽은 수 → 배지 그림 이름 (assets/badge/<이름>.png), 0 이하면 null */
function overlayBadgeName(n) {
  const v = Math.floor(Number(n) || 0);
  if (v <= 0) return null;
  return v > 9 ? '9plus' : String(v);
}

/** 트레이 깜빡임 순서: 점 있음/없음을 번갈아 times 번, 마지막은 실제 상태 */
const TRAY_BLINK = { times: 6, intervalMs: 420 };

module.exports = { overlayBadgeName, TRAY_BLINK };
