// 마인드맵 카드 (패널): 내 마인드맵 목록 · 새로 만들기 · 열기(넓은 새 탭) · 복제 · 지우기.
// 실제로 그리는 화면은 mindmap/index.html (패널은 좁아서 큰 판은 새 탭에서 연다).
import { loadMaps, createMap, deleteMap, duplicateMap, openMap } from './store.js';
import { emptyHTML, barHTML, okConfirm, esc } from '../ui.js';
import { icon } from '../../ui/icons.js';
import { serial } from '../serial.js';
import { ago } from '../date-utils.js';

let box = null;
let listening = false;


const render = serial(async () => {
  if (!box?.isConnected) return;
  const maps = (await loadMaps()).sort((a, b) => b.updatedAt - a.updatedAt);
  box.innerHTML = `
    <div class="mp">
      <div class="mp-head"><h2>마인드맵 <span class="mp-n">${maps.length || ''}</span></h2></div>
      ${barHTML('mp-new', [{ cls: 'mp-title', ph: '새 마인드맵 주제', max: 60 }], 'plus', '만들고 열기')}
      <ul class="mp-list">${maps.length ? maps.map((m) => `
        <li class="mp-row" data-id="${m.id}">
          <button type="button" class="mp-open" title="새 탭에서 열기">
            <span class="mp-ic">${icon('mindmap', 16, 1.8)}</span>
            <span class="mp-txt"><b>${esc(m.title)}</b><small>가지 ${m.count}개 · ${ago(m.updatedAt)}</small></span>
            <span class="mp-go">${icon('external', 14)}</span>
          </button>
          <span class="mp-acts">
            <button type="button" class="mm-ib mp-dup" title="복제">${icon('copy', 15)}</button>
            <button type="button" class="mm-ib mm-del mp-del" title="지우기">${icon('trash', 15)}</button>
          </span>
        </li>`).join('') : `<li class="mp-empty-li">${emptyHTML('', '아직 마인드맵이 없어요', '주제를 적고 만들면 넓은 새 탭에서 열려요. 가지마다 메모·스크린샷을 붙일 수 있어요.')}</li>`}
      </ul>
    </div>`;
  const form = box.querySelector('.mp-new');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const input = form.querySelector('.mp-title');
    const m = await createMap(input.value);
    input.value = '';
    if (m) await openMap(m.id);
  };
  for (const li of box.querySelectorAll('.mp-row')) {
    const id = li.dataset.id;
    li.querySelector('.mp-open').onclick = () => openMap(id);
    li.querySelector('.mp-dup').onclick = () => duplicateMap(id);
    li.querySelector('.mp-del').onclick = async () => {
      const t = li.querySelector('b').textContent;
      if (await okConfirm(`"${t}" 마인드맵을 지울까요?\n가지에 붙인 그림도 같이 지워져요. 붙여 둔 메모는 메모 카드에 그대로 남아요.`, { ok: '지우기', danger: true })) await deleteMap(id);
    };
  }
});

export default {
  id: 'mindmap',
  name: '마인드맵',
  enabled: true,
  alwaysVisible: false,

  panelView(container) {
    box = container;
    if (!listening) {
      listening = true;
      chrome.storage.onChanged.addListener((c, a) => { if (a === 'local' && c.mindmaps) render(); });
    }
    render();
  },

  handlers: {}
};
