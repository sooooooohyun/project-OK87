// 페이지 위를 돌아다니는 캐릭터 (시메지): 서 있기, 걷기, 마우스로 들기, 떨어지기
// 콘텐츠 스크립트는 모듈이 아니라서 이미지 매핑을 import()로 불러온다.
(async () => {
  if (window.top !== window) return; // iframe 안에서는 안 띄움
  if (document.getElementById('ok87-shimeji-host')) return;

  const { SHIMEJI, FALLBACK_EMOJI } = await import(chrome.runtime.getURL('config/images.js'));
  const { PET_HUNGRY_ALERT } = await import(chrome.runtime.getURL('config/defaults.js'));
  const { hungerOf } = await import(chrome.runtime.getURL('modules/pet/store.js'));
  const { FOCUS_LINES } = await import(chrome.runtime.getURL('config/fallback-lines.js'));
  const SIZE = SHIMEJI.size;
  const SPEED = 60;       // 걷는 속도 (px/초)
  const GRAVITY = 2000;   // 떨어지는 가속도 (px/초²)
  const DRAG_START = 5;   // 이만큼(px) 움직여야 '들기'로 본다. 그보다 적으면 클릭.

  // ---- 화면 요소 만들기 (Shadow DOM) ----
  const host = document.createElement('div');
  host.id = 'ok87-shimeji-host';
  const root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = `
    <style>
      .sprite { width:${SIZE}px; height:${SIZE}px; background-repeat:no-repeat; background-size:auto ${SIZE}px; }
      .flip { transform: scaleX(-1); }
      .fallback { display:flex; align-items:center; justify-content:center; font-size:64px;
                  background:#dfe5f2; border-radius:16px; }
      .bubble { position:absolute; bottom:${SIZE + 4}px; left:50%; transform:translateX(-50%);
                width:max-content; max-width:220px; padding:8px 10px; border-radius:10px;
                background:#fff; color:#222; border:1px solid #ccd; box-shadow:0 2px 8px rgba(0,0,0,.15);
                font:13px/1.4 system-ui, sans-serif; cursor:pointer; white-space:normal; }
      .bubble[hidden] { display:none; }
      .badge { position:absolute; top:-6px; right:-6px; font-size:26px; pointer-events:none; }
      .badge[hidden], .food[hidden] { display:none; }
      .food { position:absolute; top:-8px; left:-8px; font-size:24px; cursor:pointer; background:#fff;
              border:1px solid #ccd; border-radius:50%; width:36px; height:36px; display:flex;
              align-items:center; justify-content:center; box-shadow:0 2px 6px rgba(0,0,0,.15); }
    </style>
    <div class="bubble" hidden></div>
    <div class="sprite"></div>
    <div class="badge" hidden></div>
    <div class="food" hidden title="밥 주기 (간식 1개)">🍙</div>`;
  const sprite = root.querySelector('.sprite');
  const bubble = root.querySelector('.bubble');
  const badge = root.querySelector('.badge');
  const food = root.querySelector('.food');
  document.documentElement.appendChild(host);

  // ---- 이미지 미리 불러오기 (없는 상태는 사용 안 함) ----
  function loadImage(file) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = chrome.runtime.getURL(`assets/${file}`);
    });
  }

  // states[이름] = { frames:[{url, ms}], total } 또는 { sheet, count, ms }
  const states = {};
  for (const [name, cfg] of Object.entries(SHIMEJI.states)) {
    if (cfg.frames) {
      const frames = [];
      for (const [file, ms] of cfg.frames) {
        const img = await loadImage(file);
        if (img) frames.push({ url: img.src, ms });
      }
      const total = frames.reduce((sum, f) => sum + f.ms, 0);
      if (frames.length) states[name] = { frames, total };
    } else if (cfg.sheet) {
      const img = await loadImage(cfg.sheet);
      if (img) states[name] = { sheet: img.src, count: cfg.frameCount || 1, ms: cfg.frameMs || 250 };
    }
  }
  const hasImages = Object.keys(states).length > 0;
  if (!hasImages) {
    sprite.classList.add('fallback');
    sprite.textContent = FALLBACK_EMOJI;
  }

  // ---- 상태 ----
  let x = Math.random() * Math.max(0, window.innerWidth - SIZE); // 왼쪽에서 거리
  let y = 0;            // 바닥에서 높이 (0 = 화면 맨 아래)
  let vy = 0;           // 떨어지는 속도
  let dir = 1;          // 1 = 오른쪽으로 감, -1 = 왼쪽으로 감
  let mode = 'idle';    // idle, walk, drag, fall
  let modeUntil = 0;    // 이 시각까지 현재 상태 유지 (idle/walk)
  let lastTime = 0;
  let studying = false; // 포모도로 집중 중이면 같이 공부 (돌아다니지 않음)
  let eatUntil = 0;     // 이 시각까지 밥 먹는 중

  function pickNextMode(now) {
    // 걷기 그림이 없으면 계속 서 있기
    const canWalk = !hasImages || states.walk;
    mode = canWalk && Math.random() < 0.5 ? 'walk' : 'idle';
    if (mode === 'walk' && Math.random() < 0.5) dir *= -1;
    modeUntil = now + 2000 + Math.random() * 4000;
  }

  // 전용 그림이 없는 상태(공부, 밥 먹기)는 서 있는 그림 + 이모지 배지로 보여 준다
  function updateBadge() {
    const cfg = SHIMEJI.states[mode];
    const emoji = cfg?.emoji && !states[mode] ? cfg.emoji : '';
    badge.hidden = !emoji;
    badge.textContent = emoji;
  }

  function drawFrame(now) {
    updateBadge();
    if (!hasImages) return;
    const st = states[mode] || states.idle || Object.values(states)[0];
    if (st.frames) {
      // 지금 시각이 몇 번째 프레임에 해당하는지 찾기
      let t = now % st.total;
      let frame = st.frames[0];
      for (const f of st.frames) {
        if (t < f.ms) { frame = f; break; }
        t -= f.ms;
      }
      sprite.style.backgroundImage = `url("${frame.url}")`;
      sprite.style.backgroundPosition = '0 0';
    } else {
      const i = Math.floor(now / st.ms) % st.count;
      sprite.style.backgroundImage = `url("${st.sheet}")`;
      sprite.style.backgroundPosition = `${-i * SIZE}px 0`;
    }
  }

  function tick(now) {
    const dt = lastTime ? Math.min((now - lastTime) / 1000, 0.1) : 0;
    lastTime = now;
    const maxX = Math.max(0, window.innerWidth - SIZE);

    // 밥 먹기 > 공부 > 평소 순서로 상태를 정한다 (들기·떨어지기 중에는 그대로)
    if (mode !== 'drag' && mode !== 'fall') {
      if (now < eatUntil) mode = 'eat';
      else if (studying) mode = 'study';
      else if (mode === 'eat' || mode === 'study') { mode = 'idle'; modeUntil = now + 1500; }
    }

    if (mode === 'idle' || mode === 'walk') {
      if (now > modeUntil) pickNextMode(now);
      if (mode === 'walk') {
        x += dir * SPEED * dt;
        if (x < 0) { x = 0; dir = 1; }
        if (x > maxX) { x = maxX; dir = -1; }
      }
    } else if (mode === 'fall') {
      vy += GRAVITY * dt;
      y -= vy * dt;
      if (y <= 0) {   // 바닥에 닿음
        y = 0;
        vy = 0;
        mode = 'idle';
        modeUntil = now + 1500;
      }
    }

    host.style.transform = `translate(${x}px, ${-y}px)`;
    // 그림이 보는 방향과 가는 방향이 다르면 좌우 반전
    const goingRight = dir === 1;
    const imageFacesRight = SHIMEJI.facing !== 'left';
    sprite.classList.toggle('flip', goingRight !== imageFacesRight);
    drawFrame(now);
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);

  // ---- 마우스로 들기 / 클릭 ----
  let press = null; // 누른 순간 정보

  host.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    press = { startX: e.clientX, startY: e.clientY, dragging: false };
    host.setPointerCapture(e.pointerId);
  });

  host.addEventListener('pointermove', (e) => {
    if (!press) return;
    const moved = Math.hypot(e.clientX - press.startX, e.clientY - press.startY);
    if (!press.dragging && moved < DRAG_START) return;
    press.dragging = true;
    mode = 'drag';
    // 마우스가 캐릭터 머리 근처를 잡고 있는 것처럼 위치 맞추기
    x = Math.min(Math.max(e.clientX - SIZE / 2, 0), window.innerWidth - SIZE);
    y = Math.max(window.innerHeight - e.clientY - SIZE + 20, 0);
  });

  host.addEventListener('pointerup', () => {
    if (!press) return;
    if (press.dragging) {
      mode = 'fall';   // 놓으면 떨어진다
      vy = 0;
    } else {
      // 거의 안 움직였으면 클릭 → 사이드패널 열기
      chrome.runtime.sendMessage({ type: 'OPEN_PANEL' }).catch(() => {});
    }
    press = null;
  });

  // ---- 캐릭터가 먼저 말 걸기 (말풍선). 누르면 패널이 열린다 ----
  async function updateBubble() {
    const { pendingMessage } = await chrome.storage.local.get('pendingMessage');
    bubble.hidden = !pendingMessage?.text;
    bubble.textContent = pendingMessage?.text || '';
    if (pendingMessage?.text && (mode === 'idle' || mode === 'walk')) {
      mode = 'idle'; // 말할 때는 멈춰 서기
      modeUntil = performance.now() + 5000;
    }
  }
  // ---- 밥 주기: 배고프면 🍙가 뜨고, 누르면 간식으로 밥을 준다 ----
  let tempBubbleTimer = null;
  function sayShort(text) {
    bubble.hidden = false;
    bubble.textContent = text;
    clearTimeout(tempBubbleTimer);
    tempBubbleTimer = setTimeout(updateBubble, 3000);
  }
  async function updateFood() {
    const { pet } = await chrome.storage.local.get('pet');
    food.hidden = !pet || hungerOf(pet) < PET_HUNGRY_ALERT;
  }
  food.addEventListener('pointerdown', (e) => e.stopPropagation());
  food.addEventListener('click', async (e) => {
    e.stopPropagation();
    const res = await chrome.runtime.sendMessage({ type: 'PET_FEED' }).catch(() => null);
    if (!res?.ok) return;
    if (res.result === 'fed') eatUntil = performance.now() + 2500;
    sayShort(res.reply);
  });
  setInterval(() => updateFood().catch(() => {}), 60000); // 시간이 지나면 배고파지므로

  // ---- 포모도로 집중 중이면 같이 공부 ----
  async function updateStudy() {
    const { pomodoro } = await chrome.storage.local.get('pomodoro');
    const was = studying;
    studying = pomodoro?.phase === 'work' && pomodoro.endsAt > Date.now();
    if (studying && !was && started) sayShort(FOCUS_LINES.start);
  }
  let started = false; // 페이지를 막 열었을 때는 인사하지 않기

  bubble.addEventListener('pointerdown', (e) => e.stopPropagation());
  bubble.addEventListener('click', (e) => {
    e.stopPropagation();
    chrome.runtime.sendMessage({ type: 'OPEN_PANEL' }).catch(() => {});
  });

  // ---- 보이기/숨기기: 패널이 열려 있거나 설정에서 끄면 숨김 ----
  async function updateVisibility() {
    const { settings, panelOpen } = await chrome.storage.local.get(['settings', 'panelOpen']);
    const enabled = settings?.shimejiEnabled !== false;
    host.style.display = enabled && !panelOpen ? '' : 'none';
  }
  chrome.storage.onChanged.addListener((changes) => {
    if (changes.settings || changes.panelOpen) updateVisibility();
    if (changes.pendingMessage) updateBubble();
    if (changes.pet) updateFood().catch(() => {});
    if (changes.pomodoro) updateStudy().catch(() => {});
  });
  updateVisibility();
  updateBubble();
  updateFood().catch(() => {});
  updateStudy().then(() => { started = true; }).catch(() => {});
})().catch((err) => console.warn('[Ok87] 시메지 오류:', err));
