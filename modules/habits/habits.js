// 습관 체크 모듈 (패널). 매일 하는 일을 체크하면 연속 기록 🔥이 쌓인다.
import { loadHabits, addHabit, deleteHabit, toggleToday, streakOf, bestStreakOf } from './store.js';
import { HABIT_MAX_LENGTH } from '../../config/defaults.js';
import { todayStr } from '../date-utils.js';
import { serial } from '../serial.js';

let box = null;
let listening = false;
const state = { open: true };

const render = serial(renderNow);

async function renderNow() {
  if (!box?.isConnected) return; // 카드가 닫혀 있으면 다시 그리지 않음
  const habits = await loadHabits();
  const today = todayStr();
  const doneCount = habits.filter((h) => h.days.includes(today)).length;
  box.innerHTML = '';
  const details = document.createElement('details');
  details.open = state.open;
  details.ontoggle = () => { state.open = details.open; };
  details.innerHTML = `<summary><b>습관 체크 (${doneCount}/${habits.length})</b></summary>`;

  const list = document.createElement('ul');
  list.className = 'habit-list';
  for (const h of habits) {
    const done = h.days.includes(today);
    const streak = streakOf(h, today);
    const li = document.createElement('li');
    li.className = 'habit-row' + (done ? ' done' : '');
    li.innerHTML = `
      <label><input type="checkbox"> <span class="habit-text"></span></label>
      <span class="habit-streak"></span>
      <button class="todo-del" title="삭제">✕</button>`;
    const check = li.querySelector('input');
    check.checked = done;
    check.onchange = () => toggleToday(h.id, check.checked);
    li.querySelector('.habit-text').textContent = h.text;
    const best = bestStreakOf(h);
    li.querySelector('.habit-streak').textContent = streak ? `${streak}일 연속` : '';
    li.querySelector('.habit-streak').title = `최고 기록 ${best}일`;
    li.querySelector('.todo-del').onclick = () => deleteHabit(h.id);
    list.appendChild(li);
  }
  details.appendChild(list);
  if (!habits.length) {
    const p = document.createElement('p');
    p.className = 'small';
    p.textContent = '매일 할 일을 넣고 체크해요.';
    details.appendChild(p);
  }

  const form = document.createElement('form');
  form.className = 'add-row';
  form.innerHTML = `<input type="text" maxlength="${HABIT_MAX_LENGTH}" placeholder="새 습관"><button type="submit">추가</button>`;
  form.onsubmit = async (e) => {
    e.preventDefault();
    const input = form.querySelector('input');
    if (await addHabit(input.value)) input.value = '';
  };
  details.appendChild(form);
  box.appendChild(details);
}

export default {
  id: 'habits',
  name: '습관 체크',
  enabled: true,
  alwaysVisible: true,

  panelView(container) {
    box = container;
    if (!listening) {
      listening = true;
      chrome.storage.onChanged.addListener((changes) => { if (changes.habits) render(); });
    }
    render();
  },

  handlers: {}
};
