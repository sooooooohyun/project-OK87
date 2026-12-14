// D-day. 'ddays' = [{ id, title, date, mode: 'down'|'up', remind: 'none'|'100'|'year' }]
//  - down(기본): 그 날까지 D-n. D-DAY 당일에만 알림, 날이 지나면 바로 삭제된다.
//  - up: 그 날부터 D+n(며칠째). 중요한 날이면 remind로 100일마다 / 매년 알림.
import { todayStr, daysBetween, parseDateStr } from '../date-utils.js';

export async function loadDdays() {
  const { ddays } = await chrome.storage.local.get('ddays');
  return Array.isArray(ddays) ? ddays : [];
}
export async function addDday(title, date, { mode = 'down', remind = 'none' } = {}) {
  const t = String(title || '').trim().slice(0, 40);
  if (!t || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !parseDateStr(date)) return false;
  // 지난 날을 D-로 세는 건 의미가 없으니 D+로 바꿔 둔다
  const m = mode === 'up' || date < todayStr() ? 'up' : 'down';
  const r = m === 'up' && (remind === '100' || remind === 'year') ? remind : 'none';
  const list = (await loadDdays()).filter((x) => !(x.title === t && x.date === date));
  list.push({ id: crypto.randomUUID(), title: t, date, mode: m, remind: r });
  list.sort((a, b) => a.date.localeCompare(b.date));
  await chrome.storage.local.set({ ddays: list.slice(0, 30) });
  return true;
}
export async function deleteDday(id) {
  await chrome.storage.local.set({ ddays: (await loadDdays()).filter((x) => x.id !== id) });
}
// D-day 당일이 지난 D-(카운트다운) 항목은 지운다 (D+ 항목은 그대로)
export async function cleanupDdays() {
  const today = todayStr();
  const list = await loadDdays();
  const keep = list.filter((x) => x.mode === 'up' || x.date >= today);
  if (keep.length !== list.length) await chrome.storage.local.set({ ddays: keep });
  return list.length - keep.length;
}
// 오늘 알려 줄 것: D-DAY 당일, D+ 100일마다, 매년 기념일
export function dueDdays(list, today = todayStr()) {
  const out = [];
  for (const x of list) {
    const diff = daysBetween(today, x.date);
    if (x.mode !== 'up') { if (diff === 0) out.push({ id: x.id, text: `${x.title} D-DAY입니다.` }); continue; }
    const n = -diff;
    if (n <= 0) continue;
    if (x.remind === '100' && n % 100 === 0) out.push({ id: x.id, text: `${x.title} D+${n}일입니다.` });
    if (x.remind === 'year' && x.date.slice(5) === today.slice(5)) out.push({ id: x.id, text: `${x.title} ${Number(today.slice(0, 4)) - Number(x.date.slice(0, 4))}주년입니다. (D+${n})` });
  }
  return out;
}
// D-3, D-DAY, D+2
export function ddayLabel(diff) { return diff === 0 ? 'D-DAY' : diff > 0 ? `D-${diff}` : `D+${-diff}`; }
export const REMIND_LABEL = { '100': '100일마다', year: '매년' };
