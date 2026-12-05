// 나중에 읽기: 지금 페이지(또는 우클릭한 링크)를 목록에 넣고, 읽으면 지운다.
// 저장: 'readLater' = [{ id, url, title, createdAt }]
import { section, button } from '../ui.js';
import { serial } from '../serial.js';
import { addReadLater } from './store.js';

const state = { open: false };
let box = null;
let listening = false;

const render = serial(async () => {
  if (!box) return;
  const { readLater = [] } = await chrome.storage.local.get('readLater');
  const details = section(box, `📚 나중에 읽기 (${readLater.length})`, state);
  details.appendChild(button('지금 페이지 추가', async () => {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    await addReadLater(tab?.url, tab?.title);
  }));
  const ul = document.createElement('ul');
  ul.className = 'todo-list';
  for (const item of readLater) {
    const li = document.createElement('li');
    li.className = 'todo-row';
    const a = document.createElement('a');
    a.className = 'todo-text';
    a.href = item.url;
    a.target = '_blank';
    a.textContent = item.title;
    // 열면 목록에서 빠진다
    a.onclick = async () => {
      const { readLater: cur = [] } = await chrome.storage.local.get('readLater');
      await chrome.storage.local.set({ readLater: cur.filter((x) => x.id !== item.id) });
    };
    const del = button('✕', async () => {
      const { readLater: cur = [] } = await chrome.storage.local.get('readLater');
      await chrome.storage.local.set({ readLater: cur.filter((x) => x.id !== item.id) });
    });
    del.className = 'todo-del';
    li.append(a, del);
    ul.appendChild(li);
  }
  details.appendChild(ul);
});

export default {
  id: 'readlater',
  name: '나중에 읽기',
  icon: '📚',
  enabled: true,
  alwaysVisible: false,
  panelView(container) {
    box = container;
    state.open = true;
    if (!listening) {
      listening = true;
      chrome.storage.onChanged.addListener((c) => { if (c.readLater) render(); });
    }
    render();
  },
  handlers: {}
};
