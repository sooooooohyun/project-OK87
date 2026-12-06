// 한국어 날짜 표현 읽기 (AI 없이). 날짜 계산은 전부 코드가 한다.
// 지원: 오늘·내일·모레·글피, N일/N주/N달 후(뒤), 일주일 후 수요일, (이번/다음/다다음/그 다음)주 X요일, X요일,
//       12월 20일, 12/20, 2026-12-20, 20일, 주말
// findDateExprs(text) → [{ date, index, length, text }] (앞에서부터)
import { todayStr, addDays, weekdayOf, parseDateStr, toDateStr } from '../modules/date-utils.js';

const WD = { 일: 0, 월: 1, 화: 2, 수: 3, 목: 4, 금: 5, 토: 6 };
const NUM_KO = { 한: 1, 일: 1, 하루: 1, 두: 2, 이: 2, 이틀: 2, 세: 3, 삼: 3, 사흘: 3, 네: 4, 사: 4, 나흘: 4, 다섯: 5, 오: 5, 여섯: 6, 육: 6, 일곱: 7, 칠: 7 };

// 그 날짜가 있는 주의 월요일 (한국식으로 주는 월~일)
function mondayOf(date) {
  return addDays(date, -((weekdayOf(date) + 6) % 7));
}
// 그 주(월~일)의 X요일
function dayInWeek(monday, wd) {
  return addDays(monday, (wd + 6) % 7);
}
// 오늘(포함) 이후 처음 오는 X요일
function nextWeekday(base, wd) {
  return addDays(base, (wd - weekdayOf(base) + 7) % 7);
}
function num(s) {
  if (/^\d+$/.test(s)) return Number(s);
  return NUM_KO[s] ?? null;
}
// 올해 그 날짜가 이미 지났으면 내년으로
function monthDay(base, m, d) {
  const y = Number(base.slice(0, 4));
  let s = toDateStr(new Date(y, m - 1, d));
  if (!parseDateStr(s) || new Date(y, m - 1, d).getDate() !== d) return null;
  if (s < addDays(base, -30)) s = toDateStr(new Date(y + 1, m - 1, d)); // 한 달보다 더 지났으면 내년
  return s;
}

