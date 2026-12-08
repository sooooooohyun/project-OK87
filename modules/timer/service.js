// 일반 타이머 (서비스 워커). 포모도로와 따로 돈다. 시간은 chrome.alarms로 잰다.
// 저장: 'timer' = { label, startedAt, endsAt, seconds } 또는 null
import { TIMER_LINES, NOTIFY_LINES } from '../../config/fallback-lines.js';
import { notify } from '../../background/notify.js';
import { formatDuration } from './duration.js';

const ALARM = 'ok87-timer';
export const TIMER_MAX_SECONDS = 24 * 3600;

export async function startTimer(seconds, label = '') {
  const sec = Math.min(TIMER_MAX_SECONDS, Math.max(30, Math.round(Number(seconds) || 0)));
  const startedAt = Date.now();
  const endsAt = startedAt + sec * 1000;
  await chrome.storage.local.set({ timer: { label: String(label).slice(0, 60), startedAt, endsAt, seconds: sec } });
  await chrome.alarms.create(ALARM, { when: endsAt });
  return sec;
}

export async function stopTimer() {
  const { timer } = await chrome.storage.local.get('timer');
  await chrome.alarms.clear(ALARM);
  await chrome.storage.local.set({ timer: null });
  return Boolean(timer && timer.endsAt > Date.now());
}

// 진행 중인 타이머에 시간 더하기 (예: +1분)
export async function addTimer(seconds) {
  const { timer } = await chrome.storage.local.get('timer');
  if (!timer || timer.endsAt <= Date.now()) return;
  const endsAt = timer.endsAt + seconds * 1000;
  await chrome.storage.local.set({ timer: { ...timer, endsAt, seconds: timer.seconds + seconds } });
  await chrome.alarms.create(ALARM, { when: endsAt });
}

// speak: 캐릭터가 말 거는 함수 (scheduler.js에서 넘겨줌)
export function initTimer(speak) {
  chrome.alarms.onAlarm.addListener(async (alarm) => {
    if (alarm.name !== ALARM) return;
    const { timer } = await chrome.storage.local.get('timer');
    if (!timer) return;
    await chrome.storage.local.set({ timer: null, timerDone: { label: timer.label, at: Date.now() } });
    await speak(TIMER_LINES.done(timer.label), [{ label: '⏲️ 한 번 더', action: `ask:timer:${timer.seconds}` }]);
    const n = NOTIFY_LINES.timerDone(timer.label, formatDuration(timer.seconds));
    await notify('timer', n.title, n.message, { label: '한 번 더', action: `timer:${timer.seconds}:${encodeURIComponent(timer.label || '')}` });
  });
}
