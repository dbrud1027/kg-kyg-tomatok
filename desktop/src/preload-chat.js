'use strict';
/**
 * 채팅 창(배포된 웹앱) preload — 웹앱 주소에서만 window.tomatokDesktop 을 넣어 준다.
 * 웹앱이 쓰는 기능만: 새 메시지 알림, 안 읽은 수, 말풍선 클릭 받기, 브라우저 로그인 중계, 유튜브 링크를 토마토 뮤직으로.
 */
const { contextBridge, ipcRenderer } = require('electron');

const arg = (key) => {
  const hit = process.argv.find((a) => a.startsWith(`--${key}=`));
  return hit ? hit.slice(key.length + 3) : '';
};
const origin = arg('tomatok-origin');

if (origin && window.location.origin === origin) {
  // 웹앱이 로그인·화면 준비를 마치기 전에 온 '메시지 열기' 요청은 들고 있다가 넘김
  const openListeners = new Set();
  let queuedOpen = null;
  ipcRenderer.on('desktop:open-message', (_e, target) => {
    if (openListeners.size) openListeners.forEach((fn) => fn(target));
    else queuedOpen = target;
  });

  contextBridge.exposeInMainWorld('tomatokDesktop', {
    version: arg('tomatok-version'),
    notify: (n) => ipcRenderer.send('chat:notify', n),
    setUnread: (count) => ipcRenderer.send('chat:unread', count),
    onOpenMessage: (cb) => {
      const fn = (target) => cb(target);
      openListeners.add(fn);
      if (queuedOpen) {
        const t = queuedOpen;
        queuedOpen = null;
        setTimeout(() => fn(t), 0);
      }
      return () => openListeners.delete(fn);
    },
    googleSignIn: () => ipcRenderer.invoke('chat:google-sign-in'),
    cancelGoogleSignIn: () => ipcRenderer.invoke('chat:google-sign-in-cancel'),
    playMusic: (url) => ipcRenderer.send('chat:music-play', String(url)),
  });
}
