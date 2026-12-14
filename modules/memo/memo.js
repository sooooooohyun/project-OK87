// 메모 모듈 (패널): 폴더 · 검색 · 고정 · 정렬 · 고치기 · 스크린샷 메모 · 그림 저장 · 표.
// 웹페이지에서 글자 드래그 → 우클릭 "Ok87 메모에 저장", 화면은 📸 스크린샷 버튼(또는 /스크린샷, 우클릭 "Ok87 스크린샷 메모").
// 그림: 웹페이지 그림·파일을 카드에 끌어다 놓거나 붙여 넣으면 원본 그대로 저장 → PNG·JPG로 바꿔 받기.
// 표: 편집기의 표 버튼으로 만들기, "표" 버튼(/표)으로 웹페이지 표 가져오기 (그림 표는 AI).
import { loadMemos, addMemo, updateMemo, deleteMemo, deleteMemos, moveMemos, pinMemos, mergeMemos, loadMemoImgs, loadFolders, addFolder, renameFolder, deleteFolder, shotsOf, removeShot } from './store.js';
import { mountEditor, sanitize, textToHTML, checkHit } from './editor.js';
import { serial } from '../serial.js';
import { emptyHTML, ICON, okConfirm, esc, activeTab, hostOf } from '../ui.js';
import { icon } from '../../ui/icons.js';
import { sendTo, memoText } from '../link.js';
import { dragHasImage, imagesFromDrop, imagesFromPaste, ingestImage, downloadAs, forAI, fmtLabel } from './image.js';
import { renderWritingList, countWritings } from '../writing/panel.js';
import { openWriting, createWriting } from '../writing/store.js';
import { buildGraph, neighborsOf, addLink, removeLink, buildLinkMap, LINK_RE } from './links.js';

// "보내기"로 이어 줄 기능들 (메모 글은 꾸밈을 뺀 맨 글자로 보낸다)
const SEND_TO = [
  { id: 'writing', label: '긴 글로' },
  { id: 'todo', label: '할 일로' },
  { id: 'charcount', label: '글자 수 세기' },
  { id: 'wrongnote', label: '오답노트로' },
  { id: 'dictionary', label: '번역하기' }
];

const PAGE = 40; // 한 번에 그리는 개수 (더 보기로 늘림)

