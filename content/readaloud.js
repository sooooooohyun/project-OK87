// 페이지 읽어 주기 (TTS). 필요할 때만 서비스 워커가 이 파일을 넣는다 (평소 페이지에는 없음 → 무게 0).
// 소리는 크롬 내장 음성(chrome.tts, 서비스 워커가 냄)이라 추가 용량·비용이 없다.
// - 글을 골라 두면 고른 부분만, 아니면 본문(읽기 모드가 열려 있으면 그 글)을 문장 단위로 읽는다.
// - 지금 읽는 문장은 CSS Custom Highlight로 칠한다 (페이지 DOM을 바꾸지 않음).
// - 아래쪽 막대: 재생/일시정지 · 앞뒤 문장 · 속도 · 목소리 · 닫기. 설정은 'readAloud' 에 저장.
// - 시메지는 읽는 동안 앉아서 듣는다 (document 'ok87-tts' 이벤트).
(() => {
  if (window.__ok87ra) return;
  const RATES = [0.8, 1, 1.2, 1.5, 1.8, 2];
  const BLOCK = 'p,li,h1,h2,h3,h4,h5,h6,blockquote,pre,td,th,dd,dt,figcaption,caption,summary,div,section,article,main,body';
  const SKIP = 'script,style,noscript,template,textarea,input,select,button,nav,footer,aside,svg,math,code,[aria-hidden="true"],[hidden],#ok87-fab-host,#ok87-ra-host';
  const send = (m) => chrome.runtime.sendMessage(m).catch(() => null);

  let host = null, ui = null;
  let sents = [];        // [{ text, range }]
  let idx = 0, seq = 0;
  let playing = false, paused = false;
  let lang = 'ko-KR';
  let pref = { rate: 1, voiceKo: '', voiceEn: '' };
  let watch = 0, quiet = 0;
  let hlStyleRoots = new Set();
  let theme = 'light'; // Ok87 다크 모드에 맞춘다 (pagetools.js 와 같은 기준)

  // ---- 글 모으기: 블록 단위로 텍스트 노드를 묶고 문장으로 자른 뒤 각 문장을 Range로 ----
  function visible(el) {
    if (!el) return false;
    if (el.checkVisibility) return el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
    return el.offsetParent !== null || getComputedStyle(el).position === 'fixed';
  }
  function bestRoot() {
    const rd = document.getElementById('ok87-reader-host')?.shadow?.querySelector('article');
    if (rd) return rd;
    const cands = [...document.querySelectorAll('article, main, [role="main"], #content, .content, .post, .entry-content, #mArticle, .se-main-container')];
    let best = null, bestLen = 0;
    for (const c of cands) { const n = (c.innerText || '').length; if (n > bestLen) { best = c; bestLen = n; } }
    return bestLen > 400 ? best : document.body;
  }
  function textBlocks(root, range) {
    const blocks = []; let cur = null;
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        if (!n.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        if (range && !range.intersectsNode(n)) return NodeFilter.FILTER_REJECT;
        const p = n.parentElement;
        if (!p || p.closest(SKIP)) return NodeFilter.FILTER_REJECT;
        return visible(p) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      }
    });
    for (let n = tw.nextNode(); n; n = tw.nextNode()) {
      let s = 0, e = n.nodeValue.length;
      if (range) {
        if (n === range.startContainer) s = range.startOffset;
        if (n === range.endContainer) e = range.endOffset;
        if (e <= s) continue;
      }
      const b = n.parentElement.closest(BLOCK) || root;
      if (!cur || cur.el !== b) { cur = { el: b, parts: [] }; blocks.push(cur); }
      cur.parts.push({ n, s, e });
    }
    return blocks;
  }
  function splitBlock(block) {
    // 블록 글을 이어 붙이되, 각 글자가 어느 노드 몇 번째인지 기억한다 (공백은 길이 그대로 ' '로 바꿔 위치가 안 어긋나게)
    let text = ''; const map = [];
    for (const p of block.parts) {
      for (let i = p.s; i < p.e; i++) map.push([p.n, i]);
      text += p.n.nodeValue.slice(p.s, p.e);
    }
    text = text.replace(/\s/g, ' ');
    const out = [];
    const re = /[^.!?。！？…]+(?:[.!?。！？…]+["'”’)\]]*|$)/g;
    let m;
    while ((m = re.exec(text))) {
      if (!m[0]) { re.lastIndex++; continue; }
      let a = m.index, b = a + m[0].length;
      while (a < b && text[a] === ' ') a++;
      while (b > a && text[b - 1] === ' ') b--;
      if (b - a < 1 || !/[\p{L}\p{N}]/u.test(text.slice(a, b))) continue;
      // 너무 긴 문장은 쉼표·공백에서 잘라 읽는다 (내장 음성이 긴 글에서 끊기는 문제 방지)
      for (const [x, y] of chunk(text, a, b)) {
        const r = document.createRange();
        try { r.setStart(map[x][0], map[x][1]); r.setEnd(map[y - 1][0], map[y - 1][1] + 1); } catch { continue; }
        out.push({ text: text.slice(x, y).replace(/ {2,}/g, ' ').trim(), range: r });
      }
    }
    return out;
  }
  function chunk(text, a, b, max = 180) {
    const res = [];
    while (b - a > max) {
      let cut = text.lastIndexOf(',', a + max);
      if (cut <= a + 40) cut = text.lastIndexOf(' ', a + max);
      if (cut <= a + 40) cut = a + max;
      res.push([a, cut + 1]); a = cut + 1;
      while (a < b && text[a] === ' ') a++;
    }
    if (b > a) res.push([a, b]);
    return res;
  }
  function collect() {
    const sel = window.getSelection?.();
    const useSel = sel && sel.rangeCount && String(sel).trim().length > 1;
    const range = useSel ? sel.getRangeAt(0) : null;
    const root = range ? (range.commonAncestorContainer.nodeType === 1 ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement) : bestRoot();
    const list = textBlocks(root, range).flatMap(splitBlock).slice(0, 3000);
    return { list, fromSel: Boolean(range) };
  }

  // ---- 칠하기 ----
  const canHL = typeof Highlight === 'function' && CSS.highlights;
  function ensureHLStyle(node) {
    const r = node?.getRootNode?.();
    const target = r instanceof ShadowRoot ? r : document.head || document.documentElement;
    if (hlStyleRoots.has(target)) return;
    const st = document.createElement('style');
    st.className = 'ok87-ra-style';
    st.textContent = '::highlight(ok87-ra){background-color:rgba(91,115,166,.22);color:inherit}';
    target.appendChild(st); hlStyleRoots.add(target);
  }
  function mark(i) {
    const s = sents[i]; if (!s) return;
    if (canHL) { ensureHLStyle(s.range.startContainer); CSS.highlights.set('ok87-ra', new Highlight(s.range)); }
    const rc = s.range.getBoundingClientRect();
    if (rc.height && (rc.top < 60 || rc.bottom > innerHeight - 110)) {
      const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
      const sc = scrollerOf(s.range.startContainer);
      const dy = rc.top - innerHeight * 0.35;
      if (sc) sc.scrollBy({ top: dy, behavior: smooth ? 'smooth' : 'auto' }); else window.scrollBy({ top: dy, behavior: smooth ? 'smooth' : 'auto' });
    }
  }
  function scrollerOf(node) {
    for (let el = node.parentElement || node.host; el; el = el.parentElement || el.getRootNode?.().host) {
      const o = getComputedStyle(el).overflowY;
      if ((o === 'auto' || o === 'scroll') && el.scrollHeight > el.clientHeight + 4 && el !== document.documentElement && el !== document.body) return el;
    }
    return null;
  }
  function unmark() { if (canHL) CSS.highlights.delete('ok87-ra'); }

  // ---- 소리 ----
  const voiceName = (l = lang) => (l.startsWith('ko') ? pref.voiceKo : pref.voiceEn) || '';
  // 문장마다 언어를 다시 본다 (한국어 글 속 영어 문장은 영어 목소리로)
  const langOf = (t) => (/[가-힣]/.test(t) ? 'ko-KR' : /[A-Za-z]{2}/.test(t) ? 'en-US' : lang);
  async function speakAt(i) {
    if (i < 0) i = 0;
    if (i >= sents.length) { finish(); return; }
    idx = i; seq++; paused = false; playing = true; quiet = 0;
    mark(i); render();
    const l = langOf(sents[i].text);
    const r = await send({ type: 'TTS_SPEAK', seq, text: sents[i].text, rate: pref.rate, voiceName: voiceName(l), lang: l });
    if (r && r.ok === false) { stop(); toast(r.reply || '읽기를 시작하지 못했어요.'); }
  }
  function onEvent(m) {
    if (m.seq !== seq || !playing) return;
    if (m.ev === 'end') speakAt(idx + 1);
    else if (m.ev === 'error') { toast('이 목소리로는 읽지 못했어요. 다른 목소리를 골라 보세요.'); pause(); }
  }
  // 서비스 워커가 잠들어 끝 신호를 놓쳐도 멈추지 않게: 말이 안 나오고 있으면 다음 문장으로
  function startWatch() {
    clearInterval(watch);
    watch = setInterval(async () => {
      if (!playing || paused) return;
      const r = await send({ type: 'TTS_STATE' });
      if (r && r.speaking === false) { if (++quiet >= 2) speakAt(idx + 1); } else quiet = 0;
    }, 1500);
  }
  function pause() { if (!playing) return; paused = true; send({ type: 'TTS_CTRL', op: 'stop' }); render(); emit(); }
  function resume() { if (!sents.length) return; speakAt(idx); emit(); }
  function stop() {
    playing = false; paused = false; seq++;
    clearInterval(watch);
    send({ type: 'TTS_CTRL', op: 'stop' });
    unmark(); emit();
  }
  function finish() { stop(); render(); toast('다 읽었어요.'); setTimeout(() => { if (!playing) close(); }, 1600); }
  function emit() { document.dispatchEvent(new CustomEvent('ok87-tts', { detail: { on: playing && !paused } })); }

  // ---- 막대 UI ----
  const IC = {
    play: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor" stroke="none"/>',
    pause: '<rect x="7" y="5.5" width="3.4" height="13" rx="1" fill="currentColor" stroke="none"/><rect x="13.6" y="5.5" width="3.4" height="13" rx="1" fill="currentColor" stroke="none"/>',
    prev: '<path d="M6.5 6v12M18 6.5 9.5 12l8.5 5.5z"/>',
    next: '<path d="M17.5 6v12M6 6.5l8.5 5.5L6 17.5z"/>',
    voice: '<path d="M12 3.5a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0v-5a3 3 0 0 1 3-3z"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>',
    x: '<path d="M7 7l10 10M17 7 7 17"/>'
  };
  const svg = (k) => `<svg viewBox="0 0 24 24">${IC[k]}</svg>`;
  function build() {
    host = document.createElement('div');
    host.id = 'ok87-ra-host';
    host.style.cssText = 'position:fixed; left:0; right:0; bottom:18px; z-index:2147483647; display:flex; justify-content:center; pointer-events:none;';
    const root = host.attachShadow({ mode: 'closed' });
    const dark = theme === 'dark' || (theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
    root.innerHTML = `<style>
      :host { all: initial; }
      * { box-sizing:border-box; }
      .bar { pointer-events:auto; display:flex; align-items:center; gap:2px; height:48px; padding:0 6px; min-width:0; max-width:calc(100vw - 24px);
             font: 13px/1.3 "Pretendard Variable", Pretendard, -apple-system, system-ui, "Malgun Gothic", sans-serif; letter-spacing:-.005em;
             background:${dark ? 'rgba(23,34,56,.94)' : 'rgba(255,255,255,.94)'}; color:${dark ? '#e4e9f3' : '#172238'};
             border:1px solid ${dark ? 'rgba(163,179,210,.16)' : '#e4e9f3'}; border-radius:12px;
             box-shadow:0 1px 2px rgba(23,34,56,.08), 0 10px 30px rgba(23,34,56,.16); backdrop-filter: blur(14px) saturate(1.4);
             animation: in .22s cubic-bezier(.2,.8,.2,1); }
      .bar.out { animation: out .16s ease forwards; }
      @keyframes in { from { opacity:0; transform: translateY(10px); } }
      @keyframes out { to { opacity:0; transform: translateY(6px); } }
      @media (prefers-reduced-motion: reduce) { .bar, .bar.out { animation:none; } }
      button, select { all:unset; box-sizing:border-box; height:34px; min-width:34px; display:grid; place-items:center; border-radius:8px; cursor:pointer;
                       color:inherit; transition: background .14s; }
      button:hover, select:hover { background:${dark ? '#243556' : '#f0f3f9'}; }
      button:focus-visible, select:focus-visible { outline:2px solid #7b90bb; outline-offset:1px; }
      svg { width:17px; height:17px; fill:none; stroke:currentColor; stroke-width:1.9; stroke-linecap:round; stroke-linejoin:round; }
      .pp { width:36px; height:36px; border-radius:50%; background:#3b5287; color:#fff; }
      .pp:hover { background:#2f4470; }
      .pp svg { width:16px; height:16px; }
      .mid { display:flex; flex-direction:column; gap:5px; width:150px; min-width:90px; padding:0 8px; }
      .lbl { display:flex; justify-content:space-between; gap:8px; font-size:12px; font-weight:600; white-space:nowrap; }
      .lbl span:last-child { color:${dark ? '#a3b3d2' : '#5a73a6'}; font-weight:550; font-variant-numeric: tabular-nums; }
      .track { position:relative; height:3px; border-radius:3px; background:${dark ? '#243556' : '#e4e9f3'}; overflow:hidden; cursor:pointer; }
      .track i { position:absolute; inset:0 auto 0 0; width:0; background:#5a73a6; border-radius:3px; transition: width .2s cubic-bezier(.2,.8,.2,1); }
      .rate { padding:0 8px; font-size:12.5px; font-weight:650; font-variant-numeric: tabular-nums; min-width:44px; }
      .sep { width:1px; height:18px; background:${dark ? '#2f4470' : '#e4e9f3'}; margin:0 3px; }
      .vwrap { position:relative; }
      select { position:absolute; inset:0; opacity:0; width:34px; }
      .x { color:${dark ? '#7b90bb' : '#7b90bb'}; }
      .msg { position:absolute; bottom:56px; left:50%; transform:translateX(-50%); width:max-content; max-width:260px; padding:7px 11px; border-radius:8px;
             background:#172238; color:#fff; font-size:12px; pointer-events:none; animation: in .16s ease; }
      .msg[hidden] { display:none; }
      @media (max-width: 420px) { .mid { width:90px; } }
    </style>
    <div class="bar" role="toolbar" aria-label="읽어 주기">
      <button class="prev" title="앞 문장" aria-label="앞 문장">${svg('prev')}</button>
      <button class="pp" title="재생 / 일시정지" aria-label="재생 / 일시정지">${svg('pause')}</button>
      <button class="next" title="다음 문장" aria-label="다음 문장">${svg('next')}</button>
      <div class="mid"><div class="lbl"><span class="what">읽는 중</span><span class="pos"></span></div><div class="track" title="누른 곳부터 읽기"><i></i></div></div>
      <button class="rate" title="속도 (누를 때마다 바뀜)">1.0×</button>
      <div class="vwrap"><button class="vb" title="목소리 고르기" aria-label="목소리 고르기" tabindex="-1">${svg('voice')}</button><select title="목소리 고르기" aria-label="목소리"></select></div>
      <span class="sep"></span>
      <button class="x" title="그만 읽기" aria-label="그만 읽기">${svg('x')}</button>
      <div class="msg" hidden></div>
    </div>`;
    ui = {
      bar: root.querySelector('.bar'), pp: root.querySelector('.pp'), what: root.querySelector('.what'), pos: root.querySelector('.pos'),
      fill: root.querySelector('.track i'), track: root.querySelector('.track'), rate: root.querySelector('.rate'),
      sel: root.querySelector('select'), msg: root.querySelector('.msg')
    };
    root.querySelector('.prev').onclick = () => sents.length && speakAt(Math.max(0, idx - 1));
    root.querySelector('.next').onclick = () => sents.length && speakAt(idx + 1);
    ui.pp.onclick = () => (playing && !paused ? pause() : resume());
    root.querySelector('.x').onclick = close;
    ui.rate.onclick = () => {
      const i = RATES.indexOf(pref.rate);
      pref.rate = RATES[(i + 1) % RATES.length];
      savePref(); render();
      if (playing && !paused) speakAt(idx); // 지금 문장부터 새 속도로
    };
    ui.track.onclick = (e) => {
      const r = ui.track.getBoundingClientRect();
      speakAt(Math.floor(((e.clientX - r.left) / r.width) * sents.length));
    };
    ui.sel.onchange = () => {
      if (lang.startsWith('ko')) pref.voiceKo = ui.sel.value; else pref.voiceEn = ui.sel.value;
      savePref();
      if (playing && !paused) speakAt(idx);
    };
    document.documentElement.appendChild(host);
  }
  let msgTimer = 0;
  function toast(t) {
    if (!ui) return;
    ui.msg.textContent = t; ui.msg.hidden = false;
    clearTimeout(msgTimer); msgTimer = setTimeout(() => { if (ui) ui.msg.hidden = true; }, 2600);
  }
  function render() {
    if (!ui) return;
    const on = playing && !paused;
    ui.pp.innerHTML = svg(on ? 'pause' : 'play');
    ui.pp.title = on ? '일시정지' : '이어서 읽기';
    ui.what.textContent = on ? '읽는 중' : paused ? '멈춤' : '준비';
    ui.pos.textContent = sents.length ? `${idx + 1} / ${sents.length}` : '';
    ui.fill.style.width = sents.length ? `${((idx + 1) / sents.length) * 100}%` : '0';
    ui.rate.textContent = `${pref.rate.toFixed(1)}×`;
  }
  async function fillVoices() {
    const r = await send({ type: 'TTS_VOICES' });
    const all = (r?.voices || []).filter((v) => v.voiceName);
    const want = lang.slice(0, 2);
    const list = all.filter((v) => (v.lang || '').toLowerCase().startsWith(want));
    const cur = voiceName();
    ui.sel.innerHTML = '<option value="">기본 목소리</option>' + (list.length ? list : all).map((v) => {
      const o = document.createElement('option'); o.value = v.voiceName; o.textContent = `${v.voiceName}${v.remote ? ' (온라인)' : ''}`;
      if (v.voiceName === cur) o.selected = true;
      return o.outerHTML;
    }).join('');
  }
  async function loadPref() {
    const { readAloud, theme: t } = await chrome.storage.local.get(['readAloud', 'theme']);
    theme = t || 'light';
    pref = { ...pref, ...(readAloud || {}) };
    if (!RATES.includes(pref.rate)) pref.rate = 1;
  }
  const savePref = () => chrome.storage.local.set({ readAloud: pref });

  // ---- 시작 / 닫기 ----
  async function start() {
    const { list, fromSel } = collect();
    if (!list.length) return { ok: false, reply: '읽을 글을 찾지 못했어요. 읽을 부분을 골라서 다시 해 주세요.' };
    stop();
    sents = list; idx = 0;
    lang = /[가-힣]/.test(list.slice(0, 20).map((s) => s.text).join('')) ? 'ko-KR'
      : (document.documentElement.lang || 'en-US');
    await loadPref();
    if (!host) build();
    window.getSelection?.()?.removeAllRanges?.();
    fillVoices();
    startWatch();
    speakAt(0);
    emit();
    return { ok: true, reply: fromSel ? `고른 글 ${list.length}문장을 읽을게요.` : `본문 ${list.length}문장을 읽을게요. 아래 막대로 멈추거나 빠르게 할 수 있어요.` };
  }
  function close() {
    stop();
    sents = [];
    if (ui?.bar) { ui.bar.classList.add('out'); const h = host; setTimeout(() => h?.remove(), 170); }
    host = null; ui = null;
    document.querySelectorAll('style.ok87-ra-style').forEach((s) => s.remove());
    hlStyleRoots.forEach((r) => r.querySelector?.('style.ok87-ra-style')?.remove());
    hlStyleRoots = new Set();
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg?.type === 'RA_EVENT') { onEvent(msg); return; }
    if (msg?.type !== 'RA_CMD') return;
    if (msg.cmd === 'stop') { close(); sendResponse({ ok: true, reply: '읽기를 멈췄어요.' }); return; }
    if (msg.cmd === 'toggle' && host) {
      if (playing && !paused) { pause(); sendResponse({ ok: true, reply: '잠깐 멈췄어요.' }); } else { resume(); sendResponse({ ok: true, reply: '이어서 읽을게요.' }); }
      return;
    }
    start().then(sendResponse, () => sendResponse({ ok: false, reply: '읽기를 시작하지 못했어요.' }));
    return true;
  });
  addEventListener('pagehide', () => { if (playing) send({ type: 'TTS_CTRL', op: 'stop' }); });
  window.__ok87ra = { start, close, isOn: () => Boolean(host) };
  window.__ok87raNode = () => sents[idx]?.range.startContainer || null;
})();
