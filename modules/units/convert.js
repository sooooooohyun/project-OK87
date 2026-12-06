// 단위 변환 (AI 없이). 같은 종류끼리만 바꾼다. 값: 기준 단위로 몇 배인지
export const UNITS = {
  길이: { base: 'm', units: { mm: 0.001, cm: 0.01, m: 1, km: 1000, in: 0.0254, ft: 0.3048, yd: 0.9144, mi: 1609.344, 자: 0.30303, 리: 392.7 } },
  무게: { base: 'kg', units: { mg: 1e-6, g: 0.001, kg: 1, t: 1000, oz: 0.0283495, lb: 0.453592, 근: 0.6, 돈: 0.00375 } },
  넓이: { base: '㎡', units: { '㎠': 1e-4, '㎡': 1, '㎢': 1e6, ha: 1e4, a: 100, ac: 4046.86, 평: 3.305785, 'ft²': 0.092903 } },
  부피: { base: 'L', units: { mL: 0.001, L: 1, '㎥': 1000, cup: 0.24, gal: 3.78541, 'fl oz': 0.0295735, 되: 1.8, 말: 18 } },
  속도: { base: 'm/s', units: { 'm/s': 1, 'km/h': 1 / 3.6, mph: 0.44704, kn: 0.514444 } },
  데이터: { base: 'B', units: { bit: 0.125, B: 1, KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3, TB: 1024 ** 4 } },
  시간: { base: 's', units: { 초: 1, 분: 60, 시간: 3600, 일: 86400, 주: 604800, 년: 31536000 } },
  온도: { base: '℃', units: { '℃': 'C', '℉': 'F', K: 'K' } }
};

// 사람이 쓰는 말 → 단위 이름
const ALIAS = {
  밀리미터: 'mm', 미리: 'mm', 센티: 'cm', 센티미터: 'cm', 미터: 'm', 킬로미터: 'km', 키로: 'km', 킬로: 'km', 인치: 'in', inch: 'in', 피트: 'ft', feet: 'ft', foot: 'ft', 야드: 'yd', 마일: 'mi', mile: 'mi', miles: 'mi',
  밀리그램: 'mg', 그램: 'g', 킬로그램: 'kg', 톤: 't', 온스: 'oz', 파운드: 'lb', lbs: 'lb',
  제곱미터: '㎡', m2: '㎡', 'm²': '㎡', 제곱킬로미터: '㎢', km2: '㎢', 헥타르: 'ha', 에이커: 'ac', cm2: '㎠',
  밀리리터: 'mL', ml: 'mL', 리터: 'L', l: 'L', 세제곱미터: '㎥', m3: '㎥', 컵: 'cup', 갤런: 'gal',
  kmh: 'km/h', 'km/s': null, 시속: 'km/h', 노트: 'kn', 'mi/h': 'mph',
  키로바이트: 'KB', 메가: 'MB', 메가바이트: 'MB', 기가: 'GB', 기가바이트: 'GB', 테라: 'TB', 테라바이트: 'TB', 바이트: 'B', 비트: 'bit',
  섭씨: '℃', 화씨: '℉', 켈빈: 'K', c: '℃', f: '℉', '°c': '℃', '°f': '℉', 도: '℃',
  sec: '초', min: '분', hour: '시간', h: '시간', day: '일', week: '주', year: '년'
};

export function findUnit(name) {
  const raw = String(name || '').trim();
  const key = ALIAS[raw] ?? ALIAS[raw.toLowerCase()] ?? raw;
  for (const [cat, { units }] of Object.entries(UNITS)) {
    const hit = Object.keys(units).find((u) => u === key || u.toLowerCase() === String(key).toLowerCase());
    if (hit) return { cat, unit: hit };
  }
  return null;
}

function toC(v, u) { return u === '℉' ? (v - 32) * 5 / 9 : u === 'K' ? v - 273.15 : v; }
function fromC(c, u) { return u === '℉' ? c * 9 / 5 + 32 : u === 'K' ? c + 273.15 : c; }

export function convertUnit(value, from, to) {
  const a = findUnit(from);
  const b = findUnit(to);
  if (!a || !b || a.cat !== b.cat) return null;
  if (a.cat === '온도') return fromC(toC(Number(value), a.unit), b.unit);
  const U = UNITS[a.cat].units;
  return (Number(value) * U[a.unit]) / U[b.unit];
}

// 채팅: "5마일 몇 km", "100 화씨 섭씨로", "30평은 몇 제곱미터", "3 ft to cm"
export function unitFromChat(text) {
  const t = String(text || '').trim().replace(/[?!.~]+$/, '');
  const m = /^(-?[\d,.]+)\s*([^\s\d,.][^\s\d]*?)\s*(?:은|는|을|를|이|가|이면|면)?\s*(?:몇\s*|to\s+|->|→|=)?\s*([^\s\d][^\s\d]*?)\s*(?:로|으로|으론|로는)?\s*(?:바꿔\s*줘|바꿔|변환(해\s*줘)?|환산(해\s*줘)?|이야|야|임|인지|이에요|예요|얼마|정도)?$/i.exec(t);
  if (!m) return null;
  const value = Number(m[1].replace(/,/g, ''));
  if (!Number.isFinite(value)) return null;
  const a = findUnit(m[2]);
  const b = findUnit(m[3]);
  if (!a || !b || a.cat !== b.cat || a.unit === b.unit) return null;
  if (a.cat === '시간') return null; // "3분 몇 초"는 드물고 타이머와 헷갈림
  return { value, from: a.unit, to: b.unit, result: convertUnit(value, a.unit, b.unit) };
}
