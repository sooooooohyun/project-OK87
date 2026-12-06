// 단어장 카드 (패널): 오늘의 단어 5개 · 내 단어장 · 복습(플래시카드)
// 웹페이지에서 영어 단어를 드래그 → 우클릭 "Ok87 단어장에 저장"도 된다.
import { serial } from '../serial.js';
import { barHTML, toggleHTML, emptyHTML, ICON } from '../ui.js';
import { todayStr, formatKo } from '../date-utils.js';
import { loadVocab, addWord, deleteWord, reviewWord, dailyWords, isDue } from './store.js';
import { sendTo } from '../link.js';
import { icon } from '../../ui/icons.js';

let box = null;
let listening = false;
let tab = 'today'; // today | list | review
let hideMeaning = false;
let card = { id: null, flipped: false };

const render = serial(renderNow);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

async function renderNow() {
  if (!box?.isConnected) return;
  const { vocabTab } = await chrome.storage.local.get('vocabTab');
  if (vocabTab) { tab = vocabTab; await chrome.storage.local.remove('vocabTab'); }
  const list = await loadVocab();
  const due = list.filter(isDue);
  box.innerHTML = `
    <div class="vocab">
      <div class="vocab-head"><h2>단어장</h2></div>
      <div class="seg vocab-tabs">
        <button data-t="today">오늘의 단어</button>
        <button data-t="list">내 단어 <span class="seg-n">${list.length}</span></button>
        <button data-t="review">복습${due.length ? ` <b class="badge">${due.length}</b>` : ''}</button>
      </div>
      <div class="vocab-body"></div>
    </div>`;
  for (const b of box.querySelectorAll('.vocab-tabs button')) {
    b.classList.toggle('on', b.dataset.t === tab);
    b.onclick = () => { tab = b.dataset.t; card = { id: null, flipped: false }; render(); };
  }
  const body = box.querySelector('.vocab-body');
  if (tab === 'today') await drawToday(body, list);
  else if (tab === 'list') drawList(body, list);
  else drawReview(body, due);
}

async function drawToday(body, list, more = false) {
  const words = await dailyWords(more);
  const saved = new Set(list.map((x) => x.w.toLowerCase()));
  body.innerHTML = `
    <div class="ok-tools"><span class="ok-count">${formatKo(todayStr())}의 단어</span>
      <button class="ok-ghost vocab-more">${ICON.refresh} 새로 뽑기</button></div>
    <ul class="word-list today"></ul>`;
  const ul = body.querySelector('ul');
  words.forEach((x, i) => {
    const li = document.createElement('li');
    const on = saved.has(x.w);
    li.className = 'word-card';
    li.style.setProperty('--i', i);
    li.innerHTML = `
      <div class="word-top"><b class="word-w">${esc(x.w)}</b>
        <button class="word-save${on ? ' on' : ''}" title="${on ? '단어장에 있어요' : '단어장에 저장'}">${icon('star', 17, 1.8)}</button></div>
      <div class="word-ko">${esc(x.ko)}</div>
      <div class="word-quote"><div class="word-ex">${esc(x.ex)}</div><div class="word-exko">${esc(x.exKo)}</div></div>`;
    li.querySelector('.word-save').onclick = (e) => {
      if (on) return;
      e.currentTarget.classList.add('on', 'pop');
      e.currentTarget.classList.add('on');
      addWord(x);
    };
    ul.appendChild(li);
  });
  body.querySelector('.vocab-more').onclick = async () => { await drawToday(body, list, true); };
}

