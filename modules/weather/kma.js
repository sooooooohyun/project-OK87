// 기상청 단기예보 조회서비스 (공공데이터포털). 서비스 워커에서만 부른다.
// 키는 소스에 넣지 않는다. 사용자가 설정 → 위치(날씨)에 붙여 넣으면 chrome.storage.local(settings.kmaKey)에만 저장된다.
// 세 가지를 합쳐서 Open-Meteo와 같은 모양({ current: { temp, code }, today: { max, min, rain } })으로 돌려준다.
//   초단기실황 getUltraSrtNcst : 지금 기온(T1H)·강수형태(PTY)  (매시 정각 발표, 40분쯤부터 받을 수 있음)
//   초단기예보 getUltraSrtFcst : 하늘상태(SKY)·낙뢰(LGT)        (매시 30분 발표, 45분쯤부터)
//   단기예보   getVilageFcst   : 오늘 최고(TMX)·최저(TMN)·강수확률(POP) (02시 발표분 사용, 02:10부터)

const BASE = 'https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0/';
const TIMEOUT_MS = 8000;

// 한국 근처인지 (기상청 격자 안). 밖이면 Open-Meteo를 쓴다.
export function inKorea(lat, lon) {
  return lat >= 32.5 && lat <= 39.5 && lon >= 124 && lon <= 132;
}

// 위경도 → 기상청 격자 (Lambert Conformal Conic, 기상청 공식 변환식)
export function toGrid(lat, lon) {
  const RE = 6371.00877, GRID = 5.0, SLAT1 = 30.0, SLAT2 = 60.0, OLON = 126.0, OLAT = 38.0, XO = 43, YO = 136;
  const D = Math.PI / 180;
  const re = RE / GRID;
  const slat1 = SLAT1 * D, slat2 = SLAT2 * D, olon = OLON * D, olat = OLAT * D;
  let sn = Math.tan(Math.PI * 0.25 + slat2 * 0.5) / Math.tan(Math.PI * 0.25 + slat1 * 0.5);
  sn = Math.log(Math.cos(slat1) / Math.cos(slat2)) / Math.log(sn);
  let sf = Math.tan(Math.PI * 0.25 + slat1 * 0.5);
  sf = (Math.pow(sf, sn) * Math.cos(slat1)) / sn;
  let ro = Math.tan(Math.PI * 0.25 + olat * 0.5);
  ro = (re * sf) / Math.pow(ro, sn);
  let ra = Math.tan(Math.PI * 0.25 + lat * D * 0.5);
  ra = (re * sf) / Math.pow(ra, sn);
  let theta = lon * D - olon;
  if (theta > Math.PI) theta -= 2 * Math.PI;
  if (theta < -Math.PI) theta += 2 * Math.PI;
  theta *= sn;
  return {
    nx: Math.floor(ra * Math.sin(theta) + XO + 0.5),
    ny: Math.floor(ro - ra * Math.cos(theta) + YO + 0.5)
  };
}

// 한국 시간(KST) 기준 날짜·시각. 컴퓨터 시간대와 상관없이 계산한다.
function kst(ms) {
  const d = new Date(ms + 9 * 3600000);
  const p = (n) => String(n).padStart(2, '0');
  return { date: `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}`, hh: p(d.getUTCHours()), mm: d.getUTCMinutes() };
}

// 발표 시각 고르기
export function baseTimes(now = Date.now()) {
  const ncst = kst(now - 40 * 60000);                 // 정각 발표 → 40분 뒤부터
  const fcst = kst(now - 45 * 60000);                 // 30분 발표 → 45분쯤부터 (지금-45분의 시 + 30분)
  const today = kst(now);
  const early = Number(today.hh) * 60 + today.mm < 2 * 60 + 10; // 02:10 전이면 어제 23시 발표분
  const yday = kst(now - 24 * 3600000);
  return {
    ncst: { date: ncst.date, time: `${ncst.hh}00` },
    fcst: { date: fcst.date, time: `${fcst.hh}30` },
    vilage: early ? { date: yday.date, time: '2300' } : { date: today.date, time: '0200' },
    today: today.date,
    nowHH: `${today.hh}00`
  };
}

function keyParam(key) {
  const k = String(key).trim();
  return /%[0-9A-Fa-f]{2}/.test(k) ? k : encodeURIComponent(k); // "Encoding 키"는 그대로, 아니면 인코딩
}

// 기상청 오류를 사람 말로
function explain(code, msg) {
  const m = `${code || ''} ${msg || ''}`.trim();
  if (/KEY|^3[0-3]\b|등록/i.test(m)) return '서비스키가 아직 등록 안 됐어요. 발급 직후면 1~2시간 뒤에 저절로 돼요.';
  if (/LIMITED|^22\b/i.test(m)) return '오늘 기상청 요청 한도를 넘었어요.';
  if (/NO_DATA|^03\b/i.test(m)) return '기상청 자료가 아직 안 올라왔어요.';
  return `기상청 응답 오류 (${m.slice(0, 60)})`;
}

