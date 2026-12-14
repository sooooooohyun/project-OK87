// OK87 오른쪽 아래 창 알림
// 일정 시작 전, 타이머 종료, 포모도로 집중·휴식 종료 때 보낸다.
// 설정: settings.notify = { on, schedule, timer, pomodoro, rest, water }
import { getSettings } from '../config/settings.js';

// 페르소나 규칙: 이모지 금지 (할 일 제목에 붙은 🎒 같은 것도 뺀다)
function clean(text) {
  return String(text || '')
    .replace(/[\p{Extended_Pictographic}️‍]/gu, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

// kind: 'schedule' | 'timer' | 'pomodoro' | 'test'
// button: { label, action } 하나까지 (action은 '|' 없는 짧은 글자)
export async function notify(kind, title, message, button = null) {
  if (kind !== 'test') {
    const { notify: n } = await getSettings();
    if (!n.on || n[kind] === false) return false;
  }
  await chrome.storage.local.set({
    ok87Toast: {
    kind,
    title: clean(title),
    message: clean(message),
    button: button ? { label: clean(button.label), action: clean(button.action) } : null,
    at: Date.now()
    }
  });
  return true;
}

export function initNotify(onAction) {
  // 창 알림은 저장소 값으로 사이드패널과 시메지에 전달한다.
}
