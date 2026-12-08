// 클립보드 기록 카드 (기능 판에는 없음: /클립보드, "아까 복사한 거" 로 연다)
// 줄을 누르면 다시 복사, 오른쪽 버튼으로 메모 저장 · 지우기
import { emptyHTML, toggleHTML, hostOf, okConfirm, esc } from '../ui.js';
import { icon } from '../../ui/icons.js';
import { removeClip } from './store.js';
import { saveMemo } from '../link.js';
import { copyText } from '../color/color.js';
import { getSettings, saveSettings } from '../../config/settings.js';

let box = null;
let listening = false;
let q = '';
let copied = '';
function ago(at) {
  const m = Math.floor((Date.now() - at) / 60000);
  if (m < 1) return '방금';
  if (m < 60) return `${m}분 전`;
  if (m < 1440) return `${Math.floor(m / 60)}시간 전`;
  return `${Math.floor(m / 1440)}일 전`;
}

async function render() {
  if (!box?.isConnected) return;
  const { clipHistory = [] } = await chrome.storage.local.get('clipHistory');
  const on = (await getSettings()).clipHistory !== false;
  const k = q.trim().toLowerCase();
  const list = k ? clipHistory.filter((c) => c.text.toLowerCase().includes(k)) : clipHistory;
  const keepFocus = document.activeElement?.classList.contains('cb-q');
  box.innerHTML = `
    <div class="cb">
      <div class="cb-head"><h2>클립보드 기록</h2>${toggleHTML('cb-on', '기록', on)}</div>
      ${clipHistory.length > 4 ? `<input class="ok-field cb-q" placeholder="찾기" value="${esc(q)}">` : ''}
      ${list.length ? `<ul class="cb-list">${list.map((c) => `
        <li class="cb-row${copied === c.id ? ' done' : ''}" data-id="${c.id}">
          <button class="cb-main" title="다시 복사"><span class="cb-text">${esc(c.text.slice(0, 220))}</span>
            <span class="cb-meta">${copied === c.id ? '복사했어요' : `${ago(c.at)}${c.url ? ` · ${esc(hostOf(c.url))}` : ''}`}</span></button>
          <button class="cb-ib cb-memo" title="메모로 저장">${icon('memo', 14)}</button>
          <button class="cb-ib cb-del row-del" title="지우기">${icon('close', 13, 2.2)}</button>
        </li>`).join('')}</ul>
        <div class="cb-foot"><span>${clipHistory.length}개 · 최근 40개까지</span><button class="ok-ghost cb-clear">모두 지우기</button></div>`
      : emptyHTML('', k ? '찾는 글이 없어요' : '복사한 글이 없어요', on ? '웹페이지에서 복사하면 여기 차곡차곡 모여요.' : '기록이 꺼져 있어요.')}
    </div>`;
  box.querySelector('.cb-on').onclick = async () => { await saveSettings({ clipHistory: !on }); render(); };
  const input = box.querySelector('.cb-q');
  if (input) {
    input.oninput = () => { q = input.value; render(); };
    if (keepFocus) { input.focus(); input.setSelectionRange(q.length, q.length); }
  }
  box.querySelector('.cb-clear')?.addEventListener('click', async () => {
    if (await okConfirm('클립보드 기록을 모두 지울까요?', { ok: '모두 지우기', danger: true })) await chrome.storage.local.set({ clipHistory: [] });
  });
  box.querySelectorAll('.cb-row').forEach((li) => {
    const item = clipHistory.find((c) => c.id === li.dataset.id);
    li.querySelector('.cb-main').onclick = async () => {
      await copyText(item.text);
      copied = item.id; render();
      setTimeout(() => { if (copied === item.id) { copied = ''; render(); } }, 1400);
    };
    li.querySelector('.cb-memo').onclick = async (e) => {
      if (await saveMemo(item.text, { url: item.url, title: item.title })) e.currentTarget.innerHTML = icon('check', 14, 2.4);
    };
    li.querySelector('.cb-del').onclick = () => removeClip(item.id);
  });
}

export default {
  id: 'clipboard', name: '클립보드 기록', enabled: true, alwaysVisible: false,
  panelView(container) {
    box = container;
    if (!listening) { listening = true; chrome.storage.onChanged.addListener((c) => { if (c.clipHistory) render(); }); }
    render();
  },
  handlers: {}
};
