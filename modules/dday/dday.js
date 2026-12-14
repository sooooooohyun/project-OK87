// D-day 카드 (시험·마감 카운트다운). 가장 가까운 날을 크게 보여 준다.
import { loadDdays, addDday, deleteDday, cleanupDdays, ddayLabel, REMIND_LABEL } from './store.js';
import { todayStr, daysBetween, formatKo } from '../date-utils.js';
import { barHTML, emptyHTML, esc } from '../ui.js';
import { icon } from '../../ui/icons.js';

let box = null;
let listening = false;
let mode = 'down';      // 새로 넣을 종류: down(D-) / up(D+)
let remind = 'none';    // D+일 때 알림 주기: none / 100 / year
let draft = { t: '', d: '' }; // 종류를 바꿔도 쓰던 글이 남게

async function render() {
  if (!box?.isConnected) return;
  await cleanupDdays(); // 당일이 지난 D-는 바로 지운다
  const today = todayStr();
  const list = (await loadDdays()).map((x) => ({ ...x, diff: daysBetween(today, x.date) }));
  const next = list.filter((x) => x.mode !== 'up' && x.diff >= 0).sort((a, b) => a.diff - b.diff)[0];
  // 연동: 할 일 중 "마감"인 것을 D-day로 바로 넣을 수 있게 추천 (이미 있는 건 빼고, 3개까지)
  const { todos = [] } = await chrome.storage.local.get('todos');
  const have = new Set(list.map((x) => `${x.title}|${x.date}`));
  const sugg = (Array.isArray(todos) ? todos : [])
    .filter((t) => t.deadline && !t.done && t.date > today && !have.has(`${String(t.text).slice(0, 40)}|${t.date}`))
    .sort((a, b) => a.date.localeCompare(b.date)).slice(0, 3);
  box.innerHTML = `
    <div class="dd">
      <div class="dd-head"><h2>D-day</h2></div>
      ${next ? `<div class="dd-hero"><span class="dd-big">${ddayLabel(next.diff)}</span><span class="dd-title">${esc(next.title)}</span><span class="small">${formatKo(next.date)}</span></div>` : ''}
      <ul class="dd-list">${list.filter((x) => x !== next).map((x) => `
        <li class="${x.mode === 'up' ? 'up' : ''}"><b>${ddayLabel(x.diff)}</b><span>${esc(x.title)}${REMIND_LABEL[x.remind] ? `<em class="dd-tag">${REMIND_LABEL[x.remind]}</em>` : ''}</span><span class="small">${formatKo(x.date)}</span><button class="row-del" data-id="${x.id}" title="삭제">✕</button></li>`).join('')}
      </ul>
      ${next || list.length ? '' : emptyHTML('', '다가오는 날이 없어요', '시험·마감·여행 날짜를 넣으면 D-n으로 세어 줘요.')}
      ${sugg.length ? `<div class="lk-sugg"><span>${icon('todo', 13)}할 일 마감</span>${sugg.map((t, i) =>
        `<button type="button" class="lk-chip" data-i="${i}" title="D-day로 추가">${icon('dday', 12)}${esc(String(t.text).slice(0, 18))}<i>D-${daysBetween(today, t.date)}</i></button>`).join('')}</div>` : ''}
      <div class="dd-opts" role="group" aria-label="D-day 종류">
        <div class="dd-seg"><button type="button" data-mode="down" class="${mode === 'down' ? 'on' : ''}">D- 남은 날</button><button type="button" data-mode="up" class="${mode === 'up' ? 'on' : ''}">D+ 지난 날</button></div>
        ${mode === 'up' ? `<div class="dd-seg dd-rm" aria-label="알림 주기">${[['none', '알림 없음'], ['100', '100일마다'], ['year', '매년']].map(([k, l]) => `<button type="button" data-rm="${k}" class="${remind === k ? 'on' : ''}">${l}</button>`).join('')}</div>` : '<p class="dd-note">D-DAY 당일에만 알려 주고, 지나면 자동으로 지워져요.</p>'}
      </div>
      ${barHTML('dd-add', [{ cls: 'dd-t', ph: 'D-day 이름', max: 40, req: true, grow: 1.3 }, { cls: 'dd-d', type: 'date', req: true, grow: 1 }], 'plus', 'D-day 추가')}
    </div>`;
  if (next) {
    const del = document.createElement('button');
    del.className = 'todo-del'; del.textContent = '✕'; del.title = '삭제';
    del.onclick = () => deleteDday(next.id);
    box.querySelector('.dd-hero').appendChild(del);
  }
  for (const b of box.querySelectorAll('.lk-sugg [data-i]')) b.onclick = () => { const t = sugg[Number(b.dataset.i)]; b.classList.add('go'); addDday(String(t.text).slice(0, 40), t.date); };
  for (const b of box.querySelectorAll('.dd-list .row-del')) b.onclick = () => deleteDday(b.dataset.id);
  const tIn = box.querySelector('.dd-t'); const dIn = box.querySelector('.dd-d');
  tIn.value = draft.t; dIn.value = draft.d;
  tIn.oninput = () => { draft.t = tIn.value; }; dIn.onchange = () => { draft.d = dIn.value; };
  const redraw = () => { draft = { t: tIn.value, d: dIn.value }; render(); };
  for (const b of box.querySelectorAll('[data-mode]')) b.onclick = () => { mode = b.dataset.mode; if (mode === 'down') remind = 'none'; redraw(); };
  for (const b of box.querySelectorAll('[data-rm]')) b.onclick = () => { remind = b.dataset.rm; redraw(); };
  box.querySelector('.dd-add').onsubmit = (e) => {
    e.preventDefault();
    draft = { t: '', d: '' };
    addDday(tIn.value, dIn.value, { mode, remind });
  };
}

export default {
  id: 'dday', name: 'D-day', icon: '📆', enabled: true, alwaysVisible: false,
  panelView(container) {
    box = container;
    if (!listening) { listening = true; chrome.storage.onChanged.addListener((c) => { if (c.ddays || c.todos) render(); }); }
    render();
  },
  handlers: {}
};
