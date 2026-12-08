// 형광펜 카드 (기능 판에는 없음: /형광펜, "형광펜 모아 줘" 로 연다)
// 페이지별로 칠한 문장을 보여 주고, 메모로 한 번에 모은다.
import { emptyHTML, hostOf, okConfirm, esc } from '../ui.js';
import { icon } from '../../ui/icons.js';
import { highlightsToMemo, removePage } from './store.js';

let box = null;
let listening = false;
const openKeys = new Set();
const done = new Set();

async function render() {
  if (!box?.isConnected) return;
  const { highlights = {} } = await chrome.storage.local.get('highlights');
  const pages = Object.entries(highlights).sort((a, b) => (b[1].at || 0) - (a[1].at || 0));
  box.innerHTML = `
    <div class="hl">
      <div class="hl-head"><h2>형광펜</h2><span class="hl-count">${pages.reduce((n, [, p]) => n + p.items.length, 0) || ''}</span></div>
      ${pages.length ? `<ul class="hl-pages">${pages.map(([k, p]) => `
        <li class="hl-page${openKeys.has(k) ? ' open' : ''}" data-k="${esc(k)}">
          <button class="hl-top" aria-expanded="${openKeys.has(k)}">
            <span class="hl-tx"><b>${esc(p.title || hostOf(p.url))}</b><span>${esc(hostOf(p.url))} · ${p.items.length}개</span></span>
            <span class="hl-chev">${icon('down', 14, 2)}</span></button>
          <div class="hl-body"><div>
            <ul class="hl-items">${p.items.map((x) => `<li>${esc(x.text)}</li>`).join('')}</ul>
            <div class="hl-acts">
              <button class="ok-primary hl-memo"${done.has(k) ? ' disabled' : ''}>${icon(done.has(k) ? 'check' : 'memo', 14, 2)}<span>${done.has(k) ? '메모에 모았어요' : '메모로 모으기'}</span></button>
              <button class="ok-ghost hl-go">페이지 열기</button>
              <button class="ok-ghost hl-del" title="이 페이지 형광펜 지우기">${icon('trash', 14, 2)}</button>
            </div>
          </div></div>
        </li>`).join('')}</ul>`
      : emptyHTML('', '칠한 문장이 없어요', '웹페이지에서 글을 고르고 동그라미 버튼의 형광펜을 눌러 보세요.')}
    </div>`;
  box.querySelectorAll('.hl-page').forEach((li) => {
    const k = li.dataset.k;
    li.querySelector('.hl-top').onclick = () => {
      const open = !li.classList.contains('open');
      li.classList.toggle('open', open);
      li.querySelector('.hl-top').setAttribute('aria-expanded', open);
      if (open) openKeys.add(k); else openKeys.delete(k);
    };
    li.querySelector('.hl-memo').onclick = async () => { if (await highlightsToMemo(k)) { done.add(k); render(); } };
    li.querySelector('.hl-go').onclick = () => chrome.tabs.create({ url: highlights[k].url });
    li.querySelector('.hl-del').onclick = async () => { if (await okConfirm('이 페이지의 형광펜을 모두 지울까요?', { ok: '지우기', danger: true })) removePage(k); };
  });
}

export default {
  id: 'highlights', name: '형광펜', enabled: true, alwaysVisible: false,
  panelView(container) {
    box = container;
    if (!listening) { listening = true; chrome.storage.onChanged.addListener((c) => { if (c.highlights) render(); }); }
    render();
  },
  handlers: {}
};
