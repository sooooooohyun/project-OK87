// 한국어 날짜 표현 읽기 (AI 없이). 날짜 계산은 전부 코드가 한다.
// 지원: 오늘·내일·모레·글피, N일/N주/N달 후(뒤), 일주일 후 수요일, (이번/다음/다다음/그 다음)주 X요일, X요일,
//       12월 20일, 12/20, 2026-12-20, 20일, 주말
// findDateExprs(text) → [{ date, index, length, text }] (앞에서부터)
import { todayStr, addDays, weekdayOf, parseDateStr, toDateStr } from '../modules/date-utils.js';
import { upcomingHolidays } from '../modules/holidays/holidays.js';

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

const YEAR_OFF = { 올해: 0, 금년: 0, 올: 0, 내년: 1, 후년: 2 };
const MONTH_OFF = { 이번: 0, 요번: 0, 이: 0, 다음: 1, 담: 1, 다다음: 2, 저번: -1, 지난: -1 };
const PART_DAY = { 초: 1, 중순: 15, 말: 99, 말일: 99 }; // 99 = 그 달 마지막 날
// 연·월·일 → 날짜 (99일 = 말일)
function ymd(y, m, d) {
  if (m < 1 || m > 12) return null;
  const last = new Date(y, m, 0).getDate();
  if (d === 99) d = last;
  if (d < 1 || d > last) return null;
  return toDateStr(new Date(y, m - 1, d));
}
function monthOff(base, off, d) {
  const y = Number(base.slice(0, 4)); const mo = Number(base.slice(5, 7)) - 1 + off;
  return ymd(y + Math.floor(mo / 12), ((mo % 12) + 12) % 12 + 1, d);
}

const daysBetweenStr = (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000);

