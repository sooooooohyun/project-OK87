// 페이지 위 시메지 명령 버튼 (동그란 버튼). 끌어서 놓으면 가장 가까운 화면 가장자리(상·하·좌·우)에 자석처럼 붙고,
// 누르면 명령 버튼이 화면 안쪽으로 펼쳐진다.
// 명령은 'shimejiCmd' = { mode: 'free'|'stay'|'follow', hiddenUntil } 에 저장하고, 시메지(shimeji.js)가 읽어서 따른다.
// 버튼을 숨기면 사이드패널 설정 → 캐릭터에서 다시 켤 수 있다.
// 메뉴 첫 줄은 웹페이지 빠른 기능: 글을 골라 두면 [메모 · 형광펜 · 뜻/번역 · 글자 수], 아니면 [스크린샷 · 색 추출 · 요약 · 나중에 읽기 · 드래그 프리].
(async () => {
  if (window.top !== window) return;
  if (document.getElementById('ok87-fab-host')) return;
  const { SHIMEJI_HIDE_MINUTES, MAX_INPUT_LENGTH, CHAT_LOG_MAX } = await import(chrome.runtime.getURL('config/defaults.js'));

  const SIZE = 44;
  const host = document.createElement('div');
  host.id = 'ok87-fab-host';
  host.style.cssText = `position:fixed; z-index:2147483646; width:${SIZE}px; height:${SIZE}px;`; // 웹페이지 CSS가 덮어쓰지 못하게 직접 지정
  const root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = `
    <style>
      :host { all: initial; position: fixed; z-index: 2147483646; font: 13px/1.4 "Pretendard Variable", Pretendard, -apple-system, system-ui, "Malgun Gothic", sans-serif; letter-spacing: -.005em; }
      svg { width:18px; height:18px; fill:none; stroke:currentColor; stroke-width:1.8; stroke-linecap:round; stroke-linejoin:round; display:block; }
      .main { position:relative; width:${SIZE}px; height:${SIZE}px; border-radius:50%; border:none; cursor:grab; display:grid; place-items:center; padding:0;
              background:#3b5287; color:#ffffff; box-shadow:0 1px 2px rgba(23, 34, 56,.2), 0 4px 12px rgba(23, 34, 56,.18); touch-action:none;
              transition: transform .42s cubic-bezier(.32,.72,0,1), box-shadow .16s, background .16s; }
      .main:hover { transform: scale(1.05); } .main:active { transform: scale(.92); transition-duration:.08s; }
      .main svg { transition: transform .42s cubic-bezier(.32,.72,0,1); } .main.open svg { transform: rotate(90deg); }
      .main svg { width:22px; height:22px; }
      .main:hover { background:#2f4470; }
      .main.dragging { cursor:grabbing; transform: scale(1.04); box-shadow:0 2px 4px rgba(23, 34, 56,.2), 0 10px 24px rgba(23, 34, 56,.22); }
      .main.landing { transform: none; }
      .main.open { background:#243556; }
      /* 명령 버튼 줄: 붙은 가장자리에 따라 화면 안쪽으로 펼쳐진다 */
      /* 두 줄: 위(.quick) = 웹페이지 빠른 기능, 아래(.cmds) = 시메지 명령 */
      .menu { position:absolute; display:flex; gap:6px; transform: var(--t); animation: in .34s cubic-bezier(.32,.72,0,1); transform-origin: var(--o, 50% 100%); }
      @keyframes in { from { opacity:0; scale:.9; filter: blur(2px); } to { opacity:1; scale:1; filter:none; } }
      .menu > * { animation: pop .36s cubic-bezier(.32,.72,0,1) both; }
      .menu > :nth-child(2){animation-delay:20ms} .menu > :nth-child(3){animation-delay:40ms} .menu > :nth-child(4){animation-delay:60ms} .menu > :nth-child(5){animation-delay:80ms} .menu > :nth-child(n+6){animation-delay:100ms}
      @keyframes pop { from { opacity:0; translate:0 6px; } to { opacity:1; translate:none; } }
      @media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; transition: none !important; } }
      .grp { display:flex; align-items:center; gap:2px; padding:3px; border-radius:10px; background:#ffffff; border:1px solid #e4e9f3;
             box-shadow:0 1px 2px rgba(23, 34, 56,.06), 0 8px 24px rgba(23, 34, 56,.10); }
      :host([data-edge=right]) .menu  { --t: translateY(-50%); top:50%; right:${SIZE + 10}px; flex-direction:column; align-items:flex-end; }
      :host([data-edge=left]) .menu   { --t: translateY(-50%); top:50%; left:${SIZE + 10}px;  flex-direction:column; align-items:flex-start; }
      :host([data-edge=top]) .menu    { --t: translateX(-50%); left:50%; top:${SIZE + 10}px;  flex-direction:row; align-items:flex-start; }
      :host([data-edge=bottom]) .menu { --t: translateX(-50%); left:50%; bottom:${SIZE + 10}px; flex-direction:row; align-items:flex-end; }
      :host([data-edge=right]) .grp  { flex-direction:row-reverse; }
      :host([data-edge=top]) .grp    { flex-direction:column; }
      :host([data-edge=bottom]) .grp { flex-direction:column-reverse; }
      .menu[hidden], .toast[hidden] { display:none; }
      .menu button { width:32px; height:32px; padding:0; display:grid; place-items:center; position:relative; flex:0 0 auto;
                     border:none; border-radius:7px; background:transparent; color:#243556; cursor:pointer;
                     transition: background .14s, color .14s, transform .26s cubic-bezier(.32,.72,0,1); }
      .menu button:hover { background:#f0f3f9; color:#172238; }
      .menu button:active { transform: scale(.9); transition-duration:.08s; }
      .menu button.on { background:#e4e9f3; color:#172238; }
      .menu button.warm { background:#fff1e3; color:#b4581b; }
      .menu button.warm svg { animation: glow .5s cubic-bezier(.32,.72,0,1); }
      @keyframes glow { from { transform: translateY(3px) scale(.85); opacity:.4; } to { transform:none; opacity:1; } }
      .menu button.close { width:26px; height:26px; color:#7b90bb; }
      .menu button.close svg { width:14px; height:14px; }
      /* 빠른 기능 줄: 남색 아이콘 */
      .quick button { color:#3b5287; }
      .quick.sel { border-color:#a3b3d2; }
      .quick .busy svg { opacity:.25; }
      .quick .busy::after { content:''; position:absolute; inset:8px; border-radius:50%; border:2px solid #d6deec;
                            border-top-color:#3b5287; animation: spin .7s linear infinite; }
      @keyframes spin { to { transform: rotate(360deg); } }
      .sep { width:1px; height:18px; background:#e4e9f3; margin:0 2px; }
      .catcher { position:fixed; inset:0; background:rgba(240, 243, 249,.06); }
      .catcher[hidden] { display:none; }
      /* 말풍선: 화면 안쪽 방향으로 (메뉴와 겹치지 않는 쪽) */
      .toast { position:absolute; width:max-content; max-width:220px; padding:8px 11px;
               background:#ffffff; color:#172238; border:1px solid #e4e9f3; border-radius:10px;
               box-shadow:0 1px 2px rgba(23, 34, 56,.06), 0 8px 24px rgba(23, 34, 56,.10);
               white-space:pre-wrap; word-break:keep-all; overflow-wrap:anywhere; animation: in .14s ease-out; }
      /* 결과 카드 (요약·번역처럼 긴 답): 바깥을 누르면 닫힘 */
      .toast.card { max-width:300px; max-height:300px; overflow:auto; padding:12px 14px; border-radius:12px; line-height:1.55; cursor:text; user-select:text; }
      .toast.card b { display:block; color:#172238; margin-bottom:6px; font-size:13.5px; font-weight:600; }
      .toast.card ul { margin:0; padding-left:16px; }
      .toast.card li { margin:3px 0; }
      .toast.card li::marker { color:#7b90bb; }
      .tablist { display:flex; flex-direction:column; gap:1px; margin:0 -8px -6px; }
      .tablist button { display:flex; align-items:center; gap:8px; width:100%; height:32px; padding:0 8px; border:0; border-radius:8px; background:transparent; color:#243556; font:inherit; font-size:12.5px; text-align:left; cursor:pointer; transition:background .12s; }
      .tablist button:hover { background:#f0f3f9; } .tablist button.cur { background:#e4e9f3; font-weight:600; cursor:default; }
      .tablist span { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .tablist img, .tablist .fv { width:16px; height:16px; border-radius:4px; flex:none; background:#e4e9f3; }
      .toast .meta { display:block; margin-top:8px; font-size:11.5px; color:#5a73a6; }
      /* 색 추출 결과: 색 칩 + HEX */
      .toast.color { display:flex; align-items:center; gap:9px; padding:7px 11px 7px 7px; }
      .toast.color i { width:22px; height:22px; border-radius:6px; background:var(--c); box-shadow: inset 0 0 0 1px rgba(23, 34, 56,.12); flex:none; }
      .toast.color b { font: 600 13px/1 ui-monospace, "SF Mono", Consolas, monospace; letter-spacing:0; }
      .toast.color span { color:#5a73a6; font-size:12px; }

      /* ── 미니 대화창: 동그라미를 누르면 입력 알약이 함께 뜨고, 누르면 대화창으로 펼쳐진다 ──
         펼칠 때 폭·높이가 스프링으로 늘어나고, 안쪽 대화는 흐림이 걷히며 떠오른다 */
      .talk { --sp: cubic-bezier(.32,.72,0,1); --pop: linear(0, .006, .025 2.8%, .101 6.1%, .539 18.9%, .721 25.3%, .849 31.5%, .937 38.1%, .968 41.8%, .991 45.7%, 1.006 50.1%, 1.015 55%, 1.017 63.9%, 1.001 85.9%, 1);
              position:absolute; width:min(228px, calc(100vw - 96px)); display:flex; flex-direction:column;
              background:#ffffff; border:1px solid #e4e9f3; border-radius:20px; overflow:hidden; color:#172238; cursor:auto;
              box-shadow:0 1px 2px rgba(23, 34, 56,.06), 0 8px 24px rgba(23, 34, 56,.10);
              animation: in .42s var(--sp);
              transition: width .52s var(--sp), border-radius .52s var(--sp), box-shadow .3s var(--sp), border-color .2s; }
      .talk[hidden] { display:none; }
      .talk.open { width:min(312px, calc(100vw - 96px)); border-radius:14px; border-color:#d6deec;
                   box-shadow:0 1px 2px rgba(23, 34, 56,.08), 0 18px 48px -8px rgba(23, 34, 56,.22); }
      .t-body { display:grid; grid-template-rows:0fr; transition: grid-template-rows .52s var(--sp); }
      .talk.open .t-body { grid-template-rows:1fr; }
      .t-in { min-height:0; overflow:hidden; opacity:0; filter:blur(4px); transform:translateY(6px) scale(.98); transform-origin:50% 100%;
              transition: opacity .22s ease, filter .3s ease, transform .52s var(--sp); }
      .talk.open .t-in { opacity:1; filter:none; transform:none; transition-delay:.06s, .06s, 0s; }
      .t-head { display:flex; align-items:center; gap:8px; padding:10px 10px 8px 12px; border-bottom:1px solid #f0f3f9; }
      .t-av { width:24px; height:24px; border-radius:50%; display:grid; place-items:center; background:#e4e9f3; color:#3b5287; flex:none; }
      .t-av svg { width:15px; height:15px; }
      .t-who { flex:1; min-width:0; display:flex; flex-direction:column; line-height:1.2; }
      .t-who b { font-size:13px; font-weight:650; color:#172238; }
      .t-who span { font-size:11px; color:#7b90bb; display:flex; align-items:center; gap:4px; }
      .t-who span i { width:6px; height:6px; border-radius:50%; background:#5a73a6; }
      /* 명령 / 대화 스위치 (패널 입력창 왼쪽 것과 같은 값을 쓴다) */
      .t-mode { position:relative; display:grid; grid-template-columns:1fr 1fr; width:72px; height:26px; padding:2px; border:0; border-radius:8px;
                background:#f0f3f9; box-shadow: inset 0 0 0 1px #e4e9f3; cursor:pointer; isolation:isolate; font:inherit; }
      .t-mode i { position:absolute; z-index:-1; top:2px; left:2px; width:calc(50% - 2px); height:22px; border-radius:6px; background:#ffffff;
                  box-shadow:0 0 0 1px #d6deec, 0 1px 2px rgba(23, 34, 56,.06); transition: transform .42s var(--pop), background .2s; }
      .t-mode span { font-size:11px; font-weight:600; line-height:22px; text-align:center; color:#7b90bb; transition: color .2s; }
      .t-mode:not(.on) span:first-of-type { color:#172238; }
      .t-mode.on i { transform:translateX(100%); background:#3b5287; }
      .t-mode.on span:last-of-type { color:#ffffff; }
      .t-ic { width:28px; height:28px; border:0; border-radius:8px; background:transparent; color:#7b90bb; display:grid; place-items:center; cursor:pointer; padding:0; flex:none;
              transition: background .14s, color .14s, transform .2s var(--sp); }
      .t-ic:hover { background:#f0f3f9; color:#243556; } .t-ic:active { transform:scale(.9); }
      .t-ic svg { width:16px; height:16px; }
      .t-list { display:flex; flex-direction:column; gap:3px; max-height:min(260px, 42vh); overflow-y:auto; padding:10px 10px 6px; overscroll-behavior:contain; scrollbar-width:thin; }
      .t-empty { padding:14px 6px 10px; text-align:center; font-size:12px; color:#7b90bb; }
      .t-msg { max-width:84%; padding:7px 11px; border-radius:14px; font-size:12.5px; line-height:1.5; white-space:pre-wrap; word-break:keep-all; overflow-wrap:anywhere; user-select:text; cursor:text; }
      .t-msg.bot { align-self:flex-start; background:#f0f3f9; color:#172238; border-bottom-left-radius:5px; }
      .t-msg.user { align-self:flex-end; background:#3b5287; color:#ffffff; border-bottom-right-radius:5px; }
      .t-msg.user + .t-msg.bot, .t-msg.bot + .t-msg.user { margin-top:5px; }
      .t-msg.new { animation: rise .42s var(--sp) both; }
      @keyframes rise { from { opacity:0; transform:translateY(8px) scale(.96); filter:blur(2px); } to { opacity:1; transform:none; filter:none; } }
      .t-msg.typing { display:flex; gap:4px; padding:10px 12px; }
      .t-msg.typing i { width:5px; height:5px; border-radius:50%; background:#7b90bb; animation: dot 1.2s ease-in-out infinite; }
      .t-msg.typing i:nth-child(2) { animation-delay:.15s; } .t-msg.typing i:nth-child(3) { animation-delay:.3s; }
      @keyframes dot { 0%, 60%, 100% { opacity:.35; transform:none; } 30% { opacity:1; transform:translateY(-3px); } }
      .t-chips { display:flex; flex-wrap:wrap; gap:5px; padding:2px 0 4px; align-self:flex-start; }
      .t-chips button { height:26px; padding:0 10px; border:1px solid #d6deec; border-radius:6px; background:#ffffff; color:#243556; font:inherit; font-size:12px; font-weight:550; cursor:pointer;
                        animation: rise .36s var(--sp) both; transition: background .14s, border-color .14s; }
      .t-chips button:hover { background:#f0f3f9; border-color:#a3b3d2; }
      .t-chips button.go { border-color:#3b5287; color:#3b5287; }
      .t-chips button:nth-child(2) { animation-delay:30ms; } .t-chips button:nth-child(3) { animation-delay:60ms; }
      /* 입력 줄 (접혀 있을 땐 이것만 보이는 알약) */
      .t-bar { display:flex; align-items:center; gap:6px; padding:4px 4px 4px 12px; min-height:36px; }
      .talk.open .t-bar { border-top:1px solid #f0f3f9; padding:6px 6px 6px 12px; }
      .t-bar > svg { width:16px; height:16px; color:#5a73a6; flex:none; transition: opacity .2s, width .42s var(--sp), margin .42s var(--sp); }
      .talk.open .t-bar > svg { width:0; margin-right:-6px; opacity:0; }
      .t-bar input { flex:1; min-width:0; height:28px; border:0; outline:0; background:transparent; font:inherit; font-size:13px; color:#172238; padding:0; }
      .t-bar input::placeholder { color:#7b90bb; }
      .t-send { width:28px; height:28px; border:0; border-radius:50%; padding:0; display:grid; place-items:center; flex:none; cursor:pointer;
                background:#e4e9f3; color:#7b90bb; transition: background .2s, color .2s, transform .42s var(--pop); transform:scale(.86); }
      .t-send svg { width:15px; height:15px; stroke-width:2.4; }
      .t-send.ready { background:#3b5287; color:#ffffff; transform:none; }
      .t-send.ready:hover { background:#2f4470; } .t-send:active { transform:scale(.88); transition-duration:.08s; }
      .talk.ask .t-bar input::placeholder { color:#5a73a6; }
      .talk:focus-within { border-color:#a3b3d2; }
    </style>
    <button class="main" title="시메지에게 명령하기 (끌어서 옮기기)"><svg viewBox="0 0 24 24"><rect x="4.5" y="7.5" width="15" height="11" rx="3"/><path d="M12 7.5V4.5M9.5 12.5v1M14.5 12.5v1"/></svg></button>
    <div class="menu" hidden>
      <div class="grp quick"></div>
      <div class="grp cmds">
      <button data-cmd="feed" title="간식 놓기: 화면을 누르는 곳에 간식을 떨어뜨려요 (Esc로 끝)"><svg viewBox="0 0 24 24"><path d="M12 4.5c3.6 0 6.5 4.4 6.5 9 0 3.2-2.9 5-6.5 5s-6.5-1.8-6.5-5c0-4.6 2.9-9 6.5-9z"/><path d="M8.5 14h7"/></svg></button>
      <button data-cmd="follow" title="마우스에 매달리기 (Esc로 그만)"><svg viewBox="0 0 24 24"><rect x="6.5" y="3" width="11" height="18" rx="5.5"/><path d="M12 7v3"/></svg></button>
      <button data-cmd="stay" title="가만히 있기"><svg viewBox="0 0 24 24"><path d="M9 3.5h6M10 3.5v5.2L7 12.5v1.5h10v-1.5l-3-3.8V3.5M12 14v6.5"/></svg></button>
      <button data-cmd="free" title="자유롭게 돌아다니기"><svg viewBox="0 0 24 24"><circle cx="13" cy="4.5" r="1.6"/><path d="m9 21 2.5-6.5L14 17v4M8 11l3-3.5 3 1.5 2 3M11 7.5l.5 7"/></svg></button>
      <button data-cmd="hide" title="${SHIMEJI_HIDE_MINUTES}분 동안 숨기기 (다시 누르면 보이기)"><svg viewBox="0 0 24 24"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><path d="M4 4l16 16"/></svg></button>
      <button data-cmd="close" class="close" title="이 버튼 숨기기 (패널 설정에서 다시 켜기)"><svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7 7 17"/></svg></button>
      </div>
    </div>
    <div class="toast" hidden></div>
    <div class="talk" hidden role="dialog" aria-label="Ok87과 대화">
      <div class="t-body"><div class="t-in">
        <div class="t-head">
          <span class="t-av"><svg viewBox="0 0 24 24"><rect x="4.5" y="7.5" width="15" height="11" rx="3"/><path d="M12 7.5V4.5M9.5 12.5v1M14.5 12.5v1"/></svg></span>
          <div class="t-who"><b>Ok87</b><span><i></i>여기서 바로 대화</span></div>
          <button class="t-mode" type="button" role="switch" aria-checked="false" title="명령 / 대화 바꾸기"><i></i><span>명령</span><span>대화</span></button>
          <button class="t-ic t-panel" type="button" title="사이드 패널에서 이어 보기" aria-label="사이드 패널 열기"><svg viewBox="0 0 24 24"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M14.5 4.5v15"/></svg></button>
          <button class="t-ic t-x" type="button" title="접기 (Esc)" aria-label="대화창 접기"><svg viewBox="0 0 24 24"><path d="M6.5 14.5 12 9l5.5 5.5" transform="rotate(180 12 12)"/></svg></button>
        </div>
        <div class="t-list" aria-live="polite"></div>
      </div></div>
      <form class="t-bar">
        <svg viewBox="0 0 24 24"><path d="M20 11.5a7.5 7.5 0 0 1-11 6.6L4.5 19.5l1.4-4.2A7.5 7.5 0 1 1 20 11.5z"/></svg>
        <input type="text" autocomplete="off" spellcheck="false" placeholder="Ok87에게 말하기" aria-label="Ok87에게 말하기">
        <button class="t-send" type="submit" title="보내기 (Enter)" aria-label="보내기"><svg viewBox="0 0 24 24"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5"/></svg></button>
      </form>
    </div>`;
  // 간식 놓기 중에 화면 클릭을 받는 투명 막 (버튼보다 아래에 깔린다)
  const catcher = document.createElement('div');
  catcher.className = 'catcher';
  catcher.hidden = true;
  const cursorSvg = `<svg xmlns='http://www.w3.org/2000/svg' width='32' height='32'><text x='2' y='26' font-size='24'>🍙</text></svg>`;
  catcher.style.cursor = `url("data:image/svg+xml,${encodeURIComponent(cursorSvg)}") 16 16, crosshair`;
  root.insertBefore(catcher, root.querySelector('.main'));
  const main = root.querySelector('.main');
  const menu = root.querySelector('.menu');
  const toast = root.querySelector('.toast');
  const quick = root.querySelector('.quick');
  // 버튼을 눌러도 페이지에서 골라 둔 글(선택 영역)이 풀리지 않게
  root.addEventListener('mousedown', (e) => { if (!e.target.closest?.('.toast.card, .talk')) e.preventDefault(); });
  document.documentElement.appendChild(host);

  // ---- 위치: 가장자리(edge)와 그 변을 따라간 위치(f, 0~1 비율)로 저장한다 ----
  // fabPos = { edge: 'left'|'right'|'top'|'bottom', f }
  const MARGIN = 16;
  // 페이지 스크롤바를 뺀 실제 보이는 너비·높이 (스크롤바에 가려지지 않게)
  const vw = () => { const w = document.documentElement.clientWidth; return w > 100 && w <= window.innerWidth ? w : window.innerWidth; };
  const vh = () => { const h = document.documentElement.clientHeight; return h > 100 && h <= window.innerHeight ? h : window.innerHeight; };
  function nearestEdge(x, y) {
    const d = { left: x, right: vw() - SIZE - x, top: y, bottom: vh() - SIZE - y };
    return Object.keys(d).reduce((a, k) => (d[k] < d[a] ? k : a), 'right');
  }
  // 저장된 값 → 화면 좌표
  function toXY(p) {
    const W = vw() - SIZE; const H = vh() - SIZE;
    const clamp = (v, max) => Math.min(Math.max(v, MARGIN), max - MARGIN);
    if (p.edge === 'left' || p.edge === 'right') {
      return { x: p.edge === 'left' ? MARGIN : W - MARGIN, y: clamp(p.f * H, H) };
    }
    return { x: clamp(p.f * W, W), y: p.edge === 'top' ? MARGIN : H - MARGIN };
  }
  // 화면 좌표 → 가장 가까운 가장자리에 붙인 값
  function snap(x, y) {
    const edge = nearestEdge(x, y);
    const f = edge === 'left' || edge === 'right'
      ? y / Math.max(1, vh() - SIZE)
      : x / Math.max(1, vw() - SIZE);
    return { edge, f: Math.min(Math.max(f, 0), 1) };
  }
  function setXY(x, y) {
    cur = { x, y };
    host.style.left = `${x}px`;
    host.style.top = `${y}px`;
  }
  // 말풍선 방향: 메뉴와 겹치지 않게, 화면 가운데 쪽으로
  function layoutToast(p, xy) {
    const below = xy.y < vh() / 2;
    const toRight = xy.x < vw() / 2;
    // 대화창도 같은 자리 (말풍선과 번갈아 쓴다). 위쪽에 붙으면 아래로, 아래쪽에 붙으면 위로 자란다
    for (const el of [toast, root.querySelector('.talk')]) {
      if (!el) continue;
      el.style.left = el.style.right = el.style.top = el.style.bottom = '';
      if (p.edge === 'left' || p.edge === 'right') {
        el.style[below ? 'top' : 'bottom'] = `${SIZE + 30}px`;
        el.style[p.edge] = '0px';
      } else {
        el.style[toRight ? 'left' : 'right'] = `${SIZE + 30}px`;
        el.style[p.edge === 'top' ? 'top' : 'bottom'] = '4px';
      }
    }
  }
  // 자석 모션: 스프링 물리. 던진 속도(관성)를 그대로 이어받아 미끄러지다가
  // 가장자리에서 살짝 튕기며 안착한다 (iOS 떠 있는 버튼 느낌)
  const STIFF = 190;  // 스프링 세기 (클수록 빨리 끌려감)
  const DAMP = 17;    // 감쇠 (작을수록 더 통통 튐)
  let anim = 0;
  let cur = { x: 0, y: 0 };
  function glide(to, v0 = { x: 0, y: 0 }) {
    cancelAnimationFrame(anim);
    const p = { ...cur }; const v = { ...v0 };
    let last = performance.now();
    main.classList.add('landing');
    const step = (now) => {
      let dt = Math.min(0.032, (now - last) / 1000); last = now;
      // 작은 단계로 나눠 계산해서 안정적으로
      for (let i = 0; i < 4; i++) {
        const h = dt / 4;
        for (const k of ['x', 'y']) {
          const a = -STIFF * (p[k] - to[k]) - DAMP * v[k];
          v[k] += a * h;
          p[k] += v[k] * h;
          // 화면 벽에 닿으면 톡 튕겨 나온다 (화면 밖이나 스크롤바 아래로 안 넘어가게)
          const hi = (k === 'x' ? vw() : vh()) - SIZE - 4;
          if (p[k] < 4) { p[k] = 4; v[k] = Math.abs(v[k]) * 0.35; }
          if (p[k] > hi) { p[k] = hi; v[k] = -Math.abs(v[k]) * 0.35; }
        }
      }
      setXY(p.x, p.y);
      const done = Math.abs(p.x - to.x) < 0.4 && Math.abs(p.y - to.y) < 0.4 && Math.hypot(v.x, v.y) < 8;
      if (done) { setXY(to.x, to.y); main.classList.remove('landing'); return; }
      anim = requestAnimationFrame(step);
    };
    anim = requestAnimationFrame(step);
  }
  function place(p, animate = false, v0) {
    const xy = toXY(p);
    host.style.transition = 'none';
    if (animate) glide(xy, v0);
    else { cancelAnimationFrame(anim); setXY(xy.x, xy.y); }
    host.setAttribute('data-edge', p.edge);
    layoutToast(p, xy);
  }
  // 예전 형식 { x, y } 도 읽어서 가장자리로 바꾼다
  function normalize(v) {
    if (v && ['left', 'right', 'top', 'bottom'].includes(v.edge) && typeof v.f === 'number') return v;
    if (v && typeof v.x === 'number') return snap(v.x, v.y);
    return { edge: 'right', f: 0.2 };
  }
  const { fabPos } = await chrome.storage.local.get('fabPos');
  let pos = normalize(fabPos);
  place(pos);
  window.addEventListener('resize', () => place(pos));

  let toastTimer = null;
  function say(text, ms = 2500) {
    hideTalk();
    toast.className = 'toast';
    toast.textContent = text;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.hidden = true; }, ms);
  }
  // 긴 결과는 카드로: 저절로 안 닫히고, 바깥을 누르면 닫힌다
  function card(title, body, meta = '') {
    clearTimeout(toastTimer);
    setMenu(false); // 결과 카드가 메뉴 자리를 대신한다
    hideTalk();
    toast.className = 'toast card';
    toast.textContent = '';
    const b = document.createElement('b'); b.textContent = title; toast.append(b);
    if (Array.isArray(body)) {
      const ul = document.createElement('ul');
      for (const t of body) { const li = document.createElement('li'); li.textContent = t; ul.append(li); }
      toast.append(ul);
    } else toast.append(String(body));
    if (meta) { const m = document.createElement('span'); m.className = 'meta'; m.textContent = meta; toast.append(m); }
    toast.hidden = false;
  }
  // 탭 이동 카드: 누르면 그 탭으로
  async function tabCard() {
    const r = await send({ type: 'FAB_TABS' });
    if (!r?.ok) { say(r?.reply || '탭 목록을 못 가져왔어요.', 3000); return; }
    card('탭 이동', []);
    const list = document.createElement('div'); list.className = 'tablist';
    for (const t of r.tabs) {
      const b = document.createElement('button'); b.className = t.active ? 'cur' : ''; b.disabled = t.active;
      const fv = t.icon && /^(https?:|data:image)/.test(t.icon) ? Object.assign(document.createElement('img'), { src: t.icon }) : Object.assign(document.createElement('i'), { className: 'fv' });
      fv.onerror = () => fv.replaceWith(Object.assign(document.createElement('i'), { className: 'fv' }));
      b.append(fv, Object.assign(document.createElement('span'), { textContent: t.title || t.url }));
      b.onclick = () => { toast.hidden = true; send({ type: 'FAB_TAB_GO', id: t.id }); };
      list.append(b);
    }
    toast.querySelector('ul')?.replaceWith(list);
  }
  window.addEventListener('pointerdown', (e) => {
    if (!e.composedPath().includes(host)) {
      if (toast.classList.contains('card')) toast.hidden = true;
      if (!menu.hidden && !dropping) setMenu(false);
    }
  }, true);

  // ---- 끌기 / 누르기 ----
  // 끄는 동안 버튼이 살짝 커지고 그림자가 짙어진다. 놓을 때의 속도로 어느 가장자리에 붙을지 정한다.
  let press = null;
  main.addEventListener('pointerdown', (e) => {
    cancelAnimationFrame(anim);
    main.classList.remove('landing');
    press = { sx: e.clientX, sy: e.clientY, ox: cur.x, oy: cur.y, moved: false, trail: [] };
    selText = pageSelection();
    main.setPointerCapture(e.pointerId);
  });
  main.addEventListener('pointermove', (e) => {
    if (!press) return;
    const dx = e.clientX - press.sx; const dy = e.clientY - press.sy;
    if (!press.moved && Math.hypot(dx, dy) < 5) return;
    if (!press.moved) { setMenu(false); toast.hidden = true; main.classList.add('dragging'); }
    press.moved = true;
    const x = Math.min(Math.max(press.ox + dx, 0), vw() - SIZE);
    const y = Math.min(Math.max(press.oy + dy, 0), vh() - SIZE);
    setXY(x, y);
    const now = performance.now();
    press.trail.push({ x, y, t: now });
    press.trail = press.trail.filter((p) => now - p.t < 100); // 최근 0.1초 움직임으로 속도 계산
  });
  function release() {
    if (!press) return;
    main.classList.remove('dragging');
    if (press.moved) {
      // 던진 속도 (px/초)
      const tr = press.trail; const a = tr[0]; const b = tr[tr.length - 1];
      const dt = a && b && b.t > a.t ? (b.t - a.t) / 1000 : 0;
      const v = dt ? { x: (b.x - a.x) / dt, y: (b.y - a.y) / dt } : { x: 0, y: 0 };
      const max = 3000; v.x = Math.max(-max, Math.min(max, v.x)); v.y = Math.max(-max, Math.min(max, v.y));
      // 관성으로 갈 곳을 미리 보고 가장 가까운 가장자리를 고른다
      const px = Math.min(Math.max(cur.x + v.x * 0.18, 0), vw() - SIZE);
      const py = Math.min(Math.max(cur.y + v.y * 0.18, 0), vh() - SIZE);
      pos = snap(px, py);
      place(pos, true, v);
      saving = JSON.stringify(pos);
      chrome.storage.local.set({ fabPos: pos });
    } else {
      setMenu(menu.hidden);
    }
    press = null;
  }
  main.addEventListener('pointerup', release);
  main.addEventListener('pointercancel', release);
  let saving = ''; // 방금 내가 저장한 위치 (저장 알림이 와도 애니메이션을 끊지 않게)

  // ---- 웹페이지 빠른 기능 ----
  const ICON = {
    shot: '<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/>',
    sum: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h4"/>',
    later: '<path d="M7 3h10a1 1 0 0 1 1 1v17l-6-4-6 4V4a1 1 0 0 1 1-1z"/>',
    memo: '<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
    trans: '<path d="M4 5h9M8.5 3v2M11 5c-.5 4-3 7-7 9M6.5 9c1 2 2.8 3.6 5 4.5"/><path d="M13 21l4-9 4 9M14.4 18h5.2"/>',
    count: '<path d="M5 9h14M5 15h14M10 4L8 20M16 4l-2 16"/>',
    pick: '<path d="m13.5 6.5 4 4"/><path d="M16.2 3.8a2.3 2.3 0 0 1 3.3 0l.7.7a2.3 2.3 0 0 1 0 3.3l-2.6 2.6-4-4z"/><path d="M13.8 8.2 5.5 16.5 4.5 19.5l3-1 8.3-8.3"/>',
    hl: '<path d="m9 11-5 5v3.5h3.5l5-5"/><path d="m9 11 6.5-6.5a2.1 2.1 0 0 1 3 0l1 1a2.1 2.1 0 0 1 0 3L13 15z"/><path d="M14 20.5h6"/>',
    pen: '<path d="M12 3.5 6.5 9l1.8 8.2h7.4L17.5 9z"/><path d="M12 3.5v7.2"/><circle cx="12" cy="12" r="1.3"/><path d="M8.3 20.5h7.4"/>',
    tabs: '<rect x="3.5" y="7" width="17" height="12.5" rx="2.5"/><path d="M3.5 10.5h17M7 7V5.2a.7.7 0 0 1 .7-.7h4.6a.7.7 0 0 1 .7.7V7"/>',
    blue: '<path d="M12 2.8v2.4M4.9 6.4l1.6 1.6M19.1 6.4l-1.6 1.6M2.8 15h18.4"/><path d="M7 15a5 5 0 0 1 10 0"/><path d="M6.5 19h11M9.5 22h5"/>',
    read: '<path d="M4 9.5v5h3.5l4.5 4v-13l-4.5 4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11"/>',
    free: '<rect x="5" y="11" width="14" height="9.5" rx="2"/><path d="M8.5 11V7.5a3.5 3.5 0 0 1 6.8-1.2"/><path d="M12 15v2"/>'
  };
  const PAGE_ACTS = [['pen', '펜툴: 이 페이지 위에서 이미지 따라 그리기 (다시 누르면 숨기기)'], ['tabs', '탭 이동: 이 창의 탭 목록에서 골라 가기'], ['shot', '스크린샷 메모: 화면 일부를 잘라 메모에 담기'], ['pick', '색 추출: 화면에서 색을 찍으면 HEX 복사'], ['sum', 'AI로 이 페이지 요약'], ['read', '읽어 주기: 본문을 소리 내어 읽기 (크롬 내장 음성)'], ['later', '나중에 읽기에 넣기'], ['free', '드래그 프리: 이 사이트의 드래그·복사·우클릭 막힘 풀기 (다음에도 기억)'], ['blue', '블루라이트 차단: 화면을 따뜻한 색으로 (모든 사이트)']];
  const SEL_ACTS = [['memo', '고른 글을 메모에 저장'], ['hl', '형광펜 칠하기 (다시 와도 남아요)'], ['trans', '뜻 찾기 / 번역'], ['read', '고른 글 소리 내어 읽기'], ['count', '글자 수 세기']];
  let selText = '';
  let quickMode = '';
  const pageSelection = () => String(window.getSelection?.() || '').trim();
  function renderQuick() {
    const mode = selText ? 'sel' : 'page';
    quick.classList.toggle('sel', mode === 'sel');
    if (mode === quickMode) return;
    quickMode = mode;
    quick.innerHTML = (mode === 'sel' ? SEL_ACTS : PAGE_ACTS).map(([k, t], i) =>
      `<button data-q="${k}" title="${t}" aria-label="${t}" style="--i:${i}"><svg viewBox="0 0 24 24">${ICON[k]}</svg></button>`).join('');
    markFree();
  }
  // ---- 드래그 프리 (content/dragfree.js 가 'dragFree' 를 보고 실제로 푼다) ----
  const siteHost = location.hostname.replace(/^www\./, '');
  let freeOn = false;
  function markFree() {
    const b = quick.querySelector('[data-q="free"]');
    if (b) { b.classList.toggle('on', freeOn); b.setAttribute('aria-pressed', String(freeOn)); }
    const bb = quick.querySelector('[data-q="blue"]');
    const blueOn = Boolean(window.__ok87Blue?.active?.());
    if (bb) { bb.classList.toggle('on', blueOn); bb.classList.toggle('warm', blueOn); bb.setAttribute('aria-pressed', String(blueOn)); }
  }
  chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.blueLight) setTimeout(markFree, 30); });
  async function loadFree() {
    const { dragFree } = await chrome.storage.local.get('dragFree');
    freeOn = (dragFree?.sites || []).includes(siteHost);
    markFree();
  }
  async function toggleFree() {
    const { dragFree } = await chrome.storage.local.get('dragFree');
    const sites = new Set(dragFree?.sites || []);
    const on = !sites.has(siteHost);
    if (on) sites.add(siteHost); else sites.delete(siteHost);
    await chrome.storage.local.set({ dragFree: { ...(dragFree || {}), sites: [...sites] } });
    freeOn = on; markFree();
    return on;
  }
  // 메뉴가 열려 있는 동안 글을 새로 고르면 첫 줄이 바뀐다
  let selRaf = 0;
  function onSel() {
    cancelAnimationFrame(selRaf);
    selRaf = requestAnimationFrame(() => { const t = pageSelection(); if (t !== selText) { selText = t; renderQuick(); } });
  }
  function setMenu(open) {
    if (open) {
      quickMode = '';
      renderQuick();
      menu.querySelectorAll('.cmds button').forEach((b, i) => b.style.setProperty('--i', i + 2));
      document.addEventListener('selectionchange', onSel);
    } else document.removeEventListener('selectionchange', onSel);
    menu.hidden = !open;
    main.classList.toggle('open', open);
    // 메뉴와 함께 입력 알약이 뜬다 (말풍선·결과 카드가 떠 있으면 그 자리를 비켜 준다)
    if (open) { toast.hidden = true; showTalk(); } else hideTalk();
  }
  const send = (msg) => chrome.runtime.sendMessage(msg).catch(() => ({ ok: false, reply: '확장 프로그램이 새로 고쳐졌어요. 페이지를 새로고침(F5)해 주세요.' }));
  function countText(t) {
    const all = [...t].length;
    const noSpace = [...t.replace(/\s/g, '')].length;
    const words = (t.match(/\S+/g) || []).length;
    const bytes = new TextEncoder().encode(t).length;
    return `공백 포함 ${all.toLocaleString()}자 · 공백 빼고 ${noSpace.toLocaleString()}자\n단어 ${words.toLocaleString()}개 · ${bytes.toLocaleString()}바이트`;
  }
  // 색 추출: 스포이드로 찍으면 HEX를 복사하고 최근 색에 저장
  async function copyText(t) {
    try { await navigator.clipboard.writeText(t); return true; } catch {}
    const ta = Object.assign(document.createElement('textarea'), { value: t });
    ta.style.cssText = 'position:fixed;opacity:0;top:0;left:0;';
    root.appendChild(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch {}
    ta.remove();
    return ok;
  }
  function pickColor() {
    if (!window.EyeDropper) { say('이 크롬 버전에서는 스포이드를 쓸 수 없어요.', 3000); return; }
    setMenu(false); toast.hidden = true;
    new window.EyeDropper().open().then(async ({ sRGBHex }) => {
      const hex = sRGBHex.toLowerCase();
      const copied = await copyText(hex);
      send({ type: 'COLOR_SAVE', hex });
      clearTimeout(toastTimer);
      toast.className = 'toast color';
      toast.style.setProperty('--c', hex);
      toast.innerHTML = '<i></i><b></b><span></span>';
      toast.querySelector('b').textContent = hex;
      toast.querySelector('span').textContent = copied ? '복사했어요' : '복사는 못 했어요';
      toast.hidden = false;
      toastTimer = setTimeout(() => { toast.hidden = true; }, 2800);
    }).catch(() => {}); // Esc로 취소
  }
  let qBusy = false;
  quick.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-q]');
    if (!b || qBusy) return;
    const q = b.dataset.q;
    const text = selText || pageSelection();
    if (q === 'count') { card('글자 수', countText(text)); return; }
    if (q === 'free') {
      const on = await toggleFree();
      say(on ? '이 사이트의 드래그·복사·우클릭을 풀었어요. 다음에 와도 풀려 있어요.' : '이 사이트를 원래대로 돌렸어요.', 3200);
      return;
    }
    if (q === 'blue') {
      const r = await send({ type: 'CHOICE', action: 'bluelight:toggle' });
      say(r?.reply ? r.reply.split(/(?<=요\.)\s/)[0] : '바꾸지 못했어요.', 2600);
      return;
    }
    if (q === 'pen') {
      setMenu(false);
      const r = await send({ type: 'FAB_PEN' });
      if (!r?.ok) say(r?.reply || '펜툴을 띄우지 못했어요.', 3000);
      return;
    }
    if (q === 'tabs') { tabCard(); return; }
    if (q === 'read') {
      setMenu(false);
      const r = await send({ type: 'FAB_READ', cmd: !text && window.__ok87ra?.isOn?.() ? 'toggle' : 'start' });
      say(r?.reply || '읽기를 시작하지 못했어요.', 2600);
      return;
    }
    if (q === 'pick') { pickColor(); return; } // 스포이드는 누른 그 순간에 열어야 해서 기다리지 않고 바로
    if (q === 'hl') {
      const r = await window.__ok87pt?.highlight?.();
      setMenu(false);
      say(r?.reply || '페이지를 새로고침(F5)한 뒤 다시 해 주세요.', 2600);
      return;
    }
    qBusy = true; b.classList.add('busy');
    try {
      if (q === 'shot') {
        setMenu(false); toast.hidden = true;
        const r = await send({ type: 'FAB_SHOT' });
        if (!r?.ok) say(r?.reason || r?.reply || '캡처를 시작하지 못했어요.', 4000);
      } else if (q === 'later') {
        const r = await send({ type: 'FAB_LATER' });
        say(r?.reply || '저장하지 못했어요.');
      } else if (q === 'memo') {
        const r = await send({ type: 'FAB_MEMO', text });
        say(r?.reply || '저장하지 못했어요.');
      } else if (q === 'trans') {
        // 영어 한 단어면 사전, 아니면 번역
        const word = /^[a-zA-Z][a-zA-Z'-]{0,40}$/.test(text);
        say(word ? '사전 찾는 중…' : '번역하는 중…', 15000);
        const r = await send(word ? { type: 'DICTIONARY', word: text } : { type: 'TRANSLATE', text });
        if (!r?.ok) say(r?.reason || r?.reply || '찾지 못했어요.', 4000);
        else if (word) card(`${r.word} ${r.phonetic || ''}`.trim(), r.meanings.map((x) => `(${x.part}) ${x.def}`), r.ko ? `→ ${r.ko}` : '');
        else card('번역', r.text, text.length > 450 ? '앞부분 450자만 번역했어요.' : '');
      } else if (q === 'sum') {
        say('페이지 읽는 중…', 30000);
        const r = await send({ type: 'SUMMARIZE_PAGE' });
        if (r?.ok && r.data) card(r.data.headline || '요약', r.data.points || [], r.cached ? '방금 요약한 결과예요.' : '');
        else if (r?.reason === '동의 안 함') say('처음 한 번은 패널에서 요약 버튼을 눌러 동의해 주세요.', 4500);
        else say(r?.reply || '요약하지 못했어요.', 4500);
      }
    } finally { qBusy = false; b.classList.remove('busy'); }
  });

  // ---- 명령 ----
  async function loadCmd() {
    const { shimejiCmd } = await chrome.storage.local.get('shimejiCmd');
    return { mode: 'free', hiddenUntil: 0, ...(shimejiCmd || {}) };
  }
  async function setCmd(patch) {
    await chrome.storage.local.set({ shimejiCmd: { ...(await loadCmd()), ...patch } });
  }
  async function updateButtons() {
    const cmd = await loadCmd();
    const hidden = cmd.hiddenUntil > Date.now();
    for (const b of menu.querySelectorAll('button[data-cmd]')) {
      const c = b.dataset.cmd;
      if (c === 'feed') continue; // 간식 놓기 켜짐 표시는 setDropping이 한다
      b.classList.toggle('on', (c === cmd.mode && !hidden) || (c === 'hide' && hidden));
    }
  }

  menu.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-cmd]');
    if (!b) return;
    const c = b.dataset.cmd;
    if (c === 'feed') {
      setDropping(!dropping);
    } else if (c === 'follow' || c === 'stay' || c === 'free') {
      await setCmd({ mode: c, hiddenUntil: 0 });
      say({ follow: '마우스에 꼭 매달릴게요! (Esc로 그만)', stay: '여기 가만히 있을게요.', free: '자유롭게 돌아다닐게요~' }[c]);
    } else if (c === 'hide') {
      const cmd = await loadCmd();
      const hidden = cmd.hiddenUntil > Date.now();
      await setCmd({ hiddenUntil: hidden ? 0 : Date.now() + SHIMEJI_HIDE_MINUTES * 60000 });
      say(hidden ? '다시 나왔어요!' : `${SHIMEJI_HIDE_MINUTES}분 동안 숨어 있을게요.`);
    } else if (c === 'close') {
      const { settings } = await chrome.storage.local.get('settings');
      await chrome.storage.local.set({ settings: { ...(settings || {}), fabEnabled: false } });
    }
  });

  // ---- 미니 대화창: 패널 입력창과 같은 길로 보낸다 (명령 = CHAT, 대화 = TALK, 맨 앞 ? = 한 번만 대화, / = 명령) ----
  // 한 말과 답은 패널의 지난 대화('chatLog')에 같이 쌓이고, 할 일 후보처럼 패널 화면이 필요한 결과는
  // 'fabAiPending'에 담아 두었다가 패널을 열면 반영된다.
  const talk = root.querySelector('.talk');
  const tList = talk.querySelector('.t-list');
  const tForm = talk.querySelector('.t-bar');
  const tInput = tForm.querySelector('input');
  const tSend = tForm.querySelector('.t-send');
  const tMode = talk.querySelector('.t-mode');
  const ASK_ONCE = /^[?？]\s*/;
  tInput.maxLength = MAX_INPUT_LENGTH || 300;
  let talkMode = 'cmd';
  let talkBusy = false;
  let talkChips = [];
  function applyTalkMode(m) {
    talkMode = m === 'talk' ? 'talk' : 'cmd';
    tMode.classList.toggle('on', talkMode === 'talk');
    tMode.setAttribute('aria-checked', String(talkMode === 'talk'));
    tInput.placeholder = talkMode === 'talk' ? 'AI에게 물어보기' : 'Ok87에게 말하기';
  }
  chrome.storage.local.get('chatMode').then(({ chatMode }) => applyTalkMode(chatMode));
  tMode.addEventListener('click', async () => {
    applyTalkMode(talkMode === 'talk' ? 'cmd' : 'talk');
    await chrome.storage.local.set({ chatMode: talkMode });
    tInput.focus();
  });
  function showTalk() { talk.hidden = false; }
  function hideTalk() { if (!talk.hidden) { setTalkOpen(false); talk.hidden = true; } }
  async function setTalkOpen(open) {
    if (talk.classList.contains('open') === open) return;
    talk.classList.toggle('open', open);
    if (open) { await renderTalk(); requestAnimationFrame(() => { tList.scrollTop = tList.scrollHeight; }); }
  }
  async function renderTalk(fresh = 0) {
    const { chatLog = [] } = await chrome.storage.local.get('chatLog');
    const recent = (Array.isArray(chatLog) ? chatLog : []).slice(-8);
    tList.textContent = '';
    if (!recent.length && !talkBusy) {
      tList.innerHTML = '<div class="t-empty">할 일·일정·질문, 무엇이든 말해 보세요.</div>';
      return;
    }
    recent.forEach((m, i) => {
      const d = document.createElement('div');
      d.className = `t-msg ${m.who === 'user' ? 'user' : 'bot'}${i >= recent.length - fresh ? ' new' : ''}`;
      d.textContent = String(m.text || '');
      tList.append(d);
    });
    if (talkBusy) {
      const t = document.createElement('div');
      t.className = 't-msg bot typing new';
      t.innerHTML = '<i></i><i></i><i></i>';
      tList.append(t);
    }
    if (talkChips.length && !talkBusy) {
      const box = document.createElement('div');
      box.className = 't-chips';
      for (const c of talkChips) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = c.label;
        if (c.go) b.className = 'go';
        b.onclick = () => (c.go ? openPanel() : pickChoice(c));
        box.append(b);
      }
      tList.append(box);
    }
    tList.scrollTop = tList.scrollHeight;
  }
  let selfWrite = 0;
  async function addTalkLog(who, text) {
    selfWrite = Date.now();
    const { chatLog = [] } = await chrome.storage.local.get('chatLog');
    const log = Array.isArray(chatLog) ? chatLog : [];
    log.push({ who, text, time: Date.now() });
    await chrome.storage.local.set({ chatLog: log.slice(-(CHAT_LOG_MAX || 100)) });
  }
  // AI가 준 할 일·일정·제한 후보 같은 결과는 패널이 열릴 때 각 기능이 받아 처리한다
  async function queueForPanel(data) {
    const has = (k) => Array.isArray(data?.[k]) && data[k].length;
    if (!(has('todos') || has('schedules') || has('limits') || has('actions'))) return false;
    const { fabAiPending = [] } = await chrome.storage.local.get('fabAiPending');
    await chrome.storage.local.set({ fabAiPending: [...(Array.isArray(fabAiPending) ? fabAiPending : []), data].slice(-5) });
    return has('todos') || has('limits') || (has('actions') && data.intent !== 'chat');
  }
  async function openPanel() {
    const r = await send({ type: 'OPEN_PANEL' });
    if (r?.ok) { hideTalk(); setMenu(false); }
  }
  function sendReady() { tSend.classList.toggle('ready', Boolean(tInput.value.trim()) && !talkBusy); talk.classList.toggle('ask', talkMode === 'cmd' && ASK_ONCE.test(tInput.value)); }
  tInput.addEventListener('input', sendReady);
  tInput.addEventListener('focus', () => setTalkOpen(true));
  // 웹페이지 단축키(유튜브의 k·f 등)가 입력을 가로채지 않게
  for (const t of ['keydown', 'keyup', 'keypress']) talk.addEventListener(t, (e) => {
    e.stopPropagation();
    if (t === 'keydown' && e.key === 'Escape') { e.preventDefault(); tInput.blur(); setTalkOpen(false); }
  });
  talk.querySelector('.t-x').addEventListener('click', () => { tInput.blur(); setTalkOpen(false); });
  talk.querySelector('.t-panel').addEventListener('click', openPanel);
  async function finishReply(res) {
    talkBusy = false;
    let reply;
    talkChips = [];
    if (res?.ok && res.data?.panel === 'summarize') {
      // "/요약", "이 페이지 요약해줘" → 동그라미의 요약 카드로
      await renderTalk();
      const r = await send({ type: 'SUMMARIZE_PAGE' });
      if (r?.ok && r.data) { card(r.data.headline || '요약', r.data.points || [], r.cached ? '방금 요약한 결과예요.' : ''); return; }
      reply = r?.reason === '동의 안 함' ? '처음 한 번은 패널에서 요약 버튼을 눌러 동의해 주십시오.' : (r?.reply || '요약하지 못했습니다.');
    } else if (res?.ok) {
      reply = String(res.data?.reply || '').trim() || '…입력 해석 불가. 조금 더 구체적으로 말씀하십시오.';
      talkChips = (Array.isArray(res.data?.choices) ? res.data.choices : []).filter((c) => c && !String(c.action).startsWith('panel:')).slice(0, 3);
      const needsPanel = await queueForPanel(res.data);
      if (needsPanel) talkChips.push({ label: '패널에서 확인', go: true });
    } else {
      reply = res?.reply || '지금은 답할 수 없습니다. 잠시 후 다시 말씀하십시오.';
    }
    await addTalkLog('bot', reply);
    await renderTalk(1);
    sendReady();
  }
  async function pickChoice(c) {
    talkChips = [];
    await addTalkLog('user', c.label);
    talkBusy = true; await renderTalk(1);
    const r = await send({ type: 'CHOICE', action: c.action });
    talkBusy = false;
    talkChips = (Array.isArray(r?.choices) ? r.choices : []).filter((x) => x && !String(x.action).startsWith('panel:')).slice(0, 3);
    if (r?.reply) await addTalkLog('bot', r.reply);
    await renderTalk(1);
  }
  tForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = tInput.value.trim();
    if (!text || talkBusy) return;
    tInput.value = '';
    let body = text;
    let asTalk = talkMode === 'talk';
    if (ASK_ONCE.test(text)) { body = text.replace(ASK_ONCE, '').trim(); asTalk = true; }
    if (body.startsWith('/')) asTalk = false;
    if (!body) { sendReady(); return; }
    setTalkOpen(true);
    talkChips = [];
    await addTalkLog('user', text);
    talkBusy = true; sendReady();
    await renderTalk(1);
    const res = await send({ type: asTalk ? 'TALK' : 'CHAT', text: body });
    await finishReply(res);
  });
  // 다른 탭·패널에서 대화가 쌓이면 펼친 창도 따라간다
  chrome.storage.onChanged.addListener((c, area) => {
    if (area !== 'local') return;
    if (c.chatMode) applyTalkMode(c.chatMode.newValue);
    if (c.chatLog && talk.classList.contains('open') && !talkBusy && Date.now() - selfWrite > 600) renderTalk();
  });

  // ---- 간식 놓기 (어항에 밥 주듯이): 켜 두면 누르는 곳마다 간식이 떨어진다 ----
  let dropping = false;
  function setDropping(on) {
    dropping = on;
    catcher.hidden = !on;
    menu.querySelector('[data-cmd="feed"]').classList.toggle('on', on);
    if (on) say('화면을 누르면 거기에 간식이 떨어져요! (Esc나 간식 버튼으로 끝)');
  }
  catcher.addEventListener('click', async (e) => {
    const res = await chrome.runtime.sendMessage({
      type: 'SNACK_DROP', x: e.clientX / window.innerWidth, y: e.clientY / window.innerHeight
    }).catch(() => null);
    if (!res?.ok) return;
    if (res.result !== 'dropped') { setDropping(false); say(res.reply); }
    else if (!res.hungry) say(res.reply);
  });
  catcher.addEventListener('contextmenu', (e) => { e.preventDefault(); setDropping(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && dropping) setDropping(false); });

  // ---- 보이기: 설정에서 켰고, 캐릭터가 켜져 있고, 패널이 닫혀 있을 때 ----
  async function updateVisibility() {
    const { settings, panelOpen } = await chrome.storage.local.get(['settings', 'panelOpen']);
    const show = settings?.fabEnabled !== false && settings?.shimejiEnabled !== false && !panelOpen;
    host.style.display = show ? '' : 'none';
    if (!show && dropping) setDropping(false);
  }
  chrome.storage.onChanged.addListener((changes) => {
    if (changes.settings || changes.panelOpen) updateVisibility();
    if (changes.shimejiCmd) updateButtons();
    if (changes.dragFree) loadFree();
    // 다른 탭에서 옮긴 위치만 따라간다 (이 탭에서 방금 저장한 건 무시해야 안착 모션이 끊기지 않음)
    if (changes.fabPos?.newValue && JSON.stringify(changes.fabPos.newValue) !== saving) {
      pos = normalize(changes.fabPos.newValue); place(pos, true);
    }
  });
  updateVisibility();
  updateButtons();
  loadFree();
})().catch((err) => console.warn('[Ok87] 시메지 버튼 오류:', err));
