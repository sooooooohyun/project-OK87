// 메모 저장소 (chrome.storage.local)
//  'memos'       = [{ id, name?, text, html?, url, title, createdAt, updatedAt?, folder?, pinned?, shots? }] (최신이 앞)
//                  text = 맨 글자(검색·퀴즈·할 일용), html = 꾸민 글(굵게·목록 등, 패널에서만 씀)
//                  shots = [{ key, w, h, fmt?, name? }] 스크린샷·그림 여러 장. fmt = 원래 형식(MIME, 끌어다 놓은 그림만), name = 원래 파일 이름 (예전 메모의 img: { w, h } 는 'memoImg:<id>' 한 장)
//  'memoFolders' = [{ id, name }]
//  'memoImg:…'   = 스크린샷 (webp dataURL) · 끌어다 놓은 그림 (원본 형식 dataURL). 목록과 따로 둬서 목록을 읽고 쓸 때 무겁지 않게 한다.
import { MEMO_MAX, MEMO_MAX_LENGTH, MEMO_FOLDER_MAX } from '../../config/defaults.js';

const imgKey = (id) => `memoImg:${id}`;
const HTML_MAX = 20000;
const MEMO_NAME_MAX = 60;

// 메모의 스크린샷 목록 (예전 형식 img 도 같이)
export function shotsOf(m) {
  if (Array.isArray(m?.shots)) return m.shots;
  return m?.img ? [{ key: imgKey(m.id), w: m.img.w, h: m.img.h }] : [];
}
// 저장할 사진 정보 (원래 형식·이름은 끌어다 놓은 그림만 있음)
function shotEntry(key, img) {
  const e = { key, w: img.w, h: img.h };
  if (img.fmt) e.fmt = String(img.fmt).slice(0, 40);
  if (img.name) e.name = String(img.name).slice(0, 60);
  return e;
}
const shotKeys = (list) => list.flatMap((m) => shotsOf(m).map((x) => x.key));

export async function loadMemos() {
  const { memos } = await chrome.storage.local.get('memos');
  return Array.isArray(memos) ? memos : [];
}

// 넘치면 오래된 것부터 지운다 (고정한 메모는 남김). 지워지는 메모의 사진도 같이 지운다.
async function saveMemos(memos) {
  let drop = [];
  if (memos.length > MEMO_MAX) {
    const keep = new Set(memos.filter((m) => m.pinned).map((m) => m.id));
    for (const m of memos) if (!m.pinned && keep.size < MEMO_MAX) keep.add(m.id);
    drop = memos.filter((m) => !keep.has(m.id));
    memos = memos.filter((m) => keep.has(m.id));
  }
  await chrome.storage.local.set({ memos });
  const imgs = shotKeys(drop);
  if (imgs.length) await chrome.storage.local.remove(imgs);
}

// img: { data: dataURL, w, h } (스크린샷 메모일 때만). 돌려줌: 새 메모 또는 null
// name = 메모 제목 (사용자가 붙이는 이름, 없어도 됨). title 은 저장한 웹페이지 제목이라 따로 둔다.
export async function addMemo({ text, html = '', url = '', title = '', folder = '', img = null, name = '' }) {
  const clean = String(text ?? '').trim().slice(0, MEMO_MAX_LENGTH);
  const nm = String(name ?? '').trim().slice(0, MEMO_NAME_MAX);
  if (!clean && !img && !nm) return null;
  const memos = await loadMemos();
  const memo = {
    id: crypto.randomUUID(), text: clean,
    url: String(url).slice(0, 500), title: String(title).slice(0, 200),
    createdAt: Date.now(), folder: String(folder || '')
  };
  if (html) memo.html = String(html).slice(0, HTML_MAX);
  if (nm) memo.name = nm;
  if (img) memo.shots = [shotEntry(imgKey(memo.id), img)];
  memos.unshift(memo);
  // 사진을 먼저 넣어야 목록이 바뀌어 다시 그릴 때 사진이 보인다
  if (img) await chrome.storage.local.set({ [imgKey(memo.id)]: img.data });
  await saveMemos(memos);
  return memo;
}

