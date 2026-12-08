// 긴 글 저장소 (chrome.storage.local). 패널 메모 카드의 "긴 글" · 글쓰기 화면 · 서비스 워커가 같이 쓴다 (DOM 안 씀).
//  'writings'      = [{ id, title, createdAt, updatedAt, chars, preview }]  목록 (가볍게)
//  'writing:<id>'  = { id, title, html }  본문 (그림은 html 안에 dataURL 로 들어 있음)
// 짧은 메모('memos')와 따로 둔다: 긴 글은 몇만 자가 될 수 있어서 메모 목록을 무겁게 하지 않으려고.
import { WRITING_MAX, WRITING_HTML_MAX } from '../../config/defaults.js';

const docKey = (id) => `writing:${id}`;
const rid = () => crypto.randomUUID().replace(/-/g, '').slice(0, 10);
const TITLE_MAX = 120;

export async function loadWritings() {
  const { writings } = await chrome.storage.local.get('writings');
  return Array.isArray(writings) ? writings : [];
}

export async function loadWriting(id) {
  const got = await chrome.storage.local.get(docKey(id));
  return got[docKey(id)] || null;
}

// html 에서 맨 글자 뽑기 (DOM 없이: 서비스 워커에서도 씀)
export function htmlToPlain(html) {
  return String(html || '')
    .replace(/<img\b[^>]*>/gi, ' ')
    .replace(/<(br|\/p|\/h[1-6]|\/li|\/div|\/blockquote|\/pre|\/tr|hr)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n').trim();
}

// 본문 저장 + 목록 정보(제목·글자 수·첫 줄) 맞추기
export async function saveWriting(doc) {
  const title = String(doc.title || '').trim().slice(0, TITLE_MAX) || '제목 없음';
  const html = String(doc.html || '').slice(0, WRITING_HTML_MAX);
  const plain = htmlToPlain(html);
  const list = await loadWritings();
  const i = list.findIndex((x) => x.id === doc.id);
  const info = {
    id: doc.id, title, createdAt: list[i]?.createdAt || Date.now(), updatedAt: Date.now(),
    chars: plain.replace(/\s/g, '').length, preview: plain.replace(/\s+/g, ' ').slice(0, 80)
  };
  if (i >= 0) list.splice(i, 1);
  list.unshift(info);
  await chrome.storage.local.set({ [docKey(doc.id)]: { id: doc.id, title, html }, writings: list });
  return info;
}

export async function createWriting(title = '', html = '') {
  const list = await loadWritings();
  if (list.length >= WRITING_MAX) return null;
  const doc = { id: rid(), title: String(title || '').trim().slice(0, TITLE_MAX), html };
  await saveWriting(doc);
  return doc;
}

export async function deleteWriting(id) {
  const list = (await loadWritings()).filter((x) => x.id !== id);
  await chrome.storage.local.set({ writings: list });
  await chrome.storage.local.remove(docKey(id));
}

export async function duplicateWriting(id) {
  const doc = await loadWriting(id);
  if (!doc) return null;
  return createWriting(`${doc.title} 복사본`, doc.html);
}

// 넓은 새 탭에서 열기 (이미 열려 있으면 그 탭으로)
export async function openWriting(id) {
  const base = chrome.runtime.getURL('writer/index.html');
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

// 글쓰기 화면 주소인지 (보완 요청을 그 탭으로 보낼 때)
export function writingIdFromUrl(url) {
  const base = chrome.runtime.getURL('writer/index.html');
  if (!String(url || '').startsWith(base)) return null;
  return decodeURIComponent(String(url).split('#')[1] || '');
}
