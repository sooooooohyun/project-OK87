// 날짜·시간 계산은 모두 이 파일의 함수로 한다. (AI가 계산하지 않음)
// 날짜는 "YYYY-MM-DD", 시각은 "HH:MM"(24시간) 글자로 저장한다. 모두 내 컴퓨터 시간 기준.

export const WEEKDAY_KO = ['일', '월', '화', '수', '목', '금', '토'];

// Date → "YYYY-MM-DD"
export function toDateStr(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function todayStr() {
  return toDateStr(new Date());
}

// "YYYY-MM-DD" → Date (틀린 날짜면 null)
export function parseDateStr(str) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(str ?? ''));
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return toDateStr(d) === str ? d : null; // 2월 30일 같은 날짜 거르기
}

// 날짜 형식과 범위 검사. 맞으면 그대로, 틀리면 ""
export function validDate(str, { minDays = -366, maxDays = 366 } = {}) {
  const d = parseDateStr(str);
  if (!d) return '';
  const diff = daysBetween(todayStr(), str);
  return diff >= minDays && diff <= maxDays ? str : '';
}

export function addDays(str, n) {
  const d = parseDateStr(str);
  d.setDate(d.getDate() + n);
  return toDateStr(d);
}

// a에서 b까지 며칠인지
export function daysBetween(a, b) {
  return Math.round((parseDateStr(b) - parseDateStr(a)) / 86400000);
}

export function weekdayOf(str) {
  return parseDateStr(str).getDay();
}

// "12월 4일 (금)"
export function formatKo(str) {
  const d = parseDateStr(str);
  // 반년보다 멀면 연도도 붙인다 ("2027년 3월 5일 (금)")
  const far = Math.abs(d - parseDateStr(todayStr())) > 180 * 86400000 && d.getFullYear() !== new Date().getFullYear();
  return `${far ? d.getFullYear() + '년 ' : ''}${d.getMonth() + 1}월 ${d.getDate()}일 (${WEEKDAY_KO[d.getDay()]})`;
}

// "HH:MM" 검사. 맞으면 두 자리로 맞춰서, 틀리면 ""
export function validTime(time) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(time ?? '').trim());
  if (!m) return '';
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return '';
  return `${String(h).padStart(2, '0')}:${m[2]}`;
}

// "HH:MM" → 분
export function timeToMin(time) {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

// 지난 시각을 짧게: 방금 · n분 전 · n시간 전 · 12월 3일 (마인드맵·긴 글 목록)
export function ago(ts) {
  const m = (Date.now() - ts) / 60000;
  if (m < 1) return '방금';
  if (m < 60) return `${Math.floor(m)}분 전`;
  if (m < 1440) return `${Math.floor(m / 60)}시간 전`;
  const d = new Date(ts);
  return `${d.getMonth() + 1}월 ${d.getDate()}일`;
}
