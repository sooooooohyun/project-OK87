// 패널 어디에 놓아도 바로 알아보기 (메모 카드가 안 켜져 있어도 됨)
//  - 웹페이지 그림 · 내 컴퓨터의 그림 파일 → 짧은 메모에 그림으로 저장
//  - 엑셀(.xlsx) · CSV 파일 → 긴 글에 표로 저장 (옛 .xls 는 안내만)
// 글을 편집 칸에 끌어다 놓는 건 건드리지 않는다 (그림·파일일 때만 가로챔).
import { imagesFromDrop } from '../modules/memo/image.js';
import { saveImages } from '../modules/memo/memo.js';
import { isSheetFile, readSheetFile, rowsToTableHTML } from '../modules/memo/sheetfile.js';
import { createWriting, openWriting } from '../modules/writing/store.js';

const isOurDrag = (dt) => [...(dt?.types || [])].some((t) => t.startsWith('ok87/'));
const editable = (el) => Boolean(el?.closest?.('input, textarea, [contenteditable="true"]'));

let veil = null, toastEl = null, toastT = 0, depth = 0;

function ensureVeil() {
  if (veil) return veil;
  veil = document.createElement('div');
  veil.className = 'drop-veil';
  veil.setAttribute('aria-hidden', 'true');
  veil.innerHTML = '<div class="drop-veil-in"><b>여기에 놓으면 바로 저장돼요</b><small>그림은 메모로 · 엑셀·CSV는 긴 글 표로</small></div>';
  document.body.appendChild(veil);
  return veil;
}
const showVeil = () => ensureVeil().classList.add('on');
const hideVeil = () => { depth = 0; veil?.classList.remove('on'); };

function toast(text, action) {
  toastEl?.remove();
  clearTimeout(toastT);
  const el = (toastEl = document.createElement('div'));
  el.className = 'drop-toast';
  el.setAttribute('role', 'status');
  const span = document.createElement('span');
  span.textContent = text;
  el.append(span);
  if (action) {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: action.label });
    b.onclick = () => { action.run(); el.remove(); };
    el.append(b);
  }
  document.body.appendChild(el);
  toastT = setTimeout(() => el.remove(), action ? 7000 : 4200);
}

// 메모 카드를 (꺼져 있으면 켜서) 보여 주기. long=true 면 긴 글 쪽으로
async function showMemoCard(long) {
  await chrome.storage.local.set({ memoTab: long ? 'long' : 'short' });
  window.dispatchEvent(new CustomEvent('ok87:open', { detail: { id: 'memo' } }));
}

// 이 놓기에 우리가 처리할 게 있는지 (dragover 중에는 종류만 보인다)
function interesting(dt, target) {
  if (!dt || isOurDrag(dt)) return false;
  const types = [...(dt.types || [])];
  if (types.includes('Files')) return true;
  // 웹페이지 그림: 글 편집 칸 위가 아니면 받는다
  return !editable(target) && (types.includes('text/uri-list') || types.includes('text/html'));
}

document.addEventListener('dragenter', (e) => {
  if (!interesting(e.dataTransfer, e.target)) return;
  e.stopPropagation();
  depth++;
  showVeil();
}, true);
document.addEventListener('dragover', (e) => {
  if (!interesting(e.dataTransfer, e.target)) return;
  e.preventDefault(); e.stopPropagation();
  e.dataTransfer.dropEffect = 'copy';
}, true);
document.addEventListener('dragleave', (e) => {
  if (!veil?.classList.contains('on')) return;
  if (--depth <= 0 || !e.relatedTarget) hideVeil();
}, true);
document.addEventListener('dragend', hideVeil, true);

document.addEventListener('drop', async (e) => {
  const dt = e.dataTransfer;
  hideVeil();
  if (!dt || isOurDrag(dt)) return;
  const files = [...(dt.files || [])];
  const sheets = files.filter(isSheetFile);
  const pics = imagesFromDrop(dt);
  if (!sheets.length && !pics.length) return; // 그림도 표 파일도 아님 → 원래대로
  e.preventDefault(); e.stopPropagation();
  // 파일 목록은 await 뒤에 비어 버리니 미리 복사해 둔 files / pics 를 쓴다
  if (pics.length) {
    toast(pics.length > 1 ? `그림 ${pics.length}장 저장하는 중…` : '그림 저장하는 중…');
    const r = await saveImages(pics).catch((err) => ({ ok: 0, err: err?.message }));
    if (r.ok) { toast(`그림 ${r.ok}장을 메모에 저장했어요.${r.fail ? ` (${r.fail}장은 실패)` : ''}`); await showMemoCard(false); }
    else toast(r.err || '그림을 저장하지 못했어요.');
  }
  for (const f of sheets) {
    toast(`${f.name} 읽는 중…`);
    const got = await readSheetFile(f);
    if (got.error) { toast(got.error); continue; }
    const doc = await createWriting(got.name || '표', rowsToTableHTML(got.rows));
    if (!doc) { toast('긴 글이 가득 찼어요. 안 쓰는 글을 지우고 다시 해 주세요.'); continue; }
    toast(`긴 글에 표로 저장했어요 · ${got.rows.length}×${Math.max(...got.rows.map((r) => r.length))}`, { label: '열기', run: () => openWriting(doc.id) });
    await showMemoCard(true);
  }
}, true);