let box = null;
let listening = false;
// 화면 상태 (패널을 다시 그려도 유지)
const view = { mode: 'short', folder: '', query: '', sort: 'new', limit: PAGE, open: new Set(), big: new Set(), moving: '', sending: '', linking: '', linkQ: '', saving: '', editing: '', addingFolder: false, selecting: false, picked: new Set(), dockMenu: '', lastPick: '' };
const imgs = new Map(); // 사진 저장 키 → dataURL (한 번 읽으면 기억)
let composer = null;
let deferred = false;
let graph = null; // 메모 연결 (links.js buildGraph)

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
        <span class="mm-head-btns">
          <button type="button" class="ok-ghost mm-zkmap" title="이어진 메모·긴 글로 마인드맵 만들기">${icon('mindmap', 15)}연결 지도</button>
          <button type="button" class="ok-ghost mm-table" title="웹페이지 표 가져오기 (그림 표는 AI로 읽기)">${icon('table', 15)}표</button>
          <button type="button" class="ok-ghost mm-shot" title="화면 일부를 잘라 메모로">${icon('camera', 15)}스크린샷</button>
        </span>
      </div>
      <div class="seg mm-mode" role="tablist"><button type="button" data-m="short">짧은 메모</button><button type="button" data-m="long">긴 글 <span class="seg-n mm-long-n"></span></button></div>
      <div class="mm-drop" aria-hidden="true"><span>${icon('image', 22, 1.8)}<b>여기에 놓으면 그림 저장</b><small>JPG · PNG로 바꿔 받을 수 있어요</small></span></div>
      <p class="mm-msg" hidden></p>
      <label class="mm-search">${icon('search', 15)}<input type="search" placeholder="메모 찾기" maxlength="40"></label>
      <div class="mm-folders"></div>
      <form class="mm-add">
        <div class="mm-add-col"><input class="mm-name-in" maxlength="60" placeholder="제목 (선택)" aria-label="메모 제목"><div class="mm-add-ed"></div></div>
        <button type="submit" class="ok-go" title="저장 (Ctrl+Enter)">${ICON.plus}</button>
      </form>
      <div class="ok-tools mm-tools"></div>
      <ul class="mm-list"></ul>
      <div class="mm-dock" aria-hidden="true"></div>
      <div class="mm-long"></div>
    </div>`;
  // 짧은 메모 / 긴 글 나누기 (긴 글은 넓은 새 탭에서 쓴다)
  for (const b of box.querySelectorAll('.mm-mode button')) b.onclick = () => setMode(b.dataset.m);
  setMode(view.mode);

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
  form.querySelector('.mm-name-in').onkeydown = (e) => {
    if (e.isComposing) return;
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); form.requestSubmit(); }
    else if (e.key === 'Enter') { e.preventDefault(); composer.focus(); }
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const text = composer.text();
    const nameIn = form.querySelector('.mm-name-in');
    const name = nameIn.value.trim();
    if (!text && !name) return;
    const html = composer.html();
    composer.clear();
    nameIn.value = '';
    await addMemo({ text, name, html: plainish(html) ? '' : html, folder: view.folder });
  };

  box.querySelector('.mm-zkmap').onclick = () => openLinkMap('');
  box.querySelector('.mm-table').onclick = async () => {
    const r = await chrome.runtime.sendMessage({ type: 'TABLE_PICK_START', folder: view.folder }).catch(() => null);
    say(r?.ok ? '페이지에서 가져올 표를 눌러 주세요. 그림으로 된 표는 AI가 칸째 읽어요.' : r?.reason || '표 고르기를 시작하지 못했어요.');
  };
  wireDrop(box.querySelector('.mm'));
  // 메모 칸에 그림을 붙여 넣으면 (Ctrl+V) 그림 메모로
  form.addEventListener('paste', (e) => {
    const list = imagesFromPaste(e.clipboardData);
    if (!list.length) return;
    e.preventDefault(); e.stopPropagation();
    saveImages(list);
  }, true);

  box.querySelector('.mm-shot').onclick = async () => {
    const r = await chrome.runtime.sendMessage({ type: 'MEMO_SHOT_START', folder: view.folder }).catch(() => null);
    say(r?.ok ? '페이지에서 드래그로 고르거나, 위 막대에서 화면 전체 · 페이지 전체를 눌러 주세요.' : r?.reason || '캡처를 시작하지 못했어요.');
  };
}

function setMode(m) {
  view.mode = m === 'long' ? 'long' : 'short';
  const mm = box?.querySelector('.mm');
  if (!mm) return;
  mm.classList.toggle('long', view.mode === 'long');
  for (const b of mm.querySelectorAll('.mm-mode button')) b.classList.toggle('on', b.dataset.m === view.mode);
  if (view.mode === 'long') renderWritingList(mm.querySelector('.mm-long'));
  countWritings().then((n) => { const el = mm.querySelector('.mm-long-n'); if (el) el.textContent = n || ''; });
}

let sayTimer = 0;
function say(text) {
  const p = box?.querySelector('.mm-msg');
  if (!p) return;
  p.textContent = text; p.hidden = false;
  clearTimeout(sayTimer);
  sayTimer = setTimeout(() => { p.hidden = true; }, 6000);
}

// ── 그림 끌어다 놓기: 카드 아무 데나 놓으면 저장 ──
function wireDrop(el) {
  let depth = 0;
  const isMemoDrag = (dt) => [...(dt?.types || [])].includes('ok87/memo');
  el.addEventListener('dragenter', (e) => {
    if (isMemoDrag(e.dataTransfer) || !dragHasImage(e.dataTransfer)) return;
    depth++;
    el.classList.add('dropping');
  });
  el.addEventListener('dragover', (e) => {
    if (isMemoDrag(e.dataTransfer) || !dragHasImage(e.dataTransfer)) return;
    // 편집기 안에 글을 끌어 넣는 건 막지 않는다 (그림만 가로챔)
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  });
  el.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; el.classList.remove('dropping'); } });
  el.addEventListener('drop', (e) => {
    depth = 0;
    el.classList.remove('dropping');
    if (isMemoDrag(e.dataTransfer)) return;
    const list = imagesFromDrop(e.dataTransfer);
    if (!list.length) return; // 그림이 아니면 원래대로 (편집기에 글 넣기)
    e.preventDefault(); e.stopPropagation();
    saveImages(list);
  }, true);
}

// 그림 여러 장 저장 (한 장 = 메모 하나). 어느 페이지에서 왔는지는 지금 보고 있는 탭으로 적는다.
export async function saveImages(list) {
  say(list.length > 1 ? `그림 ${list.length}장 저장하는 중…` : '그림 저장하는 중…');
  const tab = await activeTab();
  const page = /^https?:/.test(tab?.url || '') ? { url: tab.url, title: tab.title || '' } : { url: '', title: '' };
  let ok = 0, err = '';
  for (const item of list) {
    try {
      const img = await ingestImage(item);
      await addMemo({ text: '', url: item.url && /^https?:/.test(item.url) && !page.url ? item.url : page.url, title: page.title || img.name, folder: view.folder, img });
      ok++;
    } catch (e2) { err = e2.message; }
  }
  say(ok ? `그림 ${ok}장을 저장했어요. 받기 버튼으로 PNG·JPG로 받을 수 있어요.${err ? ` (${list.length - ok}장은 실패)` : ''}` : err || '그림을 저장하지 못했어요.');
  return { ok, fail: list.length - ok, err };
}

// 그림 → 표 (AI). 처음 한 번은 동의를 받는다.
async function readTable(m, key) {
  const { settings } = await chrome.storage.local.get('settings');
  if (!settings?.apiKey) { say('그림 표 읽기는 설정에서 Gemini 키를 넣으면 쓸 수 있어요.'); return; }
  if (!settings?.consent?.tableImage) {
    if (!(await okConfirm('이 그림을 Gemini(구글 AI)로 보내 표로 읽을까요?\n한 번 허락하면 다음부터는 묻지 않아요.', { ok: '동의하고 계속' }))) return;
    await chrome.storage.local.set({ settings: { ...settings, consent: { ...(settings.consent || {}), tableImage: true } } });
  }
  const data = imgs.get(key) || (await loadMemoImgs([key]))[key];
  if (!data) return;
  say('그림 속 표를 읽는 중…');
  try {
    const img = await forAI(data);
    const r = await chrome.runtime.sendMessage({ type: 'TABLE_FROM_IMAGE', ...img, url: m.url, title: m.title, folder: m.folder });
    say(r?.ok ? r.reply : r?.reason || '표를 읽지 못했어요.');
  } catch { say('표를 읽지 못했어요. 잠시 뒤 다시 해 주세요.'); }
}

const render = serial(renderNow);

async function renderNow() {
  if (!box?.isConnected) return;
  if (!box.querySelector('.mm')) buildShell();
  // 고치는 중이면 다시 그리지 않는다 (끝나면 그림)
  if (view.editing && box.querySelector(`.mm-item[data-id="${view.editing}"]`)) { deferred = true; return; }
  const [memos, folders] = await Promise.all([loadMemos(), loadFolders()]);
  graph = await buildGraph(memos).catch(() => null);
  if (view.folder && !folders.some((f) => f.id === view.folder)) view.folder = '';
  const fname = Object.fromEntries(folders.map((f) => [f.id, f.name]));
  box.querySelector('.mm-n').textContent = memos.length || '';

  renderFolders(memos, folders);

  // 거르기: 검색어가 있으면 모든 폴더에서 찾는다
  const q = view.query.toLowerCase();
  let list = q
    ? memos.filter((m) => [m.name, m.text, m.title, m.url, fname[m.folder]].some((x) => String(x || '').toLowerCase().includes(q)))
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
        <button type="button" class="ok-ghost mm-selend">완료</button>
      </span>`;
    tools.querySelector('.mm-selall').onclick = () => {
      if (all) for (const m of list) view.picked.delete(m.id); else for (const m of list) view.picked.add(m.id);
      render();
    };
    tools.querySelector('.mm-selend').onclick = endSelect;
  } else tools.innerHTML = `
    <span class="ok-count">${q ? `전체에서 ${list.length}개 찾음` : `${list.length}개`}</span>
    <span class="mm-tool-btns">
      ${inFolder ? `<button type="button" class="mm-ib mm-fren" title="폴더 이름 바꾸기">${icon('edit', 15)}</button>
        <button type="button" class="mm-ib mm-fdel" title="폴더 지우기 (메모는 남아요)">${icon('trash', 15)}</button>` : ''}
      <button type="button" class="ok-ghost mm-sort" title="정렬 바꾸기">${icon('sort', 14)}${view.sort === 'new' ? '최신순' : '오래된순'}</button>
      ${list.length ? `<button type="button" class="ok-ghost mm-selmode" title="여러 개 골라서 폴더로 옮기기 · 고정 · 합치기 · 지우기 (카드를 길게 눌러도 돼요)">${icon('todo', 14)}선택</button>` : ''}
    </span>`;
  tools.querySelector('.mm-sort')?.addEventListener('click', () => { view.sort = view.sort === 'new' ? 'old' : 'new'; render(); });
  tools.querySelector('.mm-selmode')?.addEventListener('click', () => startSelect());
  box.querySelector('.mm').classList.toggle('selecting', view.selecting);
  renderDock(memos, folders);
  if (inFolder && !view.selecting) {
    tools.querySelector('.mm-fren').onclick = () => folderInput(fname[view.folder], (n) => renameFolder(view.folder, n));
    tools.querySelector('.mm-fdel').onclick = async () => {
      if (!(await okConfirm(`"${fname[view.folder]}" 폴더를 지울까요?\n안의 메모는 지우지 않고 폴더 밖으로 빼 둬요.`, { ok: '폴더 지우기', danger: true }))) return;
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
  if (q) for (const el of ul.querySelectorAll('.mm-text:not(.mm-ph), .mm-name')) markDom(el, q);
  for (const el of ul.querySelectorAll('.mm-text:not(.mm-ph)')) markRefs(el);
  if (view.flash) { const el = ul.querySelector(`.mm-item[data-id="${view.flash}"]`); view.flash = ''; if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.classList.add('zk-flash'); setTimeout(() => el.classList.remove('zk-flash'), 1200); } }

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
    b.ondragover = (e) => { if (e.dataTransfer.types.includes('ok87/memo') || e.dataTransfer.types.includes('ok87/memos')) { e.preventDefault(); b.classList.add('drop'); } };
    b.ondragleave = () => b.classList.remove('drop');
    b.ondrop = (e) => {
      e.preventDefault(); b.classList.remove('drop');
      let many = [];
      try { many = JSON.parse(e.dataTransfer.getData('ok87/memos') || '[]'); } catch { many = []; }
      if (Array.isArray(many) && many.length) { moveSelected(many, b.dataset.f); return; }
      const id = e.dataTransfer.getData('ok87/memo'); if (id) updateMemo(id, { folder: b.dataset.f });
    };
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
    return `<span class="mm-shot-w"><img class="mm-img${view.big.has(x.key) ? ' big' : ''}" data-k="${esc(x.key)}" alt="${x.fmt ? '그림' : '스크린샷'}" style="--r:${ratio}" title="눌러서 크게 보기">${x.fmt ? `<i class="mm-fmt">${esc(fmtLabel(x.fmt, x.name))}</i>` : ''}
      <button type="button" class="mm-shot-x" data-k="${esc(x.key)}" title="이 스크린샷 빼기">✕</button></span>`;
  }).join('')}</div>` : '';
  const body = m.html ? sanitize(m.html) : esc(m.text);
  return `
    <li class="mm-item${m.pinned ? ' pinned' : ''}${view.open.has(m.id) ? ' open' : ''}${view.picked.has(m.id) ? ' picked' : ''}" data-id="${m.id}" draggable="${!view.selecting}">
      ${view.selecting ? `<span class="mm-pick" aria-hidden="true">${icon('check', 12, 3)}</span>` : ''}
      ${shotHTML}
      ${m.name ? `<div class="mm-name" title="두 번 눌러서 고치기">${esc(m.name)}</div>` : ''}
      ${m.text ? `<div class="mm-text${m.html ? ' mm-rich' : ''}" title="두 번 눌러서 고치기">${body}</div>` : (shots.length ? '<div class="mm-text mm-ph">두 번 눌러서 한 줄 남기기</div>' : '')}
      <div class="mm-meta">
        ${m.pinned ? `<span class="mm-pin-on">${icon('pin', 11, 2.4)}</span>` : ''}
        <time title="${esc(fullTime(m.createdAt))}${m.updatedAt ? ` · 고침 ${esc(fullTime(m.updatedAt))}` : ''}">${when(m.createdAt)}${m.updatedAt ? ' · 고침' : ''}</time>
        ${showFolder ? `<span class="mm-ftag">${icon('folder', 11)}${esc(fname[m.folder])}</span>` : ''}
        ${host ? `<a class="mm-src" target="_blank" title="${esc(m.title || m.url)}">${mark(host, q)}</a>` : ''}
        <span class="mm-acts">
        <button type="button" class="mm-ib mm-pin${m.pinned ? ' on' : ''}" title="${m.pinned ? '고정 풀기' : '맨 위에 고정'}">${icon('pin', 15)}</button>
        <button type="button" class="mm-ib mm-link${view.linking === m.id ? ' on' : ''}" title="다른 메모·긴 글과 잇기">${icon('link', 15)}</button>
        <button type="button" class="mm-ib mm-edit" title="고치기">${icon('edit', 15)}</button>
        ${folders.length ? `<button type="button" class="mm-ib mm-mv" title="폴더 옮기기">${icon('move', 15)}</button>` : ''}
        <button type="button" class="mm-ib mm-addshot" title="스크린샷 붙이기">${icon('camera', 15)}</button>
        ${shots.length ? `<button type="button" class="mm-ib mm-dl${view.saving === m.id ? ' on' : ''}" title="그림 받기 (PNG · JPG)">${icon('downloads', 15)}</button>` : ''}
        ${m.text ? `<button type="button" class="mm-ib mm-send${view.sending === m.id ? ' on' : ''}" title="다른 기능으로 보내기 (할 일·글자 수·오답노트·번역)">${icon('send', 15)}</button>` : ''}
        <button type="button" class="mm-ib mm-del" title="지우기">${icon('trash', 15)}</button>
        </span>
      </div>
      ${view.moving === m.id ? `<div class="mm-move">${[{ id: '', name: '폴더 없음' }, ...folders].map((f) =>
        `<button type="button" class="mm-chip${(m.folder || '') === f.id ? ' on' : ''}" data-to="${f.id}">${f.id ? icon('folder', 12) : ''}${esc(f.name)}</button>`).join('')}</div>` : ''}
      ${view.saving === m.id ? `<div class="mm-move mm-saveas">
        <button type="button" class="mm-chip" data-as="png">${icon('image', 12)}PNG로 받기</button>
        <button type="button" class="mm-chip" data-as="jpeg">${icon('image', 12)}JPG로 받기</button>
        <button type="button" class="mm-chip" data-as="table" title="그림 속 표를 AI가 칸째 읽어 새 메모로">${icon('table', 12)}표로 읽기</button>
      </div>` : ''}
      ${linksHTML(m)}
      ${view.linking === m.id ? `<div class="mm-move zk-pick">
        <label class="zk-q">${icon('search', 13)}<input type="search" maxlength="40" placeholder="이을 메모·긴 글 찾기" value="${esc(view.linkQ)}"></label>
        <div class="zk-res"></div>
        <button type="button" class="mm-chip zk-mymap">${icon('mindmap', 12)}이 메모 중심 지도</button>
      </div>` : ''}
      ${view.sending === m.id ? `<div class="mm-move mm-sendto">${SEND_TO.map((x, i) =>
        `<button type="button" class="mm-chip" data-send="${x.id}" style="--i:${i}">${icon(x.id, 12)}${x.label}</button>`).join('')}</div>` : ''}
    </li>`;
}

function wireItem(li, m, folders) {
  if (!m) return;
  if (view.selecting) {
    // 고르는 중: 카드 아무 데나 누르면 고르기/풀기 (다른 동작은 막음). Shift+누르기 = 사이 것까지 한꺼번에
    li.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      if (e.shiftKey && view.lastPick && view.lastPick !== m.id) {
        const ids = [...box.querySelectorAll('.mm-list .mm-item')].map((x) => x.dataset.id);
        const a = ids.indexOf(view.lastPick), b = ids.indexOf(m.id);
        if (a >= 0 && b >= 0) {
          const on = !view.picked.has(m.id);
          for (const id of ids.slice(Math.min(a, b), Math.max(a, b) + 1)) if (on) view.picked.add(id); else view.picked.delete(id);
          view.lastPick = m.id; render(); return;
        }
      }
      toggle(view.picked, m.id);
      view.lastPick = m.id;
      render();
    }, true);
    // 고른 카드를 끌어 폴더 칩에 놓으면 고른 것 전부 옮겨짐
    li.draggable = view.picked.has(m.id);
    li.ondragstart = (e) => {
      const ids = view.picked.has(m.id) ? [...view.picked] : [m.id];
      e.dataTransfer.setData('ok87/memos', JSON.stringify(ids));
      e.dataTransfer.effectAllowed = 'move';
      const ghost = document.createElement('div');
      ghost.className = 'mm-drag-ghost';
      ghost.textContent = `메모 ${ids.length}개`;
      document.body.append(ghost);
      e.dataTransfer.setDragImage(ghost, 14, 14);
      setTimeout(() => ghost.remove(), 0);
      box.querySelector('.mm')?.classList.add('dragging-many');
    };
    li.ondragend = () => box.querySelector('.mm')?.classList.remove('dragging-many');
    return;
  }
  wireLongPress(li, m);
  const a = li.querySelector('.mm-src');
  if (a) a.href = m.url;
  // 끌기: 폴더 칩으로 옮기기 + 열려 있는 긴 글 탭 본문에 놓으면 그 자리에 들어감 (ok87/memo = 메모 id)
  li.ondragstart = (e) => {
    e.dataTransfer.setData('ok87/memo', m.id);
    // 그림 하나를 집어 끌면 그 그림만 (마인드맵 가지에 그림으로)
    const pic = e.target.closest?.('img.mm-img');
    if (pic?.dataset.k) e.dataTransfer.setData('ok87/memo-img', pic.dataset.k);
    e.dataTransfer.setData('text/plain', m.text || '');
    if (m.html) e.dataTransfer.setData('text/html', m.html);
    e.dataTransfer.effectAllowed = 'copyMove';
  };
  const text = li.querySelector('.mm-text');
  let clickT = 0;
  if (text) {
    text.onclick = (e) => {
      // 체크 칸은 바로 켜고 끄기 (고치기 화면 안 열어도)
      const ck = checkHit(e);
      if (ck) {
        if (ck.dataset.done) delete ck.dataset.done; else ck.dataset.done = '1';
        const c = text.cloneNode(true);
        for (const r of c.querySelectorAll('a.zk-ref')) r.replaceWith(`[[${r.dataset.t}]]`);
        updateMemo(m.id, { html: sanitize(c.innerHTML.replace(/<\/?mark>/g, '')) });
        return;
      }
      const ref = e.target.closest?.('.zk-ref');
      if (ref) { e.preventDefault(); const k = graph?.find(ref.dataset.t); if (k) goNote(k); else createFromRef(ref.dataset.t); return; }
      if (getSelection().toString() || text.classList.contains('mm-ph')) return;
      clearTimeout(clickT); // 두 번 누르기와 헷갈리지 않게 살짝 기다렸다가 펼치기
      clickT = setTimeout(() => { toggle(view.open, m.id); li.classList.toggle('open'); }, 220);
    };
    text.ondblclick = (e) => { e.preventDefault(); clearTimeout(clickT); getSelection().removeAllRanges(); startEdit(li, m); };
  }
  const nameEl = li.querySelector('.mm-name');
  if (nameEl) nameEl.ondblclick = (e) => { e.preventDefault(); getSelection().removeAllRanges(); startEdit(li, m); };
  for (const img of li.querySelectorAll('.mm-img')) img.onclick = () => openViewer(m, img.dataset.k);
  for (const x of li.querySelectorAll('.mm-shot-x')) x.onclick = () => { imgs.delete(x.dataset.k); x.closest('.mm-shot-w').remove(); removeShot(m.id, x.dataset.k); };
  li.querySelector('.mm-addshot').onclick = () => attachShotTo(m.id);
  li.querySelector('.mm-pin').onclick = () => updateMemo(m.id, { pinned: !m.pinned });
  li.querySelector('.mm-del').onclick = () => { for (const x of shotsOf(m)) imgs.delete(x.key); deleteMemo(m.id); };
  li.querySelector('.mm-send')?.addEventListener('click', () => { view.sending = view.sending === m.id ? '' : m.id; view.moving = ''; view.saving = ''; render(); });
  for (const b of li.querySelectorAll('[data-send]')) b.onclick = () => {
    const to = b.dataset.send;
    const t = memoText(m);
    view.sending = '';
    if (to === 'writing') {
      // 짧은 메모(표 포함) → 새 긴 글. 메모는 그대로 남는다
      const html = `${m.html ? sanitize(m.html) : textToHTML(m.text || '').replace(/^/, '<p>').replace(/$/, '</p>')}`;
      createWriting(m.name || m.title || '', html).then((d) => {
        if (!d) { say('긴 글이 가득 찼어요. 안 쓰는 글을 지우고 다시 해 주세요.'); return; }
        say('긴 글로 옮겼어요. 메모는 그대로 남아 있어요.');
        openWriting(d.id);
      });
      return;
    }
    if (to === 'todo') {
      // 여러 줄이면 줄마다 할 일 하나 (최대 8개)
      // 표가 있으면 머리줄(첫 줄)은 할 일이 아니니 뺀다
      const heads = new Set();
      if (/<table/i.test(m.html || '')) {
        const d = new DOMParser().parseFromString(m.html, 'text/html');
        for (const tb of d.querySelectorAll('table')) {
          const rows = tb.querySelectorAll('tr');
          if (rows.length > 1) heads.add([...rows[0].children].map((c) => c.textContent.replace(/\s+/g, ' ').trim()).join(' | '));
        }
      }
      const lines = t.split('\n').filter((x) => !heads.has(x.trim())).map((x) => x.replace(/^\s*(?:[•\-*☐☑✓]|\d+[.)])\s*/, '').trim()).filter(Boolean).slice(0, 8);
      sendTo('todo', { todos: lines.map((x) => ({ text: x.slice(0, 100) })) });
    } else if (to === 'wrongnote') sendTo('wrongnote', { q: t.slice(0, 500) });
    else if (to === 'dictionary') sendTo('dictionary', { text: t.replace(/\s+/g, ' ').slice(0, 450) });
    else sendTo(to, { text: t });
    render();
  };
  li.querySelector('.mm-dl')?.addEventListener('click', () => { view.saving = view.saving === m.id ? '' : m.id; view.sending = ''; view.moving = ''; render(); });
  for (const b of li.querySelectorAll('[data-as]')) b.onclick = async () => {
    const as = b.dataset.as;
    view.saving = '';
    render();
    if (as === 'table') return readTable(m, shotsOf(m)[0].key);
    const n = await downloadAll(m, as);
    say(n ? `${n}장을 ${as === 'png' ? 'PNG' : 'JPG'}로 받았어요.` : '받지 못했어요.');
  };
  li.querySelector('.mm-mv')?.addEventListener('click', () => { view.moving = view.moving === m.id ? '' : m.id; view.sending = ''; view.saving = ''; render(); });
  for (const b of li.querySelectorAll('.mm-move [data-to]')) b.onclick = () => { view.moving = ''; updateMemo(m.id, { folder: b.dataset.to }); };
  li.querySelector('.mm-edit').onclick = () => startEdit(li, m);
  li.querySelector('.mm-link').onclick = () => { view.linking = view.linking === m.id ? '' : m.id; view.linkQ = ''; view.sending = ''; view.moving = ''; view.saving = ''; render(); };
  for (const b of li.querySelectorAll('.zk-chip')) b.onclick = (e) => { e.stopPropagation(); goNote(b.dataset.k); };
  for (const b of li.querySelectorAll('.zk-new')) b.onclick = (e) => { e.stopPropagation(); createFromRef(b.dataset.t); };
  for (const b of li.querySelectorAll('.zk-x')) b.onclick = (e) => { e.stopPropagation(); removeLink(`m:${m.id}`, b.dataset.k); };
  const pick = li.querySelector('.zk-pick');
  if (pick) {
    const inp = pick.querySelector('input');
    const res = pick.querySelector('.zk-res');
    const draw = () => {
      view.linkQ = inp.value;
      const me = `m:${m.id}`;
      const near = neighborsOf(graph, me);
      const have = new Set([...near.out, ...near.back].map((x) => x.key));
      const q = inp.value.trim().toLowerCase();
      const list = [...(graph?.notes.values() || [])].filter((n) => n.key !== me && !have.has(n.key) &&
        (!q || n.title.toLowerCase().includes(q) || n.sub.toLowerCase().includes(q))).slice(0, 10);
      res.innerHTML = list.length ? list.map((n) => `<button type="button" class="mm-chip zk-add" data-k="${n.key}" title="${esc(n.sub || n.title)}">${icon(n.kind === 'w' ? 'writing' : 'memo', 12)}${esc(n.title)}</button>`).join('')
        : `<span class="zk-none">${q ? '찾는 메모가 없어요' : '이을 메모가 없어요'}</span>`;
      for (const b of res.querySelectorAll('.zk-add')) b.onclick = async () => { view.linkQ = ''; await addLink(me, b.dataset.k); };
    };
    inp.oninput = draw;
    inp.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); res.querySelector('.zk-add')?.click(); } if (e.key === 'Escape') { view.linking = ''; render(); } };
    draw();
    if (!view.linkQ) inp.focus({ preventScroll: true });
    pick.querySelector('.zk-mymap').onclick = () => openLinkMap(`m:${m.id}`);
  }
}

// ── 연결 (제텔카스텐) ──
const noteChip = (n, x = false) => `<span class="zk-c"><button type="button" class="zk-chip" data-k="${n.key}" title="${esc(n.sub || n.title)}">${icon(n.kind === 'w' ? 'writing' : 'memo', 12)}${esc(n.title)}</button>${x ? `<button type="button" class="zk-x" data-k="${n.key}" title="연결 끊기">✕</button>` : ''}</span>`;
function linksHTML(m) {
  if (!graph) return '';
  const key = `m:${m.id}`;
  const { out, back } = neighborsOf(graph, key);
  // 직접 이은 건 방향 없이 "연결", [[ ]] 로 가리킨 건 방향대로
  const linked = [...out, ...back.filter((x) => x.via === 'button')];
  const pointed = back.filter((x) => x.via === 'typed' && !out.some((o) => o.key === x.key));
  const missing = (graph.typed.get(key) || []).filter((t) => !graph.find(t));
  if (!linked.length && !pointed.length && !missing.length) return '';
  return `<div class="zk">
    ${linked.length || missing.length ? `<div class="zk-row"><span class="zk-h">${icon('link', 12)}연결</span>${linked.map((n) => noteChip(n, n.via === 'button')).join('')}${missing.map((t) => `<button type="button" class="zk-new" data-t="${esc(t)}" title="이 제목으로 새 메모 만들기">+ ${esc(t)}</button>`).join('')}</div>` : ''}
    ${pointed.length ? `<div class="zk-row"><span class="zk-h">이 메모를 가리키는 글 <i>${pointed.length}</i></span>${pointed.map((n) => noteChip(n)).join('')}</div>` : ''}
  </div>`;
}
// 글 속 [[제목]] 을 누를 수 있는 링크로 (글자 마디만 감싼다)
function markRefs(el) {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const hits = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.textContent.includes('[[')) hits.push(n);
  for (const n of hits) {
    const t = n.textContent;
    const frag = document.createDocumentFragment();
    let i = 0;
    for (const x of t.matchAll(LINK_RE)) {
      frag.append(t.slice(i, x.index));
      const a = document.createElement('a');
      const name = x[1].trim();
      a.className = `zk-ref${graph?.find(name) ? '' : ' none'}`;
      a.dataset.t = name;
      a.textContent = name;
      a.title = graph?.find(name) ? '눌러서 열기' : '아직 없는 메모예요. 누르면 만들어요';
      frag.append(a);
      i = x.index + x[0].length;
    }
    if (i) { frag.append(t.slice(i)); n.replaceWith(frag); }
  }
}
async function goNote(key) {
  if (key.startsWith('w:')) return openWriting(key.slice(2));
  const id = key.slice(2);
  view.mode !== 'short' && setMode('short');
  view.query = ''; view.folder = ''; view.limit = Math.max(view.limit, PAGE);
  const q = box.querySelector('.mm-search input'); if (q) q.value = '';
  const all = await loadMemos();
  const at = all.findIndex((x) => x.id === id);
  if (at < 0) return;
  view.limit = Math.max(view.limit, at + 1);
  view.open.add(id);
  view.flash = id;
  render();
}
async function createFromRef(t) {
  const m = await addMemo({ text: '', name: t, folder: view.folder });
  if (m) { view.flash = m.id; say(`"${t}" 메모를 만들었어요. 두 번 눌러서 내용을 쓰세요.`); }
}
async function openLinkMap(center) {
  const r = await buildLinkMap(center);
  if (r?.error) say(r.error);
}

// 그림 받기: 저장된 원본(webp·gif·avif·svg …)을 PNG 또는 JPG로 바꿔서 내려받는다
async function downloadAll(m, type) {
  const shots = shotsOf(m);
  const got = await loadMemoImgs(shots.map((x) => x.key).filter((k) => !imgs.has(k)));
  let n = 0;
  for (const [i, x] of shots.entries()) {
    const data = imgs.get(x.key) || got[x.key];
    if (data) { await downloadOne(m, x, data, type, shots.length > 1 ? ` (${i + 1})` : ''); n++; }
  }
  return n;
}
async function downloadOne(m, shot, data, type, suffix = '') {
  const d = new Date(m.createdAt);
  const p2 = (n) => String(n).padStart(2, '0');
  const base = m.name || shot.name || (m.text || '').split('\n')[0].slice(0, 30) || (shot.fmt ? 'Ok87 그림' : 'Ok87 스크린샷');
  return downloadAs(data, type, `${base} ${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${suffix}`);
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
      <button type="button" class="mv-save" data-as="png" title="이 그림을 PNG로 받기">${icon('downloads', 15)}PNG</button>
      <button type="button" class="mv-save" data-as="jpeg" title="이 그림을 JPG로 받기">${icon('downloads', 15)}JPG</button>
      <button type="button" class="mv-save mv-table" title="표로 읽기: 그림 속 표를 AI가 칸째 읽어 새 메모로">${icon('table', 15)}</button>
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
    const nEl = v.querySelector('.mv-n');
    nEl.textContent = shots.length > 1 ? `${i + 1} / ${shots.length}` : (shots[i].fmt ? '그림' : '스크린샷');
    nEl.appendChild(Object.assign(document.createElement('small'), { textContent: `${shots[i].fmt ? `원본 ${fmtLabel(shots[i].fmt, shots[i].name)} · ` : ''}${shots[i].w}×${shots[i].h}` }));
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
  for (const b of v.querySelectorAll('.mv-save[data-as]')) b.onclick = async () => {
    await downloadOne(m, shots[i], imgs.get(shots[i].key), b.dataset.as, shots.length > 1 ? ` (${i + 1})` : '');
    b.classList.add('done'); setTimeout(() => b.classList.remove('done'), 1200);
  };
  v.querySelector('.mv-table').onclick = () => { close(); readTable(m, shots[i].key); };
  show();
}

function toggle(set, id) { if (set.has(id)) set.delete(id); else set.add(id); }

// ── 여러 개 고르기: 길게 누르기 · 아래 바 (폴더로 · 고정 · 합치기 · 지우기) ──
function startSelect(firstId = '') {
  view.selecting = true; view.editing = ''; view.moving = ''; view.sending = ''; view.saving = ''; view.linking = ''; view.dockMenu = '';
  if (firstId) { view.picked.add(firstId); view.lastPick = firstId; }
  render();
}
function endSelect() {
  view.selecting = false; view.picked.clear(); view.dockMenu = ''; view.lastPick = '';
  render();
}

// 카드를 0.45초 꾹 누르면 선택 모드로 들어가며 그 카드가 골라진다 (손가락·마우스 둘 다)
function wireLongPress(li, m) {
  let t = 0, sx = 0, sy = 0;
  const cancel = () => { clearTimeout(t); t = 0; li.classList.remove('mm-pressing'); };
  li.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('button, a, input, textarea, [contenteditable="true"], .mm-move, .mm-editbox')) return;
    sx = e.clientX; sy = e.clientY;
    li.classList.add('mm-pressing');
    t = setTimeout(() => {
      t = 0; li.classList.remove('mm-pressing');
      if (getSelection().toString()) return;
      // 손을 뗄 때 생기는 눌림 한 번은 삼킨다 (안 그러면 바로 풀려 버림)
      const eat = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
      window.addEventListener('click', eat, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', eat, { capture: true }), 900);
      navigator.vibrate?.(12);
      startSelect(m.id);
    }, 450);
  });
  li.addEventListener('pointermove', (e) => { if (t && Math.hypot(e.clientX - sx, e.clientY - sy) > 6) cancel(); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave', 'dragstart']) li.addEventListener(ev, cancel);
  li.addEventListener('contextmenu', (e) => { if (e.pointerType === 'touch' || li.classList.contains('mm-pressing')) e.preventDefault(); });
}

function renderDock(memos, folders) {
  const dock = box.querySelector('.mm-dock');
  if (!dock) return;
  const ids = [...view.picked];
  const show = view.selecting && view.mode === 'short' && ids.length > 0;
  dock.classList.toggle('show', show);
  dock.setAttribute('aria-hidden', String(!show));
  if (!show) { view.dockMenu = ''; dock.classList.remove('menu'); return; }
  const picked = memos.filter((m) => view.picked.has(m.id));
  const allPinned = picked.length && picked.every((m) => m.pinned);
  const same = new Set(picked.map((m) => m.folder || ''));
  const here = same.size === 1 ? [...same][0] : null; // 고른 게 모두 같은 폴더면 그 칩에 표시
  const count = (id) => memos.filter((m) => (m.folder || '') === id).length;
  dock.classList.toggle('menu', view.dockMenu === 'folder');
  dock.innerHTML = `
    ${view.dockMenu === 'folder' ? `<div class="mm-dock-menu" role="menu">
      <p class="mm-dock-h">${icon('folder', 13)}<span><b>${ids.length}개</b>를 어디로 옮길까요?</span></p>
      <div class="mm-dock-fl">
        ${[{ id: '', name: '폴더 없음' }, ...folders].map((f, i) => `<button type="button" class="mm-dock-f${here === f.id ? ' on' : ''}" data-to="${f.id}" style="--i:${i}" role="menuitem">
          ${f.id ? icon('folder', 13) : icon('close', 12)}<span>${esc(f.name)}</span><i>${count(f.id)}</i></button>`).join('')}
        ${folders.length < 20 ? `<form class="mm-dock-new" style="--i:${folders.length + 1}">${icon('folderPlus', 13)}<input maxlength="20" placeholder="새 폴더 만들어 넣기"><button type="submit" title="만들고 옮기기">${icon('check', 13, 2.6)}</button></form>` : ''}
      </div>
    </div>` : ''}
    <div class="mm-dock-bar">
      <span class="mm-dock-n"><b>${ids.length}</b>개</span>
      <span class="mm-dock-sep"></span>
      <button type="button" class="mm-dock-b${view.dockMenu === 'folder' ? ' on' : ''}" data-a="folder" title="폴더로 옮기기">${icon('folder', 15)}<span>폴더로</span></button>
      <button type="button" class="mm-dock-b" data-a="pin" title="${allPinned ? '고정 풀기' : '맨 위에 고정'}">${icon(allPinned ? 'pinOff' : 'pin', 15)}<span>${allPinned ? '고정 풀기' : '고정'}</span></button>
      <button type="button" class="mm-dock-b" data-a="merge" title="하나의 메모로 합치기"${ids.length < 2 ? ' disabled' : ''}>${icon('list', 15)}<span>합치기</span></button>
      <button type="button" class="mm-dock-b danger" data-a="del" title="지우기">${icon('trash', 15)}</button>
    </div>`;
  dock.querySelector('[data-a="folder"]').onclick = () => { view.dockMenu = view.dockMenu === 'folder' ? '' : 'folder'; renderDock(memos, folders); };
  dock.querySelector('[data-a="pin"]').onclick = async () => {
    await pinMemos(ids, !allPinned);
    say(allPinned ? `메모 ${ids.length}개 고정을 풀었어요.` : `메모 ${ids.length}개를 맨 위에 고정했어요.`);
    endSelect();
  };
  dock.querySelector('[data-a="merge"]').onclick = () => mergeSelected(picked);
  dock.querySelector('[data-a="del"]').onclick = async () => {
    if (!(await okConfirm(`메모 ${ids.length}개를 지울까요?\n붙은 스크린샷도 같이 지워져요.`, { ok: '지우기', danger: true }))) return;
    view.picked.clear(); view.selecting = false; view.dockMenu = '';
    await deleteMemos(ids);
    say(`메모 ${ids.length}개를 지웠어요.`);
  };
  for (const b of dock.querySelectorAll('.mm-dock-f')) b.onclick = () => moveSelected(ids, b.dataset.to, folders);
  const nf = dock.querySelector('.mm-dock-new');
  if (nf) nf.onsubmit = async (e) => {
    e.preventDefault();
    const name = nf.querySelector('input').value.trim();
    if (!name) { nf.querySelector('input').focus(); return; }
    const f = await addFolder(name);
    if (!f) { say('폴더는 20개까지 만들 수 있어요.'); return; }
    moveSelected(ids, f.id, [...folders, f]);
  };
}

async function moveSelected(ids, to, folders = null) {
  const list = folders || await loadFolders();
  const name = list.find((f) => f.id === to)?.name;
  const n = await moveMemos(ids, to);
  view.picked.clear(); view.selecting = false; view.dockMenu = '';
  render();
  say(!n ? '이미 그 폴더에 있어요.' : to ? `메모 ${n}개를 "${name}" 폴더로 옮겼어요.` : `메모 ${n}개를 폴더 밖으로 뺐어요.`);
  // 옮긴 폴더 칩을 살짝 튀게
  requestAnimationFrame(() => {
    const chip = box?.querySelector(`.mm-folders .mm-chip[data-f="${to}"]`);
    if (chip) { chip.classList.remove('mm-got'); void chip.offsetWidth; chip.classList.add('mm-got'); }
  });
}

async function mergeSelected(picked) {
  const ms = [...picked].sort((a, b) => a.createdAt - b.createdAt);
  if (ms.length < 2) return;
  const parts = ms.map((m, i) => ({ m, title: i && m.name ? m.name : '' }));
  const text = parts.map(({ m, title }) => [title, m.text].filter(Boolean).join('\n')).filter(Boolean).join('\n\n');
  const rich = ms.some((m) => m.html);
  const html = rich ? parts.map(({ m, title }) => (title ? `<b>${esc(title)}</b><br>` : '') + (m.html ? sanitize(m.html) : textToHTML(m.text))).filter((x) => x).join('<br><br>') : '';
  if (text.length > 2000) { say(`합치면 ${text.length.toLocaleString()}자라 너무 길어요. (2,000자까지)`); return; }
  if (!(await okConfirm(`메모 ${ms.length}개를 하나로 합칠까요?\n가장 먼저 쓴 메모에 쓴 순서대로 모이고, 나머지는 지워져요.`, { ok: '합치기' }))) return;
  const keep = await mergeMemos(ms.map((m) => m.id), { text, html });
  view.picked.clear(); view.selecting = false; view.dockMenu = '';
  if (keep) { view.flash = keep.id; view.open.add(keep.id); say(`메모 ${ms.length}개를 하나로 합쳤어요.`); } else say('합치지 못했어요.');
  render();
}

// Esc: 폴더 고르기 닫기 → 선택 모드 끝내기
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !view.selecting || !box?.isConnected || e.isComposing) return;
  if (/^(INPUT|TEXTAREA)$/.test(e.target?.tagName) && !e.target.closest('.mm-dock')) return;
  e.preventDefault();
  if (view.dockMenu) { view.dockMenu = ''; render(); } else endSelect();
});

// 이미 있는 메모에 스크린샷 붙이기
async function attachShotTo(id) {
  const r = await chrome.runtime.sendMessage({ type: 'MEMO_SHOT_START', attachTo: id }).catch(() => null);
  say(r?.ok ? '페이지에서 고르면 이 메모에 붙어요. (화면 전체 · 페이지 전체 버튼도 있어요)' : r?.reason || '캡처를 시작하지 못했어요.');
}

// 꾸밈이 하나도 없는 글인지 (그럼 html 은 안 남김)
function plainish(html) { return !/<(b|i|u|s|ul|ol|blockquote|font|table)\b/i.test(html); }

function startEdit(li, m) {
  if (view.editing) return;
  view.editing = m.id;
  li.draggable = false;
  li.classList.add('editing');
  const old = li.querySelector('.mm-text');
  const f = document.createElement('div');
  f.className = 'mm-editbox';
  f.innerHTML = `<input class="mm-name-in mm-name-edit" maxlength="60" placeholder="제목 (선택)" aria-label="메모 제목"><div class="mm-ed-host"></div>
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
      await updateMemo(m.id, { text: ed.text(), name: f.querySelector('.mm-name-in').value, html: plainish(html) ? '' : html });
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
  const nameIn = f.querySelector('.mm-name-in');
  nameIn.value = m.name || '';
  li.querySelector('.mm-name')?.remove();
  nameIn.onkeydown = (e) => {
    if (e.isComposing) return;
    if (e.key === 'Escape') { e.preventDefault(); end(false); }
    else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); end(true); }
    else if (e.key === 'Enter') { e.preventDefault(); ed.focus(); }
  };
  ed.focus();
  f.querySelector('.mm-cancel').onclick = () => end(false);
  f.querySelector('.mm-save').onclick = () => end(true);
}

