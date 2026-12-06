// 메모 모듈 (패널): 폴더 · 검색 · 고정 · 정렬 · 고치기 · 스크린샷 메모.
// 웹페이지에서 글자 드래그 → 우클릭 "Ok87 메모에 저장", 화면은 📸 스크린샷 버튼(또는 /스크린샷, 우클릭 "Ok87 스크린샷 메모").
import { loadMemos, addMemo, updateMemo, deleteMemo, deleteMemos, loadMemoImgs, loadFolders, addFolder, renameFolder, deleteFolder, shotsOf, removeShot } from './store.js';
import { mountEditor, sanitize, textToHTML, checkHit } from './editor.js';
import { MEMO_MAX_LENGTH } from '../../config/defaults.js';
import { serial } from '../serial.js';
import { emptyHTML, ICON } from '../ui.js';
import { icon } from '../../ui/icons.js';
import { sendTo, memoText } from '../link.js';

// "보내기"로 이어 줄 기능들 (메모 글은 꾸밈을 뺀 맨 글자로 보낸다)
const SEND_TO = [
  { id: 'todo', label: '할 일로' },
  { id: 'charcount', label: '글자 수 세기' },
  { id: 'wrongnote', label: '오답노트로' },
  { id: 'dictionary', label: '번역하기' }
];

const PAGE = 40; // 한 번에 그리는 개수 (더 보기로 늘림)
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };

let box = null;
let listening = false;
// 화면 상태 (패널을 다시 그려도 유지)
const view = { folder: '', query: '', sort: 'new', limit: PAGE, open: new Set(), big: new Set(), moving: '', sending: '', editing: '', addingFolder: false, selecting: false, picked: new Set() };
const imgs = new Map(); // 사진 저장 키 → dataURL (한 번 읽으면 기억)
let composer = null;
let deferred = false;

// ── 시간 표시: 방금 · n분 전 · 오늘 14:05 · 어제 09:10 · 12월 3일 14:05 · 2025. 3. 1.
function when(ts) {
  const d = new Date(ts);
  const now = new Date();
  const diff = (now - d) / 60000;
  const hm = d.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
  if (diff < 1) return '방금';
  if (diff < 60) return `${Math.floor(diff)}분 전`;
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(now) - day(d)) / 86400000);
  if (days === 0) return `오늘 ${hm}`;
  if (days === 1) return `어제 ${hm}`;
  if (d.getFullYear() === now.getFullYear()) return `${d.getMonth() + 1}월 ${d.getDate()}일 ${hm}`;
  return `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}.`;
}
const fullTime = (ts) => new Date(ts).toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' });

// 검색어 강조: 그려진 글 안의 글자 마디만 감싼다 (꾸민 글도 안 깨지게)
function markDom(el, q) {
  if (!q || !el) return;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const hits = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.textContent.toLowerCase().includes(q)) hits.push(n);
  for (const n of hits) {
    const t = n.textContent;
    const low = t.toLowerCase();
    const frag = document.createDocumentFragment();
    let i = 0;
    for (let j = low.indexOf(q); j >= 0; j = low.indexOf(q, j + q.length)) {
      frag.append(t.slice(i, j), Object.assign(document.createElement('mark'), { textContent: t.slice(j, j + q.length) }));
      i = j + q.length;
    }
    frag.append(t.slice(i));
    n.replaceWith(frag);
  }
}

