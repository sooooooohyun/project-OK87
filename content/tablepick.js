// 웹페이지 표 가져오기: 페이지 위에서 표(또는 표 그림)를 골라 메모로 담는다. (필요할 때만 서비스 워커가 넣는 스크립트)
//  - 진짜 표(<table>, role="table"): 칸 구조 그대로 읽어서 보낸다 (AI 안 씀)
//  - 그림·캔버스로 된 표: 그림을 보내면 서비스 워커가 Gemini로 칸 구조째 읽는다
//  - "영역 고르기": 드래그로 화면 일부를 골라 그 안의 표를 AI로 읽기 (PDF·스캔 화면 등)
(() => {
  if (window.__ok87Table) { window.__ok87Table(); return; }
  const FONT = '"Pretendard", system-ui, -apple-system, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
  const OUR = ['ok87-shimeji-host', 'ok87-fab-host', 'ok87-snack-host', 'ok87-table-host'];
  const X = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M7 7l10 10M17 7 7 17"/></svg>';
  const css = `
    :host { all: initial; }
    * { box-sizing: border-box; font-family: ${FONT}; }
    .hint { position: fixed; top: 16px; left: 50%; transform: translateX(-50%); z-index: 3; display: flex; align-items: center; gap: 6px;
      padding: 5px 6px 5px 16px; border-radius: 8px; background: #3b5287; color: #ffffff; font-size: 13px; font-weight: 600;
      box-shadow: 0 10px 24px -10px rgba(15, 22, 38, .7); white-space: nowrap; pointer-events: auto; animation: drop .32s cubic-bezier(.32, .72, 0, 1); }
    .hint .t { margin-right: 6px; }
    .hint button { display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 12px; border: none; border-radius: 6px; cursor: pointer;
      background: rgba(255, 255, 255, .16); color: #ffffff; font: inherit; font-size: 12px; font-weight: 600; transition: background .16s, color .16s, transform .2s cubic-bezier(.32, .72, 0, 1); }
    .hint button:hover, .hint button.on { background: #ffffff; color: #3b5287; }
    .hint button:active { transform: scale(.96); }
    .hint button.x { width: 30px; padding: 0; justify-content: center; }
    .hint kbd { padding: 0 5px; border-radius: 4px; background: rgba(255, 255, 255, .18); font: inherit; font-size: 10px; }
    .hint button:hover kbd, .hint button.on kbd { background: #e4e9f3; }
    @keyframes drop { from { opacity: 0; transform: translate(-50%, -8px); } }
    .box { position: fixed; z-index: 2; display: none; border: 2px solid #3b5287; border-radius: 6px; background: rgba(59, 82, 135, .08); pointer-events: none;
      transition: left .14s cubic-bezier(.32, .72, 0, 1), top .14s cubic-bezier(.32, .72, 0, 1), width .14s cubic-bezier(.32, .72, 0, 1), height .14s cubic-bezier(.32, .72, 0, 1); }
    .box b { position: absolute; left: -2px; bottom: calc(100% + 6px); display: inline-flex; align-items: center; gap: 6px; padding: 3px 9px; border-radius: 6px;
      background: #3b5287; color: #ffffff; font-size: 11.5px; font-weight: 600; white-space: nowrap; }
    .box b i { font-style: normal; opacity: .7; font-weight: 500; }
    .box.below b { bottom: auto; top: calc(100% + 6px); }
    .mask { position: fixed; inset: 0; z-index: 1; cursor: crosshair; background: rgba(15, 22, 38, .32); pointer-events: auto; }
    .mask.has { background: transparent; }
    .sel { position: fixed; display: none; z-index: 2; border: 2px solid #ffffff; border-radius: 4px; pointer-events: none;
      box-shadow: 0 0 0 1px #3b5287, 0 0 0 100vmax rgba(15, 22, 38, .42); }
    .card { position: fixed; left: 50%; top: 70px; transform: translateX(-50%); z-index: 4; width: 320px; padding: 14px; border-radius: 12px; pointer-events: auto;
      background: #ffffff; color: #172238; box-shadow: 0 1px 2px rgba(23, 34, 56, .06), 0 18px 40px -14px rgba(23, 34, 56, .45); animation: pop .3s cubic-bezier(.32, .72, 0, 1); }
    .card b { display: block; font-size: 13.5px; font-weight: 650; margin-bottom: 4px; }
    .card p { margin: 0 0 12px; font-size: 12px; line-height: 1.5; color: #5a73a6; }
    .card .row { display: flex; justify-content: flex-end; gap: 6px; }
    .card button { height: 30px; padding: 0 14px; border-radius: 6px; border: 1px solid #d6deec; background: #ffffff; color: #243556; font: inherit; font-size: 12.5px; font-weight: 600; cursor: pointer; }
    .card button.go { background: #3b5287; border-color: #3b5287; color: #ffffff; }
    .card button:hover { background: #f0f3f9; } .card button.go:hover { background: #2f4470; }
    @keyframes pop { from { opacity: 0; transform: translate(-50%, 6px) scale(.98); } }
    .toast { position: fixed; left: 50%; bottom: 28px; transform: translateX(-50%); z-index: 5; display: flex; align-items: center; gap: 10px; padding: 10px 18px; border-radius: 8px;
      background: #243556; color: #ffffff; font-size: 13px; font-weight: 600; box-shadow: 0 10px 24px -10px rgba(15, 22, 38, .7); animation: up .3s cubic-bezier(.32, .72, 0, 1); max-width: 80vw; }
    .toast i { width: 14px; height: 14px; border-radius: 50%; border: 2px solid rgba(255, 255, 255, .3); border-top-color: #ffffff; animation: spin .8s linear infinite; flex: none; }
    @keyframes up { from { opacity: 0; transform: translate(-50%, 8px); } }
    @keyframes spin { to { transform: rotate(360deg); } }
    @media (prefers-reduced-motion: reduce) { *, *::before { animation: none !important; transition: none !important; } }`;

  let host = null, root = null, mode = 'hover', target = null, busy = false;
  // 구글 시트 · 엑셀 온라인 같은 스프레드시트: 표를 캔버스에 그려서 HTML 표가 없다 → 셀 복사(Ctrl+C)로 AI 없이 가져온다
  const SHEET = /docs\.google\.com\/spreadsheets|officeapps\.live\.com|excel\.cloud\.microsoft|office\.com\/.*(xls|excel)|sharepoint\.com\/.*(xls|Doc\.aspx)|onedrive\.live\.com\/.*(xls|edit)|cell\.hancomdocs|sheet/i;
  const isSheet = () => SHEET.test(location.href);
  let copyOn = false;

  function makeHost() {
    const h = document.createElement('div');
    h.id = 'ok87-table-host';
    h.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;';
    const shadow = h.attachShadow({ mode: 'closed' });
    shadow.innerHTML = `<style>${css}</style><div></div>`;
    document.documentElement.appendChild(h);
    return { h, r: shadow.lastChild };
  }

  // 지금 마우스 밑에 있는 표(또는 그림)
  function findTarget(x, y) {
    const els = document.elementsFromPoint(x, y).filter((el) => !OUR.includes(el.id));
    for (const el of els) {
      const t = el.closest?.('table, [role="table"], [role="grid"], [role="treegrid"]');
      if (t && rowsOf(t).length >= 1) return { el: realTable(t), kind: 'html' };
      if (isSheet() && (el.tagName === 'CANVAS' || el.closest?.('[role="grid"], .grid-container, #waffle-grid-container, .ewr-sheetcontainer'))) return { el, kind: 'sheet' };
      if (/^(IMG|CANVAS|PICTURE|svg)$/i.test(el.tagName) || el.tagName === 'image') {
        const img = el.tagName === 'PICTURE' ? el.querySelector('img') || el : el;
        const r = img.getBoundingClientRect();
        if (r.width >= 60 && r.height >= 40) return { el: img, kind: 'image' };
      }
    }
    return null;
  }
  // 겉 표 안에 칸이 하나뿐이고 속에 진짜 표가 있으면 속 표를
  function realTable(t) {
    const rows = rowsOf(t);
    if (rows.length === 1 && cellsOf(rows[0]).length === 1) {
      const inner = t.querySelector('table, [role="table"], [role="grid"]');
      if (inner) return inner;
    }
    return t;
  }
  function rowsOf(t) {
    if (t.tagName === 'TABLE') return [...t.rows].filter((r) => r.closest('table') === t);
    return [...t.querySelectorAll('[role="row"]')].filter((r) => r.closest('[role="table"], [role="grid"], [role="treegrid"]') === t);
  }
  function cellsOf(r) {
    if (r.tagName === 'TR') return [...r.cells];
    return [...r.querySelectorAll('[role="cell"], [role="gridcell"], [role="columnheader"], [role="rowheader"]')].filter((c) => c.closest('[role="row"]') === r);
  }
  // 칸 구조 그대로 (합친 칸 정보 포함). 숨은 줄은 뺀다.
  function readTable(t) {
    const rows = [];
    for (const r of rowsOf(t)) {
      if (r.isConnected && r.ownerDocument === document && r.getClientRects().length === 0) continue;
      const cells = cellsOf(r).map((c) => ({
        t: (c.innerText || c.textContent || '').replace(/\s+/g, ' ').trim(),
        th: c.tagName === 'TH' || /header/.test(c.getAttribute('role') || ''),
        cs: Number(c.colSpan || c.getAttribute('aria-colspan')) || 1,
        rs: Number(c.rowSpan || c.getAttribute('aria-rowspan')) || 1
      }));
      if (cells.length) rows.push(cells);
      if (rows.length >= 80) break;
    }
    const caption = t.tagName === 'TABLE' ? (t.caption?.innerText || '').trim() : (t.getAttribute('aria-label') || '').trim();
    return { rows, caption };
  }

  function start() {
    if (busy) return;
    stop();
    ({ h: host, r: root } = makeHost());
    mode = 'hover';
    root.innerHTML = `
      <div class="box"><b></b></div>
      <div class="hint"><span class="t">가져올 표를 누르세요</span>
        <button type="button" class="b-area" title="드래그로 화면 일부를 골라 AI로 읽기 (A)">영역 고르기 <kbd>A</kbd></button>
        <button type="button" class="x b-cancel" title="취소 (Esc)">${X}</button></div>`;
    root.querySelector('.b-cancel').onclick = cancel;
    root.querySelector('.b-area').onclick = () => (mode === 'area' ? hoverMode() : areaMode());
    document.addEventListener('mousemove', onMove, true);
    document.addEventListener('click', onClick, true);
    document.addEventListener('mousedown', swallow, true);
    document.addEventListener('mouseup', swallow, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', onScroll, true);
    if (isSheet()) { root.querySelector('.t').textContent = '표 안의 칸 하나를 누르고 Ctrl+A → Ctrl+C'; listenCopy(); }
  }

  // 스프레드시트에서 복사한 셀 → 표 (사이트가 클립보드에 넣은 HTML 표나 탭으로 나뉜 글을 그대로 읽음)
  function listenCopy() {
    if (copyOn) return;
    copyOn = true;
    const done = (html, text) => {
      const got = rowsFromClip(html, text);
      window.removeEventListener('copy', onCopy);
      copyOn = false;
      stop();
      if (got.rows.length) send({ kind: 'html', rows: got.rows, caption: '' });
      else toast('복사한 셀을 읽지 못했어요. 표 안의 칸을 누르고 Ctrl+A 한 번(채워진 영역 선택) 뒤 Ctrl+C 해 보세요.', 4200);
    };
    const onCopy = (e) => {
      // 사이트 자기 복사 처리가 끝난 뒤 읽는다
      let html = '', text = '';
      try { html = e.clipboardData?.getData('text/html') || ''; text = e.clipboardData?.getData('text/plain') || ''; } catch {}
      if (!html && !text) text = String(getSelection() || '');
      if (!html && !text) {
        // 시트가 복사 내용을 늦게 넣는 경우: 잠깐 뒤 클립보드에서 직접 읽기
        setTimeout(async () => {
          let t = '', h = '';
          try { t = await navigator.clipboard.readText(); } catch {}
          done(h, t);
        }, 180);
        return;
      }
      done(html, text);
    };
    window.addEventListener('copy', onCopy); // 버블 단계: 사이트 처리 다음
  }
  // 복사한 셀 → 채워진 표 영역만 (앞뒤 빈 줄·빈 열 자르고, 빈 줄로 갈라진 덩어리가 여럿이면 가장 큰 것만)
  function tidyCells(rows) {
    const R = rows.length;
    const C = Math.max(0, ...rows.map((r) => r.length));
    const has = (r, c) => Boolean(rows[r]?.[c]?.t);
    const seen = Array.from({ length: R }, () => new Array(C).fill(false));
    let best = null;
    for (let r0 = 0; r0 < R; r0++) for (let c0 = 0; c0 < C; c0++) {
      if (!has(r0, c0) || seen[r0][c0]) continue;
      const st = [[r0, c0]]; seen[r0][c0] = true;
      let top = r0, bot = r0, left = c0, right = c0, n = 0;
      while (st.length) {
        const [r, c] = st.pop(); n++;
        top = Math.min(top, r); bot = Math.max(bot, r); left = Math.min(left, c); right = Math.max(right, c);
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
          const nr = r + dr, nc = c + dc;
          if (nr < 0 || nc < 0 || nr >= R || nc >= C || seen[nr][nc] || !has(nr, nc)) continue;
          seen[nr][nc] = true; st.push([nr, nc]);
        }
      }
      if (!best || n > best.n) best = { n, top, bot, left, right };
    }
    if (!best) return [];
    const out = [];
    for (let r = best.top; r <= best.bot; r++) {
      const row = [];
      for (let c = best.left; c <= best.right; c++) row.push(rows[r][c] || { t: '' });
      if (row.some((c) => c.t)) out.push(row);
    }
    return out;
  }
  function rowsFromClip(html, text) {
    if (html && /<table/i.test(html)) {
      const t = new DOMParser().parseFromString(html, 'text/html').querySelector('table');
      if (t) { const got = readTable(t); return { ...got, rows: tidyCells(got.rows) }; }
    }
    const lines = String(text || '').replace(/\r/g, '').replace(/\n+$/, '').split('\n');
    if (!lines.some((l) => l.includes('\t')) && lines.length < 2) return { rows: [] };
    return { rows: tidyCells(lines.slice(0, 400).map((l) => l.split('\t').map((c) => ({ t: c.replace(/^"|"$/g, '').trim() })))) };
  }
  function stop() {
    document.removeEventListener('mousemove', onMove, true);
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('mousedown', swallow, true);
    document.removeEventListener('mouseup', swallow, true);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('scroll', onScroll, true);
    host?.remove();
    host = null; root = null; target = null;
  }
  const cancel = () => stop();
  const ours = (e) => e.composedPath().includes(host);
  const swallow = (e) => { if (mode === 'hover' && target && target.kind !== 'sheet' && !ours(e)) { e.preventDefault(); e.stopPropagation(); } };
  const onKey = (e) => {
    if (e.isComposing) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (mode === 'area') hoverMode(); else cancel(); }
    else if (/^a$/i.test(e.key) && !isSheet() && !e.ctrlKey && !e.metaKey && !/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || '')) { e.preventDefault(); mode === 'area' ? hoverMode() : areaMode(); }
  };
  let lastXY = null;
  const onScroll = () => { if (lastXY && mode === 'hover') onMove(lastXY); };

  function onMove(e) {
    if (mode !== 'hover' || !root) return;
    lastXY = { clientX: e.clientX, clientY: e.clientY, composedPath: () => [] };
    const box = root.querySelector('.box');
    if (e.composedPath && ours(e)) { box.style.display = 'none'; target = null; return; }
    target = findTarget(e.clientX, e.clientY);
    if (!target) { box.style.display = 'none'; return; }
    const r = target.el.getBoundingClientRect();
    Object.assign(box.style, { display: 'block', left: `${r.left - 3}px`, top: `${r.top - 3}px`, width: `${r.width + 6}px`, height: `${r.height + 6}px` });
    box.classList.toggle('below', r.top < 40);
    const label = box.querySelector('b');
    if (target.kind === 'html') {
      const n = rowsOf(target.el).length;
      label.innerHTML = `표 가져오기 <i>${n}줄</i>`;
    } else if (target.kind === 'sheet') label.innerHTML = '셀을 고르고 <i>Ctrl+C</i>';
    else label.innerHTML = '그림 표 <i>AI로 읽기</i>';
  }

  function onClick(e) {
    if (mode !== 'hover' || !target || ours(e) || target.kind === 'sheet') return;
    e.preventDefault(); e.stopPropagation();
    const t = target;
    if (t.kind === 'sheet') {
      // 클릭은 시트로 넘겨서 셀을 고를 수 있게, 안내만 띄운다
      return;
    }
    if (t.kind === 'html') {
      const { rows, caption } = readTable(t.el);
      stop();
      send({ kind: 'html', rows, caption });
    } else {
      const r = t.el.getBoundingClientRect();
      const rect = clip({ x: r.left, y: r.top, w: r.width, h: r.height });
      const src = t.el.tagName === 'IMG' ? (t.el.currentSrc || t.el.src || '') : '';
      stop();
      send({ kind: 'image', src, rect, vw: innerWidth });
    }
  }

  // 영역 고르기: 드래그로 사각형
  function areaMode() {
    mode = 'area';
    root.querySelector('.box').style.display = 'none';
    root.querySelector('.b-area').classList.add('on');
    root.querySelector('.t').textContent = '표가 있는 곳을 드래그하세요';
    root.insertAdjacentHTML('afterbegin', '<div class="mask"></div><div class="sel"></div>');
    const mask = root.querySelector('.mask');
    const sel = root.querySelector('.sel');
    let p0 = null, rect = null;
    mask.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; e.preventDefault(); p0 = { x: e.clientX, y: e.clientY }; mask.setPointerCapture(e.pointerId); });
    mask.addEventListener('pointermove', (e) => {
      if (!p0) return;
      rect = { x: Math.min(p0.x, e.clientX), y: Math.min(p0.y, e.clientY), w: Math.abs(e.clientX - p0.x), h: Math.abs(e.clientY - p0.y) };
      Object.assign(sel.style, { display: 'block', left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.w}px`, height: `${rect.h}px` });
      mask.classList.add('has');
    });
    mask.addEventListener('pointerup', () => {
      if (!p0) return;
      p0 = null;
      if (rect && rect.w >= 24 && rect.h >= 16) { const r = clip(rect); stop(); send({ kind: 'area', rect: r, vw: innerWidth }); }
      else { rect = null; sel.style.display = 'none'; mask.classList.remove('has'); }
    });
  }
  function hoverMode() {
    if (!root) return;
    mode = 'hover';
    root.querySelector('.mask')?.remove();
    root.querySelector('.sel')?.remove();
    root.querySelector('.b-area').classList.remove('on');
    root.querySelector('.t').textContent = '가져올 표를 누르세요';
  }
  const clip = (r) => {
    const x = Math.max(0, r.x), y = Math.max(0, r.y);
    return { x, y, w: Math.max(1, Math.min(innerWidth, r.x + r.w) - x), h: Math.max(1, Math.min(innerHeight, r.y + r.h) - y) };
  };

  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  async function send(msg) {
    busy = true;
    // 캡처에 우리 캐릭터·버튼이 안 찍히게 잠깐 숨김
    const hidden = OUR.map((id) => document.getElementById(id)).filter(Boolean);
    for (const el of hidden) el.style.setProperty('visibility', 'hidden', 'important');
    await frame();
    let res = null;
    const ai = msg.kind !== 'html';
    let t = null;
    const showWait = setTimeout(() => { if (ai) t = toast('그림 속 표를 읽는 중…', 0, true); }, 350);
    try { res = await chrome.runtime.sendMessage({ type: 'TABLE_PICK', ...msg }); } catch { res = null; }
    clearTimeout(showWait);
    for (const el of hidden) el.style.removeProperty('visibility');
    t?.remove();
    busy = false;
    if (res?.needConsent) return askConsent(msg);
    toast(res?.ok ? res.reply : res?.reason || '가져오지 못했어요. 페이지를 새로고침하고 다시 해 주세요.', 2600);
  }

  // 그림 표는 구글 AI로 보낸다 → 처음 한 번 묻기
  function askConsent(msg) {
    const { h, r } = makeHost();
    r.innerHTML = `<div class="card"><b>그림 표를 AI로 읽을까요?</b>
      <p>고른 그림만 Gemini(구글 AI)로 보내서 칸 구조째 읽어요. 한 번 허락하면 다음부터는 묻지 않아요.</p>
      <div class="row"><button type="button" class="no">취소</button><button type="button" class="go">보내기</button></div></div>`;
    r.querySelector('.no').onclick = () => h.remove();
    r.querySelector('.go').onclick = () => { h.remove(); send({ ...msg, consent: true }); };
  }

  function toast(text, ms = 2400, spin = false) {
    const { h, r } = makeHost();
    const el = document.createElement('div');
    el.className = 'toast';
    el.innerHTML = spin ? '<i></i>' : '';
    el.append(text);
    r.appendChild(el);
    if (ms) setTimeout(() => h.remove(), ms);
    return h;
  }

  window.__ok87Table = start;
  start();
})();
