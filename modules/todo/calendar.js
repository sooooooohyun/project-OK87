// 할 일 + 고정 일정 달력 (한 달 보기)
import { WEEKDAY_KO, toDateStr, parseDateStr, todayStr } from '../date-utils.js';
import { schedulesOn } from '../schedule/store.js';

// month: 그 달 1일 "YYYY-MM-01"
export function renderCalendar(container, { month, selectedDate, todos, schedules, onPick, onMonth }) {
  const first = parseDateStr(month);
  const year = first.getFullYear();
  const m = first.getMonth();
  const today = todayStr();

  container.innerHTML = `
    <div class="cal-head">
      <button class="cal-prev">◀</button>
      <b>${year}년 ${m + 1}월</b>
      <button class="cal-next">▶</button>
    </div>
    <div class="cal-grid"></div>`;
  container.querySelector('.cal-prev').onclick = () => onMonth(toDateStr(new Date(year, m - 1, 1)));
  container.querySelector('.cal-next').onclick = () => onMonth(toDateStr(new Date(year, m + 1, 1)));

  const grid = container.querySelector('.cal-grid');
  for (const w of WEEKDAY_KO) {
    const head = document.createElement('div');
    head.className = 'cal-weekday';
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

    const daySchedules = schedulesOn(schedules, date);
    const left = todos.filter((t) => t.date === date && !t.done).length;
    cell.innerHTML = `<span class="cal-day">${day}</span>`;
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
    cell.title = [...daySchedules.map((s) => `📌 ${s.title}`), left ? `할 일 ${left}개` : ''].filter(Boolean).join('\n');
    cell.onclick = () => onPick(date);
    grid.appendChild(cell);
  }
}
