'use strict';
/** 웹앱(채팅 창)에서 넘어온 값을 캐릭터 창으로 넘기기 전에 모양·길이를 다시 확인 */

const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

/** 프로필 사진 주소: https, 웹앱과 같은 출처, 작은 data:image 만 */
function cleanPhoto(v, appUrl) {
  if (typeof v !== 'string' || !v) return null;
  if (v.startsWith('data:image/')) return v.length <= 200_000 ? v : null;
  try {
    const u = new URL(v, appUrl);
    if (u.protocol === 'https:' || u.origin === new URL(appUrl).origin) return u.href;
  } catch {
    /* 잘못된 주소 */
  }
  return null;
}

function cleanNotice(n, appUrl) {
  if (!n || typeof n !== 'object') return null;
  const roomId = str(n.roomId, 200);
  if (!roomId) return null;
  return {
    roomId,
    messageId: str(n.messageId, 200) || null,
    roomTitle: str(n.roomTitle, 80),
    group: n.group === true,
    senderName: str(n.senderName, 40) || '알 수 없음',
    senderPhoto: cleanPhoto(n.senderPhoto, appUrl),
    text: str(n.text, 300),
    at: Number.isFinite(n.at) ? n.at : Date.now(),
  };
}

function cleanTarget(t) {
  if (!t || typeof t !== 'object') return null;
  const roomId = str(t.roomId, 200);
  if (!roomId) return null;
  return { roomId, messageId: str(t.messageId, 200) || null };
}

module.exports = { cleanNotice, cleanTarget, cleanPhoto };