// 스크린샷 고르는 중에 패널에 포커스가 있어도 Enter(화면 전체) · P(페이지 전체) · S(스크롤 칸) · H(시메지) · Esc(취소)가 먹게
let shotAt = 0; // 고르기를 시작한 시각 (2분 지나면 무시: 페이지를 떠나 버린 경우)
if (chrome.storage.session) {
  chrome.storage.session.get('memoShot').then(({ memoShot }) => { shotAt = memoShot?.at || 0; }).catch(() => {});
  chrome.storage.onChanged.addListener((c, areaName) => { if (areaName === 'session' && c.memoShot) shotAt = c.memoShot.newValue?.at || 0; });
}
document.addEventListener('keydown', (e) => {
  if (!shotAt || Date.now() - shotAt > 120000 || e.isComposing) return;
  const typing = /^(INPUT|TEXTAREA)$/.test(e.target?.tagName) && e.target.value;
  const key = e.key === 'Escape' || e.key === 'Enter' ? e.key : (!typing && /^[psh]$/i.test(e.key) ? e.key.toLowerCase() : '');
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
        if (areaName === 'local' && (changes.memos || changes.memoFolders || changes.noteLinks || changes.writings)) render();
        if (areaName === 'local' && changes.writings) countWritings().then((n) => { const el = box?.querySelector('.mm-long-n'); if (el) el.textContent = n || ''; });
        // /긴글 → 긴 글 쪽으로 열기
        if (areaName === 'local' && changes.memoTab?.newValue) { setMode(changes.memoTab.newValue); chrome.storage.local.remove('memoTab'); }
      });
      chrome.storage.local.get('memoTab').then(({ memoTab }) => { if (memoTab) { view.mode = memoTab; setMode(memoTab); chrome.storage.local.remove('memoTab'); } });
    }
    render();
  },

  handlers: {}
};
