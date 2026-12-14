// 할 일 + 고정 일정 달력 (한 달 보기)
import { WEEKDAY_KO, toDateStr, parseDateStr, todayStr } from '../date-utils.js';
import { schedulesOn } from '../schedule/store.js';
import { holidayName } from '../holidays/holidays.js';
import { nextOccurrence, nameOf } from '../../background/named-dates.js';

// month: 그 달 1일 "YYYY-MM-01"
// 음력 (한국 음력): "m.d" 대신 날은 숫자만, 1일(또는 달 첫날)은 "m.d"로 짧게
const dangi = (() => { try { return new Intl.DateTimeFormat('ko-KR-u-ca-dangi', { month: 'numeric', day: 'numeric' }); } catch { return null; } })();
function lunarText(y, m, d, showMonth) {
  if (!dangi) return '';
  const parts = dangi.formatToParts(new Date(y, m, d, 12));
  const mo = parts.find((p) => p.type === 'month')?.value || '';
  const day = parts.find((p) => p.type === 'day')?.value || '';
  const leap = /\D/.test(mo);
  const num = Number.parseInt(mo, 10);
  return showMonth || day === '1' ? `${leap ? '윤' : ''}${num}.${day}` : day;
}

export function renderCalendar(container, { month, selectedDate, todos, schedules, namedDates = [], lunar = true, onLunar, onPick, onMonth }) {
  const first = parseDateStr(month);
  const year = first.getFullYear();
  const m = first.getMonth();
  const today = todayStr();
  // 이 달의 기억해 둘 날 (생일·기념일, 음력은 그 해 양력으로)
  const nd = new Map();
  for (const e of namedDates) {
    const d = nextOccurrence(e, month);
    if (d && d.slice(0, 7) === month.slice(0, 7)) nd.set(d, [...(nd.get(d) || []), { full: nameOf(e), short: e.kind === '생일' && e.who !== '나' ? e.who : nameOf(e) }]);
  }

  container.innerHTML = `
    <div class="cal-head">
      <button class="cal-prev" type="button" title="지난달" aria-label="지난달"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg></button>
      <b>${year}년 ${m + 1}월</b>
      <button class="cal-next" type="button" title="다음 달" aria-label="다음 달"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button>
    </div>
    <div class="cal-sub"><button class="cal-lunar-btn${lunar ? ' on' : ''}" type="button" aria-pressed="${lunar}" title="음력 ${lunar ? '끄기' : '켜기'}"><i></i>음력 ${lunar ? '켬' : '끔'}</button></div>
    <div class="cal-grid"></div>`;
  container.querySelector('.cal-lunar-btn').onclick = () => onLunar?.(!lunar);
  container.querySelector('.cal-prev').onclick = () => onMonth(toDateStr(new Date(year, m - 1, 1)));
  container.querySelector('.cal-next').onclick = () => onMonth(toDateStr(new Date(year, m + 1, 1)));

  const grid = container.querySelector('.cal-grid');
  for (const w of WEEKDAY_KO) {
    const head = document.createElement('div');
    head.className = `cal-weekday${w === '일' ? ' off' : w === '토' ? ' sat' : ''}`;
    head.textContent = w;
    grid.appendChild(head);
  }

  // 1일 앞의 빈칸
  for (let i = 0; i < first.getDay(); i++) grid.appendChild(document.createElement('div'));

  const lastDay = new Date(year, m + 1, 0).getDate();
  for (let day = 1; day <= lastDay; day++) {
    const date = toDateStr(new Date(year, m, day));
    const cell = document.createElement('button');
    cell.className = 'cal-cell';
    if (date === today) cell.classList.add('today');
    if (date === selectedDate) cell.classList.add('selected');
    const wd = new Date(year, m, day).getDay();
    const holi = holidayName(date);
    if (wd === 0 || holi) cell.classList.add('off');
    else if (wd === 6) cell.classList.add('sat');

    const daySchedules = schedulesOn(schedules, date);
    const left = todos.filter((t) => t.date === date && !t.done).length;
    cell.innerHTML = `<span class="cal-day">${day}</span>`;
    if (lunar) {
      const lt = lunarText(year, m, day, day === 1);
      if (lt) { const l = document.createElement('span'); l.className = 'cal-lunar'; l.textContent = lt; cell.appendChild(l); }
    }
    if (holi) {
      const h = document.createElement('span');
      h.className = 'cal-holi';
      h.textContent = holi.split('·')[0].replace('대체공휴일', '대체휴일').replace('부처님오신날', '석가탄신');
      cell.appendChild(h);
    }
    for (const n of nd.get(date) || []) {
      const t = document.createElement('span');
      t.className = 'cal-nd';
      t.textContent = n.short;
      t.title = n.full;
      cell.appendChild(t);
    }
    // 일정 이름 (최대 2개) + 남은 할 일 수
    for (const s of daySchedules.slice(0, 2)) {
      const tag = document.createElement('span');
      tag.className = 'cal-tag';
      tag.textContent = s.title;
      cell.appendChild(tag);
    }
    if (daySchedules.length > 2) {
      const more = document.createElement('span');
      more.className = 'cal-more';
      more.textContent = `+${daySchedules.length - 2}`;
      cell.appendChild(more);
    }
    if (left) {
      const dot = document.createElement('span');
      dot.className = 'cal-todo';
      dot.textContent = `할 일 ${left}`;
      cell.appendChild(dot);
    }
    cell.title = [holi, ...(nd.get(date) || []).map((n) => n.full), ...daySchedules.map((s) => s.title), left ? `할 일 ${left}개` : ''].filter(Boolean).join('\n');
    cell.onclick = () => onPick(date);
    grid.appendChild(cell);
  }
}
