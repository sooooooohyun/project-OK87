// 알람/트리거 처리
// 주의: setInterval 대신 chrome.alarms를 쓴다. 서비스 워커가 꺼져도 알람이 다시 깨운다.
// 상태(오늘 이미 보낸 알림 등)는 전부 chrome.storage.local에 둔다.
import { initTracker, update as updateTracker } from '../modules/limiter/tracker.js';
import { getSettings } from '../config/settings.js';
import { userNameOf } from '../config/user-name.js';
import { TRIGGER_LINES, FEED_LINES, TIMER_LINES, POMODORO_LINES, NOTIFY_LINES } from '../config/fallback-lines.js';
import { notify } from './notify.js';
import { PET_HUNGRY_ALERT } from '../config/defaults.js';
import { shouldAlertHungry, dropSnack, loadPet, levelOf, dailyVisit } from '../modules/pet/store.js';
import { loadHabits } from '../modules/habits/store.js';
import { PACKING_TEMPLATES, weatherItems } from '../config/templates.js';
import { forecastFor } from '../modules/weather/service.js';
import { validDate, formatKo } from '../modules/date-utils.js';
import { todayStr, timeToMin } from '../modules/date-utils.js';
import { loadSchedules, schedulesOn } from '../modules/schedule/store.js';
import { loadLimits, loadUsage, usedSeconds, todayLimit } from '../modules/limiter/store.js';
import { getWeather } from '../modules/weather/service.js';
import { initPomodoro, startPomodoro } from '../modules/pomodoro/service.js';
import { initTimer, startTimer } from '../modules/timer/service.js';
import { formatDuration } from '../modules/timer/duration.js';
import { studyAction } from './study-actions.js';
import { deviceAction } from './device-actions.js';
import { dueWords } from '../modules/vocab/store.js';
import { daysBetween, addDays } from '../modules/date-utils.js';
import { checkDdays } from './dday-alert.js';

const ALARM = 'trigger-tick';
// 1분마다 바뀌는 숫자(휴식·물 알림 카운터)는 세션 저장소에 둔다.
// local에 쓰면 열린 모든 탭의 스크립트가 매분 깨어나서 낭비다.
const TICK_AREA = chrome.storage.session || chrome.storage.local;
const MORNING_UNTIL = '12:00'; // 아침 인사는 이 시각 전까지만

