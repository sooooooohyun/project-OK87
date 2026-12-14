// 계산기 카드 (패널). 버튼으로 누르거나 직접 타자로 쳐도 된다. 채팅에 "3*12+5"라고 써도 계산해 준다.
// 간단 / 공학용 토글: 공학용은 삼각함수·로그·거듭제곱·팩토리얼 + 함수 그래프(PNG 저장 · 긴 글 · 마인드맵으로 보내기).
// 계산 결과는 'lastCalc' 에 적어 둔다 → 채팅에서 "그거 회식비로" 하면 가계부에 들어간다 (background/local-intents.js).
import { evaluate, formatNumber } from './evaluate.js';
import { evaluateSci, hasX } from './sci.js';
import { createGraph, COLORS } from './graph.js';
import { loadWritings, loadWriting, saveWriting, createWriting, openWriting } from '../writing/store.js';
import { loadMaps, loadMap, createMap, inboxImage, openMap } from '../mindmap/store.js';

let box = null;
let expr = '';
const KEYS = ['C', '(', ')', '÷', '7', '8', '9', '×', '4', '5', '6', '−', '1', '2', '3', '+', '0', '.', '⌫', '='];
// 공학용 키: [넣을 글자, 보이는 글자, 설명]
const SCI_KEYS = [
  ['@deg', 'DEG'], ['sin(', 'sin'], ['cos(', 'cos'], ['tan(', 'tan'], ['π', 'π'],
  ['ln(', 'ln', '자연로그'], ['log(', 'log', '상용로그 · log(8,2)처럼 밑도 돼요'], ['√(', '√', '제곱근'], ['^', 'xʸ', '거듭제곱'], ['!', 'x!', '팩토리얼'],
  ['asin(', 'sin⁻¹'], ['acos(', 'cos⁻¹'], ['atan(', 'tan⁻¹'], ['e', 'e', '자연상수'], ['abs(', '|x|', '절댓값'],
  ['x', 'x', '그래프용 변수'], ['^2', 'x²'], ['exp(', 'eˣ'], ['%', '%'], [',', ',']
];
const MAX_FNS = 3;
const FN_TAIL = /(?:asin|acos|atan|sin|cos|tan|ln|log|exp|abs|√)\($/; // ⌫ 한 번에 sin( 통째로
const DEFAULT_PREFS = { mode: 'basic', deg: true, fns: ['sin(x)'], view: null };
const env = { deg: true };
const genv = { deg: false }; // 그래프는 늘 라디안 (sin(x)가 물결로 보이게)
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function loadHistory() {
  const { calcHistory } = await chrome.storage.local.get('calcHistory');
  return Array.isArray(calcHistory) ? calcHistory : [];
}

async function pushHistory(e, v) {
  const list = (await loadHistory()).filter((h) => h.e !== e);
  list.unshift({ e, v });
  await chrome.storage.local.set({ calcHistory: list.slice(0, 5) });
}

async function loadPrefs() {
  const { calcPrefs } = await chrome.storage.local.get('calcPrefs');
  const p = { ...DEFAULT_PREFS, ...(calcPrefs || {}) };
  p.fns = Array.isArray(p.fns) ? p.fns.slice(0, MAX_FNS).map(String) : DEFAULT_PREFS.fns;
  return p;
}
let saveT = 0;
function savePrefs(p) { clearTimeout(saveT); saveT = setTimeout(() => chrome.storage.local.set({ calcPrefs: p }), 250); }

// 계산이 끝난 값 (채팅이 "그거 회식비로" 할 때 가져다 쓴다)
function rememberCalc(value) {
  if (Number.isFinite(value)) chrome.storage.local.set({ lastCalc: { v: value, at: Date.now() } });
}

// 아래쪽에 잠깐 뜨는 알림 (+ 한 번 누르는 버튼)
function note(text, label = '', onClick = null, ms = 5000) {
  box.querySelector('.calc-undo')?.remove();
  const t = document.createElement('div');
  t.className = 'calc-undo';
  t.setAttribute('role', 'status');
  t.innerHTML = `<span></span>${label ? '<button type="button"></button>' : ''}<i style="animation-duration:${ms}ms"></i>`;
  t.querySelector('span').textContent = text;
  const timer = setTimeout(() => close(), ms);
  function close() { clearTimeout(timer); t.classList.add('out'); setTimeout(() => t.remove(), 220); }
  if (label) { const b = t.querySelector('button'); b.textContent = label; b.onclick = async () => { close(); await onClick?.(); }; }
  box.querySelector('.calc').appendChild(t);
}

async function render() {
  if (!box?.isConnected) return;
  const prefs = await loadPrefs();
  if (!box?.isConnected) return;
  env.deg = prefs.deg !== false;
  box.innerHTML = `
    <div class="calc ${prefs.mode === 'sci' ? 'sci' : ''}">
      <div class="calc-head">
        <h2>계산기</h2>
        <div class="calc-seg" role="tablist" aria-label="계산기 종류"><i></i>
          <button type="button" role="tab" data-m="basic">간단</button><button type="button" role="tab" data-m="sci">공학용</button></div>
      </div>
      <div class="calc-screen">
        <input class="calc-expr" inputmode="decimal" placeholder="0" spellcheck="false" autocomplete="off">
        <div class="calc-result"></div>
      </div>
      <div class="calc-fold"><div class="calc-fold-in"><div class="calc-sci"></div></div></div>
      <div class="calc-keys"></div>
      <div class="calc-fold"><div class="calc-fold-in">
        <div class="calc-graph">
          <div class="cg-head"><span>그래프</span>
            <div class="cg-tools"><button type="button" data-z="in" aria-label="확대" title="확대">＋</button><button type="button" data-z="out" aria-label="축소" title="축소">－</button><button type="button" data-z="reset" aria-label="처음 범위" title="처음 범위">⌂</button></div></div>
          <div class="cg-fns"></div>
          <div class="cg-frame"><canvas aria-label="함수 그래프" title="끌어서 움직이고, 휠로 확대해요 · 두 번 누르면 처음 범위 · 그래프는 라디안 기준"></canvas></div>
          <div class="cg-actions">
            <button type="button" data-a="png">PNG 저장</button><button type="button" data-a="writer">긴 글에 넣기</button><button type="button" data-a="map">마인드맵에 넣기</button></div>
          <div class="cg-sheet" hidden></div>
        </div>
      </div></div>
      <div class="calc-hist"></div>
    </div>`;
  const root = box.querySelector('.calc');
  const input = box.querySelector('.calc-expr');
  const result = box.querySelector('.calc-result');
  const keys = box.querySelector('.calc-keys');
  const sciKeys = box.querySelector('.calc-sci');
  const hist = box.querySelector('.calc-hist');
  const seg = box.querySelector('.calc-seg');
  const isSci = () => prefs.mode === 'sci';
  input.value = expr;

  // ── 계산 ──
  const calcValue = (s) => {
    if (isSci()) {
      const v = evaluateSci(s, env);
      if (v != null) return v;
      if (hasX(s)) return null;
    }
    return evaluate(s); // 간단 모드, 또는 "3 곱하기 4" 같은 말
  };
  const preview = () => {
    expr = input.value;
    if (isSci() && hasX(expr)) { result.textContent = '그래프로 그려요 (Enter)'; return; }
    const v = calcValue(expr);
    result.textContent = v == null ? '' : `= ${formatNumber(v)}`;
  };
  const done = async () => {
    const text = input.value.trim();
    if (isSci() && hasX(text)) { addGraphFn(text); input.value = ''; preview(); return; }
    const v = calcValue(input.value);
    if (v == null) { result.textContent = text ? '식이 이상해요' : ''; return; }
    await pushHistory(text, formatNumber(v));
    rememberCalc(v);
    input.value = String(Number(v.toPrecision(12)));
    preview();
    result.textContent = '';
    drawHistory();
  };
  input.oninput = preview;
  input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); done(); } };
  const press = (k) => {
    if (k === 'C') input.value = '';
    else if (k === '⌫') { const t = input.value.replace(FN_TAIL, ''); input.value = t !== input.value ? t : input.value.slice(0, -1); }
    else if (k === '=') { done(); return; }
    else input.value += k;
    preview();
  };
  for (const k of KEYS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = k;
    b.className = 'calc-key' + (/[÷×−+]/.test(k) ? ' op' : k === '=' ? ' eq' : /[C⌫()]/.test(k) ? ' fn' : '');
    b.onclick = () => press(k);
    keys.appendChild(b);
  }
  // 공학용 키
  let degBtn = null;
  const degLabel = () => { if (degBtn) { degBtn.textContent = env.deg ? 'DEG' : 'RAD'; degBtn.title = (env.deg ? '각도를 도(°)로 계산해요 · 누르면 라디안' : '각도를 라디안으로 계산해요 · 누르면 도(°)'); } };
  for (const [ins, label, tip] of SCI_KEYS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'calc-key sci-key' + (ins === '@deg' ? ' deg' : '');
    b.textContent = label;
    if (tip) b.title = tip;
    if (ins === '@deg') {
      degBtn = b; degLabel();
      b.onclick = () => { env.deg = !env.deg; prefs.deg = env.deg; savePrefs(prefs); degLabel(); preview(); graph.draw(); };
    } else b.onclick = () => { input.value += ins; preview(); input.focus(); };
    sciKeys.appendChild(b);
  }

  // ── 간단 / 공학용 ──
  const showMode = () => {
    root.classList.toggle('sci', isSci());
    seg.style.setProperty('--k', isSci() ? 1 : 0);
    seg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', String((b.dataset.m === 'sci') === isSci())));
    box.querySelectorAll('.calc-fold').forEach((f) => { f.inert = !isSci(); });
    input.placeholder = '0';
  };
  seg.onclick = (e) => {
    const m = e.target.closest('button')?.dataset.m;
    if (!m || m === prefs.mode) return;
    prefs.mode = m; savePrefs(prefs); showMode(); preview();
    if (m === 'sci') setTimeout(() => graph.resize(), 380);
  };

  // ── 그래프 ──
  const canvas = box.querySelector('.cg-frame canvas');
  const fnsBox = box.querySelector('.cg-fns');
  const sheet = box.querySelector('.cg-sheet');
  const graph = createGraph(canvas, { env: genv, onView: (v) => { prefs.view = v; savePrefs(prefs); } });
  if (prefs.view) graph.setView(prefs.view);
  const fnRows = () => [...fnsBox.querySelectorAll('.cg-fn input')];
  function pushFns() {
    const errs = graph.setFns(fnRows().map((i) => i.value));
    fnRows().forEach((inp, i) => { inp.parentNode.classList.toggle('bad', Boolean(errs[i])); inp.parentNode.title = errs[i] || ''; });
    prefs.fns = fnRows().map((i) => i.value.trim()).filter(Boolean);
    savePrefs(prefs);
  }
  function drawFnRows(list, focusLast = false) {
    fnsBox.innerHTML = '';
    list.forEach((src, i) => {
      const row = document.createElement('div');
      row.className = 'cg-fn';
      row.style.setProperty('--c', COLORS[i % COLORS.length]);
      row.innerHTML = '<i></i><span>y =</span><input spellcheck="false" autocomplete="off" placeholder="예: sin(x), x^2-3"><button type="button" class="cg-x" aria-label="이 식 지우기" title="지우기">×</button>';
      const inp = row.querySelector('input');
      inp.value = src;
      inp.oninput = pushFns;
      inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); inp.blur(); } };
      row.querySelector('.cg-x').onclick = () => {
        const left = fnRows().map((x) => x.value).filter((_, j) => j !== i);
        drawFnRows(left.length ? left : ['']); pushFns();
      };
      fnsBox.appendChild(row);
    });
    if (list.length < MAX_FNS) {
      const add = document.createElement('button');
      add.type = 'button'; add.className = 'cg-add'; add.textContent = '＋ 식 추가';
      add.onclick = () => { drawFnRows([...fnRows().map((x) => x.value), ''], true); };
      fnsBox.appendChild(add);
    }
    if (focusLast) fnRows().at(-1)?.focus();
    pushFns();
  }
  function addGraphFn(src) {
    const cur = fnRows().map((x) => x.value);
    const slot = cur.findIndex((x) => !x.trim());
    if (slot >= 0) cur[slot] = src; else if (cur.length < MAX_FNS) cur.push(src); else cur[cur.length - 1] = src;
    drawFnRows(cur);
    graph.resize();
    box.querySelector('.calc-graph').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  drawFnRows(prefs.fns.length ? prefs.fns : ['']);
  box.querySelector('.cg-tools').onclick = (e) => {
    const z = e.target.closest('button')?.dataset.z;
    if (z === 'in') graph.zoom(1.5); else if (z === 'out') graph.zoom(1 / 1.5); else if (z === 'reset') graph.reset();
  };

  // 그래프 → PNG · 긴 글 · 마인드맵
  const title = () => fnRows().map((i) => i.value.trim()).filter(Boolean).map((s) => `y = ${s}`).join(', ');
  const ready = () => {
    if (!title()) { note('먼저 그래프로 그릴 식을 적어 주세요'); return null; }
    return graph.exportPNG();
  };
  const closeSheet = () => { sheet.hidden = true; sheet.innerHTML = ''; sheet.dataset.k = ''; };
  const openSheet = (kind, items) => {
    if (!sheet.hidden && sheet.dataset.k === kind) return closeSheet();
    sheet.dataset.k = kind; sheet.hidden = false; sheet.innerHTML = '';
    const head = document.createElement('div'); head.className = 'cg-sheet-h'; head.textContent = kind === 'writer' ? '어느 긴 글에 넣을까요?' : '어느 마인드맵에 넣을까요?';
    sheet.appendChild(head);
    items.forEach((it, i) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'cg-opt' + (it.id ? '' : ' new'); b.style.setProperty('--i', i);
      b.textContent = it.id ? (it.title || '제목 없음') : `＋ ${it.title}`;
      b.onclick = () => { closeSheet(); (kind === 'writer' ? sendToWriter : sendToMap)(it.id); };
      sheet.appendChild(b);
    });
  };
  async function sendToWriter(id) {
    const png = ready(); if (!png) return;
    const label = title();
    const imgHtml = `<img src="${png.dataUrl}" alt="${esc(label)}">`;
    try {
      if (!id) {
        const d = await createWriting(`그래프 ${label}`.slice(0, 40), `<p>${esc(label)}</p>${imgHtml}`);
        if (!d) return note('긴 글이 너무 많아요. 안 쓰는 글을 지워 주세요.');
        return note('새 긴 글에 그래프를 넣었어요', '열기', () => openWriting(d.id));
      }
      const doc = await loadWriting(id);
      if (!doc) return note('그 글을 찾지 못했어요');
      const base = chrome.runtime.getURL('writer/index.html');
      const tabs = await chrome.tabs.query({});
      const open = tabs.some((t) => (t.url || '').startsWith(base) && (t.url || '').endsWith(`#${id}`));
      if (open) {
        // 열려 있는 글 화면이 커서 자리에 넣는다 (그 화면이 자기 글을 저장하므로 겹쳐 쓰지 않게)
        const { writerInbox = [] } = await chrome.storage.local.get('writerInbox');
        const item = { doc: id, html: imgHtml, at: Date.now() };
        await chrome.storage.local.set({ writerInbox: [...writerInbox, item].slice(-6) });
        await new Promise((r) => setTimeout(r, 1200));
        const left = (await chrome.storage.local.get('writerInbox')).writerInbox || [];
        if (!left.some((x) => x.at === item.at)) return note(`"${doc.title || '제목 없음'}"에 그래프를 넣었어요`, '열기', () => openWriting(id));
        await chrome.storage.local.set({ writerInbox: left.filter((x) => x.at !== item.at) });
      }
      if ((doc.html || '').length + imgHtml.length > 3900000) return note('글이 너무 커서 그림을 더 못 넣어요');
      await saveWriting({ ...doc, html: `${doc.html || ''}${imgHtml}` });
      note(`"${doc.title || '제목 없음'}" 맨 아래에 그래프를 넣었어요${open ? ' (글 탭을 새로고침하면 보여요)' : ''}`, '열기', () => openWriting(id));
    } catch { note('그래프를 넣지 못했어요'); }
  }
  async function sendToMap(id) {
    const png = ready(); if (!png) return;
    const label = title();
    try {
      let map = id ? await loadMap(id) : await createMap(`그래프 ${label}`.slice(0, 30));
      if (!map) return note(id ? '그 마인드맵을 찾지 못했어요' : '마인드맵이 너무 많아요. 안 쓰는 걸 지워 주세요.');
      const rootNode = map.nodes.find((n) => !n.parent) || map.nodes[0];
      await inboxImage(map.id, rootNode.id, { data: png.dataUrl, w: png.w, h: png.h, title: label });
      note(`"${map.title}"에 그래프를 붙였어요`, '열기', () => openMap(map.id));
    } catch { note('그래프를 붙이지 못했어요'); }
  }
  box.querySelector('.cg-actions').onclick = async (e) => {
    const a = e.target.closest('button')?.dataset.a;
    if (!a) return;
    if (a === 'png') {
      const png = ready(); if (!png) return;
      const el = document.createElement('a');
      el.href = png.dataUrl;
      el.download = `그래프_${title().replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, '').slice(0, 30) || 'graph'}.png`;
      document.body.appendChild(el); el.click(); el.remove();
      note('그래프를 PNG로 저장했어요');
    } else if (a === 'writer') {
      const list = (await loadWritings()).slice(0, 6);
      openSheet('writer', [{ id: '', title: '새 긴 글에 넣기' }, ...list]);
    } else if (a === 'map') {
      const list = (await loadMaps()).sort((x, y) => (y.updatedAt || 0) - (x.updatedAt || 0)).slice(0, 6);
      openSheet('map', [{ id: '', title: '새 마인드맵에 넣기' }, ...list]);
    }
  };

  // ── 지난 계산 기록: 하나씩 지우기(×), 골라서 지우기, 전체 지우기, 되돌리기 ──
  let picking = false;
  const picked = new Set();
  async function saveHistory(list) { await chrome.storage.local.set({ calcHistory: list }); }
  function showUndo(removed, before) {
    note(removed === 1 ? '기록 1개를 지웠어요' : `기록 ${removed}개를 지웠어요`, '되돌리기', async () => { await saveHistory(before); drawHistory(); });
  }
  async function removeItems(keys) {
    const before = await loadHistory();
    const after = before.filter((h) => !keys.has(h.e));
    if (after.length === before.length) return;
    const rows = [...hist.querySelectorAll('.calc-h')].filter((r) => keys.has(r.dataset.e));
    rows.forEach((r) => { r.style.height = r.offsetHeight + 'px'; r.offsetHeight; r.classList.add('gone'); });
    await saveHistory(after);
    picked.clear(); picking = false;
    setTimeout(() => drawHistory(false), rows.length ? 230 : 0);
    showUndo(before.length - after.length, before);
  }
  let cur = [];
  function drawBar() {
    let bar = hist.querySelector('.calc-hbar');
    if (!cur.length) { bar?.remove(); return; }
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'calc-hbar';
      bar.onclick = (ev) => {
        const a = ev.target.closest('button')?.dataset.a;
        if (a === 'pick') setPicking(true);
        else if (a === 'cancel') setPicking(false);
        else if (a === 'all') { if (picked.size === cur.length) picked.clear(); else cur.forEach((h) => picked.add(h.e)); syncPicked(); }
        else if (a === 'del') removeItems(new Set(picked));
        else if (a === 'clear') removeItems(new Set(cur.map((h) => h.e)));
      };
      hist.prepend(bar);
    }
    if (picking) {
      bar.innerHTML = `<span class="calc-hlabel"></span>
        <button type="button" class="calc-hbtn" data-a="all">${picked.size === cur.length ? '선택 해제' : '모두 선택'}</button>
        <button type="button" class="calc-hbtn" data-a="cancel">취소</button>
        <button type="button" class="calc-hbtn danger" data-a="del" ${picked.size ? '' : 'disabled'}>삭제</button>`;
      bar.querySelector('.calc-hlabel').textContent = picked.size ? `${picked.size}개 선택` : '지울 기록을 고르세요';
    } else {
      bar.innerHTML = `<span class="calc-hlabel">지난 계산</span>
        <button type="button" class="calc-hbtn" data-a="pick">선택</button>
        <button type="button" class="calc-hbtn danger" data-a="clear">전체 지우기</button>`;
    }
  }
  function syncPicked() {
    for (const row of hist.querySelectorAll('.calc-h')) {
      const on = picked.has(row.dataset.e);
      row.classList.toggle('on', on);
      row.setAttribute('role', picking ? 'checkbox' : 'button');
      if (picking) row.setAttribute('aria-checked', String(on)); else row.removeAttribute('aria-checked');
      row.title = picking ? '눌러서 고르기' : '눌러서 결과 쓰기';
    }
    drawBar();
  }
  function setPicking(v) {
    picking = v; picked.clear();
    hist.classList.toggle('picking', v);
    syncPicked();
  }
  async function drawHistory(animate = true) {
    cur = await loadHistory();
    hist.classList.toggle('still', !animate);
    picked.clear();
    if (!cur.length) picking = false;
    hist.innerHTML = '';
    hist.classList.toggle('picking', picking);
    cur.forEach((h, i) => {
      const row = document.createElement('div');
      row.className = 'calc-h';
      row.dataset.e = h.e;
      row.style.setProperty('--i', i);
      row.tabIndex = 0;
      row.innerHTML = '<em class="calc-hck" aria-hidden="true"></em><span></span><b></b><button type="button" class="calc-hx" aria-label="이 기록 지우기" title="지우기">×</button>';
      row.querySelector('span').textContent = h.e;
      row.querySelector('b').textContent = `= ${h.v}`;
      const act = () => {
        if (picking) {
          if (picked.has(h.e)) picked.delete(h.e); else picked.add(h.e);
          syncPicked();
        } else { input.value = h.v.replace(/,/g, ''); preview(); input.focus(); }
      };
      row.onclick = (ev) => {
        if (ev.target.closest('.calc-hx')) { ev.stopPropagation(); removeItems(new Set([h.e])); return; }
        act();
      };
      row.onkeydown = (ev) => {
        if (ev.target !== row) return;
        if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); act(); }
        else if (ev.key === 'Delete' || ev.key === 'Backspace') { ev.preventDefault(); removeItems(new Set([h.e])); }
      };
      hist.appendChild(row);
    });
    syncPicked();
  }
  showMode();
  preview();
  drawHistory();
}

export default {
  id: 'calc',
  name: '계산기',
  icon: '🧮',
  enabled: true,
  alwaysVisible: false,
  panelView(container) { box = container; render(); },
  handlers: {}
};
