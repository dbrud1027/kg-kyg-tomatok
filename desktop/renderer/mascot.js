'use strict';
/* 바탕화면 토마토 캐릭터 창 — 말풍선 알림·알림음, 좌우 드래그, 토마토 뮤직 ♪ 버튼, 숨기면 작은 아이콘, 클릭 통과 영역 관리 */
(() => {
  const api = window.mascot;
  const $ = (id) => document.getElementById(id);
  const note = $('note');
  const bubble = $('bubble');
  const tail = $('tail');
  const charEl = $('char');
  const charImg = $('char-img');
  const badge = $('badge');
  const photo = $('b-photo');
  const initial = $('b-initial');

  const stage = $('stage');
  const musicBtn = $('music-btn');
  const miniEl = $('mini');
  const miniBadge = $('mini-badge');
  const IMG = {
    idle: '../assets/character.png',
    excited: '../assets/character-excited.png',
    music: '../assets/character-music.png',
  };
  const SHOW_MS = 8000;
  const AFTER_HOVER_MS = 4000;

  /** @type {null | {kind:'msg', roomId:string, messageId:string|null} | {kind:'hint'}} */
  let current = null;
  let extra = 0;
  let hideTimer = 0;
  let celebrateTimer = 0;
  let hovering = false;
  let edge = { offLeft: 0, offRight: 0 };
  let sound = 'ttirong';
  let musicOn = false;
  /** 숨김 = 작은 아이콘만 (처음 상태는 주소로 받음) */
  let mini = new URLSearchParams(location.search).get('mini') === '1';
  stage.classList.toggle('is-mini', mini);
  const restingImg = () => (musicOn ? IMG.music : IMG.idle);

  // ── 클릭 통과: 캐릭터·말풍선 위에서만 마우스를 받음 ──
  let lastHit = false;
  let dragging = false;
  let mouse = { x: -1, y: -1 };
  function updateHit(x = mouse.x, y = mouse.y) {
    mouse = { x, y };
    const el = x >= 0 ? document.elementFromPoint(x, y) : null;
    const hit = dragging || !!(el && el.closest('.hit'));
    // 캐릭터나 ♪ 버튼 근처에 마우스가 있으면 ♪ 버튼을 보여 줌
    stage.classList.toggle('near', !dragging && !!(el && el.closest('#char, #music-btn')));
    if (hit !== lastHit) {
      lastHit = hit;
      api.setHit(hit);
    }
  }
  window.addEventListener('mousemove', (e) => updateHit(e.clientX, e.clientY));
  document.documentElement.addEventListener('mouseleave', () => {
    mouse = { x: -1, y: -1 };
    if (!dragging) updateHit(-1, -1);
  });

  // ── 말풍선 ──
  function layoutBubble() {
    if (bubble.hidden) return;
    const W = window.innerWidth;
    const bw = bubble.offsetWidth;
    const min = edge.offLeft + 6;
    const max = Math.max(min, W - edge.offRight - bw - 6);
    bubble.style.left = `${Math.round(Math.min(Math.max(W / 2 - bw / 2, min), max))}px`;
  }

  function scheduleHide(ms) {
    clearTimeout(hideTimer);
    if (!hovering) hideTimer = setTimeout(hide, ms);
  }

  function reveal() {
    bubble.hidden = false;
    tail.hidden = false;
    note.classList.remove('pop');
    void note.offsetWidth; // 애니메이션 다시 시작
    note.classList.add('pop');
    layoutBubble();
    scheduleHide(SHOW_MS);
    updateHit();
  }

  function hide() {
    clearTimeout(hideTimer);
    bubble.hidden = true;
    tail.hidden = true;
    current = null;
    extra = 0;
    hovering = false;
    updateHit();
  }

  function celebrate() {
    clearTimeout(celebrateTimer);
    charImg.src = IMG.excited;
    charEl.classList.remove('hop');
    void charEl.offsetWidth;
    charEl.classList.add('hop', 'excited');
    celebrateTimer = setTimeout(() => {
      charImg.src = restingImg();
      charEl.classList.remove('hop', 'excited');
    }, 1700);
  }

  function setAvatar(name, url) {
    initial.textContent = (name || '?').trim().slice(0, 1);
    if (url) {
      photo.hidden = false;
      photo.src = url;
    } else {
      photo.hidden = true;
      photo.removeAttribute('src');
    }
  }
  photo.addEventListener('error', () => (photo.hidden = true));

  function miniHop() {
    miniEl.classList.remove('hop');
    void miniEl.offsetWidth;
    miniEl.classList.add('hop');
  }

  function showNotice(n) {
    if (mini) {
      miniHop();
      window.tomatoChime.play(sound);
      return;
    }
    // 말풍선이 떠 있는 동안 더 온 메시지 수
    extra = current && current.kind === 'msg' && !bubble.hidden ? extra + 1 : 0;
    current = { kind: 'msg', roomId: n.roomId, messageId: n.messageId };
    bubble.classList.remove('hint');
    setAvatar(n.senderName, n.senderPhoto);
    $('b-name').textContent = n.senderName;
    $('b-room').textContent = n.group ? n.roomTitle : '';
    $('b-text').textContent = n.text || '새 메시지';
    $('b-more').hidden = extra === 0;
    $('b-more').textContent = `+${extra}`;
    bubble.setAttribute('aria-label', `${n.senderName}: ${n.text}. 누르면 채팅을 열어요`);
    reveal();
    celebrate();
    window.tomatoChime.play(sound);
  }

  function showHint(text) {
    if (mini) return;
    current = { kind: 'hint' };
    extra = 0;
    bubble.classList.add('hint');
    $('b-name').textContent = '';
    $('b-room').textContent = '';
    $('b-more').hidden = true;
    $('b-text').textContent = text;
    bubble.setAttribute('aria-label', text);
    reveal();
    celebrate();
  }

  bubble.addEventListener('click', () => {
    if (!current) return;
    if (current.kind === 'msg') api.open({ roomId: current.roomId, messageId: current.messageId });
    else api.openChat();
    hide();
  });
  $('b-close').addEventListener('click', (e) => {
    e.stopPropagation();
    hide();
  });
  bubble.addEventListener('mouseenter', () => {
    hovering = true;
    clearTimeout(hideTimer);
  });
  bubble.addEventListener('mouseleave', () => {
    hovering = false;
    if (!bubble.hidden) scheduleHide(AFTER_HOVER_MS);
  });

  // ── 캐릭터·작은 아이콘: 좌우 드래그 (위치는 메인 프로세스가 실제 커서를 따라 옮김), 오른쪽 클릭 = 메뉴 ──
  function draggable(el, onTap) {
    let down = null;
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      down = { x: e.screenX, moved: false };
      el.setPointerCapture(e.pointerId);
      dragging = true;
      api.dragStart();
    });
    el.addEventListener('pointermove', (e) => {
      if (down && !down.moved && Math.abs(e.screenX - down.x) > 3) {
        down.moved = true;
        el.classList.add('dragging');
      }
    });
    const end = (e, tap) => {
      if (!down) return;
      const moved = down.moved;
      down = null;
      dragging = false;
      el.classList.remove('dragging');
      api.dragEnd();
      if (e) updateHit(e.clientX, e.clientY);
      if (tap && !moved && onTap) onTap();
    };
    el.addEventListener('pointerup', (e) => end(e, true));
    el.addEventListener('pointercancel', () => end());
    el.addEventListener('lostpointercapture', () => end());
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      api.menu();
    });
  }
  draggable(charEl);
  charEl.addEventListener('dblclick', () => api.openChat());
  // 작은 아이콘: 한 번 누르면 다시 크게 (끌어서 옮긴 경우는 제외)
  draggable(miniEl, () => api.show());

  // ── 토마토 뮤직 ──
  musicBtn.addEventListener('click', () => api.toggleMusic());
  // 음악 듣는 그림이 없거나 못 읽으면 평소 그림으로
  charImg.addEventListener('error', () => {
    if (charImg.src.endsWith('character-music.png')) {
      IMG.music = IMG.idle;
      charImg.src = IMG.idle;
    }
  });
  function setMusic(m) {
    musicOn = !!(m && m.playing);
    stage.classList.toggle('music-on', musicOn);
    const label = musicOn ? `토마토 뮤직 끄기${m.title ? ` (${m.title})` : ''}` : '토마토 뮤직 켜기';
    musicBtn.setAttribute('aria-label', label);
    musicBtn.title = label;
    if (!charEl.classList.contains('excited')) charImg.src = restingImg();
  }

  // ── 메인 프로세스에서 오는 신호 ──
  api.onNotify(showNotice);
  api.onHint(showHint);
  api.onUnread((n) => {
    for (const b of [badge, miniBadge]) {
      b.hidden = !(n > 0);
      b.textContent = n > 99 ? '99+' : String(n);
    }
    const label = n > 0 ? `토마토 다시 크게 보이기 · 안 읽은 메시지 ${n > 99 ? '99+' : n}개` : '토마토 다시 크게 보이기';
    miniEl.setAttribute('aria-label', label);
  });
  api.onMini((v) => {
    mini = !!v;
    stage.classList.toggle('is-mini', mini);
    if (mini) hide();
    else {
      // 다시 커질 때 살짝 폴짝
      charEl.classList.remove('hop');
      void charEl.offsetWidth;
      charEl.classList.add('hop');
      setTimeout(() => charEl.classList.remove('hop'), 900);
    }
    updateHit();
  });
  api.onSound((v) => {
    sound = v && typeof v.kind === 'string' ? v.kind : 'ttirong';
    if (v && v.preview) window.tomatoChime.play(sound, true);
  });
  api.onMusic(setMusic);
  api.onEdge((v) => {
    edge = v;
    layoutBubble();
  });
})();