function drawList(body, list) {
  const done = list.filter((x) => (x.level || 0) >= 6).length;
  body.innerHTML = `
    ${barHTML('vocab-add', [{ cls: 'va-w', ph: '영어 단어', max: 60, req: true, grow: 1.1 }, { cls: 'va-ko', ph: '뜻 (자동)', max: 120, grow: 1 }], 'plus', '단어장에 추가')}
    <div class="ok-tools"><span class="ok-count">${list.length}개${done ? ` · 다 외움 ${done}` : ''}</span>${list.length ? toggleHTML('vocab-hide', '뜻 가리기', hideMeaning) : ''}</div>
    <ul class="word-list"></ul>`;
  body.querySelector('.vocab-add').onsubmit = async (e) => {
    e.preventDefault();
    const w = body.querySelector('.va-w').value;
    const ko = body.querySelector('.va-ko').value;
    // 뜻을 안 쓰면 서비스 워커가 내장 목록 → 번역으로 채운다
    await chrome.runtime.sendMessage({ type: 'VOCAB_ADD', w, ko }).catch(() => null);
  };
  const tg = body.querySelector('.vocab-hide');
  if (tg) tg.onclick = () => { hideMeaning = !hideMeaning; render(); };
  const ul = body.querySelector('ul');
  if (!list.length) {
    ul.outerHTML = emptyHTML('', '아직 저장한 단어가 없어요', '오늘의 단어에서 별을 누르거나<br>웹페이지에서 드래그 → 우클릭 "Ok87 단어장에 저장"');
    return;
  }
  for (const x of list) {
    const lv = Math.min(6, x.level || 0);
    const li = document.createElement('li');
    li.className = 'word-row' + (hideMeaning ? ' hidden-ko' : '');
    li.innerHTML = `
      <div class="word-main"><b class="word-w">${esc(x.w)}</b><span class="word-ko">${esc(x.ko || '뜻 없음')}</span></div>
      <span class="word-lv" title="외운 단계 ${lv}/6">${Array.from({ length: 6 }, (_, i) => `<i class="${i < lv ? 'on' : ''}"></i>`).join('')}</span>
      <button class="word-dict" title="사전에서 자세히 보기">${icon('dictionary', 14)}</button>
      <button class="row-del" title="삭제">✕</button>`;
    li.querySelector('.word-dict').onclick = () => sendTo('dictionary', { text: x.w });
    li.onclick = (e) => { if (!e.target.closest('button')) li.classList.toggle('peek'); };
    li.title = x.ex || '';
    li.querySelector('.row-del').onclick = () => deleteWord(x.id);
    ul.appendChild(li);
  }
}

function drawReview(body, due) {
  if (!due.length) {
    body.innerHTML = emptyHTML('', '오늘 복습 끝', '저장한 단어는 맞힐수록 1·2·4·7·15·30일로<br>다시 나오는 간격이 길어져요.');
    return;
  }
  const x = due.find((v) => v.id === card.id) || due[0];
  if (card.id !== x.id) card = { id: x.id, flipped: false };
  body.innerHTML = `
    <div class="flash${card.flipped ? ' flipped' : ''}">
      <div class="flash-left">${due.length}개 남음</div>
      <div class="flash-w">${esc(x.w)}</div>
      <div class="flash-back"><div class="flash-ko">${esc(x.ko || '(뜻 없음)')}</div>${x.ex ? `<div class="word-ex">${esc(x.ex)}</div><div class="word-exko">${esc(x.exKo)}</div>` : ''}</div>
      <div class="flash-hint">눌러서 뜻 보기</div>
    </div>
    <div class="flash-btns${card.flipped ? ' show' : ''}">
      <button class="flash-no">몰랐어</button><button class="flash-yes">알았어</button>
    </div>`;
  body.querySelector('.flash').onclick = () => { if (!card.flipped) { card.flipped = true; render(); } };
  body.querySelector('.flash-no').onclick = () => { card = { id: null, flipped: false }; reviewWord(x.id, false); };
  body.querySelector('.flash-yes').onclick = () => { card = { id: null, flipped: false }; reviewWord(x.id, true); };
}

export default {
  id: 'vocab',
  name: '단어장',
  icon: '📒',
  enabled: true,
  alwaysVisible: false,
  panelView(container) {
    box = container;
    if (!listening) {
      listening = true;
      chrome.storage.onChanged.addListener((c) => { if (c.vocab || c.vocabTab?.newValue) render(); });
    }
    render();
  },
  handlers: {}
};