// 검색어 강조 (이미 이스케이프된 글에)
function mark(text, q) {
  const safe = esc(text);
  if (!q) return safe;
  const re = new RegExp(esc(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
  return safe.replace(re, (m) => `<mark>${m}</mark>`);
}

// ── 뼈대: 한 번만 만든다 (검색 칸 포커스가 날아가지 않게) ──
function buildShell() {
  box.innerHTML = `
    <div class="mm">
      <div class="mm-head">
        <h2>메모 <span class="mm-n"></span></h2>
        <button type="button" class="ok-ghost mm-shot" title="화면 일부를 잘라 메모로">${icon('camera', 15)}스크린샷</button>
      </div>
      <p class="mm-msg" hidden></p>
      <label class="mm-search">${icon('search', 15)}<input type="search" placeholder="메모 찾기" maxlength="40"></label>
      <div class="mm-folders"></div>
      <form class="mm-add">
        <div class="mm-add-ed"></div>
        <button type="submit" class="ok-go" title="저장 (Ctrl+Enter)">${ICON.plus}</button>
      </form>
      <div class="ok-tools mm-tools"></div>
      <ul class="mm-list"></ul>
    </div>`;

  const q = box.querySelector('.mm-search input');
  q.value = view.query;
  q.oninput = () => { view.query = q.value.trim(); view.limit = PAGE; render(); };

  const form = box.querySelector('.mm-add');
  composer = mountEditor(form.querySelector('.mm-add-ed'), {
    placeholder: '메모 쓰기 · Ctrl+Enter 저장',
    compact: true,
    onSave: () => form.requestSubmit(),
    onCancel: () => composer.el.blur()
  });
  form.onsubmit = async (e) => {
    e.preventDefault();
    const text = composer.text();
    if (!text) return;
    const html = composer.html();
    composer.clear();
    await addMemo({ text, html: plainish(html) ? '' : html, folder: view.folder });
  };

  box.querySelector('.mm-shot').onclick = async () => {
    const r = await chrome.runtime.sendMessage({ type: 'MEMO_SHOT_START', folder: view.folder }).catch(() => null);
    say(r?.ok ? '페이지에서 드래그로 고르거나, 위 막대에서 화면 전체 · 페이지 전체를 눌러 주세요.' : r?.reason || '캡처를 시작하지 못했어요.');
  };
}

let sayTimer = 0;
function say(text) {
  const p = box?.querySelector('.mm-msg');
  if (!p) return;
  p.textContent = text; p.hidden = false;
  clearTimeout(sayTimer);
  sayTimer = setTimeout(() => { p.hidden = true; }, 6000);
}

const render = serial(renderNow);

async function renderNow() {
  if (!box?.isConnected) return;
  if (!box.querySelector('.mm')) buildShell();
  // 고치는 중이면 다시 그리지 않는다 (끝나면 그림)
  if (view.editing && box.querySelector(`.mm-item[data-id="${view.editing}"]`)) { deferred = true; return; }
  const [memos, folders] = await Promise.all([loadMemos(), loadFolders()]);
  if (view.folder && !folders.some((f) => f.id === view.folder)) view.folder = '';
  const fname = Object.fromEntries(folders.map((f) => [f.id, f.name]));
  box.querySelector('.mm-n').textContent = memos.length || '';

  renderFolders(memos, folders);

  // 거르기: 검색어가 있으면 모든 폴더에서 찾는다
  const q = view.query.toLowerCase();
  let list = q
    ? memos.filter((m) => [m.text, m.title, m.url, fname[m.folder]].some((x) => String(x || '').toLowerCase().includes(q)))
    : memos.filter((m) => !view.folder || m.folder === view.folder);
  list = [...list].sort((a, b) => (Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))) ||
    (view.sort === 'old' ? a.createdAt - b.createdAt : b.createdAt - a.createdAt));

  // 도구 줄: 개수 · (폴더 이름 바꾸기 · 지우기) · 정렬
  const tools = box.querySelector('.mm-tools');
  const inFolder = view.folder && !q;
  // 고른 것 중 지금 목록에 없는 건 빼기
  for (const id of [...view.picked]) if (!memos.some((m) => m.id === id)) view.picked.delete(id);
  if (view.selecting) {
    const all = list.length && list.every((m) => view.picked.has(m.id));
    tools.innerHTML = `
      <span class="mm-selbar">
        <button type="button" class="mm-selall${all ? ' on' : ''}" title="전부 고르기"><i>${icon('check', 12, 3)}</i>전체</button>
        <span class="ok-count"><b>${view.picked.size}</b>개 고름</span>
      </span>
      <span class="mm-tool-btns">
        <button type="button" class="ok-ghost mm-seldel"${view.picked.size ? '' : ' disabled'}>${icon('trash', 14)}지우기</button>
        <button type="button" class="ok-ghost mm-selend">완료</button>
      </span>`;
    tools.querySelector('.mm-selall').onclick = () => {
      if (all) for (const m of list) view.picked.delete(m.id); else for (const m of list) view.picked.add(m.id);
      render();
    };
    tools.querySelector('.mm-selend').onclick = () => { view.selecting = false; view.picked.clear(); render(); };
    tools.querySelector('.mm-seldel').onclick = async () => {
      const n = view.picked.size;
      if (!n || !window.confirm(`메모 ${n}개를 지울까요? 붙은 스크린샷도 같이 지워져요.`)) return;
      const ids = [...view.picked];
      view.picked.clear(); view.selecting = false;
      await deleteMemos(ids);
    };
  } else tools.innerHTML = `
    <span class="ok-count">${q ? `전체에서 ${list.length}개 찾음` : `${list.length}개`}</span>
    <span class="mm-tool-btns">
      ${inFolder ? `<button type="button" class="mm-ib mm-fren" title="폴더 이름 바꾸기">${icon('edit', 15)}</button>
        <button type="button" class="mm-ib mm-fdel" title="폴더 지우기 (메모는 남아요)">${icon('trash', 15)}</button>` : ''}
      <button type="button" class="ok-ghost mm-sort" title="정렬 바꾸기">${icon('sort', 14)}${view.sort === 'new' ? '최신순' : '오래된순'}</button>
      ${list.length ? `<button type="button" class="ok-ghost mm-selmode" title="여러 개 골라서 지우기">${icon('todo', 14)}선택</button>` : ''}
    </span>`;
  tools.querySelector('.mm-sort')?.addEventListener('click', () => { view.sort = view.sort === 'new' ? 'old' : 'new'; render(); });
  tools.querySelector('.mm-selmode')?.addEventListener('click', () => { view.selecting = true; view.editing = ''; view.moving = ''; render(); });
  box.querySelector('.mm').classList.toggle('selecting', view.selecting);
  if (inFolder && !view.selecting) {
    tools.querySelector('.mm-fren').onclick = () => folderInput(fname[view.folder], (n) => renameFolder(view.folder, n));
    tools.querySelector('.mm-fdel').onclick = async () => {
      if (!window.confirm(`"${fname[view.folder]}" 폴더를 지울까요?\n안의 메모는 지우지 않고 폴더 밖으로 빼 둬요.`)) return;
      const id = view.folder; view.folder = '';
      await deleteFolder(id);
    };
  }

  const ul = box.querySelector('.mm-list');
  if (!list.length) {
    ul.innerHTML = `<li class="mm-empty-li">${q
      ? emptyHTML('', `"${esc(view.query)}" 메모가 없어요`, '다른 낱말로 찾아보세요.')
      : emptyHTML('', view.folder ? '이 폴더는 비어 있어요' : '아직 메모가 없어요',
        '위 칸에 바로 쓰거나, 웹페이지에서 글자를 드래그하고 우클릭 → "Ok87 메모에 저장".<br>화면은 스크린샷 버튼으로 잘라 담을 수 있어요.')}</li>`;
    return;
  }

  const shown = list.slice(0, view.limit);
  ul.innerHTML = shown.map((m, i) => itemHTML(m, i, q, fname, folders)).join('') +
    (list.length > shown.length ? `<li class="mm-more-li"><button type="button" class="ok-ghost mm-more">${list.length - shown.length}개 더 보기</button></li>` : '');
  ul.querySelector('.mm-more')?.addEventListener('click', () => { view.limit += PAGE; render(); });
  for (const li of ul.querySelectorAll('.mm-item')) wireItem(li, memos.find((m) => m.id === li.dataset.id), folders);
  if (q) for (const el of ul.querySelectorAll('.mm-text:not(.mm-ph)')) markDom(el, q);

  // 사진은 따로 읽는다 (처음 한 번만)
  const need = shown.flatMap((m) => shotsOf(m).map((x) => x.key)).filter((k) => !imgs.has(k));
  if (need.length) for (const [k, data] of Object.entries(await loadMemoImgs(need))) imgs.set(k, data);
  for (const img of ul.querySelectorAll('img.mm-img')) if (!img.src && imgs.has(img.dataset.k)) img.src = imgs.get(img.dataset.k);
}

