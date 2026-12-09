// AI 결과 잠깐 저장해 두기 (같은 요청이면 AI를 다시 부르지 않아서 요청·토큰 절약)
// 세션 저장소에 둔다: 브라우저를 끄면 사라지고, 웹페이지 스크립트에는 알림이 가지 않는다.
// 개수(AI_CACHE_MAX_ENTRIES)와 전체 크기(AI_CACHE_MAX_CHARS)를 넘으면 곧 끝나는 것부터 뺀다. 지난 것은 cleanup.js가 주기적으로 지운다.
import { AI_CACHE_MAX_ENTRIES, AI_CACHE_MAX_CHARS } from '../config/defaults.js';

const area = chrome.storage.session || chrome.storage.local;
const KEY = 'aiCache';
const DEAD_PREFIXES = ['ocr:']; // 지금은 없는 기능(글자 읽기)이 남긴 것

// 짧은 해시 (같은 글인지 비교용, 보안용 아님)
export function hashText(text) {
  let h = 2166136261;
  const s = String(text);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return `${(h >>> 0).toString(36)}${s.length.toString(36)}`;
}

// 지난 것·없는 기능 것을 빼고, 개수·크기 상한에 맞춘다 (남은 시간이 긴 것부터 남김)
function prune(entries, now, room = 0, reserve = 0) {
  const live = entries
    .filter(([k, e]) => e && e.until > now && !DEAD_PREFIXES.some((p) => k.startsWith(p)))
    .sort((a, b) => b[1].until - a[1].until)
    .slice(0, Math.max(0, AI_CACHE_MAX_ENTRIES - room));
  const out = [];
  let size = 0;
  for (const kv of live) {
    const n = JSON.stringify(kv[1].value ?? '').length;
    if (size + n > AI_CACHE_MAX_CHARS - reserve) continue;
    size += n;
    out.push(kv);
  }
  return out;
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
    const n = JSON.stringify(value ?? '').length;
    if (n > AI_CACHE_MAX_CHARS / 2) return; // 너무 큰 결과는 담지 않는다
    const { [KEY]: c = {} } = await area.get(KEY);
    const now = Date.now();
    // 새 결과는 꼭 남기고, 남은 자리에 예전 것을 채운다
    const kept = prune(Object.entries(c).filter(([k]) => k !== key), now, 1, n);
    await area.set({ [KEY]: Object.fromEntries([[key, { until: now + minutes * 60000, value }], ...kept]) });
  } catch { /* 저장 실패해도 기능에는 지장 없음 */ }
}

// 주기 정리: 지난 것 빼기. 돌려줌: 뺀 개수
export async function sweepAiCache() {
  try {
    const { [KEY]: c } = await area.get(KEY);
    if (!c) return 0;
    const before = Object.keys(c).length;
    const kept = prune(Object.entries(c), Date.now());
    if (!kept.length) await area.remove(KEY);
    else if (kept.length !== before) await area.set({ [KEY]: Object.fromEntries(kept) });
    return before - kept.length;
  } catch { return 0; }
}