// 캐릭터가 먼저 말 걸기: 'pendingMessage'에 적어 두면
// 페이지 위 캐릭터가 말풍선으로, 패널이 대사로 보여 준다. 툴바 아이콘에 '!' 표시.
// choices: 패널에 보여 줄 선택 버튼 [{ label, action }]
export async function speak(text, choices = []) {
  await chrome.storage.local.set({ pendingMessage: { text, choices, at: Date.now() } });
  chrome.action.setBadgeText({ text: '!' }).catch(() => {});
  chrome.action.setBadgeBackgroundColor({ color: '#3b5287' }).catch(() => {});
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
  const { triggers: t } = await getSettings();
  const now = nowMin();
  const today = todayStr();
  checkDdays().catch(() => {}); // D-day 당일·D+ 반복 알림, 지난 D- 정리
  // 오늘 처음 자리에 있으면: 접속 기록 (호감도는 조용히 오른다)
  if (state === 'active') dailyVisit().catch(() => {});
  // 자리를 비웠어도 일정 시작 전 알림은 OK87 창 알림으로 보낸다
  if (state !== 'active') {
    const item = t.scheduleBefore.on && await nextSoon(t, now, today);
    if (item) await notifyBefore(item, now);
    return;
  }
  // 포모도로 집중 중에는 조용히 (일정 시작 전 알림만 한다)
  // 집중 예약(focusPlan)이 걸려 있는 동안도 조용히 (예약 직후에 하루 마무리가 끼어들던 문제)
  const { pomodoro, focusPlan } = await chrome.storage.local.get(['pomodoro', 'focusPlan']);
  const focusing = (pomodoro?.phase === 'work' && pomodoro.endsAt > Date.now()) || (focusPlan && focusPlan.from <= Date.now() && focusPlan.until > Date.now());

  // 날씨 캐시 갱신 (새것이면 네트워크 안 씀)
  getWeather().catch(() => {});

  // 1) 아침: 인사 + 마감·준비물 알림 + 컨디션 체크인
  if (!focusing && t.morning.on && now >= timeToMin(t.morning.time) && now < timeToMin(MORNING_UNTIL)) {
    if (await firedOnce('morning')) {
      const { todos = [] } = await chrome.storage.local.get('todos');
      const extra = [];
      // 마감이 오늘이거나 내일인 일 (남은 날 계산은 코드)
      for (const td of todos.filter((x) => x.deadline && !x.done)) {
        const n = daysBetween(today, td.date);
        if (n === 0 || n === 1) extra.push(`[알림] "${td.text}" 마감 ${n === 0 ? '금일' : '내일'}입니다.`);
      }
      // 오늘 챙길 준비물
      const packs = todos.filter((x) => x.date === today && !x.done && x.text.startsWith('🎒'));
      if (packs.length) extra.push(`금일 준비물 ${packs.length}건 확인 필요.`);
      const morning = TRIGGER_LINES.morning(await stageNow(), {
        ...(await morningSeen(today, now)),
        schedules: schedulesOn(await loadSchedules(), today).length,
        todos: todos.filter((x) => x.date === today && !x.done).length,
        name: await userNameOf(await getSettings())
      });
      return speak([morning, ...extra, TRIGGER_LINES.condition].join('\n'), [
        { label: '좋아요', action: 'mood:good' },
        { label: '보통', action: 'mood:ok' },
        { label: '피곤해요', action: 'mood:tired' }
      ]);
    }
  }

  // 2) 일정·시간 있는 할 일 시작 전
  if (t.scheduleBefore.on) {
    const item = await nextSoon(t, now, today);
    if (item) {
      await notifyBefore(item, now);
      return speak(TRIGGER_LINES.before(item.title, item.start, timeToMin(item.start) - now));
    }
  }

  // 3) 사이트 한도 거의 다 씀
  if (!focusing && t.limitWarn.on) {
    const usage = await loadUsage();
    for (const l of await loadLimits()) {
      const ratio = usedSeconds(usage, l.site) / (todayLimit(l) * 60);
      if (ratio * 100 >= t.limitWarn.percent && ratio < 1 && await firedOnce(`limit:${l.site}`)) {
        const left = Math.max(1, Math.round(todayLimit(l) * (1 - ratio)));
        return speak(TRIGGER_LINES.limitWarn(l.site, left, usedSeconds(usage, l.site) / 60));
      }
    }
  }

  // 4) 배고픔: 많이 배고프면 밥 달라고 하기 (포모도로 집중 중에는 조용히)
  if (!focusing && await shouldAlertHungry(PET_HUNGRY_ALERT)) {
    const pet = await loadPet();
    const hours = (Date.now() - (pet.lastFedAt || Date.now())) / 3600000;
    return speak(FEED_LINES.hungry(levelOf(pet.affection).index, hours), [{ label: '간식 놓아 주기', action: 'pet:feed' }]);
  }

  // 5) 저녁: 하루 마무리 리포트 + 이월 제안 + 내일 준비 묻기
  if (!focusing && t.evening.on && now >= timeToMin(t.evening.time)) {
    if (await firedOnce('evening')) {
      const { text, leftCount, empty } = await buildDailyReport();
      if (empty) return; // 오늘 할 일·습관·사용 기록이 하나도 없으면 "0건 중 0건" 마무리는 보내지 않는다
      const choices = leftCount
        ? [{ label: '내일로 옮기기', action: 'carry:tomorrow' }, { label: '그대로 둘래요', action: 'none' }]
        : [];
      return speak(text, choices);
    }
  }
}

// 곧 시작하는 일정·시간 있는 할 일 하나 (보낸 적 없는 것만. 고르면 보냄으로 기록)
async function nextSoon(t, now, today) {
  const soon = [];
  for (const s of schedulesOn(await loadSchedules(), today)) {
    if (s.start) soon.push({ key: `sch:${s.id}`, title: s.title, start: s.start });
  }
  const { todos = [] } = await chrome.storage.local.get('todos');
  for (const td of todos) {
    if (td.date === today && td.time && !td.done) soon.push({ key: `todo:${td.id}`, title: td.text, start: td.time });
  }
  for (const item of soon) {
    const left = timeToMin(item.start) - now;
    if (left > 0 && left <= t.scheduleBefore.minutes && await firedOnce(`before:${item.key}`)) return item;
  }
  return null;
}

