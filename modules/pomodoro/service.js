// 포모도로 타이머 (서비스 워커). 시간은 chrome.alarms로 잰다.
// 저장: 'pomodoro' = { phase: 'work' | 'break', task, endsAt } 또는 null
import { POMODORO_WORK_MINUTES, POMODORO_BREAK_MINUTES } from '../../config/defaults.js';
import { POMODORO_LINES, NOTIFY_LINES } from '../../config/fallback-lines.js';
import { notify } from '../../background/notify.js';
import { loadPet, levelOf } from '../pet/store.js';
import { recordStudy } from '../studylog/store.js';
import { loadHabits, toggleToday } from '../habits/store.js';
import { todayStr } from '../date-utils.js';

// 연동: 집중을 끝까지 마치면, 이름이 겹치는 습관(예: 습관 "영어 공부" ↔ 집중 "영어")을 오늘 했음으로 체크
async function checkHabitFor(task) {
  const norm = (x) => String(x || '').replace(/\s+/g, '').toLowerCase();
  const t = norm(task);
  if (t.length < 2) return;
  const today = todayStr();
  for (const h of await loadHabits()) {
    const n = norm(h.text);
    if (n.length >= 2 && (t.includes(n) || n.includes(t)) && !(h.days || []).includes(today)) await toggleToday(h.id, true);
  }
}

const ALARM = 'pomodoro';

// minutes: 집중 시간(분). 안 주면 기본 25분. 휴식은 늘 기본 5분.
// allow: 이번 포모도로 동안만 열어 둔 사이트 (휴식까지 이어지고, 새로 시작하면 비움)
async function startPhase(phase, task, minutes, allow = [], open = false) {
  const min = open ? 24 * 60 : phase === 'work'
    ? Math.min(180, Math.max(1, Math.round(Number(minutes) || POMODORO_WORK_MINUTES)))
    : POMODORO_BREAK_MINUTES;
  const startedAt = Date.now();
  const endsAt = startedAt + min * 60000;
  await chrome.storage.local.set({ pomodoro: { phase, task, startedAt, endsAt, minutes: min, allow, open } });
  await chrome.alarms.create(ALARM, { when: endsAt });
}

// open: 끄라고 할 때까지 (안전하게 24시간 뒤에는 끝난다)
export async function startPomodoro(task = '', minutes, { open = false } = {}) {
  await chrome.storage.local.set({ focusPause: null }); // 새로 시작하면 "잠깐 풀기"는 없앰
  await startPhase('work', String(task).slice(0, 100), minutes, [], open);
}

export async function stopPomodoro() {
  // 집중 중에 멈추면 그때까지 한 만큼 공부 기록에 넣는다
  const { pomodoro } = await chrome.storage.local.get('pomodoro');
  if (pomodoro?.phase === 'work' && pomodoro.startedAt) {
    await recordStudy(Math.min(pomodoro.minutes || 0, (Date.now() - pomodoro.startedAt) / 60000), pomodoro.task);
  }
  await chrome.alarms.clear(ALARM);
  await chrome.storage.local.set({ pomodoro: null });
}

// speak: 캐릭터가 말 거는 함수 (scheduler.js에서 넘겨줌)
export function initPomodoro(speak) {
  chrome.alarms.onAlarm.addListener(async (alarm) => {
    if (alarm.name !== ALARM) return;
    const { pomodoro } = await chrome.storage.local.get('pomodoro');
    if (!pomodoro) return;
    if (pomodoro.phase === 'work') {
      await recordStudy(pomodoro.minutes || (pomodoro.endsAt - (pomodoro.startedAt || pomodoro.endsAt)) / 60000, pomodoro.task);
      await checkHabitFor(pomodoro.task).catch(() => {});
      const stage = await loadPet().then((p) => levelOf(p.affection).index).catch(() => 0);
      await speak(POMODORO_LINES.workDone(pomodoro.task, POMODORO_BREAK_MINUTES, stage, pomodoro.minutes));
      const n = NOTIFY_LINES.workDone(pomodoro.task, pomodoro.minutes, POMODORO_BREAK_MINUTES);
      await notify('pomodoro', n.title, n.message);
      await startPhase('break', pomodoro.task, 0, pomodoro.allow || []);
    } else {
      await speak(POMODORO_LINES.breakDone);
      const n = NOTIFY_LINES.breakDone;
      await notify('pomodoro', n.title, n.message, { label: '집중 개시', action: `focus:${encodeURIComponent(pomodoro.task || '')}` });
      await chrome.storage.local.set({ pomodoro: null });
    }
  });
}

// 이번 집중 동안만 사이트 열어 두기. site: 차단 목록에 있는 주소 (예: 'youtube.com')
// 돌려줌: 'ok' | 'already' | 'notFocusing'
export async function allowForSession(site) {
  const { pomodoro } = await chrome.storage.local.get('pomodoro');
  if (!pomodoro || pomodoro.endsAt <= Date.now()) return 'notFocusing';
  const allow = Array.isArray(pomodoro.allow) ? pomodoro.allow : [];
  if (allow.includes(site)) return 'already';
  await chrome.storage.local.set({ pomodoro: { ...pomodoro, allow: [...allow, site] } });
  return 'ok';
}
