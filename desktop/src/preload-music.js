'use strict';
/**
 * 토마토 뮤직 패널 preload — 웹앱 주소의 플레이어 페이지에서만 window.tomatokMusic 을 넣어 준다.
 * (유튜브 iframe 같은 하위 프레임에는 preload 가 들어가지 않음)
 */
const { contextBridge, ipcRenderer } = require('electron');

const hit = process.argv.find((a) => a.startsWith('--tomatok-origin='));
const origin = hit ? hit.slice('--tomatok-origin='.length) : '';

if (origin && window.location.origin === origin) {
  // 페이지 스크립트가 듣기 시작하기 전에 온 명령은 들고 있다가 넘김
  const listeners = new Set();
  let queued = [];
  ipcRenderer.on('music:cmd', (_e, cmd) => {
    if (listeners.size) listeners.forEach((fn) => fn(cmd));
    else queued.push(cmd);
  });

  contextBridge.exposeInMainWorld('tomatokMusic', {
    state: (s) => ipcRenderer.send('music:state', s),
    resize: (height) => ipcRenderer.send('music:resize', height),
    hide: () => ipcRenderer.send('music:hide'),
    onCommand: (cb) => {
      const fn = (cmd) => cb(cmd);
      listeners.add(fn);
      const q = queued;
      queued = [];
      q.forEach((cmd) => setTimeout(() => fn(cmd), 0));
      return () => listeners.delete(fn);
    },
  });
}
