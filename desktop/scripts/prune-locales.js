'use strict';
// 패키징 후 Chromium 언어 파일 중 한국어·영어만 남김 (약 45MB 절약)
const fs = require('node:fs');
const path = require('node:path');
const dir = path.join(__dirname, '..', 'out', 'tomatok-win32-x64', 'locales');
const keep = new Set(['ko.pak', 'en-US.pak']);
let removed = 0;
for (const f of fs.readdirSync(dir)) {
  if (!keep.has(f)) {
    fs.rmSync(path.join(dir, f));
    removed++;
  }
}
console.log(`locales: ${removed}개 지움, 남김: ${[...keep].join(', ')}`);
