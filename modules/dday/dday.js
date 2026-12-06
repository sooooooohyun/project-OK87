// D-day 카드 (시험·마감 카운트다운). 가장 가까운 날을 크게 보여 준다.
import { loadDdays, addDday, deleteDday, ddayLabel } from './store.js';
import { todayStr, daysBetween, formatKo } from '../date-utils.js';
import { barHTML, emptyHTML } from '../ui.js';
import { icon } from '../../ui/icons.js';

let box = null;
let listening = false;
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

async function render() {
  if (!box?.isConnected) return;
  const today = todayStr();
  const list = (await loadDdays()).map((x) => ({ ...x, diff: daysBetween(today, x.date) }));
  const next = list.filter((x) => x.diff >= 0).sort((a, b) => a.diff - b.diff)[0];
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
        <li class="${x.diff < 0 ? 'past' : ''}"><b>${ddayLabel(x.diff)}</b><span>${esc(x.title)}</span><span class="small">${formatKo(x.date)}</span><button class="row-del" data-id="${x.id}" title="삭제">✕</button></li>`).join('')}
      </ul>
      ${next || list.length ? '' : emptyHTML('', '다가오는 날이 없어요', '시험·마감·여행 날짜를 넣으면 D-n으로 세어 줘요.')}
      ${sugg.length ? `<div class="lk-sugg"><span>${icon('todo', 13)}할 일 마감</span>${sugg.map((t, i) =>
        `<button type="button" class="lk-chip" data-i="${i}" title="D-day로 추가">${icon('dday', 12)}${esc(String(t.text).slice(0, 18))}<i>D-${daysBetween(today, t.date)}</i></button>`).join('')}</div>` : ''}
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
  box.querySelector('.dd-add').onsubmit = (e) => {
    e.preventDefault();
    addDday(box.querySelector('.dd-t').value, box.querySelector('.dd-d').value);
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
