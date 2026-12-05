// 포모도로 타이머 (서비스 워커). 시간은 chrome.alarms로 잰다.
// 저장: 'pomodoro' = { phase: 'work' | 'break', task, endsAt } 또는 null
import { POMODORO_WORK_MINUTES, POMODORO_BREAK_MINUTES } from '../../config/defaults.js';
import { POMODORO_LINES } from '../../config/fallback-lines.js';

const ALARM = 'pomodoro';

async function startPhase(phase, task) {
  const minutes = phase === 'work' ? POMODORO_WORK_MINUTES : POMODORO_BREAK_MINUTES;
  const endsAt = Date.now() + minutes * 60000;
  await chrome.storage.local.set({ pomodoro: { phase, task, endsAt } });
  await chrome.alarms.create(ALARM, { when: endsAt });
}

export async function startPomodoro(task = '') {
  await chrome.storage.local.set({ focusPause: null }); // 새로 시작하면 "잠깐 풀기"는 없앰
  await startPhase('work', String(task).slice(0, 100));
}

export async function stopPomodoro() {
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
      await speak(POMODORO_LINES.workDone(pomodoro.task, POMODORO_BREAK_MINUTES));
      await startPhase('break', pomodoro.task);
    } else {
      await speak(POMODORO_LINES.breakDone);
      await chrome.storage.local.set({ pomodoro: null });
    }
  });
}
