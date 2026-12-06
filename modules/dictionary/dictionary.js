// 단어 뜻 · 번역. 웹페이지에서 글자를 드래그하고 우클릭 → "Ok87로 뜻 찾기/번역"도 된다.
import { ICON } from '../ui.js';
import { takeFor, saveMemo, flashDone } from '../link.js';
import { icon } from '../../ui/icons.js';

let box = null;
let last = { text: '', html: '', memo: '' }; // memo: 메모로 저장할 맨 글자
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const send = (msg) => chrome.runtime.sendMessage(msg).catch(() => null);

function render() {
  if (!box?.isConnected) return;
  box.innerHTML = `
    <div class="dict">
      <div class="dict-head"><h2>사전 · 번역</h2></div>
      <form class="ok-bar dict-bar">
        <input class="dict-in" placeholder="영어 단어 또는 번역할 문장" maxlength="450">
        <button type="submit" class="ok-go no-spin" title="찾기">${ICON.go}</button>
      </form>
      <div class="dict-out"></div>
      <p class="dict-note">단어는 뜻을, 문장은 번역을 보여 줘요 · 영어 단어는 단어장에 저장할 수 있어요</p>
    </div>`;
  const input = box.querySelector('.dict-in');
  const out = box.querySelector('.dict-out');
  input.value = last.text;
  out.innerHTML = last.html;
  bindSave(out);
  const form = box.querySelector('.dict-bar');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    const isWord = /^[a-zA-Z][a-zA-Z' -]{0,40}$/.test(text) && !/\s\S+\s/.test(text);
    out.innerHTML = '<div class="dict-card loading"><i></i><i></i><i></i></div>';
    let html;
    let memo = '';
    if (isWord) {
      const r = await send({ type: 'DICTIONARY', word: text });
      if (r?.ok) memo = [`${r.word || text}${r.phonetic ? ` ${r.phonetic}` : ''}${r.ko ? ` — ${r.ko}` : ''}`, ...(r.meanings || []).map((m) => `(${m.part}) ${m.def}`)].join('\n');
      html = r?.ok
        ? `<div class="dict-card">
            <div class="dict-top"><b>${esc(r.word || text)}</b><span class="dict-ph">${esc(r.phonetic || '')}</span>
              <button class="ok-ghost dict-save" data-w="${esc(r.word || text)}">단어장에 저장</button></div>
            ${r.ko ? `<div class="dict-ko">${esc(r.ko)}</div>` : ''}
            ${(r.meanings || []).map((m) => `<div class="dict-m"><span class="dict-tag">${esc(m.part)}</span>${esc(m.def)}${m.example ? `<div class="dict-ex">${esc(m.example)}</div>` : ''}</div>`).join('') || `<div class="dict-body">${esc(r.text)}</div>`}
          </div>`
        : `<div class="dict-card err">${esc(r?.reason || '못 찾았어요.')}</div>`;
    } else {
      const r = await send({ type: 'TRANSLATE', text });
      if (r?.ok) memo = `${text}\n→ ${r.text}`;
      html = r?.ok ? `<div class="dict-card"><span class="dict-tag">번역</span><div class="dict-body big">${esc(r.text)}</div></div>`
        : `<div class="dict-card err">${esc(r?.reason || '번역하지 못했어요.')}</div>`;
    }
    if (memo) html += `<div class="lk-row end"><button type="button" class="lk-btn dict-memo">${icon('memo', 14)}메모에 저장</button></div>`;
    last = { text, html, memo };
    out.innerHTML = html;
    bindSave(out);
  };
  // 다른 기능(메모·단어장)이 보낸 글이면 바로 찾아 준다
  const sent = takeFor('dictionary');
  if (sent?.text) { input.value = sent.text; form.requestSubmit(); }
}

function bindSave(out) {
  const m = out.querySelector('.dict-memo');
  if (m) m.onclick = async () => { if (await saveMemo(last.memo)) flashDone(m); };
  const b = out.querySelector('.dict-save');
  if (!b) return;
  b.onclick = async () => {
    const r = await send({ type: 'VOCAB_ADD', w: b.dataset.w });
    b.textContent = /이미/.test(r?.reply || '') ? '이미 있어요' : '저장됨';
    b.disabled = true;
  };
}

export default {
  id: 'dictionary',
  name: '단어 뜻·번역',
  icon: '📖',
  enabled: true,
  alwaysVisible: false,
  panelView(container) { box = container; render(); },
  handlers: {}
};