async function notifyBefore(item, now) {
  const n = NOTIFY_LINES.before(item.title, item.start, timeToMin(item.start) - now);
  await notify('schedule', n.title, n.message).catch(() => {});
}

// 지금 호감도 단계 0~3
async function stageNow() {
  return loadPet().then((p) => levelOf(p.affection).index).catch(() => 0);
}

// 아침 인사 때 접속 시각 기록 + 어제와 비교 (분 단위, 어제 기록 없으면 diff = null)
async function morningSeen(today, nowMin) {
  const { morningSeen: prev } = await chrome.storage.local.get('morningSeen');
  const yesterday = addDays(today, -1);
  const diff = prev?.date === yesterday && typeof prev.min === 'number' ? nowMin - prev.min : null;
  await chrome.storage.local.set({ morningSeen: { date: today, min: nowMin } });
  const time = `${String(Math.floor(nowMin / 60)).padStart(2, '0')}:${String(nowMin % 60).padStart(2, '0')}`;
  return { time, diff };
}

// 하루 마무리 리포트 (숫자는 전부 코드가 센다)
export async function buildDailyReport() {
  const today = todayStr();
  const { todos = [], usage } = await chrome.storage.local.get(['todos', 'usage']);
  const mine = todos.filter((x) => x.date === today);
  const done = mine.filter((x) => x.done).length;
  const left = mine.filter((x) => !x.done && !x.deadline);
  const lines = mine.length ? [`금일 마무리: 할 일 ${mine.length}건 중 ${done}건 처리. 처리율 ${Math.round((done / mine.length) * 100)}%입니다.`] : ['금일 마무리.'];
  if (usage?.date === today) {
    const top = Object.entries(usage.domains || {}).sort((a, b) => b[1] - a[1]).slice(0, 3)
      .filter(([, sec]) => sec >= 60);
    if (top.length) lines.push('사용 시간 상위: ' + top.map(([h, sec]) => `${h} ${Math.round(sec / 60)}분`).join(', '));
  }
  // 습관 체크 (켜져 있을 때만)
  {
    const habits = await loadHabits();
    const notYet = habits.filter((h) => !h.days.includes(today));
    if (habits.length) {
      lines.push(notYet.length
        ? `습관 ${habits.length}건 중 ${notYet.length}건 미기록 (${notYet.slice(0, 3).map((h) => h.text).join(', ')}).`
        : `습관 ${habits.length}건 전부 기록되었습니다.`);
    }
  }
  if (left.length) lines.push(`미처리 ${left.length}건(${left.slice(0, 3).map((x) => x.text).join(', ')}). 내일로 이월하시겠습니까?`);
  const empty = lines.length === 1 && !mine.length; // 할 일도, 사용 기록도, 습관도 없음
  lines.push(TRIGGER_LINES.evening);
  return { text: lines.join('\n'), leftCount: left.length, empty };
}

// 선택 버튼을 눌렀을 때 (패널 → 서비스 워커)
// 저녁(오후 6시 이후)에 하루 한 번: 복습할 단어가 있으면 알려 주기
async function tickVocab() {
  if (new Date().getHours() < 18) return;
  const today = todayStr();
  const { vocabRemind } = await chrome.storage.local.get('vocabRemind');
  if (vocabRemind === today) return;
  const n = (await dueWords()).length;
  if (!n) return;
  await chrome.storage.local.set({ vocabRemind: today });
  await speak(`[알림] 금일 복습 단어 ${n}개. 5분이면 처리됩니다.`, [
    { label: '복습하기', action: 'vocab:review' }, { label: '단어 퀴즈', action: 'quiz:vocab' }, { label: '나중에', action: 'none' }
  ]);
}

