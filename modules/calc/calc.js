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
  // ── 지난 계산 기록: 하나씩 지우기(×), 골라서 지우기, 전체 지우기, 되돌리기 ──
  let picking = false;
  const picked = new Set();
  async function saveHistory(list) { await chrome.storage.local.set({ calcHistory: list }); }
  function showUndo(removed, before) {
    box.querySelector('.calc-undo')?.remove();
    const t = document.createElement('div');
    t.className = 'calc-undo';
    t.setAttribute('role', 'status');
    t.innerHTML = '<span></span><button type="button">되돌리기</button><i></i>';
    t.querySelector('span').textContent = removed === 1 ? '기록 1개를 지웠어요' : `기록 ${removed}개를 지웠어요`;
    let timer = setTimeout(() => close(), 5000);
    function close() { clearTimeout(timer); t.classList.add('out'); setTimeout(() => t.remove(), 220); }
    t.querySelector('button').onclick = async () => { await saveHistory(before); close(); drawHistory(); };
    box.querySelector('.calc').appendChild(t);
  }
  async function removeItems(keys) {
    const before = await loadHistory();
    const after = before.filter((h) => !keys.has(h.e));
    if (after.length === before.length) return;
    const rows = [...hist.querySelectorAll('.calc-h')].filter((r) => keys.has(r.dataset.e));
    rows.forEach((r) => { r.style.height = r.offsetHeight + 'px'; r.offsetHeight; r.classList.add('gone'); });
    await saveHistory(after);
    picked.clear(); picking = false;
    setTimeout(() => drawHistory(false), rows.length ? 230 : 0);
    showUndo(before.length - after.length, before);
  }
  let cur = [];
  function drawBar() {
    let bar = hist.querySelector('.calc-hbar');
    if (!cur.length) { bar?.remove(); return; }
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'calc-hbar';
      bar.onclick = (ev) => {
        const a = ev.target.closest('button')?.dataset.a;
        if (a === 'pick') setPicking(true);
        else if (a === 'cancel') setPicking(false);
        else if (a === 'all') { if (picked.size === cur.length) picked.clear(); else cur.forEach((h) => picked.add(h.e)); syncPicked(); }
        else if (a === 'del') removeItems(new Set(picked));
        else if (a === 'clear') removeItems(new Set(cur.map((h) => h.e)));
      };
      hist.prepend(bar);
    }
    if (picking) {
      bar.innerHTML = `<span class="calc-hlabel"></span>
        <button type="button" class="calc-hbtn" data-a="all">${picked.size === cur.length ? '선택 해제' : '모두 선택'}</button>
        <button type="button" class="calc-hbtn" data-a="cancel">취소</button>
        <button type="button" class="calc-hbtn danger" data-a="del" ${picked.size ? '' : 'disabled'}>삭제</button>`;
      bar.querySelector('.calc-hlabel').textContent = picked.size ? `${picked.size}개 선택` : '지울 기록을 고르세요';
    } else {
      bar.innerHTML = `<span class="calc-hlabel">지난 계산</span>
        <button type="button" class="calc-hbtn" data-a="pick">선택</button>
        <button type="button" class="calc-hbtn danger" data-a="clear">전체 지우기</button>`;
    }
  }
  function syncPicked() {
    for (const row of hist.querySelectorAll('.calc-h')) {
      const on = picked.has(row.dataset.e);
      row.classList.toggle('on', on);
      row.setAttribute('role', picking ? 'checkbox' : 'button');
      if (picking) row.setAttribute('aria-checked', String(on)); else row.removeAttribute('aria-checked');
      row.title = picking ? '눌러서 고르기' : '눌러서 결과 쓰기';
    }
    drawBar();
  }
  function setPicking(v) {
    picking = v; picked.clear();
    hist.classList.toggle('picking', v);
    syncPicked();
  }
  async function drawHistory(animate = true) {
    cur = await loadHistory();
    hist.classList.toggle('still', !animate);
    picked.clear();
    if (!cur.length) picking = false;
    hist.innerHTML = '';
    hist.classList.toggle('picking', picking);
    cur.forEach((h, i) => {
      const row = document.createElement('div');
      row.className = 'calc-h';
      row.dataset.e = h.e;
      row.style.setProperty('--i', i);
      row.tabIndex = 0;
      row.innerHTML = '<em class="calc-hck" aria-hidden="true"></em><span></span><b></b><button type="button" class="calc-hx" aria-label="이 기록 지우기" title="지우기">×</button>';
      row.querySelector('span').textContent = h.e;
      row.querySelector('b').textContent = `= ${h.v}`;
      const act = () => {
        if (picking) {
          if (picked.has(h.e)) picked.delete(h.e); else picked.add(h.e);
          syncPicked();
        } else { input.value = h.v.replace(/,/g, ''); preview(); input.focus(); }
      };
      row.onclick = (ev) => {
        if (ev.target.closest('.calc-hx')) { ev.stopPropagation(); removeItems(new Set([h.e])); return; }
        act();
      };
      row.onkeydown = (ev) => {
        if (ev.target !== row) return;
        if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); act(); }
        else if (ev.key === 'Delete' || ev.key === 'Backspace') { ev.preventDefault(); removeItems(new Set([h.e])); }
      };
      hist.appendChild(row);
    });
    syncPicked();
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
