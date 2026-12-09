// 마인드맵 화면 (새 탭). 가운데 주제에서 가지를 뻗고, 가지마다 메모 · 스크린샷 · 그림을 붙인다.
//  - 가지 고르기: 누르기 / 옮기기: 끌기(딸린 가지도 같이, Alt = 혼자만) / 글 고치기: 두 번 누르기 · F2 · 그냥 타자
//  - Tab = 아래 가지, Enter = 옆 가지, Delete = 지우기, 방향키 = 가지 사이 이동, Ctrl+Z / Ctrl+Shift+Z
//  - 가지 옆 ⊕ 를 누르면 가지 추가, 끌어서 다른 가지에 놓으면 그 가지를 이 가지 밑으로 잇는다(빈 곳에 놓으면 거기에 새 가지)
//  - 판: 빈 곳 끌기 = 이동, 휠 = 이동, Ctrl+휠 = 확대/축소, F = 전체 보기
//  - 그림: 가지에 끌어다 놓기 · Ctrl+V · 파일 / 스크린샷: 고른 탭에서 찍고 돌아온다
import '../ui/theme.js';
import { icon } from '../ui/icons.js';
import { loadMap, saveMap, loadMaps, createMap, putMapImg, loadMapImgs, removeMapImgs, takeInbox, openMap } from '../modules/mindmap/store.js';
import { loadMemos, loadMemoImgs, shotsOf } from '../modules/memo/store.js';
import { loadWriting } from '../modules/writing/store.js';
import { dragHasImage, imagesFromDrop, imagesFromPaste, ingestImage, downloadAs } from '../modules/memo/image.js';
import { MINDMAP_NODE_MAX, MINDMAP_TEXT_MAX, MINDMAP_NOTE_MAX, MINDMAP_NODE_IMG_MAX } from '../config/defaults.js';
import { esc, hostOf } from '../modules/ui.js';

const $ = (id) => document.getElementById(id);
const rid = () => crypto.randomUUID().replace(/-/g, '').slice(0, 8);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

const stage = $('stage');
const world = $('world');
const nodesEl = $('nodes');
const svg = $('edges');
const ftools = $('ftools');
const side = $('side');

let map = null;
let byId = new Map();
let sel = '';            // 고른 가지 id
let editing = '';        // 글 고치는 중인 가지 id
let sideOpen = false;
const view = { x: 0, y: 0, z: 1 };
const sizes = new Map(); // 가지 id → { w, h } (화면에서 잰 크기, 확대 전)
const imgs = new Map();  // 그림 키 → dataURL
let memos = [];          // 붙일 수 있는 메모 (붙인 메모 보여 줄 때도 씀)
const undoStack = [];
const redoStack = [];
let myTab = null;

// ── 시작 ──
init();
async function init() {
  // 위 막대 아이콘
  $('b-maps').innerHTML = icon('mindmap', 18, 1.8);
  $('b-undo').innerHTML = icon('undo', 16);
  $('b-redo').innerHTML = icon('redo', 16);
  $('b-tidy').innerHTML = `${icon('tidy', 16)}<span>정리</span>`;
  $('b-outline').innerHTML = `${icon('outline', 16)}<span>개요 복사</span>`;
  $('z-out').innerHTML = icon('minus', 15);
  $('z-in').innerHTML = icon('plus', 15);
  $('z-fit').innerHTML = icon('fit', 15);
  $('keys').innerHTML = '<span><kbd>Tab</kbd> 아래 가지</span><span><kbd>Enter</kbd> 옆 가지</span><span><kbd>두 번 클릭</kbd> 글 고치기</span><span><kbd>Ctrl</kbd>+휠 확대</span>';
  myTab = await chrome.tabs.getCurrent().catch(() => null);

  let id = decodeURIComponent(location.hash.slice(1));
  map = id ? await loadMap(id) : null;
  if (!map) {
    const list = await loadMaps();
    map = list.length ? await loadMap(list.sort((a, b) => b.updatedAt - a.updatedAt)[0].id) : await createMap('새 마인드맵');
    if (map) history.replaceState(null, '', `#${map.id}`);
  }
  if (!map) { document.body.innerHTML = '<p class="fatal">마인드맵을 열지 못했어요.</p>'; return; }
  if (!map.nodes.some((n) => !n.parent)) map.nodes.unshift({ id: 'root', parent: '', text: map.title, x: 0, y: 0 });
  index();
  $('title').value = map.title;
  document.title = `${map.title} · 마인드맵`;
  memos = await loadMemos();
  await loadImgs(map.nodes.flatMap((n) => (n.imgs || []).map((x) => x.key)));
  renderAll();
  if (map.view) Object.assign(view, map.view); else fit(false);
  applyView();
  sel = rootOf().id;
  renderSel();
  await pullInbox();
  sweepImages();
  wire();
}

function index() { byId = new Map(map.nodes.map((n) => [n.id, n])); }
const rootOf = () => map.nodes.find((n) => !n.parent);
const kids = (id) => map.nodes.filter((n) => n.parent === id);
const depthOf = (n) => { let d = 0; for (let p = n; p?.parent; p = byId.get(p.parent)) d++; return d; };
const branchOf = (n) => { let p = n; while (p?.parent && byId.get(p.parent)?.parent) p = byId.get(p.parent); return p; };
// 가지 쪽: 1 = 가운데 오른쪽, -1 = 왼쪽
const sideOf = (n) => { const r = rootOf(); const b = branchOf(n); return !n.parent ? 1 : (b.x >= r.x ? 1 : -1); };
function subtree(id) {
  const out = [id];
  for (let i = 0; i < out.length; i++) for (const k of kids(out[i])) out.push(k.id);
  return out;
}
// 가지 색: 가운데에서 갈라진 큰 가지마다 남색 단계 하나씩
function branchIdx(n) {
  const b = branchOf(n);
  if (!b?.parent) return -1;
  return kids(rootOf().id).indexOf(b) % 6;
}

// ── 그리기 ──
function renderAll() {
  renderNodes();
  measure();
  renderEdges();
}

function nodeHTML(n) {
  const d = depthOf(n);
  const ims = n.imgs || [];
  const linked = (n.memos || []).filter((id) => memos.some((m) => m.id === id));
  const thumb = ims[0];
  const badges = [
    n.note ? `<span class="nb" title="메모 있음">${icon('memo', 12)}</span>` : '',
    linked.length ? `<span class="nb" title="붙인 메모 ${linked.length}개">${icon('link', 12)}${linked.length}</span>` : '',
    ims.length > 1 ? `<span class="nb" title="그림 ${ims.length}장">${icon('image', 12)}${ims.length}</span>` : ''
  ].join('');
  return `${thumb ? `<img class="n-img" data-k="${esc(thumb.key)}" alt="" draggable="false" style="aspect-ratio:${Math.max(0.5, Math.min(2.4, thumb.w / Math.max(1, thumb.h)))}">` : ''}
    <div class="n-text">${esc(n.text) || '<span class="ph">빈 가지</span>'}</div>
    ${badges ? `<div class="n-badges">${badges}</div>` : ''}
    <button type="button" class="n-add r" tabindex="-1" title="가지 추가 (끌어서 다른 가지에 놓으면 잇기)">${icon('plus', 12, 2.6)}</button>
    ${d === 0 ? `<button type="button" class="n-add l" tabindex="-1" title="왼쪽에 가지 추가">${icon('plus', 12, 2.6)}</button>` : ''}`;
}

function renderNodes() {
  const seen = new Set();
  for (const n of map.nodes) {
    seen.add(n.id);
    let el = nodesEl.querySelector(`.node[data-id="${n.id}"]`);
    const sig = JSON.stringify([n.text, n.note ? 1 : 0, n.memos, (n.imgs || []).map((x) => x.key), depthOf(n), memos.length]);
    if (!el) {
      el = document.createElement('div');
      el.className = 'node born';
      el.dataset.id = n.id;
      nodesEl.appendChild(el);
      setTimeout(() => el.classList.remove('born'), 420);
    }
    if (el.dataset.sig !== sig && editing !== n.id) {
      el.dataset.sig = sig;
      el.innerHTML = nodeHTML(n);
      const im = el.querySelector('.n-img');
      if (im && imgs.has(im.dataset.k)) im.src = imgs.get(im.dataset.k);
    }
    const d = depthOf(n);
    el.classList.toggle('root', d === 0);
    el.classList.toggle('d1', d === 1);
    el.classList.toggle('dn', d > 1);
    el.classList.toggle('left', d > 0 && sideOf(n) < 0);
    el.classList.toggle('sel', sel === n.id);
    el.style.setProperty('--b', `var(--br-${Math.max(0, branchIdx(n))})`);
    place(el, n);
  }
  for (const el of [...nodesEl.children]) if (!seen.has(el.dataset.id)) el.remove();
}
const place = (el, n) => { el.style.left = `${n.x}px`; el.style.top = `${n.y}px`; };

function measure() {
  for (const el of nodesEl.children) sizes.set(el.dataset.id, { w: el.offsetWidth, h: el.offsetHeight });
}
const sz = (id) => sizes.get(id) || { w: 120, h: 40 };

function edgePath(p, c) {
  const ps = sz(p.id), cs = sz(c.id);
  const dir = c.x >= p.x ? 1 : -1;
  const x1 = p.x + dir * ps.w / 2, y1 = p.y;
  const x2 = c.x - dir * cs.w / 2, y2 = c.y;
  const mx = (x2 - x1) * 0.5;
  return `M${x1},${y1} C${x1 + mx},${y1} ${x2 - mx},${y2} ${x2},${y2}`;
}
function renderEdges(extra = '') {
  let out = '';
  for (const n of map.nodes) {
    if (!n.parent) continue;
    const p = byId.get(n.parent);
    if (!p) continue;
    const d = depthOf(n);
    out += `<path d="${edgePath(p, n)}" class="e${d === 1 ? ' e1' : ''}" style="--b:var(--br-${Math.max(0, branchIdx(n))})"/>`;
  }
  svg.innerHTML = out + extra;
}

