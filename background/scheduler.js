// 알람/트리거 처리
// 주의: setInterval 대신 chrome.alarms를 쓴다. 서비스 워커가 꺼져도 알람이 다시 깨운다.
// 상태(오늘 이미 보낸 알림 등)는 전부 chrome.storage.local에 둔다.
import { initTracker } from '../modules/limiter/tracker.js';
import { getSettings } from '../config/settings.js';
import { TRIGGER_LINES, FEED_LINES } from '../config/fallback-lines.js';
import { PET_HUNGRY_ALERT } from '../config/defaults.js';
import { shouldAlertHungry, feed } from '../modules/pet/store.js';
import { loadHabits } from '../modules/habits/store.js';
import { todayStr, timeToMin } from '../modules/date-utils.js';
import { loadSchedules, schedulesOn } from '../modules/schedule/store.js';
import { loadLimits, loadUsage, usedSeconds, todayLimit } from '../modules/limiter/store.js';
import { getWeather } from '../modules/weather/service.js';
import { initPomodoro } from '../modules/pomodoro/service.js';
import { daysBetween, addDays } from '../modules/date-utils.js';

const ALARM = 'trigger-tick';
const MORNING_UNTIL = '12:00'; // 아침 인사는 이 시각 전까지만

// 캐릭터가 먼저 말 걸기: 'pendingMessage'에 적어 두면
// 페이지 위 캐릭터가 말풍선으로, 패널이 대사로 보여 준다. 툴바 아이콘에 '!' 표시.
// choices: 패널에 보여 줄 선택 버튼 [{ label, action }]
export async function speak(text, choices = []) {
  await chrome.storage.local.set({ pendingMessage: { text, choices, at: Date.now() } });
  chrome.action.setBadgeText({ text: '!' }).catch(() => {});
  chrome.action.setBadgeBackgroundColor({ color: '#e05a5a' }).catch(() => {});
}

export async function clearSpeech() {
  await chrome.storage.local.set({ pendingMessage: null });
  chrome.action.setBadgeText({ text: '' }).catch(() => {});
}

// 같은 알림을 하루에 한 번만 보내기 위한 기록
async function firedOnce(key) {
  const today = todayStr();
  const { triggerLog } = await chrome.storage.local.get('triggerLog');
  const log = triggerLog?.date === today ? triggerLog : { date: today, keys: [] };
  if (log.keys.includes(key)) return false;
  log.keys.push(key);
  await chrome.storage.local.set({ triggerLog: log });
  return true;
}

function nowMin() {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
}

export async function checkTriggers() {
  // 자리에 없으면 말 걸지 않는다
  const state = await chrome.idle.queryState(60).catch(() => 'active');
  if (state !== 'active') return;

  const { triggers: t, modules } = await getSettings();
  const now = nowMin();
  const today = todayStr();
  // 포모도로 집중 중에는 조용히 (일정 시작 전 알림만 한다)
  const { pomodoro } = await chrome.storage.local.get('pomodoro');
  const focusing = pomodoro?.phase === 'work' && pomodoro.endsAt > Date.now();

  // 날씨 캐시 갱신 (새것이면 네트워크 안 씀)
  if (modules.weather) getWeather().catch(() => {});

  // 1) 아침: 인사 + 마감·준비물 알림 + 컨디션 체크인
  if (!focusing && t.morning.on && now >= timeToMin(t.morning.time) && now < timeToMin(MORNING_UNTIL)) {
    if (await firedOnce('morning')) {
      const { todos = [] } = await chrome.storage.local.get('todos');
      const extra = [];
      // 마감이 오늘이거나 내일인 일 (남은 날 계산은 코드)
      for (const td of todos.filter((x) => x.deadline && !x.done)) {
        const n = daysBetween(today, td.date);
        if (n === 0 || n === 1) extra.push(`⏰ "${td.text}" 마감이 ${n === 0 ? '오늘' : '내일'}이에요.`);
      }
      // 오늘 챙길 준비물
      const packs = todos.filter((x) => x.date === today && !x.done && x.text.startsWith('🎒'));
      if (packs.length) extra.push(`🎒 오늘 챙길 준비물이 ${packs.length}개 있어요.`);
      return speak([TRIGGER_LINES.morning, ...extra, TRIGGER_LINES.condition].join('\n'), [
        { label: '😀 좋아요', action: 'mood:good' },
        { label: '🙂 보통', action: 'mood:ok' },
        { label: '😫 피곤해요', action: 'mood:tired' }
      ]);
    }
  }

  // 2) 일정·시간 있는 할 일 시작 전
  if (t.scheduleBefore.on) {
    const soon = [];
    if (modules.schedule) {
      for (const s of schedulesOn(await loadSchedules(), today)) {
        if (s.start) soon.push({ key: `sch:${s.id}`, title: s.title, start: s.start });
      }
    }
    if (modules.todo) {
      const { todos = [] } = await chrome.storage.local.get('todos');
      for (const td of todos) {
        if (td.date === today && td.time && !td.done) soon.push({ key: `todo:${td.id}`, title: td.text, start: td.time });
      }
    }
    for (const item of soon) {
      const left = timeToMin(item.start) - now;
      if (left > 0 && left <= t.scheduleBefore.minutes && await firedOnce(`before:${item.key}`)) {
        return speak(TRIGGER_LINES.before(item.title, item.start, left));
      }
    }
  }

  // 3) 사이트 한도 거의 다 씀
  if (!focusing && t.limitWarn.on && modules.limiter) {
    const usage = await loadUsage();
    for (const l of await loadLimits()) {
      const ratio = usedSeconds(usage, l.site) / (todayLimit(l) * 60);
      if (ratio * 100 >= t.limitWarn.percent && ratio < 1 && await firedOnce(`limit:${l.site}`)) {
        const left = Math.max(1, Math.round(todayLimit(l) * (1 - ratio)));
        return speak(TRIGGER_LINES.limitWarn(l.site, left));
      }
    }
  }

  // 4) 배고픔: 많이 배고프면 밥 달라고 하기 (포모도로 집중 중에는 조용히)
  if (!focusing && await shouldAlertHungry(PET_HUNGRY_ALERT)) {
    return speak(FEED_LINES.hungry, [{ label: '🍙 밥 주기', action: 'pet:feed' }]);
  }

  // 5) 저녁: 하루 마무리 리포트 + 이월 제안 + 내일 준비 묻기
  if (!focusing && t.evening.on && now >= timeToMin(t.evening.time)) {
    if (await firedOnce('evening')) {
      const { text, leftCount } = await buildDailyReport();
      const choices = leftCount
        ? [{ label: '내일로 옮기기', action: 'carry:tomorrow' }, { label: '그대로 둘래요', action: 'none' }]
        : [];
      return speak(text, choices);
    }
  }
}

