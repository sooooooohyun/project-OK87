// 메모 저장소. 저장: 'memos' = [{ id, text, url, title, createdAt }] (최신이 앞)
import { MEMO_MAX, MEMO_MAX_LENGTH } from '../../config/defaults.js';

export async function loadMemos() {
  const { memos } = await chrome.storage.local.get('memos');
  return Array.isArray(memos) ? memos : [];
}

export async function addMemo({ text, url = '', title = '' }) {
  const clean = String(text ?? '').trim().slice(0, MEMO_MAX_LENGTH);
  if (!clean) return;
  const memos = await loadMemos();
  memos.unshift({ id: crypto.randomUUID(), text: clean, url: String(url).slice(0, 500), title: String(title).slice(0, 200), createdAt: Date.now() });
  await chrome.storage.local.set({ memos: memos.slice(0, MEMO_MAX) });
}

export async function deleteMemo(id) {
  await chrome.storage.local.set({ memos: (await loadMemos()).filter((m) => m.id !== id) });
}
