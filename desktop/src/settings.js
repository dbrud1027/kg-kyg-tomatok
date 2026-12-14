'use strict';
/** 작은 설정 파일 (userData/settings.json): 캐릭터 위치, 캐릭터 보이기, 채팅 창 크기 */
const fs = require('node:fs');
const path = require('node:path');

function createSettings(dir) {
  const file = path.join(dir, 'settings.json');
  let data = {};
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8')) || {};
  } catch {
    data = {};
  }
  let timer = null;
  const save = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      try {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(file, JSON.stringify(data, null, 2));
      } catch (e) {
        console.warn('[tomatok] 설정 저장 실패', e);
      }
    }, 300);
  };
  return {
    get: (k, fallback) => (k in data ? data[k] : fallback),
    set: (k, v) => {
      data[k] = v;
      save();
    },
  };
}

module.exports = { createSettings };
