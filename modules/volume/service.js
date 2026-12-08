// 탭 볼륨 (서비스 워커). 'tabVolumes' = { 탭번호: 0~600 } (브라우저를 끄면 사라지는 session 저장소)
// 소리 크기: 페이지 안 동영상·소리 요소 볼륨을 낮추거나, 100% 넘게 키운다(content/volume.js). 음소거: 크롬 탭 음소거.
export const MAX_VOLUME = 600;
const area = chrome.storage.session || chrome.storage.local;

// 볼륨을 바꾼 탭이 하나라도 있는지 local에 표시해 둔다. 페이지(프레임)는 이 값이 true일 때만
// 서비스 워커에 묻는다 (안 그러면 광고 iframe 하나하나가 서비스 워커를 깨운다)
async function saveVolumes(all) {
  await area.set({ tabVolumes: all });
  const active = Object.keys(all).length > 0;
  const { volumeActive } = await chrome.storage.local.get('volumeActive');
  if (Boolean(volumeActive) !== active) await chrome.storage.local.set({ volumeActive: active });
}

export async function loadVolumes() {
  const { tabVolumes } = await area.get('tabVolumes');
  return tabVolumes || {};
}

export async function getVolume(tabId) {
  return (await loadVolumes())[tabId] ?? 100;
}

export async function setVolume(tabId, pct) {
  const v = Math.max(0, Math.min(MAX_VOLUME, Math.round(Number(pct) || 0)));
  const all = await loadVolumes();
  if (v === 100) delete all[tabId]; else all[tabId] = v;
  await saveVolumes(all);
  await chrome.tabs.sendMessage(tabId, { type: 'OK87_VOLUME', pct: v }).catch(() => {});
  return v;
}

export async function setMuted(tabId, muted) {
  await chrome.tabs.update(tabId, { muted: Boolean(muted) }).catch(() => {});
}

export async function resetVolume(tabId) {
  await setVolume(tabId, 100);
  await setMuted(tabId, false);
}

// 닫힌 탭 기록 지우기
export function initVolume() {
  // 브라우저를 새로 켜면 탭 볼륨(세션 저장소)은 비어 있으니 표시도 맞춘다
  loadVolumes().then(saveVolumes).catch(() => {});
  chrome.tabs.onRemoved.addListener(async (tabId) => {
    const all = await loadVolumes();
    if (tabId in all) { delete all[tabId]; await saveVolumes(all); }
  });
}

// "이 탭"이 무엇인지: 이름(사이트)이 있으면 그 탭, 아니면 지금 보는 탭.
// 지금 탭에서 소리가 안 나고, 소리 나는 탭이 딱 하나면 그 탭.
export async function pickTab(hint = '') {
  const tabs = await chrome.tabs.query({});
  const h = String(hint || '').toLowerCase();
  if (h) {
    const byName = tabs.filter((t) => (t.url || '').toLowerCase().includes(h) || (t.title || '').toLowerCase().includes(h));
    if (byName.length) return byName.find((t) => t.audible) || byName[0];
  }
  const [active] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  const audible = tabs.filter((t) => t.audible);
  if (active && !active.audible && audible.length === 1) return audible[0];
  return active || audible[0] || null;
}
