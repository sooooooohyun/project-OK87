// AI 결과 잠깐 저장해 두기 (같은 요청이면 AI를 다시 부르지 않아서 요청·토큰 절약)
// 세션 저장소에 둔다: 브라우저를 끄면 사라지고, 웹페이지 스크립트에는 알림이 가지 않는다.
const area = chrome.storage.session || chrome.storage.local;
const KEY = 'aiCache';
const MAX_ENTRIES = 30;

// 짧은 해시 (같은 글인지 비교용, 보안용 아님)
export function hashText(text) {
  let h = 2166136261;
  const s = String(text);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return `${(h >>> 0).toString(36)}${s.length.toString(36)}`;
}

export async function cacheGet(key) {
  try {
    const { [KEY]: c = {} } = await area.get(KEY);
    const e = c[key];
    return e && e.until > Date.now() ? e.value : null;
  } catch { return null; }
}

export async function cacheSet(key, value, minutes) {
  try {
    const { [KEY]: c = {} } = await area.get(KEY);
    const now = Date.now();
    const kept = Object.entries(c).filter(([, e]) => e.until > now).sort((a, b) => b[1].until - a[1].until).slice(0, MAX_ENTRIES - 1);
    await area.set({ [KEY]: Object.fromEntries([...kept, [key, { until: now + minutes * 60000, value }]]) });
  } catch { /* 저장 실패해도 기능에는 지장 없음 */ }
}
