// 메모 연결 (제텔카스텐). DOM 안 씀: 패널 메모 카드 · 긴 글 화면이 같이 쓴다. AI 없음.
//  쪽지(노트) = 짧은 메모('m:<id>') 또는 긴 글('w:<id>')
//  연결 두 가지:
//   ① 글 안에 [[제목]] 이라고 쓰기 → 같은 제목의 메모·긴 글로 이어짐 (제목 = 메모 제목, 없으면 첫 줄)
//   ② "연결" 버튼으로 직접 잇기 → 'noteLinks' = [[from, to], ...] 에 저장
//  백링크 = 나를 가리키는 쪽지들. "연결 지도" = 이어진 쪽지로 마인드맵을 만든다.
import { loadMemos } from './store.js';
import { loadWritings, loadWriting, htmlToPlain } from '../writing/store.js';
import { createMap, saveMap, openMap } from '../mindmap/store.js';

export const LINK_RE = /\[\[([^[\]\n]{1,80})\]\]/g;
const LINKS_MAX = 2000;
const MAP_NODE_MAX = 120;

const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
export const memoTitle = (m) => (m.name || String(m.text || '').split('\n').find((x) => x.trim()) || '스크린샷 메모').trim().slice(0, 60);

// 글에서 [[제목]] 뽑기
export function parseLinks(text) {
  const out = [];
  for (const x of String(text || '').matchAll(LINK_RE)) { const t = x[1].trim(); if (t) out.push(t); }
  return out;
}

// ── 직접 이은 연결 ──
export async function loadLinks() {
  const { noteLinks } = await chrome.storage.local.get('noteLinks');
  return Array.isArray(noteLinks) ? noteLinks : [];
}
export async function addLink(from, to) {
  if (!from || !to || from === to) return;
  const list = await loadLinks();
  if (list.some(([a, b]) => (a === from && b === to) || (a === to && b === from))) return;
  list.push([from, to]);
  await chrome.storage.local.set({ noteLinks: list.slice(-LINKS_MAX) });
}
export async function removeLink(a, b) {
  const list = (await loadLinks()).filter(([x, y]) => !((x === a && y === b) || (x === b && y === a)));
  await chrome.storage.local.set({ noteLinks: list });
}

// 긴 글 본문 [[ ]] 는 고친 시각이 같으면 다시 읽지 않는다
const wCache = new Map(); // id → { at, links }
async function writingLinks(info) {
  const c = wCache.get(info.id);
  if (c && c.at === info.updatedAt) return c.links;
  const d = await loadWriting(info.id);
  const links = parseLinks(htmlToPlain(d?.html || ''));
  wCache.set(info.id, { at: info.updatedAt, links });
  return links;
}

// 전체 그래프: notes(key → { key, kind, id, title, sub }), out(key → Set), back(key → Set), byTitle(제목 → key)
export async function buildGraph(memos = null) {
  const [ms, ws, direct] = await Promise.all([memos ? memos : loadMemos(), loadWritings(), loadLinks()]);
  const notes = new Map();
  for (const m of ms) notes.set(`m:${m.id}`, { key: `m:${m.id}`, kind: 'm', id: m.id, title: memoTitle(m), sub: m.name ? String(m.text || '').slice(0, 60) : '' });
  for (const w of ws) notes.set(`w:${w.id}`, { key: `w:${w.id}`, kind: 'w', id: w.id, title: String(w.title || '제목 없음'), sub: w.preview || '' });
  // 같은 제목이 여럿이면 긴 글 → 최신 메모 순으로 먼저 잡힌 것
  const byTitle = new Map();
  for (const n of notes.values()) if (!byTitle.has(norm(n.title))) byTitle.set(norm(n.title), n.key);
  const out = new Map(), back = new Map(), typed = new Map();
  const edge = (a, b, kind) => {
    if (!notes.has(a) || !notes.has(b) || a === b) return;
    if (!out.has(a)) out.set(a, new Map());
    if (!out.get(a).has(b)) out.get(a).set(b, kind);
    if (!back.has(b)) back.set(b, new Map());
    if (!back.get(b).has(a)) back.get(b).set(a, kind);
  };
  for (const m of ms) {
    const ts = parseLinks(m.text);
    if (ts.length) typed.set(`m:${m.id}`, ts);
    for (const t of ts) edge(`m:${m.id}`, byTitle.get(norm(t)), 'typed');
  }
  const wl = await Promise.all(ws.map(writingLinks));
  ws.forEach((w, i) => { if (wl[i].length) typed.set(`w:${w.id}`, wl[i]); for (const t of wl[i]) edge(`w:${w.id}`, byTitle.get(norm(t)), 'typed'); });
  for (const [a, b] of direct) edge(a, b, 'button');
  return { notes, out, back, byTitle, typed, find: (t) => byTitle.get(norm(t)) || '' };
}

