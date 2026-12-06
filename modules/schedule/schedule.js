// 고정 일정 모듈: 매주/몇 주마다 반복 일정과 특정 날짜 일정
// AI가 일정을 찾으면 "고정할까요?" 후보로 보여 주고, 사용자가 확인해야 저장한다.
import { WEEKDAY_KO, todayStr } from '../date-utils.js';
import {
  loadSchedules, addSchedule, deleteSchedule, normalizeSchedule, describeSchedule
} from './store.js';
import { serial } from '../serial.js';

let box = null;
let candidates = [];   // AI가 제안한 일정 (아직 저장 안 됨)
let listening = false;
let open = false;      // 목록 펼침 여부

// 일정 입력칸 묶음 (후보 수정, 직접 추가에서 같이 씀)
function scheduleEditor(item = {}) {
  const el = document.createElement('div');
  el.className = 'sch-editor';
  el.innerHTML = `
    <input type="text" class="sch-title" placeholder="일정 이름">
    <div class="sch-line">
      <select class="sch-type">
        <option value="weekly">매주 반복</option>
        <option value="date">특정 날짜</option>
      </select>
      <select class="sch-interval">
        <option value="1">매주</option>
        <option value="2">2주마다</option>
        <option value="3">3주마다</option>
        <option value="4">4주마다</option>
      </select>
      <input type="date" class="sch-date">
    </div>
    <div class="sch-line sch-days">
      ${WEEKDAY_KO.map((d, i) => `<label><input type="checkbox" value="${i}">${d}</label>`).join('')}
    </div>
    <div class="sch-line">
      <input type="time" class="sch-start"> ~ <input type="time" class="sch-end">
      <span class="small">(비우면 종일)</span>
    </div>`;
  const $ = (sel) => el.querySelector(sel);
  $('.sch-title').value = item.title || '';
  $('.sch-type').value = item.type === 'date' ? 'date' : 'weekly';
  $('.sch-interval').value = String(item.interval || 1);
  $('.sch-date').value = item.date || todayStr();
  $('.sch-start').value = item.start || '';
  $('.sch-end').value = item.end || '';
  for (const box of el.querySelectorAll('.sch-days input')) {
    box.checked = (item.days || []).includes(Number(box.value));
  }
  // 종류에 따라 필요한 칸만 보이기
  const sync = () => {
    const weekly = $('.sch-type').value === 'weekly';
    $('.sch-interval').hidden = !weekly;
    $('.sch-days').hidden = !weekly;
    $('.sch-date').hidden = weekly;
  };
  $('.sch-type').onchange = sync;
  sync();

  // 입력값 → 검사된 일정 (틀리면 null)
  const read = () => normalizeSchedule({
    title: $('.sch-title').value,
    type: $('.sch-type').value,
    interval: $('.sch-interval').value,
    anchor: item.anchor || todayStr(),
    days: [...el.querySelectorAll('.sch-days input:checked')].map((b) => Number(b.value)),
    date: $('.sch-date').value,
    start: $('.sch-start').value,
    end: $('.sch-end').value
  });
  return { el, read };
}

const render = serial(renderNow);

async function renderNow() {
  if (!box?.isConnected) return; // 카드가 닫혀 있으면 다시 그리지 않음
  const schedules = await loadSchedules();
  box.innerHTML = '';

  // AI 후보: "고정할까요?"
  if (candidates.length) {
    const cbox = document.createElement('div');
    cbox.className = 'todo-candidates';
    cbox.innerHTML = `<p class="small">이 일정을 고정할까요? 고치거나 빼고 저장하세요.</p>`;
    const rows = candidates.map((c) => {
      const row = document.createElement('div');
      row.className = 'sch-candidate';
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.checked = true;
      const editor = scheduleEditor(c);
      row.append(check, editor.el);
      cbox.appendChild(row);
      return { check, editor };
    });
    const ok = document.createElement('button');
    ok.textContent = '고정하기';
    const cancel = document.createElement('button');
    cancel.textContent = '취소';
    const msg = document.createElement('p');
    msg.className = 'small';
    ok.onclick = async () => {
      const picked = rows.filter((r) => r.check.checked).map((r) => r.editor.read());
      if (picked.includes(null)) {
        msg.textContent = '이름, 요일(또는 날짜)을 확인해 주세요.';
        return;
      }
      for (const item of picked) await addSchedule(item);
      candidates = [];
      open = true;
      render();
    };
    cancel.onclick = () => { candidates = []; render(); };
    cbox.append(ok, cancel, msg);
    box.appendChild(cbox);
  }

  // 저장된 고정 일정 (접었다 펴기)
  const details = document.createElement('details');
  details.open = open;
  details.ontoggle = () => { open = details.open; };
  details.innerHTML = `<summary><b>일정 (반복·여러 날) (${schedules.length})</b></summary>`;
  const list = document.createElement('ul');
  list.className = 'todo-list';
  if (!schedules.length) list.innerHTML = '<li class="empty">고정 일정이 없어요.</li>';
  for (const s of schedules) {
    const li = document.createElement('li');
    li.className = 'todo-row';
    li.innerHTML = `<span class="todo-text"><b></b> <span class="small"></span></span>
      <button class="todo-del" title="삭제">✕</button>`;
    li.querySelector('b').textContent = s.title;
    li.querySelector('.small').textContent = describeSchedule(s);
    li.querySelector('.todo-del').onclick = () => deleteSchedule(s.id);
    list.appendChild(li);
  }
  details.appendChild(list);

  // 직접 추가
  const editor = scheduleEditor();
  const addBtn = document.createElement('button');
  addBtn.textContent = '일정 추가';
  const msg = document.createElement('p');
  msg.className = 'small';
  addBtn.onclick = async () => {
    const item = editor.read();
    if (!item) { msg.textContent = '이름, 요일(또는 날짜)을 확인해 주세요.'; return; }
    await addSchedule(item);
  };
  // 직접 추가 칸은 평소 접어 둔다 (카드가 짧고 깔끔하게)
  const addBox = document.createElement('details');
  addBox.className = 'sch-add';
  addBox.innerHTML = '<summary class="small">직접 추가</summary>';
  addBox.append(editor.el, addBtn, msg);
  details.appendChild(addBox);
  box.appendChild(details);
}

export default {
  id: 'schedule',
  name: '고정 일정',
  enabled: true,
  alwaysVisible: true, // 접힌 상태로 항상 있음 (후보가 오면 펼쳐서 보여 줌)

  panelView(container) {
    box = container;
    if (!listening) {
      listening = true;
      chrome.storage.onChanged.addListener((changes) => { if (changes.schedules) render(); });
    }
    render();
  },

  handlers: {
    // AI 응답의 일정은 바로 저장하지 않고 후보로 보여 준다
    onAIResponse(data) {
      if (!Array.isArray(data?.schedules)) return;
      const list = data.schedules.map(normalizeSchedule).filter(Boolean).slice(0, 5);
      if (!list.length) return;
      // 확인 단계 없이 바로 저장 (틀리면 목록에서 ✕)
      open = true;
      (async () => { for (const item of list) await addSchedule(item); render(); })();
    }
  }
};
