// 페이지 위를 돌아다니는 캐릭터 (시메지): 서 있기, 걷기, 마우스로 들기, 떨어지기
// 콘텐츠 스크립트는 모듈이 아니라서 이미지 매핑을 import()로 불러온다.
(async () => {
  if (window.top !== window) return; // iframe 안에서는 안 띄움
  // 같은 확장이 두 번 넣으면 무시. 확장을 새로고침하기 전의 옛 시메지·밥이 페이지에 남아 있으면 지우고 새로 만든다
  if (window.__ok87Shimeji) return;
  window.__ok87Shimeji = true;
  document.getElementById('ok87-shimeji-host')?.remove();
  document.getElementById('ok87-snack-host')?.remove();

  const { SHIMEJI, FALLBACK_EMOJI } = await import(chrome.runtime.getURL('config/images.js'));
  const { PET_HUNGRY_ALERT, PET_EAT_HUNGER, SHIMEJI_SIT_CHANCE, SHIMEJI_SIT_MS,
    SHIMEJI_SHAKE_TURNS, SHIMEJI_SHAKE_WINDOW_MS, SHIMEJI_SHAKE_MIN_PX, SHIMEJI_DIZZY_MS } = await import(chrome.runtime.getURL('config/defaults.js'));
  const { hungerOf } = await import(chrome.runtime.getURL('modules/pet/store.js'));
  const { FOCUS_LINES } = await import(chrome.runtime.getURL('config/fallback-lines.js'));
  // 크기: 설정값(96~192px). 그림은 512px라 크게 해도 선명하다
  const { settings: startSettings } = await chrome.storage.local.get('settings');
  const SIZE = [96, 128, 160, 192].includes(startSettings?.shimejiSize) ? startSettings.shimejiSize : SHIMEJI.size;
  const SPEED = 35;       // 걷는 속도 (px/초). 걷기 그림 한 사이클(약 1.45초)에 두 걸음 = 약 50px에 맞춤 (config/images.js)
  const GRAVITY = 2000;   // 떨어지는 가속도 (px/초²)
  const DRAG_START = 5;   // 이만큼(px) 움직여야 '들기'로 본다. 그보다 적으면 클릭.

  // ---- 화면 요소 만들기 (Shadow DOM) ----
  const host = document.createElement('div');
  host.id = 'ok87-shimeji-host';
  host.style.width = host.style.height = `${SIZE}px`; // shimeji.css의 기본 128px 대신 설정 크기
  const root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = `
    <style>
      .sprite { position:relative; width:${SIZE}px; height:${SIZE}px; background-repeat:no-repeat; background-size:auto ${SIZE}px; }
      /* 프레임 그림을 겹쳐 두고 보이는 것만 바꾼다 (그림을 갈아 끼우면 큰 그림을 다시 그리느라 깜빡임) */
      .sprite img.fr { position:absolute; inset:0; width:100%; height:100%; visibility:hidden; pointer-events:none; user-select:none; -webkit-user-drag:none; }
      .sprite img.fr.on { visibility:visible; }
      .flip { transform: scaleX(-1); }
      .fallback { display:flex; align-items:center; justify-content:center; font-size:64px;
                  background:#e4e9f3; border-radius:16px; }
      .bubble { position:absolute; bottom:${SIZE + 10}px; left:50%; transform:translateX(-50%);
                width:max-content; max-width:220px; padding:8px 12px; border-radius:10px;
                background:#ffffff; color:#172238; border:1px solid #e4e9f3; box-shadow:0 1px 2px rgba(23, 34, 56,.06), 0 6px 18px rgba(23, 34, 56,.10);
                font:13px/1.45 "Pretendard Variable", Pretendard, -apple-system, system-ui, "Malgun Gothic", sans-serif; letter-spacing:-.005em; cursor:pointer; white-space:normal;
                transition: border-radius .3s, bottom .3s; }
      .bubble[hidden] { display:none; }
      /* 보통 말풍선: 아래 가운데 뾰족한 꼬리 */
      .bubble::after { content:''; position:absolute; left:50%; bottom:-6px; width:10px; height:10px;
                       background:#ffffff; border-right:1px solid #e4e9f3; border-bottom:1px solid #e4e9f3;
                       border-radius:0 0 2px 0; transform:translateX(-50%) rotate(45deg); }
      .bubble::before { content:none; }
      /* 생각 말풍선 (배고플 때): 흰 구름이 머리 오른쪽 위에 뜨고, 동그라미 셋이 대각선으로 머리를 향해 작아진다.
         가끔만 뜬다: 30초마다 6초 보였다가 천천히 사라짐 */
      .bubble.think { display:block; padding:8px 16px 9px; border:none; border-radius:16px;
                      bottom:${SIZE + 30}px; transform-origin:30% 100%; color:#243556; background:#ffffff;
                      box-shadow:0 0 0 1px #e4e9f3, 0 6px 18px rgba(23, 34, 56,.10);
                      animation: ok87-think-cycle 30s ease-in-out infinite; }
      .bubble.think::after, .bubble.think::before { content:none; }
      .bubble.think .tx { display:flex; flex-direction:column; line-height:1.3; }
      .bubble.think .tx b { font-weight:600; font-size:13px; letter-spacing:-.2px; }
      .bubble.think .dot { position:absolute; border-radius:50%; background:#ffffff;
                           box-shadow:0 0 0 1px #e4e9f3; }
      /* 동그라미: 12 → 9 → 6px, 촘촘하게 머리 쪽으로 비스듬히 내려간다 (말풍선과 머리 사이가 가깝게) */
      .bubble.think .d1 { width:12px; height:12px; left:34%;              bottom:-15px; }
      .bubble.think .d2 { width:9px;  height:9px;  left:calc(34% - 9px);  bottom:-25px; }
      .bubble.think .d3 { width:6px;  height:6px;  left:calc(34% - 16px); bottom:-33px; }
      @keyframes ok87-think-cycle {
        0%   { opacity:0; visibility:hidden;  transform: translateX(-12%) translateY(8px) scale(.92); }
        3%   { opacity:1; visibility:visible; transform: translateX(-12%) translateY(0) scale(1); }
        12%  { transform: translateX(-12%) translateY(-2px) scale(1); }
        20%  { opacity:1; visibility:visible; transform: translateX(-12%) translateY(0) scale(1); }
        23%  { opacity:0; visibility:hidden;  transform: translateX(-12%) translateY(-4px) scale(.96); }
        100% { opacity:0; visibility:hidden;  transform: translateX(-12%) translateY(8px) scale(.92); }
      }
      .badge { position:absolute; top:-6px; right:-6px; font-size:26px; pointer-events:none; }
      .badge[hidden], .food[hidden] { display:none; }
      .food { position:absolute; top:-10px; left:-10px; font-size:18px; cursor:pointer; background:#ffffff;
              border:1px solid #e4e9f3; border-radius:50% 50% 50% 8px; width:34px; height:34px; display:flex;
              align-items:center; justify-content:center; box-shadow:0 1px 2px rgba(23, 34, 56,.08), 0 4px 12px rgba(23, 34, 56,.10); }
      @keyframes ok87-bob { 50% { transform: translateY(-4px); } }
    </style>
    <div class="bubble" hidden></div>
    <div class="sprite"></div>
    <div class="badge" hidden></div>
    <div class="food" hidden></div>`;
  const sprite = root.querySelector('.sprite');
  const bubble = root.querySelector('.bubble');
  const badge = root.querySelector('.badge');
  const food = root.querySelector('.food');
  document.documentElement.appendChild(host);

  // ---- 바닥에 놓인 간식 (어항 밥 주기처럼). 시메지보다 한 층 아래, 클릭은 페이지로 통과 ----
  const snackHost = document.createElement('div');
  snackHost.id = 'ok87-snack-host';
  snackHost.style.cssText = 'all:initial; position:fixed; left:0; bottom:0; width:0; height:0; z-index:2147483645; pointer-events:none;';
  const snackRoot = snackHost.attachShadow({ mode: 'closed' });
  snackRoot.innerHTML = `
    <style>
      .snack { position:absolute; bottom:0; width:30px; margin-left:-15px; text-align:center; font-size:26px; line-height:30px;
               filter: drop-shadow(0 2px 2px rgba(23, 34, 56,.25)); transition-property: bottom; transition-timing-function: cubic-bezier(.5,0,1,1); }
      .snack.landed { animation: ok87-land .35s ease-out; }
      @keyframes ok87-land { 30% { transform: scale(1.25, .8); } 60% { transform: translateY(-6px); } }
    </style>`;
  document.documentElement.appendChild(snackHost);
  // 오른쪽 아래 창 알림 (크롬 시스템 알림 대신 OK87 알림창으로 보인다)
  const noticeHost = document.createElement('div');
  noticeHost.id = 'ok87-notice-host';
  noticeHost.style.cssText = 'all:initial; position:fixed; right:18px; bottom:18px; width:276px; max-width:calc(100vw - 36px); z-index:2147483646;';
  const noticeRoot = noticeHost.attachShadow({ mode: 'closed' });
  noticeRoot.innerHTML = `
    <style>
      .notice { display:flex; align-items:center; gap:10px; padding:10px 10px 10px 12px;
                border:1px solid #d6deec; border-radius:12px; background:#ffffff; color:#172238;
                box-shadow:0 10px 28px rgba(23,34,56,.18);
                font:12.5px/1.45 "Pretendard Variable", Pretendard, -apple-system, system-ui, "Malgun Gothic", sans-serif;
                animation:ok87-notice-in .14s ease-out; }
      .notice[hidden]{display:none}
      .copy{min-width:0;flex:1}
      b,span{display:block}
      b{font-size:12.5px;font-weight:650}
      span{margin-top:2px;color:#5a73a6;font-size:12px}
      button{flex:none;border:0;border-radius:6px;padding:6px 8px;background:#3b5287;color:#ffffff;font-size:12px;font-weight:600;cursor:pointer}
      button[hidden]{display:none}
      @keyframes ok87-notice-in{from{opacity:0;transform:translateY(8px)}}
    </style>
    <div class="notice" hidden>
      <div class="copy"><b></b><span></span></div>
      <button type="button" hidden></button>
    </div>`;
  document.documentElement.appendChild(noticeHost);
  const notice = noticeRoot.querySelector('.notice');
  let noticeTimer = 0;
  async function updateNotice() {
    const { ok87Toast, panelOpen } = await chrome.storage.local.get(['ok87Toast', 'panelOpen']);
    if (panelOpen || !ok87Toast) { notice.hidden = true; return; }
    notice.querySelector('b').textContent = ok87Toast.title || '[알림]';
    notice.querySelector('span').textContent = ok87Toast.message || '';
    const button = notice.querySelector('button');
    if (ok87Toast.button) {
      button.hidden = false;
      button.textContent = ok87Toast.button.label;
      button.onclick = async () => {
        await chrome.runtime.sendMessage({ type: 'CHOICE', action: ok87Toast.button.action }).catch(() => {});
        notice.hidden = true;
      };
    } else {
      button.hidden = true;
      button.onclick = null;
    }
    notice.hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { notice.hidden = true; }, 7000);
  }
  // 확장을 새로고침하거나 끄면 이 페이지의 시메지·밥은 연결이 끊긴다 → 화면에서 바로 치운다
  const orphanCheck = setInterval(() => {
    if (chrome.runtime?.id) return;
    clearInterval(orphanCheck);
    host.remove();
    snackHost.remove();
  }, 2000);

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
  const frameEls = new Map(); // 그림 주소 → 겹쳐 둔 <img>
  for (const [name, cfg] of Object.entries(SHIMEJI.states)) {
    if (cfg.frames) {
      const frames = [];
      for (const [file, ms] of cfg.frames) {
        const img = await loadImage(file);
        if (img) frames.push({ url: img.src, ms });
        if (img && !frameEls.has(img.src)) {
          const el = document.createElement('img');
          el.className = 'fr';
          el.alt = '';
          el.src = img.src;
          const fy = SHIMEJI.footY?.[file]; // 발바닥 높이 맞추기 (config/images.js)
          if (fy) el.style.transform = `translateY(${(fy * SIZE).toFixed(1)}px)`;
          await el.decode().catch(() => {});
          sprite.appendChild(el);
          frameEls.set(img.src, el);
        }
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
  let mode = 'idle';    // idle, walk, sit, drag, fall
  let modeUntil = 0;    // 이 시각까지 현재 상태 유지 (idle/walk)
  let lastTime = 0;
  let listening = false; // 읽어 주기 중이면 앉아서 듣기
  let studying = false; // 포모도로 집중 중이면 같이 공부 (돌아다니지 않음)
  let cmd = { mode: 'free', hiddenUntil: 0 }; // 명령 버튼(fab.js)으로 받은 명령
  let mouse = null;     // 마우스에 매달리기: 마지막 커서 위치
  let eatUntil = 0;     // 이 시각까지 밥 먹는 중
  let drops = [];       // 화면에 놓인 간식 [{ id, x, y, at, emoji }] (x, y는 화면 비율)
  let hungry = false;   // 배고프면 놓인 간식을 먹으러 간다 (수치는 안 보여 줌)
  let eating = false;   // 먹겠다고 서비스 워커에 묻는 중
  let dizzyUntil = 0;   // 이 시각까지 어지러운 얼굴 (들린 채로 마구 흔들렸을 때)
  // 매달리기 흔들림(진자): 각도(도), 각속도, 포인터 가로 속도(부드럽게), 잡는 순간 튀지 않게 남은 거리
  const swing = { a: 0, v: 0, vx: 0, px: null, catchX: 0, catchY: 0 };
  let grabPt = null; // 잡고 있는 포인터 위치 { x, y } (화면 좌표)
  const shake = { x: null, dir: 0, turns: [] }; // 흔들기 감지: 마지막 꺾인 지점, 가던 방향, 꺾인 시각들

  // 들고 있는 동안 좌우로 빠르게 여러 번 방향이 바뀌면 흔든 것으로 본다
  function trackShake(px) {
    const now = performance.now();
    if (shake.x === null) { shake.x = px; return; }
    const d = px - shake.x;
    if (Math.abs(d) < SHIMEJI_SHAKE_MIN_PX) return;
    const nd = Math.sign(d);
    if (shake.dir && nd !== shake.dir) shake.turns.push(now);
    shake.dir = nd;
    shake.x = px;
    shake.turns = shake.turns.filter((t) => now - t < SHIMEJI_SHAKE_WINDOW_MS);
    if (shake.turns.length >= SHIMEJI_SHAKE_TURNS) dizzyUntil = now + SHIMEJI_DIZZY_MS;
  }

  function pickNextMode(now) {
    // 걷기 그림이 없으면 계속 서 있기
    const canWalk = !hasImages || states.walk;
    // 가끔 앉아서 쉰다 (앉은 그림이 있을 때만, 앉았다가는 일어서기)
    if (states.sit && mode !== 'sit' && Math.random() < SHIMEJI_SIT_CHANCE) {
      mode = 'sit';
      modeUntil = now + SHIMEJI_SIT_MS[0] + Math.random() * (SHIMEJI_SIT_MS[1] - SHIMEJI_SIT_MS[0]);
      return;
    }
    mode = canWalk && Math.random() < 0.5 ? 'walk' : 'idle';
    if (mode === 'walk' && Math.random() < 0.5) dir *= -1;
    modeUntil = now + 2000 + Math.random() * 4000;
  }

  // 전용 그림이 없는 상태(공부, 밥 먹기)는 서 있는 그림 + 이모지 배지로 보여 준다
  let lastBadge = null;
  function updateBadge() {
    const cfg = SHIMEJI.states[mode];
    const emoji = cfg?.emoji && !states[mode] ? cfg.emoji : '';
    if (emoji === lastBadge) return; // 바뀔 때만 화면을 건드린다
    lastBadge = emoji;
    badge.hidden = !emoji;
    badge.textContent = emoji;
  }
  let lastBg = ''; let lastPos = '';
  let shownEl = null;
  function showFrame(url) {
    const el = frameEls.get(url);
    if (!el || el === shownEl) return;
    el.classList.add('on');
    shownEl?.classList.remove('on');
    shownEl = el;
  }
  function setSprite(bg, pos) {
    if (bg !== lastBg) { sprite.style.backgroundImage = bg; lastBg = bg; }
    if (pos !== lastPos) { sprite.style.backgroundPosition = pos; lastPos = pos; }
  }

  function drawFrame(now) {
    updateBadge();
    if (!hasImages) return;
    // 들렸거나 떨어지는 중에 흔들렸으면 어지러운 그림 (그림이 없으면 평소 그림)
    const key = (mode === 'drag' || mode === 'fall') && now < dizzyUntil && states.dizzy ? 'dizzy' : mode;
    const st = states[key] || states.idle || Object.values(states)[0];
    if (st.frames) {
      // 지금 시각이 몇 번째 프레임에 해당하는지 찾기
      let t = now % st.total;
      let frame = st.frames[0];
      for (const f of st.frames) {
        if (t < f.ms) { frame = f; break; }
        t -= f.ms;
      }
      showFrame(frame.url);
    } else {
      const i = Math.floor(now / st.ms) % st.count;
      setSprite(`url("${st.sheet}")`, `${-i * SIZE}px 0`);
    }
  }

  // 화면에 안 보일 때(패널 열림·숨기기·꺼짐)는 움직임 계산을 멈춘다
  let running = false;
  // 잡힌 지점(그림 속 코트 등 윗부분)이 상자 안 어디인지(px). 그림이 뒤집히면 x도 반대로
  function grabOffset() {
    const g = SHIMEJI.grab || { x: 0.5, y: 0.16 };
    const flipped = (dir === 1) !== (SHIMEJI.facing !== 'left');
    return { gx: (flipped ? 1 - g.x : g.x) * SIZE, gy: g.y * SIZE };
  }
  // 포인터 (px, py)에 잡힌 지점이 딱 붙도록 x, y를 맞춘다
  function hangAt(px, py, dt) {
    const { gx, gy } = grabOffset();
    // 잡는 순간 몸이 포인터 쪽으로 '톡' 끌려오게: 남은 거리를 빠르게 줄인다
    const k = Math.exp(-dt * 22);
    swing.catchX *= k; swing.catchY *= k;
    x = px - gx + swing.catchX;
    y = Math.max(window.innerHeight - (py - gy) - SIZE + swing.catchY, 0);
    host.style.transformOrigin = `${gx.toFixed(1)}px ${gy.toFixed(1)}px`;
  }
  // 진자 흔들림: 끄는 방향 반대로 몸이 기울었다가 출렁이며 돌아오고, 가만히 들고 있으면 살랑살랑
  function updateSwing(px, dt, now, hanging) {
    if (dt <= 0) return;
    if (hanging && px !== null) {
      const raw = swing.px === null ? 0 : (px - swing.px) / dt;
      swing.vx += (raw - swing.vx) * Math.min(1, dt * 12);
      swing.px = px;
    } else { swing.vx *= Math.exp(-dt * 8); swing.px = null; }
    const lean = Math.max(-28, Math.min(28, swing.vx * 0.035)); // 오른쪽으로 끌면 다리가 왼쪽으로 처진다(+각도)
    const idle = hanging ? Math.sin(now / 520) * 2.6 + Math.sin(now / 1370) * 1.2 : 0;
    const target = hanging ? lean + idle : 0;
    swing.v += ((target - swing.a) * 70 - swing.v * (hanging ? 5.5 : 9)) * dt; // 덜 감쇠된 스프링 = 출렁임
    swing.a += swing.v * dt;
    if (!hanging && Math.abs(swing.a) < 0.05 && Math.abs(swing.v) < 0.05) { swing.a = 0; swing.v = 0; }
  }

  function startLoop() {
    if (running || host.style.display === 'none') return;
    running = true;
    lastTime = 0;
    requestAnimationFrame(tick);
  }
  let lastTransform = ''; let lastFlip = null; let lastPE = null;
  // 그리는 빈도: 들거나 매달리거나 떨어질 때만 매 프레임, 걸을 땐 30fps, 서 있을 땐 10fps (CPU·배터리 절약)
  function minGap() {
    if (press || cmd.mode === 'follow' || mode === 'drag' || mode === 'fall') return 0;
    return mode === 'walk' || (hungry && drops.length) ? 32 : 100;
  }
  function tick(now) {
    if (host.style.display === 'none') { running = false; return; }
    if (lastTime && now - lastTime < minGap()) { requestAnimationFrame(tick); return; }
    const dt = lastTime ? Math.min((now - lastTime) / 1000, 0.1) : 0;
    lastTime = now;
    const maxX = Math.max(0, window.innerWidth - SIZE);

    // 밥 먹기 > 공부 > 평소 순서로 상태를 정한다 (들기·떨어지기 중에는 그대로)
    const following = cmd.mode === 'follow' && !press;
    const pe = following ? 'none' : '';
    if (pe !== lastPE) { host.style.pointerEvents = pe; lastPE = pe; } // 매달려 있는 동안은 클릭이 페이지로 가게
    if (following) {
      // 마우스 커서에 매달리기: 머리가 커서 바로 아래에 오게
      mode = now < eatUntil ? 'eat' : 'drag';
      if (mouse) {
        // 잡힌 지점(코트 등)이 커서에 매달리게
        if (swing.px !== null && Math.abs(mouse.x - swing.px) > 2) {
          const nd = mouse.x > swing.px ? 1 : -1;
          if (nd !== dir) { const before = grabOffset().gx; dir = nd; swing.catchX += grabOffset().gx - before; } // 돌아설 때 휙 튀지 않게
        }
        updateSwing(mouse.x, dt, now, true);
        hangAt(mouse.x, mouse.y, dt);
      }
    } else if (mode !== 'drag' && mode !== 'fall') {
      if (now < eatUntil) mode = 'eat';
      else if (studying) mode = 'study';
      else if (listening) mode = 'listen';
      else if (mode === 'eat' || mode === 'study' || mode === 'listen') { mode = 'idle'; modeUntil = now + 1500; }
      else if (cmd.mode === 'stay') { mode = 'idle'; modeUntil = now + 1000; } // 가만히 있기
    } else if (mode === 'drag' && !press) {
      mode = 'fall'; vy = 0; // 매달리기를 그만두면 떨어진다
    }
    if (!following) {
      const held = mode === 'drag' && press?.dragging && grabPt;
      updateSwing(held ? grabPt.x : null, dt, now, Boolean(held));
      if (held) hangAt(grabPt.x, grabPt.y, dt);
    }

    // 배고프고 자유롭게 다니는 중이면 가장 가까운 간식으로 걸어가서 먹는다
    let chasing = false;
    if (hungry && drops.length && cmd.mode === 'free' && !studying && !eating && y === 0
        && (mode === 'idle' || mode === 'walk' || mode === 'sit')) {
      const center = x + SIZE / 2;
      let target = null;
      for (const d of drops) {
        if (Date.now() - d.at < 900) continue; // 아직 떨어지는 중
        const px = d.x * window.innerWidth;
        if (!target || Math.abs(px - center) < Math.abs(target.px - center)) target = { id: d.id, px };
      }
      if (target) {
        chasing = true;
        if (Math.abs(target.px - center) < 12) {
          mode = 'idle';
          eatDrop(target.id);
        } else {
          mode = 'walk';
          dir = target.px > center ? 1 : -1;
          x += dir * SPEED * 1.8 * dt; // 신나서 빨리 걷기
          x = Math.min(Math.max(x, 0), maxX);
        }
        modeUntil = now + 800;
      }
    }

    if (chasing) {
      // 위에서 움직였음
    } else if (mode === 'idle' || mode === 'walk' || mode === 'sit') {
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
        x = Math.min(Math.max(x, 0), maxX); // 매달린 채 화면 끝을 넘었으면 안으로
        vy = 0;
        mode = 'idle';
        modeUntil = now + 1500;
      }
    }

    // 앉은 그림은 발끝이 엉덩이보다 아래라 그대로 두면 떠 보인다 → 바닥에 있을 때만 sinkY(크기 비율)만큼 내린다
    const sink = y === 0 && states[mode] ? (SHIMEJI.states[mode]?.sinkY || 0) * SIZE : 0;
    const rot = Math.abs(swing.a) > 0.05 ? ` rotate(${swing.a.toFixed(2)}deg)` : '';
    const tf = `translate(${x.toFixed(1)}px, ${(sink - y).toFixed(1)}px)${rot}`;
    if (tf !== lastTransform) { host.style.transform = tf; lastTransform = tf; }
    // 그림이 보는 방향과 가는 방향이 다르면 좌우 반전
    const flip = (dir === 1) !== (SHIMEJI.facing !== 'left');
    if (flip !== lastFlip) { sprite.classList.toggle('flip', flip); lastFlip = flip; }
    drawFrame(now);
    requestAnimationFrame(tick);
  }

  // ---- 마우스로 들기 / 클릭 ----
  let press = null; // 누른 순간 정보

  host.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    press = { startX: e.clientX, startY: e.clientY, dragging: false };
    grabPt = null;
    shake.x = null; shake.dir = 0; shake.turns = [];
    host.setPointerCapture(e.pointerId);
  });

  host.addEventListener('pointermove', (e) => {
    if (!press) return;
    const moved = Math.hypot(e.clientX - press.startX, e.clientY - press.startY);
    if (!press.dragging && moved < DRAG_START) return;
    if (!press.dragging) {
      // 막 들어 올린 순간: 지금 자리에서 잡힌 지점까지 남은 거리를 기억해 두고 짧게 끌려오게
      press.dragging = true;
      mode = 'drag';
      const { gx, gy } = grabOffset();
      swing.catchX = x - (e.clientX - gx);
      swing.catchY = y - Math.max(window.innerHeight - (e.clientY - gy) - SIZE, 0);
      swing.px = null; swing.vx = 0;
    }
    trackShake(e.clientX);
    grabPt = { x: e.clientX, y: e.clientY }; // 실제 위치는 tick에서 잡힌 지점이 포인터에 붙도록 맞춘다
  });

  host.addEventListener('pointerup', () => {
    if (!press) return;
    if (press.dragging) {
      mode = 'fall';   // 놓으면 떨어진다 (흔들림은 떨어지며 잦아든다)
      vy = 0;
      grabPt = null;
    } else {
      // 거의 안 움직였으면 클릭 → 사이드패널 열기
      chrome.runtime.sendMessage({ type: 'OPEN_PANEL' }).catch(() => {});
    }
    press = null;
  });

  // ---- 캐릭터가 먼저 말 걸기 (말풍선). 누르면 패널이 열린다 ----
  let thinkHungry = false; // 많이 배고픈데 간식이 없음 → 생각 말풍선
  async function updateBubble() {
    const { pendingMessage } = await chrome.storage.local.get('pendingMessage');
    const hungerMsg = !pendingMessage?.text || pendingMessage.choices?.some((c) => c.action === 'pet:feed');
    const think = thinkHungry && hungerMsg; // 배고픈 생각: 생각 말풍선으로 떴다 사라졌다
    const text = pendingMessage?.short || pendingMessage?.text || (thinkHungry ? '배고프다…' : ''); // short: 패널이 닫혀 있을 때 온 AI 답의 한 줄 알림
    bubble.hidden = !text;
    if (think && text) {
      // 혼잣말 한 줄만
      bubble.innerHTML = '<span class="tx"><b></b></span><i class="dot d1"></i><i class="dot d2"></i><i class="dot d3"></i>';
      bubble.querySelector('b').textContent = '배고프다…';
    } else {
      bubble.textContent = text;
    }
    bubble.classList.toggle('think', think && Boolean(text));
    bubble.title = think ? '누르면 옆에 간식을 놓아 줘요' : '';
    // 직접 말 걸 때만 멈춰 선다 (배고픈 생각은 돌아다니면서 가끔 뜬다)
    if (text && !think && (mode === 'idle' || mode === 'walk')) {
      mode = 'idle'; // 말할 때는 멈춰 서기
      modeUntil = performance.now() + 5000;
    }
  }
  // ---- 밥: 많이 배고프면 머리 위에 💭가 뜨고, 누르면 옆에 간식을 놓아 준다 ----
  let tempBubbleTimer = null;
  function sayShort(text) {
    bubble.hidden = false;
    bubble.classList.remove('think');
    bubble.textContent = text;
    clearTimeout(tempBubbleTimer);
    tempBubbleTimer = setTimeout(updateBubble, 3000);
  }
  async function updateFood() {
    const { pet } = await chrome.storage.local.get('pet');
    const h = pet ? hungerOf(pet) : 0;
    hungry = h >= PET_EAT_HUNGER;
    // 많이 배고픈데 놓인 간식이 없으면 말풍선이 생각 말풍선(동그라미 꼬리)으로 바뀐다
    const next = h >= PET_HUNGRY_ALERT && drops.length === 0;
    if (next !== thinkHungry) { thinkHungry = next; updateBubble(); }
  }
  async function dropSnackNearMe() {
    // 시메지 바로 옆 바닥에 간식 하나 놓기
    const side = x + SIZE / 2 + dir * (SIZE * 0.8);
    const res = await chrome.runtime.sendMessage({
      type: 'SNACK_DROP', x: Math.min(Math.max(side / window.innerWidth, 0.02), 0.98), y: 0.6
    }).catch(() => null);
    if (res?.ok) sayShort(res.reply);
  }

  // ---- 놓인 간식 그리기 ----
  const snackEls = new Map(); // id → 요소
  async function updateDrops() {
    const { snackDrops } = await chrome.storage.local.get('snackDrops');
    drops = Array.isArray(snackDrops) ? snackDrops : [];
    const ids = new Set(drops.map((d) => d.id));
    for (const [id, el] of snackEls) if (!ids.has(id)) { el.remove(); snackEls.delete(id); }
    for (const d of drops) {
      let el = snackEls.get(d.id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'snack';
        el.textContent = d.emoji || '🍙';
        snackRoot.appendChild(el);
        snackEls.set(d.id, el);
        const age = Date.now() - d.at;
        if (age < 900) {
          // 방금 놓은 간식은 누른 자리에서 바닥으로 떨어진다
          const from = Math.max(0, (1 - d.y) * window.innerHeight - 30);
          const ms = Math.round(Math.min(900, 250 + Math.sqrt(from) * 18));
          el.style.bottom = `${from}px`;
          el.getBoundingClientRect(); // 시작 위치를 먼저 그리게
          el.style.transitionDuration = `${ms}ms`;
          el.style.bottom = '0px';
          setTimeout(() => el.classList.add('landed'), ms);
        }
      }
      el.style.left = `${d.x * window.innerWidth}px`;
    }
    updateFood().catch(() => {});
  }
  window.addEventListener('resize', () => updateDrops().catch(() => {}));

  async function eatDrop(id) {
    eating = true;
    const res = await chrome.runtime.sendMessage({ type: 'SNACK_EAT', id }).catch(() => null);
    if (res?.result === 'ate') {
      eatUntil = performance.now() + 2500;
      sayShort(res.reply);
    } else if (res?.result === 'full') {
      hungry = false;
    }
    setTimeout(() => { eating = false; }, res?.result === 'ate' ? 2500 : 300);
  }
  // 시간이 지나면 배고파지므로 1분마다 확인. 안 보이는 탭에서는 쉬고, 다시 보이면 바로 확인한다.
  setInterval(() => { if (!document.hidden) updateFood().catch(() => {}); }, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) updateFood().catch(() => {}); });

  // ---- 명령 버튼에서 온 명령 (매달리기, 가만히 있기, 잠깐 숨기기) ----
  let hideTimer = null;
  async function updateCmd() {
    const { shimejiCmd } = await chrome.storage.local.get('shimejiCmd');
    cmd = { mode: 'free', hiddenUntil: 0, ...(shimejiCmd || {}) };
    clearTimeout(hideTimer);
    if (cmd.hiddenUntil > Date.now()) hideTimer = setTimeout(updateVisibility, cmd.hiddenUntil - Date.now() + 500);
    updateVisibility();
  }
  document.addEventListener('mousemove', (e) => {
    mouse = { x: e.clientX, y: e.clientY };
    if (cmd.mode === 'follow' && !press) trackShake(e.clientX); // 커서에 매달려 있을 때 흔들어도 어지러워한다
  }, { passive: true });
  document.addEventListener('keydown', async (e) => {
    if (e.key !== 'Escape' || cmd.mode !== 'follow') return;
    await chrome.storage.local.set({ shimejiCmd: { ...cmd, mode: 'free' } });
  });

  // ---- 포모도로 집중 중이면 같이 공부 ----
  async function updateStudy() {
    const { pomodoro } = await chrome.storage.local.get('pomodoro');
    const was = studying;
    studying = pomodoro?.phase === 'work' && pomodoro.endsAt > Date.now();
    if (studying && !was && started) sayShort(FOCUS_LINES.start);
  }
  let started = false; // 페이지를 막 열었을 때는 인사하지 않기
  // ---- 읽어 주기(content/readaloud.js) 중이면 앉아서 같이 듣는다 ----
  document.addEventListener('ok87-tts', (e) => {
    const on = Boolean(e.detail?.on);
    if (on && !listening) sayShort('낭독 시작. 조용히 듣겠습니다.');
    listening = on;
  });

  bubble.addEventListener('pointerdown', (e) => e.stopPropagation());
  bubble.addEventListener('click', (e) => {
    e.stopPropagation();
    if (bubble.classList.contains('think')) { dropSnackNearMe(); return; } // 배고픈 생각 말풍선: 누르면 간식
    chrome.runtime.sendMessage({ type: 'OPEN_PANEL' }).catch(() => {});
  });

  // ---- 보이기/숨기기: 패널이 열려 있거나 설정에서 끄면 숨김 ----
  async function updateVisibility() {
    const { settings, panelOpen } = await chrome.storage.local.get(['settings', 'panelOpen']);
    const enabled = settings?.shimejiEnabled !== false;
    const resting = cmd.hiddenUntil > Date.now(); // "잠깐 숨기기" 중
    const shown = enabled && !panelOpen && !resting;
    host.style.display = shown && !document.fullscreenElement ? '' : 'none';
    snackHost.style.display = shown ? '' : 'none'; // 시메지를 끄거나 숨기면 화면에 놓인 밥도 같이 숨긴다
    startLoop(); // 다시 보이면 움직임 다시 시작
  }
  document.addEventListener('fullscreenchange', () => updateVisibility());
  chrome.storage.onChanged.addListener((changes) => {
    if (changes.settings || changes.panelOpen) updateVisibility();
    if (changes.ok87Toast || changes.panelOpen) updateNotice().catch(() => {});
    if (changes.pendingMessage) updateBubble();
    if (changes.pet) updateFood().catch(() => {});
    if (changes.snackDrops) updateDrops().catch(() => {});
    if (changes.pomodoro) updateStudy().catch(() => {});
    if (changes.shimejiCmd) updateCmd().catch(() => {});
  });
  updateVisibility();
  updateNotice().catch(() => {});
  updateBubble();
  updateDrops().catch(() => {});
  updateCmd().catch(() => {});
  updateStudy().then(() => { started = true; }).catch(() => {});
})().catch((err) => {
  // 확장을 새로고침·재설치하면 열려 있던 탭의 옛 스크립트가 끊긴다. 이때는 조용히 멈춘다(새로고침하면 새 스크립트가 뜬다)
  if (/Extension context invalidated/i.test(String(err && err.message || err))) return;
  console.warn('[Ok87] 시메지 오류:', err);
});