function renderFolders(memos, folders) {
  const row = box.querySelector('.mm-folders');
  const count = (id) => memos.filter((m) => m.folder === id).length;
  row.innerHTML = `
    <button type="button" class="mm-chip${view.folder ? '' : ' on'}" data-f="">전체<i>${memos.length}</i></button>
    ${folders.map((f) => `<button type="button" class="mm-chip${view.folder === f.id ? ' on' : ''}" data-f="${f.id}">${icon('folder', 13)}${esc(f.name)}<i>${count(f.id)}</i></button>`).join('')}
    <button type="button" class="mm-chip mm-newf" title="새 폴더">${icon('folderPlus', 14)}</button>`;
  for (const b of row.querySelectorAll('.mm-chip[data-f]')) {
    b.onclick = () => { view.folder = b.dataset.f; view.limit = PAGE; render(); };
    // 메모를 폴더 칩에 끌어다 놓으면 옮겨진다
    b.ondragover = (e) => { if (e.dataTransfer.types.includes('ok87/memo')) { e.preventDefault(); b.classList.add('drop'); } };
    b.ondragleave = () => b.classList.remove('drop');
    b.ondrop = (e) => { e.preventDefault(); b.classList.remove('drop'); const id = e.dataTransfer.getData('ok87/memo'); if (id) updateMemo(id, { folder: b.dataset.f }); };
  }
  row.querySelector('.mm-newf').onclick = () => folderInput('', async (n) => {
    const f = await addFolder(n);
    if (f) { view.folder = f.id; render(); } else say('폴더는 20개까지 만들 수 있어요.');
  });
}

