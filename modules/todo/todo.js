// 투두 모듈: 직접 추가·체크·수정·삭제 + AI가 만든 후보를 확인 후 추가
// 모듈 형태: { id, name, enabled, panelView, handlers }
// 저장: chrome.storage.local의 'todos' = [{ id, date, time, text, done, createdAt }]
//   date는 "YYYY-MM-DD", time은 "HH:MM"(24시간) 또는 "" (시간 없음)
import { TODO_MAX_LENGTH, TODO_MAX_CANDIDATES } from '../../config/defaults.js';
import {
  todayStr, toDateStr, validDate, validTime, addDays, formatKo
} from '../date-utils.js';
import { loadSchedules, schedulesOn, conflictAt } from '../schedule/store.js';
import { renderCalendar } from './calendar.js';
import { holidayName } from '../holidays/holidays.js';
import { daysBetween } from '../date-utils.js';
import { serial } from '../serial.js';
import { icon } from '../../ui/icons.js';
import { ICON } from '../ui.js';
import { takeFor } from '../link.js';

let box = null;          // 그려 넣을 상자
let candidates = [];     // AI가 제안한 후보 [{ date, time, text }] (아직 저장 안 됨)
let listening = false;
let selectedDate = todayStr(); // 지금 보고 있는 날짜
let showCalendar = true;       // 기본은 달력이 보이게 (달력 버튼으로 접기, 고른 값은 기억)
let calPrefLoaded = false;
let calendarMonth = null;      // 달력에서 보고 있는 달 (그 달 1일)

// ---- 시간 다루기 (시간 계산은 코드가 한다) ----