// 한 쪽지의 연결: 나가는 것(out) · 들어오는 것(back). 직접 이은 건 양쪽 다 "연결"로 본다.
export function neighborsOf(g, key) {
  const out = [...(g.out.get(key) || new Map())].map(([k, kind]) => ({ ...g.notes.get(k), via: kind }));
  const back = [...(g.back.get(key) || new Map())].map(([k, kind]) => ({ ...g.notes.get(k), via: kind }));
  return { out, back };
}

// 방향 없이 이웃
function undirected(g) {
  const adj = new Map();
  const add = (a, b) => { if (!adj.has(a)) adj.set(a, new Set()); adj.get(a).add(b); };
  for (const [a, m] of g.out) for (const b of m.keys()) { add(a, b); add(b, a); }
  return adj;
}

// ── 연결 지도: 이어진 쪽지로 마인드맵 만들기 ──
// center 가 있으면 그 쪽지를 가운데로, 없으면 "연결 지도" 아래에 이어진 묶음들을 둔다.
export async function buildLinkMap(center = '') {
  const g = await buildGraph();
  const adj = undirected(g);
  if (!adj.size || (center && !adj.has(center))) return { error: center ? '이 메모는 아직 이어진 글이 없어요.' : '아직 이어진 메모가 없어요. [[제목]] 이나 연결 버튼으로 이어 보세요.' };
  const seen = new Set();
  const tree = []; // { key, parent }
  const bfs = (start, parent) => {
    const q = [[start, parent]];
    seen.add(start);
    while (q.length && tree.length < MAP_NODE_MAX) {
      const [k, p] = q.shift();
      tree.push({ key: k, parent: p });
      for (const nb of [...(adj.get(k) || [])].sort((a, b) => (adj.get(b)?.size || 0) - (adj.get(a)?.size || 0))) {
        if (!seen.has(nb)) { seen.add(nb); q.push([nb, k]); }
      }
    }
  };
  let title;
  if (center) { title = g.notes.get(center).title; bfs(center, ''); }
  else {
    title = '연결 지도';
    // 묶음마다 가장 많이 이어진 쪽지를 묶음의 머리로
    const heads = [...adj.keys()].sort((a, b) => adj.get(b).size - adj.get(a).size);
    for (const h of heads) if (!seen.has(h) && tree.length < MAP_NODE_MAX) bfs(h, 'root');
  }
  const map = await createMap(title);
  if (!map) return { error: '마인드맵을 더 만들 수 없어요. 안 쓰는 맵을 지워 주세요.' };
  const ids = new Map();
  if (center) ids.set(center, 'root');
  const nodes = center ? [] : [map.nodes[0]];
  for (const t of tree) {
    const n = g.notes.get(t.key);
    const id = t.parent === '' ? 'root' : `z${nodes.length}`;
    ids.set(t.key, id);
    const node = { id, parent: t.parent === '' ? '' : (t.parent === 'root' ? 'root' : ids.get(t.parent)), text: n.title, x: 0, y: 0 };
    if (n.kind === 'm') node.memos = [n.id];
    else node.note = `긴 글: ${n.title}`;
    nodes.push(node);
  }
  layout(nodes);
  map.nodes = nodes;
  map.view = null;
  await saveMap(map);
  await openMap(map.id);
  return { id: map.id, count: nodes.length };
}

// 가운데를 두고 오른쪽·왼쪽 나무 (마인드맵 화면에서 "정리"로 다시 다듬을 수 있음)
function layout(nodes) {
  const kids = new Map();
  for (const n of nodes) if (n.parent) { if (!kids.has(n.parent)) kids.set(n.parent, []); kids.get(n.parent).push(n); }
  const w = (n) => Math.min(240, 36 + [...n.text].length * 13);
  const H = 38, GX = 56;
  const hOf = (n) => Math.max(H, (kids.get(n.id) || []).reduce((a, c) => a + hOf(c), 0));
  const place = (p, list, dir) => {
    let y = p.y - list.reduce((a, c) => a + hOf(c), 0) / 2;
    for (const c of list) {
      const h = hOf(c);
      c.x = p.x + dir * (w(p) / 2 + GX + w(c) / 2);
      c.y = y + h / 2;
      place(c, kids.get(c.id) || [], dir);
      y += h;
    }
  };
  const root = nodes.find((n) => !n.parent);
  const top = kids.get(root.id) || [];
  const half = top.length > 3 ? Math.ceil(top.length / 2) : top.length;
  place(root, top.slice(0, half), 1);
  place(root, top.slice(half), -1);
}
