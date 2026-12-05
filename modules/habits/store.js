// 습관 체크 저장소. 'habits' = [{ id, text, days: ['YYYY-MM-DD', ...], createdAt }]
// 연속 기록(🔥)은 코드가 계산한다.
import { HABIT_MAX, HABIT_MAX_LENGTH } from '../../config/defaults.js';
import { todayStr, addDays } from '../date-utils.js';

export async function loadHabits() {
  const { habits } = await chrome.storage.local.get('habits');
  return Array.isArray(habits) ? habits : [];
}

async function saveHabits(habits) {
  await chrome.storage.local.set({ habits });
}

// 습관 추가. 같은 이름이 있으면 추가하지 않는다. 돌려줌: 추가된 습관 또는 null
export async function addHabit(text) {
  const t = String(text || '').trim().slice(0, HABIT_MAX_LENGTH);
  if (!t) return null;
  const habits = await loadHabits();
  if (habits.length >= HABIT_MAX || habits.some((h) => h.text === t)) return null;
  const habit = { id: crypto.randomUUID(), text: t, days: [], createdAt: Date.now() };
  await saveHabits([...habits, habit]);
  return habit;
}

export async function deleteHabit(id) {
  await saveHabits((await loadHabits()).filter((h) => h.id !== id));
}

// 오늘 체크 켜기/끄기
export async function toggleToday(id, on) {
  const today = todayStr();
  const habits = await loadHabits();
  const h = habits.find((x) => x.id === id);
  if (!h) return;
  const days = new Set(h.days);
  if (on) days.add(today); else days.delete(today);
  h.days = [...days].sort().slice(-400); // 최근 400일만 보관
  await saveHabits(habits);
}

// 연속 기록: 오늘(안 했으면 어제)부터 거꾸로 하루씩 이어진 날 수
export function streakOf(habit, today = todayStr()) {
  const days = new Set(habit.days);
  let d = days.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (days.has(d)) { n += 1; d = addDays(d, -1); }
  return n;
}

// 가장 길었던 연속 기록
export function bestStreakOf(habit) {
  const sorted = [...habit.days].sort();
  let best = 0; let run = 0; let prev = null;
  for (const d of sorted) {
    run = prev && addDays(prev, 1) === d ? run + 1 : 1;
    best = Math.max(best, run);
    prev = d;
  }
  return best;
}
