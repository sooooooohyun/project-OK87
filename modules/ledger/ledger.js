// 가계부 카드: 이번 달 합계 · 예산 막대 · 카테고리별 · 날짜별 목록. 계산은 전부 코드로 (AI 안 씀)
import { LEDGER_MAX, loadLedger, loadLedgerSettings, saveLedgerSettings, addEntry, deleteEntry, setEntryCat, monthSummary, thisMonth, parseAmount, CATS,
  tripsFrom, tripSpent, setTripBudget, linkedSuggestions } from './store.js';
import { formatKo } from '../date-utils.js';
import { barHTML, toggleHTML, emptyHTML, esc } from '../ui.js';
import { icon } from '../../ui/icons.js';
import { addMemo } from '../memo/store.js';

let box = null;
let listening = false;
let ym = thisMonth(); // 보고 있는 달
let picking = ''; // 카테고리 고르는 중인 항목 id
let editBudget = false;
let editTrip = ''; // 예산 고치는 중인 여행 id
let undo = null; // 방금 지운 기록 { e, at } — 5초 동안 되돌릴 수 있다
let undoT = 0;
const UNDO_MS = 5000;

async function saveList(list) {
  list.sort((x, y) => y.date.localeCompare(x.date));
  await chrome.storage.local.set({ ledger: list.slice(0, LEDGER_MAX) });
}
// 지우기 (5초 안에 되돌리기)
async function removeEntry(id) {
  const e = (await loadLedger()).find((x) => x.id === id);
  if (!e) return;
  undo = { e, at: Date.now() };
  clearTimeout(undoT);
  undoT = setTimeout(() => { undo = null; render(); }, UNDO_MS);
  await deleteEntry(id);
}
async function undoRemove() {
  if (!undo) return;
  const { e } = undo;
  undo = null; clearTimeout(undoT);
  const list = await loadLedger();
  if (!list.some((x) => x.id === e.id)) list.push(e);
  await saveList(list);
}

