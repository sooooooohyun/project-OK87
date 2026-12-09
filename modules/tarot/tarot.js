// 타로 카드. 카드 데이터·풀이는 AI 없이(cards.js, 열 때만 불러옴). AI 풀이는 원할 때만 한 번 눌러서.
// 저장: 'tarot' = { one: 한 장 뽑기, last: 세 장 뽑기 } 각각 { spread, q, cards:[{id, rev}], open:[bool], at, ai }. 몇 번이든 다시 뽑을 수 있다.
// 연동: 할 일(오늘 남은 개수 → 권장 행동, "할 일로" 칩은 확인 후 추가), 메모(풀이 저장), /타로 질문 → 'tarotAsk'
import { esc, okConfirm } from '../ui.js';
import { icon } from '../../ui/icons.js';
import { sendTo, saveMemo, flashDone } from '../link.js';
import { todayStr } from '../date-utils.js';

let box = null;
let lib = null;       // cards.js (처음 열 때 불러옴)
let mode = 'one';
let listening = false;

function ensureCss() {
  if (document.getElementById('tarot-css')) return;
  const l = Object.assign(document.createElement('link'), { id: 'tarot-css', rel: 'stylesheet', href: '../modules/tarot/tarot.css' });
  document.head.appendChild(l);
}
const load = async () => (await chrome.storage.local.get('tarot')).tarot || {};
const save = async (patch) => chrome.storage.local.set({ tarot: { ...(await load()), ...patch } });

async function todoLeft() {
  const { todos = [] } = await chrome.storage.local.get('todos');
  const t = todayStr();
  return todos.filter((x) => !x.done && (x.date || t) <= t).length;
}

function cardHTML(p, i, open, pos) {
  const c = lib.CARDS[p.id];
  return `<button type="button" class="tr-card${open ? ' open' : ''}${p.rev ? ' rev' : ''}" data-i="${i}" aria-label="${open ? `${esc(pos)}: ${esc(c.ko)}` : `${esc(pos)} 카드 뒤집기`}">
    <span class="tr-in">
      <span class="tr-back"><i></i></span>
      <span class="tr-face">
        <small class="tr-no">${lib.ROMAN[c.n]}</small>
        <b class="tr-name">${esc(c.ko)}</b>
        <small class="tr-en">${esc(c.en)}</small>
        <em class="tr-dir">${p.rev ? '역방향' : '정방향'}</em>
      </span>
    </span>
    <span class="tr-pos">${esc(pos)}</span>
  </button>`;
}

