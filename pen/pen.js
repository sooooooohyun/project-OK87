// 펜툴 — 일러스트레이터식 베지어 그리기 + SVG 내보내기.
// 펜(P): 클릭 = 꺾인 앵커, 드래그 = 곡선 핸들, 첫 앵커 클릭 = 닫기, Enter/Esc = 열린 채로 끝.
// 직접 선택(A, 또는 펜에서 Ctrl 누른 채): 앵커·핸들·패스 끌기, Alt+핸들 = 꺾기, Alt+앵커 클릭 = 곡선↔직선.
// 모든 좌표는 아트보드(viewBox) 좌표. 데이터는 chrome.storage.local 'penDoc' 하나에 저장한다.
import '../ui/theme.js';
import { icon } from '../ui/icons.js';

const $ = (id) => document.getElementById(id);
const NS = 'http://www.w3.org/2000/svg';
const KEY = 'penDoc';
const MAX_PATHS = 300;
const MAX_NODES = 2000;

const cv = $('cv'), art = $('art'), ui = $('ui'), board = $('board');
let doc = { title: '새 드로잉', w: 800, h: 600, paths: [] };
let style = { stroke: '#3b5287', fill: '#a3b3d2', sw: 3, join: 'round' };
let tool = 'pen';
let sel = { p: -1, n: -1 };
let drawing = -1;      // 지금 그리는 패스 번호
let drag = null;       // 끌기 상태
let hover = null;      // 펜 미리보기용 커서 위치
let ctrlHeld = false;
let bornKey = '';      // 방금 생긴 앵커 (튀어나오는 모션)
const undoStack = [], redoStack = [];

// ---------- 기하 ----------
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const mirror = (c, h) => ({ x: 2 * c.x - h.x, y: 2 * c.y - h.y });
const r2 = (v) => Math.round(v * 100) / 100;
const scale = () => { const m = cv.getScreenCTM(); return m ? 1 / m.a : 1; }; // 화면 1px = 몇 아트보드 단위
function pt(e) {
  const p = cv.createSVGPoint(); p.x = e.clientX; p.y = e.clientY;
  const q = p.matrixTransform(cv.getScreenCTM().inverse());
  return { x: q.x, y: q.y };
}
function pathD(path) {
  const n = path.nodes; if (!n.length) return '';
  const seg = (a, b) => `C${r2((a.o || a).x)} ${r2((a.o || a).y)} ${r2((b.i || b).x)} ${r2((b.i || b).y)} ${r2(b.x)} ${r2(b.y)}`;
  let d = `M${r2(n[0].x)} ${r2(n[0].y)}`;
  for (let k = 1; k < n.length; k++) d += seg(n[k - 1], n[k]);
  if (path.closed && n.length > 1) d += seg(n[n.length - 1], n[0]) + 'Z';
  return d;
}

// ---------- 저장 · 되돌리기 ----------
const snap = () => JSON.stringify(doc.paths);
function checkpoint() { undoStack.push(snap()); if (undoStack.length > 100) undoStack.shift(); redoStack.length = 0; syncUndo(); }
function restore(from, to) {
  if (!from.length) return;
  to.push(snap()); doc.paths = JSON.parse(from.pop());
  drawing = -1; sel = { p: -1, n: -1 }; save(); render(); syncUndo();
}
function syncUndo() { $('b-undo').disabled = !undoStack.length; $('b-redo').disabled = !redoStack.length; }
let saveT = 0;
function save() {
  $('saved').textContent = '저장 중…';
  clearTimeout(saveT);
  saveT = setTimeout(async () => {
    doc.title = $('title').value.trim() || '새 드로잉';
    try { await chrome.storage.local.set({ [KEY]: { ...doc, style } }); $('saved').textContent = '저장됨'; } catch { $('saved').textContent = '저장 실패'; }
  }, 350);
}
async function load() {
  try {
    const { [KEY]: d } = await chrome.storage.local.get(KEY);
    if (d && Array.isArray(d.paths)) {
      doc = { title: String(d.title || '새 드로잉').slice(0, 80), w: +d.w || 800, h: +d.h || 600, paths: d.paths.slice(0, MAX_PATHS) };
      if (d.style) style = { ...style, ...d.style };
    }
  } catch { /* 저장소 없으면 빈 판 */ }
}