function applyView() {
  world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.z})`;
  stage.style.setProperty('--z', view.z);
  stage.style.backgroundPosition = `${view.x}px ${view.y}px`;
  stage.style.backgroundSize = `${22 * view.z}px ${22 * view.z}px`;
  $('z-val').textContent = `${Math.round(view.z * 100)}%`;
  positionTools();
  saveViewSoon();
}

function renderSel() {
  for (const el of nodesEl.children) el.classList.toggle('sel', el.dataset.id === sel);
  positionTools();
  if (sideOpen) renderSide();
}

// ── 고른 가지 위 도구 막대 ──
function positionTools() {
  const el = sel && !editing && nodesEl.querySelector(`.node[data-id="${sel}"]`);
  if (!el || dragging) { ftools.hidden = true; return; }
  const n = byId.get(sel);
  if (ftools.dataset.for !== sel) {
    ftools.dataset.for = sel;
    ftools.innerHTML = `
      <button type="button" data-a="child" title="아래 가지 (Tab)">${icon('child', 16)}</button>
      ${n.parent ? `<button type="button" data-a="sibling" title="옆 가지 (Enter)">${icon('sibling', 16)}</button>` : ''}
      <i class="sep"></i>
      <button type="button" data-a="focus" title="크게 보기 (한 번 누르기)">${icon('eye', 16)}</button>
      <button type="button" data-a="note" title="메모 · 자세히">${icon('memo', 16)}<span>메모</span></button>
      <button type="button" data-a="link" title="메모장의 메모 붙이기">${icon('link', 16)}</button>
      <button type="button" data-a="shot" title="스크린샷 붙이기">${icon('camera', 16)}</button>
      <button type="button" data-a="image" title="그림 파일 넣기 (끌어다 놓기 · Ctrl+V도 돼요)">${icon('image', 16)}</button>
      ${n.parent ? `<i class="sep"></i><button type="button" data-a="del" class="danger" title="지우기 (Delete)">${icon('trash', 16)}</button>` : ''}`;
    ftools.classList.remove('in');
    void ftools.offsetWidth;
    ftools.classList.add('in');
    for (const b of ftools.querySelectorAll('[data-a]')) b.onclick = () => toolAction(b.dataset.a, b);
  }
  ftools.hidden = false;
  const r = el.getBoundingClientRect();
  const w = ftools.offsetWidth;
  const sideW = sideOpen ? side.offsetWidth : 0;
  const left = Math.max(8, Math.min(innerWidth - sideW - w - 8, r.left + r.width / 2 - w / 2));
  const top = r.top - ftools.offsetHeight - 12 < 60 ? r.bottom + 12 : r.top - ftools.offsetHeight - 12;
  ftools.style.left = `${left}px`;
  ftools.style.top = `${top}px`;
}

function toolAction(a, btn) {
  const n = byId.get(sel);
  if (!n) return;
  if (a === 'child') addNode(n.id, { edit: true });
  else if (a === 'sibling') addNode(n.parent || n.id, { edit: true, after: n.id });
  else if (a === 'note') { openSide(true); }
  else if (a === 'focus') focusView(n.id);
  else if (a === 'link') memoPicker();
  else if (a === 'shot') shotPicker(btn);
  else if (a === 'image') { $('file').dataset.node = n.id; $('file').click(); }
  else if (a === 'del') removeNode(n.id);
}

// ── 바꾸기 (되돌리기 기록 + 저장) ──
function snapshot() {
  undoStack.push(JSON.stringify(map.nodes));
  if (undoStack.length > 80) undoStack.shift();
  redoStack.length = 0;
  syncUndo();
}
function syncUndo() { $('b-undo').disabled = !undoStack.length; $('b-redo').disabled = !redoStack.length; }
function restore(from, to) {
  if (!from.length) return;
  to.push(JSON.stringify(map.nodes));
  map.nodes = JSON.parse(from.pop());
  index();
  if (!byId.has(sel)) sel = rootOf().id;
  renderAll(); renderSel(); syncUndo(); changed();
}

let saveT = 0;
function changed() {
  const r = rootOf();
  if (r && r.text !== map.title) { map.title = r.text || '제목 없음'; if (document.activeElement !== $('title')) $('title').value = map.title; document.title = `${map.title} · 마인드맵`; }
  $('saved').textContent = '저장 중…';
  $('saved').className = 'busy';
  clearTimeout(saveT);
  saveT = setTimeout(async () => {
    map.view = { ...view };
    await saveMap(map);
    $('saved').textContent = '저장됨';
    $('saved').className = '';
  }, 400);
}
let viewT = 0;
function saveViewSoon() {
  if (!map) return;
  clearTimeout(viewT);
  viewT = setTimeout(() => { map.view = { ...view }; chrome.storage.local.set({ [`mindmap:${map.id}`]: map }); }, 800);
}

// ── 가지 더하기 / 지우기 / 잇기 ──
function addNode(parentId, { edit = false, after = '', at = null, text = '', side: forceSide = 0 } = {}) {
  if (map.nodes.length >= MINDMAP_NODE_MAX) { toast(`가지는 ${MINDMAP_NODE_MAX}개까지 만들 수 있어요.`); return null; }
  const p = byId.get(parentId);
  if (!p) return null;
  snapshot();
  const n = { id: rid(), parent: p.id, text: String(text).slice(0, MINDMAP_TEXT_MAX), x: 0, y: 0 };
  if (at) { n.x = at.x; n.y = at.y; } else {
    let dir;
    if (forceSide) dir = forceSide;
    else if (!p.parent) {
      const k = kids(p.id);
      dir = k.filter((c) => c.x >= p.x).length <= k.filter((c) => c.x < p.x).length ? 1 : -1;
    } else dir = sideOf(p);
    const sibs = kids(p.id).filter((c) => (c.x >= p.x ? 1 : -1) === dir);
    const ps = sz(p.id);
    n.x = p.x + dir * (ps.w / 2 + 70 + 60);
    if (after && byId.get(after)) {
      const a = byId.get(after);
      n.x = a.x;
      n.y = a.y + sz(a.id).h / 2 + 34;
      // 밑에 있는 형제들은 한 칸씩 내린다
      for (const s of sibs) if (s.y > a.y) for (const id of subtree(s.id)) byId.get(id).y += sz(a.id).h + 14;
    } else if (sibs.length) {
      const low = sibs.reduce((m, s) => (s.y > m.y ? s : m), sibs[0]);
      n.x = low.x;
      n.y = subtreeBottom(low.id) + 34;
    } else n.y = p.y;
  }
  map.nodes.push(n);
  byId.set(n.id, n);
  sel = n.id;
  renderAll();
  renderSel();
  changed();
  ensureVisible(n);
  if (edit) startEdit(n.id, true);
  return n;
}
// 크기가 바뀐 가지 둘레 정리: 딸린 가지는 옆으로 비켜 주고, 같은 쪽 형제끼리는 위아래로 겹치지 않게 민다
function settle(id, animate = true) {
  measure();
  const target = new Map(map.nodes.map((n) => [n.id, { x: n.x, y: n.y }]));
  const shift = (sid, dx, dy) => { for (const k of subtree(sid)) { const t = target.get(k); t.x += dx; t.y += dy; } };
  const ext = (sid) => {
    let top = Infinity, bot = -Infinity;
    for (const k of subtree(sid)) { const t = target.get(k); const h = sz(k).h; top = Math.min(top, t.y - h / 2); bot = Math.max(bot, t.y + h / 2); }
    return { top, bot };
  };
  const pushKids = (pid) => {
    const p = target.get(pid);
    for (const c of kids(pid)) {
      const t = target.get(c.id);
      const dir = !byId.get(pid).parent ? (c.x >= byId.get(pid).x ? 1 : -1) : sideOf(byId.get(pid));
      const min = p.x + dir * (sz(pid).w / 2 + 44 + sz(c.id).w / 2);
      if ((t.x - min) * dir < 0) shift(c.id, min - t.x, 0);
    }
  };
  const spread = (pid) => {
    const p = byId.get(pid);
    for (const dir of [1, -1]) {
      const list = kids(pid).filter((c) => (target.get(c.id).x >= target.get(pid).x ? 1 : -1) === dir).sort((a, b) => target.get(a.id).y - target.get(b.id).y);
      for (let i = 1; i < list.length; i++) {
        const prev = ext(list[i - 1].id), cur = ext(list[i].id);
        if (cur.top < prev.bot + 12) shift(list[i].id, 0, prev.bot + 12 - cur.top);
      }
    }
    return p;
  };
  const n = byId.get(id);
  if (!n) return;
  pushKids(id);
  if (n.parent) { pushKids(n.parent); spread(n.parent); }
  const moved = map.nodes.some((k) => { const t = target.get(k.id); return Math.abs(t.x - k.x) > 0.5 || Math.abs(t.y - k.y) > 0.5; });
  if (moved) animateTo(target, false, animate);
}

function subtreeBottom(id) {
  return Math.max(...subtree(id).map((x) => byId.get(x).y + sz(x).h / 2));
}

function removeNode(id) {
  const n = byId.get(id);
  if (!n?.parent) return;
  snapshot();
  const gone = new Set(subtree(id));
  const p = byId.get(n.parent);
  const sibs = kids(p.id).filter((k) => k.id !== id);
  map.nodes = map.nodes.filter((x) => !gone.has(x.id));
  index();
  // 가까운 형제 → 부모 순서로 고르기
  const next = sibs.sort((a, b) => Math.abs(a.y - n.y) - Math.abs(b.y - n.y))[0] || p;
  sel = next.id;
  renderAll(); renderSel(); changed();
  if (gone.size > 1) toast(`가지 ${gone.size}개를 지웠어요.`, '되돌리기', () => restore(undoStack, redoStack));
}

// target 을 parent 밑으로 옮겨 잇기
function reparent(targetId, parentId) {
  const t = byId.get(targetId);
  if (!t?.parent || targetId === parentId) return false;
  if (subtree(targetId).includes(parentId)) { toast('딸린 가지 밑으로는 이을 수 없어요.'); return false; }
  if (t.parent === parentId) return false;
  snapshot();
  t.parent = parentId;
  const p = byId.get(parentId);
  // 새 부모 쪽으로 자리를 옮긴다 (딸린 가지도 같이)
  const dir = !p.parent ? (t.x >= p.x ? 1 : -1) : sideOf(p);
  const nx = p.x + dir * (sz(p.id).w / 2 + 130);
  const sibs = kids(p.id).filter((c) => c.id !== t.id);
  const ny = sibs.length ? subtreeBottom(sibs.reduce((m, s) => (s.y > m.y ? s : m), sibs[0]).id) + 34 : p.y;
  const oldSide = t.x >= rootOf().x ? 1 : -1;
  const dx = nx - t.x, dy = ny - t.y;
  for (const id of subtree(t.id)) { const k = byId.get(id); k.x += dx; k.y += dy; }
  // 오른쪽 ↔ 왼쪽을 넘나들면 딸린 가지도 좌우를 뒤집는다
  if (oldSide !== dir) for (const id of subtree(t.id).slice(1)) { const k = byId.get(id); k.x = t.x - (k.x - t.x); }
  sel = t.id;
  renderAll(); renderSel(); changed();
  return true;
}

// ── 글 고치기 ──
function startEdit(id, fresh = false, seed = '') {
  const el = nodesEl.querySelector(`.node[data-id="${id}"]`);
  const n = byId.get(id);
  if (!el || !n) return;
  editing = id;
  ftools.hidden = true;
  el.classList.add('editing');
  const t = el.querySelector('.n-text');
  const before = n.text;
  t.textContent = seed || n.text;
  t.contentEditable = 'plaintext-only';
  t.focus();
  const r = document.createRange();
  r.selectNodeContents(t);
  if (seed) r.collapse(false);
  const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  const reflow = () => { measure(); renderEdges(); };
  t.oninput = reflow;
  const finish = (save) => {
    if (editing !== id) return;
    editing = '';
    t.contentEditable = 'false';
    t.onkeydown = t.oninput = t.onblur = null;
    el.classList.remove('editing');
    const text = t.textContent.replace(/\s+/g, ' ').trim().slice(0, MINDMAP_TEXT_MAX);
    if (save && text !== before) {
      if (!fresh) snapshot();
      n.text = text;
      changed();
    } else if (!save && fresh && !before) {
      // 새로 만든 빈 가지를 Esc 로 그만두면 지운다
      map.nodes = map.nodes.filter((x) => x.id !== id);
      index();
      undoStack.pop(); syncUndo();
      sel = n.parent;
      changed();
    }
    el.dataset.sig = '';
    renderAll(); renderSel();
    if (byId.has(id)) settle(id);
    stage.focus({ preventScroll: true });
  };
  t.onkeydown = (e) => {
    if (e.isComposing) return;
    e.stopPropagation();
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); finish(true); }
    else if (e.key === 'Tab') { e.preventDefault(); finish(true); if (byId.has(id)) addNode(id, { edit: true }); }
    else if (e.key === 'Escape') { e.preventDefault(); finish(fresh && t.textContent.trim() !== ''); }
  };
  t.onblur = () => finish(true);
  reflow();
}

// ── 판 움직이기 ──
let dragging = null;
function toWorld(cx, cy) {
  const r = stage.getBoundingClientRect();
  return { x: (cx - r.left - view.x) / view.z, y: (cy - r.top - view.y) / view.z };
}
function zoomAt(cx, cy, z) {
  z = Math.min(2, Math.max(0.25, z));
  const r = stage.getBoundingClientRect();
  const wx = (cx - r.left - view.x) / view.z, wy = (cy - r.top - view.y) / view.z;
  view.z = z;
  view.x = cx - r.left - wx * z;
  view.y = cy - r.top - wy * z;
  applyView();
}
function bbox() {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const n of map.nodes) {
    const s = sz(n.id);
    x1 = Math.min(x1, n.x - s.w / 2); x2 = Math.max(x2, n.x + s.w / 2);
    y1 = Math.min(y1, n.y - s.h / 2); y2 = Math.max(y2, n.y + s.h / 2);
  }
  return { x1, y1, x2, y2 };
}
function fit(animate = true) {
  const b = bbox();
  const r = stage.getBoundingClientRect();
  const pad = 90;
  const w = Math.max(1, r.width - (sideOpen ? side.offsetWidth : 0));
  const z = Math.min(1.1, Math.max(0.25, Math.min((w - pad * 2) / Math.max(1, b.x2 - b.x1), (r.height - pad * 2) / Math.max(1, b.y2 - b.y1))));
  const to = { z, x: w / 2 - ((b.x1 + b.x2) / 2) * z, y: r.height / 2 - ((b.y1 + b.y2) / 2) * z };
  tweenView(to, animate);
}
function ensureVisible(n) {
  const r = stage.getBoundingClientRect();
  const s = sz(n.id);
  const sx = view.x + n.x * view.z, sy = view.y + n.y * view.z;
  const w = r.width - (sideOpen ? side.offsetWidth : 0);
  const m = 60;
  let dx = 0, dy = 0;
  if (sx + s.w * view.z / 2 > w - m) dx = w - m - (sx + s.w * view.z / 2);
  if (sx - s.w * view.z / 2 < m) dx = m - (sx - s.w * view.z / 2);
  if (sy + s.h * view.z / 2 > r.height - m) dy = r.height - m - (sy + s.h * view.z / 2);
  if (sy - s.h * view.z / 2 < m) dy = m - (sy - s.h * view.z / 2);
  if (dx || dy) tweenView({ x: view.x + dx, y: view.y + dy, z: view.z });
}
let tweenRaf = 0;
function tweenView(to, animate = true) {
  cancelAnimationFrame(tweenRaf);
  if (!animate || reduced) { Object.assign(view, to); applyView(); return; }
  const from = { ...view };
  const t0 = performance.now();
  const step = (t) => {
    const k = spring(Math.min(1, (t - t0) / 460));
    view.x = from.x + (to.x - from.x) * k; view.y = from.y + (to.y - from.y) * k; view.z = from.z + (to.z - from.z) * k;
    applyView();
    if (k < 1 && t - t0 < 460) tweenRaf = requestAnimationFrame(step);
  };
  tweenRaf = requestAnimationFrame(step);
}
// 미끄러지듯 멈추는 감속 (--spring 과 같은 느낌)
const spring = (t) => 1 - Math.pow(1 - t, 4);

// ── 자동 정리: 가운데를 두고 오른쪽·왼쪽으로 나무 모양 ──
function tidy() {
  snapshot();
  measure();
  const root = rootOf();
  const GAP_X = 64, GAP_Y = 14;
  const H = new Map();
  const height = (id) => {
    const k = kids(id);
    const own = sz(id).h;
    const sum = k.reduce((a, c) => a + height(c.id), 0) + GAP_Y * Math.max(0, k.length - 1);
    const h = Math.max(own, sum);
    H.set(id, h);
    return h;
  };
  const placeKids = (p, list, dir) => {
    const total = list.reduce((a, c) => a + height(c.id), 0) + GAP_Y * Math.max(0, list.length - 1);
    let y = p.y - total / 2;
    for (const c of list) {
      const h = H.get(c.id);
      target.set(c.id, { x: p.x + dir * (sz(p.id).w / 2 + GAP_X + sz(c.id).w / 2), y: y + h / 2 });
      const tc = { ...c, ...target.get(c.id) };
      placeKids(tc, kids(c.id).sort((a, b) => a.y - b.y), dir);
      y += h + GAP_Y;
    }
  };
  const target = new Map([[root.id, { x: root.x, y: root.y }]]);
  const k = kids(root.id).sort((a, b) => a.y - b.y);
  let right = k.filter((c) => c.x >= root.x), left = k.filter((c) => c.x < root.x);
  // 한쪽에만 몰려 있으면 반씩 나눈다
  if (!left.length && right.length > 3) { left = right.splice(Math.ceil(right.length / 2)); }
  placeKids(root, right, 1);
  placeKids(root, left, -1);
  animateTo(target);
  changed();
}
function animateTo(target, refit = true, animate = true) {
  const from = new Map(map.nodes.map((n) => [n.id, { x: n.x, y: n.y }]));
  const t0 = performance.now();
  const D = reduced || !animate ? 0 : 520;
  const step = (t) => {
    const k = D ? spring(Math.min(1, (t - t0) / D)) : 1;
    for (const n of map.nodes) {
      const a = from.get(n.id), b = target.get(n.id);
      if (!b) continue;
      n.x = a.x + (b.x - a.x) * k; n.y = a.y + (b.y - a.y) * k;
      const el = nodesEl.querySelector(`.node[data-id="${n.id}"]`);
      if (el) place(el, n);
    }
    renderEdges();
    positionTools();
    if (k < 1) requestAnimationFrame(step);
    else { renderAll(); if (refit) fit(); else positionTools(); }
  };
  requestAnimationFrame(step);
}

// ── 개요 복사 (들여 쓴 글 목록) ──
function outline() {
  const lines = [];
  const walk = (n, d) => {
    lines.push(`${'  '.repeat(d)}${d ? '- ' : ''}${n.text || '빈 가지'}${n.note ? ` — ${n.note.replace(/\s+/g, ' ').slice(0, 80)}` : ''}`);
    for (const k of kids(n.id).sort((a, b) => (sideOf(b) - sideOf(a)) || a.y - b.y)) walk(k, d + 1);
  };
  walk(rootOf(), 0);
  navigator.clipboard.writeText(lines.join('\n')).then(() => toast('개요를 복사했어요. 메모·문서에 붙여 넣으면 돼요.')).catch(() => toast('복사하지 못했어요.'));
}

// ── 그림 ──
// 가지 안 그림이 다 그려진 뒤 크기를 재야 겹침 정리가 맞는다
function imgsReady() {
  return Promise.all([...nodesEl.querySelectorAll('img.n-img')].map((im) => (im.complete ? 0 : im.decode().catch(() => 0))));
}
async function loadImgs(keys) {
  const need = keys.filter((k) => !imgs.has(k));
  if (!need.length) return;
  const got = await loadMapImgs(need);
  for (const [k, v] of Object.entries(got)) imgs.set(k, v);
}
async function addImages(nodeId, list) {
  const n = byId.get(nodeId);
  if (!n || !list.length) return;
  toast(list.length > 1 ? `그림 ${list.length}장 넣는 중…` : '그림 넣는 중…');
  let ok = 0, err = '';
  const add = [];
  for (const item of list) {
    if ((n.imgs || []).length + add.length >= MINDMAP_NODE_IMG_MAX) { err = `한 가지에 그림은 ${MINDMAP_NODE_IMG_MAX}장까지예요.`; break; }
    try {
      const img = await ingestImage(item);
      const key = await putMapImg(map.id, img.data);
      imgs.set(key, img.data);
      add.push({ key, w: img.w, h: img.h, ...(img.name ? { name: img.name } : {}) });
      ok++;
    } catch (e) { err = e.message; }
  }
  if (add.length) { snapshot(); n.imgs = [...(n.imgs || []), ...add]; renderAll(); renderSel(); await imgsReady(); settle(n.id); changed(); setTimeout(() => ensureVisible(n), 560); }
  toast(ok ? `그림 ${ok}장을 붙였어요.${err ? ` ${err}` : ''}` : err || '그림을 넣지 못했어요.');
}
async function pullInbox() {
  const got = await takeInbox(map.id);
  if (!got.length) return;
  await loadImgs(got.map((x) => x.key));
  snapshot();
  for (const x of got) {
    const n = byId.get(x.node) || rootOf();
    n.imgs = [...(n.imgs || []), { key: x.key, w: x.w, h: x.h, ...(x.title ? { name: x.title.slice(0, 60) } : {}), ...(x.url ? { url: x.url } : {}) }].slice(-MINDMAP_NODE_IMG_MAX);
    sel = n.id;
  }
  renderAll(); renderSel();
  await imgsReady();
  for (const x of new Set(got.map((g) => (byId.has(g.node) ? g.node : rootOf().id)))) settle(x);
  changed();
  setTimeout(() => byId.has(sel) && ensureVisible(byId.get(sel)), 560);
  toast('스크린샷을 가지에 붙였어요.');
}
// 어디에도 안 쓰이는 그림 지우기 (되돌리기로 살릴 수 있게, 화면을 열 때만)
async function sweepImages() {
  if (!chrome.storage.local.getKeys) return;
  const all = await chrome.storage.local.getKeys().catch(() => []);
  const mine = all.filter((k) => k.startsWith(`mapImg:${map.id}:`));
  const used = new Set(map.nodes.flatMap((n) => (n.imgs || []).map((x) => x.key)));
  const { mapInbox = [] } = await chrome.storage.local.get('mapInbox');
  for (const x of mapInbox) used.add(x.key);
  const orphan = mine.filter((k) => !used.has(k));
  if (orphan.length) await removeMapImgs(orphan);
}

// 스크린샷: 어느 탭에서 찍을지 고르기
async function shotPicker(anchor) {
  closePop();
  const tabs = (await chrome.tabs.query({})).filter((t) => /^https?:/.test(t.url || '')).sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0)).slice(0, 12);
  const pop = document.createElement('div');
  pop.className = 'pop';
  pop.innerHTML = `<div class="pop-h">${icon('camera', 14)}어느 탭에서 찍을까요?</div>${tabs.length ? tabs.map((t) => `
    <button type="button" class="pop-row" data-tab="${t.id}">
      ${t.favIconUrl && /^https:/.test(t.favIconUrl) ? `<img src="${esc(t.favIconUrl)}" alt="">` : `<span class="fav">${icon('globe', 13)}</span>`}
      <span class="pop-t"><b>${esc(t.title || hostOf(t.url))}</b><small>${esc(hostOf(t.url))}</small></span></button>`).join('')
    : '<p class="pop-empty">찍을 수 있는 웹페이지 탭이 없어요.</p>'}`;
  document.body.appendChild(pop);
  placePop(pop, anchor);
  for (const b of pop.querySelectorAll('[data-tab]')) b.onclick = async () => {
    closePop();
    const r = await chrome.runtime.sendMessage({ type: 'MAP_SHOT_START', tabId: Number(b.dataset.tab), map: map.id, node: sel, back: myTab?.id || 0 }).catch(() => null);
    if (!r?.ok) toast(r?.reason || '캡처를 시작하지 못했어요.');
  };
}

// 메모장의 메모 붙이기 / 떼기
async function memoPicker() {
  closePop();
  memos = await loadMemos();
  const n = byId.get(sel);
  if (!n) return;
  const wrap = document.createElement('div');
  wrap.className = 'modal';
  wrap.innerHTML = `<div class="sheet" role="dialog" aria-label="메모 붙이기">
    <div class="sheet-h"><b>${icon('link', 16)}메모 붙이기</b><span class="sheet-sub">"${esc((n.text || '빈 가지').slice(0, 24))}" 가지에</span><button type="button" class="x" title="닫기 (Esc)">${icon('close', 16)}</button></div>
    <label class="sheet-search">${icon('search', 15)}<input type="search" placeholder="메모 찾기" maxlength="40"></label>
    <ul class="sheet-list"></ul></div>`;
  document.body.appendChild(wrap);
  const input = wrap.querySelector('input');
  const ul = wrap.querySelector('.sheet-list');
  const thumbs = new Map();
  const draw = async () => {
    const q = input.value.trim().toLowerCase();
    const list = memos.filter((m) => !q || [m.text, m.title, m.url].some((x) => String(x || '').toLowerCase().includes(q))).slice(0, 60);
    const on = new Set(n.memos || []);
    ul.innerHTML = list.length ? list.map((m) => {
      const sh = shotsOf(m)[0];
      return `<li><button type="button" class="sheet-row${on.has(m.id) ? ' on' : ''}" data-m="${m.id}">
        ${sh ? `<img data-k="${esc(sh.key)}" alt="">` : `<span class="sr-ic">${icon(/<table/.test(m.html || '') ? 'table' : 'memo', 15)}</span>`}
        <span class="sr-t"><b>${esc((m.text || (sh ? '그림' : '')).split('\n')[0].slice(0, 60) || '그림')}</b><small>${esc(hostOf(m.url) || '직접 쓴 메모')}</small></span>
        <span class="sr-ck">${icon('check', 13, 3)}</span></button></li>`;
    }).join('') : `<li class="sheet-empty">${q ? '찾는 메모가 없어요.' : '메모장이 비어 있어요. 패널의 메모 카드에서 먼저 써 주세요.'}</li>`;
    const need = [...ul.querySelectorAll('img[data-k]')].map((x) => x.dataset.k).filter((k) => !thumbs.has(k));
    if (need.length) for (const [k, v] of Object.entries(await loadMemoImgs(need))) thumbs.set(k, v);
    for (const im of ul.querySelectorAll('img[data-k]')) im.src = thumbs.get(im.dataset.k) || '';
    for (const b of ul.querySelectorAll('[data-m]')) b.onclick = () => {
      snapshot();
      const set = new Set(n.memos || []);
      if (set.has(b.dataset.m)) set.delete(b.dataset.m); else set.add(b.dataset.m);
      n.memos = [...set].slice(0, 30);
      if (!n.memos.length) delete n.memos;
      b.classList.toggle('on');
      renderAll(); renderSel(); changed();
    };
  };
  const close = () => { wrap.classList.add('out'); setTimeout(() => wrap.remove(), 180); document.removeEventListener('keydown', onKey, true); };
  const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
  document.addEventListener('keydown', onKey, true);
  wrap.querySelector('.x').onclick = close;
  wrap.onclick = (e) => { if (e.target === wrap) close(); };
  input.oninput = draw;
  draw();
  input.focus();
}

// ── 오른쪽 자세히 ──
function openSide(focusNote = false) {
  sideOpen = true;
  side.hidden = false;
  side.classList.remove('out');
  document.body.classList.add('side-on');
  renderSide(focusNote);
  positionTools();
}
function closeSide() {
  sideOpen = false;
  side.classList.add('out');
  document.body.classList.remove('side-on');
  setTimeout(() => { if (!sideOpen) side.hidden = true; }, 200);
  positionTools();
}
let noteT = 0;
async function renderSide(focusNote = false) {
  const n = byId.get(sel);
  if (!n) return closeSide();
  const linked = (n.memos || []).map((id) => memos.find((m) => m.id === id)).filter(Boolean);
  side.innerHTML = `
    <div class="sd-h"><span class="sd-dot" style="--b:var(--br-${Math.max(0, branchIdx(n))})"></span><b>${n.parent ? '가지' : '가운데 주제'}</b>
      <button type="button" class="x" title="닫기 (Esc)">${icon('close', 16)}</button></div>
    <div class="sd-body">
      <input class="sd-title" maxlength="${MINDMAP_TEXT_MAX}" placeholder="가지 이름">
      <section><h3>${icon('memo', 14)}메모</h3>
        <textarea class="sd-note" maxlength="${MINDMAP_NOTE_MAX}" placeholder="이 가지에 대한 생각을 적어 두세요"></textarea></section>
      <section><h3>${icon('link', 14)}붙인 메모 <i>${linked.length || ''}</i><button type="button" class="sd-btn sd-link">${icon('plus', 13)}붙이기</button></h3>
        ${linked.length ? `<ul class="sd-memos">${linked.map((m) => `<li data-m="${m.id}">
          <div class="sd-mt">${esc(m.text || '그림 메모')}</div>
          ${shotsOf(m).length ? `<div class="sd-mi">${shotsOf(m).slice(0, 4).map((x) => `<img data-k="${esc(x.key)}" alt="">`).join('')}</div>` : ''}
          <div class="sd-mm">${hostOf(m.url) ? `<a href="${esc(m.url)}" target="_blank">${esc(hostOf(m.url))}</a>` : '<span>직접 쓴 메모</span>'}
            <button type="button" class="sd-unlink" title="이 가지에서 떼기">${icon('close', 12)}떼기</button></div></li>`).join('')}</ul>`
          : '<p class="sd-empty">메모장에 모아 둔 메모를 이 가지에 이어 둘 수 있어요.</p>'}</section>
      <section><h3>${icon('image', 14)}그림 · 스크린샷 <i>${(n.imgs || []).length || ''}</i>
          <button type="button" class="sd-btn sd-shot">${icon('camera', 13)}스크린샷</button><button type="button" class="sd-btn sd-file">${icon('plus', 13)}파일</button></h3>
        ${(n.imgs || []).length ? `<div class="sd-imgs">${n.imgs.map((x, i) => `<figure data-i="${i}"><img data-k="${esc(x.key)}" alt="">
          <button type="button" class="sd-ix" title="빼기">${icon('close', 11, 2.6)}</button></figure>`).join('')}</div>`
          : '<p class="sd-empty sd-dropzone">그림을 여기·가지에 끌어다 놓거나 Ctrl+V로 붙여 넣어도 돼요.</p>'}</section>
    </div>`;
  const title = side.querySelector('.sd-title');
  const note = side.querySelector('.sd-note');
  title.value = n.text;
  note.value = n.note || '';
  const grow = () => { note.style.height = 'auto'; note.style.height = `${Math.min(360, Math.max(96, note.scrollHeight + 2))}px`; };
  grow();
  let snapped = false;
  title.oninput = () => {
    if (!snapped) { snapshot(); snapped = true; }
    n.text = title.value.slice(0, MINDMAP_TEXT_MAX);
    const el = nodesEl.querySelector(`.node[data-id="${n.id}"] .n-text`);
    if (el) el.textContent = n.text;
    measure(); renderEdges(); changed();
  };
  title.onblur = () => { renderAll(); };
  title.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') title.blur(); };
  note.onkeydown = (e) => e.stopPropagation();
  note.oninput = () => {
    grow();
    clearTimeout(noteT);
    noteT = setTimeout(() => {
      snapshot();
      const v = note.value.slice(0, MINDMAP_NOTE_MAX);
      if (v.trim()) n.note = v; else delete n.note;
      renderAll(); changed();
    }, 500);
  };
  side.querySelector('.x').onclick = closeSide;
  side.querySelector('.sd-link').onclick = memoPicker;
  side.querySelector('.sd-shot').onclick = (e) => shotPicker(e.currentTarget);
  side.querySelector('.sd-file').onclick = () => { $('file').dataset.node = n.id; $('file').click(); };
  for (const li of side.querySelectorAll('.sd-memos li')) {
    li.querySelector('.sd-mt').onclick = () => li.classList.toggle('open');
    li.querySelector('.sd-unlink').onclick = () => {
      snapshot();
      n.memos = (n.memos || []).filter((id) => id !== li.dataset.m);
      if (!n.memos.length) delete n.memos;
      renderAll(); renderSide(); changed();
    };
  }
  for (const f of side.querySelectorAll('.sd-imgs figure')) {
    const i = Number(f.dataset.i);
    f.querySelector('img').onclick = () => viewer(n, i);
    f.querySelector('.sd-ix').onclick = () => {
      snapshot();
      n.imgs = n.imgs.filter((_, j) => j !== i);
      if (!n.imgs.length) delete n.imgs;
      renderAll(); renderSide(); changed();
    };
  }
  // 그림 채우기 (메모 그림 / 가지 그림)
  const memoKeys = [...side.querySelectorAll('.sd-mi img')].map((x) => x.dataset.k);
  const got = memoKeys.length ? await loadMemoImgs(memoKeys) : {};
  for (const im of side.querySelectorAll('img[data-k]')) im.src = imgs.get(im.dataset.k) || got[im.dataset.k] || '';
  if (focusNote) note.focus();
}

// ── 가지 크게 보기: 가지 이름, 메모, 그림, 붙인 메모, 딸린 가지를 한 화면에 크게 ──
let focusT = 0;
const hasStuff = (n) => Boolean(n && (n.note || (n.imgs || []).length || (n.memos || []).some((id) => memos.some((m) => m.id === id))));
async function focusView(id) {
  const n = byId.get(id);
  if (!n || document.querySelector('.focus-wrap')) return;
  closePop();
  const linked = (n.memos || []).map((mid) => memos.find((m) => m.id === mid)).filter(Boolean);
  const children = kids(n.id);
  const parent = n.parent ? byId.get(n.parent) : null;
  const wrap = document.createElement('div');
  wrap.className = 'modal focus-wrap';
  wrap.innerHTML = `<article class="focus" role="dialog" aria-label="가지 크게 보기" style="--b:var(--br-${Math.max(0, branchIdx(n))})">
    <header class="fc-h">
      <div class="fc-path">${parent ? `<button type="button" class="fc-crumb" data-go="${parent.id}">${esc(parent.text || '빈 가지')}</button>${icon('right', 12, 2.2)}` : ''}<span class="fc-dot"></span></div>
      <button type="button" class="fc-edit" title="고치기">${icon('edit', 15)}고치기</button>
      <button type="button" class="x" title="닫기 (Esc)">${icon('close', 16)}</button>
    </header>
    <div class="fc-body">
      <h2 class="fc-title">${esc(n.text || '빈 가지')}</h2>
      ${n.note ? `<p class="fc-note">${esc(n.note)}</p>` : ''}
      ${(n.imgs || []).length ? `<div class="fc-imgs${n.imgs.length === 1 ? ' one' : ''}">${n.imgs.map((x, i) => `<button type="button" class="fc-img" data-i="${i}"><img data-k="${esc(x.key)}" alt=""></button>`).join('')}</div>` : ''}
      ${linked.length ? `<section class="fc-sec"><h3>${icon('link', 14)}붙인 메모 <i>${linked.length}</i></h3>
        ${linked.map((m) => `<div class="fc-memo">${m.name ? `<b>${esc(m.name)}</b>` : ''}
          ${m.html ? `<div class="fc-mt rich">${sanitizeMemo(m.html)}</div>` : `<div class="fc-mt">${esc(m.text || '')}</div>`}
          ${shotsOf(m).length ? `<div class="fc-mi">${shotsOf(m).map((x) => `<img data-k="${esc(x.key)}" alt="">`).join('')}</div>` : ''}
          ${hostOf(m.url) ? `<a class="fc-src" href="${esc(m.url)}" target="_blank">${esc(hostOf(m.url))}</a>` : ''}</div>`).join('')}</section>` : ''}
      ${children.length ? `<section class="fc-sec"><h3>${icon('child', 14)}딸린 가지 <i>${children.length}</i></h3>
        <div class="fc-kids">${children.map((c) => `<button type="button" class="fc-kid" data-go="${c.id}">${esc(c.text || '빈 가지')}${hasStuff(c) ? `<span class="fc-has"></span>` : ''}</button>`).join('')}</div></section>` : ''}
      ${!hasStuff(n) && !children.length ? '<p class="sd-empty">아직 붙은 것이 없어요. 고치기에서 메모나 그림을 붙여 보세요.</p>' : ''}
    </div></article>`;
  document.body.appendChild(wrap);
  const close = (then) => {
    wrap.classList.add('out');
    document.removeEventListener('keydown', onKey, true);
    setTimeout(() => { wrap.remove(); then?.(); }, 170);
  };
  const onKey = (e) => {
    if (document.querySelector('.lightbox')) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
  };
  document.addEventListener('keydown', onKey, true);
  wrap.querySelector('.x').onclick = () => close();
  wrap.onclick = (e) => { if (e.target === wrap) close(); };
  wrap.querySelector('.fc-edit').onclick = () => close(() => { sel = n.id; renderSel(); openSide(); });
  for (const b of wrap.querySelectorAll('[data-go]')) b.onclick = () => {
    const go = b.dataset.go;
    sel = go; renderSel(); ensureVisible(byId.get(go));
    wrap.remove(); document.removeEventListener('keydown', onKey, true);
    focusView(go);
  };
  for (const b of wrap.querySelectorAll('.fc-img')) b.onclick = () => viewer(n, Number(b.dataset.i));
  const memoKeys = [...wrap.querySelectorAll('.fc-mi img')].map((x) => x.dataset.k);
  const got = memoKeys.length ? await loadMemoImgs(memoKeys) : {};
  for (const im of wrap.querySelectorAll('img[data-k]')) im.src = imgs.get(im.dataset.k) || got[im.dataset.k] || '';
}
// 붙인 메모의 꾸민 글(표·목록)을 그대로 보여 주되 위험한 건 뺀다
function sanitizeMemo(html) {
  const d = new DOMParser().parseFromString(String(html), 'text/html');
  for (const el of d.querySelectorAll('script, style, iframe, object, embed, link, meta, form, input, button')) el.remove();
  for (const el of d.body.querySelectorAll('*')) for (const a of [...el.attributes]) {
    if (/^on/i.test(a.name) || a.name === 'style' || a.name === 'class' || a.name === 'id' || (/^(href|src)$/i.test(a.name) && /^\s*javascript:/i.test(a.value))) el.removeAttribute(a.name);
  }
  return d.body.innerHTML;
}

// 그림 크게 보기 (PNG · JPG 로 받기)
function viewer(n, i) {
  const list = n.imgs || [];
  if (!list.length) return;
  const v = document.createElement('div');
  v.className = 'lightbox';
  v.innerHTML = `<div class="lb-top"><span class="lb-n"></span><span class="grow"></span>
    <button type="button" data-as="png">${icon('downloads', 15)}PNG</button><button type="button" data-as="jpeg">${icon('downloads', 15)}JPG</button>
    <button type="button" class="x" title="닫기 (Esc)">${icon('close', 16)}</button></div>
    <div class="lb-stage"><img alt=""></div>
    ${list.length > 1 ? `<button type="button" class="lb-nav prev">${icon('left', 20, 2.4)}</button><button type="button" class="lb-nav next">${icon('right', 20, 2.4)}</button>` : ''}`;
  document.body.appendChild(v);
  const img = v.querySelector('img');
  const show = (d = 0) => {
    img.src = imgs.get(list[i].key) || '';
    v.querySelector('.lb-n').textContent = `${list.length > 1 ? `${i + 1} / ${list.length} · ` : ''}${list[i].w}×${list[i].h}`;
    img.className = ''; void img.offsetWidth; img.className = d > 0 ? 'r' : d < 0 ? 'l' : 'in';
  };
  const go = (d) => { i = (i + d + list.length) % list.length; show(d); };
  const close = () => { v.classList.add('out'); document.removeEventListener('keydown', onKey, true); setTimeout(() => v.remove(), 180); };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'ArrowLeft' && list.length > 1) { e.stopPropagation(); go(-1); }
    else if (e.key === 'ArrowRight' && list.length > 1) { e.stopPropagation(); go(1); }
  };
  document.addEventListener('keydown', onKey, true);
  v.querySelector('.x').onclick = close;
  v.querySelector('.lb-stage').onclick = (e) => { if (e.target !== img) close(); };
  v.querySelector('.prev')?.addEventListener('click', () => go(-1));
  v.querySelector('.next')?.addEventListener('click', () => go(1));
  for (const b of v.querySelectorAll('[data-as]')) b.onclick = async () => {
    const name = list[i].name || `${(n.text || '마인드맵').slice(0, 30)} 그림${list.length > 1 ? ` ${i + 1}` : ''}`;
    await downloadAs(imgs.get(list[i].key), b.dataset.as, name);
    toast(`${b.dataset.as === 'png' ? 'PNG' : 'JPG'}로 받았어요.`);
  };
  show();
}

// ── 떠 있는 작은 창 ──
function placePop(pop, anchor) {
  const r = anchor.getBoundingClientRect();
  const w = pop.offsetWidth, h = pop.offsetHeight;
  pop.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
  pop.style.top = `${r.bottom + 8 + h > innerHeight ? Math.max(8, r.top - h - 8) : r.bottom + 8}px`;
  setTimeout(() => document.addEventListener('pointerdown', popOutside, true), 0);
}
function popOutside(e) { if (!e.target.closest('.pop')) closePop(); }
function closePop() { document.querySelector('.pop')?.remove(); document.removeEventListener('pointerdown', popOutside, true); }

// 내 마인드맵 목록
async function mapsMenu(anchor) {
  closePop();
  const list = (await loadMaps()).sort((a, b) => b.updatedAt - a.updatedAt);
  const pop = document.createElement('div');
  pop.className = 'pop';
  pop.innerHTML = `<div class="pop-h">${icon('mindmap', 14, 1.8)}내 마인드맵</div>
    ${list.map((m) => `<button type="button" class="pop-row${m.id === map.id ? ' on' : ''}" data-id="${m.id}"><span class="fav">${icon('mindmap', 13, 1.8)}</span>
      <span class="pop-t"><b>${esc(m.title)}</b><small>가지 ${m.count}개</small></span></button>`).join('')}
    <button type="button" class="pop-row pop-new"><span class="fav">${icon('plus', 13)}</span><span class="pop-t"><b>새 마인드맵</b></span></button>`;
  document.body.appendChild(pop);
  placePop(pop, anchor);
  pop.style.left = `${anchor.getBoundingClientRect().left}px`;
  for (const b of pop.querySelectorAll('[data-id]')) b.onclick = () => { closePop(); if (b.dataset.id !== map.id) openMap(b.dataset.id); };
  pop.querySelector('.pop-new').onclick = async () => { closePop(); const m = await createMap('새 마인드맵'); if (m) openMap(m.id); else toast('마인드맵을 더 만들 수 없어요.'); };
}

let toastT = 0;
function toast(text, action = '', fn = null) {
  const t = $('toast');
  t.innerHTML = '';
  t.append(text);
  if (action) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = action;
    b.onclick = () => { t.hidden = true; fn?.(); };
    t.appendChild(b);
  }
  t.hidden = false;
  t.classList.remove('in'); void t.offsetWidth; t.classList.add('in');
  clearTimeout(toastT);
  toastT = setTimeout(() => { t.hidden = true; }, action ? 5000 : 2600);
}

// ── 키·마우스 연결 ──
function nodeAt(cx, cy, except = '') {
  for (const el of document.elementsFromPoint(cx, cy)) {
    const n = el.closest?.('.node');
    if (n && n.dataset.id !== except) return n.dataset.id;
  }
  return '';
}

function wire() {
  syncUndo();
  $('b-undo').onclick = () => restore(undoStack, redoStack);
  $('b-redo').onclick = () => restore(redoStack, undoStack);
  $('b-tidy').onclick = tidy;
  $('b-outline').onclick = outline;
  $('b-maps').onclick = (e) => mapsMenu(e.currentTarget);
  $('z-in').onclick = () => { const r = stage.getBoundingClientRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, view.z * 1.2); };
  $('z-out').onclick = () => { const r = stage.getBoundingClientRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, view.z / 1.2); };
  $('z-val').onclick = () => { const r = stage.getBoundingClientRect(); const z = view.z; const cx = r.width / 2, cy = r.height / 2; tweenView({ z: 1, x: cx - (cx - view.x) / z, y: cy - (cy - view.y) / z }); };
  $('z-fit').onclick = () => fit();
  const title = $('title');
  let tSnap = false;
  title.oninput = () => {
    if (!tSnap) { snapshot(); tSnap = true; }
    rootOf().text = title.value.trim().slice(0, MINDMAP_TEXT_MAX);
    renderAll(); changed();
  };
  title.onblur = () => { tSnap = false; if (!title.value.trim()) { title.value = map.title; } };
  title.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') title.blur(); };

  // 파일로 그림 넣기
  $('file').onchange = () => {
    const files = [...$('file').files];
    $('file').value = '';
    addImages($('file').dataset.node || sel, files.map((f) => ({ blob: f, name: f.name })));
  };

  // 판 · 가지 누르기
  stage.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.button !== 1) return;
    closePop();
    const addBtn = e.target.closest('.n-add');
    const nodeEl = e.target.closest('.node');
    if (nodeEl && editing === nodeEl.dataset.id) return;
    if (editing) document.activeElement?.blur?.();
    stage.setPointerCapture(e.pointerId);
    const start = { cx: e.clientX, cy: e.clientY, vx: view.x, vy: view.y };
    if (addBtn && nodeEl) {
      // ⊕: 누르면 가지 추가, 끌면 잇기
      e.preventDefault();
      const from = byId.get(nodeEl.dataset.id);
      dragging = { kind: 'link', from, start, left: addBtn.classList.contains('l'), moved: false };
    } else if (nodeEl && e.button === 0) {
      const id = nodeEl.dataset.id;
      if (sel !== id) { sel = id; renderSel(); }
      const ids = e.altKey ? [id] : subtree(id);
      dragging = { kind: 'node', id, ids, start, orig: ids.map((x) => ({ id: x, x: byId.get(x).x, y: byId.get(x).y })), moved: false };
    } else {
      dragging = { kind: 'pan', start, moved: false };
      stage.classList.add('panning');
    }
  });
  stage.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - dragging.start.cx, dy = e.clientY - dragging.start.cy;
    if (!dragging.moved && Math.hypot(dx, dy) < 4) return;
    if (!dragging.moved) { dragging.moved = true; ftools.hidden = true; if (dragging.kind === 'node') snapshotPending = JSON.stringify(map.nodes); }
    if (dragging.kind === 'pan') { view.x = dragging.start.vx + dx; view.y = dragging.start.vy + dy; applyView(); }
    else if (dragging.kind === 'node') {
      for (const o of dragging.orig) {
        const n = byId.get(o.id);
        n.x = o.x + dx / view.z; n.y = o.y + dy / view.z;
        place(nodesEl.querySelector(`.node[data-id="${o.id}"]`), n);
      }
      nodesEl.querySelector(`.node[data-id="${dragging.id}"]`)?.classList.add('lift');
      renderEdges();
    } else if (dragging.kind === 'link') {
      const p = toWorld(e.clientX, e.clientY);
      const f = dragging.from;
      const fs = sz(f.id);
      const dir = p.x >= f.x ? 1 : -1;
      const x1 = f.x + dir * fs.w / 2;
      const mx = (p.x - x1) * 0.5;
      const over = nodeAt(e.clientX, e.clientY, f.id);
      for (const el of nodesEl.querySelectorAll('.node.target')) el.classList.remove('target');
      if (over && byId.get(over)?.parent) nodesEl.querySelector(`.node[data-id="${over}"]`)?.classList.add('target');
      renderEdges(`<path class="e tmp" d="M${x1},${f.y} C${x1 + mx},${f.y} ${p.x - mx},${p.y} ${p.x},${p.y}"/><circle class="tmp-dot" cx="${p.x}" cy="${p.y}" r="${4 / view.z}"/>`);
    }
  });
  const end = (e) => {
    if (!dragging) return;
    const d = dragging;
    dragging = null;
    stage.classList.remove('panning');
    for (const el of nodesEl.querySelectorAll('.node.lift, .node.target')) el.classList.remove('lift', 'target');
    if (d.kind === 'node' && !d.moved && e && hasStuff(byId.get(d.id))) {
      // 한 번 누르기 = 붙은 것 크게 보기 (두 번 누르기(글 고치기)와 헷갈리지 않게 살짝 기다림)
      clearTimeout(focusT);
      focusT = setTimeout(() => { if (!editing && sel === d.id) focusView(d.id); }, 260);
    }
    if (d.kind === 'pan' && !d.moved) { if (sel) { sel = ''; renderSel(); } if (sideOpen) closeSide(); }
    else if (d.kind === 'node' && d.moved) {
      undoStack.push(snapshotPending); redoStack.length = 0; syncUndo();
      measure(); renderEdges(); changed();
    } else if (d.kind === 'link') {
      if (!d.moved) addNode(d.from.id, { edit: true, side: d.from.parent ? 0 : (d.left ? -1 : 1) });
      else {
        const over = e ? nodeAt(e.clientX, e.clientY, d.from.id) : '';
        if (over && byId.get(over)?.parent) { if (!reparent(over, d.from.id)) renderEdges(); }
        else if (e) { const p = toWorld(e.clientX, e.clientY); addNode(d.from.id, { edit: true, at: p }); }
        else renderEdges();
      }
    }
    positionTools();
  };
  stage.addEventListener('pointerup', end);
  stage.addEventListener('pointercancel', () => end(null));
  stage.addEventListener('dblclick', (e) => {
    clearTimeout(focusT);
    const nodeEl = e.target.closest('.node');
    if (nodeEl) {
      if (e.target.closest('.n-img')) { const n = byId.get(nodeEl.dataset.id); return viewer(n, 0); }
      if (e.target.closest('.n-badges')) { sel = nodeEl.dataset.id; renderSel(); return openSide(); }
      return startEdit(nodeEl.dataset.id);
    }
    // 빈 곳 두 번 누르기 = 고른 가지(없으면 가운데)에서 거기로 새 가지
    if (e.target.closest('.n-add')) return;
    addNode(sel || rootOf().id, { edit: true, at: toWorld(e.clientX, e.clientY) });
  });
  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) zoomAt(e.clientX, e.clientY, view.z * Math.exp(-e.deltaY * 0.0022));
    else { view.x -= e.deltaX; view.y -= e.deltaY; applyView(); }
  }, { passive: false });
  addEventListener('resize', () => positionTools());

  // 그림 끌어다 놓기: 가지 위 = 그 가지에, 빈 곳 = 새 가지
  let depth = 0;
  const hint = $('drop-hint');
  // 패널 메모를 끌어 오면 ok87/memo(메모 id)가 같이 온다 → 그림이 아니라 메모로 받는다
  const isMemo = (dt) => [...(dt?.types || [])].some((t) => t === 'ok87/memo' || t === 'ok87/writing');
  const isWriting = (dt) => [...(dt?.types || [])].includes('ok87/writing');
  document.addEventListener('dragenter', (e) => { if (!isMemo(e.dataTransfer) && !dragHasImage(e.dataTransfer)) return; depth++; document.body.classList.add('dropping'); });
  document.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; document.body.classList.remove('dropping'); } });
  document.addEventListener('dragover', (e) => {
    const memo = isMemo(e.dataTransfer);
    if (!memo && !dragHasImage(e.dataTransfer)) return;
    e.preventDefault();
    if (memo) e.dataTransfer.dropEffect = 'copy';
    const over = nodeAt(e.clientX, e.clientY);
    for (const el of nodesEl.querySelectorAll('.node.target')) if (el.dataset.id !== over) el.classList.remove('target');
    if (over) nodesEl.querySelector(`.node[data-id="${over}"]`)?.classList.add('target');
    if (memo) { const w = isWriting(e.dataTransfer); hint.querySelector('span').textContent = over ? `이 가지 아래에 ${w ? '긴 글' : '메모'} 넣기` : `놓은 자리에 ${w ? '긴 글' : '메모'} 가지 만들기`; return; }
    hint.querySelector('span').textContent = over ? '이 가지에 그림 붙이기' : side.contains(e.target) && sel ? '고른 가지에 그림 붙이기' : '놓은 자리에 그림 가지 만들기';
  });
  document.addEventListener('drop', async (e) => {
    depth = 0;
    document.body.classList.remove('dropping');
    for (const el of nodesEl.querySelectorAll('.node.target')) el.classList.remove('target');
    if (isMemo(e.dataTransfer)) {
      e.preventDefault();
      let over = nodeAt(e.clientX, e.clientY);
      if (!over && side.contains(e.target) && sel) over = sel;
      if (isWriting(e.dataTransfer)) return dropWriting(e.dataTransfer.getData('ok87/writing'), over, over ? null : toWorld(e.clientX, e.clientY));
      return dropMemo(e.dataTransfer.getData('ok87/memo'), e.dataTransfer.getData('ok87/memo-img'), over, over ? null : toWorld(e.clientX, e.clientY));
    }
    const list = imagesFromDrop(e.dataTransfer);
    if (!list.length) return;
    e.preventDefault();
    let id = nodeAt(e.clientX, e.clientY);
    if (!id && side.contains(e.target) && sel) id = sel;
    if (!id) {
      const n = addNode(sel || rootOf().id, { at: toWorld(e.clientX, e.clientY), text: list[0].name ? list[0].name.replace(/\.[a-z0-9]{2,5}$/i, '').slice(0, 40) : '그림' });
      if (!n) return;
      id = n.id;
    }
    addImages(id, list);
  });
  // 붙여 넣기: 그림이면 고른 가지에
  document.addEventListener('paste', (e) => {
    if (/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName) || editing) return;
    const list = imagesFromPaste(e.clipboardData);
    if (list.length) { e.preventDefault(); addImages(sel || rootOf().id, list); return; }
    const text = e.clipboardData.getData('text/plain').trim();
    if (text && sel) {
      // 여러 줄 글 → 줄마다 아래 가지
      e.preventDefault();
      const lines = text.split(/\r?\n/).map((x) => x.replace(/^\s*[-*•\d.)]+\s*/, '').trim()).filter(Boolean).slice(0, 30);
      const parent = sel;
      for (const l of lines) { addNode(parent, { text: l }); }
      sel = parent; renderSel();
    }
  });

  document.addEventListener('keydown', onKey);
  // 다른 탭에서 찍은 스크린샷이 들어오면 받기
  chrome.storage.onChanged.addListener((c, a) => {
    if (a !== 'local') return;
    if (c.mapInbox && (c.mapInbox.newValue || []).some((x) => x.map === map.id)) pullInbox();
    if (c.memos) { memos = c.memos.newValue || []; renderAll(); if (sideOpen) renderSide(); }
  });
  addEventListener('hashchange', () => location.reload());
}
let snapshotPending = '';

// 패널 메모 → 마인드맵 가지
//  짧은 한 줄 = 그 글이 가지 이름, 짧은 줄 몇 개 = 줄마다 가지, 긴 글·표 = 제목(첫 줄)이 가지 이름 + 나머지는 가지 메모
//  메모에 붙은 그림은 그 가지에 그림으로 들어간다. imgKey가 있으면(그림 하나만 끌었을 때) 그 그림만.
async function dropMemo(memoId, imgKey, overId, at) {
  memos = await loadMemos();
  const m = memos.find((x) => x.id === memoId);
  if (!m) return toast('메모를 찾지 못했어요.');
  const parentId = overId || rootOf().id; // 빈 곳에 놓으면 가운데 주제에 딸린 가지
  const pos = (i) => (at ? { x: at.x, y: at.y + i * 46 } : null);
  const picData = async (keys) => {
    const got = keys.length ? await loadMemoImgs(keys) : {};
    return keys.map((k) => ({ url: got[k], name: shotsOf(m).find((x) => x.key === k)?.name || '' })).filter((x) => x.url);
  };
  if (imgKey) {
    const list = await picData([imgKey]);
    if (!list.length) return toast('그림을 찾지 못했어요.');
    const n = overId ? byId.get(overId) : addNode(parentId, { at, text: m.name || firstLine(m.text) || '그림' });
    if (n) addImages(n.id, list);
    return;
  }
  const text = String(m.text || '').replace(/\r/g, '').trim();
  const lines = text.split('\n').map((x) => x.replace(/^\s*(?:[•\-*☐☑✓]|\d+[.)])\s*/, '').trim()).filter(Boolean);
  const table = /<table/i.test(m.html || '');
  const short = (x) => x.length <= 60;
  const pics = shotsOf(m).map((x) => x.key);
  let n;
  if (!m.name && lines.length === 1 && short(lines[0])) {
    n = addNode(parentId, { at, text: lines[0] });
  } else if (!table && lines.length <= 12 && lines.every(short) && (m.name || lines.length > 1)) {
    // 짧은 줄 몇 개: 제목이 있으면 제목 가지 아래에 줄마다, 없으면 놓은 곳 아래에 줄마다
    const head = m.name ? addNode(parentId, { at, text: m.name }) : null;
    const base = head ? head.id : parentId;
    let first = head;
    lines.forEach((l, i) => { const c = addNode(base, { text: l, at: head ? null : pos(i) }); if (!first) first = c; });
    n = first;
  } else {
    const title = m.name || firstLine(text) || (pics.length ? '그림' : '메모');
    n = addNode(parentId, { at, text: title });
    // 제목이 있으면 글 전체, 없으면 첫 줄이 이름이 됐으니 나머지 (첫 줄이 잘렸거나 표면 전체)
    const cut = !m.name && title.endsWith('…');
    const note = m.name || table || cut ? text : text.split('\n').slice(1).join('\n').trim();
    if (n && note) { n.note = note.slice(0, MINDMAP_NOTE_MAX); renderAll(); renderSel(); changed(); }
  }
  if (!n) return;
  if (pics.length) addImages(n.id, await picData(pics.slice(0, MINDMAP_NODE_IMG_MAX)));
  else toast('메모를 가지로 넣었어요. 메모는 패널에 그대로 남아 있어요.');
}
// 패널의 긴 글 → 마인드맵: 글 모양 그대로 가지로
//  글 제목 = 큰 가지, 제목1·2·3 = 그 아래 단계 가지, 목록 칸 = 가지(들여쓴 목록은 한 단계 더),
//  접기 블록 = 가지 + 속 글은 가지 메모, 문단·인용·표 = 그 위 가지의 메모, 그림 = 그 위 가지에 그림
async function dropWriting(id, overId, at) {
  const w = await loadWriting(id);
  if (!w) return toast('긴 글을 찾지 못했어요.');
  const box = document.createElement('div');
  box.innerHTML = w.html || '';
  const clean = (t) => String(t || '').replace(/\s+/g, ' ').trim();
  const root = addNode(overId || rootOf().id, { at, text: clean(w.title) || firstLine(box.innerText || box.textContent) || '긴 글' });
  if (!root) return;
  const notes = new Map(); // 가지 id → 메모 줄들
  const pics = new Map(); // 가지 id → 그림
  const addNote = (nid, t) => { if (t) { if (!notes.has(nid)) notes.set(nid, []); notes.get(nid).push(t); } };
  const stack = [{ lv: 0, id: root.id }];
  const cur = () => stack[stack.length - 1].id;
  let full = false;
  const node = (pid, text) => {
    if (full) return null;
    const n = addNode(pid, { text: text.slice(0, MINDMAP_TEXT_MAX) });
    if (!n) full = true;
    return n;
  };
  const list = (ul, pid) => {
    for (const li of ul.children) {
      if (li.tagName !== 'LI') continue;
      const own = [...li.childNodes].filter((c) => !(c.nodeType === 1 && /^(UL|OL)$/.test(c.tagName))).map((c) => c.textContent).join(' ');
      const n = node(pid, clean(own) || '·');
      if (!n) return;
      for (const sub of li.querySelectorAll(':scope > ul, :scope > ol')) list(sub, n.id);
    }
  };
  const imgsIn = (el) => [...(el.tagName === 'IMG' ? [el] : el.querySelectorAll('img'))].filter((i) => /^data:image\//.test(i.src || i.getAttribute('src') || ''));
  for (const el of box.children) {
    const tag = el.tagName;
    const h = /^H([1-3])$/.exec(tag);
    for (const im of imgsIn(el)) { const k = cur(); if (!pics.has(k)) pics.set(k, []); pics.get(k).push({ url: im.getAttribute('src'), name: im.alt || '' }); }
    if (h) {
      const lv = Number(h[1]);
      while (stack.length > 1 && stack[stack.length - 1].lv >= lv) stack.pop();
      const n = node(cur(), clean(el.textContent) || '제목');
      if (n) stack.push({ lv, id: n.id });
    } else if (tag === 'UL' || tag === 'OL') list(el, cur());
    else if (tag === 'DETAILS') {
      const sum = el.querySelector('summary');
      const n = node(cur(), clean(sum?.textContent) || '접기');
      if (n) addNote(n.id, [...el.children].filter((c) => c !== sum).map((c) => c.innerText || c.textContent).join('\n').trim());
    } else if (tag === 'TABLE') {
      addNote(cur(), [...el.rows].map((r) => [...r.cells].map((c) => clean(c.textContent)).join(' | ')).join('\n'));
    } else if (tag === 'HR') continue;
    else {
      const t = (el.innerText || el.textContent || '').trim();
      if (t) addNote(cur(), tag === 'BLOCKQUOTE' ? `“${t}”` : t);
    }
    if (full) break;
  }
  for (const [nid, arr] of notes) { const n = byId.get(nid); if (n) n.note = [n.note, arr.join('\n\n')].filter(Boolean).join('\n\n').slice(0, MINDMAP_NOTE_MAX); }
  sel = root.id;
  renderAll(); renderSel();
  // 메모 아이콘이 붙어 커진 가지까지 재고 나서, 딸린 가지들이 겹치지 않게 펴 준다
  for (const n of [...subtree(root.id)].reverse()) settle(n, false);
  renderAll(); renderSel(); changed();
  for (const [nid, list2] of pics) await addImages(nid, list2.slice(0, MINDMAP_NODE_IMG_MAX));
  setTimeout(() => ensureVisible(root), 400);
  toast(full ? `가지가 ${MINDMAP_NODE_MAX}개가 넘어 일부만 넣었어요.` : '긴 글을 가지로 넣었어요. 글은 그대로 남아 있어요.');
}
function firstLine(t) {
  const l = String(t || '').split('\n').map((x) => x.trim()).find(Boolean) || '';
  if (l.length <= 40) return l;
  // 긴 줄은 첫 문장까지(짧으면), 아니면 앞부분만
  const sent = /^.{6,40}?[.?!。](?=\s|$)/.exec(l)?.[0];
  return sent ? `${sent.replace(/[.。]$/, '')}…` : `${l.slice(0, 28).trim()}…`;
}

function onKey(e) {
  if (e.isComposing || editing) return;
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable;
  if (document.querySelector('.modal, .lightbox')) return;
  const mod = e.ctrlKey || e.metaKey;
  if (mod && /^z$/i.test(e.key) && !typing) { e.preventDefault(); if (e.shiftKey) restore(redoStack, undoStack); else restore(undoStack, redoStack); return; }
  if (mod && /^y$/i.test(e.key) && !typing) { e.preventDefault(); restore(redoStack, undoStack); return; }
  if (typing) return;
  const n = byId.get(sel);
  if (e.key === 'Escape') { if (document.querySelector('.pop')) closePop(); else if (sideOpen) closeSide(); else { sel = ''; renderSel(); } return; }
  if (mod && (e.key === '=' || e.key === '+')) { e.preventDefault(); $('z-in').click(); return; }
  if (mod && e.key === '-') { e.preventDefault(); $('z-out').click(); return; }
  if (mod && e.key === '0') { e.preventDefault(); fit(); return; }
  if (mod) return;
  if (/^f$/i.test(e.key) && !n) { fit(); return; }
  if (!n) { if (e.key.startsWith('Arrow') || e.key === 'Tab' || e.key === 'Enter') { e.preventDefault(); sel = rootOf().id; renderSel(); } return; }
  if (e.key === 'Tab') { e.preventDefault(); addNode(n.id, { edit: true }); }
  else if (e.key === 'Enter') { e.preventDefault(); if (n.parent) addNode(n.parent, { edit: true, after: n.id }); else addNode(n.id, { edit: true }); }
  else if (e.key === 'F2' || e.key === ' ') { e.preventDefault(); startEdit(n.id); }
  else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeNode(n.id); }
  else if (e.key.startsWith('Arrow')) { e.preventDefault(); move(n, e.key); }
  else if (e.key.length === 1 && !e.altKey) { e.preventDefault(); startEdit(n.id, false, e.key); }
}
// 방향키로 가지 사이 옮겨 다니기
function move(n, key) {
  const dir = sideOf(n);
  let next = null;
  const near = (list) => list.sort((a, b) => Math.abs(a.y - n.y) - Math.abs(b.y - n.y))[0];
  if (key === 'ArrowUp' || key === 'ArrowDown') {
    const pool = n.parent ? kids(n.parent).filter((k) => k.id !== n.id && sideOf(k) === sideOf(n)) : [];
    const cand = pool.filter((k) => (key === 'ArrowUp' ? k.y < n.y : k.y > n.y));
    next = cand.sort((a, b) => Math.abs(a.y - n.y) - Math.abs(b.y - n.y))[0];
  } else {
    const goingOut = (key === 'ArrowRight' ? 1 : -1) === dir;
    if (!n.parent) next = near(kids(n.id).filter((k) => (k.x >= n.x ? 1 : -1) === (key === 'ArrowRight' ? 1 : -1)));
    else next = goingOut ? near(kids(n.id)) : byId.get(n.parent);
  }
  if (next) { sel = next.id; renderSel(); ensureVisible(next); }
}