// 폴더 이름 칸 (새로 만들기 · 이름 바꾸기 둘 다)
function folderInput(value, onOk) {
  const row = box.querySelector('.mm-folders');
  row.querySelector('.mm-fin')?.remove();
  const f = document.createElement('form');
  f.className = 'mm-fin';
  f.innerHTML = `${icon('folder', 13)}<input maxlength="20" placeholder="폴더 이름"><button type="submit" title="확인">${icon('check', 14, 2.6)}</button>`;
  row.appendChild(f);
  const input = f.querySelector('input');
  input.value = value;
  input.focus(); input.select();
  let done = false;
  const close = () => { done = true; f.remove(); };
  f.onsubmit = async (e) => { e.preventDefault(); const n = input.value.trim(); close(); if (n) await onOk(n); };
  input.onkeydown = (e) => { if (e.key === 'Escape') close(); };
  input.onblur = () => setTimeout(() => { if (!done && !f.contains(document.activeElement)) close(); }, 150);
  f.scrollIntoView({ block: 'nearest', inline: 'end' });
}

function itemHTML(m, i, q, fname, folders) {
  const host = hostOf(m.url);
  const showFolder = (q || !view.folder) && m.folder && fname[m.folder];
  const shots = shotsOf(m);
  const shotHTML = shots.length ? `<div class="mm-shots n${Math.min(shots.length, 3)}">${shots.map((x) => {
    const ratio = Math.max(0.2, Math.min(1.2, x.h / x.w));
    return `<span class="mm-shot-w"><img class="mm-img${view.big.has(x.key) ? ' big' : ''}" data-k="${esc(x.key)}" alt="스크린샷" style="--r:${ratio}" title="눌러서 크게/작게">
      <button type="button" class="mm-shot-x" data-k="${esc(x.key)}" title="이 스크린샷 빼기">✕</button></span>`;
  }).join('')}</div>` : '';
  const body = m.html ? sanitize(m.html) : esc(m.text);
  return `
    <li class="mm-item${m.pinned ? ' pinned' : ''}${view.open.has(m.id) ? ' open' : ''}${view.picked.has(m.id) ? ' picked' : ''}" data-id="${m.id}" draggable="${!view.selecting}">
      ${view.selecting ? `<span class="mm-pick" aria-hidden="true">${icon('check', 12, 3)}</span>` : ''}
      ${shotHTML}
      ${m.text ? `<div class="mm-text${m.html ? ' mm-rich' : ''}" title="두 번 눌러서 고치기">${body}</div>` : (shots.length ? '<div class="mm-text mm-ph">두 번 눌러서 한 줄 남기기</div>' : '')}
      <div class="mm-meta">
        ${m.pinned ? `<span class="mm-pin-on">${icon('pin', 11, 2.4)}</span>` : ''}
        <time title="${esc(fullTime(m.createdAt))}${m.updatedAt ? ` · 고침 ${esc(fullTime(m.updatedAt))}` : ''}">${when(m.createdAt)}${m.updatedAt ? ' · 고침' : ''}</time>
        ${showFolder ? `<span class="mm-ftag">${icon('folder', 11)}${esc(fname[m.folder])}</span>` : ''}
        ${host ? `<a class="mm-src" target="_blank" title="${esc(m.title || m.url)}">${mark(host, q)}</a>` : ''}
        <span class="mm-acts">
        <button type="button" class="mm-ib mm-pin${m.pinned ? ' on' : ''}" title="${m.pinned ? '고정 풀기' : '맨 위에 고정'}">${icon('pin', 15)}</button>
        <button type="button" class="mm-ib mm-edit" title="고치기">${icon('edit', 15)}</button>
        ${folders.length ? `<button type="button" class="mm-ib mm-mv" title="폴더 옮기기">${icon('move', 15)}</button>` : ''}
        <button type="button" class="mm-ib mm-addshot" title="스크린샷 붙이기">${icon('camera', 15)}</button>
        ${shots.length ? `<button type="button" class="mm-ib mm-dl" title="스크린샷 전부 PNG로 저장">${icon('downloads', 15)}</button>` : ''}
        ${m.text ? `<button type="button" class="mm-ib mm-send${view.sending === m.id ? ' on' : ''}" title="다른 기능으로 보내기 (할 일·글자 수·오답노트·번역)">${icon('send', 15)}</button>` : ''}
        <button type="button" class="mm-ib mm-del" title="지우기">${icon('trash', 15)}</button>
        </span>
      </div>
      ${view.moving === m.id ? `<div class="mm-move">${[{ id: '', name: '폴더 없음' }, ...folders].map((f) =>
        `<button type="button" class="mm-chip${(m.folder || '') === f.id ? ' on' : ''}" data-to="${f.id}">${f.id ? icon('folder', 12) : ''}${esc(f.name)}</button>`).join('')}</div>` : ''}
      ${view.sending === m.id ? `<div class="mm-move mm-sendto">${SEND_TO.map((x, i) =>
        `<button type="button" class="mm-chip" data-send="${x.id}" style="--i:${i}">${icon(x.id, 12)}${x.label}</button>`).join('')}</div>` : ''}
    </li>`;
}

