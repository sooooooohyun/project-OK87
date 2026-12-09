// 한국 공휴일 (인터넷 안 씀). 음력 날짜는 크롬에 들어 있는 한국 음력 달력(Intl dangi)으로 계산한다.
// 포함: 신정, 설날 연휴, 삼일절, 어린이날, 부처님오신날, 현충일, 광복절, 추석 연휴, 개천절, 한글날, 성탄절, 대체공휴일
// 빠짐: 선거일, 임시공휴일 (그때그때 정해지므로)
import { toDateStr, addDays, weekdayOf } from '../date-utils.js';

const dangi = (() => { try { return new Intl.DateTimeFormat('ko-KR-u-ca-dangi', { month: 'numeric', day: 'numeric' }); } catch { return null; } })();
function lunar(ds) {
  const p = dangi.formatToParts(new Date(ds + 'T12:00:00'));
  const m = p.find((x) => x.type === 'month')?.value || '';
  return { m: Number.parseInt(m, 10), leap: /\D/.test(m), d: Number(p.find((x) => x.type === 'day')?.value) };
}
// 그 해(양력)에서 음력 m월 d일 찾기
function lunarInYear(y, m, d) {
  if (!dangi) return null;
  let ds = `${y}-01-01`;
  for (let i = 0; i < 366 && ds.startsWith(String(y)); i++, ds = addDays(ds, 1)) {
    const l = lunar(ds);
    if (!l.leap && l.m === m && l.d === d) return ds;
  }
  return null;
}

const cache = new Map();
// → Map(date → 이름)
export function holidaysOf(y) {
  if (cache.has(y)) return cache.get(y);
  const map = new Map();
  const put = (ds, name) => { if (ds) map.set(ds, map.has(ds) ? `${map.get(ds)}·${name}` : name); };
  const fixed = [['01-01', '신정'], ['03-01', '삼일절'], ['05-05', '어린이날'], ['06-06', '현충일'], ['08-15', '광복절'], ['10-03', '개천절'], ['10-09', '한글날'], ['12-25', '성탄절']];
  for (const [md, n] of fixed) put(`${y}-${md}`, n);
  const seol = lunarInYear(y, 1, 1);
  const chuseok = lunarInYear(y, 8, 15);
  const buddha = lunarInYear(y, 4, 8);
  const seolDays = seol ? [addDays(seol, -1), seol, addDays(seol, 1)] : [];
  const chuDays = chuseok ? [addDays(chuseok, -1), chuseok, addDays(chuseok, 1)] : [];
  seolDays.forEach((d) => put(d, '설날'));
  chuDays.forEach((d) => put(d, '추석'));
  put(buddha, '부처님오신날');
  // 대체공휴일
  const isOff = (d) => map.has(d) || weekdayOf(d) === 0 || weekdayOf(d) === 6;
  const nextFree = (d) => { let x = addDays(d, 1); while (isOff(x)) x = addDays(x, 1); return x; };
  const subs = [];
  // 설·추석: 연휴 중 일요일이 있거나 다른 공휴일과 겹치면 연휴 뒤 첫 평일
  for (const block of [seolDays, chuDays]) {
    if (!block.length) continue;
    const overlap = block.some((d) => weekdayOf(d) === 0 || (map.get(d) || '').includes('·'));
    if (overlap) subs.push(block[2]);
  }
  // 나머지: 토·일이거나 다른 공휴일과 겹치면 다음 평일 (현충일·신정 제외)
  for (const [md, n] of fixed) {
    if (n === '현충일' || n === '신정') continue;
    const d = `${y}-${md}`;
    if (weekdayOf(d) === 0 || weekdayOf(d) === 6 || (map.get(d) || '').includes('·')) subs.push(d);
  }
  if (buddha && (weekdayOf(buddha) === 0 || weekdayOf(buddha) === 6 || (map.get(buddha) || '').includes('·'))) subs.push(buddha);
  for (const from of [...new Set(subs)].sort()) {
    const d = nextFree(from);
    map.set(d, '대체공휴일');
  }
  const sorted = new Map([...map.entries()].sort((a, b) => a[0].localeCompare(b[0])));
  cache.set(y, sorted);
  return sorted;
}

export function holidayName(ds) {
  return holidaysOf(Number(ds.slice(0, 4))).get(ds) || '';
}
export const isWeekend = (ds) => weekdayOf(ds) === 0 || weekdayOf(ds) === 6;
export const isDayOff = (ds) => isWeekend(ds) || Boolean(holidayName(ds));

// base 이후(포함) 공휴일 목록
export function upcomingHolidays(base, days = 400) {
  const out = [];
  const y = Number(base.slice(0, 4));
  for (const yy of [y, y + 1, y + 2]) for (const [d, n] of holidaysOf(yy)) if (d >= base && out.length < 60 && d <= addDays(base, days)) out.push({ date: d, name: n });
  return out;
}

// 다음 연휴: 공휴일이 하나 이상 끼어 있는 3일 이상 쉬는 날
export function nextLongBreak(base) {
  for (const h of upcomingHolidays(base)) {
    let from = h.date, to = h.date;
    while (isDayOff(addDays(from, -1))) from = addDays(from, -1);
    while (isDayOff(addDays(to, 1))) to = addDays(to, 1);
    const len = Math.round((new Date(to) - new Date(from)) / 86400000) + 1;
    if (len >= 3 && to >= base) {
      const names = [...new Set(upcomingHolidays(from, len).filter((x) => x.date <= to).map((x) => x.name.split('·')[0]))].filter((n) => n !== '대체공휴일');
      return { from, to, len, names };
    }
  }
  return null;
}

export { toDateStr };
