// 메모 카드의 "긴 글" 쪽: 내 긴 글 목록 · 새로 만들기 · 열기(넓은 새 탭) · 복제 · 지우기.
// 실제로 쓰는 화면은 writer/index.html (패널은 좁아서 긴 글은 새 탭에서 쓴다).
import { loadWritings, createWriting, deleteWriting, duplicateWriting, openWriting } from './store.js';
import { emptyHTML, barHTML, okConfirm, esc } from '../ui.js';
import { icon } from '../../ui/icons.js';
import { serial } from '../serial.js';
import { ago } from '../date-utils.js';

let box = null;
let listening = false;


const render = serial(async () => {
  if (!box?.isConnected) return;
  const list = await loadWritings();
  const typed = box.querySelector('.wr-title')?.value || '';
  box.innerHTML = `
    ${barHTML('wr-new', [{ cls: 'wr-title', ph: '새 글 제목 (비워도 돼요)', max: 120 }], 'plus', '만들고 열기')}
    <ul class="mp-list wr-list">${list.length ? list.map((x) => `
      <li class="mp-row" data-id="${x.id}" draggable="true" title="마인드맵에 끌어다 놓으면 가지로 들어가요">
        <button type="button" class="mp-open" title="새 탭에서 열기">
          <span class="mp-ic">${icon('writing', 16, 1.8)}</span>
          <span class="mp-txt"><b>${esc(x.title)}</b><small>${(x.chars || 0).toLocaleString()}자 · ${ago(x.updatedAt)}</small></span>
          <span class="mp-go">${icon('external', 14)}</span>
        </button>
        <span class="mp-acts">
          <button type="button" class="mm-ib wr-dup" title="복제">${icon('copy', 15)}</button>
          <button type="button" class="mm-ib mm-del wr-del" title="지우기">${icon('trash', 15)}</button>
        </span>
      </li>`).join('') : `<li class="mp-empty-li">${emptyHTML('', '아직 긴 글이 없어요', '넓은 새 탭에서 쓰고 Word · PDF · 노션(마크다운)으로 내보낼 수 있어요.')}</li>`}
    </ul>`;
  const form = box.querySelector('.wr-new');
  const input = form.querySelector('.wr-title');
  input.value = typed;
  form.onsubmit = async (e) => {
    e.preventDefault();
    const d = await createWriting(input.value);
    input.value = '';
    if (d) await openWriting(d.id);
  };
  for (const li of box.querySelectorAll('.mp-row')) {
    const id = li.dataset.id;
    li.querySelector('.mp-open').onclick = () => openWriting(id);
    // 끌기: 마인드맵 탭에 놓으면 글 모양 그대로 가지로 들어간다
    li.addEventListener('dragstart', (e) => {
      e.dataTransfer.setData('ok87/writing', id);
      e.dataTransfer.setData('text/plain', li.querySelector('b').textContent);
      e.dataTransfer.effectAllowed = 'copy';
    });
    li.querySelector('.wr-dup').onclick = () => duplicateWriting(id);
    li.querySelector('.wr-del').onclick = async () => {
      const t = li.querySelector('b').textContent;
      if (await okConfirm(`"${t}" 글을 지울까요?\n되돌릴 수 없어요.`, { ok: '지우기', danger: true })) await deleteWriting(id);
    };
  }
});

// 메모 카드가 "긴 글" 쪽을 열 때 부른다
export function renderWritingList(container) {
  box = container;
  if (!listening) {
    listening = true;
    chrome.storage.onChanged.addListener((c, a) => { if (a === 'local' && c.writings) render(); });
  }
  render();
}
export const countWritings = async () => (await loadWritings()).length;
