// 고정 일정 저장소. 할 일 모듈(달력, 겹침 경고)도 이 파일을 쓴다.
// 저장: chrome.storage.local의 'schedules' = [{
//   id, title,
//   type: 'weekly' | 'date',
//   days: [0~6],        // weekly: 요일 (0=일 … 6=토)
//   interval: 1,        // weekly: 몇 주마다 (1=매주, 2=2주마다)
//   anchor: 'YYYY-MM-DD', // weekly: 반복 기준 날짜 (이 날이 있는 주부터 센다)
//   from: 'YYYY-MM-DD' | 없음, // weekly: 이 날부터 시작 ("내일부터 매일 3시 운동")
//   date: 'YYYY-MM-DD', // date: 그 날 하루 (endDate가 있으면 시작 날짜)
//   endDate: 'YYYY-MM-DD' | 없음, // date: 여러 날 일정(여행 등)의 마지막 날
//   start: 'HH:MM' | '', end: 'HH:MM' | '',
//   createdAt
// }]
import {
  todayStr, validDate, validTime, weekdayOf, daysBetween, addDays, timeToMin, WEEKDAY_KO, formatKo
} from '../date-utils.js';
import { TODO_MAX_LENGTH } from '../../config/defaults.js';

export async function loadSchedules() {
  const { schedules } = await chrome.storage.local.get('schedules');
  return Array.isArray(schedules) ? schedules : [];
}

export async function saveSchedules(schedules) {
  await chrome.storage.local.set({ schedules });
}

// 들어온 값을 검사해서 깨끗한 일정으로 만든다. 틀리면 null
export function normalizeSchedule(raw) {
  const title = String(raw?.title ?? '').trim().slice(0, TODO_MAX_LENGTH);
  if (!title) return null;
  const start = validTime(raw?.start);
  let end = validTime(raw?.end);
  if (start && end && timeToMin(end) <= timeToMin(start)) end = ''; // 끝이 시작보다 빠르면 버림
  if (raw?.type === 'weekly') {
    const days = [...new Set((raw.days || []).map(Number))]
      .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
      .sort();
    if (!days.length) return null;
    const interval = Math.min(Math.max(Number(raw.interval) || 1, 1), 8);
    const anchor = validDate(raw.anchor) || todayStr();
    const from = validDate(raw.from, { minDays: -1, maxDays: 366 });
    return { type: 'weekly', title, days, interval, anchor, start, end, ...(from ? { from } : {}) };
  }
  if (raw?.type === 'date') {
    const date = validDate(raw.date, { minDays: -1, maxDays: 366 });
    if (!date) return null;
    // 여러 날 일정: 끝 날짜가 시작보다 뒤이고 60일 안쪽일 때만
    const endDate = validDate(raw.endDate, { minDays: -1, maxDays: 430 });
    if (endDate && endDate > date && daysBetween(date, endDate) <= 60) return { type: 'date', title, date, endDate, start, end };
    return { type: 'date', title, date, start, end };
  }
  return null;
}

// 같은 일정이면 합친다 (같은 이름·시간의 매주 일정은 요일을 합침)
export async function addSchedule(item) {
  const all = await loadSchedules();
  const same = all.find((s) =>
    s.type === item.type && s.title === item.title && s.start === item.start && s.end === item.end &&
    (item.type === 'date' ? s.date === item.date && (s.endDate || '') === (item.endDate || '') : s.interval === item.interval));
  if (same) {
    if (item.type === 'weekly') same.days = [...new Set([...same.days, ...item.days])].sort();
  } else {
    all.push({ id: crypto.randomUUID(), ...item, createdAt: Date.now() });
  }
  await saveSchedules(all);
}

export async function deleteSchedule(id) {
  await saveSchedules((await loadSchedules()).filter((s) => s.id !== id));
}

export function isDailySchedule(s) {
  const days = new Set((s?.days || []).map(Number));
  return s?.type === 'weekly' && (Number(s.interval) || 1) === 1
    && days.size === 7 && [0, 1, 2, 3, 4, 5, 6].every((day) => days.has(day));
}

// 이 일정이 그 날짜에 있는지
export function occursOn(s, dateStr) {
  if (s.type === 'date') return s.endDate ? dateStr >= s.date && dateStr <= s.endDate : s.date === dateStr;
  if (s.from && dateStr < s.from) return false; // 시작 날짜 전에는 없음
  if (!s.days.includes(weekdayOf(dateStr))) return false;
  if (s.interval <= 1) return true;
  // 기준 날짜가 있는 주(일요일 시작)부터 몇 주 지났는지 세서 interval로 나눈다
  const anchorWeekStart = addDays(s.anchor, -weekdayOf(s.anchor));
  const weeks = Math.floor(daysBetween(anchorWeekStart, dateStr) / 7);
  return weeks >= 0 && weeks % s.interval === 0;
}

// 그 날짜의 일정 목록 (시간 순)
export function schedulesOn(schedules, dateStr) {
  return schedules
    .filter((s) => occursOn(s, dateStr))
    .sort((a, b) => (a.start || '99').localeCompare(b.start || '99'));
}

// 이 시각이 그 날 일정 시간과 겹치면 그 일정을 돌려준다
export function conflictAt(schedules, dateStr, time) {
  if (!time) return null;
  const t = timeToMin(time);
  return schedulesOn(schedules, dateStr).find((s) =>
    s.start && s.end && t >= timeToMin(s.start) && t < timeToMin(s.end)) || null;
}

// 사람이 읽기 쉬운 설명: "매주 월·화 13:00~16:00", "12월 11일 (금) 종일"
export function describeSchedule(s) {
  const time = s.start ? `${s.start}${s.end ? '~' + s.end : ''}` : '종일';
  if (s.type === 'date' && s.endDate) return `${formatKo(s.date)} ~ ${formatKo(s.endDate)} (${daysBetween(s.date, s.endDate) + 1}일) ${time}`;
  if (s.type === 'date') return `${formatKo(s.date)} ${time}`;
  const every = s.interval > 1 ? `${s.interval}주마다` : '매주';
  return `${s.from && s.from > todayStr() ? formatKo(s.from) + '부터 ' : ''}${every} ${s.days.map((d) => WEEKDAY_KO[d]).join('·')} ${time}`;
}