function wireItem(li, m, folders) {
  if (!m) return;
  if (view.selecting) {
    // 고르는 중: 카드 아무 데나 누르면 고르기/풀기 (다른 동작은 막음)
    li.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      if (view.picked.has(m.id)) view.picked.delete(m.id); else view.picked.add(m.id);
      render();
    }, true);
    return;
  }
  const a = li.querySelector('.mm-src');
  if (a) a.href = m.url;
  li.ondragstart = (e) => { e.dataTransfer.setData('ok87/memo', m.id); e.dataTransfer.effectAllowed = 'move'; };
  const text = li.querySelector('.mm-text');
  let clickT = 0;
  if (text) {
    text.onclick = (e) => {
      // 체크 칸은 바로 켜고 끄기 (고치기 화면 안 열어도)
      const ck = checkHit(e);
      if (ck) {
        if (ck.dataset.done) delete ck.dataset.done; else ck.dataset.done = '1';
        updateMemo(m.id, { html: sanitize(text.innerHTML.replace(/<\/?mark>/g, '')) });
        return;
      }
      if (getSelection().toString() || text.classList.contains('mm-ph')) return;
      clearTimeout(clickT); // 두 번 누르기와 헷갈리지 않게 살짝 기다렸다가 펼치기
      clickT = setTimeout(() => { toggle(view.open, m.id); li.classList.toggle('open'); }, 220);
    };
    text.ondblclick = (e) => { e.preventDefault(); clearTimeout(clickT); getSelection().removeAllRanges(); startEdit(li, m); };
  }
  for (const img of li.querySelectorAll('.mm-img')) img.onclick = () => openViewer(m, img.dataset.k);
  for (const x of li.querySelectorAll('.mm-shot-x')) x.onclick = () => { imgs.delete(x.dataset.k); x.closest('.mm-shot-w').remove(); removeShot(m.id, x.dataset.k); };
  li.querySelector('.mm-addshot').onclick = () => attachShotTo(m.id);
  li.querySelector('.mm-pin').onclick = () => updateMemo(m.id, { pinned: !m.pinned });
  li.querySelector('.mm-del').onclick = () => { for (const x of shotsOf(m)) imgs.delete(x.key); deleteMemo(m.id); };
  li.querySelector('.mm-send')?.addEventListener('click', () => { view.sending = view.sending === m.id ? '' : m.id; view.moving = ''; render(); });
  for (const b of li.querySelectorAll('[data-send]')) b.onclick = () => {
    const to = b.dataset.send;
    const t = memoText(m);
    view.sending = '';
    if (to === 'todo') {
      // 여러 줄이면 줄마다 할 일 하나 (최대 8개)
      const lines = t.split('\n').map((x) => x.replace(/^\s*(?:[•\-*☐☑✓]|\d+[.)])\s*/, '').trim()).filter(Boolean).slice(0, 8);
      sendTo('todo', { todos: lines.map((x) => ({ text: x.slice(0, 100) })) });
    } else if (to === 'wrongnote') sendTo('wrongnote', { q: t.slice(0, 500) });
    else if (to === 'dictionary') sendTo('dictionary', { text: t.replace(/\s+/g, ' ').slice(0, 450) });
    else sendTo(to, { text: t });
    render();
  };
  li.querySelector('.mm-dl')?.addEventListener('click', () => downloadPng(m));
  li.querySelector('.mm-mv')?.addEventListener('click', () => { view.moving = view.moving === m.id ? '' : m.id; view.sending = ''; render(); });
  for (const b of li.querySelectorAll('.mm-move [data-to]')) b.onclick = () => { view.moving = ''; updateMemo(m.id, { folder: b.dataset.to }); };
  li.querySelector('.mm-edit').onclick = () => startEdit(li, m);
}