export async function updateMemo(id, patch) {
  const memos = await loadMemos();
  const m = memos.find((x) => x.id === id);
  if (!m) return;
  if ('text' in patch) {
    const t = String(patch.text ?? '').trim().slice(0, MEMO_MAX_LENGTH);
    const nm = 'name' in patch ? String(patch.name ?? '').trim() : (m.name || '');
    if (!t && !shotsOf(m).length && !nm) return deleteMemo(id); // 글·제목을 다 지우면 메모도 지운다
    const h = 'html' in patch ? String(patch.html || '').slice(0, HTML_MAX) : m.html;
    if (t !== m.text || (h || '') !== (m.html || '')) {
      if (m.text) m.updatedAt = Date.now(); // 빈 스크린샷 메모에 처음 적는 건 "수정"이 아님
      m.text = t;
      if (h) m.html = h; else delete m.html;
    }
  } else if ('html' in patch) {
    m.html = String(patch.html || '').slice(0, HTML_MAX); // 체크 칸만 바꿀 때 (글자는 그대로)
  }
  if ('name' in patch) {
    const nm = String(patch.name ?? '').trim().slice(0, MEMO_NAME_MAX);
    if (nm !== (m.name || '')) { if (m.text || m.name) m.updatedAt = Date.now(); if (nm) m.name = nm; else delete m.name; }
  }
  if ('folder' in patch) m.folder = String(patch.folder || '');
  if ('pinned' in patch) m.pinned = Boolean(patch.pinned);
  await saveMemos(memos);
}

export async function deleteMemo(id) {
  const memos = await loadMemos();
  const m = memos.find((x) => x.id === id);
  await chrome.storage.local.set({ memos: memos.filter((x) => x.id !== id) });
  const keys = m ? shotKeys([m]) : [];
  if (keys.length) await chrome.storage.local.remove(keys);
}

// 여러 개 한 번에 지우기 (선택 삭제)
export async function deleteMemos(ids) {
  const set = new Set(ids);
  const memos = await loadMemos();
  const gone = memos.filter((m) => set.has(m.id));
  await chrome.storage.local.set({ memos: memos.filter((m) => !set.has(m.id)) });
  const keys = shotKeys(gone);
  if (keys.length) await chrome.storage.local.remove(keys);
}

// 이미 있는 메모에 스크린샷 한 장 더 붙이기. img: { data, w, h }
export async function attachShot(id, img) {
  const memos = await loadMemos();
  const m = memos.find((x) => x.id === id);
  if (!m || !img?.data) return null;
  const key = `memoImg:${id}:${Date.now().toString(36)}`;
  await chrome.storage.local.set({ [key]: img.data });
  m.shots = [...shotsOf(m), shotEntry(key, img)].slice(-12);
  delete m.img;
  m.updatedAt = Date.now();
  await saveMemos(memos);
  return m;
}

export async function removeShot(id, key) {
  const memos = await loadMemos();
  const m = memos.find((x) => x.id === id);
  if (!m) return;
  m.shots = shotsOf(m).filter((x) => x.key !== key);
  delete m.img;
  await chrome.storage.local.remove(key);
  if (!m.shots.length && !m.text) return deleteMemo(id);
  await saveMemos(memos);
}

// 사진 여러 장 한 번에 읽기 (저장 키로) → { key: dataURL }
export async function loadMemoImgs(keys) {
  if (!keys.length) return {};
  const got = await chrome.storage.local.get(keys);
  const out = {};
  for (const k of keys) if (got[k]) out[k] = got[k];
  return out;
}

// ── 폴더 ──
export async function loadFolders() {
  const { memoFolders } = await chrome.storage.local.get('memoFolders');
  return Array.isArray(memoFolders) ? memoFolders : [];
}

