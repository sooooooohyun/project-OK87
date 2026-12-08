// 클립보드 기록: 웹페이지에서 복사(Ctrl+C)한 글을 최근 순으로 모아 둔다.
// 'clipHistory' = [{ id, text, url, title, at }]  (최근 것이 앞, CLIP_KEEP개)
// 비밀번호 칸에서 복사한 건 남기지 않는다(content/pagetools.js). 카드에서 기록 끄기 가능(settings.clipHistory === false).
export const CLIP_KEEP = 40;
export const CLIP_MAX_CHARS = 4000;

export async function addClip({ text, url = '', title = '' }) {
  const t = String(text || '').trim().slice(0, CLIP_MAX_CHARS);
  if (!t) return false;
  const { clipHistory = [], settings } = await chrome.storage.local.get(['clipHistory', 'settings']);
  if (settings?.clipHistory === false) return false;
  const item = { id: `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, text: t, url: String(url).slice(0, 500), title: String(title).slice(0, 120), at: Date.now() };
  const next = [item, ...clipHistory.filter((c) => c.text !== t)].slice(0, CLIP_KEEP);
  await chrome.storage.local.set({ clipHistory: next });
  return true;
}

export async function removeClip(id) {
  const { clipHistory = [] } = await chrome.storage.local.get('clipHistory');
  await chrome.storage.local.set({ clipHistory: clipHistory.filter((c) => c.id !== id) });
}
