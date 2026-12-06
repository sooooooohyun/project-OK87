// 단위 변환 카드. 채팅에 "5마일 몇 km"라고 써도 된다.
import { UNITS, convertUnit } from './convert.js';
import { formatNumber } from '../calc/evaluate.js';
import { ICON } from '../ui.js';

let box = null;
const state = { cat: '길이', from: 'cm', to: 'in', value: '1' };

function render() {
  if (!box?.isConnected) return;
  const units = Object.keys(UNITS[state.cat].units);
  if (!units.includes(state.from)) state.from = units[0];
  if (!units.includes(state.to)) state.to = units[1] || units[0];
  const opts = (sel) => units.map((u) => `<option${u === sel ? ' selected' : ''}>${u}</option>`).join('');
  box.innerHTML = `
    <div class="uc">
      <div class="uc-head"><h2>단위 변환</h2></div>
      <div class="chips uc-cats">${Object.keys(UNITS).map((c) => `<button class="chip${c === state.cat ? ' on' : ''}" data-c="${c}">${c}</button>`).join('')}</div>
      <div class="uc-conv">
        <div class="uc-box from"><input class="uc-val" type="number" step="any" value="${state.value}"><select class="uc-from">${opts(state.from)}</select></div>
        <button class="uc-swap" title="위아래 바꾸기">${ICON.swap}</button>
        <div class="uc-box to"><b class="uc-res"></b><select class="uc-to">${opts(state.to)}</select></div>
      </div>
    </div>`;
  const out = box.querySelector('.uc-res');
  const calc = () => {
    state.value = box.querySelector('.uc-val').value;
    state.from = box.querySelector('.uc-from').value;
    state.to = box.querySelector('.uc-to').value;
    const r = state.value === '' ? null : convertUnit(state.value, state.from, state.to);
    out.textContent = r == null ? '–' : formatNumber(Number(r.toPrecision(8)));
  };
  for (const b of box.querySelectorAll('.uc-cats .chip')) b.onclick = () => { state.cat = b.dataset.c; state.from = ''; state.to = ''; render(); };
  box.querySelector('.uc-val').oninput = calc;
  box.querySelector('.uc-from').onchange = calc;
  box.querySelector('.uc-to').onchange = calc;
  box.querySelector('.uc-swap').onclick = () => { [state.from, state.to] = [state.to, state.from]; render(); };
  calc();
}

export default {
  id: 'units', name: '단위 변환', icon: '📏', enabled: true, alwaysVisible: false,
  panelView(container) { box = container; render(); },
  handlers: {}
};
