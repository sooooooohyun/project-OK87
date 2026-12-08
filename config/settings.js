// 설정 읽기/저장 (패널, 옵션 페이지, 서비스 워커가 같이 쓴다)
import { DEFAULT_SETTINGS, DEFAULT_TRIGGERS } from './defaults.js';

export async function getSettings() {
  const { settings } = await chrome.storage.local.get('settings');
  return {
    ...DEFAULT_SETTINGS,
    ...settings,
    pinned: { ...settings?.pinned }, // 옛 'modules' 값은 쓰지 않는다 (예전엔 기능 끄기, 지금은 카드 고정)
    consent: { ...DEFAULT_SETTINGS.consent, ...settings?.consent },
    notify: { ...DEFAULT_SETTINGS.notify, ...settings?.notify },
    // 트리거는 항목별로 기본값과 합친다 (새 트리거가 생겨도 기본값이 들어가게)
    triggers: Object.fromEntries(Object.entries(DEFAULT_TRIGGERS).map(([k, v]) =>
      [k, { ...v, ...settings?.triggers?.[k] }]))
  };
}

export async function saveSettings(patch) {
  const settings = { ...(await getSettings()), ...patch };
  await chrome.storage.local.set({ settings });
  return settings;
}

// 키는 앞 4글자만 보여 준다
export function maskKey(key) {
  return key ? `${key.slice(0, 4)}${'•'.repeat(12)}` : '저장된 키 없음';
}
