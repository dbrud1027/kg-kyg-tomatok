'use strict';
/** 캐릭터 창 preload — 말풍선·알림음·음악 표시와 드래그·클릭 신호만 */
const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (cb) => ipcRenderer.on(channel, (_e, v) => cb(v));

contextBridge.exposeInMainWorld('mascot', {
  onNotify: on('mascot:notify'),
  onHint: on('mascot:hint'),
  onUnread: on('mascot:unread'),
  onEdge: on('mascot:edge'),
  onSound: on('mascot:sound'),
  onMusic: on('mascot:music'),
  onMini: on('mascot:mini'),
  show: () => ipcRenderer.send('mascot:show'),
  toggleMusic: () => ipcRenderer.send('mascot:music'),
  setHit: (hit) => ipcRenderer.send('mascot:hit', !!hit),
  dragStart: () => ipcRenderer.send('mascot:drag', 'start'),
  dragEnd: () => ipcRenderer.send('mascot:drag', 'end'),
  open: (target) => ipcRenderer.send('mascot:open', target),
  openChat: () => ipcRenderer.send('mascot:open-chat'),
  menu: () => ipcRenderer.send('mascot:menu'),
});