export async function handleChoice(action) {
  const today = todayStr();
  const { todos = [] } = await chrome.storage.local.get('todos');
  // 일정에 여행·시험 등이 있을 때 "챙길 목록 만들어 줄까요?" → 응
  if (action.startsWith('pack:')) return makePackingList(action.slice(5));
  if (action === 'water:done' || action === 'rest:done') {
    const lines = action === 'water:done' ? TRIGGER_LINES.waterDone : TRIGGER_LINES.restDone;
    return { reply: lines[Math.floor(Math.random() * lines.length)] };
  }
  if (action === 'pet:feed') {
    return { reply: FEED_LINES.dropReply(await dropSnack()) };
  }
  // 공부 (퀴즈 답, 단어 복습 등)
  const st = (await deviceAction(action)) || (await studyAction(action));
  if (st) return st;
  // "15분" 되묻기의 선택 버튼 / 타이머 끝 "한 번 더"
  if (action.startsWith('ask:')) {
    await chrome.storage.local.remove('pendingAsk');
    const [, kind, n] = action.split(':');
    const sec = Number(n) || 0;
    if (kind === 'pomo' && sec) {
      const min = Math.max(1, Math.round(sec / 60));
      await startPomodoro('', min);
      return { reply: POMODORO_LINES.started('', min) };
    }
    if (kind === 'timer' && sec) {
      const real = await startTimer(sec);
      return { reply: TIMER_LINES.started('', formatDuration(real)) };
    }
    return { reply: '확인. 필요하시면 부르십시오.' };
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
    return { reply: `${n}건 내일로 이월했습니다. …충분히 쉬십시오.` };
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
    const nextSchedules = schedules.filter((x) => !(x.type === 'date' && (x.endDate || x.date) < today));
    await chrome.storage.local.set({ todos: next, schedules: nextSchedules });
    const parts = [];
    if (removed) parts.push(`할 일 ${removed}개를 지웠어요`);
    if (carried) parts.push(`${carried}개는 오늘로 옮겼어요`);
    if (schedules.length !== nextSchedules.length) parts.push(`지난 일정 ${schedules.length - nextSchedules.length}개를 지웠어요`);
    return { reply: (parts.join(', ') || '정리할 게 없었어요') + '.' };
  }
  return { reply: '알겠어요!' };
}

// 준비물 목록을 할 일(🎒)로 넣는다. arg: "템플릿|시작 날짜|목적지"
// 넣는 날: 시작 전날 (전날이 이미 지났으면 시작 날). 여행이면 목적지 날씨를 보고 더한다.
async function makePackingList(arg) {
  const [tplId, start, place = ''] = arg.split('|');
  const tpl = PACKING_TEMPLATES[tplId];
  const startDate = validDate(start, { minDays: 0, maxDays: 366 });
  if (!tpl || !startDate) return { reply: '준비물 목록을 못 만들었어요. 준비물 체크에서 직접 만들어 주세요.' };
  const today = todayStr();
  const day = addDays(startDate, -1) >= today ? addDays(startDate, -1) : startDate;
  let items = [...tpl.items];
  let note = '';
  if (tpl.askPlace && place) {
    const w = await forecastFor(place, startDate);
    if (w) { items = items.concat(weatherItems(w)); note = ` ${w.city} 날씨(${w.min}°~${w.max}°)도 봤어요.`; }
  }
  const { todos = [] } = await chrome.storage.local.get('todos');
  let added = 0;
  for (const text of items) {
    const t = `🎒 ${text}`;
    if (todos.some((x) => x.date === day && x.text === t)) continue;
    todos.push({ id: crypto.randomUUID(), date: day, time: '', text: t, deadline: false, done: false, createdAt: Date.now() });
    added += 1;
  }
  await chrome.storage.local.set({ todos });
  return { reply: `${formatKo(day)} 할 일에 준비물 ${added}개를 넣었어요.${note} 필요 없는 건 지워 주세요.` };
}

// 지난 할 일·일정이 있는지 (패널을 열 때 하루 한 번 물어보기 위해)
export async function pastSummary() {
  const today = todayStr();
  const { todos = [], schedules = [], pastAsked } = await chrome.storage.local.get(['todos', 'schedules', 'pastAsked']);
  if (pastAsked === today) return null;
  const pastTodos = todos.filter((x) => x.date < today);
  const undone = pastTodos.filter((x) => !x.done).length;
  const pastSchedules = schedules.filter((x) => x.type === 'date' && (x.endDate || x.date) < today).length;
  if (!pastTodos.length && !pastSchedules) return null;
  await chrome.storage.local.set({ pastAsked: today });
  const parts = [];
  if (pastTodos.length) parts.push(`지난 할 일 ${pastTodos.length}개${undone ? `(못 끝낸 것 ${undone}개)` : ''}`);
  if (pastSchedules) parts.push(`지난 일정 ${pastSchedules}개`);
  const choices = [{ label: '지우기', action: 'past:delete' }];
  if (undone) choices.push({ label: '못 끝낸 건 오늘로', action: 'past:carry' });
  choices.push({ label: '그대로 두기', action: 'none' });
  return { text: `${parts.join(', ')}가 있어요. 정리할까요?`, choices };
}

