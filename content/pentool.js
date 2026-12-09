// 페이지 위 펜툴 — 지금 보는 웹페이지 위에 흰 막(투명도 조절)을 깔고, 그 위에서 이미지를 따라 그린다(일러스트레이터식 앵커·핸들).
// 서비스 워커가 /펜툴 때 chrome.scripting으로 넣는다. 다시 넣으면 켜기/끄기만 바뀐다(그린 것은 페이지를 새로고침하기 전까지 남음).
// 좌표는 페이지 좌표(스크롤 포함). 페인트 통 · 패스파인더 · 다듬기는 모양을 잠깐 그림(캔버스)으로 그려 계산한 뒤 다시 패스로 바꾼다.
(() => {
  if (window.__ok87Pen) { window.__ok87Pen.toggle(); return; }

  const NS = 'http://www.w3.org/2000/svg';
  const MAX_NODES = 4000;
  const ICON = {
    pen: '<path d="M12 3.5 6.5 9l1.8 8.2h7.4L17.5 9z"/><path d="M12 3.5v7.2"/><circle cx="12" cy="12" r="1.3"/><path d="M8.3 20.5h7.4"/>',
    cursor: '<path d="m5.5 4 13 6.2-5.6 1.7-1.7 5.6z"/>',
    undo: '<path d="M9 14 4.5 9.5 9 5"/><path d="M4.5 9.5h10a5 5 0 0 1 0 10h-3"/>',
    redo: '<path d="m15 14 4.5-4.5L15 5"/><path d="M19.5 9.5h-10a5 5 0 0 0 0 10h3"/>',
    trash: '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 12.5h9l1-12.5"/>',
    download: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M4.5 19.5h15"/>',
    veil: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M4 15 9 10l4 4 2-2 5 5"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    cut: '<circle cx="6" cy="6.5" r="2.5"/><circle cx="6" cy="17.5" r="2.5"/><path d="M8.2 7.8 20 17M8.2 16.2 20 7"/>',
    join: '<path d="M3.5 18 8.5 13M20.5 18l-5-5"/><path d="M8.5 13c1.9-2.4 5.1-2.4 7 0"/><circle cx="12" cy="7" r="1.6"/>',
    bucket: '<path d="m5 11.5 6.5-6.5 7 7-6.5 6.5a2 2 0 0 1-2.8 0L5 14.3a2 2 0 0 1 0-2.8z"/><path d="M5.5 12.5h13M9 3.5l2.5 2.5"/><path d="M20 15.5s1.5 2 1.5 3a1.5 1.5 0 0 1-3 0c0-1 1.5-3 1.5-3z"/>',
    smooth: '<path d="M3.5 16c3-8 6-8 8.5-4s5.5 4 8.5-4"/>',
    rotate: '<path d="M19.5 12a7.5 7.5 0 1 1-2.6-5.7"/><path d="M19.5 4v4h-4"/><circle cx="12" cy="12" r="1.4"/>',
    flipH: '<path d="M12 3.5v17" stroke-dasharray="2 2.2"/><path d="M9 6.5 3.5 17.5H9zM15 6.5l5.5 11H15z"/>',
    flipV: '<path d="M3.5 12h17" stroke-dasharray="2 2.2"/><path d="M6.5 9 17.5 3.5V9zM6.5 15l11 5.5V15z"/>',
    ccw: '<path d="M4.5 12a7.5 7.5 0 1 0 2.6-5.7"/><path d="M4.5 4v4h4"/>',
    cw: '<path d="M19.5 12a7.5 7.5 0 1 1-2.6-5.7"/><path d="M19.5 4v4h-4"/>',
    pause: '<rect x="6.5" y="5" width="3.6" height="14" rx="1.2"/><rect x="13.9" y="5" width="3.6" height="14" rx="1.2"/>',
    ahS: '<path d="M20 12H6M10 7l-5 5 5 5"/>',
    ahE: '<path d="M4 12h14M14 7l5 5-5 5"/>',
    eraser: '<path d="m7.5 19.5-3.3-3.3a2 2 0 0 1 0-2.8l9.2-9.2a2 2 0 0 1 2.8 0l3.6 3.6a2 2 0 0 1 0 2.8L12 18.4"/><path d="M7.5 19.5h12M9 9.2l5.8 5.8"/>',
    sdrop: '<path d="M14.5 5.5 18.5 9.5"/><path d="M16.8 3.2a2.2 2.2 0 0 1 3.1 0l.9.9a2.2 2.2 0 0 1 0 3.1l-2.3 2.3-4-4z"/><path d="M14.6 7.4 6 16l-1.5 3.5L8 18l8.6-8.6"/><path d="M3.5 21h6" stroke-dasharray="2 2"/>',
    wand: '<path d="m4 20 10.5-10.5M12.5 7.5l2 2"/><path d="M17 3.5v3M15.5 5h3M20 9.5v2M19 10.5h2M9.5 3.5v2M8.5 4.5h2"/>',
    send: '<path d="M20.5 3.5 10 14M20.5 3.5 14 20.5l-4-6.5-6.5-4z"/>',
    help: '<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.4a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.1-2.4 3.6"/><circle cx="12" cy="16.9" r=".6" fill="currentColor"/>',
    memo: '<path d="M6 3.5h9l3.5 3.5v13.5H6z"/><path d="M14.5 3.5V7.5h4M9 12h6M9 15.5h4"/>',
    map: '<circle cx="12" cy="12" r="2.6"/><circle cx="4.8" cy="6" r="1.8"/><circle cx="19.2" cy="6" r="1.8"/><circle cx="5.5" cy="18.5" r="1.8"/><circle cx="18.5" cy="18.5" r="1.8"/><path d="m6.3 7.2 3.6 3.1M17.7 7.2l-3.6 3.1M7 17.2l3.1-3.1M17 17.2l-3.1-3.1"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    grip: '<circle cx="9" cy="6.5" r="1.3"/><circle cx="15" cy="6.5" r="1.3"/><circle cx="9" cy="12" r="1.3"/><circle cx="15" cy="12" r="1.3"/><circle cx="9" cy="17.5" r="1.3"/><circle cx="15" cy="17.5" r="1.3"/>',
    tabs: '<rect x="3.5" y="7" width="17" height="12.5" rx="2.5"/><path d="M3.5 10.5h17M7 7V5.2a.7.7 0 0 1 .7-.7h4.6a.7.7 0 0 1 .7.7V7"/>',
    pencil: '<path d="M4 20l1.2-4.6L16 4.6a2 2 0 0 1 2.8 0l.6.6a2 2 0 0 1 0 2.8L8.6 18.8z"/><path d="m14.5 6 3.5 3.5"/>',
    shape: '<rect x="3.5" y="11" width="9" height="9" rx="1.5"/><circle cx="16" cy="8" r="4.5"/>',
    text: '<path d="M5 6.5V4.5h14v2M12 4.5v15M9 19.5h6"/>',
    magnet: '<path d="M6 4.5v7a6 6 0 0 0 12 0v-7"/><path d="M6 8.5h3.5M14.5 8.5H18M9.5 4.5v7a2.5 2.5 0 0 0 5 0v-7"/>',
    eye: '<path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.6"/>',
    eyeOff: '<path d="M3.5 3.5l17 17M10.6 5.6A9.7 9.7 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-2.6 3.4M6.2 7.4C3.9 9.1 2.5 12 2.5 12s3.5 6.5 9.5 6.5c1.5 0 2.8-.4 4-1"/>',
    lock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
    unlock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 7.7-1.5"/>',
    aL: '<path d="M4 3.5v17"/><rect x="7" y="6" width="11" height="4" rx="1"/><rect x="7" y="14" width="7" height="4" rx="1"/>',
    aC: '<path d="M12 3.5v17"/><rect x="5.5" y="6" width="13" height="4" rx="1"/><rect x="8" y="14" width="8" height="4" rx="1"/>',
    aR: '<path d="M20 3.5v17"/><rect x="6" y="6" width="11" height="4" rx="1"/><rect x="10" y="14" width="7" height="4" rx="1"/>',
    aT: '<path d="M3.5 4h17"/><rect x="6" y="7" width="4" height="11" rx="1"/><rect x="14" y="7" width="4" height="7" rx="1"/>',
    aM: '<path d="M3.5 12h17"/><rect x="6" y="5.5" width="4" height="13" rx="1"/><rect x="14" y="8" width="4" height="8" rx="1"/>',
    aB: '<path d="M3.5 20h17"/><rect x="6" y="6" width="4" height="11" rx="1"/><rect x="14" y="10" width="4" height="7" rx="1"/>',
    dH: '<path d="M3.5 4v16M20.5 4v16"/><rect x="9.5" y="7" width="5" height="10" rx="1"/>',
    dV: '<path d="M4 3.5h16M4 20.5h16"/><rect x="7" y="9.5" width="10" height="5" rx="1"/>',
    copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5v-2a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2"/>',
    panel: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M14.5 4.5v15"/>',
    drop: '<path d="m14 6 4 4M5 19l1-4 8.5-8.5a2.1 2.1 0 0 1 3 3L9 18z"/><path d="m16.5 4 3.5 3.5"/>',
    front: '<rect x="8" y="8" width="11" height="11" rx="2" fill="currentColor"/><path d="M5 15V6a1 1 0 0 1 1-1h9"/>',
    up: '<rect x="9" y="9" width="10" height="10" rx="2" fill="currentColor"/><rect x="5" y="5" width="10" height="10" rx="2"/>',
    down: '<rect x="5" y="5" width="10" height="10" rx="2" fill="currentColor"/><rect x="9" y="9" width="10" height="10" rx="2"/>',
    back: '<rect x="5" y="5" width="11" height="11" rx="2" fill="currentColor"/><path d="M19 9v9a1 1 0 0 1-1 1H9"/>',
    unite: '<path d="M4 4h10v5h6v11H10v-5H4z" fill="currentColor"/>',
    minus: '<path d="M4 4h10v5h-5v6H4z" fill="currentColor"/><rect x="10" y="10" width="10" height="10" stroke-dasharray="2 2"/>',
    inter: '<rect x="4" y="4" width="10" height="10"/><rect x="10" y="10" width="10" height="10"/><rect x="10" y="10" width="4" height="4" fill="currentColor"/>',
    excl: '<path d="M4 4h10v6h-4v4H4zM20 20H10v-6h4v-4h6z" fill="currentColor"/>',
    divide: '<rect x="4" y="4" width="10" height="10"/><rect x="10" y="10" width="10" height="10"/><path d="M10 10h4v4h-4z" fill="currentColor"/><path d="M5.5 5.5l3 3M15.5 15.5l3 3"/>'
  };
  const ic = (n, s = 18) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${ICON[n]}</svg>`;

  // ---------- 화면 ----------
  const host = document.createElement('div');
  host.id = 'ok87-pen-host';
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483646;';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>
    :host { all: initial; }
    * { box-sizing: border-box; font-family: Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", system-ui, sans-serif; }
    .wrap { position: fixed; inset: 0; animation: fade .28s ease both; }
    @keyframes fade { from { opacity: 0; } }
    .veil { position: absolute; inset: 0; background: #fff; transition: opacity .18s ease; }
    svg.cv { position: absolute; inset: 0; width: 100%; height: 100%; touch-action: none; user-select: none; cursor: crosshair; }
    svg.cv.select { cursor: default; } svg.cv.select .art path { cursor: move; } svg.cv.closing { cursor: cell; }
    svg.cv.cut, svg.cv.cut .art path { cursor: crosshair; }
    svg.cv.bucket, svg.cv.bucket .art path { cursor: copy; }
    svg.cv.editing .art path { cursor: copy; }
    .outline { fill: none; stroke: #3b5287; stroke-width: 1.25; pointer-events: none; }
    .outline.more { stroke-dasharray: 5 3; }
    .outline.edit { stroke: #5a73a6; stroke-width: 2.5; opacity: .35; }
    .rubber { fill: none; stroke: #3b5287; stroke-width: 1; stroke-dasharray: 4 4; pointer-events: none; opacity: .85; }
    .marq { fill: rgba(59,82,135,.08); stroke: #3b5287; stroke-width: 1; stroke-dasharray: 4 3; pointer-events: none; }
    .hline { stroke: #3b5287; stroke-width: 1; pointer-events: none; opacity: .8; }
    .anchor { fill: #fff; stroke: #3b5287; stroke-width: 1.5; cursor: move; }
    .anchor.on { fill: #3b5287; } .anchor.first { stroke-width: 2.5; } .anchor.first.hot { fill: #a3b3d2; stroke-width: 3; }
    .handle { fill: #3b5287; stroke: #fff; stroke-width: 1; cursor: pointer; }
    .anchor:hover, .handle:hover { stroke-width: 2.5; }
    .born { animation: pop .26s cubic-bezier(.34,1.56,.64,1) both; transform-box: fill-box; transform-origin: center; }
    @keyframes pop { from { transform: scale(0); } }
    .bbox { fill: none; stroke: #7b90bb; stroke-width: 1; stroke-dasharray: 3 3; pointer-events: none; }
    .rotline { stroke: #7b90bb; stroke-width: 1; pointer-events: none; }
    .rot { fill: #fff; stroke: #3b5287; stroke-width: 1.5; cursor: grab; transition: fill .15s; } .rot:hover { fill: #3b5287; }
    .deg { fill: #3b5287; font-size: 12px; font-weight: 700; paint-order: stroke; stroke: #fff; stroke-width: 3px; pointer-events: none; }
    .angbox { display: flex; align-items: center; flex: 1; height: 30px; padding: 0 8px; border: 1px solid #c5d0e5; border-radius: 9px; background: #fff; transition: border-color .15s, box-shadow .15s; }
    .angbox:focus-within { border-color: #3b5287; box-shadow: 0 0 0 3px rgba(59,82,135,.16); }
    .angbox input { width: 100%; min-width: 0; border: 0; outline: 0; font: inherit; font-size: 13px; font-weight: 600; color: #172238; background: transparent; }
    .angbox span { color: #7b90bb; font-weight: 700; }
    .pivot { fill: none; stroke: #3b5287; stroke-width: 1.5; pointer-events: none; }
    svg.cv.rotate, svg.cv.rotate .art path { cursor: alias; }
    .lbl2 { width: 40px; flex: none; color: #5a73a6; font-size: 11px; font-weight: 600; }
    select.i-font { flex: 1; height: 30px; border: 1px solid #c5d0e5; border-radius: 9px; padding: 0 6px; font: inherit; font-size: 12px; color: #172238; background: #fff; }
    .t-bold.on { background: #3b5287; color: #fff; }
    .icons .b small { font-size: 10.5px; font-weight: 600; margin-left: 2px; }
    .guide { stroke: #c4566d; stroke-width: 1; pointer-events: none; }
    .gdot { fill: #c4566d; pointer-events: none; }
    .pencil-live { fill: none; stroke-linecap: round; stroke-linejoin: round; pointer-events: none; opacity: .85; }
    svg.cv.pencil { cursor: crosshair; } svg.cv.text { cursor: text; } svg.cv.shape { cursor: crosshair; }
    .tin { position: absolute; min-width: 40px; padding: 0 2px; border: 0; outline: 1.5px dashed #3b5287; outline-offset: 3px; background: rgba(255,255,255,.4); color: #172238; line-height: 1.15; }
    .layers { display: flex; flex-direction: column; gap: 2px; max-height: 220px; overflow: auto; }
    .ly { display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 4px 0 6px; border-radius: 8px; cursor: pointer; font-size: 12px; color: #243556; transition: background .12s; }
    .ly:hover { background: #f0f3f9; } .ly.on { background: #e4e9f3; } .ly.hid { opacity: .45; }
    .ly .lsw { width: 16px; height: 16px; border-radius: 5px; border: 1px solid rgba(23,34,56,.15); flex: none; }
    .ly .lnm { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .ly .lg { font-size: 9.5px; font-weight: 700; color: #fff; background: #7b90bb; border-radius: 4px; padding: 0 4px; }
    .ly button { width: 22px; height: 22px; display: grid; place-items: center; border: 0; border-radius: 6px; background: transparent; color: #7b90bb; cursor: pointer; padding: 0; }
    .ly button:hover { background: #fff; color: #243556; } .ly button.act { color: #3b5287; }
    .pill { position: absolute; left: 50%; bottom: 18px; transform: translateX(-50%); display: none; align-items: center; gap: 8px; height: 38px; padding: 0 8px 0 13px; border-radius: 999px;
      font: inherit; color: #243556; cursor: pointer; pointer-events: auto; transition: transform .25s cubic-bezier(.34,1.56,.64,1), box-shadow .2s; }
    .pill:hover { transform: translateX(-50%) translateY(-2px); } .pill:active { transform: translateX(-50%) scale(.96); }
    .pill svg { color: #3b5287; } .pill span { font-size: 12.5px; color: #5a73a6; }
    .pill b { height: 26px; display: grid; place-items: center; padding: 0 11px; border-radius: 999px; background: #3b5287; color: #fff; font-size: 12px; }
    .pill kbd { font: 600 10.5px/1 inherit; color: #7b90bb; margin-right: 4px; }
    .wrap.paused { animation: none; } .wrap.paused > :not(.pill):not(.toast) { display: none !important; }
    .wrap.paused .pill { display: flex; animation: pillIn .4s cubic-bezier(.34,1.56,.64,1) both; }
    @keyframes pillIn { from { opacity: 0; transform: translateX(-50%) translateY(16px) scale(.9); } }
    .b.sm.on { background: #3b5287; color: #fff; }
    .ahb { margin-left: 2px; } .dashk { flex: 1; }
    .er-ring { fill: rgba(196,86,109,.08); stroke: #c4566d; stroke-width: 1; pointer-events: none; }
    .er-trail { fill: none; stroke: rgba(196,86,109,.28); stroke-linecap: round; stroke-linejoin: round; pointer-events: none; }
    svg.cv.erase { cursor: none; } svg.cv.sdrop { cursor: copy; } svg.cv.trace { cursor: cell; }
    .sendpop button small { margin-left: auto; color: #7b90bb; font-size: 10.5px; }
    .sendpop .ico { width: 16px; height: 16px; flex: none; color: #3b5287; display: grid; place-items: center; }
    .help-back { position: absolute; inset: 0; display: none; place-items: center; background: rgba(23,34,56,.22); backdrop-filter: blur(3px); z-index: 40; }
    .help-back.show { display: grid; animation: fade .2s ease both; }
    .help { width: min(820px, calc(100vw - 40px)); max-height: calc(100vh - 60px); overflow: auto; padding: 18px 20px 20px; border-radius: 18px; animation: pop .3s cubic-bezier(.34,1.56,.64,1) both; }
    .hh { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; } .hh h4 { margin: 0; font-size: 16px; color: #172238; }
    .hg { columns: 3 230px; column-gap: 22px; }
    .hs { break-inside: avoid; margin-bottom: 14px; } .hs h6 { margin: 0 0 6px; font-size: 11px; font-weight: 700; color: #5a73a6; letter-spacing: .04em; }
    .hr { display: flex; justify-content: space-between; gap: 10px; padding: 3px 0; font-size: 12px; color: #243556; border-bottom: 1px dashed #eef1f7; }
    .hr span:last-child { white-space: nowrap; } .hr kbd { display: inline-block; min-width: 18px; padding: 1px 5px; margin-left: 2px; border-radius: 5px; background: #eef1f7; color: #2f4470; font: 600 10.5px/1.5 inherit; text-align: center; box-shadow: inset 0 -1px 0 #d6deec; }
    .grip { display: grid; place-items: center; width: 18px; height: 34px; margin-right: 1px; color: #a3b3d2; cursor: grab; border-radius: 8px; touch-action: none; transition: color .15s, background .15s; }
    .grip:hover { color: #3b5287; background: #f0f3f9; } .grip:active, .moving .grip { cursor: grabbing; }
    .bar.moved { transform: none; animation: none; }
    .moving { transition: none !important; box-shadow: 0 2px 4px rgba(23,34,56,.1), 0 24px 48px -12px rgba(23,34,56,.42) !important; }
    .pgrip { display: grid; place-items: center; height: 14px; margin: -6px -4px 4px; cursor: grab; border-radius: 8px; touch-action: none; }
    .pgrip i { width: 34px; height: 4px; border-radius: 4px; background: #d6deec; transition: background .15s, width .2s cubic-bezier(.34,1.56,.64,1); }
    .pgrip:hover i, .moving .pgrip i { background: #7b90bb; width: 44px; } .pgrip:active { cursor: grabbing; }
    .panel.moved { right: auto; }
    .smpop { position: absolute; z-index: 30; width: 260px; padding: 12px 12px 10px; border-radius: 14px; animation: pop .22s cubic-bezier(.34,1.56,.64,1) both; }
    .smpop[hidden], .xpop[hidden] { display: none; }
    .xpop { position: absolute; z-index: 31; width: 290px; padding: 13px 13px 10px; border-radius: 14px; animation: pop .22s cubic-bezier(.34,1.56,.64,1) both; }
    .xpop b { display: block; font-size: 13px; color: #172238; } .xpop p { margin: 4px 0 10px; font-size: 11.5px; line-height: 1.5; color: #5a73a6; }
    .xpop .b.x-yes { background: #c4566d; } .xpop .b.x-yes:hover { background: #a9435a; } .xpop .ghost { color: #5a73a6; }
    .smpop h6 { display: flex; flex-direction: column; gap: 2px; margin: 0 0 8px; font-size: 12px; font-weight: 700; color: #243556; }
    .smpop h6 small { font-size: 10.5px; font-weight: 500; color: #7b90bb; }
    .smpop .row { display: flex; align-items: center; gap: 10px; } .smpop input { flex: 1; } .smpop input:focus { outline: none; }
    .smc { min-width: 62px; text-align: right; font-variant-numeric: tabular-nums; } .smc b { font-size: 15px; color: #3b5287; } .smc small { font-size: 11px; color: #7b90bb; margin-left: 2px; }
    .smb { display: flex; justify-content: flex-end; gap: 6px; margin-top: 10px; } .smb .ghost { color: #5a73a6; }
    .tabmenu { position: absolute; z-index: 30 !important; width: 280px; max-height: 340px; overflow: auto; padding: 6px; border-radius: 14px; z-index: 3; animation: pop .22s cubic-bezier(.34,1.56,.64,1) both; transform-origin: top; scrollbar-width: thin; }
    @keyframes pop { from { opacity: 0; transform: translateY(-6px) scale(.97); } }
    .tabmenu[hidden] { display: none; }
    .tabmenu h6 { margin: 4px 8px 6px; font-size: 11px; font-weight: 700; color: #5a73a6; letter-spacing: .03em; }
    .tabmenu button { display: flex; align-items: center; gap: 9px; width: 100%; height: 34px; padding: 0 8px; border: 0; border-radius: 9px; background: transparent; color: #243556; font: inherit; font-size: 12.5px; text-align: left; cursor: pointer; transition: background .12s; }
    .tabmenu button:hover { background: #f0f3f9; } .tabmenu button.cur { background: #e4e9f3; font-weight: 600; } .tabmenu button:disabled { opacity: .4; cursor: default; }
    .tabmenu img, .tabmenu .fv { width: 16px; height: 16px; border-radius: 4px; flex: none; background: #e4e9f3; }
    .tabmenu .tt { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .tabmenu .pn { flex: none; font-size: 10px; font-weight: 700; color: #fff; background: #3b5287; border-radius: 5px; padding: 1px 5px; }
    .tabmenu .tip { margin: 6px 8px 2px; font-size: 11px; color: #7b90bb; line-height: 1.5; }
    .ripple { fill: none; stroke: #3b5287; stroke-width: 2; pointer-events: none; animation: rip .5s ease-out both; transform-box: fill-box; transform-origin: center; }
    @keyframes rip { from { opacity: .8; transform: scale(.2); } to { opacity: 0; transform: scale(1.6); } }

    .glass { background: rgba(255,255,255,.88); backdrop-filter: blur(16px) saturate(1.4); border: 1px solid #e4e9f3;
      box-shadow: 0 1px 2px rgba(23,34,56,.08), 0 14px 36px -10px rgba(23,34,56,.32); color: #243556; font-size: 12.5px; }
    .bar { position: absolute; left: 50%; top: 14px; transform: translateX(-50%); display: flex; align-items: center; gap: 3px; padding: 6px; border-radius: 16px;
      width: max-content; max-width: calc(100vw - 24px); flex-wrap: wrap; justify-content: center; white-space: nowrap; animation: drop .42s cubic-bezier(.34,1.56,.64,1) both; }
    .bar > * { flex: none; } svg { flex: none; }
    @keyframes drop { from { opacity: 0; transform: translate(-50%, -14px); } }
    .b { display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 34px; min-width: 34px; padding: 0 8px; border: 0; border-radius: 10px;
      background: transparent; color: #2f4470; font: inherit; font-weight: 600; cursor: pointer; transition: background .15s, color .15s, transform .22s cubic-bezier(.34,1.56,.64,1); }
    .b:hover { background: #f0f3f9; } .b:focus { outline: none; } .b:focus-visible { box-shadow: 0 0 0 2px rgba(59,82,135,.35); } .b:active { transform: scale(.92); } .b:disabled { opacity: .32; pointer-events: none; }
    .b.on { background: #3b5287; color: #fff; box-shadow: 0 6px 16px -8px rgba(59,82,135,.9); }
    .b.primary { background: #3b5287; color: #fff; padding: 0 13px; } .b.primary:hover { background: #2f4470; }
    .b.sm { height: 30px; min-width: 30px; padding: 0 6px; }
    .sep { width: 1px; height: 20px; margin: 0 4px; background: #d6deec; }
    .zoom { display: flex; align-items: center; gap: 1px; }
    .zoom .b { min-width: 26px; height: 26px; padding: 0; font-size: 16px; font-weight: 500; }
    button.o-zoom { width: 46px; height: 26px; border: 0; border-radius: 8px; background: transparent; color: #243556; font: inherit; font-weight: 600; font-size: 12px; cursor: pointer; }
    button.o-zoom:hover { background: #f0f3f9; }

    .panel { position: absolute; right: 14px; top: 70px; width: 236px; max-height: calc(100vh - 140px); overflow: auto; padding: 12px 12px 10px; border-radius: 16px;
      transition: opacity .2s, transform .3s cubic-bezier(.34,1.56,.64,1); animation: slide .42s cubic-bezier(.34,1.56,.64,1) both; scrollbar-width: thin; }
    @keyframes slide { from { opacity: 0; transform: translateX(14px); } }
    .panel.off { opacity: 0; transform: translateX(20px); pointer-events: none; }
    .sec { padding: 8px 0; border-top: 1px solid #eef1f7; } .sec:first-child { border-top: 0; padding-top: 0; }
    .sec h5 { display: flex; align-items: center; justify-content: space-between; margin: 0 0 7px; font-size: 11px; font-weight: 700; letter-spacing: .03em; color: #5a73a6; }
    .sec h5 small { font-weight: 600; color: #7b90bb; letter-spacing: 0; }
    .row { display: flex; align-items: center; gap: 7px; } .row + .row { margin-top: 7px; }
    input[type=range] { flex: 1; min-width: 0; accent-color: #3b5287; margin: 0; }
    .num { width: 34px; text-align: right; font-variant-numeric: tabular-nums; font-weight: 600; color: #243556; font-size: 12px; }
    .slot { position: relative; width: 28px; height: 28px; border-radius: 8px; border: 1px solid #c5d0e5; cursor: pointer; flex: none; transition: box-shadow .15s, transform .2s cubic-bezier(.34,1.56,.64,1); }
    .slot input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; border: 0; padding: 0; }
    .slot.act { box-shadow: 0 0 0 2px #fff, 0 0 0 4px #3b5287; }
    .slot:hover { transform: scale(1.06); }
    .slot small { position: absolute; left: 50%; bottom: -15px; transform: translateX(-50%); font-size: 9.5px; color: #7b90bb; font-weight: 600; }
    .seg { display: flex; flex: 1; padding: 2px; border-radius: 9px; background: #f0f3f9; }
    .seg button { flex: 1; height: 24px; border: 0; border-radius: 7px; background: transparent; color: #5a73a6; font: inherit; font-size: 11.5px; font-weight: 600; cursor: pointer; transition: all .15s; }
    .seg button.on { background: #fff; color: #172238; box-shadow: 0 1px 3px rgba(23,34,56,.14); }
    .gedit { margin-top: 8px; }
    .gbar { position: relative; height: 22px; border-radius: 7px; cursor: copy; border: 1px solid #d6deec;
      background: repeating-conic-gradient(#e4e9f3 0 25%, #fff 0 50%) 0 0 / 10px 10px; overflow: hidden; }
    .gfill { position: absolute; inset: 0; }
    .gstops { position: relative; height: 22px; margin: 2px 0 6px; }
    .gstop { position: absolute; top: 2px; width: 14px; height: 18px; margin-left: -7px; padding: 0; border: 0; background: none; cursor: grab; touch-action: none; transition: transform .2s cubic-bezier(.34,1.56,.64,1), opacity .15s; }
    .gstop::before { content: ''; position: absolute; left: 3px; top: -3px; width: 8px; height: 8px; background: #fff; border: 1.5px solid #7b90bb; border-bottom: 0; border-right: 0; transform: rotate(45deg); }
    .gstop i { position: absolute; left: 0; top: 3px; width: 14px; height: 14px; border-radius: 4px; border: 2px solid #fff; box-shadow: 0 0 0 1px #7b90bb, 0 2px 5px rgba(23,34,56,.2); }
    .gstop.on i { box-shadow: 0 0 0 2px #3b5287, 0 3px 8px rgba(23,34,56,.3); } .gstop.on { transform: scale(1.12); }
    .gstop.out { opacity: .3; transform: translateY(8px); }
    .gstop.born { animation: pop .3s cubic-bezier(.34,1.56,.64,1) both; }
    .gprev { flex: 1; height: 28px; border-radius: 8px; border: 1px solid #e4e9f3; }
    .sws { display: grid; grid-template-columns: repeat(7, 1fr); gap: 5px; }
    .sws button { aspect-ratio: 1; border-radius: 7px; border: 1px solid rgba(23,34,56,.12); cursor: pointer; padding: 0; transition: transform .2s cubic-bezier(.34,1.56,.64,1); }
    .sws button:hover { transform: scale(1.15); }
    .sws .dropper { display: grid; place-items: center; background: #f0f3f9; color: #3b5287; }
    .empty { font-size: 11px; color: #7b90bb; line-height: 1.45; margin: 6px 0 0; }
    .icons { display: flex; gap: 2px; } .icons .b { flex: 1; }

    .hint { position: absolute; left: 50%; bottom: 18px; transform: translateX(-50%); display: flex; gap: 14px; padding: 8px 16px; border-radius: 999px;
      background: #3b5287; color: #fff; font-size: 12px; white-space: nowrap; box-shadow: 0 10px 30px -10px rgba(23,34,56,.55); pointer-events: none; }
    .hint b { font-weight: 700; } .hint kbd { display: inline-block; padding: 0 5px; margin: 0 2px; border-radius: 4px; background: rgba(255,255,255,.2); font: inherit; font-size: 11px; font-weight: 700; }
    .toast { position: absolute; left: 50%; top: 70px; transform: translate(-50%, -8px); opacity: 0; padding: 8px 14px; border-radius: 10px; background: #fff; color: #243556;
      border: 1px solid #e4e9f3; box-shadow: 0 12px 30px -10px rgba(23,34,56,.35); font-size: 12.5px; transition: all .26s cubic-bezier(.34,1.56,.64,1); pointer-events: none; }
    .toast.show { opacity: 1; transform: translate(-50%, 0); }
    .dlg-back { position: absolute; inset: 0; display: none; place-items: center; background: rgba(23,34,56,.18); backdrop-filter: blur(2px); }
    .dlg-back.show { display: grid; animation: fade .2s ease both; }
    .dlg { width: 340px; padding: 18px; border-radius: 18px; background: #fff; border: 1px solid #e4e9f3; box-shadow: 0 24px 60px -16px rgba(23,34,56,.45); color: #243556; animation: drop2 .36s cubic-bezier(.34,1.56,.64,1) both; }
    @keyframes drop2 { from { opacity: 0; transform: translateY(10px) scale(.97); } }
    .dlg h4 { margin: 0 0 4px; font-size: 15px; font-weight: 700; } .dlg p { margin: 0 0 12px; font-size: 12px; color: #5a73a6; }
    .dlg .field { display: flex; align-items: center; height: 38px; border: 1px solid #c5d0e5; border-radius: 10px; padding: 0 10px; transition: border-color .15s, box-shadow .15s; }
    .dlg .field:focus-within { border-color: #3b5287; box-shadow: 0 0 0 3px rgba(59,82,135,.18); }
    .dlg input { flex: 1; min-width: 0; border: 0; outline: 0; font: inherit; font-size: 14px; color: #172238; background: transparent; }
    .dlg .ext { color: #7b90bb; font-size: 13px; font-weight: 600; }
    .dlg .seg { margin-top: 10px; }
    .dlg .row2 { display: flex; justify-content: flex-end; gap: 6px; margin-top: 14px; }
    .dlg .b.ghost { color: #5a73a6; }
  </style>
  <div class="wrap">
    <div class="veil"></div>
    <svg class="cv" xmlns="${NS}"><defs class="defs"></defs><g class="world"><g class="art"></g><g class="ui"></g></g></svg>
    <div class="bar glass">
      <span class="grip" title="끌어서 막대 옮기기 · 두 번 누르면 제자리">${ic('grip', 16)}</span>
      <button class="b tool" data-tool="pen" title="펜 (P)">${ic('pen')}</button>
      <button class="b tool" data-tool="pencil" title="연필 (N) · 손으로 그리면 자동으로 매끈하게">${ic('pencil')}</button>
      <button class="b tool" data-tool="shape" title="도형 (M) · 사각형 · 원 · 다각형 · 별 (Shift 정비율, Alt 가운데부터)">${ic('shape')}</button>
      <button class="b tool" data-tool="text" title="글자 (T) · 클릭하고 입력 → 윤곽선 패스로">${ic('text')}</button>
      <button class="b tool" data-tool="erase" title="지우개 (E) · 지나간 곳의 패스를 지워요 · [ ] 크기">${ic('eraser')}</button>
      <button class="b tool" data-tool="trace" title="이미지 따기 · 페이지 그림을 클릭하면 색별 벡터로">${ic('wand')}</button>
      <button class="b tool" data-tool="sdrop" title="스타일 스포이드 (I) · 다른 패스를 클릭해 색·굵기·효과 가져오기">${ic('sdrop')}</button>
      <button class="b tool" data-tool="select" title="선택 (A) · 빈 곳 끌기 = 범위 선택 · Shift+클릭 여러 개 · 더블클릭 = 패스 편집">${ic('cursor')}</button>
      <button class="b tool" data-tool="rotate" title="회전 (R) · 클릭 = 중심점, 끌기 = 돌리기, Alt+끌기 = 복사본 돌리기">${ic('rotate')}</button>
      <button class="b tool" data-tool="cut" title="가위 (C) · 앵커나 선 위를 클릭해 자르기">${ic('cut')}</button>
      <button class="b tool" data-tool="bucket" title="페인트 통 (K) · 선으로 둘러싸인 칸을 클릭해 채우기">${ic('bucket')}</button>
      <i class="sep"></i>
      <button class="b b-join" title="잇기 (Ctrl+J) · 두 열린 패스를 연결, 하나면 닫기">${ic('join')}</button>
      <button class="b b-snap on" title="스마트 가이드 (다른 점에 착 붙기)">${ic('magnet')}</button>
      <button class="b b-smooth" title="다듬기 (Shift+S) · 슬라이더로 앵커 수를 정해 매끈하게">${ic('smooth')}</button>
      <i class="sep"></i>
      <span class="zoom" title="확대 · 축소 (Ctrl+휠, 터치패드 오므리기)"><button class="b z-out">−</button><button class="o-zoom" title="100%로">100%</button><button class="b z-in">+</button></span>
      <i class="sep"></i>
      <button class="b b-undo" title="되돌리기 (Ctrl+Z)">${ic('undo', 16)}</button>
      <button class="b b-redo" title="다시 하기 (Ctrl+Shift+Z)">${ic('redo', 16)}</button>
      <button class="b b-clear" title="전부 지우기">${ic('trash', 16)}</button>
      <button class="b b-copy" title="SVG 코드 복사">${ic('copy', 16)}</button>
      <button class="b b-pause" title="잠깐 끄기 (Alt+P) · 그림은 그대로 두고 페이지를 원래처럼 쓰기">${ic('pause', 16)}</button>
      <button class="b b-send" title="메모나 마인드맵으로 보내기">${ic('send', 16)}</button>
      <button class="b b-help" title="단축키 안내 (?)">${ic('help', 16)}</button>
      <button class="b b-tabs" title="탭 이동 (그림은 탭마다 그대로 남고, Ctrl+C/V는 탭끼리 됩니다)">${ic('tabs', 16)}</button>
      <button class="b b-panel on" title="속성 패널">${ic('panel', 16)}</button>
      <button class="b primary b-export" title="저장 (Ctrl+S) · SVG / PNG">${ic('download', 15)}저장</button>
      <button class="b b-close" title="닫기 (그린 것을 모두 지움 · 남기려면 잠깐 끄기 Alt+P)">${ic('close', 16)}</button>
    </div>

    <div class="tabmenu glass" hidden></div>
    <div class="sendpop tabmenu glass" hidden></div>
    <div class="help-back"><div class="help glass"><div class="hh"><h4>단축키</h4><button class="b sm h-x">${ic('close', 14)}</button></div><div class="hg"></div></div></div>
    <div class="xpop glass" hidden><b>펜툴을 닫을까요?</b><p>그린 것이 모두 지워져요. 남겨 두려면 잠깐 끄기를 쓰세요.</p>
      <div class="smb"><button class="b sm ghost x-pause">${ic('pause', 14)} 잠깐 끄기</button><span style="flex:1"></span><button class="b sm ghost x-no">취소</button><button class="b sm primary x-yes">지우고 닫기</button></div></div>
    <div class="smpop glass" hidden><h6>다듬기 <small>왼쪽으로 갈수록 점이 줄고 매끈해져요</small></h6>
      <div class="row"><input type="range" class="i-smn" step="1"><span class="smc"><b class="o-smn">0</b><small class="o-smt"></small></span></div>
      <div class="smb"><button class="b sm ghost sm-reset" title="다듬기 전 원래 모양으로 (슬라이더 끝까지)">${ic('undo', 14)} 원래대로</button><span style="flex:1"></span><button class="b sm ghost sm-no">취소</button><button class="b sm primary sm-ok">적용</button></div></div>
    <aside class="panel glass">
      <div class="pgrip" title="끌어서 패널 옮기기 · 두 번 누르면 제자리"><i></i></div>
      <div class="sec ctx-shape"><h5>도형</h5>
        <div class="row"><div class="seg skind"><button data-v="rect">사각형</button><button data-v="ellipse">원</button><button data-v="poly">다각형</button><button data-v="star">별</button></div></div>
        <div class="row so-r"><span class="lbl2">모서리</span><input type="range" class="i-rad" min="0" max="120" step="1" value="0"><span class="num o-rad">0</span></div>
        <div class="row so-n"><span class="lbl2">꼭짓점</span><input type="range" class="i-sides" min="3" max="12" step="1" value="6"><span class="num o-sides">6</span></div>
        <div class="row so-in"><span class="lbl2">안쪽</span><input type="range" class="i-inner" min="15" max="90" step="1" value="45"><span class="num o-inner">45%</span></div></div>
      <div class="sec ctx-erase"><h5>지우개 <small>[ ] 크기</small></h5>
        <div class="row"><span class="lbl2">크기</span><input type="range" class="i-er" min="2" max="80" step="1" value="12"><span class="num o-er">12</span></div></div>
      <div class="sec ctx-trace"><h5>이미지 따기 <small>그림을 클릭</small></h5>
        <div class="row"><span class="lbl2">색 수</span><input type="range" class="i-tk" min="1" max="8" step="1" value="4"><span class="num o-tk">4</span></div>
        <div class="row"><span class="lbl2">디테일</span><input type="range" class="i-td" min="1" max="5" step="1" value="3"><span class="num o-td">3</span></div>
        <div class="row"><button class="b sm t-bg on" title="가장자리에 많은 색(배경)은 빼고 따기">배경 빼기</button></div></div>
      <div class="sec ctx-text"><h5>글자 <small>입력 후 Enter</small></h5>
        <div class="row"><select class="i-font"><option value='Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif'>고딕</option><option value='"Nanum Myeongjo", "AppleMyungjo", Batang, serif'>명조</option><option value='"Cascadia Code", Consolas, monospace'>고정폭</option><option value="page">이 페이지 글꼴</option></select><button class="b sm t-bold" title="굵게"><b>B</b></button></div>
        <div class="row"><span class="lbl2">크기</span><input type="range" class="i-fsize" min="10" max="200" step="1" value="48"><span class="num o-fsize">48</span></div></div>
      <div class="sec"><h5>배경 <small>Shift+[ ]</small></h5>
        <div class="row">${ic('veil', 16)}<input type="range" class="i-veil" min="0" max="100" step="1"><span class="num o-veil"></span></div></div>
      <div class="sec"><h5>선 <small>굵기 [ ]</small></h5>
        <div class="row"><label class="slot" data-slot="stroke"><input type="color" class="i-stroke"></label><input type="range" class="i-sw" min="0" max="30" step="0.5"><span class="num o-sw"></span></div>
        <div class="row"><div class="seg prof" title="선 굵기 모양 (열린 선)"><button data-v="">균일</button><button data-v="both">양끝</button><button data-v="start">시작</button><button data-v="end">끝</button><button data-v="mid">허리</button></div></div>
        <div class="row"><div class="seg dashk" title="선 모양"><button data-v="">실선</button><button data-v="dash">파선</button><button data-v="dot">점선</button></div>
          <button class="b sm ahb" data-a="s" title="시작 화살표">${ic('ahS', 16)}</button><button class="b sm ahb" data-a="e" title="끝 화살표">${ic('ahE', 16)}</button></div></div>
      <div class="sec"><h5>채우기</h5>
        <div class="row"><div class="seg fkind"><button data-v="none">없음</button><button data-v="solid">단색</button><button data-v="linear">선형</button><button data-v="radial">원형</button></div></div>
        <div class="row frow sonly"><label class="slot" data-slot="fa"><input type="color" class="i-fa"></label></div>
        <div class="gonly gedit">
          <div class="gbar" title="가운데를 클릭하면 색이 늘어납니다 · 점을 끌어 옮기고, 아래로 끌어내면 빠집니다"><div class="gfill"></div></div>
          <div class="gstops"></div>
          <div class="row"><label class="slot" data-slot="stop" title="고른 색 지점의 색"><input type="color" class="i-stop"></label><input type="range" class="i-sop" min="0" max="100" step="1" title="이 지점 투명도"><span class="num o-sop"></span></div>
          <div class="row"><button class="b sm g-del" title="고른 색 지점 빼기 (Del)">빼기</button><button class="b sm g-rev" title="색 순서 뒤집기">뒤집기</button><button class="b sm g-even" title="간격 고르게">고르게</button></div>
        </div>
        <div class="row lonly"><span class="num" style="width:auto;color:#5a73a6;font-size:11px">각도</span><input type="range" class="i-ang" min="0" max="360" step="5"><span class="num o-ang"></span></div></div>
      <div class="sec"><h5>불투명도</h5>
        <div class="row"><input type="range" class="i-op" min="5" max="100" step="1"><span class="num o-op"></span></div></div>
      <div class="sec"><h5>효과</h5>
        <div class="row"><button class="b sm fx-sh" title="그림자 켜기/끄기">그림자</button><span class="lbl2" style="margin-left:6px">흐림</span><input type="range" class="i-bl" min="0" max="20" step="0.5" value="0"><span class="num o-bl">0</span></div></div>
      <div class="sec"><h5>내 색 <small>/색 으로 찍은 색</small></h5>
        <div class="sws"></div><p class="empty"></p></div>
      <div class="sec"><h5>회전 · 반전 <small>R · Shift+H/V</small></h5>
        <div class="row"><label class="angbox"><input type="number" class="i-rot" value="45" step="5"><span>°</span></label><button class="b sm r-go" title="고른 패스를 이 각도만큼 돌리기 (반시계 +)">돌리기</button><button class="b sm r-copy" title="복사본을 돌리기 (Ctrl+D로 반복)">복사</button></div>
        <div class="icons" style="margin-top:6px"><button class="b sm fl" data-f="h" title="좌우 반전 (Shift+H)">${ic('flipH', 16)}</button><button class="b sm fl" data-f="v" title="상하 반전 (Shift+V)">${ic('flipV', 16)}</button><button class="b sm r90" data-d="90" title="왼쪽으로 90°">${ic('ccw', 16)}</button><button class="b sm r90" data-d="-90" title="오른쪽으로 90°">${ic('cw', 16)}</button></div></div>
      <div class="sec"><h5>정렬 <small>2개 이상</small></h5>
        <div class="icons"><button class="b sm al" data-a="L" title="왼쪽 맞춤">${ic('aL', 16)}</button><button class="b sm al" data-a="C" title="가로 가운데">${ic('aC', 16)}</button><button class="b sm al" data-a="R" title="오른쪽 맞춤">${ic('aR', 16)}</button><button class="b sm al" data-a="T" title="위 맞춤">${ic('aT', 16)}</button><button class="b sm al" data-a="M" title="세로 가운데">${ic('aM', 16)}</button><button class="b sm al" data-a="B" title="아래 맞춤">${ic('aB', 16)}</button></div>
        <div class="icons" style="margin-top:2px"><button class="b sm al" data-a="dH" title="가로 균등 배치 (3개 이상)">${ic('dH', 16)} <small>가로 균등</small></button><button class="b sm al" data-a="dV" title="세로 균등 배치 (3개 이상)">${ic('dV', 16)} <small>세로 균등</small></button></div></div>
      <div class="sec"><h5>순서 <small>Ctrl+[ ]</small></h5>
        <div class="icons"><button class="b sm ar" data-a="back" title="맨 뒤로 (Ctrl+Shift+[)">${ic('back', 16)}</button><button class="b sm ar" data-a="down" title="뒤로 (Ctrl+[)">${ic('down', 16)}</button><button class="b sm ar" data-a="up" title="앞으로 (Ctrl+])">${ic('up', 16)}</button><button class="b sm ar" data-a="front" title="맨 앞으로 (Ctrl+Shift+])">${ic('front', 16)}</button></div></div>
      <div class="sec"><h5>패스파인더 <small>2개 이상 선택</small></h5>
        <div class="icons"><button class="b sm pf" data-op="unite" title="합치기">${ic('unite', 16)}</button><button class="b sm pf" data-op="minus" title="앞 모양 빼기">${ic('minus', 16)}</button><button class="b sm pf" data-op="inter" title="교차 영역">${ic('inter', 16)}</button><button class="b sm pf" data-op="excl" title="겹친 곳 제외">${ic('excl', 16)}</button><button class="b sm pf" data-op="divide" title="나누기 (겹친 조각마다 따로)">${ic('divide', 16)}</button></div></div>
      <div class="sec"><h5>레이어 <small>Ctrl+G 그룹 · Ctrl+Shift+G 풀기</small></h5><div class="layers"></div></div>
    </aside>

    <div class="hint"></div>
    <div class="toast"></div>
    <button class="pill glass" title="펜툴 다시 켜기 (Alt+P)">${ic('pen', 15)}<span>펜툴 잠깐 꺼짐</span><b>다시 켜기</b><kbd>Alt+P</kbd></button>
    <div class="dlg-back"><form class="dlg"><h4>저장</h4><p>파일 이름과 형식을 정하십시오.</p>
      <label class="field"><input class="i-name" maxlength="80" spellcheck="false"><span class="ext">.svg</span></label>
      <div class="seg dfmt"><button type="button" data-v="svg" class="on">SVG (벡터)</button><button type="button" data-v="png">PNG (2배, 투명 배경)</button></div>
      <div class="row2"><button type="button" class="b ghost d-cancel">취소</button><button type="submit" class="b primary">${ic('download', 15)}저장</button></div></form></div>
  </div>`;
  const q = (s) => root.querySelector(s), qa = (s) => [...root.querySelectorAll(s)];
  const cv = q('.cv'), world = q('.world'), art = q('.art'), ui = q('.ui'), veil = q('.veil'), defs = q('.defs');

  // ---------- 상태 ----------
  // path = { nodes, closed, stroke, fill, sw, op, more?: [nodes[]] (구멍·떨어진 조각, 닫힌 고리) }
  // fill = null | '#hex' | { g: 'linear'|'radial', a, b, ang }
  let paths = [];
  let style = { stroke: '#3b5287', fill: null, sw: 2.5, op: 1 };
  // 그라데이션은 색 지점 여러 개: { o: 0~1 위치, c: 색, a: 투명도 0~1 }
  let fillUI = { kind: 'none', a: '#a3b3d2', ang: 90, si: 0, stops: [{ o: 0, c: '#a3b3d2', a: 1 }, { o: 1, c: '#3b5287', a: 1 }] };
  const stopsOf = (f) => (f.stops || [{ o: 0, c: f.a, a: 1 }, { o: 1, c: f.b, a: 1 }]).slice().sort((x, y) => x.o - y.o);
  let slot = 'fa';           // 내 색을 누르면 들어갈 칸 (stroke | fa | fb)
  let picked = new Set();    // 고른 패스들 (sel.p 포함)
  let editIdx = -1;          // 더블클릭으로 들어간 패스 편집 모드
  let lastName = '', fmt = 'svg', smoothPass = 0;
  let clip = null, pasteN = 0, lastTf = null;
  let pivot = null;
  let snapOn = true, guides = null;
  let eraseR = 12, traceOpt = { k: 4, d: 3, bg: true };
  let shapeOpt = { kind: 'rect', r: 0, sides: 6, inner: 0.45 };
  let textOpt = { font: 'Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif', size: 48, bold: false }; // 회전 도구 중심점 (없으면 고른 것의 가운데) // 복사해 둔 패스 · 붙여넣기 횟수 · 마지막 변형(Ctrl+D 반복용)
  let zk = 1;                // 브라우저 확대 배율의 역수
  let veilOp = 0.6;
  let tool = 'pen', sel = { p: -1, n: -1 }, drawing = -1, drag = null, hover = null, ctrlHeld = false, bornKey = '';
  const undoStack = [], redoStack = [];

  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const mirror = (c, h) => ({ x: 2 * c.x - h.x, y: 2 * c.y - h.y });
  const r2 = (v) => Math.round(v * 100) / 100;
  const pt = (e) => ({ x: e.clientX + scrollX, y: e.clientY + scrollY }); // 페이지 좌표
  function ringD(n, closed, ox, oy) {
    if (!n.length) return '';
    const P = (p) => `${r2(p.x - ox)} ${r2(p.y - oy)}`;
    const seg = (a, b) => `C${P(a.o || a)} ${P(b.i || b)} ${P(b)}`;
    let d = `M${P(n[0])}`;
    for (let k = 1; k < n.length; k++) d += seg(n[k - 1], n[k]);
    if (closed && n.length > 1) d += seg(n[n.length - 1], n[0]) + 'Z';
    return d;
  }
  const pathD = (path, ox = 0, oy = 0) => ringD(path.nodes, path.closed, ox, oy) + (path.more || []).map((r) => ringD(r, true, ox, oy)).join('');
  const rule = (p) => (p.more?.length ? 'evenodd' : 'nonzero');
  const snap = () => JSON.stringify({ paths, drawing, p: sel.p, n: sel.n });
  // 되돌리기 기록: 100번까지, 전체 크기가 약 8백만 자를 넘으면 오래된 것부터 버린다 (복잡한 그림에서 메모리가 불지 않게)
  function pushUndo(s) {
    undoStack.push(s); redoStack.length = 0;
    let chars = undoStack.reduce((n, x) => n + x.length, 0);
    while (undoStack.length > 1 && (undoStack.length > 100 || chars > 8000000)) chars -= undoStack.shift().length;
    syncUndo();
  }
  function checkpoint() { pushUndo(snap()); }
  // 그리는 중 Ctrl+Z → 마지막 점만 빠지고 계속 그리는 상태로 돌아간다
  function restore(from, to) {
    if (!from.length) return;
    to.push(snap());
    const st = JSON.parse(from.pop());
    paths = st.paths; drawing = paths[st.drawing] ? st.drawing : -1; editIdx = -1;
    sel = paths[st.p] ? { p: st.p, n: paths[st.p].nodes[st.n] ? st.n : -1 } : { p: -1, n: -1 };
    pickOnly(sel.p); drag = null; syncInspector(); render(); syncUndo();
  }
  const pickOnly = (i) => { picked = new Set(i >= 0 ? [i] : []); pivot = null; };
  function syncUndo() { q('.b-undo').disabled = !undoStack.length; q('.b-redo').disabled = !redoStack.length; }
  function el(tag, attrs, parent) { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); parent.appendChild(e); return e; }
  function toast(msg) { const t = q('.toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove('show'), 1900); }
  const pickedList = () => [...picked].filter((i) => paths[i]).sort((a, b) => a - b);

  // ---------- 그라데이션 ----------
  function gradEl(fill, id, parent) {
    const isLin = fill.g === 'linear';
    let g;
    if (isLin) {
      const r = ((fill.ang ?? 90) - 90) * Math.PI / 180, c = Math.cos(r) / 2, s = Math.sin(r) / 2;
      g = el('linearGradient', { id, x1: r2(0.5 - c), y1: r2(0.5 - s), x2: r2(0.5 + c), y2: r2(0.5 + s) }, parent);
    } else g = el('radialGradient', { id, cx: 0.5, cy: 0.5, r: 0.5 }, parent);
    for (const st of stopsOf(fill)) el('stop', { offset: r2(st.o), 'stop-color': st.c, 'stop-opacity': st.a ?? 1 }, g);
    return g;
  }
  const paint = (fill, id) => (!fill ? 'none' : typeof fill === 'string' ? fill : `url(#${id})`);

  // ---------- 그리기 ----------
  function render() {
    world.setAttribute('transform', `translate(${-scrollX} ${-scrollY})`);
    art.textContent = ''; defs.textContent = '';
    paths.forEach((p, i) => {
      if (p.hidden) return;
      const gid = `ok87g${i}`;
      if (p.fill && typeof p.fill === 'object') gradEl(p.fill, gid, defs);
      const lockA = p.lock ? { style: 'pointer-events:none' } : {};
      const fxA = fxEl(p, i, defs) ? { filter: `url(#ok87f${i})` } : {};
      if (useProf(p)) { // 굵기 모양: 선을 면(윤곽)으로 그린다
        if (p.fill) el('path', { d: pathD(p), fill: paint(p.fill, gid), stroke: 'none', opacity: p.op ?? 1, 'data-p': i, ...lockA, ...fxA }, art);
        el('path', { d: outlineD(p), fill: p.stroke, stroke: 'none', opacity: p.op ?? 1, 'data-p': i, ...lockA, ...fxA }, art);
        return;
      }
      el('path', { d: pathD(p), fill: paint(p.fill, gid), 'fill-rule': rule(p), stroke: p.sw > 0 ? p.stroke : 'none', 'stroke-width': p.sw,
        'stroke-linejoin': 'round', 'stroke-linecap': 'round', opacity: p.op ?? 1, 'data-p': i, ...lockA, ...fxA, ...lineExtras(p, i, defs) }, art);
    });
    ui.textContent = '';
    for (const i of picked) {
      if (i === sel.p || !paths[i]) continue; // 같이 고른 다른 패스: 점선 윤곽 + 앵커
      el('path', { class: 'outline more', d: pathD(paths[i]) }, ui);
      paths[i].nodes.forEach((n, k) => el('rect', { class: 'anchor', x: n.x - 3.5 * zk, y: n.y - 3.5 * zk, width: 7 * zk, height: 7 * zk, 'data-k': 'a', 'data-p': i, 'data-n': k }, ui));
    }
    const cur = drawing >= 0 ? drawing : sel.p, path = paths[cur];
    let hot = false;
    if (path) {
      if (editIdx === cur) el('path', { class: 'outline edit', d: pathD(path) }, ui);
      el('path', { class: 'outline', d: pathD(path) }, ui);
      const last = path.nodes[path.nodes.length - 1];
      if (drawing >= 0 && hover && !drag && last) {
        const o = last.o || last;
        el('path', { class: 'rubber', d: `M${last.x} ${last.y}C${o.x} ${o.y} ${hover.x} ${hover.y} ${hover.x} ${hover.y}` }, ui);
      }
      const focus = drawing >= 0 ? path.nodes.length - 1 : sel.n, L = path.nodes.length, show = new Set();
      if (editIdx === cur) path.nodes.forEach((_, k) => show.add(k)); // 편집 모드: 모든 핸들
      else if (focus >= 0) { show.add(focus); if (focus > 0 || path.closed) show.add((focus - 1 + L) % L); if (focus < L - 1 || path.closed) show.add((focus + 1) % L); }
      for (const k of show) {
        const n = path.nodes[k];
        for (const w of ['i', 'o']) {
          if (!n[w] || dist(n, n[w]) < 0.01) continue;
          el('line', { class: 'hline', x1: n.x, y1: n.y, x2: n[w].x, y2: n[w].y }, ui);
          el('circle', { class: 'handle', cx: n[w].x, cy: n[w].y, r: 4.2 * zk, 'data-k': 'h', 'data-p': cur, 'data-n': k, 'data-w': w }, ui);
        }
      }
      path.nodes.forEach((n, k) => {
        const h = drawing >= 0 && k === 0 && L > 1 && hover && dist(hover, n) < 9 * zk; if (h) hot = true;
        const r = el('rect', { class: `anchor${k === focus ? ' on' : ''}${k === 0 && drawing >= 0 ? ' first' : ''}${h ? ' hot' : ''}`,
          x: n.x - 3.5 * zk, y: n.y - 3.5 * zk, width: 7 * zk, height: 7 * zk, 'data-k': 'a', 'data-p': cur, 'data-n': k }, ui);
        if (bornKey === `${cur}:${k}`) r.classList.add('born');
      });
    }
    if (effTool() === 'rotate' && picked.size) {
      const c = drag?.type === 'rotT' ? drag.c : pivotOf();
      if (c) { const r = 7 * zk; el('circle', { class: 'pivot', cx: c.x, cy: c.y, r }, ui); el('path', { class: 'pivot', d: `M${c.x - r * 1.8} ${c.y}H${c.x + r * 1.8}M${c.x} ${c.y - r * 1.8}V${c.y + r * 1.8}` }, ui);
        if (drag?.type === 'rotT' && drag.moved) { const t2 = el('text', { class: 'deg', x: c.x + 14 * zk, y: c.y - 12 * zk }, ui); t2.textContent = `${Math.round(-drag.a * 180 / Math.PI)}°`; } }
    }
    // 고른 패스 상자 + 회전 손잡이
    if (effTool() === 'select' && drawing < 0 && editIdx < 0 && picked.size && drag?.type !== 'marquee') {
      const bb = drag?.type === 'rot' ? drag.bb : bboxOf(pickedList());
      if (bb) {
        const cx = bb.x + bb.w / 2, hy = bb.y - 26 * zk;
        if (drag?.type !== 'rot') el('rect', { class: 'bbox', x: bb.x, y: bb.y, width: bb.w, height: bb.h }, ui);
        el('line', { class: 'rotline', x1: cx, y1: bb.y, x2: cx, y2: hy }, ui);
        el('circle', { class: 'rot', cx, cy: hy, r: 6 * zk, 'data-k': 'r' }, ui);
        if (drag?.type === 'rot') { const t2 = el('text', { class: 'deg', x: cx + 12 * zk, y: hy - 8 * zk }, ui); t2.textContent = `${Math.round(-drag.a * 180 / Math.PI)}°`; }
      }
    }
    if (effTool() === 'erase') {
      if (drag?.type === 'erase' && drag.pts.length) el('path', { class: 'er-trail', 'stroke-width': eraseR * 2, d: 'M' + drag.pts.map((v) => `${r2(v.x)} ${r2(v.y)}`).join('L') + (drag.pts.length === 1 ? 'h0.01' : '') }, ui);
      if (erHover) el('circle', { class: 'er-ring', cx: erHover.x, cy: erHover.y, r: eraseR }, ui);
    }
    if (drag?.type === 'pencil' && drag.pts.length > 1) el('path', { class: 'pencil-live', stroke: style.stroke, 'stroke-width': Math.max(style.sw, 1), d: 'M' + drag.pts.map((v) => `${r2(v.x)} ${r2(v.y)}`).join('L') }, ui);
    if (guides) {
      const x1 = scrollX, x2 = scrollX + innerWidth, y1 = scrollY, y2 = scrollY + innerHeight;
      if (guides.x != null) el('line', { class: 'guide', x1: guides.x, y1, x2: guides.x, y2 }, ui);
      if (guides.y != null) el('line', { class: 'guide', x1, y1: guides.y, x2, y2: guides.y }, ui);
      if (guides.x != null && guides.y != null) el('circle', { class: 'gdot', cx: guides.x, cy: guides.y, r: 3 * zk }, ui);
    }
    if (drag?.type === 'marquee' && drag.end) {
      const a = drag.start, b = drag.end;
      el('rect', { class: 'marq', x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) }, ui);
    }
    cv.classList.toggle('closing', hot);
    cv.classList.toggle('editing', editIdx >= 0 && effTool() === 'select');
    bornKey = ''; hint(); syncActions(); queueLayers();
  }
  function ripple(p) { const c = el('circle', { class: 'ripple', cx: p.x, cy: p.y, r: 22 * zk }, ui); setTimeout(() => c.remove(), 520); }
  function syncActions() {
    const n = pickedList().length;
    qa('.pf').forEach((b) => { b.disabled = n < 2; });
    qa('.ar').forEach((b) => { b.disabled = n < 1; });
    q('.b-smooth').disabled = n < 1;
    const u = units(pickedList()).length;
    qa('.al').forEach((b) => { b.disabled = b.dataset.a[0] === 'd' ? u < 3 : u < 2; });
  }
  let lastHint = '';
  function hint() {
    const t = effTool();
    const h = t === 'pen' && drawing >= 0 ? '<span><b>첫 점 클릭</b> 닫기</span><span><kbd>Enter</kbd> 열린 채로 끝</span><span><kbd>Ctrl</kbd>+<kbd>Z</kbd> 마지막 점 취소</span><span><kbd>Ctrl</kbd>+빈 곳 클릭 끝내기</span><span><kbd>Ctrl</kbd>+핸들 고치기</span>'
      : t === 'pen' && (editIdx >= 0 || picked.size === 1) ? '<span><b>고른 선 위 클릭</b> 점 추가</span><span><b>점 클릭</b> 점 빼기</span><span><b>끝점 클릭</b> 이어 그리기</span><span><b>빈 곳</b> 새 패스</span>'
      : t === 'pen' ? '<span><b>클릭</b> 직선 점</span><span><b>끌기</b> 곡선 핸들</span><span><kbd>A</kbd> 선택</span><span><kbd>K</kbd> 페인트 통</span><span><b>휠</b> 스크롤 · <kbd>Ctrl</kbd>+휠 확대</span>'
      : t === 'erase' ? '<span><b>끌어서</b> 지나간 곳 지우기</span><span><kbd>[</kbd> <kbd>]</kbd> 지우개 크기</span><span>면은 구멍이 나고 선은 끊겨요</span>'
      : t === 'trace' ? '<span><b>그림 클릭</b> 색별 벡터로 따기</span><span>색 수 · 디테일 · 배경 빼기는 오른쪽 패널</span>'
      : t === 'sdrop' ? '<span><b>패스 클릭</b> 색 · 굵기 · 효과 가져오기</span><span>먼저 고른 패스가 있으면 거기에 바로 입혀요</span>'
      : t === 'pencil' ? '<span><b>끌어서</b> 손으로 그리기</span><span>놓으면 자동으로 매끈하게</span><span>처음 자리로 돌아오면 닫힌 도형</span>'
      : t === 'shape' ? '<span><b>끌기</b> 도형 그리기</span><span><kbd>Shift</kbd> 정비율 · 각도 고정</span><span><kbd>Alt</kbd> 가운데부터</span><span>종류·모서리는 오른쪽 패널</span>'
      : t === 'text' ? '<span><b>클릭</b> 후 입력</span><span><kbd>Enter</kbd> 윤곽선 패스로 만들기</span><span><kbd>Esc</kbd> 취소</span>'
      : t === 'rotate' ? '<span><b>클릭</b> 중심점 옮기기</span><span><b>끌기</b> 돌리기</span><span><kbd>Shift</kbd> 15°씩</span><span><kbd>Alt</kbd>+끌기 복사본</span><span><kbd>Ctrl</kbd>+<kbd>D</kbd> 반복</span>'
      : t === 'cut' ? '<span><b>앵커·선 위 클릭</b> 그 자리에서 자르기</span><span>닫힌 도형은 열린 선이 됨</span>'
      : t === 'bucket' ? '<span><b>선으로 둘러싸인 칸 클릭</b> 채우기 색으로 칠하기</span><span>칸마다 다른 색 · 그라데이션 가능</span>'
      : editIdx >= 0 ? '<span><b>편집 중</b></span><span><b>선 위 클릭</b> 점 추가</span><span><b>핸들 끌기</b> 곡선 조절</span><span><kbd>Esc</kbd> 편집 끝</span>'
      : '<span><b>빈 곳 끌기</b> 범위 선택</span><span><b>Shift+클릭</b> 여러 개</span><span><b>더블클릭</b> 편집</span><span><kbd>Alt</kbd>+끌기 복제</span><span><kbd>Ctrl</kbd>+<kbd>D</kbd> 반복</span><span><b>위 동그라미</b> 회전</span><span><kbd>Ctrl</kbd>+<kbd>J</kbd> 잇기</span>';
    if (h !== lastHint) { lastHint = h; q('.hint').innerHTML = h; }
  }
  const effTool = () => (tool === 'pen' && ctrlHeld ? 'select' : tool);
  function setTool(t) {
    if (t !== 'pen') finishDrawing();
    if (t !== 'select' && t !== 'pen') editIdx = -1;
    if (t === 'bucket') { sel = { p: -1, n: -1 }; pickOnly(-1); syncInspector(); } // 통에 넣을 색을 고를 때 기존 도형 색이 바뀌지 않게
    tool = t; qa('.tool').forEach((b) => b.classList.toggle('on', b.dataset.tool === t));
    q('.ctx-erase').style.display = t === 'erase' ? '' : 'none'; q('.ctx-trace').style.display = t === 'trace' ? '' : 'none';
    q('.ctx-shape').style.display = t === 'shape' ? '' : 'none'; q('.ctx-text').style.display = t === 'text' ? '' : 'none';
    if (t === 'shape' || t === 'text' || t === 'pencil' || t === 'erase' || t === 'trace') { sel = { p: -1, n: -1 }; pickOnly(-1); syncInspector(); }
    commitText(); syncCursor(); render();
  }
  function syncCursor() { const t = effTool(); for (const c of ['select', 'cut', 'bucket', 'rotate', 'pencil', 'text', 'shape', 'erase', 'sdrop', 'trace']) cv.classList.toggle(c, t === c); }
  function finishDrawing() {
    if (drawing < 0) return;
    const p = paths[drawing];
    if (p && p.nodes.length < 2) { paths.splice(drawing, 1); sel = { p: -1, n: -1 }; } else sel = { p: drawing, n: -1 };
    drawing = -1; hover = null; pickOnly(sel.p); render();
  }
  const nodeCount = () => paths.reduce((t, x) => t + x.nodes.length + (x.more || []).reduce((u, r) => u + r.length, 0), 0);

  // ---------- 포인터 ----------
  cv.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    if (root.activeElement) root.activeElement.blur();
    cv.setPointerCapture(e.pointerId);
    const p = pt(e), t = e.target, k = t.dataset?.k, T = effTool();
    if (T === 'pen') {
      if (nodeCount() >= MAX_NODES) { toast('앵커가 너무 많습니다.'); return; }
      // 고른 패스(또는 더블클릭 편집 중인 패스) 위에서 펜: 선 위 = 점 추가, 점 = 점 빼기, 열린 끝점 = 이어 그리기
      const tgt = editIdx >= 0 ? editIdx : picked.size === 1 ? sel.p : -1;
      if (drawing < 0 && paths[tgt] && penOnPath(tgt, p)) return;
      if (!(drawing >= 0 && paths[drawing].nodes.length >= 2 && dist(p, paths[drawing].nodes[0]) < 9 * zk)) { const sp = snapPt(p); p.x = sp.x; p.y = sp.y; }
      checkpoint();
      if (drawing >= 0) {
        const path = paths[drawing];
        if (path.nodes.length >= 2 && dist(p, path.nodes[0]) < 9 * zk) {
          path.closed = true; sel = { p: drawing, n: 0 }; drag = { type: 'pull', p: drawing, n: 0, moved: true }; drawing = -1; hover = null; render(); return;
        }
        path.nodes.push({ x: p.x, y: p.y, i: null, o: null });
        sel = { p: drawing, n: path.nodes.length - 1 };
      } else {
        paths.push({ nodes: [{ x: p.x, y: p.y, i: null, o: null }], closed: false, ...style });
        drawing = paths.length - 1; sel = { p: drawing, n: 0 };
      }
      bornKey = `${drawing}:${sel.n}`; pickOnly(drawing);
      drag = { type: 'pull', p: drawing, n: sel.n, moved: true };
      render(); return;
    }
    if (T === 'cut') { cutAt(p); return; }
    if (T === 'erase') { drag = { type: 'erase', pts: [p] }; render(); return; }
    if (T === 'trace') { traceImageAt(e, p); return; }
    if (T === 'sdrop') { const hit = t.closest?.('.art') && t.dataset.p != null ? +t.dataset.p : -1; styleDrop(hit); return; }
    if (T === 'pencil') { drag = { type: 'pencil', pts: [p], pr: [e.pressure || 0.5], pen: e.pointerType === 'pen', moved: false }; return; }
    if (T === 'text') { openText(e, p); return; }
    if (T === 'shape') {
      const sp = snapPt(p); checkpoint();
      const names = { rect: '사각형', ellipse: '원', poly: '다각형', star: '별' };
      paths.push({ nodes: [], closed: true, ...style, fill: style.fill ?? (fillUI.kind === 'none' ? null : fillFromUI()), name: names[shapeOpt.kind] });
      drag = { type: 'shape', idx: paths.length - 1, start: sp, moved: false };
      return;
    }
    if (T === 'rotate') {
      const onArt = t.closest('.art') && t.dataset.p != null;
      if (onArt && !picked.has(+t.dataset.p)) { pickOnly(+t.dataset.p); sel = { p: +t.dataset.p, n: -1 }; pivot = null; syncInspector(); render(); return; }
      if (!picked.size) { toast('돌릴 패스를 먼저 클릭해 고르십시오.'); return; }
      const c = pivotOf(); checkpoint();
      drag = { type: 'rotT', start: p, c, a: 0, a0: Math.atan2(p.y - c.y, p.x - c.x), orig: snapPicked(), moved: false, alt: e.altKey };
      return;
    }
    if (T === 'bucket') { bucketAt(p); return; }
    if (k === 'r') {
      const bb = bboxOf(pickedList()); if (!bb) return;
      const c = { x: bb.x + bb.w / 2, y: bb.y + bb.h / 2 };
      checkpoint();
      drag = { type: 'rot', c, bb, a: 0, a0: Math.atan2(p.y - c.y, p.x - c.x), orig: snapPicked(), moved: false };
      render(); return;
    }
    if (drawing >= 0 && k !== 'h' && k !== 'a') { finishDrawing(); sel = { p: -1, n: -1 }; pickOnly(-1); render(); return; } // 그리는 중 Ctrl+빈 곳 = 패스 끝
    if (k === 'a') {
      const pi = +t.dataset.p, ni = +t.dataset.n;
      if (!e.shiftKey && !e.altKey && editIdx !== pi && isDouble(pi, p)) { enterEdit(pi); return; }
      sel = { p: pi, n: ni };
      if (e.shiftKey) picked.add(pi); else if (!picked.has(pi)) pickOnly(pi);
      checkpoint();
      if (e.altKey) { toggleSmooth(paths[pi], ni); drag = null; render(); return; }
      drag = { type: 'anchor', start: p, orig: JSON.parse(JSON.stringify(paths[pi].nodes[ni])), moved: false };
    } else if (k === 'h') {
      sel = { p: +t.dataset.p, n: +t.dataset.n }; checkpoint(); drag = { type: 'handle', w: t.dataset.w, moved: false };
    } else if (editIdx >= 0 && paths[editIdx] && (() => { const nb = nearest(p, editIdx); return nb && nb.d < 8 * zk; })()) {
      // 편집 모드: 선 위 클릭 = 그 자리에 점 추가 (바로 끌어서 옮길 수 있음)
      const nb = nearest(p, editIdx); checkpoint();
      const ni = insertAt(paths[editIdx], nb.j, nb.t);
      sel = { p: editIdx, n: ni }; bornKey = `${editIdx}:${ni}`;
      drag = { type: 'anchor', start: p, orig: JSON.parse(JSON.stringify(paths[editIdx].nodes[ni])), moved: true };
    } else if (t.closest('.art') && t.dataset.p != null) {
      const pi = +t.dataset.p;
      if (!e.shiftKey && isDouble(pi, p)) { enterEdit(pi); return; }
      if (editIdx >= 0 && editIdx !== pi) editIdx = -1;
      if (e.shiftKey) { // Shift+클릭: 고르기에 넣기/빼기 (그룹은 통째로)
        const mem = groupOf(pi);
        if (picked.has(pi)) { mem.forEach((i) => picked.delete(i)); sel = { p: picked.size ? [...picked].pop() : -1, n: -1 }; } else { mem.forEach((i) => picked.add(i)); sel = { p: pi, n: -1 }; }
        drag = null; syncInspector(); render(); return;
      }
      if (!picked.has(pi)) { pickOnly(pi); groupOf(pi).forEach((i) => picked.add(i)); }
      sel = { p: pi, n: -1 }; checkpoint();
      if (e.altKey) { addCopies(pickedList(), null); } // Alt+끌기 = 복제해서 옮기기
      drag = { type: 'move', start: p, orig: snapPicked(), moved: false, dup: e.altKey, ref: refAnchor(p) };
    } else {
      // 빈 곳: 범위 선택 시작
      editIdx = -1;
      if (!e.shiftKey) { sel = { p: -1, n: -1 }; pickOnly(-1); }
      drag = { type: 'marquee', start: p, end: null, moved: true, nocp: true };
    }
    syncInspector(); render();
  });
  // 더블클릭(직접 판정: 다시 그리느라 요소가 바뀌어 브라우저 dblclick이 안 올 수 있음) → 패스 편집 모드
  let lastTap = { t: 0, p: -1, x: 0, y: 0 };
  function isDouble(pi, p) {
    const now = performance.now(), d = now - lastTap.t < 380 && lastTap.p === pi && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < 6 * zk;
    lastTap = d ? { t: 0, p: -1, x: 0, y: 0 } : { t: now, p: pi, x: p.x, y: p.y };
    return d;
  }
  function enterEdit(pi) { editIdx = pi; sel = { p: pi, n: -1 }; pickOnly(pi); drag = null; syncInspector(); render(); toast('패스 편집: 선 위를 클릭하면 점이 생깁니다. Esc로 끝.'); }
  const shiftNodes = (nodes, dx, dy) => nodes.map((o) => ({ ...o, x: o.x + dx, y: o.y + dy, i: o.i && { x: o.i.x + dx, y: o.i.y + dy }, o: o.o && { x: o.o.x + dx, y: o.o.y + dy } }));
  cv.addEventListener('pointermove', (e) => {
    const p = pt(e);
    if (effTool() === 'erase') erHover = p;
    if (drag?.type === 'erase') { const L = drag.pts[drag.pts.length - 1]; if (dist(L, p) > 1.5) drag.pts.push(p); render(); return; }
    if (!drag && effTool() === 'erase') { render(); return; }
    if (!drag) { if (drawing >= 0 || (effTool() === 'pen' && snapOn) || effTool() === 'shape') { const sp = effTool() === 'pen' || effTool() === 'shape' ? snapPt(p) : p; hover = drawing >= 0 ? sp : null; render(); } return; }
    if (drag.type === 'marquee') { drag.end = p; render(); return; }
    if (drag.type === 'pencil') {
      for (const ev of (e.getCoalescedEvents?.() || [e])) {
        const v = pt(ev), L = drag.pts[drag.pts.length - 1];
        if (dist(L, v) > 1.5 * zk) { drag.pts.push(v); drag.pr.push(ev.pressure || 0.5); drag.moved = true; }
      }
      render(); return;
    }
    if (drag.type === 'shape') {
      const sp = snapPt(p, (i) => i === drag.idx);
      if (dist(sp, drag.start) > 2 * zk) drag.moved = true;
      paths[drag.idx].nodes = shapeNodes(drag.start, sp, e.shiftKey, e.altKey); render(); return;
    }
    const path = paths[drag.type === 'pull' ? drag.p : sel.p]; if (!path) return;
    if (drag.type === 'pull') {
      const n = path.nodes[drag.n];
      if (dist(p, n) < 2 * zk && !drag.pulled) return;
      drag.pulled = true; n.o = p; n.i = mirror(n, p); n.c = false;
    } else if (drag.type === 'anchor') {
      const n = path.nodes[sel.n], o = drag.orig;
      const sp = snapPt({ x: o.x + p.x - drag.start.x, y: o.y + p.y - drag.start.y }, (i, k) => i === sel.p && k === sel.n);
      Object.assign(n, shiftNodes([o], sp.x - o.x, sp.y - o.y)[0]); drag.moved = true;
    } else if (drag.type === 'handle') {
      const n = path.nodes[sel.n], w = drag.w, other = w === 'i' ? 'o' : 'i';
      n[w] = p;
      if (e.altKey) n.c = true;
      else if (!n.c && n[other]) { const len = dist(n, n[other]), d = dist(n, p) || 1; n[other] = { x: n.x - (p.x - n.x) / d * len, y: n.y - (p.y - n.y) / d * len }; }
      drag.moved = true;
    } else if (drag.type === 'rotT') {
      if (!drag.moved && dist(p, drag.start) < 4 * zk) return;
      if (!drag.moved && drag.alt) { addCopies(pickedList(), null); drag.orig = snapPicked(); } // Alt = 복사본을 돌림
      let a = Math.atan2(p.y - drag.c.y, p.x - drag.c.x) - drag.a0; a = Math.atan2(Math.sin(a), Math.cos(a));
      if (e.shiftKey) a = Math.round(a / (Math.PI / 12)) * (Math.PI / 12);
      drag.a = a; drag.moved = true;
      for (const [i, o] of drag.orig) { paths[i].nodes = rotNodes(o.n, drag.c, a); if (o.m) paths[i].more = o.m.map((r) => rotNodes(r, drag.c, a)); }
    } else if (drag.type === 'rot') {
      let a = Math.atan2(p.y - drag.c.y, p.x - drag.c.x) - drag.a0;
      a = Math.atan2(Math.sin(a), Math.cos(a));
      if (e.shiftKey) a = Math.round(a / (Math.PI / 12)) * (Math.PI / 12); // Shift = 15° 단위
      drag.a = a; drag.moved = true;
      for (const [i, o] of drag.orig) { paths[i].nodes = rotNodes(o.n, drag.c, a); if (o.m) paths[i].more = o.m.map((r) => rotNodes(r, drag.c, a)); }
    } else if (drag.type === 'move') {
      let dx = p.x - drag.start.x, dy = p.y - drag.start.y;
      if (drag.ref) { const q2 = { x: drag.ref.x + dx, y: drag.ref.y + dy }, sp = snapPt(q2, (i) => drag.orig.has(i)); dx += sp.x - q2.x; dy += sp.y - q2.y; }
      drag.dx = dx; drag.dy = dy;
      for (const [i, o] of drag.orig) { paths[i].nodes = shiftNodes(o.n, dx, dy); if (o.m) paths[i].more = o.m.map((r) => shiftNodes(r, dx, dy)); }
      drag.moved = true;
    }
    render();
  });
  const endDrag = () => {
    if (!drag) return;
    guides = null;
    if (drag.type === 'erase') { eraseAlong(drag.pts, eraseR); drag = null; render(); return; }
    if (drag.type === 'pencil') { finishPencil(drag.pts, drag.pen ? drag.pr : null); drag = null; render(); return; }
    if (drag.type === 'shape') {
      if (!drag.moved) { paths.splice(drag.idx, 1); undoStack.pop(); syncUndo(); }
      else { pickOnly(drag.idx); sel = { p: drag.idx, n: -1 }; syncInspector(); }
      drag = null; render(); return;
    }
    if (drag.type === 'marquee') {
      if (drag.end && dist(drag.start, drag.end) > 3) {
        const x1 = Math.min(drag.start.x, drag.end.x), x2 = Math.max(drag.start.x, drag.end.x), y1 = Math.min(drag.start.y, drag.end.y), y2 = Math.max(drag.start.y, drag.end.y);
        const inside = (n) => n.x >= x1 && n.x <= x2 && n.y >= y1 && n.y <= y2;
        paths.forEach((pa, i) => { if (!pa.hidden && !pa.lock && (pa.nodes.some(inside) || (pa.more || []).some((r) => r.some(inside)))) groupOf(i).forEach((j) => picked.add(j)); });
        const list = pickedList(); sel = { p: list.length ? list[list.length - 1] : -1, n: -1 };
        if (list.length > 1) toast(`${list.length}개 선택 · Ctrl+J 잇기 · 패스파인더 사용 가능`);
      }
      drag = null; syncInspector(); render(); return;
    }
    if (drag.type === 'move' && drag.moved) lastTf = { type: 'move', dx: drag.dx || 0, dy: drag.dy || 0 };
    if ((drag.type === 'rot' || drag.type === 'rotT') && drag.moved) lastTf = { type: 'rot', a: drag.a, c: drag.c };
    if (drag.type === 'rotT' && !drag.moved) { pivot = drag.start; undoStack.pop(); syncUndo(); drag = null; render(); toast('중심점을 옮겼습니다. 끌어서 돌리십시오.'); return; }
    if (!drag.moved && !drag.dup) { undoStack.pop(); syncUndo(); }
    drag = null; render();
  };
  cv.addEventListener('pointerup', endDrag);
  cv.addEventListener('pointercancel', endDrag);
  // 휠 = 페이지 스크롤 (그림은 페이지 좌표라 이미지에 붙어 따라감). Ctrl+휠 = 브라우저 확대
  q('.wrap').addEventListener('wheel', (e) => { if (e.ctrlKey || e.metaKey) return; if (e.composedPath().includes(q('.panel'))) return; e.preventDefault(); scrollBy(e.deltaX, e.deltaY); }, { passive: false });
  async function zoom(step) {
    try { const r = await chrome.runtime.sendMessage({ type: 'PEN_ZOOM', step }); if (r?.ok) showZoom(r.zoom); } catch { toast('확장 프로그램을 새로고침했다면 페이지도 새로고침하십시오.'); }
  }
  function showZoom(z) {
    zk = 1 / (z || 1);
    for (const c of ['.bar', '.hint', '.toast', '.dlg-back', '.panel']) q(c).style.zoom = zk;
    placeUi('bar', uiPos.bar); placeUi('panel', uiPos.panel); q('.tabmenu').style.zoom = zk; q('.smpop').style.zoom = zk;
    q('.bar').style.maxWidth = `calc((100vw - 24px) / ${zk})`; q('.panel').style.maxHeight = `calc((100vh - 140px) / ${zk})`;
    q('.o-zoom').textContent = `${Math.round((z || 1) * 100)}%`; if (on) render();
  }
  q('.z-in').onclick = () => zoom(1); q('.z-out').onclick = () => zoom(-1); q('.o-zoom').onclick = () => zoom(0);
  addEventListener('resize', () => { if (on) zoom(null); });
  addEventListener('scroll', () => { if (on) render(); }, { passive: true });

  // ---------- 복사 · 붙여넣기 · 복제 · 회전 ----------
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const snapPicked = () => new Map(pickedList().map((i) => [i, clone({ n: paths[i].nodes, m: paths[i].more || null })]));
  const rotPt = (q2, c, a) => q2 && { x: c.x + (q2.x - c.x) * Math.cos(a) - (q2.y - c.y) * Math.sin(a), y: c.y + (q2.x - c.x) * Math.sin(a) + (q2.y - c.y) * Math.cos(a) };
  const rotNodes = (nodes, c, a) => nodes.map((n) => ({ ...n, ...rotPt(n, c, a), i: rotPt(n.i, c, a), o: rotPt(n.o, c, a) }));
  const flipPt = (q2, c, ax) => q2 && (ax === 'h' ? { x: 2 * c.x - q2.x, y: q2.y } : { x: q2.x, y: 2 * c.y - q2.y });
  const flipNodes = (nodes, c, ax) => nodes.map((n) => ({ ...n, ...flipPt(n, c, ax), i: flipPt(n.i, c, ax), o: flipPt(n.o, c, ax) }));
  function pivotOf() { if (pivot) return pivot; const bb = bboxOf(pickedList()); return bb && { x: bb.x + bb.w / 2, y: bb.y + bb.h / 2 }; }
  function tfPath(pa, tf) {
    const f = tf.type === 'rot' ? (ns) => rotNodes(ns, tf.c, tf.a) : tf.type === 'flip' ? (ns) => flipNodes(ns, tf.c, tf.ax) : (ns) => shiftNodes(ns, tf.dx, tf.dy);
    pa.nodes = f(pa.nodes); if (pa.more) pa.more = pa.more.map(f);
  }
  // 고른 패스를 복제해 맨 앞에 넣고, 복제본을 고른 상태로 만든다 (tf가 있으면 그 변형을 적용)
  function addCopies(list, tf, src = null) {
    const copies = (src || list.map((i) => paths[i])).map(clone);
    const gmap = new Map(); copies.forEach((c) => { if (c.grp) { if (!gmap.has(c.grp)) gmap.set(c.grp, `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`); c.grp = gmap.get(c.grp); } });
    if (tf) copies.forEach((c) => tfPath(c, tf));
    const start = paths.length; paths.push(...copies);
    picked = new Set(copies.map((_, k) => start + k)); sel = { p: start + copies.length - 1, n: -1 };
    return copies.length;
  }
  function copySel() {
    const list = pickedList(); if (!list.length) return false;
    clip = list.map((i) => clone(paths[i])); clip.at = Date.now(); pasteN = 0; toast(`${list.length}개 복사했습니다.`);
    try { chrome.storage.local.set({ penClip: { at: clip.at, list: clip } }); } catch { /* 무시 */ }
    return true;
  }
  function pasteSel() {
    if (!clip) return false;
    finishDrawing(); checkpoint(); pasteN++;
    addCopies([], { type: 'move', dx: 14 * pasteN, dy: 14 * pasteN }, clip);
    editIdx = -1; syncInspector(); render(); toast('붙여 넣었습니다.'); return true;
  }
  // 패널 · 단축키 변형: 각도 돌리기, 복사해서 돌리기, 반전. 중심은 회전 도구로 찍은 점 또는 고른 것의 가운데
  function transformSel(tf0, copy, label) {
    finishDrawing();
    const list = pickedList(); if (!list.length) { toast('먼저 패스를 고르십시오.'); return; }
    const c = pivotOf(); const tf = { ...tf0, c };
    checkpoint();
    if (copy) addCopies(list, tf); else for (const i of list) tfPath(paths[i], tf);
    lastTf = tf; editIdx = -1; syncInspector(); render(); toast(label);
  }
  const degTf = (d) => ({ type: 'rot', a: -d * Math.PI / 180 }); // + = 반시계 (일러스트레이터와 같음)
  const angVal = () => { const v = parseFloat(q('.i-rot').value); return Number.isFinite(v) ? Math.max(-360, Math.min(360, v)) : 0; };
  q('.r-go').onclick = () => transformSel(degTf(angVal()), false, `${angVal()}° 돌렸습니다.`);
  q('.r-copy').onclick = () => transformSel(degTf(angVal()), true, `복사본을 ${angVal()}° 돌렸습니다. Ctrl+D로 반복`);
  qa('.r90').forEach((b) => { b.onclick = () => transformSel(degTf(+b.dataset.d), false, `${b.dataset.d}° 돌렸습니다.`); });
  const flipSel = (ax, copy) => transformSel({ type: 'flip', ax }, copy, ax === 'h' ? '좌우로 뒤집었습니다.' : '상하로 뒤집었습니다.');
  qa('.fl').forEach((b) => { b.onclick = (e) => flipSel(b.dataset.f, e.altKey); });
  q('.i-rot').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); transformSel(degTf(angVal()), e.altKey, `${angVal()}° 돌렸습니다.`); } });

  // Ctrl+D: 마지막 이동·회전을 복제본에 한 번 더 (일러스트레이터 '변형 반복'). 기록이 없으면 살짝 비켜 복제
  function duplicate() {
    finishDrawing();
    const list = pickedList(); if (!list.length) { toast('복제할 패스를 고르십시오.'); return; }
    checkpoint();
    addCopies(list, lastTf || { type: 'move', dx: 14, dy: 14 });
    editIdx = -1; syncInspector(); render();
    toast(lastTf ? (lastTf.type === 'rot' ? `${Math.round(-lastTf.a * 180 / Math.PI)}° 돌려 복제` : lastTf.type === 'flip' ? '뒤집어 복제' : '같은 간격으로 복제') : '복제했습니다.');
  }

  // ---------- 스마트 가이드: 다른 앵커와 x·y가 맞으면 착 붙고 분홍 안내선 ----------
  function snapPt(p, skip = null) {
    guides = null; if (!snapOn) return p;
    const th = 6 * zk; let bx = null, by = null, dx = th, dy = th;
    paths.forEach((pa, i) => { if (pa.hidden) return; pa.nodes.forEach((n, k) => {
      if (skip && skip(i, k)) return;
      const ax = Math.abs(n.x - p.x), ay = Math.abs(n.y - p.y);
      if (ax < dx) { dx = ax; bx = n.x; } if (ay < dy) { dy = ay; by = n.y; }
    }); });
    if (bx == null && by == null) return p;
    guides = { x: bx, y: by }; return { x: bx ?? p.x, y: by ?? p.y };
  }
  function refAnchor(p) { let best = null; for (const i of picked) for (const n of paths[i]?.nodes || []) if (!best || dist(n, p) < dist(best, p)) best = n; return best && { x: best.x, y: best.y }; }
  function setSnap(v, quiet) {
    snapOn = v; guides = null; q('.b-snap').classList.toggle('on', v); q('.b-snap').title = `스마트 가이드 ${v ? '켜짐' : '꺼짐'} (Ctrl+U)`;
    if (!quiet) { toast(v ? '스마트 가이드 켬 (Ctrl+U)' : '스마트 가이드 끔 (Ctrl+U)'); try { chrome.storage.local.set({ penSnap: v }); } catch { /* 무시 */ } render(); }
  }
  q('.b-snap').onclick = () => setSnap(!snapOn);
  try { chrome.storage.local.get('penSnap').then(({ penSnap }) => { if (typeof penSnap === 'boolean') setSnap(penSnap, true); }); } catch { /* 무시 */ }

  // ---------- 도형 ----------
  const K = 0.5523;
  function shapeNodes(a, b, shift, alt) {
    const kind = shapeOpt.kind;
    if (kind === 'poly' || kind === 'star') { // 가운데에서 끌어 크기·각도
      let ang = Math.atan2(b.y - a.y, b.x - a.x); if (shift) ang = Math.round(ang / (Math.PI / 12)) * (Math.PI / 12);
      const R = dist(a, b), n = kind === 'star' ? shapeOpt.sides * 2 : shapeOpt.sides, out = [];
      for (let k = 0; k < n; k++) { const rr = kind === 'star' && k % 2 ? R * shapeOpt.inner : R, t = ang + k * 2 * Math.PI / n; out.push({ x: a.x + rr * Math.cos(t), y: a.y + rr * Math.sin(t), i: null, o: null }); }
      return out;
    }
    let w = b.x - a.x, h = b.y - a.y;
    if (shift) { const m = Math.max(Math.abs(w), Math.abs(h)); w = Math.sign(w || 1) * m; h = Math.sign(h || 1) * m; }
    let x = a.x, y = a.y; if (alt) { x -= w; y -= h; w *= 2; h *= 2; }
    if (w < 0) { x += w; w = -w; } if (h < 0) { y += h; h = -h; }
    if (kind === 'ellipse') {
      const cx = x + w / 2, cy = y + h / 2, rx = w / 2, ry = h / 2;
      return [{ x: cx, y: cy - ry, i: { x: cx - K * rx, y: cy - ry }, o: { x: cx + K * rx, y: cy - ry } }, { x: cx + rx, y: cy, i: { x: cx + rx, y: cy - K * ry }, o: { x: cx + rx, y: cy + K * ry } },
        { x: cx, y: cy + ry, i: { x: cx + K * rx, y: cy + ry }, o: { x: cx - K * rx, y: cy + ry } }, { x: cx - rx, y: cy, i: { x: cx - rx, y: cy + K * ry }, o: { x: cx - rx, y: cy - K * ry } }];
    }
    const r = Math.min(shapeOpt.r, w / 2, h / 2), k = K * r;
    if (r < 0.5) return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(([X, Y]) => ({ x: X, y: Y, i: null, o: null }));
    const N = (X, Y, i, o) => ({ x: X, y: Y, i: i && { x: i[0], y: i[1] }, o: o && { x: o[0], y: o[1] } });
    return [N(x + r, y, [x + r - k, y], null), N(x + w - r, y, null, [x + w - r + k, y]), N(x + w, y + r, [x + w, y + r - k], null), N(x + w, y + h - r, null, [x + w, y + h - r + k]),
      N(x + w - r, y + h, [x + w - r + k, y + h], null), N(x + r, y + h, null, [x + r - k, y + h]), N(x, y + h - r, [x, y + h - r + k], null), N(x, y + r, null, [x, y + r - k])];
  }
  function syncShapeUI() {
    qa('.skind button').forEach((b) => b.classList.toggle('on', b.dataset.v === shapeOpt.kind));
    q('.so-r').style.display = shapeOpt.kind === 'rect' ? '' : 'none';
    q('.so-n').style.display = shapeOpt.kind === 'poly' || shapeOpt.kind === 'star' ? '' : 'none';
    q('.so-in').style.display = shapeOpt.kind === 'star' ? '' : 'none';
    q('.o-rad').textContent = shapeOpt.r; q('.o-sides').textContent = shapeOpt.sides; q('.o-inner').textContent = `${Math.round(shapeOpt.inner * 100)}%`;
  }
  qa('.skind button').forEach((b) => { b.onclick = () => { shapeOpt.kind = b.dataset.v; syncShapeUI(); }; });
  q('.i-rad').addEventListener('input', (e) => { shapeOpt.r = +e.target.value; syncShapeUI(); });
  q('.i-sides').addEventListener('input', (e) => { shapeOpt.sides = +e.target.value; syncShapeUI(); });
  q('.i-inner').addEventListener('input', (e) => { shapeOpt.inner = +e.target.value / 100; syncShapeUI(); });

  // ---------- 연필: 손그림 → 점 줄이고 매끈한 곡선 ----------
  function finishPencil(pts, pr) {
    if (pts.length < 4) return;
    let closed = false;
    if (!pr && pts.length > 12 && dist(pts[0], pts[pts.length - 1]) < 12 * zk) { closed = true; pts = pts.slice(0, -1); }
    let pw = null; // 타블렛 필압 → 길이 비율별 굵기 (부드럽게)
    if (pr && Math.max(...pr) - Math.min(...pr) > 0.04) {
      const cum = [0]; for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + dist(pts[k - 1], pts[k]));
      const tot = cum[cum.length - 1] || 1; pw = [];
      for (let j = 0; j <= 32; j++) { const t = j / 32; let acc = 0, ws = 0; pts.forEach((_, k) => { const w = Math.exp(-(((cum[k] / tot) - t) ** 2) / 0.0012); acc += pr[k] * w; ws += w; }); pw.push(Math.round(Math.max(0.08, Math.min(1, acc / ws)) * 100) / 100); }
    }
    const simp = closed ? rdpClosed(pts, 2.2 * zk) : rdp(pts, 2.2 * zk);
    if (simp.length < 2) return;
    checkpoint();
    paths.push({ nodes: toNodes(simp, closed, 75), closed, ...style, sw: pw ? Math.max(style.sw, 4) : style.sw, fill: closed && fillUI.kind !== 'none' ? fillFromUI() : null, name: pw ? '연필 (필압)' : '연필', ...(pw ? { pw, prof: null } : {}) });
    if (pw) toast('필압을 굵기로 담았습니다. 최대 굵기는 선 굵기로 조절해요.');
    pickOnly(paths.length - 1); sel = { p: paths.length - 1, n: -1 };
  }

  // ---------- 굵기 모양 (열린 선을 양끝/시작/끝/허리만 가늘게) ----------
  const PROF = { both: (t) => 0.1 + 0.9 * Math.sin(Math.PI * t), start: (t) => 0.1 + 0.9 * t, end: (t) => 1 - 0.9 * t, mid: (t) => 1 - 0.8 * Math.sin(Math.PI * t) };
  const pwAt = (pw, t) => { const f = t * (pw.length - 1), k = Math.min(pw.length - 2, Math.floor(f)); return pw[k] + (pw[k + 1] - pw[k]) * (f - k); };
  const widthFn = (p) => (p.prof && PROF[p.prof] ? PROF[p.prof] : (t) => pwAt(p.pw, t));
  const useProf = (p) => !!(((p.prof && PROF[p.prof]) || p.pw?.length > 1) && !p.closed && p.sw > 0 && p.nodes.length > 1);
  function outlineD(p, ox = 0, oy = 0) {
    const N = p.nodes, pts = [];
    for (let j = 0; j < N.length - 1; j++) for (let s2 = 0; s2 < 24; s2++) pts.push(bez(N[j], N[j + 1], s2 / 24));
    pts.push({ x: N[N.length - 1].x, y: N[N.length - 1].y });
    const cum = [0]; for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + dist(pts[k - 1], pts[k]));
    const tot = cum[cum.length - 1] || 1, left = [], right = [], wf = widthFn(p);
    pts.forEach((v, k) => {
      const a = pts[Math.max(0, k - 1)], b = pts[Math.min(pts.length - 1, k + 1)];
      const tl = Math.hypot(b.x - a.x, b.y - a.y) || 1, nx = -(b.y - a.y) / tl, ny = (b.x - a.x) / tl, w = p.sw * wf(cum[k] / tot) / 2;
      left.push({ x: v.x + nx * w, y: v.y + ny * w }); right.push({ x: v.x - nx * w, y: v.y - ny * w });
    });
    const P = (v) => `${r2(v.x - ox)} ${r2(v.y - oy)}`;
    return `M${left.map(P).join('L')}L${right.reverse().map(P).join('L')}Z`;
  }
  qa('.prof button').forEach((b) => { b.onclick = () => { applyStyle({ prof: b.dataset.v || null }); if (!b.dataset.v) { pickedList().forEach((i) => { delete paths[i].pw; }); render(); } if (b.dataset.v && !pickedList().some((i) => !paths[i].closed)) toast('굵기 모양은 열린 선에 적용됩니다.'); }; });

  // ---------- 글자: 입력 → 윤곽선 패스 ----------
  let tin = null;
  function openText(e, p) {
    commitText();
    const box = document.createElement('input'); box.className = 'tin'; box.spellcheck = false;
    const fam = textOpt.font === 'page' ? getComputedStyle(document.body).fontFamily : textOpt.font;
    box.style.cssText = `left:${e.clientX}px;top:${e.clientY}px;font:${textOpt.bold ? 700 : 400} ${textOpt.size}px ${fam};height:${Math.round(textOpt.size * 1.3)}px;width:${Math.max(60, textOpt.size * 4)}px`;
    q('.wrap').appendChild(box); tin = { box, p, fam };
    box.addEventListener('input', () => { box.style.width = `${Math.max(60, box.value.length * textOpt.size * 0.75 + 20)}px`; });
    box.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') commitText(); if (ev.key === 'Escape') { box.remove(); tin = null; } });
    setTimeout(() => box.focus(), 0);
  }
  function commitText() {
    if (!tin) return;
    const { box, p, fam } = tin; tin = null; const text = box.value.trim(); box.remove();
    if (!text) return;
    const size = textOpt.size, font = `${textOpt.bold ? 700 : 400} ${size}px ${fam}`;
    const mc = document.createElement('canvas').getContext('2d'); mc.font = font;
    const w = mc.measureText(text).width;
    const base = p.y + size * 0.92 + 2;
    const bb = { x: p.x - 4, y: p.y - 4, w: w + 12, h: size * 1.5 + 8 };
    const g = grid(bb, 3200, 8);
    const m = maskOf(g, (ctx) => { ctx.font = font; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = '#000'; ctx.fillText(text, p.x + 2, base); });
    const color = fillUI.kind === 'none' ? style.stroke : fillFromUI();
    const np = maskToPath(g, m, { stroke: style.stroke, sw: 0, op: style.op, fill: color, name: `글자 "${text.slice(0, 14)}"` }, Math.max(0.25, 0.45 / g.s), 40);
    if (!np) { toast('글자를 만들지 못했습니다.'); return; }
    checkpoint(); paths.push(np); pickOnly(paths.length - 1); sel = { p: paths.length - 1, n: -1 };
    render(); toast('글자를 윤곽선 패스로 만들었습니다. 점·색을 바로 고칠 수 있습니다.');
  }
  q('.i-font').addEventListener('change', (e) => { textOpt.font = e.target.value; });
  q('.i-fsize').addEventListener('input', (e) => { textOpt.size = +e.target.value; q('.o-fsize').textContent = textOpt.size; });
  q('.t-bold').onclick = () => { textOpt.bold = !textOpt.bold; q('.t-bold').classList.toggle('on', textOpt.bold); };

  // ---------- 그룹 ----------
  const groupOf = (i) => { const g2 = paths[i]?.grp; return g2 ? paths.map((pa, j) => (pa.grp === g2 ? j : -1)).filter((j) => j >= 0) : [i]; };
  function units(list) { const m = new Map(); for (const i of list) { const k = paths[i].grp || `#${i}`; if (!m.has(k)) m.set(k, []); m.get(k).push(i); } return [...m.values()]; }
  function group(on) {
    finishDrawing();
    const list = pickedList();
    if (on) { if (list.length < 2) { toast('두 개 이상 고르고 Ctrl+G를 누르십시오.'); return; } checkpoint(); const id = `g${Date.now().toString(36)}`; list.forEach((i) => { paths[i].grp = id; }); toast(`${list.length}개를 그룹으로 묶었습니다.`); }
    else { if (!list.some((i) => paths[i].grp)) { toast('그룹이 아닙니다.'); return; } checkpoint(); list.forEach((i) => { delete paths[i].grp; }); toast('그룹을 풀었습니다.'); }
    render();
  }

  // ---------- 정렬 · 균등 배치 (그룹은 한 덩어리로) ----------
  function shiftPath(i, dx, dy) { const pa = paths[i]; pa.nodes = shiftNodes(pa.nodes, dx, dy); if (pa.more) pa.more = pa.more.map((r) => shiftNodes(r, dx, dy)); }
  function align(how) {
    finishDrawing();
    const us = units(pickedList()); if (us.length < 2) return;
    const all = bboxOf(pickedList()), bbs = us.map((u) => bboxOf(u));
    checkpoint();
    if (how === 'dH' || how === 'dV') {
      const H = how === 'dH', key = (b) => (H ? b.x + b.w / 2 : b.y + b.h / 2);
      const order = us.map((u, k) => ({ u, b: bbs[k] })).sort((a, b) => key(a.b) - key(b.b));
      const c0 = key(order[0].b), c1 = key(order[order.length - 1].b), step = (c1 - c0) / (order.length - 1);
      order.forEach((o, k) => { const d = c0 + step * k - key(o.b); o.u.forEach((i) => shiftPath(i, H ? d : 0, H ? 0 : d)); });
    } else {
      us.forEach((u, k) => {
        const b = bbs[k]; let dx = 0, dy = 0;
        if (how === 'L') dx = all.x - b.x; if (how === 'R') dx = all.x + all.w - (b.x + b.w); if (how === 'C') dx = all.x + all.w / 2 - (b.x + b.w / 2);
        if (how === 'T') dy = all.y - b.y; if (how === 'B') dy = all.y + all.h - (b.y + b.h); if (how === 'M') dy = all.y + all.h / 2 - (b.y + b.h / 2);
        u.forEach((i) => shiftPath(i, dx, dy));
      });
    }
    render();
  }
  qa('.al').forEach((b) => { b.onclick = () => align(b.dataset.a); });

  // ---------- 레이어 목록 (위가 앞) ----------
  let layersQueued = false;
  function queueLayers() { if (layersQueued) return; layersQueued = true; requestAnimationFrame(() => { layersQueued = false; drawLayers(); }); }
  function layerName(pa, i) { return pa.name || (pa.more?.length ? '복합 패스' : pa.closed ? '도형' : '패스') + ` ${i + 1}`; }
  function drawLayers() {
    const box = q('.layers'); if (!box || q('.panel').classList.contains('off')) return;
    box.innerHTML = '';
    if (!paths.length) { box.innerHTML = '<p class="empty">아직 그린 것이 없습니다.</p>'; return; }
    for (let i = paths.length - 1; i >= 0; i--) {
      const pa = paths[i], row = document.createElement('div');
      row.className = `ly${picked.has(i) ? ' on' : ''}${pa.hidden ? ' hid' : ''}`;
      const sw = typeof pa.fill === 'string' ? pa.fill : pa.fill ? `linear-gradient(90deg, ${stopsOf(pa.fill).map((x) => x.c).join(',')})` : pa.stroke;
      row.innerHTML = `<i class="lsw" style="background:${sw}"></i><span class="lnm"></span>${pa.grp ? '<span class="lg">그룹</span>' : ''}<button class="l-eye${pa.hidden ? '' : ' act'}" title="보이기/숨기기">${ic(pa.hidden ? 'eyeOff' : 'eye', 14)}</button><button class="l-lock${pa.lock ? ' act' : ''}" title="잠그기 (클릭·선택 안 됨)">${ic(pa.lock ? 'lock' : 'unlock', 14)}</button>`;
      row.querySelector('.lnm').textContent = layerName(pa, i);
      row.onclick = (e) => {
        if (e.target.closest('button')) return;
        if (pa.hidden || pa.lock) { toast('숨기거나 잠근 레이어입니다.'); return; }
        if (tool !== 'select' && tool !== 'rotate') setTool('select');
        if (e.shiftKey) groupOf(i).forEach((j) => picked.add(j)); else { pickOnly(i); groupOf(i).forEach((j) => picked.add(j)); }
        sel = { p: i, n: -1 }; editIdx = -1; syncInspector(); render();
      };
      row.querySelector('.l-eye').onclick = () => { checkpoint(); pa.hidden = !pa.hidden; if (pa.hidden) picked.delete(i); render(); };
      row.querySelector('.l-lock').onclick = () => { checkpoint(); pa.lock = !pa.lock; if (pa.lock) picked.delete(i); render(); };
      box.appendChild(row);
    }
  }

  // ---------- 잠깐 끄기: 그림은 두고 페이지를 원래처럼 (작은 알약 버튼만 남음) ----------
  let paused = false;
  function setPaused(v) {
    if (v) { finishDrawing(); commitText(); drag = null; q('.tabmenu').hidden = true; }
    paused = v; shim(!v); q('.wrap').classList.toggle('paused', v); host.style.pointerEvents = v ? 'none' : '';
    if (!v) render(); toast(v ? '잠깐 껐습니다. 그린 것은 그대로예요.' : '다시 켰습니다.');
  }
  q('.b-pause').onclick = () => setPaused(true);
  q('.pill').onclick = () => setPaused(false);

  // ---------- 점선 · 화살표 · 효과(그림자, 흐림) ----------
  const dashArr = (p) => { const w = Math.max(1, p.sw || 1); return p.dash === 'dash' ? `${r2(w * 3)} ${r2(w * 2.2)}` : p.dash === 'dot' ? `0 ${r2(w * 2)}` : ''; };
  const markerDef = (p, id, w) => `<marker id="${id}" viewBox="0 0 10 10" refX="${w === 's' ? 3 : 7}" refY="5" markerWidth="3.6" markerHeight="3.6" orient="auto-start-reverse" markerUnits="strokeWidth"><path d="${w === 's' ? 'M10 0L0 5L10 10z' : 'M0 0L10 5L0 10z'}" fill="${p.stroke}"/></marker>`;
  function lineExtras(p, i, defs) {
    const a = {}; if (!(p.sw > 0)) return a;
    const da = dashArr(p); if (da) a['stroke-dasharray'] = da;
    if (!p.closed && p.ah) for (const w of p.ah) {
      const id = `ok87m${w}${i}`, m = el('marker', { id, viewBox: '0 0 10 10', refX: w === 's' ? 3 : 7, refY: 5, markerWidth: 3.6, markerHeight: 3.6, orient: 'auto-start-reverse', markerUnits: 'strokeWidth' }, defs);
      el('path', { d: w === 's' ? 'M10 0L0 5L10 10z' : 'M0 0L10 5L0 10z', fill: p.stroke }, m);
      a[w === 's' ? 'marker-start' : 'marker-end'] = `url(#${id})`;
    }
    return a;
  }
  function fxDef(p, id) {
    const sh = p.fx?.sh, bl = +(p.fx?.bl || 0); if (!sh && !bl) return '';
    const blur = bl ? `<feGaussianBlur in="SourceGraphic" stdDeviation="${bl}" result="b"/>` : '';
    const shadow = sh ? `<feDropShadow in="${bl ? 'b' : 'SourceGraphic'}" dx="0" dy="${r2(3 + (p.sw || 0) * 0.3)}" stdDeviation="5" flood-color="#172238" flood-opacity="0.32"/>` : '';
    return `<filter id="${id}" x="-40%" y="-40%" width="180%" height="180%" color-interpolation-filters="sRGB">${blur}${shadow}</filter>`;
  }
  function fxEl(p, i, defs) {
    const s = fxDef(p, `ok87f${i}`); if (!s) return false;
    const tmp = new DOMParser().parseFromString(`<svg xmlns="${NS}">${s}</svg>`, 'image/svg+xml').documentElement.firstChild;
    defs.appendChild(document.importNode(tmp, true)); return true;
  }
  qa('.dashk button').forEach((b) => { b.onclick = () => applyStyle({ dash: b.dataset.v || null }); });
  qa('.ahb').forEach((b) => { b.onclick = () => {
    const s = paths[sel.p] || style, cur = s.ah || '', w = b.dataset.a;
    const nx = (cur.includes(w) ? cur.replace(w, '') : cur + w).split('').sort().reverse().join('') || null; // 's' 'e' 'se'
    applyStyle({ ah: nx }); if (nx && pickedList().length && !pickedList().some((i) => !paths[i].closed)) toast('화살표는 열린 선에 붙어요.');
  }; });
  q('.fx-sh').onclick = () => { const s = paths[sel.p] || style; applyStyle({ fx: { ...(s.fx || {}), sh: !s.fx?.sh } }); };
  q('.i-bl').addEventListener('input', (e) => { const s = paths[sel.p] || style; applyStyle({ fx: { ...(s.fx || {}), bl: +e.target.value } }, true); });
  q('.i-bl').addEventListener('change', () => { styleCp = false; });

  // ---------- 스타일 스포이드 (I) ----------
  const STYLE_KEYS = ['stroke', 'fill', 'sw', 'op', 'prof', 'dash', 'ah', 'fx'];
  function styleDrop(si) {
    const src = paths[si]; if (!src) { toast('가져올 패스를 클릭하십시오.'); return; }
    const patch = {}; for (const k of STYLE_KEYS) patch[k] = src[k] == null ? null : JSON.parse(JSON.stringify(src[k]));
    const keep = picked, tgt = pickedList().filter((i) => i !== si);
    picked = new Set(tgt); applyStyle(patch); styleCp = false; picked = keep;
    if (!tgt.length) { sel = { p: -1, n: -1 }; pickOnly(-1); }
    fillToUI(patch.fill); paintUI(); render(); ripple({ x: src.nodes[0]?.x ?? 0, y: src.nodes[0]?.y ?? 0 });
    toast(tgt.length ? `스타일을 ${tgt.length}개에 입혔습니다.` : '스타일을 가져왔습니다. 이제 그리는 것에 적용돼요.');
  }

  // ---------- 지우개 (E) ----------
  let erHover = null;
  function setEraseR(v) { eraseR = Math.max(2, Math.min(80, v)); q('.i-er').value = eraseR; q('.o-er').textContent = eraseR; render(); }
  q('.i-er').addEventListener('input', (e) => setEraseR(+e.target.value));
  cv.addEventListener('pointerleave', () => { if (erHover) { erHover = null; render(); } });
  function segDist(p, a, b) { const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy; let t = l ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / l : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy); }
  function trailDist(p, tr) { if (tr.length === 1) return dist(p, tr[0]); let m = Infinity; for (let k = 1; k < tr.length; k++) m = Math.min(m, segDist(p, tr[k - 1], tr[k])); return m; }
  function eraseAlong(tr, R) {
    const tb = { x1: Math.min(...tr.map((v) => v.x)) - R, y1: Math.min(...tr.map((v) => v.y)) - R, x2: Math.max(...tr.map((v) => v.x)) + R, y2: Math.max(...tr.map((v) => v.y)) + R };
    const out = []; let changed = 0;
    paths.forEach((p, i) => {
      const bb = !p.hidden && !p.lock && p.nodes.length > 1 ? bboxOf([i]) : null;
      if (!bb || bb.x > tb.x2 || bb.y > tb.y2 || bb.x + bb.w < tb.x1 || bb.y + bb.h < tb.y1) { out.push(p); return; }
      if (p.fill) { // 면: 그림으로 바꿔 지나간 자리를 파낸다
        const g = grid(bb, 1400, 4), m = fillMask(g, p);
        const em = maskOf(g, (ctx) => { ctx.strokeStyle = '#000'; ctx.lineCap = ctx.lineJoin = 'round'; ctx.lineWidth = R * 2; const pa = new Path2D(); pa.moveTo(tr[0].x, tr[0].y); tr.forEach((v) => pa.lineTo(v.x, v.y)); if (tr.length === 1) pa.lineTo(tr[0].x + 0.01, tr[0].y); ctx.stroke(pa); });
        let hit = 0, left = 0; for (let k = 0; k < m.length; k++) { if (m[k] && em[k]) { m[k] = 0; hit++; } else if (m[k]) left++; }
        if (!hit) { out.push(p); return; }
        changed++;
        if (left < 4) return;
        const { nodes, more, closed, smo, smoKey, pw, ...rest } = p;
        const np = maskToPath(g, m, rest); if (np) out.push(np);
        return;
      }
      // 선: 지나간 곳을 끊고 남은 조각들을 매끈한 열린 선으로
      const rings = [{ n: p.nodes, c: p.closed }, ...(p.more || []).map((r) => ({ n: r, c: true }))];
      const pieces = []; let hitAny = false; const reach = R + (p.sw || 0) / 2;
      for (const r of rings) {
        const pts = smSample(r.n, r.c); if (r.c) pts.push({ ...pts[0] });
        const keep = pts.map((v) => trailDist(v, tr) > reach);
        if (keep.every(Boolean)) { pieces.push({ nodes: r.n, closed: r.c, whole: true }); continue; }
        hitAny = true;
        let runs = [], cur = [];
        pts.forEach((v, k) => { if (keep[k]) cur.push(v); else { if (cur.length) runs.push(cur); cur = []; } });
        if (cur.length) runs.push(cur);
        if (r.c && runs.length > 1 && keep[0] && keep[keep.length - 1]) { const last = runs.pop(); runs[0] = last.concat(runs[0].slice(1)); }
        for (const run of runs) {
          let len = 0; for (let k = 1; k < run.length; k++) len += dist(run[k - 1], run[k]);
          if (run.length < 2 || len < Math.max(2, (p.sw || 1))) continue;
          const simp = rdp(run, 0.6); if (simp.length >= 2) pieces.push({ nodes: toNodes(simp, false, 55), closed: false });
        }
      }
      if (!hitAny) { out.push(p); return; }
      changed++;
      const { nodes, more, closed, smo, smoKey, pw, ...rest } = p;
      for (const pc of pieces) out.push({ ...rest, nodes: pc.nodes, closed: pc.closed });
    });
    if (!changed) return;
    pushUndo(JSON.stringify({ paths, drawing: -1, p: -1, n: -1 }));
    paths = out; sel = { p: -1, n: -1 }; pickOnly(-1); editIdx = -1; syncInspector();
  }

  // ---------- 이미지 따기: 페이지 그림 → 색별 벡터 ----------
  q('.i-tk').addEventListener('input', (e) => { traceOpt.k = +e.target.value; q('.o-tk').textContent = traceOpt.k; });
  q('.i-td').addEventListener('input', (e) => { traceOpt.d = +e.target.value; q('.o-td').textContent = traceOpt.d; });
  q('.t-bg').onclick = () => { traceOpt.bg = !traceOpt.bg; q('.t-bg').classList.toggle('on', traceOpt.bg); };
  function imageUnder(x, y) {
    host.style.pointerEvents = 'none';
    let els = []; try { els = document.elementsFromPoint(x, y); } finally { host.style.pointerEvents = ''; }
    for (const e of els) {
      if (e === host) continue;
      if (e.tagName === 'IMG' && (e.currentSrc || e.src)) return { el: e, src: e.currentSrc || e.src };
      if (e.tagName === 'CANVAS') { try { return { el: e, src: e.toDataURL() }; } catch { /* 막힌 캔버스 */ } }
      const bg = getComputedStyle(e).backgroundImage, m = bg && bg.match(/url\(["']?(.+?)["']?\)/);
      if (m) return { el: e, src: new URL(m[1], location.href).href };
    }
    return null;
  }
  async function loadImg(src) {
    const tryLoad = (u) => new Promise((ok, no) => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => ok(im); im.onerror = no; im.src = u; });
    if (/^(data|blob):/.test(src)) return tryLoad(src);
    try { const r = await chrome.runtime.sendMessage({ type: 'PEN_FETCH', url: src }); if (r?.ok) return tryLoad(r.data); } catch { /* 아래로 */ }
    return tryLoad(src);
  }
  async function traceImageAt(e, p) {
    const hit = imageUnder(e.clientX, e.clientY);
    if (!hit) { toast('그림 위를 클릭하십시오.'); return; }
    toast('그림을 읽는 중…');
    let im; try { im = await loadImg(hit.src); } catch { toast('이 그림은 가져올 수 없습니다.'); return; }
    const rc = hit.el.getBoundingClientRect(), bb = { x: rc.left + scrollX, y: rc.top + scrollY, w: rc.width, h: rc.height };
    if (bb.w < 4 || bb.h < 4) return;
    const s = Math.min(3, 640 / Math.max(bb.w, bb.h)), W = Math.max(2, Math.round(bb.w * s)), H = Math.max(2, Math.round(bb.h * s));
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const cx = c.getContext('2d', { willReadFrequently: true });
    let d; try { cx.drawImage(im, 0, 0, W, H); d = cx.getImageData(0, 0, W, H).data; } catch { toast('이 그림은 보안상 읽을 수 없습니다.'); return; }
    const N = W * H, lab = new Int16Array(N).fill(-1), K = traceOpt.k;
    // 색 묶기 (k-평균). 1색이면 밝기로 어두운 쪽만
    let cents;
    if (K === 1) {
      const hist = new Array(256).fill(0), lum = new Uint8Array(N);
      for (let i = 0; i < N; i++) { if (d[i * 4 + 3] < 128) continue; lum[i] = Math.round(0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]); hist[lum[i]]++; }
      let tot = hist.reduce((a, b) => a + b, 0), sum = 0, sB = 0, wB = 0, best = 0, thr = 128; for (let t2 = 0; t2 < 256; t2++) sum += t2 * hist[t2];
      for (let t2 = 0; t2 < 256; t2++) { wB += hist[t2]; if (!wB) continue; const wF = tot - wB; if (!wF) break; sB += t2 * hist[t2]; const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) ** 2; if (v > best) { best = v; thr = t2; } }
      let r = 0, g2 = 0, b = 0, n = 0;
      for (let i = 0; i < N; i++) if (d[i * 4 + 3] >= 128 && lum[i] <= thr) { lab[i] = 0; r += d[i * 4]; g2 += d[i * 4 + 1]; b += d[i * 4 + 2]; n++; }
      cents = [[r / (n || 1), g2 / (n || 1), b / (n || 1)]];
    } else {
      const sample = []; const step = Math.max(1, Math.floor(N / 6000));
      for (let i = 0; i < N; i += step) if (d[i * 4 + 3] >= 128) sample.push([d[i * 4], d[i * 4 + 1], d[i * 4 + 2]]);
      if (!sample.length) { toast('투명한 그림입니다.'); return; }
      cents = [sample[0]];
      while (cents.length < K) { let far = null, fd = -1; for (const v of sample) { const m = Math.min(...cents.map((c2) => (c2[0] - v[0]) ** 2 + (c2[1] - v[1]) ** 2 + (c2[2] - v[2]) ** 2)); if (m > fd) { fd = m; far = v; } } if (fd < 30) break; cents.push([...far]); }
      for (let it = 0; it < 10; it++) {
        const acc = cents.map(() => [0, 0, 0, 0]);
        for (const v of sample) { let bi = 0, bd = Infinity; cents.forEach((c2, k) => { const dd = (c2[0] - v[0]) ** 2 + (c2[1] - v[1]) ** 2 + (c2[2] - v[2]) ** 2; if (dd < bd) { bd = dd; bi = k; } }); const a = acc[bi]; a[0] += v[0]; a[1] += v[1]; a[2] += v[2]; a[3]++; }
        cents = cents.map((c2, k) => (acc[k][3] ? [acc[k][0] / acc[k][3], acc[k][1] / acc[k][3], acc[k][2] / acc[k][3]] : c2));
      }
      for (let i = 0; i < N; i++) { if (d[i * 4 + 3] < 128) continue; let bi = 0, bd = Infinity; for (let k = 0; k < cents.length; k++) { const c2 = cents[k], dd = (c2[0] - d[i * 4]) ** 2 + (c2[1] - d[i * 4 + 1]) ** 2 + (c2[2] - d[i * 4 + 2]) ** 2; if (dd < bd) { bd = dd; bi = k; } } lab[i] = bi; }
    }
    // 잡티 줄이기: 이웃 대부분과 다른 외톨이 칸은 이웃 색으로
    for (let pass = 0; pass < 2; pass++) for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = y * W + x, cnt = new Map(); for (const j of [i - 1, i + 1, i - W, i + W, i - W - 1, i - W + 1, i + W - 1, i + W + 1]) cnt.set(lab[j], (cnt.get(lab[j]) || 0) + 1);
      let bl2 = lab[i], bc = cnt.get(lab[i]) || 0; for (const [l, n] of cnt) if (n > bc) { bc = n; bl2 = l; } if (bc >= 6) lab[i] = bl2;
    }
    const count = cents.map(() => 0), border = cents.map(() => 0);
    for (let i = 0; i < N; i++) { const l = lab[i]; if (l < 0) continue; count[l]++; const x = i % W, y = (i - x) / W; if (x === 0 || y === 0 || x === W - 1 || y === H - 1) border[l]++; }
    let skip = -1;
    if (traceOpt.bg && cents.length > 1) { const bi = border.indexOf(Math.max(...border)); if (border[bi] > (2 * (W + H)) * 0.4) skip = bi; }
    const hex = (c2) => '#' + c2.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
    const g = { s, W, H, bb }, tol = [3, 2, 1.3, 0.85, 0.55][traceOpt.d - 1] ?? 1.3;
    const order = cents.map((_, k) => k).filter((k) => k !== skip && count[k] > 12).sort((a, b) => count[b] - count[a]);
    const made = [], gid = `g${Date.now().toString(36)}`;
    for (const k of order) {
      const m = new Uint8Array(N); for (let i = 0; i < N; i++) m[i] = lab[i] === k ? 1 : 0;
      const np = maskToPath(g, m, { stroke: hex(cents[k]), sw: 0, op: 1, fill: hex(cents[k]), name: `따기 ${hex(cents[k])}` }, tol, 50);
      if (np) made.push(np);
    }
    if (!made.length) { toast('딸 모양을 찾지 못했습니다. 색 수나 배경 빼기를 바꿔 보세요.'); return; }
    checkpoint();
    if (made.length > 1) made.forEach((m2) => { m2.grp = gid; });
    const start = paths.length; paths.push(...made);
    picked = new Set(made.map((_, k) => start + k)); sel = { p: start, n: -1 };
    setTool('select'); picked = new Set(made.map((_, k) => start + k)); sel = { p: start, n: -1 };
    syncInspector(); render();
    toast(`그림을 ${made.length}가지 색 패스로 땄습니다. 배경 투명도를 높이면 잘 보여요.`);
  }

  // ---------- 메모 · 마인드맵으로 보내기 ----------
  async function sendData() {
    const svg = buildSvg(); if (!svg) return null;
    let url = await buildPng(svg, 2); if (url.length > 1900000) url = await buildPng(svg, 1);
    const im = new Image(); im.src = url; await im.decode();
    return { data: url, w: im.width, h: im.height };
  }
  async function openSend() {
    const box = q('.sendpop');
    if (!box.hidden) { box.hidden = true; return; }
    finishDrawing();
    if (!buildSvg()) { toast('그린 것이 없습니다.'); return; }
    let maps = []; try { const r = await chrome.runtime.sendMessage({ type: 'PEN_MAPS' }); maps = r?.maps || []; } catch { /* 무시 */ }
    box.innerHTML = '<h6>보내기</h6>';
    const add = (icon, label, sub, fn) => { const b = document.createElement('button'); b.innerHTML = `<span class="ico">${ic(icon, 15)}</span><span class="tt"></span>${sub ? '<small></small>' : ''}`; b.querySelector('.tt').textContent = label; if (sub) b.querySelector('small').textContent = sub; b.onclick = fn; box.appendChild(b); };
    const go = async (msg, done) => {
      box.hidden = true; toast('보내는 중…');
      const d = await sendData(); if (!d) return;
      let r; try { r = await chrome.runtime.sendMessage({ type: 'PEN_SEND', ...msg, ...d, name: (lastName || document.title || '펜툴 그림').slice(0, 50) }); } catch { r = null; }
      toast(r?.ok ? done : (r?.reply || '보내지 못했습니다. 페이지를 새로고침해 주세요.'));
    };
    add('memo', '메모로 보내기', '', () => go({ to: 'memo' }, '메모에 그림으로 넣었습니다.'));
    add('plus', '새 마인드맵 만들어 넣기', '', () => go({ to: 'newmap' }, '새 마인드맵에 넣고 열었습니다.'));
    if (maps.length) box.insertAdjacentHTML('beforeend', '<h6>마인드맵 가운데 가지에 붙이기</h6>');
    for (const m of maps.slice(0, 6)) add('map', m.title, `${m.count}가지`, () => go({ to: 'map', map: m.id }, `"${m.title}"에 붙였습니다.`));
    box.hidden = false; box.style.zoom = zk;
    const br = q('.b-send').getBoundingClientRect(), hgt = box.getBoundingClientRect().height, below = innerHeight - br.bottom - 8 >= hgt;
    box.style.left = `${Math.max(8, Math.min(innerWidth - 288 * zk, br.left + br.width / 2 - 140 * zk)) / zk}px`;
    box.style.top = `${(below ? br.bottom + 8 : Math.max(8, br.top - 8 - hgt)) / zk}px`;
  }
  q('.b-send').onclick = openSend;
  addEventListener('pointerdown', (e) => { if (!e.composedPath().some((x) => x?.classList?.contains?.('sendpop') || x?.classList?.contains?.('b-send'))) q('.sendpop').hidden = true; }, true);

  // ---------- 단축키 안내 (?) ----------
  const HELP = [
    ['도구', [['펜', 'P'], ['연필 (타블렛 필압)', 'N'], ['사각형 · 원', 'M · L'], ['글자', 'T'], ['선택', 'A · V'], ['회전', 'R'], ['가위', 'C'], ['페인트 통', 'K'], ['지우개', 'E'], ['스타일 스포이드', 'I'], ['잠깐 누르면 선택', 'Ctrl']]],
    ['그리기', [['곡선 핸들', '끌기'], ['마지막 점 취소', 'Ctrl+Z'], ['열린 채로 끝', 'Enter'], ['빈 곳 클릭으로 끝', 'Ctrl+클릭'], ['정비율 · 각도 고정', 'Shift'], ['가운데부터 도형', 'Alt']]],
    ['편집', [['실행 취소 · 다시', 'Ctrl+Z · Ctrl+Shift+Z'], ['복사 · 붙여넣기', 'Ctrl+C · Ctrl+V'], ['반복 (복제 변형)', 'Ctrl+D'], ['잇기', 'Ctrl+J'], ['그룹 · 풀기', 'Ctrl+G · Ctrl+Shift+G'], ['다듬기', 'Shift+S'], ['좌우 · 상하 반전', 'Shift+H · Shift+V'], ['지우기', 'Delete'], ['패스 편집', '더블클릭']]],
    ['순서', [['한 칸 뒤 · 앞', 'Ctrl+[ · Ctrl+]'], ['맨 뒤 · 맨 앞', 'Ctrl+Shift+[ · Ctrl+Shift+]']]],
    ['보기', [['선 굵기 (지우개면 크기)', '[ · ]'], ['배경 투명도', 'Shift+[ · Shift+]'], ['확대 · 축소', 'Ctrl+휠'], ['스마트 가이드', 'Ctrl+U'], ['잠깐 끄기 · 다시 켜기', 'Alt+P'], ['완전히 닫기 (지움)', 'X 버튼'], ['선택 해제 · 잠깐 끄기', 'Esc'], ['이 안내', '?']]]
  ];
  q('.hg').innerHTML = HELP.map(([h, rows]) => `<div class="hs"><h6>${h}</h6>${rows.map(([a, k]) => `<div class="hr"><span>${a}</span><span>${k.split(' · ').map((x) => `<kbd>${x}</kbd>`).join(' ')}</span></div>`).join('')}</div>`).join('');
  function toggleHelp() { const b = q('.help-back'); b.classList.toggle('show'); b.style.zoom = zk; }
  q('.b-help').onclick = toggleHelp; q('.h-x').onclick = toggleHelp;
  q('.help-back').addEventListener('pointerdown', (e) => { if (e.target === q('.help-back')) toggleHelp(); });

  // ---------- [ ] 선 굵기 ----------
  function bumpSw(up) {
    const list = pickedList(), cur = list.length ? paths[sel.p >= 0 && picked.has(sel.p) ? sel.p : list[0]].sw : style.sw;
    const step = (up ? cur : cur - 0.01) < 2 ? 0.5 : (up ? cur : cur - 0.01) < 10 ? 1 : 2;
    const v = Math.max(0, Math.min(60, Math.round((cur + (up ? step : -step)) * 2) / 2));
    applyStyle({ sw: v }); toast(`선 굵기 ${v}`);
  }

  // ---------- 막대 · 패널 옮기기 (자리는 기억) ----------
  let uiPos = {};
  function placeUi(name, p) {
    const elx = q(name === 'bar' ? '.bar' : '.panel');
    if (!p) { elx.classList.remove('moved'); elx.style.left = elx.style.top = ''; return; }
    const r = elx.getBoundingClientRect();
    const x = Math.max(4, Math.min(innerWidth - Math.min(r.width, 120) - 4, p.x)), y = Math.max(4, Math.min(innerHeight - 40, p.y));
    elx.classList.add('moved'); elx.style.left = `${x / zk}px`; elx.style.top = `${y / zk}px`;
  }
  function moveHandle(handle, name) {
    handle.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      const elx = q(name === 'bar' ? '.bar' : '.panel'), r = elx.getBoundingClientRect(), ox = e.clientX - r.left, oy = e.clientY - r.top;
      elx.classList.add('moving'); handle.setPointerCapture(e.pointerId); q('.tabmenu').hidden = true;
      const mv = (ev) => { uiPos[name] = { x: ev.clientX - ox, y: ev.clientY - oy }; placeUi(name, uiPos[name]); };
      const up = () => { elx.classList.remove('moving'); handle.removeEventListener('pointermove', mv); handle.removeEventListener('pointerup', up); handle.removeEventListener('pointercancel', up); try { chrome.storage.local.set({ penUiPos: uiPos }); } catch { /* 무시 */ } };
      handle.addEventListener('pointermove', mv); handle.addEventListener('pointerup', up); handle.addEventListener('pointercancel', up);
    });
    handle.addEventListener('dblclick', () => { delete uiPos[name]; placeUi(name, null); try { chrome.storage.local.set({ penUiPos: uiPos }); } catch { /* 무시 */ } });
  }
  moveHandle(q('.grip'), 'bar'); moveHandle(q('.pgrip'), 'panel');
  try { chrome.storage.local.get('penUiPos').then(({ penUiPos }) => { uiPos = penUiPos || {}; placeUi('bar', uiPos.bar); placeUi('panel', uiPos.panel); }); } catch { /* 무시 */ }
  addEventListener('resize', () => { placeUi('bar', uiPos.bar); placeUi('panel', uiPos.panel); });

  // ---------- 탭 이동: 그림은 탭마다 남고, 고른 탭에도 펜툴을 띄운다 ----------
  async function openTabs() {
    const box = q('.tabmenu');
    if (!box.hidden) { box.hidden = true; return; }
    let r; try { r = await chrome.runtime.sendMessage({ type: 'PEN_TABS' }); } catch { r = null; }
    if (!r?.ok) { toast('확장 프로그램을 새로 고쳤다면 페이지를 새로고침(F5)해 주세요.'); return; }
    box.innerHTML = '<h6>탭 이동</h6>';
    for (const t of r.tabs) {
      const b = document.createElement('button'); b.className = t.active ? 'cur' : ''; b.disabled = t.active;
      b.title = t.ok ? '이 탭으로 가서 펜툴 띄우기' : '이 탭으로 가기 (펜툴을 띄울 수 없는 페이지)';
      const fv = t.icon && /^(https?:|data:image)/.test(t.icon) ? Object.assign(document.createElement('img'), { src: t.icon }) : Object.assign(document.createElement('i'), { className: 'fv' });
      fv.onerror = () => fv.replaceWith(Object.assign(document.createElement('i'), { className: 'fv' }));
      const tt = Object.assign(document.createElement('span'), { className: 'tt', textContent: t.title || t.url });
      b.append(fv, tt); if (t.pen) b.append(Object.assign(document.createElement('span'), { className: 'pn', textContent: '그림' }));
      b.onclick = async () => { box.hidden = true; finishDrawing(); try { await chrome.runtime.sendMessage({ type: 'PEN_GO', id: t.id }); } catch { /* 무시 */ } };
      box.appendChild(b);
    }
    box.insertAdjacentHTML('beforeend', '<p class="tip">그린 것은 탭마다 그대로 남아요. Ctrl+C 한 뒤 다른 탭에서 Ctrl+V로 옮길 수 있어요.</p>');
    const br = q('.b-tabs').getBoundingClientRect();
    box.style.left = `${Math.max(8, Math.min(innerWidth - 288 * zk, br.right - 280 * zk)) / zk}px`; box.hidden = false;
    const hgt = box.getBoundingClientRect().height, below = innerHeight - br.bottom - 8 >= hgt;
    box.style.top = `${(below ? br.bottom + 8 : Math.max(8, br.top - 8 - hgt)) / zk}px`; box.style.transformOrigin = below ? 'top' : 'bottom';
  }
  q('.b-tabs').onclick = openTabs;
  addEventListener('pointerdown', (e) => { if (!e.composedPath().some((x) => x?.classList?.contains?.('tabmenu') || x?.classList?.contains?.('b-tabs'))) q('.tabmenu').hidden = true; }, true);
  // 탭끼리 복사·붙여넣기
  function loadClip() { try { chrome.storage.local.get('penClip').then(({ penClip }) => { if (penClip?.at > (clip?.at || 0)) { clip = penClip.list; clip.at = penClip.at; pasteN = 0; } }); } catch { /* 무시 */ } }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) loadClip(); });
  addEventListener('focus', loadClip);

  // ---------- 잇기 (Ctrl+J) ----------
  const flip = (nodes) => nodes.slice().reverse().map((n) => ({ ...n, i: n.o, o: n.i }));
  function join() {
    finishDrawing();
    const list = pickedList();
    if (list.length === 1) {
      const p = paths[list[0]];
      if (p.closed || p.nodes.length < 2) { toast('열린 패스를 고르십시오.'); return; }
      checkpoint();
      const a = p.nodes[0], z = p.nodes[p.nodes.length - 1];
      if (dist(a, z) < 1.5) { a.i = z.i; p.nodes.pop(); }
      p.closed = true; render(); toast('패스를 닫았습니다.'); return;
    }
    if (list.length !== 2) { toast('열린 패스 두 개를 고르고 Ctrl+J를 누르십시오.'); return; }
    let [ia, ib] = list; const A = paths[ia], B = paths[ib];
    if (A.closed || B.closed) { toast('닫힌 패스는 이을 수 없습니다. 가위로 먼저 여십시오.'); return; }
    checkpoint();
    const opts = [[false, false], [false, true], [true, false], [true, true]].map(([ra, rb]) => {
      const a = ra ? A.nodes[0] : A.nodes[A.nodes.length - 1], b = rb ? B.nodes[B.nodes.length - 1] : B.nodes[0];
      return { ra, rb, d: dist(a, b) };
    }).sort((x, y) => x.d - y.d)[0];
    let an = opts.ra ? flip(A.nodes) : A.nodes, bn = opts.rb ? flip(B.nodes) : B.nodes;
    if (opts.d < 1.5) { an[an.length - 1].o = bn[0].o; bn = bn.slice(1); }
    A.nodes = an.concat(bn);
    paths.splice(ib, 1);
    sel = { p: ia, n: -1 }; pickOnly(ia); render(); toast('두 패스를 이었습니다.');
  }

  function penOnPath(ti, p) {
    const P = paths[ti], N = P.nodes, hitK = N.findIndex((n) => dist(n, p) < 7 * zk);
    if (hitK >= 0) {
      if (!P.closed && (hitK === 0 || hitK === N.length - 1)) {
        checkpoint(); if (hitK === 0 && N.length > 1) P.nodes = flip(N);
        drawing = ti; editIdx = -1; sel = { p: ti, n: P.nodes.length - 1 }; pickOnly(ti); hover = p; render(); toast('이어 그리기'); return true;
      }
      if (N.length > 2) { checkpoint(); N.splice(hitK, 1); sel = { p: ti, n: -1 }; render(); ripple(p); return true; }
      return false;
    }
    const nb = nearest(p, ti);
    if (nb && nb.d < 7 * zk) { checkpoint(); const ni = insertAt(P, nb.j, nb.t); sel = { p: ti, n: ni }; bornKey = `${ti}:${ni}`; render(); return true; }
    return false;
  }

  // ---------- 가위 · 점 추가 ----------
  const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  const bez = (a, b, t) => { const P1 = a.o || a, P2 = b.i || b, u = 1 - t;
    return { x: u * u * u * a.x + 3 * u * u * t * P1.x + 3 * u * t * t * P2.x + t * t * t * b.x, y: u * u * u * a.y + 3 * u * u * t * P1.y + 3 * u * t * t * P2.y + t * t * t * b.y }; };
  function nearest(p, only = -1) {
    let best = null;
    paths.forEach((path, pi) => {
      if (only >= 0 && pi !== only) return;
      const N = path.nodes, L = N.length, segs = path.closed ? L : L - 1;
      for (let j = 0; j < segs; j++) {
        const a = N[j], b = N[(j + 1) % L];
        for (let s = 0; s <= 60; s++) { const t = s / 60, q2 = bez(a, b, t), d = dist(p, q2); if (!best || d < best.d) best = { pi, j, t, d }; }
      }
    });
    return best;
  }
  function insertAt(path, j, t) { // 드 카스텔조 분할: 모양은 그대로, 앵커만 하나 늘어남
    const L = path.nodes.length, a = path.nodes[j], b = path.nodes[(j + 1) % L];
    const P0 = a, P1 = a.o || a, P2 = b.i || b, P3 = b;
    const A1 = lerp(P0, P1, t), B1 = lerp(P1, P2, t), C1 = lerp(P2, P3, t), A2 = lerp(A1, B1, t), B2 = lerp(B1, C1, t), M = lerp(A2, B2, t);
    a.o = A1; b.i = C1;
    path.nodes.splice(j + 1, 0, { x: M.x, y: M.y, i: A2, o: B2 });
    return j + 1;
  }
  function splitAt(pi, k) {
    const path = paths[pi], N = path.nodes;
    const copy = (n) => JSON.parse(JSON.stringify(n));
    if (path.closed) {
      const nodes = N.slice(k).concat(N.slice(0, k)).map(copy);
      const end = copy(nodes[0]); nodes[0].i = null; end.o = null;
      path.nodes = nodes.concat([end]); path.closed = false; delete path.more;
      return [pi];
    }
    if (k === 0 || k === N.length - 1) return null;
    const a = N.slice(0, k + 1).map(copy), b = N.slice(k).map(copy);
    a[a.length - 1].o = null; b[0].i = null;
    path.nodes = a;
    paths.splice(pi + 1, 0, { ...path, nodes: b });
    return [pi, pi + 1];
  }
  function cutAt(p) {
    const hitA = (() => { for (let pi = 0; pi < paths.length; pi++) { const k = paths[pi].nodes.findIndex((n) => dist(n, p) < 7 * zk); if (k >= 0) return { pi, k }; } return null; })();
    checkpoint();
    let pi, k;
    if (hitA) ({ pi, k } = hitA);
    else {
      const nb = nearest(p);
      if (!nb || nb.d > 8 * zk) { undoStack.pop(); syncUndo(); toast('선이나 앵커 위를 클릭하십시오.'); return; }
      pi = nb.pi; k = insertAt(paths[pi], nb.j, nb.t);
    }
    const r = splitAt(pi, k);
    if (!r) { undoStack.pop(); syncUndo(); toast('끝점은 자를 수 없습니다.'); return; }
    picked = new Set(r); sel = { p: r[r.length - 1], n: -1 }; render(); ripple(p); toast(r.length > 1 ? '둘로 나눴습니다.' : '도형을 열었습니다.');
  }
  function toggleSmooth(path, k) {
    const n = path.nodes[k];
    if (n.i || n.o) { n.i = n.o = null; n.c = false; return; }
    const L = path.nodes.length;
    const prev = k > 0 ? path.nodes[k - 1] : path.closed ? path.nodes[L - 1] : null;
    const next = k < L - 1 ? path.nodes[k + 1] : path.closed ? path.nodes[0] : null;
    const a = prev || n, b = next || n;
    let tx = b.x - a.x, ty = b.y - a.y; const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
    const li = prev ? dist(prev, n) / 3 : 40, lo = next ? dist(next, n) / 3 : 40;
    n.i = { x: n.x - tx * li, y: n.y - ty * li }; n.o = { x: n.x + tx * lo, y: n.y + ty * lo }; n.c = false;
  }

  // ---------- 그림(마스크) 계산: 페인트 통 · 패스파인더 ----------
  function bboxOf(list) {
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const i of list) {
      const e = art.querySelector(`[data-p="${i}"]`); if (!e) continue;
      const b = e.getBBox(), w = (paths[i].sw || 0) / 2;
      x1 = Math.min(x1, b.x - w); y1 = Math.min(y1, b.y - w); x2 = Math.max(x2, b.x + b.width + w); y2 = Math.max(y2, b.y + b.height + w);
    }
    return x1 === Infinity ? null : { x: x1 - 4, y: y1 - 4, w: x2 - x1 + 8, h: y2 - y1 + 8 };
  }
  function grid(bb, maxPx = 1600, maxS = 4) {
    const s = Math.max(0.25, Math.min(maxS, maxPx / Math.max(bb.w, bb.h)));
    const W = Math.ceil(bb.w * s), H = Math.ceil(bb.h * s);
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.setTransform(s, 0, 0, s, -bb.x * s, -bb.y * s);
    return { s, W, H, ctx, bb };
  }
  function maskOf(g, draw) {
    g.ctx.save(); g.ctx.setTransform(1, 0, 0, 1, 0, 0); g.ctx.clearRect(0, 0, g.W, g.H); g.ctx.restore();
    draw(g.ctx);
    const d = g.ctx.getImageData(0, 0, g.W, g.H).data, m = new Uint8Array(g.W * g.H);
    for (let i = 0; i < m.length; i++) m[i] = d[i * 4 + 3] > 110 ? 1 : 0;
    return m;
  }
  const fillMask = (g, p) => maskOf(g, (ctx) => { ctx.fillStyle = '#000'; ctx.fill(new Path2D(pathD(p)), rule(p)); });
  // 마스크 → 윤곽선(픽셀 경계를 따라 고리) → 점 줄이기 → 부드러운 앵커
  function trace(m, W, H) {
    const at = (x, y) => x >= 0 && y >= 0 && x < W && y < H && m[y * W + x];
    const K = (x, y) => y * (W + 1) + x, edges = new Map();
    const add = (a, b) => { let l = edges.get(a); if (!l) edges.set(a, l = []); l.push(b); };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (!m[y * W + x]) continue;
      if (!at(x, y - 1)) add(K(x, y), K(x + 1, y));
      if (!at(x + 1, y)) add(K(x + 1, y), K(x + 1, y + 1));
      if (!at(x, y + 1)) add(K(x + 1, y + 1), K(x, y + 1));
      if (!at(x - 1, y)) add(K(x, y + 1), K(x, y));
    }
    const loops = [];
    while (edges.size) {
      const start = edges.keys().next().value; let cur = start; const pts = [];
      for (let guard = 0; guard < 4e6; guard++) {
        const l = edges.get(cur); if (!l) break;
        const nx = l.pop(); if (!l.length) edges.delete(cur);
        pts.push({ x: cur % (W + 1), y: Math.floor(cur / (W + 1)) }); cur = nx;
        if (cur === start) break;
      }
      if (pts.length >= 8) loops.push(pts);
    }
    return loops;
  }
  function rdp(pts, tol) {
    if (pts.length < 3) return pts;
    const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
    const st = [[0, pts.length - 1]];
    while (st.length) {
      const [a, b] = st.pop(); let md = 0, mi = -1;
      const A = pts[a], B = pts[b], dx = B.x - A.x, dy = B.y - A.y, L = Math.hypot(dx, dy) || 1;
      for (let i = a + 1; i < b; i++) { const d = Math.abs((pts[i].x - A.x) * dy - (pts[i].y - A.y) * dx) / L; if (d > md) { md = d; mi = i; } }
      if (md > tol) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
    }
    return pts.filter((_, i) => keep[i]);
  }
  function rdpClosed(pts, tol) {
    let far = 0, fd = 0; for (let i = 1; i < pts.length; i++) { const d = dist(pts[0], pts[i]); if (d > fd) { fd = d; far = i; } }
    const a = rdp(pts.slice(0, far + 1), tol), b = rdp(pts.slice(far).concat([pts[0]]), tol);
    return a.slice(0, -1).concat(b.slice(0, -1));
  }
  // 점 목록 → 앵커. 많이 꺾인 곳(cornerDeg 이상)은 뾰족, 나머지는 부드러운 핸들
  function toNodes(pts, closed, cornerDeg = 55) {
    const L = pts.length;
    return pts.map((p, k) => {
      const prev = k > 0 ? pts[k - 1] : closed ? pts[L - 1] : null, next = k < L - 1 ? pts[k + 1] : closed ? pts[0] : null;
      if (!prev || !next) return { x: p.x, y: p.y, i: null, o: null };
      const a1 = Math.atan2(p.y - prev.y, p.x - prev.x), a2 = Math.atan2(next.y - p.y, next.x - p.x);
      let turn = Math.abs(a2 - a1) * 180 / Math.PI; if (turn > 180) turn = 360 - turn;
      if (turn > cornerDeg) return { x: p.x, y: p.y, i: null, o: null };
      let tx = next.x - prev.x, ty = next.y - prev.y; const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
      const li = dist(prev, p) / 3, lo = dist(p, next) / 3;
      return { x: p.x, y: p.y, i: { x: p.x - tx * li, y: p.y - ty * li }, o: { x: p.x + tx * lo, y: p.y + ty * lo } };
    });
  }
  // 마스크 → 패스 하나(구멍·조각은 more). 너무 작은 조각은 버림
  function maskToPath(g, m, styleSrc, tol = null, cornerDeg = 55) {
    const loops = trace(m, g.W, g.H)
      .map((pts) => pts.map((p) => ({ x: p.x / g.s + g.bb.x, y: p.y / g.s + g.bb.y })))
      .map((pts) => rdpClosed(pts, tol ?? Math.max(1.1, 1.2 / g.s)))
      .filter((pts) => pts.length >= 3 && Math.abs(area(pts)) > 4)
      .sort((a, b) => Math.abs(area(b)) - Math.abs(area(a)));
    if (!loops.length) return null;
    const rings = loops.map((pts) => toNodes(pts, true, cornerDeg));
    return { ...styleSrc, nodes: rings[0], closed: true, more: rings.length > 1 ? rings.slice(1) : undefined };
  }
  const area = (pts) => { let a = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q2 = pts[(i + 1) % pts.length]; a += p.x * q2.y - q2.x * p.y; } return a / 2; };
  const curFill = () => (fillUI.kind === 'none' ? fillUI.a : fillFromUI());

  // 페인트 통: 모든 선을 벽으로 보고, 클릭한 칸만 채운 새 면을 만든다 (라이브 페인트처럼 칸마다 다른 색)
  function bucketAt(p) {
    const all = paths.map((_, i) => i);
    const bb = bboxOf(all);
    if (!bb || p.x < bb.x || p.y < bb.y || p.x > bb.x + bb.w || p.y > bb.y + bb.h) { toast('선으로 둘러싸인 칸 안을 클릭하십시오.'); return; }
    const g = grid(bb, 1400, 3);
    const wall = maskOf(g, (ctx) => {
      ctx.strokeStyle = '#000'; ctx.lineJoin = ctx.lineCap = 'round';
      for (const pa of paths) { if (pa.nodes.length < 2 || pa.hidden) continue; ctx.lineWidth = Math.max(pa.sw || 0, 1.2 / g.s * 2); ctx.stroke(new Path2D(pathD(pa))); }
    });
    const W = g.W, H = g.H, sx = Math.floor((p.x - bb.x) * g.s), sy = Math.floor((p.y - bb.y) * g.s);
    if (wall[sy * W + sx]) { toast('선 위가 아니라 칸 안을 클릭하십시오.'); return; }
    const reg = new Uint8Array(W * H), stack = new Int32Array(W * H); let sp = 0, leak = false;
    stack[sp++] = sy * W + sx; reg[sy * W + sx] = 1;
    while (sp) {
      const i = stack[--sp], x = i % W, y = (i - x) / W;
      if (x === 0 || y === 0 || x === W - 1 || y === H - 1) { leak = true; break; }
      for (const j of [i - 1, i + 1, i - W, i + W]) if (!reg[j] && !wall[j]) { reg[j] = 1; stack[sp++] = j; }
    }
    if (leak) { toast('열린 칸입니다. 선으로 완전히 둘러싸인 곳을 클릭하십시오.'); return; }
    // 선 밑으로 조금 넓혀서 틈이 안 보이게
    const grow = Math.max(1, Math.round(g.s));
    for (let r = 0; r < grow; r++) { const c = reg.slice(); for (let i = W; i < c.length - W; i++) if (!c[i] && (c[i - 1] || c[i + 1] || c[i - W] || c[i + W])) reg[i] = 1; }
    const np = maskToPath(g, reg, { stroke: style.stroke, sw: 0, op: style.op, fill: curFill() });
    if (!np) return;
    checkpoint();
    // 클릭한 곳을 덮고 있는 맨 위 면 바로 위에 넣는다 (선은 위에서 그대로 보이게 선 있는 패스들 밑)
    let at = 0;
    art.querySelectorAll('path').forEach((e) => { const i = +e.dataset.p; if (paths[i].fill && e.isPointInFill(new DOMPoint(p.x, p.y))) at = i + 1; });
    const firstStroke = paths.findIndex((pa, i) => i >= at && pa.sw > 0);
    at = firstStroke >= 0 ? Math.min(at, firstStroke) : at;
    paths.splice(at, 0, np);
    sel = { p: -1, n: -1 }; pickOnly(-1);
    render(); ripple(p);
  }

  // 패스파인더: 고른 모양들을 그림으로 겹쳐 계산 → 새 패스
  function pathfinder(op) {
    finishDrawing();
    const list = pickedList();
    if (list.length < 2) { toast('패스를 두 개 이상 고르십시오.'); return; }
    const bb = bboxOf(list); if (!bb) return;
    // 나누기: 칠할 면이 없으면(선끼리) 교차점에서 곡선 그대로 자르고, 면이 있으면 열린 선은 '자르는 선'으로만 쓴다
    const isShape = (pa) => !!pa.fill || pa.closed;
    if (op === 'divide' && !list.some((i) => isShape(paths[i]))) { divideLines(list); return; }
    const cutters = op === 'divide' ? list.filter((i) => !isShape(paths[i])) : [];
    if (op === 'divide') list.splice(0, list.length, ...list.filter((i) => isShape(paths[i])));
    const g = grid(bb, 1600, 4), N = g.W * g.H;
    const masks = list.map((i) => fillMask(g, paths[i]));
    const top = paths[list[list.length - 1]], bottom = paths[list[0]];
    const styleOf = (p) => ({ stroke: p.stroke, sw: p.sw, op: p.op ?? 1, fill: p.fill || (p.sw > 0 ? null : '#a3b3d2') });
    const out = [];
    if (op === 'divide') {
      const sig = new Int32Array(N);
      masks.forEach((m, k) => { for (let i = 0; i < N; i++) if (m[i]) sig[i] |= 1 << k; });
      const sig0 = sig.slice();
      let grow = 0;
      if (cutters.length) { // 자르는 선 자리는 비워서 조각을 가른다
        const cm = maskOf(g, (ctx) => { ctx.strokeStyle = '#000'; ctx.lineCap = ctx.lineJoin = 'round'; for (const i of cutters) { ctx.lineWidth = Math.max(paths[i].sw || 0, 1.5 / g.s); ctx.stroke(new Path2D(pathD(paths[i]))); } });
        for (let i = 0; i < N; i++) if (cm[i]) sig[i] = 0;
        grow = Math.ceil(Math.max(...cutters.map((i) => paths[i].sw || 1)) / 2 * g.s) + 1;
      }
      const W = g.W, lab = new Int32Array(N), st = new Int32Array(N); let nl = 0;
      for (let i0 = 0; i0 < N; i0++) {
        if (!sig[i0] || lab[i0]) continue;
        const s = sig[i0]; nl++; let sp = 0, cnt = 0; st[sp++] = i0; lab[i0] = nl;
        const m = new Uint8Array(N);
        while (sp) { const i = st[--sp]; m[i] = 1; cnt++; const x = i % W;
          for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < N && !lab[j] && sig[j] === s) { lab[j] = nl; st[sp++] = j; } }
        if (cnt < 20) continue;
        for (let r = 0; r < grow; r++) { const c = m.slice(); for (let i = W; i < N - W; i++) if (!c[i] && sig0[i] === s && (c[i - 1] || c[i + 1] || c[i - W] || c[i + W])) m[i] = 1; }
        const k = 31 - Math.clz32(s); // 이 조각을 덮는 맨 위 모양의 색
        const np = maskToPath(g, m, styleOf(paths[list[k]])); if (np) out.push(np);
      }
    } else {
      const m = new Uint8Array(N);
      for (let i = 0; i < N; i++) {
        let c = 0; for (const mk of masks) c += mk[i];
        m[i] = op === 'unite' ? (c > 0 ? 1 : 0) : op === 'inter' ? (c === masks.length ? 1 : 0) : op === 'excl' ? (c % 2) : (masks[0][i] && c === 1 ? 1 : 0);
      }
      const np = maskToPath(g, m, styleOf(op === 'minus' ? bottom : top)); if (np) out.push(np);
    }
    if (!out.length) { toast('결과가 비었습니다. 모양이 겹치는지 확인하십시오.'); return; }
    checkpoint();
    const gone = [...new Set([...list, ...cutters])].sort((a, b) => b - a);
    const at0 = Math.min(...gone);
    for (const i of gone) paths.splice(i, 1);
    list.splice(0, list.length, at0);
    paths.splice(list[0], 0, ...out);
    picked = new Set(out.map((_, k) => list[0] + k)); sel = { p: list[0] + out.length - 1, n: -1 };
    syncInspector(); render();
    toast({ unite: '합쳤습니다.', minus: '앞 모양을 뺐습니다.', inter: '겹친 부분만 남겼습니다.', excl: '겹친 곳을 뺐습니다.', divide: `${out.length}조각으로 나눴습니다.` }[op]);
  }

  // 선끼리 나누기: 모든 교차점(자기 자신과 꼬인 곳 포함)을 찾아 그 자리에 점을 넣고 자른다. 곡선 모양은 그대로
  function divideLines(list) {
    const STEPS = 48, items = [];
    for (const pi of list) {
      const P = paths[pi], N = P.nodes, L = N.length, n = P.closed ? L : L - 1;
      for (let j = 0; j < n; j++) {
        const poly = []; for (let s2 = 0; s2 <= STEPS; s2++) poly.push(bez(N[j], N[(j + 1) % L], s2 / STEPS));
        const xs = poly.map((v) => v.x), ys = poly.map((v) => v.y);
        items.push({ pi, j, poly, x1: Math.min(...xs), x2: Math.max(...xs), y1: Math.min(...ys), y2: Math.max(...ys) });
      }
    }
    const X = (p1, p2, p3, p4) => {
      const d = (p2.x - p1.x) * (p4.y - p3.y) - (p2.y - p1.y) * (p4.x - p3.x); if (Math.abs(d) < 1e-9) return null;
      const u = ((p3.x - p1.x) * (p4.y - p3.y) - (p3.y - p1.y) * (p4.x - p3.x)) / d, v = ((p3.x - p1.x) * (p2.y - p1.y) - (p3.y - p1.y) * (p2.x - p1.x)) / d;
      return u >= 0 && u < 1 && v >= 0 && v < 1 ? [u, v] : null;
    };
    const cuts = new Map(); const addCut = (pi, j, t, pnt) => { if (!cuts.has(pi)) cuts.set(pi, []); cuts.get(pi).push({ j, t, x: pnt.x, y: pnt.y }); };
    for (let a = 0; a < items.length; a++) for (let b = a; b < items.length; b++) {
      const A = items[a], B = items[b];
      if (A.x2 < B.x1 - 1 || B.x2 < A.x1 - 1 || A.y2 < B.y1 - 1 || B.y2 < A.y1 - 1) continue;
      for (let k = 0; k < STEPS; k++) for (let l = a === b ? k + 2 : 0; l < STEPS; l++) {
        const r = X(A.poly[k], A.poly[k + 1], B.poly[l], B.poly[l + 1]); if (!r) continue;
        const tA = (k + r[0]) / STEPS, tB = (l + r[1]) / STEPS, pnt = lerp(A.poly[k], A.poly[k + 1], r[0]);
        // 같은 패스의 이웃 구간이 공유하는 점은 교차가 아님
        if (A.pi === B.pi && paths[A.pi].nodes.some((n) => dist(n, pnt) < 1.2)) continue;
        addCut(A.pi, A.j, tA, pnt); addCut(B.pi, B.j, tB, pnt);
      }
    }
    if (!cuts.size) { toast('교차하는 곳이 없습니다.'); return; }
    checkpoint();
    const pieces = new Map();
    for (const [pi, list2] of cuts) {
      const P = paths[pi];
      list2.sort((x, y) => y.j - x.j || y.t - x.t);
      const uniq = []; for (const c of list2) if (!uniq.some((u) => Math.hypot(u.x - c.x, u.y - c.y) < 1)) uniq.push(c);
      let lastJ = -1, lastT = 1;
      for (const c of uniq) {
        if (c.j !== lastJ) { lastJ = c.j; lastT = 1; }
        const L = P.nodes.length, tt = c.t / lastT;
        if (tt < 0.01) P.nodes[c.j]._cut = 1;
        else if (tt > 0.99) P.nodes[(c.j + 1) % L]._cut = 1;
        else { const ni = insertAt(P, c.j, tt); P.nodes[ni]._cut = 1; lastT = c.t; }
      }
      let nodes = P.nodes; const L = nodes.length;
      let idx = nodes.map((n, i) => (n._cut ? i : -1)).filter((i) => i >= 0);
      nodes.forEach((n) => delete n._cut);
      const cp = (n) => JSON.parse(JSON.stringify(n));
      if (P.closed) { const r0 = idx[0]; nodes = nodes.slice(r0).concat(nodes.slice(0, r0)).concat([nodes[r0]]); idx = idx.map((i) => (i - r0 + L) % L).concat([L]); }
      const parts = []; let prev = 0;
      for (const k of idx.concat([nodes.length - 1])) {
        if (k <= prev) continue;
        const seg = nodes.slice(prev, k + 1).map(cp); seg[0].i = null; seg[seg.length - 1].o = null;
        if (seg.length >= 2) parts.push(seg); prev = k;
      }
      pieces.set(P, parts);
    }
    const next = [], newPicked = [];
    for (const P of paths) {
      const parts = pieces.get(P);
      if (!parts) { next.push(P); continue; }
      for (const nodes of parts) { newPicked.push(next.length); next.push({ ...P, nodes, closed: false, more: undefined }); }
    }
    paths = next; picked = new Set(newPicked); sel = { p: newPicked[newPicked.length - 1], n: -1 }; editIdx = -1;
    syncInspector(); render(); toast(`교차점에서 ${newPicked.length}조각으로 나눴습니다.`);
  }

  // 다듬기: 곡선을 촘촘히 따라 찍은 뒤 점을 줄이고 부드러운 핸들을 다시 단다. 연달아 누를수록 더 매끈해짐
  // 다듬기: 슬라이더로 앵커 수를 정하면 바로 미리 보기 (적게 = 더 매끈). Enter 적용, Esc 취소
  let sm = null;
  const smSample = (nodes, closed) => {
    const pts = [], L = nodes.length, segs = closed ? L : L - 1;
    for (let j = 0; j < segs; j++) for (let s2 = 0; s2 < 16; s2++) pts.push(bez(nodes[j], nodes[(j + 1) % L], s2 / 16));
    if (!closed) pts.push({ x: nodes[L - 1].x, y: nodes[L - 1].y });
    return pts;
  };
  function smRing(pts, closed, want, orig) {
    if (want >= orig.length) return orig.map((n) => ({ ...n, i: n.i && { ...n.i }, o: n.o && { ...n.o } }));
    const mn = closed ? 3 : 2; want = Math.max(mn, want);
    let lo = 0.02, hi = 400, best = null;
    for (let k = 0; k < 22; k++) { // 앵커 수가 want 이하가 되는 가장 작은 허용 오차
      const t = Math.sqrt(lo * hi), r = closed ? rdpClosed(pts, t) : rdp(pts, t);
      if (r.length <= want) { best = r; hi = t; } else lo = t;
    }
    if (!best || best.length < mn) return orig;
    return toNodes(best, closed, 100);
  }
  function openSmooth() {
    finishDrawing();
    if (sm) { closeSmooth(true); return; }
    const list = pickedList().filter((i) => paths[i].nodes.length >= 3 || (paths[i].more || []).length);
    if (!list.length) { toast('앵커가 3개 이상인 패스를 고르십시오.'); return; }
    checkpoint();
    // 원본 앵커는 패스에 따로 남겨 둔다(p.smo) → 다시 열어도 슬라이더를 올려 원래대로 돌아갈 수 있다. 그 뒤 손으로 고쳤으면 원본은 버린다
    const key = (p) => JSON.stringify([p.nodes, p.more || null]);
    const items = list.map((i) => {
      const p = paths[i];
      if (p.smo && p.smoKey !== key(p)) { delete p.smo; delete p.smoKey; }
      const cur = { nodes: clone(p.nodes), more: p.more ? clone(p.more) : null };
      const base = p.smo || cur;
      const rings = [{ nodes: clone(base.nodes), closed: p.closed }, ...(base.more || []).map((r) => ({ nodes: clone(r), closed: true }))];
      rings.forEach((r) => { r.pts = smSample(r.nodes, r.closed); }); return { i, rings, cur, had: !!p.smo };
    });
    const total = items.reduce((a, it) => a + it.rings.reduce((b, r) => b + r.nodes.length, 0), 0);
    const now = items.reduce((a, it) => a + paths[it.i].nodes.length + (paths[it.i].more || []).reduce((b, r) => b + r.length, 0), 0);
    const min = items.reduce((a, it) => a + it.rings.reduce((b, r) => b + (r.closed ? 3 : 2), 0), 0);
    sm = { items, total, min };
    const box = q('.smpop'), rg = q('.i-smn');
    rg.min = min; rg.max = total; rg.value = now; q('.o-smn').textContent = `${now}`; q('.o-smt').textContent = `/ ${total}`;
    q('.sm-reset').disabled = now >= total;
    box.hidden = false;
    const br = q('.b-smooth').getBoundingClientRect(), hgt = box.getBoundingClientRect().height, below = innerHeight - br.bottom - 8 >= hgt;
    box.style.left = `${Math.max(8, Math.min(innerWidth - 268 * zk, br.left + br.width / 2 - 130 * zk)) / zk}px`;
    box.style.top = `${(below ? br.bottom + 8 : Math.max(8, br.top - 8 - hgt)) / zk}px`;
    setTimeout(() => rg.focus(), 0);
  }
  function previewSmooth(want) {
    if (!sm) return;
    const f = (want - sm.min) / Math.max(1, sm.total - sm.min);
    let got = 0;
    for (const it of sm.items) {
      const p = paths[it.i]; if (!p) continue;
      const out = it.rings.map((r) => { const mn = r.closed ? 3 : 2, w = Math.round(mn + f * (r.nodes.length - mn)); const n = smRing(r.pts, r.closed, w, r.nodes); got += n.length; return n; });
      p.nodes = out[0]; if (p.more) p.more = out.slice(1);
    }
    q('.o-smn').textContent = `${got}`; q('.sm-reset').disabled = got >= sm.total; render();
  }
  function closeSmooth(apply) {
    if (!sm) return;
    const n = +q('.o-smn').textContent;
    if (!apply) { for (const it of sm.items) { const p = paths[it.i]; if (!p) continue; p.nodes = it.cur.nodes; if (p.more) p.more = it.cur.more; } undoStack.pop(); syncUndo(); }
    else {
      for (const it of sm.items) {
        const p = paths[it.i]; if (!p) continue;
        const back = p.nodes.length >= it.rings[0].nodes.length && JSON.stringify(p.nodes) === JSON.stringify(it.rings[0].nodes);
        if (back) { delete p.smo; delete p.smoKey; } else { p.smo = { nodes: it.rings[0].nodes.map((x) => ({ ...x })), more: p.more ? it.rings.slice(1).map((r) => r.nodes) : null }; p.smoKey = JSON.stringify([p.nodes, p.more || null]); }
      }
      toast(n >= sm.total ? '원래대로 돌렸습니다.' : `다듬었습니다 · 앵커 ${sm.total} → ${n}`);
    }
    sm = null; q('.smpop').hidden = true; render();
  }
  const smooth = openSmooth;
  q('.b-smooth').onclick = openSmooth;
  q('.i-smn').addEventListener('input', (e) => previewSmooth(+e.target.value));
  q('.i-smn').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); closeSmooth(true); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeSmooth(false); } });
  q('.sm-reset').onclick = () => { if (!sm) return; q('.i-smn').value = sm.total; previewSmooth(sm.total); };
  q('.sm-ok').onclick = () => closeSmooth(true); q('.sm-no').onclick = () => closeSmooth(false);
  addEventListener('pointerdown', (e) => { if (sm && !e.composedPath().some((x) => x?.classList?.contains?.('smpop') || x?.classList?.contains?.('b-smooth'))) closeSmooth(true); }, true);

  // ---------- 순서 바꾸기 ----------
  function arrange(how) {
    finishDrawing();
    const list = pickedList(); if (!list.length) return;
    checkpoint();
    const selObj = paths[sel.p] || null;
    const objs = paths.slice(), chosen = new Set(list.map((i) => objs[i]));
    if (how === 'front') paths = objs.filter((o) => !chosen.has(o)).concat(objs.filter((o) => chosen.has(o)));
    else if (how === 'back') paths = objs.filter((o) => chosen.has(o)).concat(objs.filter((o) => !chosen.has(o)));
    else if (how === 'up') { for (let i = objs.length - 2; i >= 0; i--) if (chosen.has(objs[i]) && !chosen.has(objs[i + 1])) [objs[i], objs[i + 1]] = [objs[i + 1], objs[i]]; paths = objs; }
    else { for (let i = 1; i < objs.length; i++) if (chosen.has(objs[i]) && !chosen.has(objs[i - 1])) [objs[i], objs[i - 1]] = [objs[i - 1], objs[i]]; paths = objs; }
    picked = new Set([...chosen].map((o) => paths.indexOf(o)));
    sel = { p: selObj && chosen.has(selObj) ? paths.indexOf(selObj) : [...picked].pop(), n: -1 };
    render(); toast({ front: '맨 앞으로', back: '맨 뒤로', up: '한 칸 앞으로', down: '한 칸 뒤로' }[how]);
  }
  qa('.ar').forEach((b) => { b.onclick = () => arrange(b.dataset.a); });
  qa('.pf').forEach((b) => { b.onclick = () => pathfinder(b.dataset.op); });

  // ---------- 키보드 (켜져 있을 때만, 페이지 단축키보다 먼저) ----------
  function onKey(e) {
    if (!on) return;
    if (e.altKey && e.code === 'KeyP' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); e.stopPropagation(); setPaused(!paused); return; }
    if (paused) return;
    if (e.key === 'Control' || e.key === 'Meta') { if (!ctrlHeld) { ctrlHeld = true; syncCursor(); render(); } return; }
    if (q('.help-back').classList.contains('show')) { if (e.key === 'Escape' || e.key === '?') { toggleHelp(); e.preventDefault(); e.stopPropagation(); } return; }
    if (q('.dlg-back').classList.contains('show')) { if (e.key === 'Escape') { closeDlg(); e.preventDefault(); e.stopPropagation(); } return; }
    if (e.composedPath()[0]?.tagName === 'INPUT' && e.key !== 'Escape') return;
    const mod = e.ctrlKey || e.metaKey, key = e.key.toLowerCase(), code = e.code;
    let used = true;
    if (mod && key === 'z') e.shiftKey ? restore(redoStack, undoStack) : restore(undoStack, redoStack);
    else if (mod && key === 'y') restore(redoStack, undoStack);
    else if (mod && key === 's') exportSvg();
    else if (mod && key === 'j') join();
    else if (mod && key === 'c') used = copySel();
    else if (mod && key === 'v') used = pasteSel();
    else if (mod && key === 'd') duplicate();
    else if (mod && key === 'g') group(!e.shiftKey);
    else if (mod && key === 'u') setSnap(!snapOn);
    else if (mod && code === 'BracketRight') arrange(e.shiftKey ? 'front' : 'up');
    else if (mod && code === 'BracketLeft') arrange(e.shiftKey ? 'back' : 'down');
    else if (mod) used = false;
    else if (key === 'p') setTool('pen');
    else if (key === 'a' || (key === 'v' && !e.shiftKey)) setTool('select');
    else if (key === 'c') setTool('cut');
    else if (key === 'k') setTool('bucket');
    else if (key === 'n') setTool('pencil');
    else if (key === 'e') setTool('erase');
    else if (key === 'i') setTool('sdrop');
    else if (e.key === '?') toggleHelp();
    else if (key === 'm') { shapeOpt.kind = 'rect'; syncShapeUI(); setTool('shape'); }
    else if (key === 'l') { shapeOpt.kind = 'ellipse'; syncShapeUI(); setTool('shape'); }
    else if (key === 't') setTool('text');
    else if (key === 'r') setTool('rotate');
    else if (key === 'h' && e.shiftKey) flipSel('h', e.altKey);
    else if (key === 'v' && e.shiftKey) flipSel('v', e.altKey);
    else if (key === 's' && e.shiftKey) smooth();
    else if ((code === 'BracketLeft' || code === 'BracketRight') && e.shiftKey) setVeil(veilOp + (code === 'BracketRight' ? 0.1 : -0.1));
    else if ((code === 'BracketLeft' || code === 'BracketRight') && tool === 'erase') setEraseR(eraseR + (code === 'BracketRight' ? (eraseR < 10 ? 2 : 4) : -(eraseR <= 10 ? 2 : 4)));
    else if (code === 'BracketLeft' || code === 'BracketRight') bumpSw(code === 'BracketRight');
    else if (e.key === 'Enter') finishDrawing();
    else if (e.key === 'Escape') { if (drawing >= 0) finishDrawing(); else if (editIdx >= 0) { editIdx = -1; render(); } else if (sel.p >= 0 || picked.size) { sel = { p: -1, n: -1 }; pickOnly(-1); render(); } else if (!q('.xpop').hidden) q('.xpop').hidden = true; else setPaused(true); }
    else if (e.key === 'Backspace' || e.key === 'Delete') {
      if (drawing >= 0) { checkpoint(); const p = paths[drawing]; p.nodes.pop(); if (!p.nodes.length) { paths.splice(drawing, 1); drawing = -1; sel = { p: -1, n: -1 }; } }
      else if (picked.size || paths[sel.p]) {
        checkpoint(); const p = paths[sel.p];
        if (p && sel.n >= 0 && p.nodes.length > 2 && picked.size <= 1) { p.nodes.splice(sel.n, 1); sel.n = -1; }
        else { pickedList().reverse().forEach((i) => paths.splice(i, 1)); sel = { p: -1, n: -1 }; pickOnly(-1); editIdx = -1; }
      }
      render();
    } else used = false;
    if (used) { e.preventDefault(); e.stopPropagation(); }
  }
  addEventListener('keydown', onKey, true);
  addEventListener('keyup', (e) => { if (e.key === 'Control' || e.key === 'Meta') { ctrlHeld = false; syncCursor(); if (on) render(); } }, true);
  addEventListener('blur', () => { ctrlHeld = false; syncCursor(); });

  // ---------- 배경 막 · 속성 패널 ----------
  function setVeil(v, keep) {
    veilOp = Math.max(0, Math.min(1, Math.round(v * 100) / 100));
    veil.style.opacity = veilOp; q('.i-veil').value = Math.round(veilOp * 100); q('.o-veil').textContent = `${Math.round(veilOp * 100)}%`;
    if (!keep) try { chrome.storage.local.set({ penVeil: veilOp }); } catch { /* 확장 새로고침 뒤엔 저장 못 함 */ }
  }
  q('.i-veil').addEventListener('input', (e) => setVeil(e.target.value / 100));
  function fillToUI(f) {
    if (!f) fillUI.kind = 'none';
    else if (typeof f === 'string') { fillUI.kind = 'solid'; fillUI.a = f; }
    else { fillUI.kind = f.g; fillUI.stops = stopsOf(f).map((x) => ({ ...x })); fillUI.ang = f.ang ?? 90; fillUI.si = Math.min(fillUI.si, fillUI.stops.length - 1); }
  }
  const fillFromUI = () => (fillUI.kind === 'none' ? null : fillUI.kind === 'solid' ? fillUI.a : { g: fillUI.kind, stops: fillUI.stops.map((x) => ({ ...x })).sort((x, y) => x.o - y.o), ang: fillUI.ang });
  function paintUI() {
    const s = paths[sel.p] || style;
    q('.i-stroke').value = s.stroke; q('[data-slot=stroke]').style.background = s.sw > 0 ? s.stroke : 'repeating-linear-gradient(45deg,#fff 0 4px,#e4e9f3 4px 8px)';
    q('.i-sw').value = s.sw; q('.o-sw').textContent = s.sw;
    qa('.prof button').forEach((b) => b.classList.toggle('on', (b.dataset.v || null) === (s.prof || null)));
    qa('.dashk button').forEach((b) => b.classList.toggle('on', (b.dataset.v || '') === (s.dash || '')));
    qa('.ahb').forEach((b) => b.classList.toggle('on', (s.ah || '').includes(b.dataset.a)));
    q('.fx-sh').classList.toggle('on', !!s.fx?.sh); q('.i-bl').value = s.fx?.bl || 0; q('.o-bl').textContent = s.fx?.bl || 0;
    qa('.fkind button').forEach((b) => b.classList.toggle('on', b.dataset.v === fillUI.kind));
    const gr = fillUI.kind === 'linear' || fillUI.kind === 'radial';
    q('.i-fa').value = fillUI.a;
    q('[data-slot=fa]').style.background = fillUI.kind === 'none' ? 'linear-gradient(135deg,#fff 45%,#c4566d 45%,#c4566d 55%,#fff 55%)' : fillUI.a;
    qa('.gonly').forEach((e) => { e.style.display = gr ? '' : 'none'; });
    q('.sonly').style.display = gr ? 'none' : '';
    q('.lonly').style.display = fillUI.kind === 'linear' ? '' : 'none';
    if (gr) paintStops();
    q('.i-ang').value = fillUI.ang; q('.o-ang').textContent = `${fillUI.ang}°`;
    const op = Math.round((s.op ?? 1) * 100); q('.i-op').value = op; q('.o-op').textContent = `${op}%`;
    qa('.slot').forEach((e) => e.classList.toggle('act', e.dataset.slot === slot));
  }
  function syncInspector() { const s = paths[sel.p]; if (s) fillToUI(s.fill); else fillToUI(style.fill); paintUI(); }
  let styleCp = false;
  function applyStyle(patch, live) {
    Object.assign(style, patch);
    const list = pickedList();
    if (list.length) { if (!styleCp) { checkpoint(); styleCp = true; } for (const i of list) Object.assign(paths[i], JSON.parse(JSON.stringify(patch))); }
    if (!live) styleCp = false;
    paintUI(); render();
  }
  const applyFill = (live) => applyStyle({ fill: fillFromUI() }, live);
  q('.i-stroke').addEventListener('input', (e) => { slot = 'stroke'; applyStyle({ stroke: e.target.value }, true); });
  q('.i-sw').addEventListener('input', (e) => applyStyle({ sw: +e.target.value }, true));
  q('.i-op').addEventListener('input', (e) => applyStyle({ op: +e.target.value / 100 }, true));
  q('.i-fa').addEventListener('input', (e) => { slot = 'fa'; fillUI.a = e.target.value; if (fillUI.kind === 'none') fillUI.kind = 'solid'; applyFill(true); });
  // ---------- 그라데이션 막대 ----------
  const hexRgb = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const rgbHex = (r, g, b) => '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
  const rgba = (st) => { const [r, g, b] = hexRgb(st.c); return `rgba(${r},${g},${b},${st.a ?? 1})`; };
  function colorAt(o) { // 그 위치의 색을 양옆 지점에서 섞어 계산
    const st = fillUI.stops.slice().sort((x, y) => x.o - y.o);
    if (o <= st[0].o) return { c: st[0].c, a: st[0].a ?? 1 };
    for (let k = 0; k < st.length - 1; k++) {
      const A = st[k], B = st[k + 1];
      if (o <= B.o) { const t = (o - A.o) / ((B.o - A.o) || 1), ca = hexRgb(A.c), cb = hexRgb(B.c);
        return { c: rgbHex(...ca.map((v, i) => v + (cb[i] - v) * t)), a: (A.a ?? 1) + ((B.a ?? 1) - (A.a ?? 1)) * t }; }
    }
    const L = st[st.length - 1]; return { c: L.c, a: L.a ?? 1 };
  }
  let bornStop = -1;
  function paintStops() {
    const st = fillUI.stops.slice().sort((x, y) => x.o - y.o);
    q('.gfill').style.background = `linear-gradient(90deg, ${st.map((x) => `${rgba(x)} ${r2(x.o * 100)}%`).join(', ')})`;
    const box = q('.gstops'); box.innerHTML = '';
    fillUI.stops.forEach((x, k) => {
      const b = document.createElement('button'); b.className = `gstop${k === fillUI.si ? ' on' : ''}${k === bornStop ? ' born' : ''}`;
      b.style.left = `${x.o * 100}%`; b.innerHTML = `<i style="background:${rgba(x)}"></i>`; b.title = `${x.c} · ${Math.round(x.o * 100)}%`;
      b.addEventListener('pointerdown', (e) => stopDrag(e, k)); box.appendChild(b);
    });
    bornStop = -1;
    const cur = fillUI.stops[fillUI.si];
    q('.i-stop').value = cur.c; q('[data-slot=stop]').style.background = rgba(cur);
    q('.i-sop').value = Math.round((cur.a ?? 1) * 100); q('.o-sop').textContent = `${Math.round((cur.a ?? 1) * 100)}%`;
    q('.g-del').disabled = fillUI.stops.length <= 2;
  }
  const barPos = (e) => { const r = q('.gbar').getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
  // 막대 가운데 클릭 = 그 위치에 색 지점 추가 (색은 그 자리 색)
  q('.gbar').addEventListener('pointerdown', (e) => {
    if (fillUI.stops.length >= 12) { toast('색 지점은 12개까지입니다.'); return; }
    const o = barPos(e), c = colorAt(o);
    fillUI.stops.push({ o, c: c.c, a: r2(c.a) }); fillUI.si = bornStop = fillUI.stops.length - 1; slot = 'stop';
    applyFill(false);
  });
  function stopDrag(e, k) {
    e.preventDefault(); e.stopPropagation();
    fillUI.si = k; slot = 'stop'; paintUI();
    const startY = e.clientY; let out = false, moved = false;
    const mv = (ev) => {
      moved = true;
      fillUI.stops[k].o = r2(barPos(ev));
      out = ev.clientY - startY > 26 && fillUI.stops.length > 2;
      applyFill(true);
      root.querySelectorAll('.gstop')[k]?.classList.toggle('out', out);
    };
    const up = () => {
      removeEventListener('pointermove', mv, true); removeEventListener('pointerup', up, true);
      styleCp = false;
      if (out) { fillUI.stops.splice(k, 1); fillUI.si = Math.max(0, k - 1); applyFill(false); toast('색 지점을 뺐습니다.'); }
      else if (!moved) paintUI();
    };
    addEventListener('pointermove', mv, true); addEventListener('pointerup', up, true);
  }
  q('.i-stop').addEventListener('input', (e) => { slot = 'stop'; fillUI.stops[fillUI.si].c = e.target.value; applyFill(true); });
  q('.i-sop').addEventListener('input', (e) => { fillUI.stops[fillUI.si].a = +e.target.value / 100; applyFill(true); });
  q('.g-del').onclick = () => { if (fillUI.stops.length <= 2) return; fillUI.stops.splice(fillUI.si, 1); fillUI.si = Math.max(0, fillUI.si - 1); applyFill(false); };
  q('.g-rev').onclick = () => { fillUI.stops.forEach((x) => { x.o = r2(1 - x.o); }); applyFill(false); };
  q('.g-even').onclick = () => { const st = fillUI.stops.slice().sort((x, y) => x.o - y.o); st.forEach((x, k) => { x.o = r2(k / (st.length - 1)); }); applyFill(false); };
  q('.i-ang').addEventListener('input', (e) => { fillUI.ang = +e.target.value; applyFill(true); });
  for (const c of ['.i-stroke', '.i-sw', '.i-op', '.i-fa', '.i-stop', '.i-sop', '.i-ang']) q(c).addEventListener('change', () => { styleCp = false; });
  qa('.slot').forEach((e) => e.addEventListener('pointerdown', () => { slot = e.dataset.slot; paintUI(); }));
  qa('.fkind button').forEach((b) => { b.onclick = () => { fillUI.kind = b.dataset.v; applyFill(false); }; });

  // 내 색: /색 으로 찍은 색(storage 'colors')을 그대로 보여 주고, 누르면 고른 칸(선/채우기 A/B)에 들어간다
  let myColors = [];
  function drawSwatches() {
    const box = q('.sws'); box.innerHTML = '';
    for (const c of myColors.slice(0, 13)) {
      const b = document.createElement('button'); b.style.background = c; b.title = `${c} → ${slot === 'stroke' ? '선' : slot === 'stop' ? '그라데이션 색 지점' : '채우기'}`;
      b.onclick = () => useColor(c); box.appendChild(b);
    }
    const d = document.createElement('button'); d.className = 'dropper'; d.title = '스포이드: 화면에서 색 찍기 (내 색에도 저장)'; d.innerHTML = ic('drop', 15); d.onclick = eyedrop; box.appendChild(d);
    q('.empty').textContent = myColors.length ? '' : '패널의 /색 이나 옆 스포이드로 찍은 색이 여기 모입니다.';
  }
  function useColor(c) {
    if (slot === 'stroke') applyStyle({ stroke: c, sw: (paths[sel.p] || style).sw || 2.5 });
    else {
      const gr = fillUI.kind === 'linear' || fillUI.kind === 'radial';
      if (gr) fillUI.stops[fillUI.si].c = c; else { fillUI.a = c; if (fillUI.kind === 'none') fillUI.kind = 'solid'; }
      applyFill(false);
    }
  }
  async function eyedrop() {
    if (!window.EyeDropper) { toast('이 Chrome에서는 스포이드를 쓸 수 없습니다.'); return; }
    host.style.visibility = 'hidden'; // 흰 막 없이 원래 페이지 색을 찍는다
    try {
      const { sRGBHex } = await new EyeDropper().open();
      const hex = sRGBHex.toLowerCase();
      useColor(hex);
      const { colors = [] } = await chrome.storage.local.get('colors');
      await chrome.storage.local.set({ colors: [{ hex, at: Date.now() }, ...colors.filter((c) => c.hex !== hex)].slice(0, 12) });
      toast(`${hex} 를 찍었습니다.`);
    } catch { /* 취소 */ } finally { host.style.visibility = ''; }
  }
  function loadColors() {
    try { chrome.storage.local.get('colors').then(({ colors = [] }) => { myColors = colors.map((c) => c.hex).filter((h) => /^#[0-9a-f]{6}$/i.test(h)); drawSwatches(); }); } catch { drawSwatches(); }
  }
  try { chrome.storage.onChanged.addListener((c, a) => { if (a === 'local' && c.colors) loadColors(); }); } catch { /* 무시 */ }

  // ---------- 내보내기: 그린 부분만 딱 맞게 ----------
  function buildSvg() {
    const list = paths.filter((p) => p.nodes.length > 1 && !p.hidden);
    if (!list.length) return '';
    const bb = art.getBBox(), pad = Math.ceil(Math.max(...list.map((p) => (p.sw || 0) * (p.ah ? 3 : 1))) / 2) + 2 + (list.some((p) => p.fx?.sh || p.fx?.bl) ? 16 + Math.max(0, ...list.map((p) => (p.fx?.bl || 0) * 2)) : 0);
    const ox = Math.floor(bb.x - pad), oy = Math.floor(bb.y - pad), w = Math.ceil(bb.width + pad * 2), h = Math.ceil(bb.height + pad * 2);
    const gd = [], body = [];
    list.forEach((p, i) => {
      const id = `g${i}`;
      if (p.fill && typeof p.fill === 'object') {
        const f = p.fill, stops = stopsOf(f).map((st) => `<stop offset="${r2(st.o)}" stop-color="${st.c}"${(st.a ?? 1) < 1 ? ` stop-opacity="${st.a}"` : ''}/>`).join('');
        if (f.g === 'linear') { const r = ((f.ang ?? 90) - 90) * Math.PI / 180, c = Math.cos(r) / 2, s = Math.sin(r) / 2; gd.push(`    <linearGradient id="${id}" x1="${r2(0.5 - c)}" y1="${r2(0.5 - s)}" x2="${r2(0.5 + c)}" y2="${r2(0.5 + s)}">${stops}</linearGradient>`); }
        else gd.push(`    <radialGradient id="${id}" cx="0.5" cy="0.5" r="0.5">${stops}</radialGradient>`);
      }
      const fx = fxDef(p, `f${i}`); if (fx) gd.push(`    ${fx}`);
      const fa = fx ? ` filter="url(#f${i})"` : '';
      if (useProf(p)) {
        if (p.fill) body.push(`  <path d="${pathD(p, ox, oy)}" fill="${paint(p.fill, id)}"${(p.op ?? 1) < 1 ? ` opacity="${p.op}"` : ''}${fa}/>`);
        body.push(`  <path d="${outlineD(p, ox, oy)}" fill="${p.stroke}"${(p.op ?? 1) < 1 ? ` opacity="${p.op}"` : ''}${fa}/>`);
        return;
      }
      let ex = '';
      if (p.sw > 0 && dashArr(p)) ex += ` stroke-dasharray="${dashArr(p)}"`;
      if (p.sw > 0 && !p.closed && p.ah) for (const w of p.ah) { gd.push(`    ${markerDef(p, `m${w}${i}`, w)}`); ex += ` marker-${w === 's' ? 'start' : 'end'}="url(#m${w}${i})"`; }
      body.push(`  <path d="${pathD(p, ox, oy)}" fill="${paint(p.fill, id)}"${rule(p) === 'evenodd' ? ' fill-rule="evenodd"' : ''} stroke="${p.sw > 0 ? p.stroke : 'none'}" stroke-width="${p.sw}" stroke-linejoin="round" stroke-linecap="round"${ex}${(p.op ?? 1) < 1 ? ` opacity="${p.op}"` : ''}${fa}/>`);
    });
    return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">\n${gd.length ? `  <defs>\n${gd.join('\n')}\n  </defs>\n` : ''}${body.join('\n')}\n</svg>\n`;
  }
  async function buildPng(svg, scale = 2) {
    const img = new Image();
    img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg)));
    await img.decode();
    const c = document.createElement('canvas'); c.width = Math.ceil(img.width * scale); c.height = Math.ceil(img.height * scale);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/png');
  }
  function exportSvg() {
    finishDrawing();
    if (!buildSvg()) { toast('그린 것이 없습니다.'); return; }
    const inp = q('.i-name');
    inp.value = lastName || `${(document.title || 'ok87').replace(/[\\/:*?"<>|]/g, '_').slice(0, 40).trim() || 'ok87'}-따라그리기`;
    setFmt(fmt); q('.dlg-back').classList.add('show');
    setTimeout(() => { inp.focus(); inp.select(); }, 30);
  }
  function setFmt(v) { fmt = v; qa('.dfmt button').forEach((b) => b.classList.toggle('on', b.dataset.v === v)); q('.dlg .ext').textContent = `.${v}`; }
  qa('.dfmt button').forEach((b) => { b.onclick = () => setFmt(b.dataset.v); });
  function closeDlg() { q('.dlg-back').classList.remove('show'); }
  q('.d-cancel').onclick = closeDlg;
  q('.dlg-back').addEventListener('pointerdown', (e) => { if (e.target === q('.dlg-back')) closeDlg(); });
  q('.dlg').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = q('.i-name').value.trim().replace(/\.(svg|png)$/i, '').replace(/[\\/:*?"<>|]/g, '_').slice(0, 80) || 'ok87';
    lastName = name; closeDlg(); download(name);
  });
  // 파일 이름이 확실히 지켜지게 서비스 워커의 chrome.downloads로 저장한다 (안 되면 링크 다운로드로)
  async function download(name) {
    const svg = buildSvg();
    let url;
    try { url = fmt === 'png' ? await buildPng(svg) : 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg))); } catch { toast('그림으로 바꾸지 못했습니다.'); return; }
    const file = `${name}.${fmt}`;
    try {
      const r = await chrome.runtime.sendMessage({ type: 'PEN_SAVE', name, ext: fmt, url });
      if (r?.ok) { toast(`"${file}" 로 저장했습니다.`); return; }
    } catch { /* 아래 방법으로 */ }
    const a = document.createElement('a'); a.href = url; a.download = file; document.body.appendChild(a); a.click(); a.remove();
    toast(`"${file}" 로 저장했습니다.`);
  }
  async function copySvg() {
    finishDrawing();
    const svg = buildSvg(); if (!svg) { toast('그린 것이 없습니다.'); return; }
    try { await navigator.clipboard.writeText(svg); toast('SVG 코드를 복사했습니다.'); } catch { toast('복사하지 못했습니다.'); }
  }

  // ---------- 켜기 · 끄기 ----------
  let on = false;
  // 펜툴이 떠 있는 동안 시메지(와 간식)는 숨긴다. 끄거나 잠깐 끄면 다시 보인다
  const noShim = document.createElement('style'); noShim.textContent = '#ok87-shimeji-host,#ok87-snack-host{display:none!important}';
  const shim = (hideIt) => { if (hideIt) { if (!noShim.isConnected) document.documentElement.appendChild(noShim); } else noShim.remove(); };
  function show() { if (!host.isConnected) document.documentElement.appendChild(host); host.style.display = ''; on = true; if (paused) setPaused(false); shim(true); render(); }
  function hide() { finishDrawing(); host.style.display = 'none'; on = false; shim(false); }
  qa('.tool').forEach((b) => { b.onclick = () => setTool(b.dataset.tool); });
  q('.b-undo').onclick = () => restore(undoStack, redoStack);
  q('.b-redo').onclick = () => restore(redoStack, undoStack);
  q('.b-clear').onclick = () => { if (!paths.length) return; checkpoint(); paths = []; drawing = -1; editIdx = -1; sel = { p: -1, n: -1 }; pickOnly(-1); render(); toast('지웠습니다. Ctrl+Z로 되돌릴 수 있습니다.'); };
  q('.b-copy').onclick = copySvg;
  q('.b-join').onclick = join;
  q('.b-panel').onclick = () => { const off = q('.panel').classList.toggle('off'); q('.b-panel').classList.toggle('on', !off); };
  q('.b-export').onclick = exportSvg;
  // X: 그린 것까지 모두 지우고 완전히 닫는다 (다음에 열면 새로). 그린 게 있으면 한 번 묻는다
  function destroy() {
    q('.xpop').hidden = true; finishDrawing(); commitText();
    on = false; paused = false; shim(false); host.remove();
    paths = []; undoStack.length = 0; redoStack.length = 0; // 닫으면 그림·되돌리기 기록을 메모리에서 비운다
    removeEventListener('keydown', onKey, true);
    delete window.__ok87Pen;
  }
  function askClose() {
    if (!paths.some((p) => p.nodes.length > 1)) { destroy(); return; }
    const box = q('.xpop'); if (!box.hidden) { box.hidden = true; return; }
    box.hidden = false; box.style.zoom = zk;
    const br = q('.b-close').getBoundingClientRect(), hgt = box.getBoundingClientRect().height, below = innerHeight - br.bottom - 8 >= hgt;
    box.style.left = `${Math.max(8, Math.min(innerWidth - 298 * zk, br.right - 290 * zk)) / zk}px`;
    box.style.top = `${(below ? br.bottom + 8 : Math.max(8, br.top - 8 - hgt)) / zk}px`;
  }
  q('.b-close').onclick = askClose;
  q('.x-yes').onclick = destroy;
  q('.x-no').onclick = () => { q('.xpop').hidden = true; };
  q('.x-pause').onclick = () => { q('.xpop').hidden = true; setPaused(true); };
  addEventListener('pointerdown', (e) => { if (!e.composedPath().some((x) => x?.classList?.contains?.('xpop') || x?.classList?.contains?.('b-close'))) q('.xpop').hidden = true; }, true);

  window.__ok87Pen = { toggle: () => (!on ? show() : setPaused(!paused)), show: () => { show(); loadClip(); return true; }, has: () => paths.length > 0, isOn: () => on };
  syncShapeUI(); setVeil(veilOp, true); syncInspector(); setTool('pen'); syncUndo(); show(); zoom(null); loadColors();
  try { chrome.storage.local.get('penVeil').then(({ penVeil }) => { if (typeof penVeil === 'number') setVeil(penVeil, true); }); } catch { /* 무시 */ }
})();