// ---------- 그리기 ----------
function el(tag, attrs, parent) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  parent.appendChild(e); return e;
}
function fit() {
  const mx = 250, my = 70; // 도구 막대·속성 창에 가리지 않게 양옆 여백
  cv.setAttribute('viewBox', `${-mx} ${-my} ${doc.w + mx * 2} ${doc.h + my * 2}`);
  board.setAttribute('width', doc.w); board.setAttribute('height', doc.h);
}
function render() {
  art.textContent = '';
  doc.paths.forEach((p, idx) => {
    el('path', { d: pathD(p), fill: p.fill || 'none', stroke: p.sw > 0 ? p.stroke : 'none', 'stroke-width': p.sw,
      'stroke-linejoin': p.join || 'round', 'stroke-linecap': 'round', 'data-p': idx }, art);
  });
  ui.textContent = '';
  const s = scale();
  const cur = drawing >= 0 ? drawing : sel.p;
  const path = doc.paths[cur];
  if (path) {
    el('path', { class: 'outline', d: pathD(path) }, ui);
    const last = path.nodes[path.nodes.length - 1];
    if (drawing >= 0 && hover && !drag && last) {
      const o = last.o || last;
      el('path', { class: 'rubber', d: `M${last.x} ${last.y}C${o.x} ${o.y} ${hover.x} ${hover.y} ${hover.x} ${hover.y}` }, ui);
    }
    // 핸들은 선택한 앵커와 그 이웃만 (그리는 중이면 마지막 앵커)
    const focus = drawing >= 0 ? path.nodes.length - 1 : sel.n;
    const show = new Set();
    if (focus >= 0) {
      const L = path.nodes.length;
      show.add(focus);
      if (focus > 0 || path.closed) show.add((focus - 1 + L) % L);
      if (focus < L - 1 || path.closed) show.add((focus + 1) % L);
    }
    for (const k of show) {
      const n = path.nodes[k];
      for (const w of ['i', 'o']) {
        if (!n[w] || dist(n, n[w]) < 0.01) continue;
        el('line', { class: 'hline', x1: n.x, y1: n.y, x2: n[w].x, y2: n[w].y }, ui);
        el('circle', { class: 'handle', cx: n[w].x, cy: n[w].y, r: 4.2 * s, 'data-k': 'h', 'data-p': cur, 'data-n': k, 'data-w': w }, ui);
      }
    }
    const a = 7 * s;
    path.nodes.forEach((n, k) => {
      const closing = drawing >= 0 && k === 0 && path.nodes.length > 1 && hover && dist(hover, n) < 9 * s;
      const r = el('rect', { class: `anchor${k === focus ? ' on' : ''}${k === 0 && drawing >= 0 ? ' first' : ''}${closing ? ' closing' : ''}`,
        x: n.x - a / 2, y: n.y - a / 2, width: a, height: a, 'data-k': 'a', 'data-p': cur, 'data-n': k }, ui);
      if (bornKey === `${cur}:${k}`) r.classList.add('born');
    });
    cv.classList.toggle('close-hit', !!ui.querySelector('.closing'));
  } else cv.classList.remove('close-hit');
  bornKey = '';
  info(); hint();
}
function info() {
  const p = doc.paths[sel.p];
  const total = doc.paths.reduce((t, x) => t + x.nodes.length, 0);
  $('sel-info').innerHTML = p
    ? `패스 ${sel.p + 1} · 앵커 ${p.nodes.length}개 · ${p.closed ? '닫힘' : '열림'}${sel.n >= 0 ? `<br>앵커 ${sel.n + 1} · ${p.nodes[sel.n].i || p.nodes[sel.n].o ? '곡선' : '직선'}` : ''}`
    : `패스 ${doc.paths.length}개 · 앵커 ${total}개`;
}
let lastHint = '';
function hint() {
  const t = effTool();
  let h;
  if (t === 'pen' && drawing >= 0) h = '<span><b>첫 점 클릭</b> 닫기</span><span><kbd>Enter</kbd> 열린 채로 끝</span><span><kbd>Ctrl</kbd> 누른 채 핸들 고치기</span><span><kbd>Backspace</kbd> 마지막 점 빼기</span>';
  else if (t === 'pen') h = '<span><b>클릭</b> 직선 점</span><span><b>끌기</b> 곡선 핸들</span><span><kbd>A</kbd> 선택 도구</span>';
  else h = '<span><b>앵커·핸들 끌기</b> 모양 고치기</span><span><kbd>Alt</kbd>+핸들 꺾기</span><span><kbd>Alt</kbd>+앵커 클릭 곡선↔직선</span><span><kbd>Del</kbd> 지우기</span>';
  if (h === lastHint) return;
  lastHint = h; const box = $('hint'); box.innerHTML = h;
  box.classList.remove('flash'); void box.offsetWidth; box.classList.add('flash');
}
function toast(msg) {
  let t = $('toast'); if (!t) { t = document.createElement('div'); t.id = 'toast'; $('stage').appendChild(t); }
  t.textContent = msg; t.classList.add('show'); clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove('show'), 1600);
}

