// 사이트 사용 시간 제한 저장소와 계산 (서비스 워커, 패널, 오버레이가 같이 씀)
// 저장 (chrome.storage.local):
//   'limits'   = [{ id, site, minutes, todayMinutes, todayDate }]  // todayMinutes: 오늘만 다른 허용 시간
//   'usage'    = { date: 'YYYY-MM-DD', domains: { 'm.youtube.com': 초, ... } }
//   'released' = { 'youtube.com': 'YYYY-MM-DD' }  // 그 날 해제 버튼을 누른 사이트
import { todayStr } from '../date-utils.js';
import { LIMITER_DEFAULT_SITES } from '../../config/defaults.js';

// 사용자가 쓴 주소를 "youtube.com" 모양으로 정리. 틀리면 ""
export function normalizeSite(input) {
  let s = String(input ?? '').trim().toLowerCase();
  s = s.replace(/^[a-z]+:\/\//, '').split(/[/?#:]/)[0].replace(/^www\./, '');
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s) ? s : '';
}

// 주소의 호스트가 그 사이트(또는 하위 주소)인지. m.youtube.com → youtube.com 맞음
export function matchSite(hostname, site) {
  const h = String(hostname || '').replace(/^www\./, '');
  return h === site || h.endsWith('.' + site);
}

export function clampMinutes(n) {
  const m = Math.round(Number(n));
  return Number.isFinite(m) && m >= 1 && m <= 1440 ? m : 0;
}

export async function loadLimits() {
  const { limits } = await chrome.storage.local.get('limits');
  if (Array.isArray(limits)) return limits;
  // 처음이면 기본 사이트로 채운다
  return LIMITER_DEFAULT_SITES.map((x) => ({ id: crypto.randomUUID(), site: x.site, minutes: x.minutes }));
}
export async function saveLimits(limits) {
  await chrome.storage.local.set({ limits });
}

export async function loadUsage() {
  const { usage } = await chrome.storage.local.get('usage');
  return usage?.date === todayStr() ? usage : { date: todayStr(), domains: {} };
}

export async function loadReleased() {
  const { released } = await chrome.storage.local.get('released');
  return released || {};
}

// 오늘 허용 시간(분)
export function todayLimit(limit) {
  return limit.todayDate === todayStr() && limit.todayMinutes ? limit.todayMinutes : limit.minutes;
}

// 오늘 그 사이트에서 쓴 시간(초). 하위 주소까지 합친다.
export function usedSeconds(usage, site) {
  if (usage?.date !== todayStr()) return 0;
  return Object.entries(usage.domains || {})
    .filter(([host]) => matchSite(host, site))
    .reduce((sum, [, sec]) => sum + sec, 0);
}

// 이 호스트가 지금 막혀야 하는지. 막히면 그 제한 항목을, 아니면 null
export function blockedLimit(hostname, { limits, usage, released }) {
  const today = todayStr();
  return limits.find((l) =>
    matchSite(hostname, l.site) &&
    released[l.site] !== today &&
    usedSeconds(usage, l.site) >= todayLimit(l) * 60) || null;
}

// 제한 추가/변경. 같은 사이트가 있으면 시간만 바꾼다.
// todayOnly면 오늘만 적용 (기본 허용 시간은 그대로)
export async function setLimit(site, minutes, todayOnly = false) {
  const limits = await loadLimits();
  let item = limits.find((l) => l.site === site);
  if (!item) {
    item = { id: crypto.randomUUID(), site, minutes, createdAt: Date.now() };
    limits.push(item);
  }
  if (todayOnly) {
    item.todayMinutes = minutes;
    item.todayDate = todayStr();
  } else {
    item.minutes = minutes;
    delete item.todayMinutes;
    delete item.todayDate;
  }
  await saveLimits(limits);
}
