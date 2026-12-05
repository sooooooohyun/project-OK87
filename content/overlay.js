// 사이트 사용 시간을 다 쓰면 페이지를 검은 화면으로 덮는다.
// 하단의 작은 "해제" 버튼으로 오늘 하루 풀 수 있다 (횟수 제한 없음).
// 페이지 요약용: 서비스 워커가 요청하면 페이지 글자를 돌려준다 (사용자가 동의하고 버튼을 눌렀을 때만 요청됨)
if (window.top === window) {
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg?.type !== 'GET_PAGE_TEXT') return;
    const main = document.querySelector('article, main') || document.body;
    sendResponse({ text: (main?.innerText || '').replace(/\s+\n/g, '\n').slice(0, 20000) });
  });
}

(async () => {
  if (window.top !== window) return; // iframe 안에서는 안 함

  const store = await import(chrome.runtime.getURL('modules/limiter/store.js'));
  const { todayStr } = await import(chrome.runtime.getURL('modules/date-utils.js'));
  const { FOCUS_BLOCK_SITES, FOCUS_PAUSE_MINUTES } = await import(chrome.runtime.getURL('config/defaults.js'));
  const { FOCUS_LINES } = await import(chrome.runtime.getURL('config/fallback-lines.js'));
  const host = location.hostname.replace(/^www\./, '');

  let overlay = null;

  function show(limit) {
    if (overlay) return;
    overlay = document.createElement('div');
    overlay.id = 'ok87-overlay-host';
    const root = overlay.attachShadow({ mode: 'closed' });
    root.innerHTML = `
      <style>
        .wrap { position: fixed; inset: 0; z-index: 2147483647; background: rgba(0,0,0,0.96);
                display: flex; flex-direction: column; align-items: center; justify-content: center;
                color: #fff; font-family: system-ui, sans-serif; text-align: center; }
        .face { font-size: 80px; }
        .say { font-size: 28px; font-weight: bold; margin: 16px 0 8px; }
        .info { font-size: 15px; color: #bbb; }
        .release { position: absolute; bottom: 16px; font-size: 11px; color: #777;
                   background: none; border: 1px solid #444; border-radius: 4px; padding: 2px 8px; cursor: pointer; }
        .release:hover { color: #aaa; }
      </style>
      <div class="wrap">
        <div class="face">🤖</div>
        <div class="say">일하자!</div>
        <div class="info"></div>
        <button class="release">오늘만 해제</button>
      </div>`;
    root.querySelector('.info').textContent =
      `오늘 ${limit.site} 시간(${store.todayLimit(limit)}분)을 다 썼어요.`;
    root.querySelector('.release').onclick = async () => {
      const released = await store.loadReleased();
      released[limit.site] = todayStr();
      await chrome.storage.local.set({ released });
    };
    document.documentElement.appendChild(overlay);
    // 영상·소리 멈추기
    document.querySelectorAll('video, audio').forEach((m) => { try { m.pause(); } catch {} });
  }

  function hide() {
    overlay?.remove();
    overlay = null;
  }

  // 덮여 있는 동안에는 영상이 다시 재생돼도 멈춘다 (유튜브 자동 재생 등)
  document.addEventListener('play', (e) => {
    if ((overlay || focusBox) && e.target instanceof HTMLMediaElement) e.target.pause();
  }, true);

  // ---- 집중 모드: 포모도로 집중 시간에는 딴짓 사이트를 덮는다 ----
  let focusBox = null;
  let focusTimer = null;

  function showFocus(pomodoro) {
    if (!focusBox) {
      focusBox = document.createElement('div');
      focusBox.id = 'ok87-focus-host';
      const root = focusBox.attachShadow({ mode: 'closed' });
      root.innerHTML = `
        <style>
          .wrap { position: fixed; inset: 0; z-index: 2147483647; background: rgba(20,30,50,0.97);
                  display: flex; flex-direction: column; align-items: center; justify-content: center;
                  color: #fff; font-family: system-ui, sans-serif; text-align: center; }
          .face { font-size: 80px; }
          .say { font-size: 26px; font-weight: bold; margin: 16px 0 8px; }
          .info { font-size: 15px; color: #bcd; }
          .pause { position: absolute; bottom: 16px; font-size: 11px; color: #789;
                   background: none; border: 1px solid #456; border-radius: 4px; padding: 2px 8px; cursor: pointer; }
          .pause:hover { color: #abc; }
        </style>
        <div class="wrap">
          <div class="face">📖🤖</div>
          <div class="say"></div>
          <div class="info"></div>
          <button class="pause">${FOCUS_PAUSE_MINUTES}분만 풀기</button>
        </div>`;
      root.querySelector('.say').textContent = FOCUS_LINES.block;
      root.querySelector('.pause').onclick = () =>
        chrome.storage.local.set({ focusPause: { until: Date.now() + FOCUS_PAUSE_MINUTES * 60000 } });
      focusBox.info = root.querySelector('.info');
      document.documentElement.appendChild(focusBox);
      document.querySelectorAll('video, audio').forEach((m) => { try { m.pause(); } catch {} });
    }
    const left = Math.max(1, Math.ceil((pomodoro.endsAt - Date.now()) / 60000));
    focusBox.info.textContent = `${pomodoro.task ? `"${pomodoro.task}" ` : ''}집중 시간이 ${left}분 남았어요.`;
  }

  function hideFocus() {
    focusBox?.remove();
    focusBox = null;
  }

  async function checkFocus() {
    clearTimeout(focusTimer);
    const { pomodoro, settings, focusPause } = await chrome.storage.local.get(['pomodoro', 'settings', 'focusPause']);
    const on = settings?.focusBlock !== false && settings?.modules?.pomodoro !== false;
    const working = pomodoro?.phase === 'work' && pomodoro.endsAt > Date.now();
    const paused = focusPause?.until > Date.now();
    if (on && working && !paused && FOCUS_BLOCK_SITES.some((s) => store.matchSite(host, s))) {
      showFocus(pomodoro);
      focusTimer = setTimeout(() => checkFocus().catch(() => {}), 30000); // 남은 시간 표시 갱신
    } else {
      hideFocus();
      // 잠깐 풀기가 끝나면 다시 덮기
      if (on && working && paused) focusTimer = setTimeout(() => checkFocus().catch(() => {}), focusPause.until - Date.now() + 500);
    }
  }

  async function check() {
    const [limits, usage, released] = await Promise.all([
      store.loadLimits(), store.loadUsage(), store.loadReleased()
    ]);
    const limit = store.blockedLimit(host, { limits, usage, released });
    if (limit) show(limit);
    else hide();
  }

  chrome.storage.onChanged.addListener((changes) => {
    if (changes.usage || changes.limits || changes.released) check().catch(() => {});
    if (changes.pomodoro || changes.settings || changes.focusPause) checkFocus().catch(() => {});
  });
  checkFocus().catch(() => {});
  check();
})().catch((err) => console.warn('[Ok87] 오버레이 오류:', err));