// 글 속의 "오후 5시", "오전 9시 30분", "17시", "17:30"을 찾아 시간과 나머지 글로 나눈다
function splitTime(text) {
  // "2시간"처럼 시간 길이는 시각으로 보지 않는다
  const re = /(오전|오후)?\s*(\d{1,2})\s*(?:시(?!간)\s*(?:(\d{1,2})\s*분|반)?|:(\d{2}))/;
  const m = re.exec(text);
  if (!m) return { time: '', text };
  let h = Number(m[2]);
  const min = m[3] ? Number(m[3]) : m[4] ? Number(m[4]) : /반/.test(m[0]) ? 30 : 0;
  if (m[1] === '오후' && h < 12) h += 12;
  if (m[1] === '오전' && h === 12) h = 0;
  const time = validTime(`${h}:${String(min).padStart(2, '0')}`);
  if (!time) return { time: '', text };
  const rest = (text.slice(0, m.index) + text.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim();
  return { time, text: rest || text };
}

// 시간 있는 것 먼저(이른 순), 시간 없는 것은 뒤에(추가한 순)
function byTime(a, b) {
  if (a.time && b.time) return a.time.localeCompare(b.time);
  if (a.time) return -1;
  if (b.time) return 1;
  return a.createdAt - b.createdAt;
}

// 글자 정리: 앞뒤 공백 제거, 길이 제한
function clean(text) {
  return String(text ?? '').trim().slice(0, TODO_MAX_LENGTH);
}

// ---- 저장 ----
async function loadTodos() {
  const { todos } = await chrome.storage.local.get('todos');
  if (!Array.isArray(todos)) return [];
  // 예전에 시간 없이 저장된 항목은 글에서 시간을 찾아 나눠 준다
  // 날짜가 없는 예전 항목은 만든 날짜로 넣어 준다
  return todos
    .map((t) => (t.time === undefined ? { ...t, ...splitTime(t.text) } : t))
    .map((t) => (t.date ? t : { ...t, date: toDateStr(new Date(t.createdAt || Date.now())) }));
}
async function saveTodos(todos) {
  await chrome.storage.local.set({ todos });
}
async function addTodos(items) {
  const todos = await loadTodos();
  for (const item of items) {
    // 같은 내용이 이미 있으면 다시 넣지 않는다
    const date = item.date || selectedDate;
    if (todos.some((t) => t.text === item.text && t.time === item.time && t.date === date && !t.done)) continue;
    todos.push({
      id: crypto.randomUUID(), date, time: item.time, text: item.text,
      deadline: Boolean(item.deadline), done: false, createdAt: Date.now()
    });
  }
  await saveTodos(todos);
}

// 시간 입력칸 + 글 입력칸 한 쌍 만들기 (후보, 수정, 직접 추가에서 같이 씀)
function timeAndTextInputs(time = '', text = '') {
  const timeInput = document.createElement('input');
  timeInput.type = 'time';
  timeInput.className = 'todo-time-input';
  timeInput.value = time;
  const textInput = document.createElement('input');
  textInput.type = 'text';
  textInput.className = 'todo-edit';
  textInput.maxLength = TODO_MAX_LENGTH;
  textInput.value = text;
  return { timeInput, textInput };
}

// 입력칸 값 → { time, text }. 시간칸이 비어 있으면 글에서 시간을 찾아 본다.
function readInputs(timeInput, textInput) {
  const text = clean(textInput.value);
  const time = validTime(timeInput.value);
  return time ? { time, text } : splitTime(text);
}

// ---- 그리기 ----
const render = serial(renderNow);

async function renderNow() {
  if (!box?.isConnected) return; // 카드가 닫혀 있으면 다시 그리지 않음
  const allTodos = await loadTodos();
  const schedules = await loadSchedules();
  const { namedDates = [], todoShowCal, todoLunar } = await chrome.storage.local.get(['namedDates', 'todoShowCal', 'todoLunar']);
  if (!calPrefLoaded) { calPrefLoaded = true; if (todoShowCal === false) showCalendar = false; }
  const todos = allTodos.filter((t) => t.date === selectedDate).sort(byTime);
  const isToday = selectedDate === todayStr();
  box.innerHTML = `
    <div class="todo-head">
      <h2>할 일</h2>
      <button class="todo-cal-btn" title="달력">${icon('calendar', 18)}</button>
    </div>
    <div class="todo-calendar"></div>
    <div class="todo-datebar">
      <button class="todo-prev" title="전날">${icon('left', 16, 2.4)}</button>
      <span class="todo-date"></span>
      <button class="todo-next" title="다음 날">${icon('right', 16, 2.4)}</button>
      <button class="todo-today"${isToday ? ' hidden' : ''}>오늘</button>
    </div>
    <div class="todo-carry"></div>
    <div class="todo-deadlines"></div>
    <div class="todo-candidates"></div>
    <ul class="todo-day-schedules"></ul>
    <ul class="todo-list"></ul>
    <form class="todo-add"></form>`;

  // 날짜 이동
  box.querySelector('.todo-date').textContent = `${formatKo(selectedDate)}${isToday ? ' · 오늘' : ''}${holidayName(selectedDate) ? ' · ' + holidayName(selectedDate).split('·')[0] : ''}`;
  box.querySelector('.todo-prev').onclick = () => { selectedDate = addDays(selectedDate, -1); render(); };
  box.querySelector('.todo-next').onclick = () => { selectedDate = addDays(selectedDate, 1); render(); };
  box.querySelector('.todo-today').onclick = () => { selectedDate = todayStr(); render(); };

  // 달력 (📅 누르면 열고 닫기, 날짜 누르면 그 날로 이동)
  box.querySelector('.todo-cal-btn').onclick = () => { showCalendar = !showCalendar; chrome.storage.local.set({ todoShowCal: showCalendar }); render(); };
  if (showCalendar) {
    if (!calendarMonth) calendarMonth = selectedDate.slice(0, 8) + '01';
    renderCalendar(box.querySelector('.todo-calendar'), {
      month: calendarMonth,
      selectedDate,
      todos: allTodos,
      schedules,
      namedDates,
      lunar: todoLunar !== false,
      onLunar: (on) => { chrome.storage.local.set({ todoLunar: on }); render(); },
      onPick: (date) => { selectedDate = date; render(); },
      onMonth: (month) => { calendarMonth = month; render(); }
    });
  }

  const today = todayStr();

  // 마감일 (D-day): 마감으로 표시한 할 일은 그 날까지 매일 위에 보여 준다
  const deadlines = allTodos.filter((t) => t.deadline && !t.done && t.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date));
  if (deadlines.length) {
    const dl = box.querySelector('.todo-deadlines');
    for (const t of deadlines.slice(0, 5)) {
      const n = daysBetween(today, t.date); // 남은 날 계산은 코드가 한다
      const row = document.createElement('div');
      row.className = 'deadline-row' + (n <= 1 ? ' urgent' : '');
      row.textContent = `${n === 0 ? 'D-DAY' : 'D-' + n} ⏰ ${t.text} (${formatKo(t.date)})`;
      row.onclick = () => { selectedDate = t.date; render(); };
      dl.appendChild(row);
    }
  }

  // 그 날의 고정 일정 (회색으로 위에 표시)
  const dayBox = box.querySelector('.todo-day-schedules');
  for (const sch of schedulesOn(schedules, selectedDate)) {
    const li = document.createElement('li');
    li.className = 'todo-row day-schedule';
    li.innerHTML = `<span class="todo-time"></span><span class="todo-text"></span>`;
    li.querySelector('.todo-time').textContent = sch.start ? `${sch.start}${sch.end ? '~' + sch.end : ''}` : '종일';
    li.querySelector('.todo-text').textContent = sch.title;
    dayBox.appendChild(li);
  }

  // AI 후보 (사용자가 고치고 확정해야 저장됨)
  if (candidates.length) {
    const cbox = box.querySelector('.todo-candidates');
    cbox.innerHTML = `<p class="small">Ok87이 찾은 할 일이에요. 고치거나 빼고 추가하세요.</p>`;
    const rows = candidates.map((c) => {
      const row = document.createElement('div');
      row.className = 'todo-row';
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.checked = true;
      const dateInput = document.createElement('input');
      dateInput.type = 'date';
      dateInput.className = 'todo-date-input';
      dateInput.value = c.date || selectedDate;
      const { timeInput, textInput } = timeAndTextInputs(c.time, c.text);
      row.append(check, dateInput, timeInput, textInput);
      cbox.appendChild(row);
      return { check, dateInput, timeInput, textInput, deadline: c.deadline };
    });
    const ok = document.createElement('button');
    ok.textContent = '선택한 것 추가';
    const cancel = document.createElement('button');
    cancel.textContent = '취소';
    ok.onclick = async () => {
      const picked = rows
        .filter((r) => r.check.checked)
        .map((r) => ({
          ...readInputs(r.timeInput, r.textInput),
          date: validDate(r.dateInput.value) || selectedDate,
          deadline: r.deadline
        }))
        .filter((item) => item.text);
      candidates = [];
      if (picked.length) selectedDate = picked[0].date; // 추가한 날짜로 이동해서 보여 주기
      await addTodos(picked); // 저장되면 onChanged로 다시 그려짐
      render();
    };
    cancel.onclick = () => { candidates = []; render(); };
    cbox.append(ok, cancel);
  }

  // 저장된 할 일 목록 (시간 순)
  const list = box.querySelector('.todo-list');
  if (!todos.length) list.innerHTML = `<li class="empty">이 날은 할 일이 없어요.</li>`;
  for (const todo of todos) {
    const li = document.createElement('li');
    li.className = 'todo-row' + (todo.done ? ' done' : '');
    li.innerHTML = `
      <input type="checkbox">
      <span class="todo-time"></span>
      <span class="todo-text" title="더블클릭해서 고치기"></span>
      <button class="todo-icon todo-deadline" title="마감일로 표시 (D-day)">${icon('alarm', 16)}</button>
      <button class="todo-icon todo-pomo" title="이 일로 집중 타이머 시작">${icon('focus', 16)}</button>
      <button class="todo-del" title="삭제">${icon('close', 14, 2.2)}</button>`;
    const check = li.querySelector('input');
    const timeSpan = li.querySelector('.todo-time');
    const textSpan = li.querySelector('.todo-text');
    check.checked = todo.done;
    timeSpan.textContent = todo.time;
    textSpan.textContent = todo.text;
    // 고정 일정 시간과 겹치면 경고 (겹침 계산은 코드가 함)
    const clash = conflictAt(schedules, todo.date, todo.time);
    if (clash && !todo.done) {
      li.classList.add('clash');
      li.title = `"${clash.title}" 시간(${clash.start}~${clash.end})과 겹쳐요`;
      textSpan.textContent = todo.text;
    }

    // 마감 표시 켜고 끄기
    const dlBtn = li.querySelector('.todo-deadline');
    dlBtn.classList.toggle('on', Boolean(todo.deadline));
    dlBtn.onclick = async () => {
      const all = await loadTodos();
      const t = all.find((x) => x.id === todo.id);
      if (t) t.deadline = !t.deadline;
      await saveTodos(all);
    };
    // 포모도로 시작 (서비스 워커가 알람으로 시간을 잰다)
    li.querySelector('.todo-pomo').onclick = () =>
      chrome.runtime.sendMessage({ type: 'POMODORO_START', task: todo.text });

    // 완료 체크
    check.onchange = async () => {
      const all = await loadTodos();
      const t = all.find((x) => x.id === todo.id);
      if (t) t.done = check.checked;
      await saveTodos(all);
    };
    // 더블클릭으로 시간과 내용 수정
    const startEdit = () => {
      const { timeInput, textInput } = timeAndTextInputs(todo.time, todo.text);
      timeSpan.replaceWith(timeInput);
      textSpan.replaceWith(textInput);
      textInput.focus();
      let finished = false;
      const finish = async () => {
        if (finished) return;
        finished = true;
        const item = readInputs(timeInput, textInput);
        const all = await loadTodos();
        const t = all.find((x) => x.id === todo.id);
        if (t && item.text) Object.assign(t, item);
        await saveTodos(all);
        render();
      };
      // 시간칸 ↔ 글칸 사이를 옮겨 다닐 때는 끝내지 않는다
      const onBlur = () => setTimeout(() => {
        if (![timeInput, textInput].includes(document.activeElement)) finish();
      }, 0);
      timeInput.onblur = onBlur;
      textInput.onblur = onBlur;
      const onKey = (e) => {
        if (e.key === 'Enter') finish();
        if (e.key === 'Escape') { finished = true; render(); }
      };
      timeInput.onkeydown = onKey;
      textInput.onkeydown = onKey;
    };
    timeSpan.ondblclick = startEdit;
    textSpan.ondblclick = startEdit;
    // 삭제
    li.querySelector('.todo-del').onclick = async () => {
      await saveTodos((await loadTodos()).filter((x) => x.id !== todo.id));
    };
    list.appendChild(li);
  }

  // 직접 추가: 시간(선택) + 내용
  const form = box.querySelector('.todo-add');
  const { timeInput, textInput } = timeAndTextInputs();
  textInput.placeholder = '할 일 추가';
  const addBtn = document.createElement('button');
  addBtn.type = 'submit';
  addBtn.className = 'ok-go';
  addBtn.title = '추가';
  addBtn.innerHTML = ICON.plus;
  const sep = document.createElement('i');
  sep.className = 'sep';
  form.classList.add('ok-bar');
  form.append(timeInput, sep, textInput, addBtn);
  form.onsubmit = async (e) => {
    e.preventDefault();
    const item = readInputs(timeInput, textInput);
    if (item.text) await addTodos([item]);
  };
}