// 스크린샷을 PNG 파일로 내려받기 (저장은 webp라서 받을 때 PNG로 바꿈)
async function downloadPng(m) {
  const shots = shotsOf(m);
  const got = await loadMemoImgs(shots.map((x) => x.key).filter((k) => !imgs.has(k)));
  for (const [i, x] of shots.entries()) {
    const data = imgs.get(x.key) || got[x.key];
    if (data) await downloadOne(m, data, shots.length > 1 ? ` (${i + 1})` : '');
  }
}
async function downloadOne(m, data, suffix) {
  const bmp = await createImageBitmap(await (await fetch(data)).blob());
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  c.getContext('2d').drawImage(bmp, 0, 0);
  const url = URL.createObjectURL(await c.convertToBlob({ type: 'image/png' }));
  const d = new Date(m.createdAt);
  const p2 = (n) => String(n).padStart(2, '0');
  const name = (m.text || 'Ok87 스크린샷').split('\n')[0].replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 30) || 'Ok87 스크린샷';
  const filename = `${name} ${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${suffix}.png`;
  try {
    await chrome.downloads.download({ url, filename, saveAs: false });
  } catch {
    Object.assign(document.createElement('a'), { href: url, download: filename }).click();
  }
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// 스크린샷 크게 보기: 패널 위에 어두운 판, 여러 장이면 ‹ › 로 넘기기, 이 장만 PNG로 저장
async function openViewer(m, key) {
  const shots = shotsOf(m);
  let i = Math.max(0, shots.findIndex((x) => x.key === key));
  const miss = shots.map((x) => x.key).filter((k) => !imgs.has(k));
  if (miss.length) for (const [k, d] of Object.entries(await loadMemoImgs(miss))) imgs.set(k, d);
  document.getElementById('mm-viewer')?.remove();
  const v = document.createElement('div');
  v.id = 'mm-viewer';
  v.setAttribute('role', 'dialog');
  v.innerHTML = `
    <div class="mv-top">
      <span class="mv-n"></span>
      <button type="button" class="mv-save" title="이 스크린샷만 PNG로 저장">${icon('downloads', 15)}PNG 저장</button>
      <button type="button" class="mv-x" title="닫기 (Esc)">${icon('close', 16, 2.4)}</button>
    </div>
    <div class="mv-stage"><img alt="스크린샷"></div>
    ${shots.length > 1 ? `<button type="button" class="mv-nav prev" title="이전 (←)">${icon('left', 20, 2.4)}</button>
      <button type="button" class="mv-nav next" title="다음 (→)">${icon('right', 20, 2.4)}</button>` : ''}
    ${shots.length > 1 ? `<div class="mv-dots">${shots.map((_, j) => `<button type="button" data-j="${j}" aria-label="${j + 1}번째"></button>`).join('')}</div>` : ''}
    ${m.text ? '<p class="mv-cap"></p>' : ''}`;
  document.body.appendChild(v);
  const img = v.querySelector('img');
  // dir: 1 = 다음(오른쪽에서 밀려 옴), -1 = 이전, 0 = 처음 열 때
  const show = (dir = 0) => {
    img.src = imgs.get(shots[i].key) || '';
    v.querySelector('.mv-n').textContent = shots.length > 1 ? `${i + 1} / ${shots.length}` : '스크린샷';
    for (const [j, d] of [...v.querySelectorAll('.mv-dots button')].entries()) d.classList.toggle('on', j === i);
    img.style.transform = '';
    img.className = '';
    void img.offsetWidth;
    img.className = dir > 0 ? 'from-r' : dir < 0 ? 'from-l' : 'in';
  };
  const cap = v.querySelector('.mv-cap');
  if (cap) cap.textContent = m.text.split('\n')[0].slice(0, 80);
  const close = () => { v.classList.add('out'); document.removeEventListener('keydown', onKey, true); setTimeout(() => v.remove(), 200); };
  const go = (d) => { if (shots.length < 2) return; i = (i + d + shots.length) % shots.length; show(d); };
  for (const d of v.querySelectorAll('.mv-dots button')) d.onclick = () => { const j = Number(d.dataset.j); if (j !== i) { const dir = j > i ? 1 : -1; i = j; show(dir); } };
  // 손가락·마우스로 옆으로 밀어서 넘기기
  let sx = null;
  img.addEventListener('pointerdown', (e) => { if (shots.length < 2) return; sx = e.clientX; img.setPointerCapture(e.pointerId); img.classList.add('drag'); });
  img.addEventListener('pointermove', (e) => { if (sx !== null) img.style.transform = `translateX(${(e.clientX - sx) * 0.9}px)`; });
  const release = (e) => {
    if (sx === null) return;
    const dx = e.clientX - sx;
    sx = null; img.classList.remove('drag');
    if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
    else img.style.transform = '';
  };
  img.addEventListener('pointerup', release);
  img.addEventListener('pointercancel', release);
  img.draggable = false;
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'ArrowLeft' && shots.length > 1) go(-1);
    else if (e.key === 'ArrowRight' && shots.length > 1) go(1);
  };
  document.addEventListener('keydown', onKey, true);
  v.querySelector('.mv-x').onclick = close;
  v.querySelector('.mv-stage').onclick = (e) => { if (e.target !== img) close(); };
  v.querySelector('.prev')?.addEventListener('click', () => go(-1));
  v.querySelector('.next')?.addEventListener('click', () => go(1));
  v.querySelector('.mv-save').onclick = async (e) => {
    const b = e.currentTarget;
    await downloadOne(m, imgs.get(shots[i].key), shots.length > 1 ? ` (${i + 1})` : '');
    b.classList.add('done'); setTimeout(() => b.classList.remove('done'), 1200);
  };
  show();
}

