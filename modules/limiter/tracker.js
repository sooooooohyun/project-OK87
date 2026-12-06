// 사이트 사용 시간 재기 (서비스 워커에서만 씀)
// 지금 보고 있는 탭의 주소를 'tracking'에 적어 두고, 탭이 바뀌거나 1분마다 그동안의 시간을 더한다.
// 서비스 워커는 수시로 꺼지므로 상태는 전부 chrome.storage.local에 둔다.
import { todayStr } from '../date-utils.js';
import { LIMITER_IDLE_SECONDS, LIMITER_TICK_MINUTES } from '../../config/defaults.js';

const OLD_ALARM = 'limiter-tick'; // 예전 따로 쓰던 1분 알람 (이제 scheduler의 1분 알람에서 같이 잰다)
// 'tracking'(지금 보는 사이트)은 자주 바뀌니 세션 저장소에 둔다 (local에 쓰면 모든 탭이 깨어남)
const TRACK_AREA = chrome.storage.session || chrome.storage.local;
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
  const { tracking } = await TRACK_AREA.get('tracking');
  const { usage: saved } = await chrome.storage.local.get('usage');
  const today = todayStr();
  const usage = saved?.date === today ? saved : { date: today, domains: {} };

  // 지난번부터 지금까지 본 시간을 더한다
  let added = false;
  if (tracking?.host && tracking.since) {
    const sec = Math.min(Math.max((now - tracking.since) / 1000, 0), MAX_STEP_SEC);
    if (sec >= 1) {
      usage.domains[tracking.host] = Math.round((usage.domains[tracking.host] || 0) + sec);
      added = true;
    }
  }

  const host = await currentHost();
  // 더한 시간도 없고 보는 사이트도 그대로면 저장하지 않는다 (저장할 때마다 모든 탭이 깨어나므로)
  if (!added && host === (tracking?.host || '') && saved?.date === today) return;
  const nextTracking = { host, since: added || host !== (tracking?.host || '') ? now : tracking?.since || now };
  if (nextTracking.host !== tracking?.host || nextTracking.since !== tracking?.since) await TRACK_AREA.set({ tracking: nextTracking });
  if (added || saved?.date !== today) await chrome.storage.local.set({ usage });
}

// 서비스 워커가 켜질 때 바로(동기로) 등록해야 하는 이벤트들
export function initTracker() {
  chrome.idle.setDetectionInterval(LIMITER_IDLE_SECONDS);
  chrome.tabs.onActivated.addListener(update);
  // 보고 있는 탭이 바뀔 때만 (뒤에서 로딩되는 탭은 무시)
  chrome.tabs.onUpdated.addListener((tabId, info, tab) => { if (tab?.active && (info.url || info.status === 'complete')) update(); });
  chrome.windows.onFocusChanged.addListener(update);
  chrome.idle.onStateChanged.addListener(update);
  chrome.alarms.clear(OLD_ALARM).catch(() => {});
}
