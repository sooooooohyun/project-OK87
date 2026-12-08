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
        .wrap { position: fixed; inset: 0; z-index: 2147483647; background: rgba(23, 34, 56,0.96);
                display: flex; flex-direction: column; align-items: center; justify-content: center;
                color: #ffffff; font-family: "Pretendard Variable", Pretendard, -apple-system, system-ui, "Malgun Gothic", sans-serif; letter-spacing: -.01em; text-align: center; }
        .face { line-height: 0; }
        .say { font-size: 24px; font-weight: 600; margin: 16px 0 8px; }
        .info { font-size: 15px; color: #a3b3d2; }
        .release { position: absolute; bottom: 16px; font-size: 11px; color: #5a73a6;
                   background: none; border: 1px solid #2f4470; border-radius: 4px; padding: 2px 8px; cursor: pointer; }
        .release:hover { color: #a3b3d2; }
      </style>
      <div class="wrap">
        <div class="face"><svg viewBox="0 0 24 24" width="72" height="72" fill="none" stroke="#a3b3d2" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><rect x="4.5" y="7.5" width="15" height="11" rx="3"/><path d="M12 7.5V4.5M9.5 12.5v1M14.5 12.5v1M2.5 12v2.5M21.5 12v2.5"/></svg></div>
        <div class="say">……</div>
        <div class="info"></div>
        <button class="release">오늘만 해제</button>
      </div>`;
    root.querySelector('.info').textContent =
      `[경고] 허용 시간 초과. 금일 ${limit.site} 허용 ${store.todayLimit(limit)}분을 모두 사용했습니다.`;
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
          .wrap { position: fixed; inset: 0; z-index: 2147483647; background: rgba(23, 34, 56,0.97);
                  display: flex; flex-direction: column; align-items: center; justify-content: center;
                  color: #ffffff; font-family: "Pretendard Variable", Pretendard, -apple-system, system-ui, "Malgun Gothic", sans-serif; letter-spacing: -.01em; text-align: center; }
          .face { line-height: 0; }
          .say { font-size: 24px; font-weight: 600; margin: 16px 0 8px; }
          .info { font-size: 15px; color: #c5d0e5; }
          .pause { position: absolute; bottom: 16px; font-size: 11px; color: #7b90bb;
                   background: none; border: 1px solid #3b5287; border-radius: 4px; padding: 2px 8px; cursor: pointer; }
          .pause:hover { color: #a3b3d2; }
          .need { margin-top: 20px; height: 36px; padding: 0 16px; border-radius: 8px; border: 1px solid rgba(255,255,255,.3);
                  background: transparent; color: #ffffff; font: inherit; font-size: 13px; cursor: pointer; transition: background .15s, color .15s; }
          .need:hover { background: #ffffff; color: #2f4470; }
        </style>
        <div class="wrap">
          <div class="face"><svg viewBox="0 0 24 24" width="72" height="72" fill="none" stroke="#a3b3d2" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><rect x="4.5" y="7.5" width="15" height="11" rx="3"/><path d="M12 7.5V4.5M9.5 12.5v1M14.5 12.5v1M2.5 12v2.5M21.5 12v2.5"/></svg></div>
          <div class="say"></div>
          <div class="info"></div>
          <button class="need">업무에 필요한 사이트입니다 (이번 집중만 열기)</button>
          <button class="pause">${FOCUS_PAUSE_MINUTES}분만 풀기</button>
        </div>`;
      root.querySelector('.say').textContent = FOCUS_LINES.block;
      root.querySelector('.need').onclick = async () => {
        // 긴 글 집중 모드의 "다른 페이지 막기"면 이 사이트만 열어 둔다
        const { strictFocus } = await chrome.storage.local.get('strictFocus');
        if (focusBox?.strict && strictFocus) { await chrome.storage.local.set({ strictFocus: { ...strictFocus, allow: [...(strictFocus.allow || []), host] } }); return; }
        const r = await chrome.runtime.sendMessage({ type: 'FOCUS_ALLOW', host }).catch(() => null);
        if (r?.reply) root.querySelector('.info').textContent = r.reply;
      };
      root.querySelector('.pause').onclick = () =>
        chrome.storage.local.set({ focusPause: { until: Date.now() + FOCUS_PAUSE_MINUTES * 60000 } });
      focusBox.info = root.querySelector('.info');
      document.documentElement.appendChild(focusBox);
      document.querySelectorAll('video, audio').forEach((m) => { try { m.pause(); } catch {} });
    }
    const left = Math.max(1, Math.ceil((pomodoro.endsAt - Date.now()) / 60000));
    focusBox.info.textContent = `${pomodoro.task ? `"${pomodoro.task}" ` : ''}집중 모드 진행 중. 잔여 ${left}분.`;
  }

  function hideFocus() {
    focusBox?.remove();
    focusBox = null;
  }

  async function checkFocus() {
    clearTimeout(focusTimer);
    const { pomodoro, settings, focusPause, strictFocus, timer } = await chrome.storage.local.get(['pomodoro', 'settings', 'focusPause', 'strictFocus', 'timer']);
    const on = settings?.focusBlock !== false;
    const working = pomodoro?.phase === 'work' && pomodoro.endsAt > Date.now();
    const paused = focusPause?.until > Date.now();
    const allowed = (pomodoro?.allow || []).some((s) => store.matchSite(host, s)); // 이번 집중 동안만 열어 둔 사이트
    // 긴 글 집중 모드에서 "다른 웹페이지 막기"를 골랐으면: 딴짓 사이트만이 아니라 모든 웹페이지를 덮는다
    const strictRun = strictFocus?.until > Date.now() && (strictFocus.kind === 'timer' ? timer?.endsAt > Date.now() : working);
    const strict = strictRun && !paused && !(strictFocus.allow || []).some((s) => store.matchSite(host, s));
    if (strict || (on && working && !paused && !allowed && FOCUS_BLOCK_SITES.some((s) => store.matchSite(host, s)))) {
      if (focusBox && focusBox.strict !== strict) hideFocus();
      showFocus(strict ? { endsAt: strictFocus.kind === 'timer' ? timer.endsAt : pomodoro.endsAt, task: strictFocus.task } : pomodoro);
      focusBox.strict = strict;
      focusTimer = setTimeout(() => checkFocus().catch(() => {}), 30000); // 남은 시간 표시 갱신
    } else {
      hideFocus();
      // 잠깐 풀기가 끝나면 다시 덮기
      if ((on && working && paused) || (strictRun && paused)) focusTimer = setTimeout(() => checkFocus().catch(() => {}), focusPause.until - Date.now() + 500);
    }
  }

  let hasLimits = true; // 제한이 하나도 없으면 1분마다 오는 사용 시간 저장에 반응하지 않는다
  async function check() {
    const [limits, usage, released] = await Promise.all([
      store.loadLimits(), store.loadUsage(), store.loadReleased()
    ]);
    hasLimits = limits.length > 0;
    const limit = store.blockedLimit(host, { limits, usage, released });
    if (limit) show(limit);
    else hide();
  }

  chrome.storage.onChanged.addListener((changes) => {
    if (changes.limits || changes.released || (changes.usage && hasLimits)) check().catch(() => {});
    if (changes.pomodoro || changes.settings || changes.focusPause || changes.strictFocus || (changes.timer && !changes.timer.newValue)) checkFocus().catch(() => {});
  });
  checkFocus().catch(() => {});
  check();
})().catch((err) => console.warn('[Ok87] 오버레이 오류:', err));