// ---------- 도구 ----------
const effTool = () => (tool === 'pen' && ctrlHeld ? 'select' : tool);
function setTool(t) {
  if (t !== 'pen') finishDrawing();
  tool = t;
  document.querySelectorAll('.tool').forEach((b) => b.classList.toggle('on', b.dataset.tool === t));
  syncCursor(); render();
}
function syncCursor() { const t = effTool(); cv.classList.toggle('pen', t === 'pen'); cv.classList.toggle('select', t === 'select'); }
function finishDrawing() {
  if (drawing < 0) return;
  const p = doc.paths[drawing];
  if (p && p.nodes.length < 2) { doc.paths.splice(drawing, 1); sel = { p: -1, n: -1 }; } else sel = { p: drawing, n: -1 };
  drawing = -1; hover = null; save(); render();
}
function newPath() {
  return { nodes: [], closed: false, stroke: style.stroke, fill: style.fill, sw: style.sw, join: style.join };
}
const nodeCount = () => doc.paths.reduce((t, x) => t + x.nodes.length, 0);

// ---------- 포인터 ----------
cv.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  if (document.activeElement?.matches('input')) document.activeElement.blur(); // 키 단축키가 다시 먹게
  cv.setPointerCapture(e.pointerId);
  const p = pt(e), s = scale(), t = e.target, k = t.dataset?.k;
  if (effTool() === 'pen') {
    if (nodeCount() >= MAX_NODES) { toast('앵커가 너무 많습니다.'); return; }
    if (drawing >= 0) {
      const path = doc.paths[drawing], first = path.nodes[0];
      checkpoint();
      if (path.nodes.length >= 2 && dist(p, first) < 9 * s) {
        path.closed = true; sel = { p: drawing, n: 0 };
        drag = { type: 'pull', p: drawing, n: 0, cp: true, moved: true };
        drawing = -1; hover = null; render(); return;
      }
      path.nodes.push({ x: p.x, y: p.y, i: null, o: null });
      bornKey = `${drawing}:${path.nodes.length - 1}`;
      sel = { p: drawing, n: path.nodes.length - 1 };
      drag = { type: 'pull', p: drawing, n: path.nodes.length - 1, cp: true, moved: true };
    } else {
      if (doc.paths.length >= MAX_PATHS) { toast('패스가 너무 많습니다.'); return; }
      checkpoint();
      const path = newPath(); path.nodes.push({ x: p.x, y: p.y, i: null, o: null });
      doc.paths.push(path); drawing = doc.paths.length - 1; sel = { p: drawing, n: 0 };
      bornKey = `${drawing}:0`;
      drag = { type: 'pull', p: drawing, n: 0, cp: true, moved: true };
    }
    render(); return;
  }
  // 선택 도구
  if (k === 'a') {
    const pi = +t.dataset.p, ni = +t.dataset.n, n = doc.paths[pi].nodes[ni];
    sel = { p: pi, n: ni };
    checkpoint();
    if (e.altKey) { toggleSmooth(doc.paths[pi], ni); save(); render(); drag = null; return; }
    drag = { type: 'anchor', start: p, orig: JSON.parse(JSON.stringify(n)), cp: true, moved: false };
  } else if (k === 'h') {
    sel = { p: +t.dataset.p, n: +t.dataset.n };
    checkpoint();
    drag = { type: 'handle', w: t.dataset.w, cp: true, moved: false };
  } else if (t.closest('#art') && t.dataset.p != null) {
    const pi = +t.dataset.p;
    sel = { p: pi, n: -1 };
    checkpoint();
    drag = { type: 'move', start: p, orig: JSON.parse(JSON.stringify(doc.paths[pi].nodes)), cp: true, moved: false };
  } else {
    sel = { p: -1, n: -1 }; drag = null;
  }
  syncInspector(); render();
});