async function call(op, key, params) {
  const qs = Object.entries({ pageNo: 1, dataType: 'JSON', ...params }).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let text;
  try {
    const res = await fetch(`${BASE}${op}?serviceKey=${keyParam(key)}&${qs}`, { signal: controller.signal });
    text = await res.text();
    if (!res.ok && !text) throw new Error(`HTTP ${res.status}`);
  } finally {
    clearTimeout(timer);
  }
  let data;
  try { data = JSON.parse(text); } catch {
    // 키 오류는 JSON을 달라고 해도 XML로 온다
    const reason = text.match(/<returnAuthMsg>([^<]*)</)?.[1] || text.match(/<resultMsg>([^<]*)</)?.[1] || text.slice(0, 80);
    throw new Error(explain('', reason));
  }
  const head = data?.response?.header;
  if (head?.resultCode !== '00') throw new Error(explain(head?.resultCode, head?.resultMsg));
  return data.response.body?.items?.item || [];
}

// 강수형태(PTY)·하늘(SKY)·낙뢰 → Open-Meteo와 같은 WMO 코드 (codes.js가 글자·이모지로 바꾼다)
export function toWmo({ pty = 0, sky = 1, lgt = 0 }) {
  if (Number(lgt) > 0) return 95;
  switch (Number(pty)) {
    case 1: return 61;  // 비
    case 2: return 68;  // 비/눈
    case 3: return 71;  // 눈
    case 4: return 80;  // 소나기
    case 5: return 51;  // 빗방울
    case 6: return 68;  // 빗방울눈날림
    case 7: return 77;  // 눈날림
    default: break;
  }
  return { 1: 0, 3: 2, 4: 3 }[Number(sky)] ?? 1;
}

// 항목 목록에서 오늘 최고·최저·강수확률 뽑기
export function pickToday(items, todayDate, nowHH, currentTemp) {
  const today = items.filter((i) => i.fcstDate === todayDate);
  const num = (v) => Number.parseFloat(v);
  const tmx = today.find((i) => i.category === 'TMX');
  const tmn = today.find((i) => i.category === 'TMN');
  const tmps = today.filter((i) => i.category === 'TMP').map((i) => num(i.fcstValue)).filter(Number.isFinite);
  let max = tmx ? num(tmx.fcstValue) : (tmps.length ? Math.max(...tmps) : null);
  let min = tmn ? num(tmn.fcstValue) : (tmps.length ? Math.min(...tmps) : null);
  if (Number.isFinite(currentTemp)) {
    max = Number.isFinite(max) ? Math.max(max, currentTemp) : currentTemp;
    min = Number.isFinite(min) ? Math.min(min, currentTemp) : currentTemp;
  }
  // 강수확률: 지금부터 오늘 끝까지 중 가장 높은 값
  const pops = today.filter((i) => i.category === 'POP' && i.fcstTime >= nowHH).map((i) => Number(i.fcstValue));
  return { max: Math.round(max), min: Math.round(min), rain: pops.length ? Math.max(...pops) : null };
}

// 지금 날씨 + 오늘 예보. 실패하면 throw (부르는 쪽이 Open-Meteo로 대체)
export async function kmaWeather(key, lat, lon, now = Date.now()) {
  const { nx, ny } = toGrid(lat, lon);
  const b = baseTimes(now);
  const grid = { nx, ny };
  const [ncst, fcst, vil] = await Promise.all([
    call('getUltraSrtNcst', key, { numOfRows: 20, base_date: b.ncst.date, base_time: b.ncst.time, ...grid }),
    call('getUltraSrtFcst', key, { numOfRows: 60, base_date: b.fcst.date, base_time: b.fcst.time, ...grid }).catch(() => []),
    call('getVilageFcst', key, { numOfRows: 1000, base_date: b.vilage.date, base_time: b.vilage.time, ...grid }).catch(() => [])
  ]);
  const obs = Object.fromEntries(ncst.map((i) => [i.category, i.obsrValue]));
  const temp = Number.parseFloat(obs.T1H);
  if (!Number.isFinite(temp)) throw new Error('기상청 실황에 기온이 없어요.');
  // 초단기예보에서 가장 가까운 시각의 하늘·낙뢰
  const first = fcst.map((i) => `${i.fcstDate}${i.fcstTime}`).sort()[0];
  const near = Object.fromEntries(fcst.filter((i) => `${i.fcstDate}${i.fcstTime}` === first).map((i) => [i.category, i.fcstValue]));
  const code = toWmo({ pty: obs.PTY, sky: near.SKY ?? 1, lgt: near.LGT ?? 0 });
  return {
    current: { temp: Math.round(temp), code },
    today: vil.length ? pickToday(vil, b.today, b.nowHH, temp) : { max: Math.round(temp), min: Math.round(temp), rain: null },
    grid
  };
}

// 설정 화면의 "저장 및 테스트" (서울 격자로 한 번 불러 본다)
export async function testKmaKey(key) {
  const b = baseTimes();
  await call('getUltraSrtNcst', key, { numOfRows: 10, base_date: b.ncst.date, base_time: b.ncst.time, nx: 60, ny: 127 });
}
