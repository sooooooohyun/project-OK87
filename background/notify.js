// 크롬 알림 (윈도우 오른쪽 아래에 뜨는 앱 알림)
// 일정 시작 전, 타이머 종료, 포모도로 집중·휴식 종료 때 보낸다.
// 설정: settings.notify = { on, schedule, timer, pomodoro } (옵션 페이지 "크롬 알림")
// 알림 id에 버튼 동작을 적어 둔다: 'ok87|<종류>|<동작>|<시각>'. 서비스 워커가 잠들어도 버튼이 동작한다.
import { getSettings } from '../config/settings.js';

const ICON = 'assets/icons/icon128.png';
const ICON_FALLBACK = 'assets/notify.png'; // 알림은 PNG만 받는다

// 페르소나 규칙: 이모지 금지 (할 일 제목에 붙은 🎒 같은 것도 뺀다)
function clean(text) {
  return String(text || '')
    .replace(/[\p{Extended_Pictographic}️‍]/gu, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

async function create(id, options) {
  try {
    await chrome.notifications.create(id, { ...options, iconUrl: ICON });
  } catch {
    // 아이콘을 못 읽으면 캐릭터 그림으로 다시 시도
    await chrome.notifications.create(id, { ...options, iconUrl: ICON_FALLBACK }).catch((e) => console.warn('[Ok87] 알림 실패:', e));
  }
}

// kind: 'schedule' | 'timer' | 'pomodoro' | 'test'
// button: { label, action } 하나까지 (action은 '|' 없는 짧은 글자)
export async function notify(kind, title, message, button = null) {
  if (!chrome.notifications) return false;
  if (kind !== 'test') {
    const { notify: n } = await getSettings();
    if (!n.on || n[kind] === false) return false;
  }
  const id = `ok87|${kind}|${button?.action || ''}|${Date.now()}`;
  await create(id, {
    type: 'basic',
    title: clean(title),
    message: clean(message),
    contextMessage: 'OK87',
    priority: 2,
    buttons: button ? [{ title: clean(button.label) }] : undefined
  });
  return true;
}

// onAction(action): 버튼 동작 실행 (서비스 워커가 넘겨줌). 맨 위에서 바로 불러야 한다.
export function initNotify(onAction) {
  if (!chrome.notifications) return;
  chrome.notifications.onClicked.addListener(async (id) => {
    if (!id.startsWith('ok87|')) return;
    chrome.notifications.clear(id);
    // 알림을 누르면 크롬 창을 앞으로 가져오고 패널을 연다 (패널은 크롬이 막으면 창만)
    const win = await chrome.windows.getLastFocused().catch(() => null);
    if (!win) return;
    chrome.windows.update(win.id, { focused: true }).catch(() => {});
    chrome.sidePanel?.open?.({ windowId: win.id }).catch(() => {});
  });
  chrome.notifications.onButtonClicked.addListener(async (id) => {
    if (!id.startsWith('ok87|')) return;
    chrome.notifications.clear(id);
    const action = id.split('|')[2];
    if (action) await Promise.resolve(onAction(action)).catch((e) => console.warn('[Ok87] 알림 버튼 오류:', e));
  });
}