const num = (n) => Math.round(n).toLocaleString('ko-KR');
// 카테고리 점 색: 남색 단계만
const SHADE = ['--n-700', '--n-500', '--n-300', '--n-800', '--n-400', '--n-600', '--n-200', '--n-900', '--n-150'];
const shade = (cat) => `var(${SHADE[Math.max(0, CATS.indexOf(cat))]})`;
function shiftMonth(m, d) {
  const [y, mo] = m.split('-').map(Number);
  const t = new Date(y, mo - 1 + d, 1);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`;
}

async function render() {
  if (!box?.isConnected) return;
  const [list, set, sugg, { schedules = [] }] = await Promise.all([loadLedger(), loadLedgerSettings(), linkedSuggestions(ym), chrome.storage.local.get('schedules')]);
  // 일정 연동: 이 달에 걸친 여행 (지출 합계 + 여행 예산)
  const trips = tripsFrom(schedules).filter((t) => t.from.slice(0, 7) <= ym && t.to.slice(0, 7) >= ym)
    .map((t) => ({ ...t, spent: tripSpent(list, t), budget: set.trips?.[t.id] || 0 }));
  const md = (d) => `${Number(d.slice(5, 7))}.${Number(d.slice(8))}`;
  const { total, byCat, entries } = monthSummary(list, ym);
  const mon = Number(ym.slice(5));
  const isNow = ym === thisMonth();
  const budget = set.budget;
  const pct = budget ? Math.min(100, (total / budget) * 100) : 0;
  const over = budget && total > budget;
  // 날짜별로 묶기
  const days = [];
  for (const e of entries) {
    const d = days.at(-1);
    if (d?.date === e.date) { d.items.push(e); d.sum += e.amount; } else days.push({ date: e.date, items: [e], sum: e.amount });
  }
  box.innerHTML = `
    <div class="lg">
      <div class="lg-head">
        <h2>가계부</h2>
        <div class="lg-month">
          ${entries.length ? '<button type="button" class="lg-memo" title="이 달 내역을 메모로">메모로</button>' : ''}
          <button type="button" class="lg-nav" data-d="-1" title="지난달">‹</button>
          <b>${mon}월</b>
          <button type="button" class="lg-nav" data-d="1" title="다음 달" ${isNow ? 'disabled' : ''}>›</button>
        </div>
      </div>
      <div class="lg-hero${over ? ' over' : ''}">
        <span class="lg-label">${mon}월 지출</span>
        <span class="lg-total">${num(total)}<small>원</small></span>
        ${budget ? `
          <div class="lg-meter" role="progressbar" aria-valuenow="${Math.round(pct)}"><i style="width:${pct}%"></i></div>
          <div class="lg-brow"><button type="button" class="lg-bset">예산 ${num(budget)}원</button><span>${over ? `${num(total - budget)}원 초과` : `${num(budget - total)}원 남음`}</span></div>`
        : `<div class="lg-brow"><button type="button" class="lg-bset">예산 정하기</button><span>${entries.length}건</span></div>`}
        ${editBudget ? `<form class="lg-bform"><input class="ok-field lg-bin" inputmode="numeric" placeholder="한 달 예산 (예: 30만)" value="${budget || ''}"><button class="ok-primary" type="submit">저장</button></form>` : ''}
      </div>
      ${byCat.length ? `
        <div class="lg-stack">${byCat.map(([c, v]) => `<i style="flex:${v};background:${shade(c)}" title="${c} ${num(v)}원"></i>`).join('')}</div>
        <ul class="lg-cats">${byCat.map(([c, v]) => `<li><i style="background:${shade(c)}"></i><span>${c}</span><b>${num(v)}원</b><em>${Math.round((v / total) * 100)}%</em></li>`).join('')}</ul>` : ''}
      ${trips.length ? `<ul class="lg-trips">${trips.map((t) => `
        <li class="${t.budget && t.spent > t.budget ? 'over' : ''}">
          <div class="lg-trip-top">${icon('schedule', 14)}<b>${esc(t.title)}</b><span>${md(t.from)}${t.to !== t.from ? `–${md(t.to)}` : ''}</span>
            <button type="button" class="lg-tset" data-id="${t.id}">${t.budget ? `${num(t.spent)} / ${num(t.budget)}원` : `${num(t.spent)}원 · 예산`}</button></div>
          ${t.budget ? `<div class="lg-meter"><i style="width:${Math.min(100, (t.spent / t.budget) * 100)}%"></i></div>` : ''}
          ${editTrip === t.id ? `<form class="lg-bform lg-tform" data-id="${t.id}"><input class="ok-field lg-tin" inputmode="numeric" placeholder="여행 예산 (예: 30만)" value="${t.budget || ''}"><button class="ok-primary" type="submit">저장</button></form>` : ''}
        </li>`).join('')}</ul>` : ''}
      ${sugg.length ? `<div class="lk-sugg lg-sugg"><span>${icon('schedule', 13)}일정·할 일 금액</span>${sugg.map((x, i) =>
        `<button type="button" class="lk-chip" data-i="${i}" title="${x.from}에서 가계부로">${esc(x.text.slice(0, 14))}<i>${num(x.amount)}원</i></button>`).join('')}</div>` : ''}
      <div class="ok-tools lg-tools"><span class="small">채팅에 "점심 9000"</span>${toggleHTML('lg-direct', '바로 가계부에', set.direct)}</div>
      ${barHTML('lg-add', [{ cls: 'lg-t', ph: '내용', max: 40, req: true, grow: 1.4 }, { cls: 'lg-a', ph: '금액', max: 14, req: true, grow: 1 }], 'plus', '기록')}
      ${days.length ? days.map((d) => `
        <div class="lg-day"><span>${formatKo(d.date)}</span><span>${num(d.sum)}원</span></div>
        <ul class="lg-list">${d.items.map((e) => `
          <li data-id="${e.id}">
            <button type="button" class="lg-cat${picking === e.id ? ' on' : ''}" data-id="${e.id}" title="카테고리 바꾸기"><i style="background:${shade(e.cat)}"></i>${e.cat}</button>
            <span class="lg-txt">${esc(e.text)}</span><b>${num(e.amount)}</b>
            <button class="row-del" data-id="${e.id}" title="삭제" aria-label="${esc(e.text)} 기록 지우기">✕</button>
          </li>${picking === e.id ? `<li class="lg-pick">${CATS.map((c) => `<button type="button" class="chip${c === e.cat ? ' on' : ''}" data-c="${c}">${c}</button>`).join('')}</li>` : ''}`).join('')}
        </ul>`).join('') : emptyHTML('', `${mon}월 기록이 없어요`, '채팅에 "점심 9000"처럼 쓰거나 위에서 바로 적으세요.')}
      ${undo ? `<div class="lg-undo" role="status"><span>${esc(undo.e.text)} 기록을 지웠어요</span><button type="button" class="lg-undo-b">되돌리기</button><i style="animation-duration:${UNDO_MS}ms;animation-delay:-${Date.now() - undo.at}ms"></i></div>` : ''}
    </div>`;

  for (const b of box.querySelectorAll('.lg-tset')) b.onclick = () => { editTrip = editTrip === b.dataset.id ? '' : b.dataset.id; render().then(() => box.querySelector('.lg-tin')?.focus()); };
  for (const f of box.querySelectorAll('.lg-tform')) f.onsubmit = async (e) => {
    e.preventDefault();
    const raw = f.querySelector('.lg-tin').value.trim();
    const v = raw ? parseAmount(raw) : 0;
    editTrip = '';
    await setTripBudget(f.dataset.id, Number.isFinite(v) ? v : 0);
  };
  for (const b of box.querySelectorAll('.lg-sugg [data-i]')) b.onclick = () => { const x = sugg[Number(b.dataset.i)]; b.classList.add('go'); addEntry({ text: x.text, amount: x.amount, date: x.date, src: x.src }); };
  const mb = box.querySelector('.lg-memo');
  if (mb) mb.onclick = async () => {
    // 메모 연동: 이 달 합계 · 카테고리 · 내역을 메모 하나로
    const lines = [`${mon}월 가계부 합계 ${num(total)}원${budget ? ` (예산 ${num(budget)}원)` : ''}`, '',
      ...byCat.map(([c, v]) => `${c} ${num(v)}원`), '', ...entries.slice().reverse().map((e) => `${e.date.slice(5)} ${e.text} ${num(e.amount)}원 · ${e.cat}`)];
    const m = await addMemo({ text: lines.join('\n'), name: `${mon}월 가계부` });
    mb.textContent = m ? '저장됨' : '실패'; mb.disabled = true;
  };
  for (const b of box.querySelectorAll('.lg-nav')) b.onclick = () => { ym = shiftMonth(ym, Number(b.dataset.d)); picking = ''; render(); };
  box.querySelector('.lg-bset').onclick = () => { editBudget = !editBudget; render().then(() => box.querySelector('.lg-bin')?.focus()); };
  const bf = box.querySelector('.lg-bform');
  if (bf) bf.onsubmit = async (e) => {
    e.preventDefault();
    const raw = box.querySelector('.lg-bin').value.trim();
    const v = raw ? parseAmount(raw) : 0;
    editBudget = false;
    await saveLedgerSettings({ budget: Number.isFinite(v) ? v : 0 });
  };
  const tg = box.querySelector('.lg-direct');
  tg.onclick = () => saveLedgerSettings({ direct: !tg.classList.contains('on') });
  box.querySelector('.lg-add').onsubmit = async (e) => {
    e.preventDefault();
    const a = parseAmount(box.querySelector('.lg-a').value);
    if (!(a > 0)) { box.querySelector('.lg-a').focus(); return; }
    const d = isNow ? undefined : `${ym}-01`;
    await addEntry({ text: box.querySelector('.lg-t').value, amount: a, date: d });
  };
  for (const b of box.querySelectorAll('.lg-cat')) b.onclick = () => { picking = picking === b.dataset.id ? '' : b.dataset.id; render(); };
  for (const b of box.querySelectorAll('.lg-pick .chip')) b.onclick = () => { const id = picking; picking = ''; setEntryCat(id, b.dataset.c); };
  for (const b of box.querySelectorAll('.lg-list .row-del')) b.onclick = () => removeEntry(b.dataset.id);
  const ub = box.querySelector('.lg-undo-b');
  if (ub) ub.onclick = undoRemove;
}

export default {
  id: 'ledger', name: '가계부', icon: '💰', enabled: true, alwaysVisible: false,
  panelView(container) {
    box = container;
    ym = thisMonth();
    if (!listening) { listening = true; chrome.storage.onChanged.addListener((c) => { if (c.ledger || c.ledgerSettings || c.schedules || c.todos) render(); }); }
    render();
  },
  handlers: {}
};
