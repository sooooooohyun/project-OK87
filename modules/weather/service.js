// 날씨 가져오기 (서비스 워커에서만 호출)
// 위치: 사용자가 고른 도시·내 컴퓨터 위치 → 없으면 IP로 자동 감지(하루 1번) → 실패하면 서울
// IP 감지는 통신사 위치가 잡혀서 실제와 다를 수 있다. 그래서 설정에서 직접 고를 수 있게 한다.
// 저장: 'location' = { city, latitude, longitude, source: 'manual'|'browser'|'auto'|'default', updatedAt }
//       'weather'  = { fetchedAt, city, current: { temp, code }, today: { max, min, rain } }
import {
  WEATHER_CACHE_MINUTES, LOCATION_REFRESH_HOURS, DEFAULT_LOCATION
} from '../../config/defaults.js';

const TIMEOUT_MS = 8000;

async function getJSON(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

// IP로 대략적인 위치 찾기 (두 곳 중 되는 곳)
async function detectByIP() {
  try {
    const d = await getJSON('https://ipapi.co/json/');
    if (Number.isFinite(d.latitude)) return { city: d.city || '내 위치', latitude: d.latitude, longitude: d.longitude };
  } catch (err) { console.warn('[Ok87] ipapi.co 실패:', err.message); }
  try {
    const d = await getJSON('https://freeipapi.com/api/json');
    if (Number.isFinite(d.latitude)) return { city: d.cityName || '내 위치', latitude: d.latitude, longitude: d.longitude };
  } catch (err) { console.warn('[Ok87] freeipapi 실패:', err.message); }
  return null;
}

export async function getLocation({ force = false } = {}) {
  const { location } = await chrome.storage.local.get('location');
  if ((location?.source === 'manual' || location?.source === 'browser') && !force) return location;
  const fresh = location && Date.now() - location.updatedAt < LOCATION_REFRESH_HOURS * 3600000;
  if (fresh && !force) return location;

  const found = await detectByIP();
  const next = found
    ? { ...found, source: 'auto', updatedAt: Date.now() }
    : location || { ...DEFAULT_LOCATION, source: 'default', updatedAt: Date.now() };
  await chrome.storage.local.set({ location: next });
  return next;
}

// 도시 이름으로 찾기 (설정 페이지의 도시 검색)
export async function searchCity(name) {
  const q = encodeURIComponent(String(name).trim().slice(0, 50));
  const d = await getJSON(`https://geocoding-api.open-meteo.com/v1/search?name=${q}&count=5&language=ko`);
  return (d.results || []).map((r) => ({
    city: r.name,
    detail: [r.admin1, r.country].filter(Boolean).join(', '),
    latitude: r.latitude,
    longitude: r.longitude
  }));
}

// 좌표 → 동네 이름 (실패하면 "내 위치")
async function placeName(latitude, longitude) {
  try {
    const d = await getJSON('https://api.bigdatacloud.net/data/reverse-geocode-client'
      + `?latitude=${latitude}&longitude=${longitude}&localityLanguage=ko`);
    return d.locality || d.city || d.principalSubdivision || '내 위치';
  } catch (err) {
    console.warn('[Ok87] 동네 이름 찾기 실패:', err.message);
    return '내 위치';
  }
}

// 설정 페이지에서 받은 내 컴퓨터 위치(좌표)로 정하기
export async function setBrowserLocation(latitude, longitude) {
  const lat = Number(latitude); const lon = Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const location = { city: await placeName(lat, lon), latitude: lat, longitude: lon, source: 'browser', updatedAt: Date.now() };
  await chrome.storage.local.set({ location, weather: null });
  return location;
}

export async function setManualLocation(loc) {
  const location = loc
    ? { city: loc.city, latitude: loc.latitude, longitude: loc.longitude, source: 'manual', updatedAt: Date.now() }
    : null;
  await chrome.storage.local.set({ location, weather: null }); // 위치가 바뀌면 날씨 다시 받기
  if (!location) await getLocation({ force: true }); // 자동 감지로 돌아가기
}

// 날씨 (캐시가 새것이면 그대로, 오래됐으면 새로 받기. 실패하면 옛 캐시라도 돌려줌)
export async function getWeather({ force = false } = {}) {
  const { weather } = await chrome.storage.local.get('weather');
  if (!force && weather && Date.now() - weather.fetchedAt < WEATHER_CACHE_MINUTES * 60000) return weather;
  try {
    const loc = await getLocation();
    const url = 'https://api.open-meteo.com/v1/forecast'
      + `?latitude=${loc.latitude}&longitude=${loc.longitude}`
      + '&current=temperature_2m,weather_code'
      + '&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max'
      + '&timezone=auto&forecast_days=1';
    const d = await getJSON(url);
    const next = {
      fetchedAt: Date.now(),
      city: loc.city,
      current: { temp: Math.round(d.current.temperature_2m), code: d.current.weather_code },
      today: {
        max: Math.round(d.daily.temperature_2m_max[0]),
        min: Math.round(d.daily.temperature_2m_min[0]),
        rain: d.daily.precipitation_probability_max?.[0] ?? null
      }
    };
    await chrome.storage.local.set({ weather: next });
    return next;
  } catch (err) {
    console.warn('[Ok87] 날씨 실패:', err.message);
    return weather || null; // 오프라인이면 옛 캐시
  }
}

// 다른 곳(여행지)의 특정 날짜 날씨. 16일 뒤까지만 예보가 있다. 못 찾으면 null
export async function forecastFor(place, date) {
  try {
    const [loc] = await searchCity(place);
    if (!loc) return null;
    const url = 'https://api.open-meteo.com/v1/forecast'
      + `?latitude=${loc.latitude}&longitude=${loc.longitude}`
      + '&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code'
      + `&timezone=auto&start_date=${date}&end_date=${date}`;
    const d = await getJSON(url);
    return {
      city: loc.city,
      date,
      max: Math.round(d.daily.temperature_2m_max[0]),
      min: Math.round(d.daily.temperature_2m_min[0]),
      rain: d.daily.precipitation_probability_max?.[0] ?? null,
      code: d.daily.weather_code[0]
    };
  } catch (err) {
    console.warn('[Ok87] 여행지 날씨 실패:', err.message);
    return null;
  }
}