cv.addEventListener('pointermove', (e) => {
  const p = pt(e);
  if (!drag) { if (drawing >= 0) { hover = p; render(); } return; }
  const path = doc.paths[drag.type === 'pull' ? drag.p : sel.p]; if (!path) return;
  if (drag.type === 'pull') {
    const n = path.nodes[drag.n];
    if (dist(p, n) < 2 * scale() && !drag.moved2) return;
    drag.moved = drag.moved2 = true;
    n.o = { x: p.x, y: p.y }; n.i = mirror(n, p); n.c = false;
    if (e.altKey && n === path.nodes[0] && path.closed) n.c = true;
  } else if (drag.type === 'anchor') {
    const n = path.nodes[sel.n], o = drag.orig;
    const dx = p.x - drag.start.x, dy = p.y - drag.start.y;
    n.x = o.x + dx; n.y = o.y + dy;
    n.i = o.i && { x: o.i.x + dx, y: o.i.y + dy };
    n.o = o.o && { x: o.o.x + dx, y: o.o.y + dy };
    drag.moved = true;
  } else if (drag.type === 'handle') {
    const n = path.nodes[sel.n], w = drag.w, other = w === 'i' ? 'o' : 'i';
    n[w] = { x: p.x, y: p.y };
    if (e.altKey) n.c = true; // Alt = 핸들 꺾기 (반대쪽은 그대로)
    else if (!n.c && n[other]) { // 곡선 앵커: 반대 핸들은 길이 유지, 방향만 따라옴
      const len = dist(n, n[other]), d = dist(n, p) || 1;
      n[other] = { x: n.x - (p.x - n.x) / d * len, y: n.y - (p.y - n.y) / d * len };
    }
    drag.moved = true;
  } else if (drag.type === 'move') {
    const dx = p.x - drag.start.x, dy = p.y - drag.start.y;
    path.nodes = drag.orig.map((o) => ({ ...o, x: o.x + dx, y: o.y + dy,
      i: o.i && { x: o.i.x + dx, y: o.i.y + dy }, o: o.o && { x: o.o.x + dx, y: o.o.y + dy } }));
    drag.moved = true;
  }
  render();
});

const endDrag = () => {
  if (!drag) return;
  if (drag.cp && !drag.moved) { undoStack.pop(); syncUndo(); } else save();
  drag = null; render();
};
cv.addEventListener('pointerup', endDrag);
cv.addEventListener('pointercancel', endDrag);
cv.addEventListener('pointerleave', () => { if (!drag && hover) { hover = null; render(); } });

