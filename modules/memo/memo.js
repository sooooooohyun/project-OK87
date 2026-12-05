// 메모 모듈 (패널). 웹페이지에서 글자를 드래그하고 우클릭 → "Ok87 메모에 저장".
import { loadMemos, addMemo, deleteMemo } from './store.js';
import { MEMO_MAX_LENGTH } from '../../config/defaults.js';
import { serial } from '../serial.js';

let box = null;
let listening = false;
let open = false;

const render = serial(renderNow);

async function renderNow() {
  if (!box) return;
  const memos = await loadMemos();
  box.innerHTML = '';
  const details = document.createElement('details');
  details.open = open;
  details.ontoggle = () => { open = details.open; };
  details.innerHTML = `<summary><b>🗒️ 메모 (${memos.length})</b></summary>
    <p class="small">웹페이지에서 글자를 드래그하고 우클릭 → "Ok87 메모에 저장"</p>`;

  // 직접 쓰기
  const form = document.createElement('form');
  form.className = 'memo-add';
  form.innerHTML = `<textarea rows="2" maxlength="${MEMO_MAX_LENGTH}" placeholder="메모 직접 쓰기"></textarea><button type="submit">저장</button>`;
  form.onsubmit = async (e) => {
    e.preventDefault();
    await addMemo({ text: form.querySelector('textarea').value });
  };
  details.appendChild(form);

  const list = document.createElement('ul');
  list.className = 'memo-list';
  for (const m of memos) {
    const li = document.createElement('li');
    li.className = 'memo-item';
    li.innerHTML = `
      <div class="memo-text"></div>
      <div class="small memo-meta"><a target="_blank"></a> <span></span></div>
      <button class="memo-todo">할 일로</button>
      <button class="todo-del" title="삭제">✕</button>`;
    li.querySelector('.memo-text').textContent = m.text;
    const a = li.querySelector('a');
    if (m.url) { a.href = m.url; a.textContent = m.title || m.url; } else a.remove();
    li.querySelector('.memo-meta span').textContent = new Date(m.createdAt).toLocaleDateString('ko-KR');
    li.querySelector('.todo-del').onclick = () => deleteMemo(m.id);
    // 메모를 할 일 후보로 (AI 없이, 사용자가 확인 후 추가)
    li.querySelector('.memo-todo').onclick = () =>
      window.dispatchEvent(new CustomEvent('ok87:todo-candidates', { detail: [{ text: m.text.slice(0, 100) }] }));
    list.appendChild(li);
  }
  details.appendChild(list);
  box.appendChild(details);
}

export default {
  id: 'memo',
  name: '메모',
  enabled: true,
  alwaysVisible: true,

  panelView(container) {
    box = container;
    if (!listening) {
      listening = true;
      chrome.storage.onChanged.addListener((changes) => { if (changes.memos) render(); });
    }
    render();
  },

  handlers: {}
};