function toggle(set, id) { if (set.has(id)) set.delete(id); else set.add(id); }

// 이미 있는 메모에 스크린샷 붙이기
async function attachShotTo(id) {
  const r = await chrome.runtime.sendMessage({ type: 'MEMO_SHOT_START', attachTo: id }).catch(() => null);
  say(r?.ok ? '페이지에서 고르면 이 메모에 붙어요. (화면 전체 · 페이지 전체 버튼도 있어요)' : r?.reason || '캡처를 시작하지 못했어요.');
}

// 꾸밈이 하나도 없는 글인지 (그럼 html 은 안 남김)
function plainish(html) { return !/<(b|i|u|s|ul|ol|blockquote|font)\b/i.test(html); }

function startEdit(li, m) {
  if (view.editing) return;
  view.editing = m.id;
  li.draggable = false;
  li.classList.add('editing');
  const old = li.querySelector('.mm-text');
  const f = document.createElement('div');
  f.className = 'mm-editbox';
  f.innerHTML = `<div class="mm-ed-host"></div>
    <div class="mm-edit-btns"><span class="ok-count">Ctrl+Enter 저장 · Esc 취소</span>
      <button type="button" class="ok-ghost mm-cancel">취소</button><button type="button" class="ok-ghost mm-save on">저장</button></div>`;
  if (old) old.replaceWith(f); else li.querySelector('.mm-meta').before(f);
  li.querySelector('.mm-acts').hidden = true;
  let ed = null;
  const end = async (save) => {
    if (view.editing !== m.id) return;
    view.editing = '';
    if (save) {
      const html = ed.html();
      await updateMemo(m.id, { text: ed.text(), html: plainish(html) ? '' : html });
    }
    deferred = false;
    render();
  };
  ed = mountEditor(f.querySelector('.mm-ed-host'), {
    html: m.html || textToHTML(m.text),
    placeholder: shotsOf(m).length ? '이 스크린샷에 한 줄' : '메모',
    onSave: () => end(true),
    onCancel: () => end(false),
    onShot: () => { end(true).then(() => attachShotTo(m.id)); }
  });
  ed.focus();
  f.querySelector('.mm-cancel').onclick = () => end(false);
  f.querySelector('.mm-save').onclick = () => end(true);
}