export default {
  id: 'todo',
  name: '할 일',
  enabled: true,
  alwaysVisible: true, // 투두는 패널에 항상 표시

  // 사이드패널 콘텐츠 영역에 그리는 함수
  panelView(container) {
    box = container;
    if (!listening) {
      listening = true;
      // 다른 모듈(메모, 준비물)이 할 일 후보를 보낼 때
      window.addEventListener('ok87:todo-candidates', (e) => {
        this.handlers.onAIResponse({ todos: e.detail });
      });
      chrome.storage.onChanged.addListener((changes) => {
        if (changes.todos || changes.schedules || changes.namedDates) render();
      });
    }
    // 다른 기능(메모 "보내기")이 넘긴 할 일
    const sent = takeFor('todo');
    if (sent?.todos) this.handlers.onAIResponse({ todos: sent.todos });
    render();
  },

  handlers: {
    // AI 응답에 할 일 후보가 있으면 보여 준다 (바로 저장하지 않음)
    onAIResponse(data) {
      if (!Array.isArray(data?.todos)) return;
      const list = data.todos
        .map((t) => {
          // 예전 형식(글자만)도 받아 준다
          if (typeof t === 'string') return splitTime(clean(t));
          const text = clean(t?.text);
          const time = validTime(t?.time);
          const date = validDate(t?.date, { minDays: -1, maxDays: 366 }) || todayStr();
          return { ...(time ? { time, text } : splitTime(text)), date, deadline: Boolean(t?.deadline) };
        })
        .filter((t) => t.text)
        .slice(0, TODO_MAX_CANDIDATES);
      if (!list.length) return;
      // 확인 단계 없이 바로 추가 (틀리면 ✕로 지우면 된다)
      selectedDate = list[0].date || selectedDate;
      addTodos(list).then(() => render());
    }
  }
};