// 휴식 알림: 1분마다 불려서 쉬지 않고 쓴 시간을 센다 (알람에서만 부름)
async function tickRest() {
  const { triggers: t } = await getSettings();
  const state = await chrome.idle.queryState(60).catch(() => 'active');
  const { restStreak } = await TICK_AREA.get('restStreak');
  const { pomodoro } = await chrome.storage.local.get('pomodoro');
  const now = Date.now();
  // 포모도로를 하고 있으면 휴식 시간이 따로 있으니 휴식 알림은 세지 않는다
  if (pomodoro) {
    await TICK_AREA.set({ restStreak: { minutes: 0, lastAt: now } });
    return;
  }
  // 자리를 비웠거나 컴퓨터가 잠들었다 깨면(3분 넘게 틈) 처음부터 센다
  if (state !== 'active' || !restStreak || now - restStreak.lastAt > 3 * 60000) {
    await TICK_AREA.set({ restStreak: { minutes: 0, lastAt: now } });
    return;
  }
  const minutes = restStreak.minutes + 1;
  if (t.rest.on && minutes >= t.rest.minutes) {
    await TICK_AREA.set({ restStreak: { minutes: 0, lastAt: now } });
    const n = NOTIFY_LINES.rest(minutes);
    await notify('rest', n.title, n.message, { label: '했어요', action: 'rest:done' }).catch(() => {});
    return true;
  }
  await TICK_AREA.set({ restStreak: { minutes, lastAt: now } });
  return false;
}

// 물 마시기 알림: 컴퓨터를 쓰는 동안(자리 비움 제외) 1분씩 센다.
// 포모도로 집중 중에는 말하지 않고 기다렸다가 끝나면 알려 준다.
async function tickWater() {
  const { triggers: t } = await getSettings();
  if (!t.water?.on) return;
  const state = await chrome.idle.queryState(60).catch(() => 'active');
  if (state !== 'active') return;
  const { waterMinutes = 0 } = await TICK_AREA.get('waterMinutes');
  const { pomodoro } = await chrome.storage.local.get('pomodoro');
  const minutes = waterMinutes + 1;
  const focusing = pomodoro?.phase === 'work' && pomodoro.endsAt > Date.now();
  if (minutes >= t.water.minutes && !focusing) {
    await TICK_AREA.set({ waterMinutes: 0 });
    await notify('water', NOTIFY_LINES.water.title, NOTIFY_LINES.water.message, { label: '마셨어요', action: 'water:done' }).catch(() => {});
    return;
  }
  await TICK_AREA.set({ waterMinutes: minutes });
}

export function initScheduler() {
  initTracker(); // 사이트 사용 시간 재기 (탭 바뀜 + 아래 1분 알람)
  initPomodoro(speak); // 포모도로 끝나면 말 걸기
  initTimer(speak); // 타이머 끝나면 말 걸기
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name !== ALARM) return;
    updateTracker(); // 사이트 사용 시간도 같은 알람에서 잰다 (서비스 워커를 1분에 한 번만 깨움)
    checkTriggers().catch((err) => console.warn('[Ok87] 트리거 오류:', err));
    tickVocab().catch(() => {});
    // 스트레칭과 물 알림이 같은 분에 겹치면 스트레칭만 (물은 다음 분에)
    tickRest()
      .then((spoke) => (spoke ? null : tickWater()))
      .catch((err) => console.warn('[Ok87] 휴식·물 알림 오류:', err));
  });
  chrome.alarms.get(ALARM).then((a) => {
    if (!a) chrome.alarms.create(ALARM, { periodInMinutes: 1 });
  });
  // 예전 버전이 local에 두던 1분 카운터 정리 (없으면 아무 일도 안 일어남)
  if (chrome.storage.session) chrome.storage.local.remove(['tracking', 'restStreak', 'waterMinutes', 'aiNoThinking']).catch(() => {});
  // 할 일·일정이 바뀌면 1분 기다리지 않고 바로 확인 (곧 시작하는 일을 방금 넣은 경우)
  chrome.storage.onChanged.addListener((changes) => {
    if (changes.todos || changes.schedules) {
      checkTriggers().catch((err) => console.warn('[Ok87] 트리거 오류:', err));
    }
  });
}
