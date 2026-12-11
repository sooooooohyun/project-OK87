// 웹페이지 도구 (맨 위 프레임만): 형광펜 · 읽기 모드 · 클립보드 기록
//  - 형광펜: 동그라미 버튼(fab.js)이 window.__ok87pt.highlight()를 부른다. 칠한 문장은 서비스 워커가 주소별로 저장하고,
//            다시 들어오면 여기서 같은 문장을 찾아 다시 칠한다. 칠한 곳을 누르면 작은 메뉴(지우기 · 메모로 모으기).
//  - 읽기 모드: 서비스 워커가 'PT_READER'를 보내면 본문만 뽑아 화면 위에 깨끗하게 띄운다 (Esc로 닫기).
//  - 클립보드 기록: 페이지에서 복사하면 그 글을 서비스 워커로 보낸다 (비밀번호 칸은 제외).
(() => {
  if (window.top !== window || window.__ok87pt) return;
  // 확장 프로그램을 새로고침하면 이미 열려 있던 탭의 옛 스크립트는 끊긴다 → 그때는 조용히 아무것도 안 한다
  const alive = () => { try { return Boolean(chrome.runtime?.id); } catch { return false; } };
  const send = (msg) => { try { return alive() ? chrome.runtime.sendMessage(msg).catch(() => null) : Promise.resolve(null); } catch { return Promise.resolve(null); } };
  const FONT = '"Pretendard Variable", Pretendard, -apple-system, system-ui, "Malgun Gothic", sans-serif';
  const EASE = 'cubic-bezier(.32,.72,0,1)';

  // ── 테마 (읽기 모드·형광펜 메뉴를 Ok87 다크 모드에 맞춘다) ──
  let theme = 'light';
  const isDark = () => theme === 'dark' || (theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  try { chrome.storage.local.get('theme').then(({ theme: t }) => { theme = t || 'light'; }).catch(() => {}); } catch {}

  // ════════════════ 클립보드 기록 ════════════════
  function onCopy() {
    const ae = document.activeElement;
    if (ae && (ae.type === 'password' || ae.autocomplete === 'current-password')) return;
    let text = String(window.getSelection?.() || '');
    if (!text && ae && typeof ae.value === 'string' && typeof ae.selectionStart === 'number') text = ae.value.slice(ae.selectionStart, ae.selectionEnd);
    if (text.trim()) send({ type: 'CLIP_ADD', text: text.slice(0, 4000) });
  }
  document.addEventListener('copy', onCopy, true);
  document.addEventListener('cut', onCopy, true);

  // ════════════════ 형광펜 ════════════════
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'INPUT', 'SELECT', 'OPTION', 'TEMPLATE', 'SVG']);
  const style = document.createElement('style');
  style.id = 'ok87-hl-style';
  style.textContent = `
    mark.ok87-hl { background: rgba(122, 146, 196, .32); color: inherit; border-radius: 2px; padding: 0; cursor: pointer;
      box-decoration-break: clone; -webkit-box-decoration-break: clone; transition: background-color .22s ${EASE}; }
    mark.ok87-hl.new { background: transparent; }
    mark.ok87-hl:hover, mark.ok87-hl.on { background: rgba(90, 115, 166, .42); }`;
  (document.head || document.documentElement).appendChild(style);

  // 글자 지도: 공백을 한 칸으로 줄인 본문 글자 + 글자마다 [텍스트 노드, 위치]
  function buildIndex() {
    let norm = '';
    const map = [];
    const first = new Map(); // 텍스트 노드 → 지도에서 처음 나오는 위치
    const order = []; // 지도에 들어간 텍스트 노드 (문서 순서)
    let space = true;
    const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        for (let p = n.parentElement; p && p !== document.body; p = p.parentElement) {
          if (SKIP.has(p.tagName.toUpperCase()) || (p.id && p.id.startsWith('ok87-'))) return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const s = n.data;
      first.set(n, map.length);
      order.push(n);
      for (let i = 0; i < s.length; i++) {
        const ws = /\s/.test(s[i]);
        if (ws && space) continue;
        norm += ws ? ' ' : s[i];
        map.push([n, i]);
        space = ws;
      }
    }
    return { norm, map, first, order };
  }
  // 범위 경계(요소일 수도 있음) → 글자 지도 위치
  function boundaryIndex(idx, container, offset, isEnd) {
    let node = container; let off = offset;
    if (node.nodeType !== Node.TEXT_NODE) {
      const child = node.childNodes[offset];
      const w = document.createTreeWalker(child || node, NodeFilter.SHOW_TEXT);
      const t = child ? (child.nodeType === Node.TEXT_NODE ? child : w.nextNode()) : null;
      if (!t) {
        // 요소의 맨 끝 → 그 요소 바깥 다음 글자
        for (const n of idx.order) {
          const pos = node.compareDocumentPosition(n);
          if ((pos & Node.DOCUMENT_POSITION_FOLLOWING) && !(pos & Node.DOCUMENT_POSITION_CONTAINED_BY)) return idx.first.get(n);
        }
        return idx.map.length;
      }
      node = t; off = 0;
    }
    if (idx.first.has(node)) {
      for (let i = idx.first.get(node); i < idx.map.length && idx.map[i][0] === node; i++) if (idx.map[i][1] >= off) return i;
    }
    // 이 노드 뒤에 오는 첫 텍스트 노드의 시작
    for (const n of idx.order) {
      if (n !== node && node.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING) {
        const i = idx.first.get(n);
        if (i < idx.map.length && idx.map[i][0] === n) return i;
      }
    }
    return idx.map.length;
  }
  // 글자 지도 [s, e) 구간을 <mark>로 감싼다 (텍스트 노드마다 따로)
  function wrap(idx, s, e, id, fresh) {
    const pieces = new Map();
    for (let i = s; i < e; i++) {
      const [n, o] = idx.map[i];
      const p = pieces.get(n) || { a: o, b: o };
      p.a = Math.min(p.a, o); p.b = Math.max(p.b, o);
      pieces.set(n, p);
    }
    const marks = [];
    for (const [n, { a, b }] of pieces) {
      if (!n.isConnected || !n.data.slice(a, b + 1).trim()) continue;
      const r = document.createRange();
      r.setStart(n, a); r.setEnd(n, Math.min(b + 1, n.data.length));
      const m = document.createElement('mark');
      m.className = 'ok87-hl' + (fresh ? ' new' : '');
      m.dataset.hl = id;
      try { r.surroundContents(m); marks.push(m); } catch { /* 감쌀 수 없는 곳은 건너뜀 */ }
    }
    if (fresh) requestAnimationFrame(() => requestAnimationFrame(() => marks.forEach((m) => m.classList.remove('new'))));
    return marks.length;
  }

  async function highlight() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return { ok: false, reply: '칠할 글을 먼저 골라 주세요.' };
    const range = sel.getRangeAt(0);
    const idx = buildIndex();
    let s = boundaryIndex(idx, range.startContainer, range.startOffset, false);
    let e = boundaryIndex(idx, range.endContainer, range.endOffset, true);
    while (s < e && idx.norm[s] === ' ') s++;
    while (e > s && idx.norm[e - 1] === ' ') e--;
    if (s < 0 || e <= s) return { ok: false, reply: '여기는 칠할 수 없어요.' };
    const text = idx.norm.slice(s, e);
    if (text.length > 1000) return { ok: false, reply: '너무 길어요. 1000자 안으로 골라 주세요.' };
    const id = `h${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
    if (!wrap(idx, s, e, id, true)) return { ok: false, reply: '여기는 칠할 수 없어요.' };
    sel.removeAllRanges();
    const r = await send({ type: 'HL_ADD', item: { id, text, pre: idx.norm.slice(Math.max(0, s - 24), s), suf: idx.norm.slice(e, e + 24) } });
    return r?.ok ? { ok: true, reply: '칠해 뒀어요. 다시 와도 남아 있어요.' } : { ok: false, reply: '저장하지 못했어요. 페이지를 새로고침해 주세요.' };
  }

  // 다시 칠하기: 저장된 문장을 찾아서 (앞뒤 글자가 맞는 자리 우선)
  let saved = [];
  function restore() {
    const todo = saved.filter((x) => !document.querySelector(`mark.ok87-hl[data-hl="${CSS.escape(x.id)}"]`));
    if (!todo.length || !document.body) return 0;
    const idx = buildIndex();
    let left = 0;
    const found = [];
    for (const x of todo) {
      let best = -1; let bestScore = -1;
      for (let i = idx.norm.indexOf(x.text); i >= 0; i = idx.norm.indexOf(x.text, i + 1)) {
        let score = 0;
        if (x.pre && idx.norm.slice(Math.max(0, i - x.pre.length), i) === x.pre) score += 2;
        if (x.suf && idx.norm.slice(i + x.text.length, i + x.text.length + x.suf.length) === x.suf) score += 1;
        if (score > bestScore) { best = i; bestScore = score; }
        if (score === 3) break;
      }
      if (best < 0) { left++; continue; }
      found.push([best, x]);
    }
    // 뒤쪽부터 칠한다 (감싸면 텍스트 노드가 나뉘는데, 앞쪽 위치는 그대로 남아서 지도가 안 틀어짐)
    found.sort((a, b) => b[0] - a[0]);
    for (const [i, x] of found) wrap(idx, i, i + x.text.length, x.id, false);
    return left;
  }
  async function loadSaved() {
    // 서비스 워커를 깨우지 않고 저장소에서 바로 읽는다 (페이지를 열 때마다 깨우면 무거움). 키 규칙은 modules/highlights/store.js pageKey와 같다
    if (!alive()) return;
    let highlights;
    try { ({ highlights } = await chrome.storage.local.get('highlights')); } catch { return; }
    saved = highlights?.[location.origin + location.pathname + location.search]?.items || [];
    if (!saved.length) return;
    // 늦게 그려지는 페이지(앱처럼 움직이는 사이트)를 위해 몇 번 더 찾아본다
    let tries = 0;
    const again = () => { if (restore() && tries++ < 6) setTimeout(again, 1200 * tries); };
    again();
  }
  loadSaved();
  // 주소만 바뀌는 사이트(SPA): 주소가 바뀌면 다시 불러오기
  let lastUrl = location.href.split('#')[0];
  const urlChanged = () => { const u = location.href.split('#')[0]; if (u !== lastUrl) { lastUrl = u; loadSaved(); } };
  // 주소 바뀜 알림(Navigation API)이 있으면 그걸 쓰고, 없을 때만 1.5초마다 확인한다
  if (window.navigation?.addEventListener) window.navigation.addEventListener('navigatesuccess', () => setTimeout(urlChanged, 300));
  else setInterval(urlChanged, 1500);

  // 칠한 곳을 누르면 작은 메뉴
  let pop = null;
  function closePop() { pop?.remove(); pop = null; document.querySelectorAll('mark.ok87-hl.on').forEach((m) => m.classList.remove('on')); }
  function openPop(mark) {
    closePop();
    const id = mark.dataset.hl;
    document.querySelectorAll(`mark.ok87-hl[data-hl="${CSS.escape(id)}"]`).forEach((m) => m.classList.add('on'));
    const rect = mark.getBoundingClientRect();
    pop = document.createElement('div');
    pop.id = 'ok87-hl-pop';
    pop.style.cssText = `position:fixed; z-index:2147483646; left:${Math.max(8, Math.min(rect.left, innerWidth - 230))}px; top:${rect.bottom + 6 > innerHeight - 50 ? rect.top - 44 : rect.bottom + 6}px;`;
    const root = pop.attachShadow({ mode: 'closed' });
    const dark = isDark();
    root.innerHTML = `<style>
      .p { display:flex; gap:2px; padding:3px; border-radius:10px; font:12.5px/1 ${FONT}; letter-spacing:-.005em;
           background:${dark ? '#162033' : '#ffffff'}; border:1px solid ${dark ? 'rgba(163,179,210,.2)' : '#e4e9f3'};
           box-shadow:0 1px 2px rgba(23,34,56,.08), 0 8px 24px rgba(23,34,56,.14); animation: in .2s ${EASE}; }
      @keyframes in { from { opacity:0; transform: translateY(-3px) scale(.98); } }
      @media (prefers-reduced-motion: reduce) { .p { animation:none; } }
      button { all:unset; display:flex; align-items:center; gap:5px; padding:7px 10px; border-radius:7px; cursor:pointer; font-weight:550;
               color:${dark ? '#d6deec' : '#243556'}; transition: background .14s; }
      button:hover { background:${dark ? '#1f2c44' : '#f0f3f9'}; }
      button.del { color:${dark ? '#e7a3b2' : '#c4566d'}; }
      svg { width:14px; height:14px; fill:none; stroke:currentColor; stroke-width:2; stroke-linecap:round; stroke-linejoin:round; }
    </style><div class="p">
      <button class="memo"><svg viewBox="0 0 24 24"><path d="M5.5 3.5h9l4 4v13h-13z"/><path d="M14.5 3.5v4h4M9 12h6M9 16h4"/></svg>메모로 모으기</button>
      <button class="del"><svg viewBox="0 0 24 24"><path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13"/></svg>지우기</button></div>`;
    root.querySelector('.del').onclick = async () => {
      document.querySelectorAll(`mark.ok87-hl[data-hl="${CSS.escape(id)}"]`).forEach((m) => m.replaceWith(...m.childNodes));
      document.body.normalize?.();
      saved = saved.filter((x) => x.id !== id);
      closePop();
      await send({ type: 'HL_REMOVE', id });
    };
    root.querySelector('.memo').onclick = async (e) => {
      const r = await send({ type: 'HL_TO_MEMO' });
      e.currentTarget.lastChild.textContent = r?.ok ? '메모에 모았어요' : '모으지 못했어요';
      setTimeout(closePop, 900);
    };
    document.documentElement.appendChild(pop);
  }
  document.addEventListener('click', (e) => {
    const m = e.target.closest?.('mark.ok87-hl');
    if (m && !m.closest('a') && !String(window.getSelection?.() || '')) { e.preventDefault(); e.stopPropagation(); openPop(m); return; }
    if (pop && !e.composedPath().includes(pop)) closePop();
  }, true);
  window.addEventListener('scroll', () => pop && closePop(), { passive: true });

  // ════════════════ 읽기 모드 ════════════════
  const DROP = 'script,style,noscript,iframe,embed,object,form,button,input,select,textarea,nav,aside,footer,svg,canvas,video,audio,dialog,[role=navigation],[role=complementary],[aria-hidden=true],[hidden]';
  const NOISE = /comment|share|social|related|recommend|promo|sponsor|advert|\bad[s_-]|banner|sidebar|footer|subscribe|newsletter|popup|modal|cookie|breadcrumb|tag-?list|byline-tools/i;
  const KEEP = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'PRE', 'CODE', 'IMG', 'FIGURE', 'FIGCAPTION', 'A', 'STRONG', 'EM', 'B', 'I', 'BR', 'HR', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TD', 'TH', 'SUP', 'SUB']);

  // 본문 고르기: <p> 글자가 가장 많이 모인 상자
  function findMain() {
    const scores = new Map();
    for (const p of document.querySelectorAll('p, pre, li, blockquote')) {
      const len = (p.innerText || '').trim().length;
      if (len < 40) continue;
      const a = p.parentElement; const b = a?.parentElement;
      if (a) scores.set(a, (scores.get(a) || 0) + len);
      if (b) scores.set(b, (scores.get(b) || 0) + len / 2);
    }
    let best = null; let top = 0;
    for (const [el, sc] of scores) {
      const bonus = /article|content|post|entry|story|body|본문/i.test(`${el.id} ${el.className}`) ? 1.25 : 1;
      if (sc * bonus > top) { top = sc * bonus; best = el; }
    }
    const art = document.querySelector('article');
    if (art && (art.innerText || '').length > 600 && (!best || art.contains(best))) return art;
    return best || document.querySelector('main, [role=main]') || document.body;
  }
  function clean(src) {
    const root = src.cloneNode(true);
    root.querySelectorAll(DROP).forEach((n) => n.remove());
    root.querySelectorAll('*').forEach((n) => { if (n.isConnected && NOISE.test(`${n.id} ${typeof n.className === 'string' ? n.className : ''}`) && (n.innerText || n.textContent || '').length < 1500) n.remove(); });
    const walk = (el) => {
      for (const c of [...el.children]) {
        walk(c);
        const tag = c.tagName.toUpperCase();
        if (!KEEP.has(tag)) { c.replaceWith(...c.childNodes); continue; }
        const href = tag === 'A' ? c.href : '';
        const srcUrl = tag === 'IMG' ? (c.currentSrc || c.src || c.dataset?.src || '') : '';
        const alt = tag === 'IMG' ? c.alt : '';
        for (const at of [...c.attributes]) c.removeAttribute(at.name);
        if (href && /^https?:/.test(href)) { c.setAttribute('href', href); c.setAttribute('target', '_blank'); c.setAttribute('rel', 'noopener noreferrer'); }
        if (tag === 'IMG') { if (/^(https?:|data:image\/)/.test(srcUrl)) { c.setAttribute('src', srcUrl); c.setAttribute('alt', alt || ''); c.setAttribute('loading', 'lazy'); } else c.remove(); }
      }
    };
    walk(root);
    // 비어 버린 문단 지우기
    root.querySelectorAll('p, li, figure, blockquote').forEach((n) => { if (!n.textContent.trim() && !n.querySelector('img')) n.remove(); });
    return root;
  }

  let reader = null;
  let savedOverflow = '';
  function closeReader() {
    if (!reader) return;
    const r = reader; reader = null;
    document.documentElement.style.overflow = savedOverflow;
    r.classList?.add('out');
    r.shadow.querySelector('.rd').classList.add('out');
    setTimeout(() => r.remove(), 180);
    document.removeEventListener('keydown', onKey, true);
    if (r.shadow.querySelector('article')?.contains(window.__ok87raNode?.())) window.__ok87ra?.close?.(); // 읽기 모드 글을 읽던 중이면 같이 멈춤
  }
  function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); closeReader(); } }
  function openReader() {
    const main = findMain();
    const body = clean(main);
    const text = (body.textContent || '').replace(/\s+/g, ' ').trim();
    if (text.length < 200) return { ok: false, reply: '읽을 본문을 못 찾았어요. 글이 긴 페이지에서 해 주세요.' };
    const h1 = document.querySelector('h1')?.innerText?.trim();
    const title = h1 && h1.length < 200 ? h1 : document.title;
    // 본문 안의 첫 제목이 페이지 제목과 같으면 한 번만 보이게
    const first = body.querySelector('h1, h2');
    if (first && first.textContent.trim() === title.trim()) first.remove();
    const mins = Math.max(1, Math.round(text.length / 600));
    const site = location.hostname.replace(/^www\./, '');
    const dark = isDark();
    const C = dark
      ? { bg: '#0f1626', ink: '#e4e9f3', ink2: '#c5d0e5', mute: '#7b90bb', line: 'rgba(163,179,210,.14)', bar: 'rgba(15,22,38,.86)', code: '#162033', link: '#a3b3d2', hover: '#1f2c44' }
      : { bg: '#ffffff', ink: '#172238', ink2: '#243556', mute: '#5a73a6', line: '#e4e9f3', bar: 'rgba(255,255,255,.86)', code: '#f7f9fc', link: '#3b5287', hover: '#f0f3f9' };
    const host = document.createElement('div');
    host.id = 'ok87-reader-host';
    host.style.cssText = 'position:fixed; inset:0; z-index:2147483645;';
    const root = host.attachShadow({ mode: 'closed' });
    host.shadow = root;
    let size = Number(sessionStorage.getItem('ok87ReaderSize')) || 18;
    root.innerHTML = `<style>
      :host { all: initial; }
      .rd { position:fixed; inset:0; overflow:auto; background:${C.bg}; color:${C.ink}; font-family:${FONT}; letter-spacing:-.01em;
            -webkit-font-smoothing:antialiased; animation: in .26s ${EASE}; overscroll-behavior: contain; }
      .rd.out { animation: out .18s ease forwards; }
      @keyframes in { from { opacity:0; transform: translateY(10px); } }
      @keyframes out { to { opacity:0; } }
      @media (prefers-reduced-motion: reduce) { .rd, .rd.out { animation:none; } }
      .bar { position:sticky; top:0; z-index:1; display:flex; align-items:center; gap:6px; height:52px; padding:0 16px;
             background:${C.bar}; backdrop-filter: blur(12px) saturate(1.4); border-bottom:1px solid ${C.line}; }
      .site { flex:1; min-width:0; font-size:13px; font-weight:550; color:${C.mute}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
      .bar button { all:unset; box-sizing:border-box; height:32px; min-width:32px; padding:0 10px; display:grid; place-items:center; border-radius:8px;
                    color:${C.ink2}; font-size:13px; font-weight:600; cursor:pointer; transition: background .14s; }
      .bar button:hover { background:${C.hover}; }
      .bar .sep { width:1px; height:16px; background:${C.line}; margin:0 4px; }
      svg { width:16px; height:16px; fill:none; stroke:currentColor; stroke-width:2; stroke-linecap:round; stroke-linejoin:round; }
      article { max-width:680px; margin:0 auto; padding:48px 24px 120px; font-size:var(--fs); line-height:1.8; color:${C.ink2}; word-break:keep-all; overflow-wrap:anywhere; }
      .meta { font-size:13px; color:${C.mute}; margin:0 0 10px; font-weight:550; }
      h1.t { font-size:calc(var(--fs) * 1.65); line-height:1.3; letter-spacing:-.025em; color:${C.ink}; margin:0 0 36px; font-weight:700; }
      article h1, article h2, article h3, article h4 { color:${C.ink}; line-height:1.4; letter-spacing:-.02em; margin:1.8em 0 .6em; font-weight:650; }
      article h2 { font-size:1.3em; } article h3 { font-size:1.12em; } article h4 { font-size:1em; }
      article p { margin:0 0 1.15em; }
      article a { color:${C.link}; text-decoration: underline; text-decoration-color:${C.line}; text-underline-offset:3px; }
      article img { display:block; max-width:100%; height:auto; margin:1.6em auto; border-radius:12px; }
      article figure { margin:1.6em 0; } article figcaption { font-size:.8em; color:${C.mute}; text-align:center; margin-top:-.8em; }
      article blockquote { margin:1.4em 0; padding:.2em 0 .2em 1.1em; border-left:3px solid ${C.line}; color:${C.mute}; }
      article pre, article code { font-family: ui-monospace, "SF Mono", Consolas, monospace; font-size:.86em; background:${C.code}; border-radius:6px; }
      article code { padding:.1em .35em; } article pre { padding:14px 16px; overflow:auto; line-height:1.6; border:1px solid ${C.line}; }
      article pre code { padding:0; background:none; }
      article ul, article ol { padding-left:1.3em; margin:0 0 1.15em; } article li { margin:.3em 0; }
      article table { border-collapse:collapse; width:100%; font-size:.86em; margin:1.4em 0; display:block; overflow:auto; }
      article td, article th { border:1px solid ${C.line}; padding:6px 10px; text-align:left; }
      article hr { border:none; border-top:1px solid ${C.line}; margin:2.4em 0; }
    </style>
    <div class="rd" tabindex="-1">
      <div class="bar"><span class="site"></span>
        <button class="dn" title="글자 작게">가<sup style="font-size:9px">−</sup></button>
        <button class="up" title="글자 크게" style="font-size:16px">가<sup style="font-size:9px">+</sup></button>
        <button class="ra" title="소리 내어 읽어 주기"><svg viewBox="0 0 24 24"><path d="M4 9.5v5h3.5l4.5 4v-13l-4.5 4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11"/></svg></button>
        <span class="sep"></span>
        <button class="x" title="읽기 모드 끄기 (Esc)"><svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7 7 17"/></svg></button></div>
      <article><p class="meta"></p><h1 class="t"></h1></article>
    </div>`;
    root.querySelector('.site').textContent = site;
    root.querySelector('.meta').textContent = `${site} · 약 ${mins}분`;
    root.querySelector('.t').textContent = title;
    const art = root.querySelector('article');
    art.append(...body.childNodes);
    const setSize = (n) => { size = Math.max(14, Math.min(26, n)); art.style.setProperty('--fs', `${size}px`); sessionStorage.setItem('ok87ReaderSize', size); };
    setSize(size);
    root.querySelector('.dn').onclick = () => setSize(size - 1);
    root.querySelector('.up').onclick = () => setSize(size + 1);
    root.querySelector('.x').onclick = closeReader;
    root.querySelector('.ra').onclick = () => send({ type: 'FAB_READ', cmd: 'start' }); // 읽어 주기 (content/readaloud.js)
    savedOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    document.documentElement.appendChild(host);
    root.querySelector('.rd').focus();
    document.addEventListener('keydown', onKey, true);
    reader = host;
    return { ok: true, on: true, reply: `읽기 모드예요. 약 ${mins}분 걸려요. (Esc로 닫기)` };
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg?.type !== 'PT_READER') return;
    if (reader && msg.on !== true) { closeReader(); sendResponse({ ok: true, on: false, reply: '읽기 모드를 껐어요.' }); return; }
    if (reader) { sendResponse({ ok: true, on: true, reply: '이미 읽기 모드예요.' }); return; }
    sendResponse(openReader());
  });

  window.__ok87pt = { highlight, toggleReader: () => (reader ? (closeReader(), { ok: true, on: false }) : openReader()) };
})();
