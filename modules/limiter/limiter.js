// 사이트 사용 시간 제한 모듈 (패널 화면)
// AI가 "오늘 유튜브 1시간만" 같은 말을 찾으면 후보로 보여 주고, 사용자가 확인해야 적용한다.
import {
  loadLimits, saveLimits, loadUsage, loadReleased, normalizeSite, clampMinutes,
  todayLimit, usedSeconds, setLimit
} from './store.js';
import { todayStr } from '../date-utils.js';
import { serial } from '../serial.js';

let box = null;
let candidates = []; // [{ site, minutes, todayOnly }]
let listening = false;
let open = false;

function siteRow(site = '', minutes = '', todayOnly = false) {
  const el = document.createElement('div');
  el.className = 'sch-line';
  el.innerHTML = `
    <input type="text" class="lim-site" placeholder="youtube.com">
    <input type="number" class="lim-min" min="1" max="1440" placeholder="60"> 분
    <label class="small"><input type="checkbox" class="lim-today"> 오늘만</label>`;
  el.querySelector('.lim-site').value = site;
  el.querySelector('.lim-min').value = minutes;
  el.querySelector('.lim-today').checked = todayOnly;
  const read = () => {
    const s = normalizeSite(el.querySelector('.lim-site').value);
    const m = clampMinutes(el.querySelector('.lim-min').value);
    return s && m ? { site: s, minutes: m, todayOnly: el.querySelector('.lim-today').checked } : null;
  };
  return { el, read };
}

const render = serial(renderNow);

async function renderNow() {
  if (!box?.isConnected) return; // 카드가 닫혀 있으면 다시 그리지 않음
  const [limits, usage, released] = await Promise.all([loadLimits(), loadUsage(), loadReleased()]);
  box.innerHTML = '';

  // AI 후보
  if (candidates.length) {
    const cbox = document.createElement('div');
    cbox.className = 'todo-candidates';
    cbox.innerHTML = '<p class="small">⏱️ 이렇게 제한할까요?</p>';
    const rows = candidates.map((c) => {
      const wrap = document.createElement('div');
      wrap.className = 'todo-row';
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.checked = true;
      const row = siteRow(c.site, c.minutes, c.todayOnly);
      wrap.append(check, row.el);
      cbox.appendChild(wrap);
      return { check, row };
    });
    const ok = document.createElement('button');
    ok.textContent = '적용하기';
    const cancel = document.createElement('button');
    cancel.textContent = '취소';
    const msg = document.createElement('p');
    msg.className = 'small';
    ok.onclick = async () => {
      const picked = rows.filter((r) => r.check.checked).map((r) => r.row.read());
      if (picked.includes(null)) { msg.textContent = '사이트 주소와 시간(1~1440분)을 확인해 주세요.'; return; }
      for (const p of picked) await setLimit(p.site, p.minutes, p.todayOnly);
      candidates = [];
      open = true;
      render();
    };
    cancel.onclick = () => { candidates = []; render(); };
    cbox.append(ok, cancel, msg);
    box.appendChild(cbox);
  }

  const details = document.createElement('details');
  details.open = open;
  details.ontoggle = () => { open = details.open; };
  details.innerHTML = `<summary><b>⏱️ 사이트 시간 제한 (${limits.length})</b></summary>`;
  const list = document.createElement('ul');
  list.className = 'todo-list';
  if (!limits.length) list.innerHTML = '<li class="empty">제한한 사이트가 없어요.</li>';
  for (const l of limits) {
    const usedMin = Math.floor(usedSeconds(usage, l.site) / 60);
    const max = todayLimit(l);
    const pct = Math.min(100, Math.round((usedMin / max) * 100));
    const li = document.createElement('li');
    li.className = 'lim-item';
    li.innerHTML = `
      <div class="todo-row">
        <b class="todo-text"></b>
        <input type="number" class="lim-min" min="1" max="1440" title="하루 허용 시간(분)"> 분
        <button class="todo-del" title="삭제">✕</button>
      </div>
      <div class="lim-bar"><div></div></div>
      <div class="small lim-info"></div>`;
    li.querySelector('b').textContent = l.site;
    li.querySelector('.lim-bar div').style.width = `${pct}%`;
    if (pct >= 100) li.classList.add('over');
    const notes = [];
    if (l.todayDate === todayStr() && l.todayMinutes) notes.push(`오늘만 ${l.todayMinutes}분`);
    if (released[l.site] === todayStr()) notes.push('오늘 해제함');
    li.querySelector('.lim-info').textContent =
      `오늘 ${usedMin}분 / ${max}분${notes.length ? ' · ' + notes.join(' · ') : ''}`;
    const minInput = li.querySelector('.lim-min');
    minInput.value = l.minutes;
    minInput.onchange = async () => {
      const m = clampMinutes(minInput.value);
      if (m) await setLimit(l.site, m, false);
      else render();
    };
    li.querySelector('.todo-del').onclick = async () => {
      await saveLimits((await loadLimits()).filter((x) => x.site !== l.site));
    };
    list.appendChild(li);
  }
  details.appendChild(list);

  // 직접 추가
  const add = siteRow();
  add.el.querySelector('.lim-today').closest('label').hidden = true;
  const addBtn = document.createElement('button');
  addBtn.textContent = '사이트 추가';
  const msg = document.createElement('p');
  msg.className = 'small';
  addBtn.onclick = async () => {
    const item = add.read();
    if (!item) { msg.textContent = '사이트 주소와 시간(1~1440분)을 확인해 주세요.'; return; }
    await setLimit(item.site, item.minutes, false);
  };
  const addBox = document.createElement('div');
  addBox.className = 'sch-add';
  addBox.innerHTML = '<p class="small">사이트 추가</p>';
  addBox.append(add.el, addBtn, msg);
  details.appendChild(addBox);
  box.appendChild(details);
}

export default {
  id: 'limiter',
  name: '사이트 시간 제한',
  enabled: true,
  alwaysVisible: true, // 접힌 상태로 항상 있음

  panelView(container) {
    box = container;
    if (!listening) {
      listening = true;
      chrome.storage.onChanged.addListener((changes) => {
        if (!(changes.limits || changes.usage || changes.released)) return;
        // 입력 중이면 1분마다 다시 그리지 않는다
        if (box?.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
        render();
      });
    }
    render();
  },

  handlers: {
    onAIResponse(data) {
      if (!Array.isArray(data?.limits)) return;
      const list = data.limits
        .map((l) => ({ site: normalizeSite(l?.site), minutes: clampMinutes(l?.minutes), todayOnly: Boolean(l?.todayOnly) }))
        .filter((l) => l.site && l.minutes)
        .slice(0, 5);
      if (!list.length) return;
      // 확인 단계 없이 바로 적용 (패널 목록에서 고치거나 ✕)
      open = true;
      (async () => { for (const l of list) await setLimit(l.site, l.minutes, l.todayOnly); render(); })();
    }
  }
};