// 규칙 목록: [정규식, (match, base, anchor) => 날짜 | null]
// anchor: 범위의 앞 날짜 ("그 다음주 토요일"의 기준)
const RULES = [
  [/(\d{4})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})\s*일?/, (m) => {
    const s = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    return parseDateStr(s) ? s : null;
  }],
  [/(\d{1,2})\s*월\s*(\d{1,2})\s*일/, (m, base) => monthDay(base, Number(m[1]), Number(m[2]))],
  [/(?<![\d:])(\d{1,2})\s*[/.]\s*(\d{1,2})(?![\d:시])/, (m, base) => monthDay(base, Number(m[1]), Number(m[2]))],
  // "일주일 후 수요일", "2주 뒤 금요일" → N주 뒤부터 처음 오는 X요일
  [/(일주일|(\d+|한|두|세|네)\s*주\s*(?:일)?)\s*(?:후|뒤)(?:에)?\s*(?:의\s*)?([일월화수목금토])요일/, (m, base) => {
    // N주가 지난 뒤 처음 오는 X요일
    const n = m[1] === '일주일' ? 1 : num(m[2]);
    return n ? nextWeekday(addDays(base, 7 * n), WD[m[3]]) : null;
  }],
  [/(일주일|(\d+|한|두|세|네)\s*주\s*(?:일)?)\s*(?:후|뒤)/, (m, base) => {
    const n = m[1] === '일주일' ? 1 : num(m[2]);
    return n ? addDays(base, 7 * n) : null;
  }],
  [/(\d+|한|두|세)\s*(?:달|개월)\s*(?:후|뒤)/, (m, base) => {
    const n = num(m[1]);
    if (!n) return null;
    const d = parseDateStr(base); d.setMonth(d.getMonth() + n);
    return toDateStr(d);
  }],
  [/(\d+|하루|이틀|사흘|나흘)\s*일?\s*(?:후|뒤)/, (m, base) => {
    const n = num(m[1]);
    return n ? addDays(base, n) : null;
  }],
  // "그 다음주 토요일", "그 주 금요일" (앞 날짜 기준)
  [/그\s*(다음|담)?\s*주\s*([일월화수목금토])요일/, (m, base, anchor) => {
    const from = anchor || base;
    return dayInWeek(mondayOf(addDays(from, m[1] ? 7 : 0)), WD[m[2]]);
  }],
  [/(이번|금|다음|담|다다음|저번|지난)\s*주\s*([일월화수목금토])요일/, (m, base) => {
    const off = { 이번: 0, 금: 0, 다음: 1, 담: 1, 다다음: 2, 저번: -1, 지난: -1 }[m[1]];
    return dayInWeek(mondayOf(addDays(base, 7 * off)), WD[m[2]]);
  }],
  [/(이번|다음|담)\s*주\s*주?말/, (m, base) => dayInWeek(mondayOf(addDays(base, m[1] === '이번' ? 0 : 7)), 6)],
  [/주말/, (m, base) => nextWeekday(base, 6)],
  // 그냥 "토요일": 앞에 나온 날짜(없으면 오늘) 이후 처음 오는 토요일
  [/(?<![가-힣])([일월화수목금토])요일/, (m, base, anchor) => nextWeekday(anchor || base, WD[m[1]])],
  [/오늘|금일/, (m, base) => base],
  [/내일|낼/, (m, base) => addDays(base, 1)],
  [/모레/, (m, base) => addDays(base, 2)],
  [/글피/, (m, base) => addDays(base, 3)],
  // "20일" (이번 달, 지났으면 다음 달). "3일 후", "20일 동안"은 위에서 걸러짐
  [/(?<![\d월])(\d{1,2})\s*일(?!\s*(?:후|뒤|동안|간|째))/, (m, base) => {
    const d = Number(m[1]);
    if (d < 1 || d > 31) return null;
    const y = Number(base.slice(0, 4)); const mo = Number(base.slice(5, 7));
    let s = toDateStr(new Date(y, mo - 1, d));
    if (new Date(y, mo - 1, d).getDate() !== d) return null;
    if (s < base) s = toDateStr(new Date(y, mo, d));
    return s;
  }]
];

// 글 안의 날짜 표현을 모두 찾는다 (겹치지 않게, 앞에서부터)
export function findDateExprs(text, base = todayStr(), startAnchor = null) {
  const found = [];
  let anchor = startAnchor;
  const taken = (i, len) => found.some((f) => i < f.index + f.length && f.index < i + len);
  // 위치 순서대로 처리하려고 모든 규칙의 위치를 모은 뒤 정렬
  const hits = [];
  RULES.forEach(([re, fn], order) => {
    const g = new RegExp(re.source, 'g');
    let m;
    while ((m = g.exec(text))) {
      hits.push({ m, fn, order, index: m.index, length: m[0].length });
      if (!m[0].length) g.lastIndex++;
    }
  });
  // 같은 자리면 더 긴 것(구체적인 것)을 먼저
  hits.sort((a, b) => a.index - b.index || b.length - a.length || a.order - b.order);
  for (const h of hits) {
    if (taken(h.index, h.length)) continue;
    const date = h.fn(h.m, base, anchor);
    if (!date) continue;
    found.push({ date, index: h.index, length: h.length, text: h.m[0] });
    anchor = date;
  }
  return found.sort((a, b) => a.index - b.index);
}

// 글에서 날짜 표현을 지운 나머지
export function removeSpans(text, spans) {
  let out = text;
  for (const s of [...spans].sort((a, b) => b.index - a.index)) {
    out = out.slice(0, s.index) + ' ' + out.slice(s.index + s.length);
  }
  return out;
}
