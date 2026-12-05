// 날씨 모듈 (패널에 한 줄로 표시). 데이터는 서비스 워커가 받아 온다.
import { describeWeather } from './codes.js';
import { serial } from '../serial.js';

let box = null;
let listening = false;

const render = serial(renderNow);

async function renderNow() {
  if (!box) return;
  const { weather } = await chrome.storage.local.get('weather');
  if (!weather) {
    box.innerHTML = '<div class="weather-line small">🌡️ 날씨를 불러오는 중이에요...</div>';
    return;
  }
  const w = describeWeather(weather.current.code);
  const age = Math.round((Date.now() - weather.fetchedAt) / 60000);
  box.innerHTML = `
    <div class="weather-line">
      <span class="weather-main"></span>
      <button class="weather-refresh" title="새로고침">↻</button>
    </div>
    <div class="small weather-sub"></div>`;
  box.querySelector('.weather-main').textContent =
    `${w.emoji} ${weather.city} ${weather.current.temp}°C ${w.text}`;
  box.querySelector('.weather-sub').textContent =
    `최고 ${weather.today.max}° / 최저 ${weather.today.min}°`
    + (weather.today.rain !== null ? ` · 강수 ${weather.today.rain}%` : '')
    + ` · ${age < 1 ? '방금' : age + '분 전'} 업데이트`;
  box.querySelector('.weather-refresh').onclick = () =>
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
      chrome.storage.onChanged.addListener((changes) => { if (changes.weather) render(); });
    }
    render();
    // 패널을 열 때 오래된 날씨면 새로 받기 (캐시가 새것이면 그대로)
    chrome.runtime.sendMessage({ type: 'GET_WEATHER' }).catch(() => {});
  },

  handlers: {}
};
