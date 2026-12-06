// 나중에 읽기: 지금 페이지(또는 우클릭한 링크)를 목록에 넣고, 읽으면 지운다.
// 저장: 'readLater' = [{ id, url, title, createdAt }]
import { section, button } from '../ui.js';
import { serial } from '../serial.js';
import { addReadLater } from './store.js';
import { saveMemo, flashDone } from '../link.js';
import { icon } from '../../ui/icons.js';

const state = { open: false };
let box = null;
let listening = false;

const render = serial(async () => {
  if (!box?.isConnected) return; // 카드가 닫혀 있으면 다시 그리지 않음
  const { readLater = [] } = await chrome.storage.local.get('readLater');
  const details = section(box, `나중에 읽기 (${readLater.length})`, state);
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
    // 연동: 메모로 옮겨 두기 (제목 + 주소가 메모 출처로 붙는다)
    const toMemo = document.createElement('button');
    toMemo.className = 'lk-ib';
    toMemo.title = '메모로 저장';
    toMemo.innerHTML = icon('memo', 14);
    toMemo.onclick = async () => { if (await saveMemo(item.title || item.url, { url: item.url, title: item.title })) flashDone(toMemo, ''); };
    li.append(a, toMemo, del);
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
