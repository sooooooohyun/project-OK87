// 세션 저장: 지금 창의 탭 목록을 이름 붙여 저장하고, 나중에 새 창으로 다시 연다.
// 저장: 'sessions' = [{ id, name, createdAt, tabs: [{ url, title }] }]
import { section, button, note } from '../ui.js';
import { serial } from '../serial.js';

const state = { open: false };
let box = null;
let listening = false;

const render = serial(async () => {
  if (!box?.isConnected) return; // 카드가 닫혀 있으면 다시 그리지 않음
  const { sessions = [] } = await chrome.storage.local.get('sessions');
  const details = section(box, `세션 (${sessions.length})`, state);

  const form = document.createElement('div');
  form.className = 'sch-line';
  const name = document.createElement('input');
  name.placeholder = '세션 이름';
  name.className = 'lim-site';
  form.append(name, button('지금 탭 저장', async () => {
    const tabs = (await chrome.tabs.query({ currentWindow: true })).filter((t) => /^https?:/.test(t.url || ''));
    if (!tabs.length) return;
    sessions.unshift({
      id: crypto.randomUUID(),
      name: name.value.trim().slice(0, 50) || new Date().toLocaleString('ko-KR'),
      createdAt: Date.now(),
      tabs: tabs.map((t) => ({ url: t.url, title: t.title }))
    });
    await chrome.storage.local.set({ sessions: sessions.slice(0, 50) });
  }));
  details.appendChild(form);

  const ul = document.createElement('ul');
  ul.className = 'todo-list';
  if (!sessions.length) ul.appendChild(Object.assign(document.createElement('li'), { className: 'empty', textContent: '저장한 세션이 없어요.' }));
  for (const s of sessions) {
    const li = document.createElement('li');
    li.className = 'todo-row';
    const label = document.createElement('span');
    label.className = 'todo-text';
    label.textContent = `${s.name} · 탭 ${s.tabs.length}개`;
    li.append(label,
      button('열기', () => chrome.windows.create({ url: s.tabs.map((t) => t.url) })),
      Object.assign(button('✕', async () => {
        const { sessions: cur = [] } = await chrome.storage.local.get('sessions');
        await chrome.storage.local.set({ sessions: cur.filter((x) => x.id !== s.id) });
      }), { className: 'todo-del' }));
    ul.appendChild(li);
  }
  details.appendChild(ul);
  details.appendChild(note('탭 정리에서 닫은 탭도 여기에 자동으로 백업돼요.'));
});

export default {
  id: 'sessions',
  name: '세션 저장',
  icon: '💾',
  enabled: true,
  alwaysVisible: false,
  panelView(container) {
    box = container;
    state.open = true;
    if (!listening) {
      listening = true;
      chrome.storage.onChanged.addListener((c) => { if (c.sessions) render(); });
    }
    render();
  },
  handlers: {}
};
