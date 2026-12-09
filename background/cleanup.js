// 안 쓰는 데이터 자동 정리: 확장 프로그램이 무거워지지 않게 다 쓴 임시 기록·지난 캐시를 그때그때 지운다.
//  - CLEANUP_SWEEP_MINUTES분마다 chrome.alarms로 한 번 훑고, 브라우저를 켤 때·확장을 새로 깔 때도 한 번 훑는다.
//  - 탭을 닫으면 그 탭에서 하던 스크린샷·표 고르기 기록을 바로 지운다.
//  - 사용자가 만든 것(메모·마인드맵·글·가계부·할 일·일정·설정·즐겨찾기·단어장 등)은 절대 지우지 않는다.
//    지우는 건 시간이 지나면 쓸모없는 캐시, 확인 안 누른 초안, 끝난 예약, 어디에도 안 붙은 그림뿐이다.
import { todayStr, toDateStr } from '../modules/date-utils.js';
import { sweepAiCache } from './ai-cache.js';
import {
  CLEANUP_SWEEP_MINUTES, WEATHER_KEEP_HOURS, RATES_KEEP_HOURS, TEMP_KEEP_HOURS,
  DRAFT_KEEP_MINUTES, BOOKMARK_UNDO_DAYS, ORPHAN_GRACE_HOURS
} from '../config/defaults.js';

const ALARM = 'ok87-cleanup';
const MIN = 60000;
const HOUR = 60 * MIN;
const local = chrome.storage.local;
const session = chrome.storage.session || chrome.storage.local; // 세션 저장소가 없으면 예전처럼 local에 있다
const ONCE_VERSION = 1; // 한 번만 하는 정리(없어진 기능이 남긴 것)를 바꾸면 올린다

// 지금은 없는 기능이 남긴 것: 글자 읽기(OCR) 결과 카드·엔진 데이터
async function cleanupOnce() {
  const { cleanupDone = 0 } = await local.get('cleanupDone');
  if (cleanupDone >= ONCE_VERSION) return;
  await session.remove(['ocrLast']).catch(() => {});
  await local.remove(['ocrLast']).catch(() => {});
  const { settings } = await local.get('settings');
  if (settings?.consent && 'ocrImage' in settings.consent) {
    const consent = { ...settings.consent };
    delete consent.ocrImage;
    await local.set({ settings: { ...settings, consent } });
  }
  // Tesseract.js가 언어 데이터를 넣어 두던 곳 (이 확장은 이제 IndexedDB·Cache Storage를 쓰지 않는다)
  try { if (self.indexedDB) indexedDB.deleteDatabase('keyval-store'); } catch { /* 없음 */ }
  try { if (self.caches) for (const k of await caches.keys()) await caches.delete(k); } catch { /* 없음 */ }
  await local.set({ cleanupDone: ONCE_VERSION });
}

const older = (at, ms, now) => !(Number(at) > 0) || now - Number(at) > ms;

// local 저장소의 지난 캐시·초안·끝난 예약
async function sweepLocal(now = Date.now()) {
  const keys = [
    'weather', 'airQuality', 'rates',
    'dlPick', 'penClip', 'timerDone', 'pendingMessage', 'bookmarkBackup',
    'watchDraft', 'focusPlanDraft', 'pendingAsk', 'tarotAsk',
    'focusPlan', 'strictFocus', 'focusPause', 'released', 'watchRules'
  ];
  const s = await local.get(keys);
  const drop = [];
  const put = {};
  const today = todayStr();

  // 날씨: 지난 예보는 필요 없다. 날짜가 바뀌었거나 오래됐으면 지우고, 물어보면 그때 새로 받는다
  const w = s.weather;
  if (w && (older(w.fetchedAt, WEATHER_KEEP_HOURS * HOUR, now) || toDateStr(new Date(w.fetchedAt)) !== today)) drop.push('weather');
  if (s.weather === null) drop.push('weather');
  if (s.airQuality && older(s.airQuality.at, WEATHER_KEEP_HOURS * HOUR, now)) drop.push('airQuality');
  // 환율: 통화쌍마다 하루만
  if (s.rates && typeof s.rates === 'object') {
    const live = Object.entries(s.rates).filter(([, r]) => !older(r?.at, RATES_KEEP_HOURS * HOUR, now));
    if (!live.length) drop.push('rates');
    else if (live.length !== Object.keys(s.rates).length) put.rates = Object.fromEntries(live);
  }

  // 하루 지난 임시 기록
  for (const k of ['dlPick', 'penClip', 'timerDone', 'pendingMessage']) {
    if (s[k] === null || (s[k] && older(s[k].at, TEMP_KEEP_HOURS * HOUR, now))) drop.push(k);
  }
  if (s.bookmarkBackup === null || (s.bookmarkBackup && older(s.bookmarkBackup.at, BOOKMARK_UNDO_DAYS * 24 * HOUR, now))) drop.push('bookmarkBackup');
  // 확인 안 누른 초안
  for (const k of ['watchDraft', 'focusPlanDraft', 'pendingAsk', 'tarotAsk']) {
    if (s[k] && older(s[k].at, DRAFT_KEEP_MINUTES * MIN, now)) drop.push(k);
  }
  // 끝난 집중 예약·잠깐 풀기
  for (const k of ['focusPlan', 'strictFocus', 'focusPause']) {
    if (s[k] === null || (s[k] && Number(s[k].until) > 0 && s[k].until < now)) drop.push(k);
  }
  // 사이트 제한 "오늘만 풀기": 오늘 것만 남긴다
  if (s.released && typeof s.released === 'object') {
    const live = Object.entries(s.released).filter(([, d]) => d === today);
    if (!live.length) drop.push('released');
    else if (live.length !== Object.keys(s.released).length) put.released = Object.fromEntries(live);
  }
  // 기한이 지난 조건 알림 (watch.js가 확인할 때 지우는 것과 같은 기준)
  if (Array.isArray(s.watchRules)) {
    const live = s.watchRules.filter((r) => !(Number(r?.expires) > 0 && r.expires < now));
    if (live.length !== s.watchRules.length) put.watchRules = live;
  }

  if (drop.includes('pendingMessage')) chrome.action.setBadgeText({ text: '' }).catch(() => {});
  const uniq = [...new Set(drop)];
  if (uniq.length) await local.remove(uniq);
  if (Object.keys(put).length) await local.set(put);
  return uniq.length + Object.keys(put).length;
}

