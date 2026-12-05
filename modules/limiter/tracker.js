// 사이트 사용 시간 재기 (서비스 워커에서만 씀)
// 지금 보고 있는 탭의 주소를 'tracking'에 적어 두고, 탭이 바뀌거나 1분마다 그동안의 시간을 더한다.
// 서비스 워커는 수시로 꺼지므로 상태는 전부 chrome.storage.local에 둔다.
import { todayStr } from '../date-utils.js';
import { LIMITER_IDLE_SECONDS, LIMITER_TICK_MINUTES } from '../../config/defaults.js';

const ALARM = 'limiter-tick';
// 한 번에 더할 수 있는 최대 시간(초). 컴퓨터가 잠들었다 깨는 경우 시간이 크게 튀지 않게.
const MAX_STEP_SEC = LIMITER_TICK_MINUTES * 60 * 2;

function hostOf(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.hostname.replace(/^www\./, '') : '';
  } catch {
    return '';
  }
}

// 지금 사용자가 실제로 보고 있는 사이트 (없으면 "")
async function currentHost() {
  try {
    const state = await chrome.idle.queryState(LIMITER_IDLE_SECONDS);
    if (state !== 'active') return '';
    const win = await chrome.windows.getLastFocused();
    if (!win?.focused) return '';
    const [tab] = await chrome.tabs.query({ active: true, windowId: win.id });
    return tab?.url ? hostOf(tab.url) : '';
  } catch {
    return '';
  }
}

// 이벤트가 겹쳐도 한 번에 하나씩 처리
let queue = Promise.resolve();
export function update() {
  queue = queue.then(updateNow).catch((err) => console.warn('[Ok87] 시간 재기 오류:', err));
  return queue;
}

async function updateNow() {
  const now = Date.now();
  const { tracking, usage: saved } = await chrome.storage.local.get(['tracking', 'usage']);
  const today = todayStr();
  const usage = saved?.date === today ? saved : { date: today, domains: {} };

  // 지난번부터 지금까지 본 시간을 더한다
  if (tracking?.host && tracking.since) {
    const sec = Math.min(Math.max((now - tracking.since) / 1000, 0), MAX_STEP_SEC);
    usage.domains[tracking.host] = Math.round((usage.domains[tracking.host] || 0) + sec);
  }

  const host = await currentHost();
  await chrome.storage.local.set({ usage, tracking: { host, since: now } });
}

// 서비스 워커가 켜질 때 바로(동기로) 등록해야 하는 이벤트들
export function initTracker() {
  chrome.idle.setDetectionInterval(LIMITER_IDLE_SECONDS);
  chrome.tabs.onActivated.addListener(update);
  chrome.tabs.onUpdated.addListener((tabId, info) => { if (info.url || info.status === 'complete') update(); });
  chrome.windows.onFocusChanged.addListener(update);
  chrome.idle.onStateChanged.addListener(update);
  chrome.alarms.onAlarm.addListener((alarm) => { if (alarm.name === ALARM) update(); });
  chrome.alarms.get(ALARM).then((a) => {
    if (!a) chrome.alarms.create(ALARM, { periodInMinutes: LIMITER_TICK_MINUTES });
  });
}
