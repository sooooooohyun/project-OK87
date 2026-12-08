// 마인드맵 저장소 (chrome.storage.local). 패널 카드 · 마인드맵 화면 · 서비스 워커가 같이 쓴다 (DOM 안 씀).
//  'mindmaps'          = [{ id, title, createdAt, updatedAt, count }]  목록 (가볍게)
//  'mindmap:<id>'      = { id, title, nodes: [가지], view: { x, y, z } }
//      가지 = { id, parent('' = 중심), text, x, y, note?, memos?: [메모 id], imgs?: [{ key, w, h, name? }] }
//  'mapImg:<맵>:<무작위>' = 가지에 붙인 그림 (dataURL). 목록과 따로 둬서 맵을 읽고 쓸 때 무겁지 않게 한다.
//  'mapInbox'          = [{ map, node, key, w, h, at }]  스크린샷처럼 다른 곳에서 찍어 보낸 그림. 마인드맵 화면이 받아서 가지에 붙인다.
import { MINDMAP_MAX, MINDMAP_TEXT_MAX } from '../../config/defaults.js';

const mapKey = (id) => `mindmap:${id}`;
const rid = () => crypto.randomUUID().replace(/-/g, '').slice(0, 10);

export async function loadMaps() {
  const { mindmaps } = await chrome.storage.local.get('mindmaps');
  return Array.isArray(mindmaps) ? mindmaps : [];
}

export async function loadMap(id) {
  const got = await chrome.storage.local.get(mapKey(id));
  return got[mapKey(id)] || null;
}

// 맵 저장 + 목록 정보(제목·가지 수·고친 시각) 맞추기
export async function saveMap(map) {
  const title = String(map.title || '').trim().slice(0, MINDMAP_TEXT_MAX) || '제목 없음';
  map.title = title;
  const list = await loadMaps();
  const i = list.findIndex((x) => x.id === map.id);
  const info = { id: map.id, title, createdAt: list[i]?.createdAt || Date.now(), updatedAt: Date.now(), count: map.nodes.length };
  if (i >= 0) list[i] = info; else list.unshift(info);
  await chrome.storage.local.set({ [mapKey(map.id)]: map, mindmaps: list });
}

// 새 맵: 가운데 가지 하나 (제목 = 가운데 가지 글)
export async function createMap(title = '') {
  const list = await loadMaps();
  if (list.length >= MINDMAP_MAX) return null;
  const t = String(title || '').trim().slice(0, MINDMAP_TEXT_MAX) || '새 마인드맵';
  const map = { id: rid(), title: t, nodes: [{ id: 'root', parent: '', text: t, x: 0, y: 0 }], view: null };
  await saveMap(map);
  return map;
}

export async function deleteMap(id) {
  const map = await loadMap(id);
  const keys = (map?.nodes || []).flatMap((n) => (n.imgs || []).map((x) => x.key));
  const { mapInbox = [] } = await chrome.storage.local.get('mapInbox');
  const list = (await loadMaps()).filter((x) => x.id !== id);
  await chrome.storage.local.set({ mindmaps: list, mapInbox: mapInbox.filter((x) => x.map !== id) });
  await chrome.storage.local.remove([mapKey(id), ...keys, ...mapInbox.filter((x) => x.map === id).map((x) => x.key)]);
}

// 맵 복제 (그림은 같이 복사)
export async function duplicateMap(id) {
  const map = await loadMap(id);
  if (!map || (await loadMaps()).length >= MINDMAP_MAX) return null;
  const copy = JSON.parse(JSON.stringify(map));
  copy.id = rid();
  copy.title = `${map.title} 복사본`.slice(0, MINDMAP_TEXT_MAX);
  const root = copy.nodes.find((n) => !n.parent);
  if (root) root.text = copy.title;
  const old = copy.nodes.flatMap((n) => (n.imgs || []).map((x) => x.key));
  const got = old.length ? await chrome.storage.local.get(old) : {};
  const put = {};
  for (const n of copy.nodes) for (const x of n.imgs || []) {
    const k = `mapImg:${copy.id}:${rid()}`;
    if (got[x.key]) put[k] = got[x.key];
    x.key = k;
  }
  if (Object.keys(put).length) await chrome.storage.local.set(put);
  await saveMap(copy);
  return copy;
}

// ── 그림 ──
export async function putMapImg(mapId, data) {
  const key = `mapImg:${mapId}:${rid()}`;
  await chrome.storage.local.set({ [key]: data });
  return key;
}
export async function loadMapImgs(keys) {
  if (!keys.length) return {};
  return chrome.storage.local.get(keys);
}
export async function removeMapImgs(keys) {
  if (keys.length) await chrome.storage.local.remove(keys);
}

// 다른 곳(스크린샷 등)에서 가지로 보낸 그림: 저장해 두고 받은 편지함에 넣는다
export async function inboxImage(mapId, nodeId, img) {
  const key = await putMapImg(mapId, img.data);
  const { mapInbox = [] } = await chrome.storage.local.get('mapInbox');
  mapInbox.push({ map: mapId, node: nodeId, key, w: img.w, h: img.h, title: String(img.title || '').slice(0, 120), url: String(img.url || '').slice(0, 500), at: Date.now() });
  await chrome.storage.local.set({ mapInbox: mapInbox.slice(-40) });
}
export async function takeInbox(mapId) {
  const { mapInbox = [] } = await chrome.storage.local.get('mapInbox');
  const mine = mapInbox.filter((x) => x.map === mapId);
  if (mine.length) await chrome.storage.local.set({ mapInbox: mapInbox.filter((x) => x.map !== mapId) });
  return mine;
}

// 마인드맵 탭 열기 (이미 열려 있으면 그 탭으로)
export async function openMap(id) {
  const base = chrome.runtime.getURL('mindmap/index.html');
  const url = `${base}#${id}`;
  const tabs = await chrome.tabs.query({});
  const same = tabs.find((t) => (t.url || '').startsWith(base) && (t.url || '').endsWith(`#${id}`));
  if (same) {
    await chrome.tabs.update(same.id, { active: true });
    await chrome.windows.update(same.windowId, { focused: true }).catch(() => {});
    return same;
  }
  return chrome.tabs.create({ url });
}
