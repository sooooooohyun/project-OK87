// 집중 중 유튜브: 허용한 분류(기본 음악)의 영상만 보이게 한다.
// 켜고 끄는 건 content/overlay.js 가 정한다 (집중 예약·긴 글 집중·포모도로 중 유튜브가 열려 있을 때) → globalThis.__ok87YtGate.update({ endsAt }) / update(null)
//   영상(/watch): 분류를 확인해 허용 분류가 아니면 영상을 멈추고 남색 막을 덮는다 (뒤로 가기 · 이 채널 허용 · 잠깐 풀기)
//   홈·추천·쇼츠·채널: 통째로 가리고 가운데 검색창 + "유튜브 뮤직으로 가기"만
//   검색 결과·재생목록: 그대로 (고른 영상은 다시 판정)
//   music.youtube.com: 늘 그대로
// 분류 판정은 modules/limiter/yt-gate.js (테스트: ok87-tools/intent-test/ytgate-test.mjs)
(() => {
  if (window.top !== window) return;
  let G = null;            // yt-gate.js 모듈
  let pauseMin = 5;
  let active = null;       // { endsAt } 집중 중이면
  let gate = null;         // 저장된 ytGate
  let state = 'off';       // off | ok | pending | blocked | cover
  let curUrl = '';
  let curVid = '';
  let curMeta = null;
  const metas = new Map(); // videoId → meta
  let host = null; let ui = null;
  let askTimer = null; let fetchTimer = null; let tick = null;

  const ready = (async () => {
    G = await import(chrome.runtime.getURL('modules/limiter/yt-gate.js'));
    try { ({ FOCUS_PAUSE_MINUTES: pauseMin } = await import(chrome.runtime.getURL('config/defaults.js'))); } catch {}
    gate = G.normalizeGate((await chrome.storage.local.get('ytGate')).ytGate);
  })();

  chrome.storage.onChanged.addListener((ch) => {
    if (ch.ytGate && G) { gate = G.normalizeGate(ch.ytGate.newValue); evaluate(); }
  });

  // MAIN 세계(content/yt-meta.js)가 보내 주는 영상 정보
  window.addEventListener('message', (e) => {
    if (e.source !== window || e.data?.__ok87yt !== 'meta' || !e.data.meta?.videoId) return;
    const m = e.data.meta;
    metas.set(m.videoId, { videoId: String(m.videoId), category: String(m.category || ''), title: String(m.title || '').slice(0, 200),
      channel: String(m.channel || '').slice(0, 100), channelId: String(m.channelId || ''), keywords: String(m.keywords || '').slice(0, 400) });
    if (m.videoId === curVid && (state === 'pending' || state === 'blocked' || state === 'ok')) evaluate();
  });

  // "이 채널 허용"을 채팅으로 말했을 때 서비스 워커가 묻는다
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg?.type !== 'YT_GATE_INFO') return;
    const m = metas.get(curVid) || null;
    sendResponse({ videoId: curVid, channelId: m?.channelId || '', channel: m?.channel || '', title: m?.title || '' });
  });

  // 막혀 있거나 확인 중이면 재생을 바로 멈춘다 (자동 재생·단축키 포함)
  document.addEventListener('play', (e) => {
    if ((state === 'pending' || state === 'blocked' || state === 'cover') && e.target instanceof HTMLMediaElement) { try { e.target.pause(); } catch {} }
  }, true);
  const pauseAll = () => document.querySelectorAll('video, audio').forEach((m) => { try { m.pause(); } catch {} });

  // SPA 이동
  document.addEventListener('yt-navigate-start', () => { if (active) { const p = G?.ytPage(location.href); if (p === 'watch' || p === 'cover') pauseAll(); } });
  document.addEventListener('yt-navigate-finish', () => evaluate());
  window.addEventListener('popstate', () => evaluate());
  setInterval(() => { if (active && location.href !== curUrl) evaluate(); }, 800);

  function update(next) {
    active = next && next.endsAt > Date.now() ? { endsAt: next.endsAt } : null;
    ready.then(evaluate).catch(() => {});
  }
  globalThis.__ok87YtGate = { update };

  function evaluate() {
    if (!G) return;
    curUrl = location.href;
    if (!active || active.endsAt <= Date.now()) { setState('off'); return; }
    const page = G.ytPage(location.href);
    if (page === 'cover') { curVid = ''; setState('cover'); return; }
    if (page !== 'watch') { curVid = ''; setState('off'); return; }
    const vid = G.videoIdOf(location.href);
    if (vid !== curVid) { curVid = vid; curMeta = null; clearTimeout(askTimer); clearTimeout(fetchTimer); }
    const meta = metas.get(vid);
    if (!meta) {
      setState('pending');
      window.postMessage({ __ok87yt: 'ask' }, location.origin);
      clearTimeout(askTimer); askTimer = setTimeout(() => window.postMessage({ __ok87yt: 'ask' }, location.origin), 900);
      clearTimeout(fetchTimer); fetchTimer = setTimeout(() => fetchMeta(vid), 2500);
      return;
    }
    curMeta = meta;
    const r = G.judgeVideo(meta, gate);
    setState(r.ok ? 'ok' : 'blocked', r);
  }

  // MAIN 쪽에서 못 받았으면 페이지 HTML을 한 번 받아서 읽는다 (같은 주소라 권한 필요 없음)
  async function fetchMeta(vid) {
    if (metas.has(vid) || vid !== curVid) return;
    try {
      const html = await (await fetch(`/watch?v=${encodeURIComponent(vid)}`, { credentials: 'include' })).text();
      const m = G.metaFromHtml(html);
      if (m.videoId === vid) metas.set(vid, m);
    } catch {}
    if (vid !== curVid) return;
    if (metas.has(vid)) evaluate();
    else setState('blocked', { ok: false, why: 'unknown' });
  }

  function leftText() {
    const left = Math.max(1, Math.ceil((active.endsAt - Date.now()) / 60000));
    return left >= 60 ? `${Math.floor(left / 60)}시간${left % 60 ? ` ${left % 60}분` : ''}` : `${left}분`;
  }

  function setState(next, r) {
    const prev = state;
    state = next;
    clearInterval(tick); tick = null;
    relatedStyle(next === 'ok');
    if (next === 'off' || next === 'ok') {
      removeUI();
      // 확인하느라 멈췄던 영상은 허용으로 판정되면 다시 튼다
      if (next === 'ok' && prev === 'pending') document.querySelectorAll('video').forEach((v) => { if (v.paused && v.currentTime < 3) v.play().catch(() => {}); });
      return;
    }
    pauseAll();
    if (next === 'pending') { render('pending'); return; }
    render(next, r);
    tick = setInterval(() => { if (!active || active.endsAt <= Date.now()) { active = null; evaluate(); } else if (ui) ui.left.textContent = `남은 시간 ${leftText()}`; }, 30000);
    if (prev !== next) pauseAll();
  }

  // 허용된 영상을 보는 동안에도 옆 추천·끝 화면 추천은 숨긴다 (딴 길로 새지 않게)
  function relatedStyle(on) {
    let el = document.getElementById('ok87-ytgate-style');
    if (!on) { el?.remove(); return; }
    if (el) return;
    el = document.createElement('style');
    el.id = 'ok87-ytgate-style';
    el.textContent = `ytd-watch-next-secondary-results-renderer, #related, .ytp-endscreen-content, .ytp-ce-element, ytd-reel-shelf-renderer, ytd-rich-shelf-renderer[is-shorts] { display: none !important; }`;
    (document.head || document.documentElement).appendChild(el);
  }

  const ICON = {
    note: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/></svg>',
    book: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2 4h7a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H2zM22 4h-7a3 3 0 0 0-3 3v13a2 2 0 0 1 2-2h8z"/></svg>',
    lock: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
    search: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    back: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
    music: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M10 9l5 3-5 3z" fill="currentColor"/></svg>',
    clock: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>'
  };

  const CSS = `
    :host { all: initial; }
    .wrap { position: fixed; inset: 0; z-index: 2147483646; display: grid; place-items: center; padding: 24px;
      background: radial-gradient(1200px 700px at 50% 30%, rgba(59, 82, 135,.42), rgba(23, 34, 56,.8) 62%), rgba(23, 34, 56,.62);
      -webkit-backdrop-filter: blur(22px) saturate(140%); backdrop-filter: blur(22px) saturate(140%);
      font-family: "Pretendard Variable", Pretendard, -apple-system, system-ui, "Malgun Gothic", sans-serif; letter-spacing: -.01em; color: #ffffff;
      animation: fade .28s ease-out both; }
    .card { width: min(520px, 100%); text-align: center; padding: 36px 32px 26px; border-radius: 24px;
      background: linear-gradient(180deg, rgba(255,255,255,.10), rgba(255,255,255,.04)); border: 1px solid rgba(255,255,255,.14);
      box-shadow: 0 30px 80px rgba(23, 34, 56,.45), inset 0 1px 0 rgba(255,255,255,.12);
      animation: rise .42s cubic-bezier(.2,.8,.2,1) both; }
    .badge { width: 60px; height: 60px; margin: 0 auto 18px; border-radius: 18px; display: grid; place-items: center; color: #ffffff;
      background: linear-gradient(145deg, #5a73a6, #2f4470); box-shadow: 0 10px 26px rgba(23, 34, 56,.5), inset 0 1px 0 rgba(255,255,255,.25); }
    .eyebrow { font-size: 12px; font-weight: 600; color: #c5d0e5; letter-spacing: .08em; }
    h1 { margin: 6px 0 8px; font-size: 26px; line-height: 1.3; font-weight: 700; color: #ffffff; }
    .sub { margin: 0; font-size: 14px; line-height: 1.6; color: #c5d0e5; }
    .why { margin: 14px auto 0; max-width: 420px; padding: 10px 14px; border-radius: 12px; background: rgba(255,255,255,.06);
      font-size: 12.5px; line-height: 1.55; color: #a3b3d2; text-align: left; display: none; }
    .why b { color: #ffffff; font-weight: 600; }
    .chip { display: inline-flex; align-items: center; gap: 6px; margin-top: 16px; height: 28px; padding: 0 12px; border-radius: 999px;
      background: rgba(255,255,255,.08); border: 1px solid rgba(255,255,255,.12); font-size: 12px; color: #e4e9f3; }
    form { position: relative; margin: 22px auto 0; max-width: 420px; }
    form .ic { position: absolute; left: 16px; top: 50%; transform: translateY(-50%); color: #7b90bb; pointer-events: none; display: flex; }
    input { box-sizing: border-box; width: 100%; height: 48px; padding: 0 92px 0 44px; border-radius: 999px; border: 1px solid rgba(255,255,255,.18);
      background: rgba(255,255,255,.96); color: #172238; font: inherit; font-size: 15px; outline: none;
      transition: box-shadow .2s, border-color .2s; }
    input::placeholder { color: #7b90bb; }
    input:focus { border-color: #ffffff; box-shadow: 0 0 0 4px rgba(163, 179, 210,.35); }
    form button { position: absolute; right: 5px; top: 5px; height: 38px; padding: 0 16px; border-radius: 999px; border: 0;
      background: #3b5287; color: #ffffff; font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; transition: background .15s, transform .15s; }
    form button:hover { background: #2f4470; }
    form button:active { transform: scale(.97); }
    .row { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin-top: 18px; }
    .btn { display: inline-flex; align-items: center; gap: 6px; height: 40px; padding: 0 18px; border-radius: 12px; font: inherit; font-size: 13.5px; font-weight: 600;
      cursor: pointer; transition: background .15s, color .15s, transform .15s, box-shadow .15s; border: 1px solid transparent; }
    .btn:active { transform: scale(.97); }
    .primary { background: #ffffff; color: #2f4470; box-shadow: 0 6px 18px rgba(23, 34, 56,.25); }
    .primary:hover { background: #f0f3f9; }
    .ghost { background: transparent; color: #ffffff; border-color: rgba(255,255,255,.28); }
    .ghost:hover { background: rgba(255,255,255,.1); }
    .foot { margin-top: 20px; display: flex; justify-content: center; gap: 14px; }
    .link { background: none; border: 0; padding: 4px 2px; font: inherit; font-size: 12px; color: #7b90bb; cursor: pointer; border-bottom: 1px dashed rgba(123, 144, 187,.5); }
    .link:hover { color: #c5d0e5; }
    .spin { width: 28px; height: 28px; margin: 0 auto 14px; border-radius: 50%; border: 3px solid rgba(255,255,255,.18); border-top-color: #ffffff; animation: rot .8s linear infinite; }
    .pending .card { padding: 30px 28px; width: min(360px, 100%); }
    @keyframes fade { from { opacity: 0; } to { opacity: 1; } }
    @keyframes rise { from { opacity: 0; transform: translateY(14px) scale(.98); } to { opacity: 1; transform: none; } }
    @keyframes rot { to { transform: rotate(360deg); } }
    @media (prefers-reduced-motion: reduce) { .wrap, .card { animation: none; } .spin { animation-duration: 2s; } }
  `;

  function removeUI() {
    if (!host) return;
    host.remove(); host = null; ui = null;
    const el = document.getElementById('ok87-dark-style'); if (el && !document.getElementById('ok87-focus-host') && !document.getElementById('ok87-overlay-host')) el.disabled = false;
  }

  function render(kind, r) {
    const key = `${kind}|${curVid}|${JSON.stringify(gate)}|${r?.why || ''}`;
    if (host && ui?.key === key) { if (ui.left) ui.left.textContent = `남은 시간 ${leftText()}`; return; }
    removeUI();
    host = document.createElement('div');
    host.id = 'ok87-ytgate-host';
    const root = host.attachShadow({ mode: 'closed' });
    const g = gate || G.DEFAULT_GATE;
    const line = G.gateLine(g);
    const musicOk = g.mode === 'except' ? !g.kinds.includes('music') : g.kinds.includes('music');
    const onlyLecture = g.mode === 'only' && g.kinds.every((k) => k !== 'music');
    const icon = kind === 'blocked' ? ICON.lock : onlyLecture ? ICON.book : ICON.note;
    const placeholder = g.mode === 'only' ? `${G.kindsLabel(g.kinds)} 검색` : '유튜브 검색';
    if (kind === 'pending') {
      root.innerHTML = `<style>${CSS}</style><div class="wrap pending"><div class="card"><div class="spin"></div><p class="sub">허용된 영상인지 확인하고 있습니다.</p></div></div>`;
    } else {
      root.innerHTML = `<style>${CSS}</style>
        <div class="wrap" role="dialog" aria-modal="true" aria-labelledby="t">
          <div class="card">
            <div class="badge">${icon}</div>
            <div class="eyebrow">OK87 · FOCUS</div>
            <h1 id="t">집중 중입니다.</h1>
            <p class="sub"></p>
            <div class="why"></div>
            <form><span class="ic">${ICON.search}</span><input type="search" autocomplete="off" spellcheck="false"><button type="submit">검색</button></form>
            <div class="row"></div>
            <div class="chip">${ICON.clock}<span class="left"></span></div>
            <div class="foot"><button class="link pause" type="button">${pauseMin}분만 풀기</button></div>
          </div>
        </div>`;
      root.querySelector('.sub').textContent = line;
      root.querySelector('input').placeholder = placeholder;
      root.querySelector('form').onsubmit = (e) => {
        e.preventDefault();
        const q = root.querySelector('input').value.trim();
        if (q) location.href = `/results?search_query=${encodeURIComponent(q)}`;
      };
      const row = root.querySelector('.row');
      const btn = (cls, html, fn) => { const b = document.createElement('button'); b.type = 'button'; b.className = `btn ${cls}`; b.innerHTML = html; b.onclick = fn; row.appendChild(b); return b; };
      if (kind === 'blocked') {
        btn('primary', `${ICON.back}<span>뒤로 가기</span>`, () => { if (history.length > 1) history.back(); else location.href = '/results'; });
        const m = curMeta;
        if (m?.channelId) {
          const b = btn('ghost', '<span>이 채널 허용</span>', async () => {
            const cur = G.normalizeGate((await chrome.storage.local.get('ytGate')).ytGate);
            if (!cur.channels.some((c) => c.id === m.channelId)) cur.channels.push({ id: m.channelId, name: m.channel });
            await chrome.storage.local.set({ ytGate: cur });
          });
          b.title = `${m.channel} 채널은 앞으로 집중 중에도 열립니다`;
        }
        const why = root.querySelector('.why');
        if (r?.why === 'unknown') { why.textContent = '이 영상의 분류를 확인하지 못했습니다. 잠시 뒤 새로고침하거나 다른 영상을 고르십시오.'; why.style.display = 'block'; }
        else if (m) {
          const k = G.videoKind(m).kind;
          why.innerHTML = '<b></b><br><span></span>';
          why.querySelector('b').textContent = m.title || '이 영상';
          why.querySelector('span').textContent = `${m.channel ? `${m.channel} · ` : ''}${k ? `${G.YT_KINDS[k].label} 영상` : `분류: ${m.category || '알 수 없음'}`}`;
          why.style.display = 'block';
        }
      }
      if (musicOk) btn(kind === 'blocked' ? 'ghost' : 'primary', `${ICON.music}<span>유튜브 뮤직으로 가기</span>`, () => { location.href = 'https://music.youtube.com/'; });
      root.querySelector('.pause').onclick = () => chrome.storage.local.set({ focusPause: { until: Date.now() + pauseMin * 60000 } });
    }
    // 막 안에서 글을 칠 때 유튜브 단축키(k, j, /)가 먹지 않게
    for (const ev of ['keydown', 'keyup', 'keypress']) root.addEventListener(ev, (e) => e.stopPropagation());
    ui = { key, left: root.querySelector('.left') };
    if (ui.left) ui.left.textContent = `남은 시간 ${leftText()}`;
    document.documentElement.appendChild(host);
    const el = document.getElementById('ok87-dark-style'); if (el) el.disabled = true; // 페이지 다크 필터가 fixed 막을 밀어내지 않게
    if (kind !== 'pending') setTimeout(() => { try { if (kind === 'cover') root.querySelector('input')?.focus({ preventScroll: true }); } catch {} }, 60);
  }
})();
