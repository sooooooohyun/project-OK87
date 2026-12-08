// 형광펜: 웹페이지에서 칠한 문장을 페이지 주소별로 저장한다. 다시 들어가면 content/pagetools.js가 다시 칠한다.
// 'highlights' = { [페이지키]: { url, title, at, items: [{ id, text, pre, suf, at }] } }
//   pre/suf: 같은 문장이 여러 번 나올 때 제자리를 찾으려고 앞뒤 글자 몇 개를 같이 적어 둔다.
import { addMemo } from '../memo/store.js';

export const HL_MAX_PAGES = 200;
export const HL_MAX_ITEMS = 100;
export const HL_MAX_CHARS = 1000;

// 주소에서 # 뒤는 뺀다 (같은 글의 목차 이동은 같은 페이지)
export function pageKey(url) {
  try { const u = new URL(url); return u.origin + u.pathname + u.search; } catch { return ''; }
}

async function load() {
  const { highlights = {} } = await chrome.storage.local.get('highlights');
  return highlights;
}

export async function addHighlight(url, title, item) {
  const key = pageKey(url);
  const text = String(item?.text || '').trim().slice(0, HL_MAX_CHARS);
  if (!key || !text) return null;
  const all = await load();
  const page = all[key] || { url: key, title: '', items: [] };
  const hl = { id: String(item.id || `h${Date.now().toString(36)}`).slice(0, 40), text, pre: String(item.pre || '').slice(-24), suf: String(item.suf || '').slice(0, 24), at: Date.now() };
  page.items = [...page.items.filter((x) => x.id !== hl.id), hl].slice(-HL_MAX_ITEMS);
  page.title = String(title || page.title || '').slice(0, 200);
  page.at = Date.now();
  all[key] = page;
  // 오래된 페이지부터 정리
  const keys = Object.keys(all).sort((a, b) => (all[b].at || 0) - (all[a].at || 0));
  for (const k of keys.slice(HL_MAX_PAGES)) delete all[k];
  await chrome.storage.local.set({ highlights: all });
  return hl;
}

export async function removeHighlight(url, id) {
  const key = pageKey(url);
  const all = await load();
  if (!all[key]) return;
  all[key].items = all[key].items.filter((x) => x.id !== id);
  if (!all[key].items.length) delete all[key];
  await chrome.storage.local.set({ highlights: all });
}

export async function removePage(key) {
  const all = await load();
  delete all[key];
  await chrome.storage.local.set({ highlights: all });
}

// 한 페이지의 형광펜을 메모 하나로 모은다 (칠한 순서대로)
export async function highlightsToMemo(url) {
  const key = pageKey(url);
  const page = (await load())[key];
  if (!page?.items?.length) return null;
  const text = page.items.map((x) => `· ${x.text}`).join('\n');
  return addMemo({ text, url: page.url, title: page.title || page.url });
}