// 곡선 ↔ 직선 (Alt+앵커 클릭)
function toggleSmooth(path, k) {
  const n = path.nodes[k];
  if (n.i || n.o) { n.i = null; n.o = null; n.c = false; return; }
  const L = path.nodes.length;
  const prev = k > 0 ? path.nodes[k - 1] : path.closed ? path.nodes[L - 1] : null;
  const next = k < L - 1 ? path.nodes[k + 1] : path.closed ? path.nodes[0] : null;
  const a = prev || n, b = next || n;
  let tx = b.x - a.x, ty = b.y - a.y; const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
  const li = prev ? dist(prev, n) / 3 : 40, lo = next ? dist(next, n) / 3 : 40;
  n.i = { x: n.x - tx * li, y: n.y - ty * li };
  n.o = { x: n.x + tx * lo, y: n.y + ty * lo };
  n.c = false;
}

// ---------- 키보드 ----------
addEventListener('keydown', (e) => {
  if (e.key === 'Control' || e.key === 'Meta') { if (!ctrlHeld) { ctrlHeld = true; syncCursor(); render(); } return; }
  if (e.target.closest('input')) return;
  const mod = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
  if (mod && key === 'z') { e.preventDefault(); e.shiftKey ? restore(redoStack, undoStack) : restore(undoStack, redoStack); return; }
  if (mod && key === 'y') { e.preventDefault(); restore(redoStack, undoStack); return; }
  if (mod && key === 's') { e.preventDefault(); exportSvg(); return; }
  if (mod) return;
  if (key === 'p') setTool('pen');
  else if (key === 'a' || key === 'v') setTool('select');
  else if (e.key === 'Enter' || e.key === 'Escape') { if (drawing >= 0) finishDrawing(); else { sel = { p: -1, n: -1 }; render(); } }
  else if (e.key === 'Backspace' || e.key === 'Delete') {
    e.preventDefault();
    if (drawing >= 0) {
      checkpoint(); const p = doc.paths[drawing]; p.nodes.pop();
      if (!p.nodes.length) { doc.paths.splice(drawing, 1); drawing = -1; sel = { p: -1, n: -1 }; }
      save(); render(); return;
    }
    const p = doc.paths[sel.p]; if (!p) return;
    checkpoint();
    if (sel.n >= 0 && p.nodes.length > 2) { p.nodes.splice(sel.n, 1); sel.n = -1; }
    else { doc.paths.splice(sel.p, 1); sel = { p: -1, n: -1 }; }
    save(); render();
  }
});
addEventListener('keyup', (e) => { if (e.key === 'Control' || e.key === 'Meta') { ctrlHeld = false; syncCursor(); render(); } });
addEventListener('blur', () => { ctrlHeld = false; syncCursor(); });

// ---------- 속성 창 ----------
function syncInspector() {
  const p = doc.paths[sel.p] || style;
  $('i-stroke').value = p.stroke; $('i-sw').value = p.sw; $('o-sw').textContent = p.sw;
  if (p.fill) $('i-fill').value = p.fill;
  $('i-nofill').classList.toggle('on', !p.fill);
  $('i-fill').parentElement.classList.toggle('none', !p.fill);
  $('i-fill').parentElement.querySelector('span').style.background = p.fill || '';
  $('i-stroke').parentElement.querySelector('span').style.background = p.stroke;
  document.querySelectorAll('#i-join button').forEach((b) => b.classList.toggle('on', b.dataset.v === (p.join || 'round')));
}
let styleCp = false; // 슬라이더 끌기 한 번 = 되돌리기 한 번
function applyStyle(patch, live) {
  Object.assign(style, patch);
  const p = doc.paths[sel.p];
  if (p) { if (!styleCp) { checkpoint(); styleCp = true; } Object.assign(p, patch); }
  if (!live) styleCp = false;
  syncInspector(); save(); render();
}
$('i-stroke').addEventListener('input', (e) => applyStyle({ stroke: e.target.value }, true));
$('i-stroke').addEventListener('change', () => { styleCp = false; });
$('i-fill').addEventListener('input', (e) => applyStyle({ fill: e.target.value }, true));
$('i-fill').addEventListener('change', () => { styleCp = false; });
$('i-sw').addEventListener('input', (e) => applyStyle({ sw: +e.target.value }, true));
$('i-sw').addEventListener('change', () => { styleCp = false; });
$('i-nofill').onclick = () => { const p = doc.paths[sel.p] || style; applyStyle({ fill: p.fill ? null : $('i-fill').value }); };
document.querySelectorAll('#i-join button').forEach((b) => { b.onclick = () => applyStyle({ join: b.dataset.v }); });