// 세션 저장소: 다 끝난 고르기·생각 표시가 남아 있으면 지운다
async function sweepSession(now = Date.now()) {
  const s = await session.get(['memoShot', 'tablePick', 'aiThinking']);
  const drop = [];
  if (s.memoShot && older(s.memoShot.at, 10 * MIN, now)) drop.push('memoShot');
  if (s.tablePick && older(s.tablePick.at, 15 * MIN, now)) drop.push('tablePick');
  if (s.aiThinking && older(s.aiThinking, 5 * MIN, now)) drop.push('aiThinking');
  if (drop.length) await session.remove(drop);
  return drop.length + await sweepAiCache();
}

// 어디에도 안 붙은 그림: 메모·마인드맵이 지워지며 남은 것. 처음 본 뒤 ORPHAN_GRACE_HOURS가 지나도 그대로면 지운다
// (막 붙이는 중이라 아직 저장 전인 그림을 지우지 않으려고 한 번 더 기다린다)
async function sweepOrphans(now = Date.now()) {
  if (!local.getKeys) return 0; // Chrome 130 미만: 모든 그림을 읽어야 해서 건너뛴다
  const all = await local.getKeys();
  const imgs = all.filter((k) => k.startsWith('memoImg:') || k.startsWith('mapImg:'));
  const { memos, mapInbox = [], orphanSeen = {} } = await local.get(['memos', 'mapInbox', 'orphanSeen']);
  if (!Array.isArray(memos)) return 0; // 메모 목록을 못 읽으면 아무것도 지우지 않는다
  const keySet = new Set(all);
  const memoIds = new Set(memos.map((m) => String(m?.id)));
  const used = new Set();
  for (const m of memos) for (const x of m?.shots || []) if (x?.key) used.add(x.key);
  for (const x of mapInbox) if (x?.key) used.add(x.key);
  const orphan = imgs.filter((k) => {
    if (used.has(k)) return false;
    if (k.startsWith('memoImg:')) return !memoIds.has(k.slice(8).split(':')[0]);
    // mapImg:<맵 id>:<무작위>  맵 자체가 없을 때만 (맵 안의 남는 그림은 마인드맵 화면이 열 때 정리한다)
    return !keySet.has(`mindmap:${k.split(':')[1]}`);
  });
  const seen = {};
  const drop = [];
  for (const k of orphan) {
    const first = Number(orphanSeen[k]) || now;
    if (now - first > ORPHAN_GRACE_HOURS * HOUR) drop.push(k); else seen[k] = first;
  }
  if (drop.length) await local.remove(drop);
  if (Object.keys(seen).length) await local.set({ orphanSeen: seen });
  else if (Object.keys(orphanSeen).length) await local.remove('orphanSeen');
  return drop.length;
}

let running = null;
export function sweepNow() {
  running ||= (async () => {
    let n = 0;
    try { await cleanupOnce(); } catch (err) { console.warn('[Ok87] 정리(한 번) 오류:', err); }
    for (const f of [sweepSession, sweepLocal, sweepOrphans]) {
      try { n += await f(); } catch (err) { console.warn('[Ok87] 정리 오류:', f.name, err); }
    }
    await local.set({ cleanupAt: Date.now() }).catch(() => {});
    return n;
  })().finally(() => { running = null; });
  return running;
}

// 탭을 닫으면 그 탭의 고르기 기록을 바로 지운다
async function dropForTab(tabId) {
  const s = await session.get(['memoShot', 'tablePick']);
  const drop = ['memoShot', 'tablePick'].filter((k) => s[k]?.tabId === tabId);
  if (drop.length) await session.remove(drop);
}

export function initCleanup() {
  chrome.alarms.onAlarm.addListener((a) => { if (a.name === ALARM) sweepNow(); });
  chrome.alarms.get(ALARM).then((a) => {
    if (!a || a.periodInMinutes !== CLEANUP_SWEEP_MINUTES) chrome.alarms.create(ALARM, { delayInMinutes: 1, periodInMinutes: CLEANUP_SWEEP_MINUTES });
  }).catch(() => {});
  chrome.tabs.onRemoved.addListener((tabId) => { dropForTab(tabId).catch(() => {}); });
  chrome.runtime.onStartup.addListener(() => { sweepNow(); });
  chrome.runtime.onInstalled.addListener(() => { sweepNow(); });
}