// 스크린샷 고르는 중에 패널에 포커스가 있어도 Enter(화면 전체) · P(페이지 전체) · Esc(취소)가 먹게
let shotAt = 0; // 고르기를 시작한 시각 (2분 지나면 무시: 페이지를 떠나 버린 경우)
if (chrome.storage.session) {
  chrome.storage.session.get('memoShot').then(({ memoShot }) => { shotAt = memoShot?.at || 0; }).catch(() => {});
  chrome.storage.onChanged.addListener((c, areaName) => { if (areaName === 'session' && c.memoShot) shotAt = c.memoShot.newValue?.at || 0; });
}
document.addEventListener('keydown', (e) => {
  if (!shotAt || Date.now() - shotAt > 120000 || e.isComposing) return;
  const typing = /^(INPUT|TEXTAREA)$/.test(e.target?.tagName) && e.target.value;
  const key = e.key === 'Escape' || e.key === 'Enter' ? e.key : (!typing && /^p$/i.test(e.key) ? 'p' : '');
  if (!key || (e.key === 'Enter' && typing)) return;
  e.preventDefault(); e.stopPropagation();
  chrome.runtime.sendMessage({ type: 'MEMO_SHOT_KEY', key }).catch(() => {});
}, true);

export default {
  id: 'memo',
  name: '메모',
  enabled: true,
  alwaysVisible: true,

  panelView(container) {
    box = container;
    if (!listening) {
      listening = true;
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName === 'local' && (changes.memos || changes.memoFolders)) render();
      });
    }
    render();
  },

  handlers: {}
};