// ---------- SVG 내보내기 ----------
const xmlEsc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function buildSvg() {
  const body = doc.paths.filter((p) => p.nodes.length > 1).map((p) =>
    `  <path d="${pathD(p)}" fill="${p.fill || 'none'}" stroke="${p.sw > 0 ? p.stroke : 'none'}" stroke-width="${p.sw}" stroke-linejoin="${p.join || 'round'}" stroke-linecap="round"/>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${doc.w}" height="${doc.h}" viewBox="0 0 ${doc.w} ${doc.h}">\n  <title>${xmlEsc($('title').value || '드로잉')}</title>\n${body}\n</svg>\n`;
}
function exportSvg() {
  finishDrawing();
  if (!doc.paths.some((p) => p.nodes.length > 1)) { toast('그린 것이 없습니다.'); return; }
  const url = URL.createObjectURL(new Blob([buildSvg()], { type: 'image/svg+xml' }));
  const a = document.createElement('a');
  a.href = url; a.download = `${($('title').value.trim() || '드로잉').replace(/[\\/:*?"<>|]/g, '_')}.svg`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  toast('SVG 파일로 저장했습니다.');
}
async function copySvg() {
  finishDrawing();
  try { await navigator.clipboard.writeText(buildSvg()); toast('SVG 코드를 복사했습니다.'); } catch { toast('복사하지 못했습니다.'); }
}

// ---------- 시작 ----------
async function init() {
  $('logo').innerHTML = icon('pen', 18, 1.8);
  $('b-undo').innerHTML = icon('undo', 16);
  $('b-redo').innerHTML = icon('redo', 16);
  $('b-clear').innerHTML = `${icon('trash', 15)}지우기`;
  $('b-copy').innerHTML = `${icon('copy', 15)}코드 복사`;
  $('b-export').innerHTML = `${icon('download', 15)}SVG 저장`;
  document.querySelector('[data-tool="pen"]').innerHTML = icon('pen', 20, 1.8);
  document.querySelector('[data-tool="select"]').innerHTML = icon('cursor', 20, 1.8);
  document.querySelectorAll('.tool').forEach((b) => { b.onclick = () => setTool(b.dataset.tool); });
  $('b-undo').onclick = () => restore(undoStack, redoStack);
  $('b-redo').onclick = () => restore(redoStack, undoStack);
  $('b-clear').onclick = () => { if (!doc.paths.length) return; checkpoint(); doc.paths = []; drawing = -1; sel = { p: -1, n: -1 }; save(); render(); toast('지웠습니다. Ctrl+Z로 되돌릴 수 있습니다.'); };
  $('b-copy').onclick = copySvg;
  $('b-export').onclick = exportSvg;
  $('title').addEventListener('input', save);
  await load();
  $('title').value = doc.title;
  fit(); syncInspector(); setTool('pen'); syncUndo();
  $('saved').textContent = doc.paths.length ? '불러옴' : '';
  addEventListener('resize', () => render());
}
init();
