// 글자 수 세기 (자소서·과제용). 쓴 글은 패널을 닫아도 남아 있게 저장한다.
// 연동: 메모에서 불러오기 · 메모로 저장 · 메모 카드의 "보내기 → 글자 수"로 바로 받기
import { takeFor, pickMemo, saveMemo, flashDone } from '../link.js';
import { icon } from '../../ui/icons.js';

let box = null;
let saveTimer = null;

function stats(t) {
  const noSpace = t.replace(/\s/g, '').length;
  const bytes = new TextEncoder().encode(t).length;
  // 옛 자소서 사이트처럼 한글 2바이트·줄바꿈 2바이트로 세는 방식
  const bytesKr = [...t].reduce((n, c) => n + (c === '\n' ? 2 : c.charCodeAt(0) > 127 ? 2 : 1), 0);
  const words = (t.trim().match(/\S+/g) || []).length;
  const sentences = (t.match(/[^.!?。？！\n]+[.!?。？！]+/g) || []).length || (t.trim() ? 1 : 0);
  const paper = Math.ceil(t.replace(/\n/g, '').length / 200); // 원고지(200자) 매수 대략
  const readMin = Math.max(1, Math.round(noSpace / 500));
  return { all: [...t].length, noSpace, bytes, bytesKr, words, sentences, paper, readMin };
}

async function render() {
  if (!box?.isConnected) return;
  const { charcount = { text: '', limit: '' } } = await chrome.storage.local.get('charcount');
  const sent = takeFor('charcount'); // 다른 기능이 보낸 글 (꾸밈 없는 글)
  if (sent?.text) charcount.text = sent.text;
  box.innerHTML = `
    <div class="cc">
      <div class="cc-head"><h2>글자 수 세기</h2>
        <label class="cc-limit" title="목표 글자 수 (공백 포함)">목표 <input type="number" min="0" step="50" placeholder="없음" value="${Number(charcount.limit) || ''}">자</label></div>
      <div class="lk-row" data-lk-host>
        <button type="button" class="lk-btn cc-from">${icon('import', 14)}메모에서 불러오기</button>
        <button type="button" class="lk-btn cc-tomemo">${icon('memo', 14)}메모로 저장</button></div>
      <textarea class="ok-field cc-text" rows="6" placeholder="여기에 붙여 넣기"></textarea>
      <div class="cc-meter" hidden><div class="cc-bar"><i></i></div><span class="cc-left"></span></div>
      <div class="cc-grid"></div>
      <div class="cc-btns"><button class="ok-ghost cc-copy">복사</button><button class="ok-ghost cc-clear">지우기</button></div>
    </div>`;
  const ta = box.querySelector('.cc-text');
  const lim = box.querySelector('.cc-limit input');
  const grid = box.querySelector('.cc-grid');
  const bar = box.querySelector('.cc-bar');
  const meter = box.querySelector('.cc-meter');
  const left = box.querySelector('.cc-left');
  ta.value = charcount.text || '';
  const update = () => {
    const s = stats(ta.value);
    const L = Number(lim.value) || 0;
    grid.innerHTML = [
      ['공백 포함', s.all.toLocaleString(), '자'], ['공백 제외', s.noSpace.toLocaleString(), '자'],
      ['단어', s.words.toLocaleString(), '개'], ['문장', s.sentences, '개'],
      ['바이트', s.bytesKr.toLocaleString(), 'B'], ['원고지', s.paper, '장'],
      ['읽는 시간', s.readMin, '분'], ['UTF-8', s.bytes.toLocaleString(), 'B']
    ].map(([k, v, u]) => `<div><span>${k}</span><b>${v}<small>${u}</small></b></div>`).join('');
    meter.hidden = !L;
    if (L) {
      const pct = Math.min(100, (s.all / L) * 100);
      bar.firstChild.style.width = `${pct}%`;
      meter.classList.toggle('over', s.all > L);
      left.textContent = s.all > L ? `${(s.all - L).toLocaleString()}자 넘음` : `${(L - s.all).toLocaleString()}자 남음`;
    }
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => chrome.storage.local.set({ charcount: { text: ta.value.slice(0, 20000), limit: lim.value } }), 400);
  };
  ta.oninput = update;
  lim.oninput = update;
  box.querySelector('.cc-copy').onclick = () => navigator.clipboard.writeText(ta.value).catch(() => {});
  box.querySelector('.cc-clear').onclick = () => { ta.value = ''; update(); };
  box.querySelector('.cc-from').onclick = async (e) => {
    const t = await pickMemo(e.currentTarget);
    if (t == null) return;
    ta.value = t;
    ta.classList.remove('lk-in'); void ta.offsetWidth; ta.classList.add('lk-in');
    update();
  };
  box.querySelector('.cc-tomemo').onclick = async (e) => {
    const b = e.currentTarget;
    if (!ta.value.trim()) { ta.focus(); return; }
    if (await saveMemo(ta.value)) flashDone(b);
  };
  if (sent?.text) { ta.classList.add('lk-in'); }
  update();
}

export default {
  id: 'charcount', name: '글자 수', icon: '✍️', enabled: true, alwaysVisible: false,
  panelView(container) { box = container; render(); },
  handlers: {}
};
