// 계산기 카드 (패널). 버튼으로 누르거나 직접 타자로 쳐도 된다. 채팅에 "3*12+5"라고 써도 계산해 준다.
import { evaluate, formatNumber } from './evaluate.js';

let box = null;
let expr = '';
const KEYS = ['C', '(', ')', '÷', '7', '8', '9', '×', '4', '5', '6', '−', '1', '2', '3', '+', '0', '.', '⌫', '='];

async function loadHistory() {
  const { calcHistory } = await chrome.storage.local.get('calcHistory');
  return Array.isArray(calcHistory) ? calcHistory : [];
}

async function pushHistory(e, v) {
  const list = (await loadHistory()).filter((h) => h.e !== e);
  list.unshift({ e, v });
  await chrome.storage.local.set({ calcHistory: list.slice(0, 5) });
}

async function render() {
  if (!box?.isConnected) return;
  box.innerHTML = `
    <div class="calc">
      <div class="calc-head"><h2>계산기</h2></div>
      <div class="calc-screen">
        <input class="calc-expr" inputmode="decimal" placeholder="0" spellcheck="false">
        <div class="calc-result"></div>
      </div>
      <div class="calc-keys"></div>
      <div class="calc-hist"></div>
    </div>`;
  const input = box.querySelector('.calc-expr');
  const result = box.querySelector('.calc-result');
  const keys = box.querySelector('.calc-keys');
  const hist = box.querySelector('.calc-hist');
  input.value = expr;
  const preview = () => {
    expr = input.value;
    const v = evaluate(expr);
    result.textContent = v == null ? '' : `= ${formatNumber(v)}`;
  };
  const done = async () => {
    const v = evaluate(input.value);
    if (v == null) { result.textContent = input.value.trim() ? '식이 이상해요' : ''; return; }
    await pushHistory(input.value.trim(), formatNumber(v));
    input.value = String(Number(v.toPrecision(12)));
    preview();
    result.textContent = '';
    drawHistory();
  };
  input.oninput = preview;
  input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); done(); } };
  for (const k of KEYS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = k;
    b.className = 'calc-key' + (/[÷×−+]/.test(k) ? ' op' : k === '=' ? ' eq' : /[C⌫()]/.test(k) ? ' fn' : '');
    b.onclick = () => {
      if (k === 'C') input.value = '';
      else if (k === '⌫') input.value = input.value.slice(0, -1);
      else if (k === '=') { done(); return; }
      else input.value += k;
      preview();
    };
    keys.appendChild(b);
  }
  async function drawHistory() {
    const list = await loadHistory();
    hist.innerHTML = '';
    for (const h of list) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'calc-h';
      b.title = '눌러서 결과 쓰기';
      b.innerHTML = '<span></span><b></b>';
      b.querySelector('span').textContent = h.e;
      b.querySelector('b').textContent = `= ${h.v}`;
      b.onclick = () => { input.value = h.v.replace(/,/g, ''); preview(); };
      hist.appendChild(b);
    }
  }
  preview();
  drawHistory();
}

export default {
  id: 'calc',
  name: '계산기',
  icon: '🧮',
  enabled: true,
  alwaysVisible: false,
  panelView(container) { box = container; render(); },
  handlers: {}
};