// 규칙 목록: [정규식, (match, base, anchor) => 날짜 | null]
// anchor: 범위의 앞 날짜 ("그 다음주 토요일"의 기준)
const RULES = [
  // 명절·공휴일 이름: "추석에", "설날 전날", "크리스마스부터"
  [/(?<![가-힣])(크리스마스\s*이브|성탄\s*이브)/, (m, base) => { const y = Number(base.slice(0, 4)); const d = `${y}-12-24`; return d >= base ? d : `${y + 1}-12-24`; }],
  [/(?<![가-힣])(설날|구정|추석|한가위|어린이날|새해|신정|크리스마스|성탄절|광복절|한글날|개천절|삼일절|현충일|석가탄신일|부처님\s*오신\s*날|초파일)(?=\s|$|에|엔|은|는|이|가|까지|부터|에서|날|연휴|때|전|당일|\?)/, (m, base) => {
    const name = { 구정: '설날', 한가위: '추석', 새해: '신정', 크리스마스: '성탄절', 석가탄신일: '부처님오신날', 초파일: '부처님오신날' }[m[1]] || m[1].replace(/\s+/g, '');
    const hits = upcomingHolidays(base).filter((h) => h.name.split('·').includes(name));
    if (!hits.length) return null;
    return hits.length >= 3 && /설날|추석/.test(name) && daysBetweenStr(hits[0].date, hits[1].date) === 1 ? hits[1].date : hits[0].date; // 명절은 가운데 날(당일)
  }],
  // "내년 3월 5일", "후년 1월 1일"
  [/(?<![가-힣])(내년|후년|올해|금년|올)\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일/, (m, base) => ymd(Number(base.slice(0, 4)) + YEAR_OFF[m[1]], Number(m[2]), Number(m[3]))],
  // "다음달 22일", "다다음 달 3일", "이번달 30일"
  [/(?<![가-힣])(이번|요번|이|다음|담|다다음|저번|지난)\s*달\s*(\d{1,2})\s*일/, (m, base) => monthOff(base, MONTH_OFF[m[1]], Number(m[2]))],
  // "이번달 말", "다음달 초", "다음 달 중순", "이달 말일"
  [/(?<![가-힣])(이번|요번|이|다음|담|다다음)\s*달\s*(말일|말|초|중순)/, (m, base) => monthOff(base, MONTH_OFF[m[1]], PART_DAY[m[2]])],
  // "3월 말", "내년 3월 초"
  [/(?<![가-힣])(?:(내년|후년|올해|금년|올)\s*)?(\d{1,2})\s*월\s*(말일|말|초|중순)/, (m, base) => {
    const y = m[1] ? Number(base.slice(0, 4)) + YEAR_OFF[m[1]] : null;
    if (y) return ymd(y, Number(m[2]), PART_DAY[m[3]]);
    const s = ymd(Number(base.slice(0, 4)), Number(m[2]), PART_DAY[m[3]]);
    return s && s < addDays(base, -30) ? ymd(Number(base.slice(0, 4)) + 1, Number(m[2]), PART_DAY[m[3]]) : s;
  }],
  // "내년 3월" (날짜 없이 달만) → 그 달 1일
  [/(내년|후년)\s*(\d{1,2})\s*월(?!\s*\d)/, (m, base) => ymd(Number(base.slice(0, 4)) + YEAR_OFF[m[1]], Number(m[2]), 1)],
  // "다음 달" (날짜 없이) → 다음 달 1일
  [/(?<![가-힣])(다음|담|다다음)\s*달(?!\s*(\d|말|초|중순))/, (m, base) => monthOff(base, MONTH_OFF[m[1]], 1)],
  [/(\d{4})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})\s*일?/, (m) => {
    const s = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    return parseDateStr(s) ? s : null;
  }],
  [/(\d{1,2})\s*월\s*(\d{1,2})\s*일/, (m, base) => monthDay(base, Number(m[1]), Number(m[2]))],
  [/(?<![\d:])(\d{1,2})\s*[/.]\s*(\d{1,2})(?![\d:시])/, (m, base) => monthDay(base, Number(m[1]), Number(m[2]))],
  // "일주일 후 수요일", "2주 뒤 금요일" → N주 뒤부터 처음 오는 X요일
  [/(일주일|이\s*주|삼\s*주|(\d+|한|두|세|네)\s*주\s*(?:일)?)\s*(?:후|뒤)(?:에)?\s*(?:의\s*)?([일월화수목금토])(?:요일|욜)/, (m, base) => {
    // N주가 지난 뒤 처음 오는 X요일
    const n = m[1] === '일주일' ? 1 : /^이\s*주$/.test(m[1]) ? 2 : /^삼\s*주$/.test(m[1]) ? 3 : num(m[2]);
    return n ? nextWeekday(addDays(base, 7 * n), WD[m[3]]) : null;
  }],
  [/(일주일|이\s*주|삼\s*주|(\d+|한|두|세|네)\s*주\s*(?:일)?)\s*(?:후|뒤)/, (m, base) => {
    const n = m[1] === '일주일' ? 1 : /^이\s*주$/.test(m[1]) ? 2 : /^삼\s*주$/.test(m[1]) ? 3 : num(m[2]);
    return n ? addDays(base, 7 * n) : null;
  }],
  [/(\d+|한|두|세|이|삼)\s*(?:달|개월)\s*(?:후|뒤)/, (m, base) => {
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
  [/그\s*(다음|담)?\s*주\s*([일월화수목금토])(?:요일|욜)/, (m, base, anchor) => {
    const from = anchor || base;
    return dayInWeek(mondayOf(addDays(from, m[1] ? 7 : 0)), WD[m[2]]);
  }],
  [/(이번|금|다음|담|다다음|저번|지난)\s*주\s*([일월화수목금토])(?:요일|욜)/, (m, base) => {
    const off = { 이번: 0, 금: 0, 다음: 1, 담: 1, 다다음: 2, 저번: -1, 지난: -1 }[m[1]];
    return dayInWeek(mondayOf(addDays(base, 7 * off)), WD[m[2]]);
  }],
  [/(이번|다음|담)\s*주\s*주?말/, (m, base) => dayInWeek(mondayOf(addDays(base, m[1] === '이번' ? 0 : 7)), 6)],
  [/주말/, (m, base) => nextWeekday(base, 6)],
  // 그냥 "토요일": 앞에 나온 날짜(없으면 오늘) 이후 처음 오는 토요일
  [/(?<![가-힣])([일월화수목금토])(?:요일|욜)/, (m, base, anchor) => nextWeekday(anchor || base, WD[m[1]])],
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