// 하루 마무리 리포트 (숫자는 전부 코드가 센다)
export async function buildDailyReport() {
  const today = todayStr();
  const { todos = [], usage } = await chrome.storage.local.get(['todos', 'usage']);
  const mine = todos.filter((x) => x.date === today);
  const done = mine.filter((x) => x.done).length;
  const left = mine.filter((x) => !x.done && !x.deadline);
  const lines = [`📋 오늘 마무리: 할 일 ${mine.length}개 중 ${done}개 끝냈어요.`];
  if (usage?.date === today) {
    const top = Object.entries(usage.domains || {}).sort((a, b) => b[1] - a[1]).slice(0, 3)
      .filter(([, sec]) => sec >= 60);
    if (top.length) lines.push('🌐 많이 본 사이트: ' + top.map(([h, sec]) => `${h} ${Math.round(sec / 60)}분`).join(', '));
  }
  // 습관 체크 (켜져 있을 때만)
  const { modules } = await getSettings();
  if (modules.habits) {
    const habits = await loadHabits();
    const notYet = habits.filter((h) => !h.days.includes(today));
    if (habits.length) {
      lines.push(notYet.length
        ? `🔥 습관 ${habits.length}개 중 ${notYet.length}개가 남았어요 (${notYet.slice(0, 3).map((h) => h.text).join(', ')}).`
        : `🔥 오늘 습관 ${habits.length}개 다 했어요!`);
    }
  }
  if (left.length) lines.push(`못 끝낸 ${left.length}개(${left.slice(0, 3).map((x) => x.text).join(', ')})는 내일로 옮길까요?`);
  lines.push(TRIGGER_LINES.evening);
  return { text: lines.join('\n'), leftCount: left.length };
}

