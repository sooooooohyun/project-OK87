// 밝은/어두운 테마. 'theme' = 'light' | 'dark' | 'auto'(컴퓨터 설정 따라)
// 패널·설정 페이지에서 import만 하면 <html data-theme>가 맞춰진다.
const media = window.matchMedia('(prefers-color-scheme: dark)');
let current = 'light';

function paint() {
  const dark = current === 'dark' || (current === 'auto' && media.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
}

chrome.storage.local.get('theme').then(({ theme }) => { current = theme || 'light'; paint(); });
chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.theme) { current = c.theme.newValue || 'light'; paint(); } });
media.addEventListener('change', paint);

// 다크면 웹페이지도 전부 어둡게, 밝게면 웹페이지도 원래대로 (자동은 웹페이지를 건드리지 않음)
export async function setTheme(t) {
  await chrome.storage.local.set({ theme: t });
  if (t === 'dark') await chrome.storage.local.set({ pageDark: { all: true, sites: [], except: [] } });
  if (t === 'light') await chrome.storage.local.set({ pageDark: { all: false, sites: [], except: [] } });
}

import './bluelight.js'; // 블루라이트 차단 막 (패널·설정·긴 글·마인드맵 공통)
