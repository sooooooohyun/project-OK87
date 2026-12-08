// 날씨 모듈 (패널에 한 줄로 표시). 데이터는 서비스 워커가 받아 온다.
import { describeWeather } from './codes.js';
import { serial } from '../serial.js';

let box = null;
let listening = false;

const render = serial(renderNow);

async function renderNow() {
  if (!box?.isConnected) return; // 카드가 닫혀 있으면 다시 그리지 않음
  const { weather, location } = await chrome.storage.local.get(['weather', 'location']);
  if (!weather) {
    box.innerHTML = '<div class="weather-line small">날씨를 불러오는 중…</div>';
    return;
  }
  const w = describeWeather(weather.current.code);
  const age = Math.round((Date.now() - weather.fetchedAt) / 60000);
  box.innerHTML = `
    <div class="weather-line">
      <span class="weather-main"></span>
      <button class="weather-refresh weather-place" title="위치 바꾸기"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/></svg></button>
      <button class="weather-refresh" title="새로고침"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4h-4"/></svg></button>
    </div>
    <div class="small weather-sub"></div>`;
  box.querySelector('.weather-main').textContent =
    `${weather.city} ${weather.current.temp}°C ${w.text}`;
  box.querySelector('.weather-sub').textContent =
    `최고 ${weather.today.max}° / 최저 ${weather.today.min}°`
    + (weather.today.rain !== null ? ` · 강수 ${weather.today.rain}%` : '')
    + ` · ${weather.source === 'kma' ? '기상청' : 'Open-Meteo'} · ${age < 1 ? '방금' : age + '분 전'}`
    + (location?.source === 'auto' || location?.source === 'default' ? ' · 위치가 다르면 오른쪽 위치 버튼' : '');
  // 패널 안 설정 화면에서 위치 칸을 펼쳐서 연다
  box.querySelector('.weather-place').onclick = () =>
    window.dispatchEvent(new CustomEvent('ok87-open-settings', { detail: 'location' }));
  box.querySelector('.weather-refresh:not(.weather-place)').onclick = () =>
    chrome.runtime.sendMessage({ type: 'GET_WEATHER', force: true });
}

export default {
  id: 'weather',
  name: '날씨',
  enabled: true,
  alwaysVisible: true,

  panelView(container) {
    box = container;
    if (!listening) {
      listening = true;
      chrome.storage.onChanged.addListener((changes) => { if (changes.weather || changes.location) render(); });
    }
    render();
    // 패널을 열 때 오래된 날씨면 새로 받기 (캐시가 새것이면 그대로)
    chrome.runtime.sendMessage({ type: 'GET_WEATHER' }).catch(() => {});
  },

  handlers: {}
};