// 선택 버튼을 눌렀을 때 (패널 → 서비스 워커)
export async function handleChoice(action) {
  const today = todayStr();
  const { todos = [] } = await chrome.storage.local.get('todos');
  if (action === 'pet:feed') {
    const r = await feed();
    if (r.result === 'full') return { reply: FEED_LINES.full };
    if (r.result === 'noSnack') return { reply: FEED_LINES.noSnack };
    const line = FEED_LINES.fed[Math.floor(Math.random() * FEED_LINES.fed.length)];
    return { reply: r.levelUp ? `${line}\n${FEED_LINES.levelUp(r.levelUp)}` : line };
  }
  if (action.startsWith('mood:')) {
    const mood = action.slice(5);
    if (!['good', 'ok', 'tired'].includes(mood)) return { reply: '' };
    await chrome.storage.local.set({ condition: { date: today, mood } });
    const count = todos.filter((x) => x.date === today && !x.done).length;
    return { reply: TRIGGER_LINES.moodReply(mood, count) };
  }
  if (action === 'carry:tomorrow') {
    const tomorrow = addDays(today, 1);
    const moved = todos.map((x) => (x.date === today && !x.done && !x.deadline ? { ...x, date: tomorrow } : x));
    const n = moved.filter((x, i) => x.date !== todos[i].date).length;
    await chrome.storage.local.set({ todos: moved });
    return { reply: `${n}개를 내일로 옮겼어요. 푹 쉬어요!` };
  }
  // 지난 할 일·일정 정리 (패널을 열 때 물어봄)
  if (action === 'past:delete' || action === 'past:carry') {
    const { schedules = [] } = await chrome.storage.local.get('schedules');
    let next = todos;
    let carried = 0;
    if (action === 'past:carry') {
      // 못 끝낸 건 오늘로 옮기고, 끝낸 건 지운다
      next = todos.filter((x) => !(x.date < today && x.done))
        .map((x) => (x.date < today && !x.done ? (carried++, { ...x, date: today }) : x));
    } else {
      next = todos.filter((x) => !(x.date < today));
    }
    const removed = todos.length - next.length;
    const nextSchedules = schedules.filter((x) => !(x.type === 'date' && x.date < today));
    await chrome.storage.local.set({ todos: next, schedules: nextSchedules });
    const parts = [];
    if (removed) parts.push(`할 일 ${removed}개를 지웠어요`);
    if (carried) parts.push(`${carried}개는 오늘로 옮겼어요`);
    if (schedules.length !== nextSchedules.length) parts.push(`지난 일정 ${schedules.length - nextSchedules.length}개를 지웠어요`);
    return { reply: (parts.join(', ') || '정리할 게 없었어요') + '.' };
  }
  return { reply: '알겠어요!' };
}

// 지난 할 일·일정이 있는지 (패널을 열 때 하루 한 번 물어보기 위해)
export async function pastSummary() {
  const today = todayStr();
  const { todos = [], schedules = [], pastAsked } = await chrome.storage.local.get(['todos', 'schedules', 'pastAsked']);
  if (pastAsked === today) return null;
  const pastTodos = todos.filter((x) => x.date < today);
  const undone = pastTodos.filter((x) => !x.done).length;
  const pastSchedules = schedules.filter((x) => x.type === 'date' && x.date < today).length;
  if (!pastTodos.length && !pastSchedules) return null;
  await chrome.storage.local.set({ pastAsked: today });
  const parts = [];
  if (pastTodos.length) parts.push(`지난 할 일 ${pastTodos.length}개${undone ? `(못 끝낸 것 ${undone}개)` : ''}`);
  if (pastSchedules) parts.push(`지난 일정 ${pastSchedules}개`);
  const choices = [{ label: '🗑️ 지우기', action: 'past:delete' }];
  if (undone) choices.push({ label: '못 끝낸 건 오늘로', action: 'past:carry' });
  choices.push({ label: '그대로 두기', action: 'none' });
  return { text: `${parts.join(', ')}가 있어요. 정리할까요?`, choices };
}

// 휴식 알림: 1분마다 불려서 쉬지 않고 쓴 시간을 센다 (알람에서만 부름)
async function tickRest() {
  const { triggers: t } = await getSettings();
  const state = await chrome.idle.queryState(60).catch(() => 'active');
  const { restStreak, pomodoro } = await chrome.storage.local.get(['restStreak', 'pomodoro']);
  const now = Date.now();
  // 포모도로를 하고 있으면 휴식 시간이 따로 있으니 휴식 알림은 세지 않는다
  if (pomodoro) {
    await chrome.storage.local.set({ restStreak: { minutes: 0, lastAt: now } });
    return;
  }
  // 자리를 비웠거나 컴퓨터가 잠들었다 깨면(3분 넘게 틈) 처음부터 센다
  if (state !== 'active' || !restStreak || now - restStreak.lastAt > 3 * 60000) {
    await chrome.storage.local.set({ restStreak: { minutes: 0, lastAt: now } });
    return;
  }
  const minutes = restStreak.minutes + 1;
  if (t.rest.on && minutes >= t.rest.minutes) {
    await chrome.storage.local.set({ restStreak: { minutes: 0, lastAt: now } });
    await speak(TRIGGER_LINES.rest(minutes));
    return;
  }
  await chrome.storage.local.set({ restStreak: { minutes, lastAt: now } });
}

export function initScheduler() {
  initTracker(); // 사이트 사용 시간 재기 (1분마다)
  initPomodoro(speak); // 포모도로 끝나면 말 걸기
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name !== ALARM) return;
    checkTriggers().catch((err) => console.warn('[Ok87] 트리거 오류:', err));
    tickRest().catch((err) => console.warn('[Ok87] 휴식 알림 오류:', err));
  });
  chrome.alarms.get(ALARM).then((a) => {
    if (!a) chrome.alarms.create(ALARM, { periodInMinutes: 1 });
  });
  // 할 일·일정이 바뀌면 1분 기다리지 않고 바로 확인 (곧 시작하는 일을 방금 넣은 경우)
  chrome.storage.onChanged.addListener((changes) => {
    if (changes.todos || changes.schedules) {
      checkTriggers().catch((err) => console.warn('[Ok87] 트리거 오류:', err));
    }
  });
}