async function render() {
  if (!box?.isConnected) return;
  ensureCss();
  lib ||= await import('./cards.js');
  const st = await load();
  // /타로 질문 으로 들어왔으면 세 장을 새로 섞어 둔다
  const { tarotAsk } = await chrome.storage.local.get('tarotAsk');
  if (tarotAsk && Date.now() - tarotAsk.at < 60000) {
    await chrome.storage.local.remove('tarotAsk');
    mode = 'three';
    st.last = { spread: 'three', q: String(tarotAsk.q || '').slice(0, 80), cards: lib.draw(3), open: [false, false, false], at: Date.now() };
    await save({ last: st.last });
  }
  const today = todayStr();
  const key = mode === 'one' ? 'one' : 'last';
  const reading = st[key] || null;
  const pos = lib.SPREADS[mode].pos;
  const allOpen = reading?.cards?.length && reading.open.every(Boolean);

  box.innerHTML = `
    <div class="tr">
      <div class="tr-head"><h2>타로</h2>
        <div class="seg tr-seg" role="tablist"><button type="button" data-m="one" class="${mode === 'one' ? 'on' : ''}">한 장</button><button type="button" data-m="three" class="${mode === 'three' ? 'on' : ''}">세 장</button></div></div>
      <form class="ok-bar tr-ask"><input class="tr-q" maxlength="80" placeholder="궁금한 것 (안 써도 돼요)" value="${esc(reading?.q || '')}"><button type="submit" class="ok-go" title="${reading?.cards?.length ? '다시 섞어서 뽑기' : '섞어서 뽑기'}">${icon('refresh', 15)}</button></form>
      <div class="tr-row n${mode === 'one' ? 1 : 3}">
        ${reading?.cards?.length
          ? reading.cards.map((p, i) => cardHTML(p, i, reading.open[i], pos[i])).join('')
          : mode === 'one'
            ? `<button type="button" class="tr-card deck" data-draw="1"><span class="tr-in"><span class="tr-back"><i></i></span></span><span class="tr-pos">눌러서 한 장 뽑기</span></button>`
            : `<button type="button" class="tr-empty" data-draw="1">눌러서 세 장 뽑기</button>`}
      </div>
      <div class="tr-out"></div>
    </div>`;

  // 결과 (다 뒤집었을 때)
  const out = box.querySelector('.tr-out');
  if (allOpen) {
    const picked = reading.cards;
    const left = await todoLeft();
    const act = lib.CARDS[picked[picked.length - 1].id].act;
    out.innerHTML = `
      <ul class="tr-list">${picked.map((p, i) => { const c = lib.CARDS[p.id]; return `<li>
        <span class="tr-lp">${esc(pos[i])}</span>
        <div><b>${esc(c.ko)} <small>${p.rev ? '역방향' : '정방향'} · ${esc(p.rev ? c.rv : c.up)}</small></b><p>${esc(p.rev ? c.mr : c.mu)}</p></div></li>`; }).join('')}</ul>
      <div class="tr-say"><span class="tr-who">${icon('bot', 14)}</span><p>${esc(reading.ai || lib.localLine(picked, { todoLeft: left }))}</p></div>
      <div class="lk-row tr-acts">
        <button type="button" class="lk-btn tr-todo" title="할 일 후보로 보내기 (확인 후 추가)">${icon('todo', 14)}할 일로: ${esc(act)}</button>
        <button type="button" class="lk-btn tr-memo">${icon('memo', 14)}메모로 저장</button>
        <button type="button" class="lk-btn tr-again">${icon('refresh', 14)}다시 뽑기</button>
        ${reading.ai ? '' : `<button type="button" class="lk-btn tr-ai" title="Gemini로 한 번 더 자세히 풀이 (키 필요)">${icon('star', 14)}AI 풀이</button>`}
      </div>`;
    out.querySelector('.tr-todo').onclick = () => sendTo('todo', { todos: [{ date: today, time: '', text: act }] });
    out.querySelector('.tr-memo').onclick = async (e) => {
      const b = e.currentTarget;
      const lines = picked.map((p, i) => { const c = lib.CARDS[p.id]; return `${pos[i]}: ${c.ko} (${p.rev ? '역' : '정'}) - ${p.rev ? c.mr : c.mu}`; });
      const text = `타로 ${today}${reading.q ? ` · ${reading.q}` : ''}\n${lines.join('\n')}\n${reading.ai || lib.localLine(picked, { todoLeft: left })}`;
      if (await saveMemo(text, { src: 'tarot' })) flashDone(b);
    };
    out.querySelector('.tr-again').onclick = () => shuffle(reading.q || '');
    out.querySelector('.tr-ai')?.addEventListener('click', (e) => askAI(e.currentTarget, reading, pos));
  }

  // 이벤트
  box.querySelectorAll('.tr-seg button').forEach((b) => { b.onclick = () => { mode = b.dataset.m; render(); }; });
  box.querySelector('.tr-ask').addEventListener('submit', (e) => { e.preventDefault(); shuffle(box.querySelector('.tr-q').value); });
  box.querySelector('[data-draw]')?.addEventListener('click', () => shuffle(box.querySelector('.tr-q').value));
  box.querySelectorAll('.tr-card[data-i]').forEach((el) => {
    el.onclick = async () => {
      if (el.classList.contains('open')) return;
      el.classList.add('open');
      const s = await load();
      if (!s[key]) return;
      s[key].open[Number(el.dataset.i)] = true;
      await save({ [key]: s[key] });
      if (s[key].open.every(Boolean)) setTimeout(render, 240); // 뒤집기 모션이 끝난 뒤 풀이
    };
  });
  // 한 장은 뽑자마자 뒤집는다
  if (mode === 'one' && reading?.cards?.length && !reading.open[0]) {
    const c = box.querySelector('.tr-card[data-i]');
    setTimeout(() => c?.click(), 60);
  }
}

// 섞어서 새로 뽑기 (질문은 그대로 이어 쓴다). 지금 판 그대로 몇 번이든.
async function shuffle(q = '') {
  const n = mode === 'one' ? 1 : 3;
  await save({ [mode === 'one' ? 'one' : 'last']: { spread: mode, q: String(q).trim().slice(0, 80), cards: lib.draw(n), open: Array(n).fill(false), at: Date.now() } });
  render();
}

// AI 풀이: 질문 + 뽑힌 카드 이름만 보낸다 (페이지·개인 데이터 없음). 처음 한 번만 확인을 받는다.
async function askAI(btn, reading, pos) {
  const { settings } = await chrome.storage.local.get('settings');
  if (!settings?.apiKey) { btn.textContent = '키를 넣으면 쓸 수 있어요'; btn.disabled = true; return; }
  if (!settings.consent?.tarotAI) {
    const ok = await okConfirm('AI 풀이를 할까요?\n질문과 뽑은 카드 이름만 Gemini로 보내요. 같은 결과는 다시 부르지 않아요.', { ok: '풀이 받기' });
    if (!ok) return;
    await chrome.storage.local.set({ settings: { ...settings, consent: { ...(settings.consent || {}), tarotAI: true } } });
  }
  btn.disabled = true; btn.classList.add('busy'); btn.lastChild.textContent = '풀이 중…';
  const cards = reading.cards.map((p, i) => ({ pos: pos[i], name: lib.CARDS[p.id].ko, rev: p.rev }));
  const r = await chrome.runtime.sendMessage({ type: 'TAROT_AI', q: reading.q || '', cards }).catch(() => null);
  if (!r?.ok) { btn.disabled = false; btn.classList.remove('busy'); btn.lastChild.textContent = r?.reason || '풀이 실패'; return; }
  const k = mode === 'one' ? 'one' : 'last';
  const s = await load(); if (s[k]) await save({ [k]: { ...s[k], ai: r.text } });
  render();
}

export default {
  id: 'tarot', name: '타로', icon: '🃏', enabled: true, alwaysVisible: false,
  panelView(container) {
    box = container;
    if (!listening) {
      listening = true;
      chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.tarotAsk?.newValue) render(); });
    }
    render();
  },
  handlers: {}
};