export async function addFolder(name) {
  const n = String(name ?? '').trim().slice(0, 20);
  if (!n) return null;
  const folders = await loadFolders();
  const same = folders.find((f) => f.name === n);
  if (same) return same;
  if (folders.length >= MEMO_FOLDER_MAX) return null;
  const f = { id: crypto.randomUUID().slice(0, 8), name: n };
  await chrome.storage.local.set({ memoFolders: [...folders, f] });
  return f;
}

export async function renameFolder(id, name) {
  const n = String(name ?? '').trim().slice(0, 20);
  if (!n) return;
  const folders = await loadFolders();
  const f = folders.find((x) => x.id === id);
  if (f) { f.name = n; await chrome.storage.local.set({ memoFolders: folders }); }
}

// 폴더를 지우면 안의 메모는 지우지 않고 "폴더 없음"으로 옮긴다
export async function deleteFolder(id) {
  const folders = (await loadFolders()).filter((f) => f.id !== id);
  const memos = (await loadMemos()).map((m) => (m.folder === id ? { ...m, folder: '' } : m));
  await chrome.storage.local.set({ memoFolders: folders, memos });
}

// ── 여러 개 한 번에 (선택 모드 아래 바) ──
// 폴더 옮기기 · 고정하기. 돌려줌: 바뀐 개수
export async function moveMemos(ids, folder) {
  const set = new Set(ids);
  const memos = await loadMemos();
  let n = 0;
  for (const m of memos) if (set.has(m.id) && (m.folder || '') !== String(folder || '')) { m.folder = String(folder || ''); n++; }
  if (n) await saveMemos(memos);
  return n;
}
export async function pinMemos(ids, pinned) {
  const set = new Set(ids);
  const memos = await loadMemos();
  for (const m of memos) if (set.has(m.id)) m.pinned = Boolean(pinned);
  await saveMemos(memos);
}

// 합치기: 가장 오래된 메모 하나에 글·사진을 모으고 나머지는 지운다.
// text · html 은 패널이 만들어 넘긴다 (html 은 DOM이 있어야 만들 수 있어서). 돌려줌: 남은 메모 또는 null
export async function mergeMemos(ids, { text, html = '' }) {
  const set = new Set(ids);
  const memos = await loadMemos();
  const picked = memos.filter((m) => set.has(m.id)).sort((a, b) => a.createdAt - b.createdAt);
  if (picked.length < 2) return null;
  const t = String(text ?? '').trim();
  if (t.length > MEMO_MAX_LENGTH) return null;
  const [keep, ...rest] = picked;
  keep.text = t;
  if (html && html.length <= HTML_MAX) keep.html = html; else delete keep.html;
  if (!keep.name) { const nm = rest.find((m) => m.name)?.name; if (nm) keep.name = nm; }
  if (!keep.url) { const s = rest.find((m) => m.url); if (s) { keep.url = s.url; keep.title = s.title || ''; } }
  if (!keep.folder) keep.folder = rest.find((m) => m.folder)?.folder || '';
  if (rest.some((m) => m.pinned)) keep.pinned = true;
  const allShots = picked.flatMap(shotsOf);
  keep.shots = allShots.slice(0, 12);
  if (!keep.shots.length) delete keep.shots;
  delete keep.img;
  keep.updatedAt = Date.now();
  const gone = new Set(rest.map((m) => m.id));
  await chrome.storage.local.set({ memos: memos.filter((m) => !gone.has(m.id)) });
  const extra = allShots.slice(12).map((x) => x.key);
  if (extra.length) await chrome.storage.local.remove(extra);
  // 직접 이은 연결도 남은 메모로 옮긴다
  const { noteLinks } = await chrome.storage.local.get('noteLinks');
  if (Array.isArray(noteLinks) && noteLinks.length) {
    const to = (k) => (k.startsWith('m:') && gone.has(k.slice(2)) ? `m:${keep.id}` : k);
    const seen = new Set();
    const next = [];
    for (const [a, b] of noteLinks) {
      const x = to(a), y = to(b), k = [x, y].sort().join('|');
      if (x === y || seen.has(k)) continue;
      seen.add(k); next.push([x, y]);
    }
    await chrome.storage.local.set({ noteLinks: next });
  }
  return keep;
}
