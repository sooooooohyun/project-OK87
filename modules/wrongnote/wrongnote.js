// 오답노트 (패널). 'wrongNotes' = [{ id, subject, q, a, why, at, reviews }]
import { serial } from '../serial.js';
import { emptyHTML, ICON } from '../ui.js';
import { takeFor, pickMemo } from '../link.js';
import { icon } from '../../ui/icons.js';

let box = null;
let listening = false;
let filter = '';
let formOpen = false;
let draftQ = ''; // 메모에서 넘어온 문제 (폼에 채워 둠)
const render = serial(renderNow);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

async function load() {
  const { wrongNotes } = await chrome.storage.local.get('wrongNotes');
  return Array.isArray(wrongNotes) ? wrongNotes : [];
}
const save = (list) => chrome.storage.local.set({ wrongNotes: list.slice(0, 300) });

async function renderNow() {
  if (!box?.isConnected) return;
  const sent = takeFor('wrongnote');
  if (sent?.q) { draftQ = sent.q; formOpen = true; }
  const list = await load();
  const subjects = [...new Set(list.map((x) => x.subject).filter(Boolean))];
  if (filter && !subjects.includes(filter)) filter = '';
  box.innerHTML = `
    <div class="wn">
      <div class="wn-head"><h2>오답노트</h2><button class="ok-ghost wn-new">${formOpen ? '닫기' : `${ICON.plus} 오답 적기`}</button></div>
      <form class="wn-form"${formOpen ? '' : ' hidden'}>
        <div class="wn-subs">${subjects.map((x) => `<button type="button" class="chip" data-s="${esc(x)}">${esc(x)}</button>`).join('')}
          <input class="wn-sub" placeholder="${subjects.length ? '새 과목' : '과목'}" maxlength="20"></div>
        <div class="lk-row" data-lk-host><button type="button" class="lk-btn wn-from">${icon('import', 14)}메모에서 불러오기</button></div>
        <textarea class="ok-field wn-q" rows="3" placeholder="틀린 문제" maxlength="500" required></textarea>
        <div class="wn-two">
          <label class="wn-mini"><span>정답</span><input class="wn-a" placeholder="x = 3" maxlength="200"></label>
          <label class="wn-mini"><span>왜 틀렸지?</span><input class="wn-why" placeholder="부호 실수" maxlength="200"></label>
        </div>
        <button type="submit" class="ok-primary">저장</button>
      </form>
      <div class="chips wn-chips"></div>
      <ul class="wn-list"></ul>
    </div>`;
  for (const c of box.querySelectorAll('.wn-subs .chip')) {
    c.onclick = () => {
      const inp = box.querySelector('.wn-sub');
      const on = !c.classList.contains('on');
      box.querySelectorAll('.wn-subs .chip').forEach((x) => x.classList.remove('on'));
      c.classList.toggle('on', on);
      inp.value = on ? c.dataset.s : '';
    };
  }
  box.querySelector('.wn-new').onclick = () => { formOpen = !formOpen; draftQ = ''; render(); };
  const qBox = box.querySelector('.wn-q');
  if (draftQ) { qBox.value = draftQ; qBox.classList.add('lk-in'); }
  qBox.oninput = () => { draftQ = qBox.value; };
  box.querySelector('.wn-from').onclick = async (e) => {
    const t = await pickMemo(e.currentTarget);
    if (t == null) return;
    qBox.value = draftQ = t.slice(0, 500);
    qBox.classList.remove('lk-in'); void qBox.offsetWidth; qBox.classList.add('lk-in');
  };
  box.querySelector('.wn-form').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    const q = f.querySelector('.wn-q').value.trim();
    if (!q) return;
    const items = await load();
    items.unshift({
      id: crypto.randomUUID(), subject: f.querySelector('.wn-sub').value.trim(), q,
      a: f.querySelector('.wn-a').value.trim(), why: f.querySelector('.wn-why').value.trim(), at: Date.now(), reviews: 0
    });
    formOpen = false;
    draftQ = '';
    await save(items);
  };
  const chips = box.querySelector('.wn-chips');
  if (subjects.length > 1) {
    for (const s of ['', ...subjects]) {
      const c = document.createElement('button');
      c.className = 'chip' + (filter === s ? ' on' : '');
      c.textContent = s || `전체 ${list.length}`;
      c.onclick = () => { filter = s; render(); };
      chips.appendChild(c);
    }
  }
  const ul = box.querySelector('.wn-list');
  const shown = list.filter((x) => !filter || x.subject === filter);
  if (!shown.length && !formOpen) ul.outerHTML = emptyHTML('', '틀린 문제를 모아 두세요', '정답을 가린 채 다시 풀고, 대화창에 "오답노트로 퀴즈 내줘"라고 하면<br>비슷한 문제도 만들어 줘요.');
  for (const x of shown) {
    const li = document.createElement('li');
    li.className = 'wn-item';
    li.innerHTML = `
      <div class="wn-top">${x.subject ? `<span class="wn-tag">${esc(x.subject)}</span>` : ''}
        <span class="wn-rev" title="다시 푼 횟수">복습 ${x.reviews || 0}</span><button class="row-del" title="삭제">✕</button></div>
      <div class="wn-q-text">${esc(x.q)}</div>
      <div class="wn-ans">${x.a ? `<b>정답</b> ${esc(x.a)}` : ''}${x.why ? `<div class="small">${esc(x.why)}</div>` : ''}</div>
      <div class="wn-btns"><button class="ok-ghost wn-show">정답 보기</button><button class="ok-ghost wn-done">다시 풀었어</button></div>`;
    li.querySelector('.wn-show').onclick = () => li.classList.toggle('open');
    li.querySelector('.wn-done').onclick = async () => {
      const items = await load();
      const it = items.find((v) => v.id === x.id);
      if (it) { it.reviews = (it.reviews || 0) + 1; await save(items); }
    };
    li.querySelector('.row-del').onclick = async () => save((await load()).filter((v) => v.id !== x.id));
    ul.appendChild(li);
  }
}

export default {
  id: 'wrongnote', name: '오답노트', icon: '❌', enabled: true, alwaysVisible: false,
  panelView(container) {
    box = container;
    if (!listening) { listening = true; chrome.storage.onChanged.addListener((c) => { if (c.wrongNotes) render(); }); }
    render();
  },
  handlers: {}
};
