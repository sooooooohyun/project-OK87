// 긴 글 화면 (새 탭). 짧은 메모는 패널, 긴 글은 여기서 넓게 쓴다.
//  - 노션처럼: / 메뉴(제목·목록·체크·인용·코드·표·그림·메모), "# " "- " "1. " "[] " "> " "```" 자동 서식, 글자 고르면 서식 막대
//  - 내보내기: Word(.docx) · PDF(인쇄) · 마크다운(.md, 노션) · 텍스트 · HTML · 서식째 복사(구글 문서·노션에 붙여 넣기)
//  - 맞춤법: 크롬 기본 검사(무료, 빨간 밑줄) · AI 꼼꼼 검사(Gemini) · 바른(Bareun, 키 있을 때)
//  - AI 보완: 위 막대 버튼 또는 패널 비서에게 "이거 보완해 줘" → 바뀐 곳을 오른쪽에 보여 주고 고른 것만 적용
//  - 더 많은 서식: 콜아웃 · 토글 · 글자색 · 정렬 · 목차(옆에 뜨는 제목 목록) · 글 형식(보고서·자소서·감상문…)
//  - 보기 설정(고르기): 메뉴 막대 자동 숨김(위쪽에 마우스 → 내려옴), 목차 보기
//  - 집중 모드(고르기): 포모도로 또는 타이머로 시간 재기 + 원하면 다른 웹페이지 막기 (급하면 5분 풀기·그만하기)
import '../ui/theme.js';
import { icon } from '../ui/icons.js';
import { okConfirm, esc, matchText, markText } from '../modules/ui.js';
import { loadWritings, loadWriting, saveWriting, createWriting, deleteWriting, duplicateWriting } from '../modules/writing/store.js';
import { loadMemos, loadMemoImgs, shotsOf } from '../modules/memo/store.js';
import { toDocx, toMarkdown, toText, toHTML } from './export.js';
import { WRITING_HTML_MAX, FOCUS_PAUSE_MINUTES } from '../config/defaults.js';
import { TEMPLATES } from './templates.js';
import { ago } from '../modules/date-utils.js';
import { buildGraph, neighborsOf, buildLinkMap } from '../modules/memo/links.js';

const $ = (id) => document.getElementById(id);
const doc = $('doc');
const titleEl = $('title');
const fmt = $('fmt');
const slash = $('slash');
const menu = $('menu');
const docsEl = $('docs');
const reviewEl = $('review');

// 서식 막대·메뉴용 작은 선 아이콘 (이 화면에서만 씀, icons.js 와 같은 스타일)
const IC = {
  bold: '<path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z"/>',
  italic: '<path d="M10 5h8M6 19h8M14 5l-4 14"/>',
  underline: '<path d="M7 4.5v6a5 5 0 0 0 10 0v-6M5.5 20h13"/>',
  strike: '<path d="M4.5 12h15M16 7.5c-.5-1.8-2.1-3-4.2-3-2.4 0-4.1 1.4-4.1 3.2 0 1.2.7 2 1.8 2.6M8 16.5c.5 1.8 2.2 3 4.3 3 2.5 0 4.2-1.4 4.2-3.3 0-.7-.2-1.3-.6-1.8"/>',
  code: '<path d="m8.5 7.5-4.5 4.5 4.5 4.5M15.5 7.5l4.5 4.5-4.5 4.5"/>',
  mark: '<path d="m14.5 4.5 5 5-8.5 8.5H6v-5z"/><path d="M4 21h16"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  quote: '<path d="M5 6.5h14M9 11.5h10M9 16.5h10M5 11v6"/>',
  ol: '<path d="M10 6.5h10M10 12h10M10 17.5h10M4.5 5h1v4M4 9h2.5M4 14.5a1.2 1.2 0 0 1 2.3.4c0 .8-2.3 1.6-2.3 3h2.5"/>',
  hr: '<path d="M4 12h16"/>',
  para: '<path d="M7 5.5h10M12 5.5v13"/>',
  callout: '<rect x="3.5" y="5" width="17" height="14" rx="3"/><path d="M8 10h8M8 14h5"/>',
  toggle: '<path d="m9 6 6 6-6 6"/>',
  color: '<path d="m6 19 6-14 6 14M8.3 14h7.4"/>',
  alignL: '<path d="M4 6h16M4 10.5h10M4 15h16M4 19.5h10"/>',
  alignC: '<path d="M4 6h16M7 10.5h10M4 15h16M7 19.5h10"/>',
  alignR: '<path d="M4 6h16M10 10.5h10M4 15h16M10 19.5h10"/>',
  form: '<rect x="4.5" y="3.5" width="15" height="17" rx="2.5"/><path d="M8 8h8M8 12h8M8 16h4"/>',
  focus: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5"/>'
};
const ic = (name, size = 16) => IC[name]
  ? `<svg class="ok-svg" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[name]}</svg>`
  : icon(name, size);

let cur = null;          // 지금 글 { id, title, html }
let myTab = null;
let saveTimer = 0;
let dirty = false;
let busy = false;
let review = null;       // { label, items: [{ el, before, text, why, done }] }
let savedRange = null;   // 메뉴를 열 때 고른 글자 기억
// 설정 (모두 고를 수 있고, 기본은 가볍게: 자동 숨김·페이지 막기는 꺼 둠)
const prefs = { spell: true, autoHide: false, outline: true, focusMin: 25, focusKind: 'pomodoro', focusBlock: false };

// ───────── 시작 ─────────
init();
async function init() {
  $('b-docs').innerHTML = icon('writing', 18, 1.8);
  $('b-undo').innerHTML = icon('undo', 16);
  $('b-redo').innerHTML = icon('redo', 16);
  $('b-ai').innerHTML = `${icon('sparkle', 16)}<span>AI 보완</span>`;
  $('b-spell').innerHTML = `${icon('spell', 16)}<span>맞춤법</span>`;
  $('b-export').innerHTML = `${icon('download', 16)}<span>내보내기</span>`;
  $('b-view').innerHTML = icon('settings', 16);
  $('b-focus').innerHTML = `${ic('focus', 16)}<span>집중</span>`;
  $('peek').innerHTML = '<i></i>';
  document.execCommand('defaultParagraphSeparator', false, 'p');
  myTab = await chrome.tabs.getCurrent().catch(() => null);
  const got = await chrome.storage.local.get('writerPrefs');
  Object.assign(prefs, got.writerPrefs || {});
  doc.spellcheck = prefs.spell !== false;
  applyView();
  await openDoc(decodeURIComponent(location.hash.slice(1)));
  wire();
}

async function openDoc(id) {
  await flush();
  closeReview();
  let d = id ? await loadWriting(id) : null;
  if (!d) {
    const list = await loadWritings();
    d = list.length ? await loadWriting(list[0].id) : await createWriting('');
    if (!d) { doc.innerHTML = '<p>글을 더 만들 수 없어요. 안 쓰는 글을 지워 주세요.</p>'; return; }
    history.replaceState(null, '', `#${d.id}`);
  }
  cur = d;
  titleEl.value = d.title === '제목 없음' ? '' : d.title;
  fitTitle();
  doc.innerHTML = d.html || '<p><br></p>';
  normalize();
  setTitle();
  stat();
  hint();
  renderOutline();
  renderLinks();
  $('saved').textContent = '';
  if (!titleEl.value) titleEl.focus(); else placeCaretEnd();
  if (!docsEl.hidden) renderDocs();
}
window.addEventListener('hashchange', () => {
  const id = decodeURIComponent(location.hash.slice(1));
  if (id && id !== cur?.id) openDoc(id);
});

function setTitle() {
  const t = titleEl.value.trim() || '제목 없음';
  document.title = `${t} · 긴 글`;
  $('crumb').textContent = t;
}
function fitTitle() { titleEl.style.height = 'auto'; titleEl.style.height = `${titleEl.scrollHeight}px`; }

// ───────── 저장 ─────────
function cleanHTML() {
  const c = doc.cloneNode(true);
  for (const el of c.querySelectorAll('.rv-mark, .rv-focus, .hint, .ph-all, img.sel, .line-on, .lifted, .landed')) el.classList.remove('rv-mark', 'rv-focus', 'hint', 'ph-all', 'sel', 'line-on', 'lifted', 'landed');
  for (const el of c.querySelectorAll('[class=""]')) el.removeAttribute('class');
  for (const el of c.querySelectorAll('[class=""]')) el.removeAttribute('class');
  return c.innerHTML;
}
function queueSave() {
  dirty = true;
  $('saved').textContent = '저장 중…';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 700);
}
async function flush() {
  clearTimeout(saveTimer);
  if (!dirty || !cur) return;
  dirty = false;
  const html = cleanHTML();
  if (html.length > WRITING_HTML_MAX) { $('saved').textContent = '너무 커서 저장 못 함'; toast('글이 너무 커요. 그림을 몇 장 빼 주세요.'); return; }
  cur.title = titleEl.value.trim();
  cur.html = html;
  await saveWriting(cur);
  $('saved').textContent = '저장됨';
}
window.addEventListener('beforeunload', () => { if (dirty) flush(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });

// ───────── 본문 모양 바로잡기 ─────────
// 맨 위에 글자만 떠 있거나 div 로 들어온 줄을 문단(p)으로 바꾼다
function normalize() {
  if (!doc.firstChild || (doc.childNodes.length === 1 && doc.firstChild.nodeName === 'BR')) { doc.innerHTML = '<p><br></p>'; return; }
  for (const n of [...doc.childNodes]) {
    if (n.nodeType === 3 && n.textContent.trim()) { const p = document.createElement('p'); n.replaceWith(p); p.appendChild(n); }
    else if (n.nodeType === 1 && n.tagName === 'DIV') { const p = document.createElement('p'); p.append(...n.childNodes); n.replaceWith(p); if (!p.firstChild) p.innerHTML = '<br>'; }
  }
  // 맨 끝이 표·그림·구분선이면 뒤에 빈 줄 하나 (거기서 계속 쓸 수 있게)
  const last = doc.lastElementChild;
  if (last && /^(TABLE|HR|IMG|PRE|DETAILS)$/.test(last.tagName)) doc.appendChild(Object.assign(document.createElement('p'), { innerHTML: '<br>' }));
}
const textOf = (el) => el.textContent.replace(/ /g, ' ');
function isEmptyDoc() { return !doc.textContent.trim() && !doc.querySelector('img, table, hr, li'); }
function placeCaretEnd(el = doc.lastElementChild || doc) {
  const r = document.createRange();
  r.selectNodeContents(el);
  r.collapse(false);
  const s = getSelection(); s.removeAllRanges(); s.addRange(r);
}
function selRange() {
  const s = getSelection();
  if (!s.rangeCount) return null;
  const r = s.getRangeAt(0);
  return doc.contains(r.commonAncestorContainer) ? r : null;
}
// 글자가 있는 가장 가까운 줄 (문단·제목·목록 한 줄·표 칸)
function blockOf(node) {
  let n = node?.nodeType === 3 ? node.parentNode : node;
  while (n && n !== doc) {
    if (/^(P|H1|H2|H3|BLOCKQUOTE|PRE|LI|TD|TH|SUMMARY)$/.test(n.tagName) || n.parentNode === doc) return n;
    n = n.parentNode;
  }
  return null;
}
function textBefore(block, r) {
  const x = document.createRange();
  x.setStart(block, 0);
  x.setEnd(r.startContainer, r.startOffset);
  return x.toString();
}

// ───────── 붙여 넣기 정리 ─────────
const KEEP = { P: 'p', DIV: 'p', H1: 'h1', H2: 'h2', H3: 'h3', H4: 'h3', H5: 'h3', H6: 'h3', B: 'b', STRONG: 'b', I: 'i', EM: 'i', U: 'u', S: 's', DEL: 's', STRIKE: 's',
  CODE: 'code', PRE: 'pre', BLOCKQUOTE: 'blockquote', UL: 'ul', OL: 'ol', LI: 'li', A: 'a', BR: 'br', HR: 'hr', TABLE: 'table', THEAD: 'thead', TBODY: 'tbody',
  TR: 'tr', TH: 'th', TD: 'td', IMG: 'img', MARK: 'mark', DETAILS: 'details', SUMMARY: 'summary' };
const COLORS = ['mute', 'navy', 'sky', 'rose']; // 글자색 (CSS 에서 다크 모드 색도 같이 정함)
export function sanitize(html) {
  const src = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html').body;
  const walk = (from, to, inLi) => {
    for (const n of [...from.childNodes]) {
      if (n.nodeType === 3) { to.appendChild(document.createTextNode(n.textContent)); continue; }
      if (n.nodeType !== 1 || /^(SCRIPT|STYLE|META|LINK|TITLE|NOSCRIPT|TEMPLATE|IFRAME|OBJECT|SVG)$/.test(n.tagName)) continue;
      let tag = KEEP[n.tagName];
      // 구글 문서처럼 span 스타일로 굵게·기울임을 주는 글
      if (!tag && n.tagName === 'SPAN' && COLORS.includes(n.dataset.c)) { const sp = document.createElement('span'); sp.dataset.c = n.dataset.c; walk(n, sp, inLi); to.appendChild(sp); continue; }
      if (!tag && n.tagName === 'SPAN') {
        const st = n.getAttribute('style') || '';
        let into = to;
        const wrapIf = (cond, t) => { if (cond) { const e = document.createElement(t); into.appendChild(e); into = e; } };
        wrapIf(/font-weight:\s*(bold|[6-9]00)/.test(st), 'b');
        wrapIf(/font-style:\s*italic/.test(st), 'i');
        wrapIf(/text-decoration[^;]*underline/.test(st), 'u');
        wrapIf(/text-decoration[^;]*line-through/.test(st), 's');
        walk(n, into, inLi);
        continue;
      }
      if (!tag) { walk(n, to, inLi); continue; }
      if (tag === 'p' && inLi) { walk(n, to, inLi); continue; } // 목록 안의 문단은 풀기
      if (tag === 'b' && /font-weight:\s*normal/.test(n.getAttribute('style') || '')) { walk(n, to, inLi); continue; } // 구글 문서의 겉 <b>
      const el = document.createElement(tag);
      if (tag === 'a') { const h = n.getAttribute('href') || ''; if (/^(https?:|mailto:)/i.test(h)) el.setAttribute('href', h); else { walk(n, to, inLi); continue; } }
      if (tag === 'img') { const s = n.getAttribute('src') || ''; if (!/^(data:image\/|https?:)/.test(s)) continue; el.setAttribute('src', s); if (n.alt) el.alt = n.alt.slice(0, 100); to.appendChild(el); continue; }
      if (tag === 'ul' && n.hasAttribute('data-check')) el.setAttribute('data-check', '1');
      if (tag === 'p' && n.hasAttribute('data-callout')) el.setAttribute('data-callout', '1');
      if (['left', 'center', 'right'].includes(n.getAttribute('data-align'))) el.setAttribute('data-align', n.getAttribute('data-align'));
      if (tag === 'details' && n.hasAttribute('open')) el.setAttribute('open', '');
      if (tag === 'li' && n.getAttribute('data-done') === '1') el.setAttribute('data-done', '1');
      if (tag === 'td' || tag === 'th') for (const a of ['colspan', 'rowspan']) { const v = Math.min(20, parseInt(n.getAttribute(a), 10) || 1); if (v > 1) el.setAttribute(a, String(v)); }
      walk(n, el, inLi || tag === 'li');
      to.appendChild(el);
    }
  };
  const out = document.createElement('div');
  walk(src, out, false);
  return out.innerHTML;
}
const plainToHTML = (t) => String(t).split(/\r?\n/).map((l) => `<p>${esc(l) || '<br>'}</p>`).join('');

// ───────── 그림 ─────────
async function fileToImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, 1600 / img.naturalWidth);
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL(file.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.88);
  } finally { URL.revokeObjectURL(url); }
}
async function insertImages(files) {
  const list = [...files].filter((f) => f.type.startsWith('image/')).slice(0, 10);
  for (const f of list) {
    try { document.execCommand('insertHTML', false, `<img src="${await fileToImage(f)}" alt="">`); } catch { toast('그림을 읽지 못했어요.'); }
  }
  normalize();
}

// ───────── 블록 바꾸기 (/ 메뉴 · 자동 서식 · 서식 막대가 같이 씀) ─────────
// 크롬의 formatBlock·insertList 는 빈 줄에서 안 되거나 문단 안에 목록을 넣어 버려서, 줄 모양은 직접 바꾼다.
const topOf = (n) => { while (n && n.parentNode !== doc) n = n.parentNode; return n; };
function caretOffset(el) {
  const r = selRange();
  if (!r || !el.contains(r.startContainer)) return 0;
  return textBefore(el, r).length;
}
function setCaret(el, off) {
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let n, left = off;
  const r = document.createRange();
  while ((n = w.nextNode())) {
    if (left <= n.length) { r.setStart(n, left); r.collapse(true); getSelection().removeAllRanges(); getSelection().addRange(r); return; }
    left -= n.length;
  }
  r.selectNodeContents(el); r.collapse(!el.textContent); // 빈 줄이면 맨 앞(<br> 앞)에 둔다
  getSelection().removeAllRanges(); getSelection().addRange(r);
}
const make = (tag, from) => {
  const el = document.createElement(tag);
  if (from) for (const c of [...from.childNodes]) if (!(c.nodeType === 1 && /^(UL|OL)$/.test(c.tagName))) el.appendChild(c);
  if (!el.firstChild) el.innerHTML = '<br>';
  return el;
};
// 목록 한 줄(li)을 목록 밖으로 꺼내 el 로 바꾼다 (목록이 둘로 나뉨)
function liOut(li, el) {
  const list = li.parentNode;
  const after = [...list.children].slice([...list.children].indexOf(li) + 1);
  const anchor = list.parentNode.tagName === 'LI' ? topOf(list) : list;
  anchor.after(el);
  if (after.length) { const rest = list.cloneNode(false); rest.append(...after); el.after(rest); }
  const nested = [...li.querySelectorAll(':scope > ul, :scope > ol')];
  if (nested.length) el.after(...nested);
  li.remove();
  if (!list.children.length) list.remove();
}
// 이웃한 같은 모양 목록은 하나로 합친다
function mergeLists(list) {
  const same = (a, b) => a && b && a.tagName === b.tagName && a.hasAttribute('data-check') === b.hasAttribute('data-check');
  const prev = list.previousElementSibling;
  if (same(prev, list)) { prev.append(...list.children); list.remove(); list = prev; }
  const next = list.nextElementSibling;
  if (same(list, next)) { list.append(...next.children); next.remove(); }
}
function setLine(kind) {
  const r = selRange();
  const b = r && blockOf(r.startContainer);
  if (!b || /^(TD|TH)$/.test(b.tagName)) return;
  const off = caretOffset(b);
  const isList = /^(ul|ol|check)$/.test(kind);
  const li = b.tagName === 'LI' ? b : null;
  let target;
  if (!isList) {
    const tag = b.tagName.toLowerCase() === kind ? 'p' : kind; // 같은 걸 다시 고르면 본문으로
    target = make(tag, b);
    if (li) liOut(li, target); else b.replaceWith(target);
  } else {
    const tag = kind === 'ol' ? 'ol' : 'ul';
    const list = li?.parentNode;
    const sameKind = list && list.tagName.toLowerCase() === tag && list.hasAttribute('data-check') === (kind === 'check');
    if (li && sameKind) { target = make('p', li); liOut(li, target); } // 다시 누르면 목록 풀기
    else if (li) {
      // 목록 모양만 바꾸기 (그 목록 전체)
      const nl = document.createElement(tag);
      if (kind === 'check') nl.setAttribute('data-check', '1');
      nl.append(...list.children);
      list.replaceWith(nl);
      mergeLists(nl);
      target = li;
    } else {
      const nl = document.createElement(tag);
      if (kind === 'check') nl.setAttribute('data-check', '1');
      target = make('li', b);
      nl.appendChild(target);
      b.replaceWith(nl);
      mergeLists(nl);
    }
  }
  setCaret(target, off);
}
// 표·구분선처럼 줄 단위로 넣는 것: 빈 줄이면 그 자리에, 아니면 다음 줄에
function insertBlocks(html, caretTo = 'end') {
  const r = selRange();
  const t = document.createElement('template');
  t.innerHTML = html;
  const nodes = [...t.content.childNodes];
  if (!nodes.length) return;
  const here = r ? topOf(r.startContainer) : null;
  const empty = here && here.tagName === 'P' && !here.textContent && !here.querySelector('img');
  if (!here) doc.append(...nodes);
  else if (empty) here.replaceWith(...nodes);
  else here.after(...nodes);
  const last = nodes[nodes.length - 1];
  if (caretTo === 'summary') { const sm = nodes.find((n) => n.tagName === 'DETAILS')?.querySelector('summary'); if (sm) return setCaret(sm, 0); }
  if (caretTo === 'first-cell') { const c = nodes.find((n) => n.tagName === 'TABLE')?.querySelector('th, td'); if (c) return setCaret(c, 0); }
  if (last.nodeType === 1 && /^(TABLE|HR|IMG|PRE|DETAILS)$/.test(last.tagName) && !last.nextElementSibling) { const p = make('p'); last.after(p); if (caretTo === 'end') setCaret(p, 0); }
  if (caretTo === 'summary') return;
  if (last.nodeType === 1 && /^(TABLE|HR|IMG|PRE|DETAILS)$/.test(last.tagName)) return;
  else setCaret(last.nodeType === 1 ? last : last.parentNode, Infinity);
}
const hasBlocks = (html) => /<(p|h[1-6]|ul|ol|li|table|blockquote|pre|hr|div)\b/i.test(html);
function insertSmart(html) {
  if (hasBlocks(html)) insertBlocks(html); else document.execCommand('insertHTML', false, html);
}

function applyBlock(kind) {
  doc.focus();
  if (savedRange && !selRange()) { getSelection().removeAllRanges(); getSelection().addRange(savedRange); }
  switch (kind) {
    case 'p': case 'h1': case 'h2': case 'h3': case 'blockquote': case 'pre':
    case 'ul': case 'ol': case 'check': setLine(kind); break;
    case 'hr': insertBlocks('<hr>'); break;
    case 'table': openGrid(); return;
    case 'callout': {
      const r = selRange();
      const b = r && blockOf(r.startContainer);
      if (b && b.tagName === 'P' && b.parentNode === doc) { if (b.hasAttribute('data-callout')) b.removeAttribute('data-callout'); else b.setAttribute('data-callout', '1'); }
      else insertBlocks('<p data-callout="1"><br></p>');
      break;
    }
    case 'toggle': insertBlocks('<details open><summary><br></summary><p><br></p></details>', 'summary'); break;
    case 'image': $('file').click(); return;
    case 'form': openTemplates(); return;
    case 'memo': openMemoPicker(); return;
    default: break;
  }
  normalize();
  queueSave();
  hint();
}

// ───────── / 메뉴 ─────────
const SLASH = [
  { k: 'p', ic: 'para', t: '본문', s: '그냥 글', w: '본문 글 텍스트 문단 text p paragraph' },
  { k: 'h1', ic: 'H1', t: '제목 1', s: '큰 제목 · # 띄우기', w: '제목1 큰제목 대제목 h1 heading1 title #' },
  { k: 'h2', ic: 'H2', t: '제목 2', s: '중간 제목 · ## 띄우기', w: '제목2 중간제목 중제목 h2 heading2 ##' },
  { k: 'h3', ic: 'H3', t: '제목 3', s: '작은 제목 · ### 띄우기', w: '제목3 작은제목 소제목 h3 heading3 ###' },
  { k: 'ul', ic: 'list', t: '글머리 목록', s: '- 띄우기', w: '목록 글머리 점 리스트 bullet list ul -' },
  { k: 'ol', ic: 'ol', t: '번호 목록', s: '1. 띄우기', w: '번호 숫자 순서 numbered number ol 1.' },
  { k: 'check', ic: 'todo', t: '체크 목록', s: '[] 띄우기', w: '체크 할일 투두 체크박스 todo check checkbox []' },
  { k: 'blockquote', ic: 'quote', t: '인용', s: '> 띄우기', w: '인용 인용문 quote blockquote >' },
  { k: 'pre', ic: 'code', t: '코드', s: '``` 띄우기', w: '코드 코드블록 code pre ```' },
  { k: 'table', ic: 'table', t: '표', s: '3 × 3 · 클릭하면 크기 고르기', w: '표 테이블 table grid tb' },
  { k: 'hr', ic: 'hr', t: '구분선', s: '--- 엔터', w: '구분선 줄 가로줄 선 divider line hr ---' },
  { k: 'image', ic: 'image', t: '그림', s: '파일 고르기 · 붙여 넣기 · 끌어다 놓기', w: '그림 사진 이미지 image img picture photo' },
  { k: 'callout', ic: 'callout', t: '콜아웃', s: '눈에 띄는 안내 상자', w: '콜아웃 상자 강조 박스 안내 callout box' },
  { k: 'toggle', ic: 'toggle', t: '토글', s: '눌러서 펼치는 접는 글', w: '토글 접기 펼치기 toggle details' },
  { k: 'form', ic: 'form', t: '글 형식', s: '보고서 · 자기소개서 · 감상문 · 회의록', w: '형식 템플릿 양식 서식 보고서 자기소개서 감상문 회의록 template form' },
  { k: 'memo', ic: 'memo', t: '메모 가져오기', s: '짧은 메모를 이 글에 넣기', w: '메모 가져오기 불러오기 memo note' }
];
let slashAt = null; // { node, offset } "/" 바로 뒤 위치
let slashSel = 0;
let slashList = [];
let lastSlashQ = '';
let slashImeEnter = false; // 한글 조합 중에 Enter → 조합이 끝나면 고르기
let slashSwallowEnter = 0; // 그 직후 따라오는 Enter 한 번은 삼킨다 (줄바꿈 방지)
const iconCell = (x) => (IC[x] || /^(list|todo|table|image|memo)$/.test(x) ? ic(x, 16) : `<b>${x}</b>`);

function openSlash(r) {
  slashAt = { node: r.startContainer, offset: r.startOffset };
  slashSel = 0;
  lastSlashQ = '';
  renderSlash('');
  const rect = caretRect(r);
  place(slash, rect.left - 8, rect.bottom + 6, rect.top - 6);
}
function slashQuery() {
  const r = selRange();
  if (!slashAt || !r || !r.collapsed) return null;
  try {
    const x = document.createRange();
    x.setStart(slashAt.node, slashAt.offset - 1);
    x.setEnd(r.startContainer, r.startOffset);
    const s = x.toString();
    return s.startsWith('/') ? s.slice(1) : null;
  } catch { return null; }
}
// 검색: 이름(한글·초성·치는 중인 글자) + 별칭(영어 등). 이름이 맞으면 더 앞에.
function searchSlash(q) {
  if (!q.trim()) return SLASH.map((x) => ({ x, tr: [] }));
  const out = [];
  SLASH.forEach((x, i) => {
    let best = null;
    const tm = matchText(q, x.t);
    if (tm) best = { x, i, score: tm.score + 15, tr: tm.ranges };
    for (const al of x.w.split(/\s+/)) {
      const am = matchText(q, al);
      if (am && (!best || am.score > best.score)) best = { x, i, score: am.score, tr: [], al, ar: am.ranges };
    }
    if (best) out.push(best);
  });
  return out.sort((m, n) => n.score - m.score || m.i - n.i);
}
function renderSlash(q) {
  slashList = searchSlash(q);
  slashSel = Math.min(slashSel, Math.max(0, slashList.length - 1));
  const head = q.trim() && slashList.length ? `<h6>블록 넣기<span><kbd>Enter</kbd> 넣기</span></h6>` : '<h6>블록 넣기</h6>';
  slash.innerHTML = head + (slashList.length
    ? slashList.map((m, i) => `<button type="button" class="mi${i === slashSel ? ' on' : ''}" data-i="${i}" role="option" aria-selected="${i === slashSel}"><span class="ic">${iconCell(m.x.ic)}</span><span class="tx"><span class="t">${markText(m.x.t, m.tr)}</span><small>${esc(m.x.s)}</small></span>${m.al ? `<span class="al">${markText(m.al, m.ar)}</span>` : ''}</button>`).join('')
    : `<div class="sl-empty"><b>결과 없음</b><small>Enter 를 누르면 그냥 글로 남아요</small></div>`);
  slash.hidden = false;
  slash.querySelector('.mi.on')?.scrollIntoView({ block: 'nearest' });
}
function closeSlash() { slash.hidden = true; slashAt = null; }
function pickSlash(i, byKey = false) {
  const item = slashList[i]?.x;
  const r = selRange();
  if (!item || !slashAt || !r) return closeSlash();
  // "/검색어" 지우고 블록 적용
  const x = document.createRange();
  x.setStart(slashAt.node, Math.max(0, slashAt.offset - 1));
  x.setEnd(r.startContainer, r.startOffset);
  getSelection().removeAllRanges(); getSelection().addRange(x);
  document.execCommand('delete');
  closeSlash();
  // 키보드(Enter·Tab)로 고른 표는 크기 고르기 없이 바로 3 × 3
  if (item.k === 'table' && byKey) { insertTable(3, 3); hint(); return; }
  applyBlock(item.k);
}
slash.addEventListener('mousedown', (e) => e.preventDefault());
slash.addEventListener('click', (e) => { const b = e.target.closest('.mi'); if (b) pickSlash(Number(b.dataset.i)); });

// ───────── 서식 막대 (글자를 고르면) ─────────
const FMT = [
  { c: 'bold', ic: 'bold', t: '굵게 (Ctrl+B)' }, { c: 'italic', ic: 'italic', t: '기울임 (Ctrl+I)' }, { c: 'underline', ic: 'underline', t: '밑줄 (Ctrl+U)' },
  { c: 'strikeThrough', ic: 'strike', t: '취소선' }, { c: 'mark', ic: 'mark', t: '형광 표시' }, { c: 'code', ic: 'code', t: '코드' }, { c: 'link', ic: 'link', t: '링크 (Ctrl+K)' },
  { c: 'color', ic: 'color', t: '글자색' }, { c: 'align', ic: 'alignL', t: '정렬 (왼쪽 · 가운데 · 오른쪽)' },
  { sep: true }, { c: 'h1', label: 'H1', t: '제목 1' }, { c: 'h2', label: 'H2', t: '제목 2' }, { c: 'h3', label: 'H3', t: '제목 3' },
  { sep: true }, { c: 'ai', ic: 'sparkle', t: '고른 부분 AI 보완' }
];
fmt.innerHTML = FMT.map((b) => (b.sep ? '<i class="sep"></i>' : `<button type="button" class="fb" data-c="${b.c}" title="${b.t}">${b.label ? b.label : ic(b.ic, 16)}</button>`)).join('');
fmt.addEventListener('mousedown', (e) => e.preventDefault());
fmt.addEventListener('click', (e) => {
  const b = e.target.closest('.fb');
  if (!b) return;
  const c = b.dataset.c;
  if (['bold', 'italic', 'underline', 'strikeThrough'].includes(c)) document.execCommand(c);
  else if (c === 'mark' || c === 'code') wrapInline(c);
  else if (c === 'link') openLink();
  else if (c === 'color') { openColors(b.getBoundingClientRect()); return; }
  else if (c === 'align') { cycleAlign(); }
  else if (/^h[1-3]$/.test(c)) applyBlock(c);
  else if (c === 'ai') { savedRange = selRange()?.cloneRange() || null; openAIMenu(b.getBoundingClientRect()); return; }
  queueSave();
  updateFmt();
});
function wrapInline(tag) {
  const r = selRange();
  if (!r || r.collapsed) return;
  const inside = (r.commonAncestorContainer.nodeType === 3 ? r.commonAncestorContainer.parentNode : r.commonAncestorContainer).closest(tag);
  if (inside && doc.contains(inside)) { inside.replaceWith(...inside.childNodes); return; }
  document.execCommand('insertHTML', false, `<${tag}>${esc(r.toString())}</${tag}>`);
}
function updateFmt() {
  const r = selRange();
  if (!r || r.collapsed || !r.toString().trim() || busy) { fmt.hidden = true; return; }
  const block = blockOf(r.startContainer);
  const anc = r.commonAncestorContainer.nodeType === 3 ? r.commonAncestorContainer.parentNode : r.commonAncestorContainer;
  for (const b of fmt.querySelectorAll('.fb')) {
    const c = b.dataset.c;
    let on = false;
    if (['bold', 'italic', 'underline', 'strikeThrough'].includes(c)) on = document.queryCommandState(c);
    else if (c === 'mark' || c === 'code') on = Boolean(anc.closest(c));
    else if (c === 'link') on = Boolean(anc.closest('a'));
    else if (/^h[1-3]$/.test(c)) on = block?.tagName?.toLowerCase() === c;
    b.classList.toggle('on', on);
  }
  const wasHidden = fmt.hidden;
  fmt.hidden = false;
  const rect = r.getBoundingClientRect();
  const w = fmt.offsetWidth;
  fmt.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, rect.left + rect.width / 2 - w / 2))}px`;
  fmt.style.top = `${rect.top - fmt.offsetHeight - 8 < 60 ? rect.bottom + 8 : rect.top - fmt.offsetHeight - 8}px`;
  if (wasHidden) { fmt.style.animation = 'none'; void fmt.offsetWidth; fmt.style.animation = ''; }
}

// ───────── 링크 ─────────
function openLink() {
  const r = selRange();
  if (!r) return;
  savedRange = r.cloneRange();
  const anc = (r.commonAncestorContainer.nodeType === 3 ? r.commonAncestorContainer.parentNode : r.commonAncestorContainer).closest('a');
  const rect = r.getBoundingClientRect();
  openMenu(`<div class="pop-field"><input id="m-url" placeholder="https://" value="${esc(anc?.getAttribute('href') || '')}"><button type="button" class="go" id="m-url-ok">넣기</button></div>
    ${anc ? '<button type="button" class="mi" id="m-unlink"><span class="tx">링크 빼기</span></button>' : ''}`, rect.left, rect.bottom + 8);
  const input = $('m-url');
  input.focus();
  const ok = () => {
    let url = input.value.trim();
    if (url && !/^(https?:|mailto:)/i.test(url)) url = `https://${url}`;
    closeMenu(true);
    if (url) document.execCommand('createLink', false, url);
    queueSave();
  };
  $('m-url-ok').onclick = ok;
  input.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); ok(); } };
  const un = $('m-unlink');
  if (un) un.onclick = () => { closeMenu(true); document.execCommand('unlink'); queueSave(); };
}

// ───────── 떠 있는 메뉴 공통 ─────────
function place(el, x, y, topIfFlip) {
  el.hidden = false;
  const w = el.offsetWidth, h = el.offsetHeight;
  el.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, x))}px`;
  el.style.top = `${y + h > innerHeight - 8 && topIfFlip != null ? Math.max(8, topIfFlip - h) : Math.max(8, Math.min(innerHeight - h - 8, y))}px`;
}
function caretRect(r) {
  const rects = r.getClientRects();
  if (rects.length) return rects[rects.length - 1];
  const b = blockOf(r.startContainer);
  return (b || doc).getBoundingClientRect();
}
let menuFor = '';
function openMenu(html, x, y, cls = '', owner = '') {
  menu.className = `pop ${cls}`;
  menu.innerHTML = html;
  menuFor = owner;
  place(menu, x, y);
  for (const id of ['b-ai', 'b-spell', 'b-export', 'b-focus', 'b-view']) $(id).classList.toggle('on', id === owner);
}
function closeMenu(restore = false) {
  menu.hidden = true;
  menuFor = '';
  for (const id of ['b-ai', 'b-spell', 'b-export', 'b-focus', 'b-view']) $(id).classList.remove('on');
  if (restore && savedRange) { doc.focus(); getSelection().removeAllRanges(); getSelection().addRange(savedRange); }
}
function menuAt(btn, html, cls) {
  if (menuFor === btn.id) { closeMenu(); return false; }
  const r = btn.getBoundingClientRect();
  openMenu(html, r.right - 300, r.bottom + 6, cls, btn.id);
  place(menu, r.right - menu.offsetWidth, r.bottom + 6);
  return true;
}

// ───────── 내보내기 ─────────
const EXPORTS = [
  { k: 'docx', ic: 'W', t: 'Word (.docx)', s: '서식·표·그림 그대로 · 한글·구글 문서 OK' },
  { k: 'pdf', ic: 'PDF', t: 'PDF', s: '인쇄 창에서 "PDF로 저장"' },
  { k: 'md', ic: 'MD', t: '마크다운 (.md)', s: '노션에 끌어다 놓으면 제목·목록·체크가 그대로' },
  { k: 'txt', ic: 'TXT', t: '텍스트 (.txt)', s: '글자만' },
  { k: 'html', ic: '</>', t: 'HTML (.html)', s: '브라우저에서 바로 열리는 한 파일' }
];
function openExport() {
  if (!menuAt($('b-export'), `<h6>내보내기</h6>${EXPORTS.map((x) => `<button type="button" class="mi" data-k="${x.k}"><span class="ic">${esc(x.ic)}</span><span class="tx">${x.t}<small>${x.s}</small></span></button>`).join('')}
    <hr><button type="button" class="mi" data-k="copy"><span class="ic">${icon('copy', 15)}</span><span class="tx">서식째 복사<small>구글 문서·노션에 바로 붙여 넣기</small></span></button>`)) return;
  menu.onclick = async (e) => {
    const b = e.target.closest('.mi');
    if (!b) return;
    closeMenu();
    await doExport(b.dataset.k);
  };
}
const fileName = () => (titleEl.value.trim() || '제목 없음').replace(/[\\/:*?"<>|\n\r]+/g, ' ').slice(0, 80).trim();
function download(blob, ext, name = fileName()) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${name}.${ext}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
function exportRoot() {
  const d = document.createElement('div');
  d.innerHTML = cleanHTML();
  // 끝의 빈 줄은 뺀다
  while (d.lastElementChild && d.lastElementChild.tagName === 'P' && !d.lastElementChild.textContent.trim() && !d.lastElementChild.querySelector('img')) d.lastElementChild.remove();
  return d;
}
async function doExport(k) {
  await flush();
  const title = titleEl.value.trim();
  const root = exportRoot();
  try {
    if (k === 'docx') { toast('Word 파일 만드는 중…'); download(await toDocx(root, title), 'docx'); toast('Word 파일로 받았어요.'); }
    else if (k === 'md') { download(new Blob([toMarkdown(root, title)], { type: 'text/markdown;charset=utf-8' }), 'md'); toast(root.querySelector('img[src^="data:"]') ? '마크다운으로 받았어요. 붙인 그림은 빠져요.' : '마크다운으로 받았어요.'); }
    else if (k === 'txt') { download(new Blob([toText(root, title)], { type: 'text/plain;charset=utf-8' }), 'txt'); toast('텍스트로 받았어요.'); }
    else if (k === 'html') { download(new Blob([toHTML(root, title)], { type: 'text/html;charset=utf-8' }), 'html'); toast('HTML로 받았어요.'); }
    else if (k === 'pdf') { closeReview(); fmt.hidden = true; setTimeout(() => window.print(), 60); }
    else if (k === 'copy') {
      const html = `${title ? `<h1>${esc(title)}</h1>` : ''}${root.innerHTML}`;
      await navigator.clipboard.write([new ClipboardItem({
        'text/html': new Blob([html], { type: 'text/html' }),
        'text/plain': new Blob([toText(root, title)], { type: 'text/plain' })
      })]);
      toast('서식째 복사했어요. 구글 문서·노션에 붙여 넣으세요.');
    }
  } catch (err) {
    console.warn('[Ok87] 내보내기 실패:', err);
    toast('내보내지 못했어요. 다시 해 주세요.');
  }
}

// ───────── 맞춤법 메뉴 ─────────
async function openSpell() {
  const { bareunKey = '' } = await chrome.storage.local.get('bareunKey');
  const html = `<h6>맞춤법</h6>
    <button type="button" class="mi" data-k="chrome"><span class="ic">${icon('spell', 15)}</span><span class="tx">크롬 기본 검사<small>틀린 낱말에 빨간 밑줄 · 무료 · 오른쪽 클릭으로 고치기</small></span><i class="sw${prefs.spell !== false ? ' on' : ''}"></i></button>
    <button type="button" class="mi" data-k="ai"><span class="ic">${icon('sparkle', 15)}</span><span class="tx">AI로 꼼꼼히 검사<small>띄어쓰기·문법까지 · Gemini 키 사용</small></span></button>
    ${bareunKey
      ? `<button type="button" class="mi" data-k="bareun"><span class="ic">바</span><span class="tx">바른 맞춤법 검사<small>한국어 전용 · 무료 키 한 달 2만 어절</small></span></button>
         <button type="button" class="mi" data-k="bareun-off"><span class="tx"><small>바른 키 지우기 (${esc(bareunKey.slice(0, 5))}…)</small></span></button>`
      : `<hr><p class="note">바른(bareun.ai) 무료 키를 넣으면 AI 없이 한국어 맞춤법을 볼 수 있어요. 한 달 2만 어절까지 무료.</p>
         <div class="pop-field"><input id="m-bareun" type="password" placeholder="바른 API 키 (koba-…)" autocomplete="off"><button type="button" class="go" id="m-bareun-ok">저장</button></div>`}
    <hr><p class="note">한국어 밑줄이 안 보이면 크롬 설정 › 언어 › 맞춤법 검사에서 한국어를 켜 주세요.</p>`;
  if (!menuAt($('b-spell'), html)) return;
  menu.onclick = async (e) => {
    const b = e.target.closest('.mi');
    if (!b) return;
    const k = b.dataset.k;
    if (k === 'chrome') {
      prefs.spell = !(prefs.spell !== false);
      doc.spellcheck = prefs.spell;
      b.querySelector('.sw').classList.toggle('on', prefs.spell);
      await chrome.storage.local.set({ writerPrefs: prefs });
      // 밑줄을 다시 그리게 한 번 눌렀다 뗀다
      doc.blur(); doc.focus();
      return;
    }
    closeMenu();
    if (k === 'ai') runAI('spell', '');
    else if (k === 'bareun') runAI('bareun', '');
    else if (k === 'bareun-off') { await chrome.storage.local.remove('bareunKey'); toast('바른 키를 지웠어요.'); }
  };
  const ok = $('m-bareun-ok');
  if (ok) {
    const input = $('m-bareun');
    const save = async () => {
      const v = input.value.trim();
      if (!v) return;
      await chrome.storage.local.set({ bareunKey: v.slice(0, 200) });
      closeMenu();
      toast('바른 키를 저장했어요. 맞춤법 메뉴에서 바로 검사할 수 있어요.');
    };
    ok.onclick = save;
    input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } };
  }
}

// ───────── AI 보완 메뉴 ─────────
const QUICK = ['자연스럽게 다듬어 줘', '더 짧고 간결하게', '더 격식 있게', '문단 흐름 매끄럽게', '설득력 있게 보완해 줘'];
function openAIMenu(anchorRect) {
  const r = savedRange && !savedRange.collapsed && savedRange.toString().trim() ? savedRange : null;
  const html = `<h6>${r ? '고른 부분 AI 보완' : 'AI 보완 · 글 전체'}</h6>
    <div class="pop-field"><input id="m-ask" placeholder="어떻게 고칠까요? (비우면 전체적으로 다듬기)" maxlength="300"><button type="button" class="go" id="m-ask-ok">고치기</button></div>
    <div class="chips">${QUICK.map((q) => `<button type="button" class="chip2">${q}</button>`).join('')}</div>
    <p class="note">바뀐 곳을 오른쪽에 보여 드려요. 고른 것만 적용돼요.${r ? '' : ' 일부만 고치려면 글을 먼저 골라 주세요.'}</p>`;
  if (anchorRect) { openMenu(html, anchorRect.left - 150, anchorRect.bottom + 8, 'ai'); }
  else if (!menuAt($('b-ai'), html, 'ai')) return;
  const input = $('m-ask');
  input.focus();
  const go = (text) => { closeMenu(); runAI('revise', text, r); };
  $('m-ask-ok').onclick = () => go(input.value.trim());
  input.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); go(input.value.trim()); } };
  for (const c of menu.querySelectorAll('.chip2')) c.onclick = () => go(c.textContent);
}

// ───────── AI 실행 + 검토 ─────────
// 고칠 문단 모으기 (고른 부분이 있으면 그 문단만)
function collectBlocks(range) {
  const all = [...doc.querySelectorAll('p, h1, h2, h3, blockquote, li, td, th, summary')]
    .filter((el) => !(el.tagName === 'LI' && el.querySelector('ul, ol')) && !el.closest('pre') && !(el.tagName === 'P' && el.closest('li, td, th, blockquote')))
    .filter((el) => textOf(el).trim());
  if (!range || range.collapsed) return all;
  return all.filter((el) => range.intersectsNode(el));
}
function setBusy(on, label = '') {
  busy = on;
  $('busy').hidden = !on;
  for (const id of ['b-ai', 'b-spell']) $(id).disabled = on;
  if (on) { $('saved').textContent = label; fmt.hidden = true; } else if ($('saved').textContent === label || /읽는 중/.test($('saved').textContent)) $('saved').textContent = '';
}
async function runAI(mode, instruction, range = null) {
  if (busy) return { ok: false, reason: '이미 고치는 중이에요.' };
  await flush();
  const els = collectBlocks(range);
  if (!els.length) { toast('고칠 글이 없어요.'); return { ok: false, reason: '글이 비어 있어요.' }; }
  const blocks = els.map((el, i) => ({ i, text: textOf(el).replace(/\s+/g, ' ').trim() }));
  const label = mode === 'spell' ? 'AI 맞춤법' : mode === 'bareun' ? '바른 맞춤법' : 'AI 보완';
  setBusy(true, mode === 'revise' ? 'AI가 글을 읽는 중…' : '맞춤법 보는 중…');
  let r;
  try {
    if (mode === 'bareun') {
      const { bareunKey = '' } = await chrome.storage.local.get('bareunKey');
      r = await chrome.runtime.sendMessage({ type: 'WRITER_BAREUN', key: bareunKey, blocks });
    } else {
      r = await chrome.runtime.sendMessage({ type: 'WRITER_AI', mode, instruction, blocks });
    }
  } catch { r = { ok: false, reason: '확장 프로그램과 연결이 끊겼어요. 이 탭을 새로고침해 주세요.' }; }
  setBusy(false);
  if (!r?.ok) { toast(r?.reason || '고치지 못했어요.'); return { ok: false, reason: r?.reason || '실패' }; }
  if (!r.edits.length) {
    toast(mode === 'revise' ? '고칠 곳을 찾지 못했어요. 더 구체적으로 말해 주세요.' : '틀린 곳이 없어요.');
    return { ok: true, count: 0, summary: r.summary || '' };
  }
  openReview(label, r, els);
  return { ok: true, count: r.edits.length, summary: r.summary || '', cut: r.cut };
}

// 낱말 단위 비교 (지운 것 / 넣은 것)
function diff(a, b) {
  const A = a.split(/(\s+)/).filter(Boolean), B = b.split(/(\s+)/).filter(Boolean);
  if (A.length * B.length > 250000) return [{ t: '-', s: a }, { t: '+', s: b }];
  const n = A.length, m = B.length;
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = [];
  const push = (t, s) => { const last = out[out.length - 1]; if (last && last.t === t) last.s += s; else out.push({ t, s }); };
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) { push('=', A[i]); i++; j++; }
    else if (L[i + 1][j] >= L[i][j + 1]) push('-', A[i++]);
    else push('+', B[j++]);
  }
  while (i < n) push('-', A[i++]);
  while (j < m) push('+', B[j++]);
  return out;
}
const diffHTML = (a, b) => diff(a, b).map((x) => (x.t === '=' ? esc(x.s) : x.t === '-' ? (x.s.trim() ? `<del>${esc(x.s)}</del>` : '') : `<ins>${esc(x.s)}</ins>`)).join('');

function openReview(label, r, els) {
  closeReview();
  review = { label, summary: r.summary || '', cut: r.cut, items: r.edits.map((e) => ({ el: els[e.i], before: textOf(els[e.i]).replace(/\s+/g, ' ').trim(), text: e.text, why: e.why || '', done: false })).filter((x) => x.el) };
  for (const it of review.items) it.el.classList.add('rv-mark');
  renderReview();
  reviewEl.hidden = false;
  document.body.classList.add('side-r');
  focusItem(0);
}
function renderReview() {
  const left = review.items.filter((x) => !x.done);
  reviewEl.innerHTML = `
    <div class="sh-head"><h3>${esc(review.label)}<small>${left.length}곳</small></h3><button type="button" class="sh-x" id="rv-x" title="닫기 (Esc)">${icon('close', 16)}</button></div>
    <div class="sh-body">
      ${review.summary ? `<p class="rv-sum">${esc(review.summary)}${review.cut ? '<br>글이 길어서 앞부분만 봤어요. 뒷부분은 골라서 다시 해 주세요.' : ''}</p>` : review.cut ? '<p class="rv-sum">글이 길어서 앞부분만 봤어요.</p>' : ''}
      <ul class="rv-list">${review.items.map((x, i) => (x.done ? '' : `
        <li class="rv" data-i="${i}">
          <div class="rv-top"><span>${esc(x.el.tagName === 'LI' ? '목록' : /^H/.test(x.el.tagName) ? '제목' : /^T[DH]$/.test(x.el.tagName) ? '표' : '문단')}</span>${x.why ? `<span>·</span><span class="why">${esc(x.why)}</span>` : ''}</div>
          <div class="rv-diff">${diffHTML(x.before, x.text)}</div>
          <div class="rv-btns"><button type="button" class="go rv-ok">적용</button><button type="button" class="ghost rv-no">그대로 두기</button></div>
        </li>`)).join('')}</ul>
      ${left.length ? '' : '<div class="empty"><b>다 봤어요</b>바뀐 글은 자동 저장됐어요.</div>'}
    </div>
    <div class="sh-foot">${left.length ? `<button type="button" class="go" id="rv-all">전부 적용 (${left.length})</button><button type="button" class="ghost" id="rv-none">모두 그대로</button>` : '<button type="button" class="go" id="rv-done">닫기</button>'}</div>`;
  $('rv-x').onclick = closeReview;
  const all = $('rv-all'); if (all) all.onclick = () => { for (let i = 0; i < review.items.length; i++) if (!review.items[i].done) applyItem(i, true); finishItems(); };
  const none = $('rv-none'); if (none) none.onclick = closeReview;
  const done = $('rv-done'); if (done) done.onclick = closeReview;
  for (const li of reviewEl.querySelectorAll('.rv')) {
    const i = Number(li.dataset.i);
    li.onclick = (e) => { if (!e.target.closest('button')) focusItem(i); };
    li.querySelector('.rv-ok').onclick = () => { applyItem(i); dropCard(li); };
    li.querySelector('.rv-no').onclick = () => { review.items[i].done = true; review.items[i].el.classList.remove('rv-mark', 'rv-focus'); dropCard(li); };
  }
}
function dropCard(li) {
  li.classList.add('gone');
  setTimeout(() => { if (!review) return; renderReview(); const next = review.items.findIndex((x) => !x.done); if (next >= 0) focusItem(next); }, 200);
}
function focusItem(i) {
  if (!review) return;
  review.items.forEach((x, k) => x.el.classList.toggle('rv-focus', k === i && !x.done));
  for (const li of reviewEl.querySelectorAll('.rv')) li.classList.toggle('focus', Number(li.dataset.i) === i);
  const it = review.items[i];
  if (it && !it.done) it.el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
}
// 고친 글 넣기: 되돌리기(Ctrl+Z)가 되게 편집 명령으로 바꾼다
function applyItem(i, quiet = false) {
  const it = review.items[i];
  if (!it || it.done) return;
  it.done = true;
  it.el.classList.remove('rv-mark', 'rv-focus');
  if (!it.el.isConnected || textOf(it.el).replace(/\s+/g, ' ').trim() !== it.before) { if (!quiet) toast('그 사이 글이 바뀌어서 이 곳은 건너뛰었어요.'); return; }
  doc.focus();
  const r = document.createRange();
  r.selectNodeContents(it.el);
  getSelection().removeAllRanges(); getSelection().addRange(r);
  document.execCommand('insertText', false, it.text);
  queueSave();
}
function finishItems() { renderReview(); toast('전부 적용했어요. Ctrl+Z 로 되돌릴 수 있어요.'); }
function closeReview() {
  if (review) for (const it of review.items) it.el.classList.remove('rv-mark', 'rv-focus');
  review = null;
  reviewEl.hidden = true;
  document.body.classList.remove('side-r');
  reviewEl.innerHTML = '';
}

// ───────── 내 긴 글 목록 (왼쪽) ─────────
let docsQuery = '';
function showDocs(on) {
  docsEl.hidden = !on;
  $('b-docs').classList.toggle('on', on);
  document.body.classList.toggle('side-l', on);
  if (on) renderDocs();
}
async function renderDocs() {
  const list = await loadWritings();
  const q = docsQuery.toLowerCase();
  const shown = q ? list.filter((x) => `${x.title} ${x.preview}`.toLowerCase().includes(q)) : list;
  const keep = docsEl.querySelector('.sh-search input');
  const hadFocus = keep && document.activeElement === keep;
  docsEl.innerHTML = `
    <div class="sh-head"><h3>내 긴 글<small>${list.length}</small></h3><button type="button" class="go" id="d-new" style="height:28px">새 글</button><button type="button" class="sh-x" id="d-x" title="닫기">${icon('close', 16)}</button></div>
    <div class="sh-body">
      <label class="sh-search">${icon('search', 15)}<input type="search" placeholder="글 찾기" value="${esc(docsQuery)}"></label>
      ${shown.length ? `<ul class="dl">${shown.map((x) => `<li data-id="${x.id}" class="${x.id === cur?.id ? 'cur' : ''}">
        <button type="button" class="d-open"><b>${esc(x.title)}</b><small>${(x.chars || 0).toLocaleString()}자 · ${ago(x.updatedAt)}${x.preview ? ` · ${esc(x.preview)}` : ''}</small></button>
        <span class="d-acts"><button type="button" class="ib d-dup" title="복제">${icon('copy', 15)}</button><button type="button" class="ib del d-del" title="지우기">${icon('trash', 15)}</button></span></li>`).join('')}</ul>`
        : `<div class="empty"><b>${q ? '찾는 글이 없어요' : '아직 긴 글이 없어요'}</b>${q ? '다른 말로 찾아 보세요.' : '새 글을 눌러 시작하세요.'}</div>`}
    </div>`;
  const s = docsEl.querySelector('.sh-search input');
  s.oninput = () => { docsQuery = s.value.trim(); renderDocs(); };
  if (hadFocus) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); }
  $('d-x').onclick = () => showDocs(false);
  $('d-new').onclick = async () => { const d = await createWriting(''); if (d) location.hash = d.id; else toast('글을 더 만들 수 없어요.'); };
  for (const li of docsEl.querySelectorAll('.dl li')) {
    const id = li.dataset.id;
    li.querySelector('.d-open').onclick = () => { if (id !== cur?.id) location.hash = id; };
    li.querySelector('.d-dup').onclick = async () => { const d = await duplicateWriting(id); if (d) toast('복제했어요.'); };
    li.querySelector('.d-del').onclick = async () => {
      const t = li.querySelector('b').textContent;
      if (!(await okConfirm(`"${t}" 글을 지울까요?\n되돌릴 수 없어요.`, { ok: '지우기', danger: true }))) return;
      await deleteWriting(id);
      if (id === cur?.id) { cur = null; dirty = false; const rest = await loadWritings(); if (rest.length) location.hash = rest[0].id; else { const d = await createWriting(''); location.hash = d.id; } }
    };
  }
}
chrome.storage.onChanged.addListener((c, a) => { if (a === 'local' && c.writings && !docsEl.hidden) renderDocs(); });

// ───────── 메모 가져오기 ─────────
async function openMemoPicker() {
  const memos = (await loadMemos()).slice(0, 60);
  const r = selRange();
  savedRange = r?.cloneRange() || null;
  const rect = r ? caretRect(r) : doc.getBoundingClientRect();
  const line = (m) => esc((m.name || m.text || m.title || '(그림 메모)').split('\n')[0].slice(0, 60));
  openMenu(`<h6>메모 가져오기</h6>${memos.length ? memos.map((m, i) => `<button type="button" class="mi" data-i="${i}"><span class="ic">${icon('memo', 15)}</span><span class="tx">${line(m)}<small>${esc((m.text || '').replace(/\s+/g, ' ').slice(0, 50))}</small></span></button>`).join('') : '<p class="note">짧은 메모가 아직 없어요.</p>'}`, rect.left, rect.bottom + 6);
  menu.onclick = (e) => {
    const b = e.target.closest('.mi');
    if (!b) return;
    const m = memos[Number(b.dataset.i)];
    closeMenu(true);
    const body = m.html ? sanitize(m.html) : plainToHTML(m.text || '');
    insertSmart(`${m.name ? `<h3>${esc(m.name)}</h3>` : ''}${body}`);
    normalize();
    queueSave();
  };
}

// ───────── 글자 수 ─────────
function stat() {
  const r = selRange();
  const t = (r && !r.collapsed ? r.toString() : doc.innerText || '').replace(/ /g, ' ');
  const all = t.replace(/\n/g, '').length;
  const nos = t.replace(/\s/g, '').length;
  const min = Math.max(1, Math.round(nos / 500));
  const fz = focusState ? `${focusState.phase === 'break' ? '쉬는 중' : '집중'} ${mmss(focusState.endsAt - Date.now())} · ` : '';
  formRow();
  $('stat').textContent = fz + (r && !r.collapsed && t.trim()
    ? `고른 글 ${all.toLocaleString()}자 · 공백 빼고 ${nos.toLocaleString()}자`
    : `${all.toLocaleString()}자 · 공백 빼고 ${nos.toLocaleString()}자${nos ? ` · 약 ${min}분` : ''}`);
}
// 비어 있는 줄에 "/ 로 블록 넣기" 힌트
function hint() {
  for (const el of doc.querySelectorAll('.hint, .ph-all')) el.classList.remove('hint', 'ph-all');
  if (isEmptyDoc() && doc.children.length === 1 && doc.firstElementChild.tagName === 'P') { doc.firstElementChild.classList.add('ph-all'); return; }
  const r = selRange();
  if (!r || !r.collapsed || document.activeElement !== doc) return;
  const b = blockOf(r.startContainer);
  if (b && b.tagName === 'P' && b.parentNode === doc && !b.textContent && !b.querySelector('img')) b.classList.add('hint');
}

// ───────── 패널 비서의 "이 글 보완해 줘" ─────────
chrome.runtime.onMessage.addListener((msg, _sender, send) => {
  if (msg?.type !== 'WRITER_REVISE_REQ' || !myTab || msg.tabId !== myTab.id) return;
  const r = selRange();
  runAI(msg.mode === 'spell' ? 'spell' : 'revise', String(msg.instruction || ''), r && !r.collapsed ? r.cloneRange() : null).then(send);
  return true;
});

// ───────── 알림 ─────────
let toastTimer = 0;
function toast(text) {
  const t = $('toast');
  t.textContent = text;
  t.hidden = false;
  t.style.animation = 'none'; void t.offsetWidth; t.style.animation = '';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2800);
}

// ───────── 연결 ─────────
function wire() {
  titleEl.addEventListener('input', () => { fitTitle(); setTitle(); queueSave(); });
  titleEl.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); doc.focus(); const r = document.createRange(); r.selectNodeContents(doc.firstElementChild || doc); r.collapse(true); getSelection().removeAllRanges(); getSelection().addRange(r); }
  });
  window.addEventListener('resize', fitTitle);

  $('b-docs').onclick = () => showDocs(docsEl.hidden);
  $('b-undo').onclick = () => { doc.focus(); undo(); };
  $('b-redo').onclick = () => { doc.focus(); document.execCommand('redo'); };
  $('b-export').onclick = openExport;
  $('b-view').onclick = openView;
  $('b-focus').onclick = openFocus;
  wireAutoHide();
  watchFocus();
  $('b-spell').onclick = openSpell;
  $('b-ai').onclick = () => { const r = selRange(); savedRange = r && !r.collapsed ? r.cloneRange() : null; openAIMenu(null); };
  $('file').onchange = async (e) => { await insertImages(e.target.files); e.target.value = ''; queueSave(); };

  let typingTimer = 0;
  doc.addEventListener('input', () => {
    if (isEmptyDoc() && doc.children.length <= 1 && !doc.querySelector('p')) { doc.innerHTML = '<p><br></p>'; placeCaretEnd(); }
    normalize();
    queueSave();
    stat();
    hint();
    outlineSoon();
    document.body.classList.add('typing');
    clearTimeout(typingTimer);
    typingTimer = setTimeout(() => document.body.classList.remove('typing'), 1200);
    // / 메뉴: 빈 줄 맨 앞이나 띄어쓰기 뒤에서 / 를 치면 연다
    const r = selRange();
    if (!slash.hidden) { const q = slashQuery(); if (q == null || q.length > 12 || (/\s$/.test(q) && !searchSlash(q).length)) closeSlash(); else { if (q !== lastSlashQ) slashSel = 0; lastSlashQ = q; renderSlash(q); } }
    else if (r && r.collapsed) {
      const b = blockOf(r.startContainer);
      const before = b ? textBefore(b, r) : '';
      if (/(^|\s)\/$/.test(before) && !b.closest('pre')) openSlash(r);
    }
  });

  doc.addEventListener('compositionend', () => {
    if (!slashImeEnter) return;
    slashImeEnter = false;
    // input 이벤트로 목록이 마지막 글자까지 맞춰진 다음에 고른다
    setTimeout(() => {
      if (slash.hidden) return;
      const q = slashQuery();
      if (q == null) return closeSlash();
      renderSlash(q);
      if (!slashList.length) return closeSlash();
      slashSwallowEnter = Date.now() + 250;
      pickSlash(slashSel, true);
    }, 0);
  });

  doc.addEventListener('keydown', (e) => {
    const isEnter = e.key === 'Enter' || e.code === 'Enter' || e.code === 'NumpadEnter';
    if (e.isComposing || e.keyCode === 229) {
      // "/표" 처럼 한글을 치다가 바로 Enter: 조합이 끝난 뒤 맨 위(고른) 항목을 넣는다
      if (!slash.hidden && isEnter) slashImeEnter = true;
      return;
    }
    if (isEnter && Date.now() < slashSwallowEnter) { e.preventDefault(); slashSwallowEnter = 0; return; }
    // / 메뉴 고르기
    if (!slash.hidden) {
      slashImeEnter = false;
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && slashList.length) { e.preventDefault(); slashSel = (slashSel + (e.key === 'ArrowDown' ? 1 : -1) + slashList.length) % slashList.length; renderSlash(slashQuery() || ''); return; }
      if (isEnter || e.key === 'Tab') {
        if (!slashList.length) { closeSlash(); if (e.key === 'Tab') e.preventDefault(); } // 결과 없음: 그냥 글로 둔다
        else { e.preventDefault(); pickSlash(slashSel, true); return; }
      }
      if (e.key === 'Escape') { e.preventDefault(); closeSlash(); return; }
    }
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); openLink(); return; }
    if (mod && !e.shiftKey && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); return; }
    // 한 줄 전체 잡기: Esc (노션처럼). 잡은 뒤 Delete 지우기 · Alt+↑↓ 옮기기 · Ctrl+D 복제
    if (e.key === 'Escape' && slash.hidden && menu.hidden) { const rr = selRange(); const ln = rr && lineOf(rr.startContainer); if (ln) { e.preventDefault(); e.stopPropagation(); pickLine(ln); return; } }
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { const rr = selRange(); const ln = rr && lineOf(rr.startContainer); if (ln) { e.preventDefault(); const off = caretOffset(ln); moveLine(ln, e.key === 'ArrowUp' ? -1 : 1); setCaret(ln, off); return; } }
    if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); dirty = true; flush().then(() => toast('저장했어요.')); return; }
    if (mod && e.shiftKey && e.key.toLowerCase() === 'h') { e.preventDefault(); wrapInline('mark'); queueSave(); return; }
    const r = selRange();
    if (!r) return;
    const b = blockOf(r.startContainer);
    // 자동 서식: 줄 맨 앞에서 "# " "- " "1. " "[] " "> " "```" + 띄어쓰기
    if (e.key === ' ' && r.collapsed && b && !b.closest('pre, td, th')) {
      const before = textBefore(b, r);
      const map = { '#': 'h1', '##': 'h2', '###': 'h3', '-': 'ul', '*': 'ul', '1.': 'ol', '[]': 'check', '[ ]': 'check', '>': 'blockquote', '```': 'pre' };
      const kind = map[before];
      if (kind && !(b.tagName === 'LI' && /^(ul|ol)$/.test(kind))) {
        e.preventDefault();
        const x = document.createRange(); x.setStart(b, 0); x.setEnd(r.startContainer, r.startOffset);
        getSelection().removeAllRanges(); getSelection().addRange(x);
        document.execCommand('delete');
        applyBlock(kind);
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey && r.collapsed && b) {
      // 토글: 제목에서 엔터 → 펼쳐서 안쪽 첫 줄로, 안쪽 빈 마지막 줄에서 엔터 → 토글 밖으로
      if (b.tagName === 'SUMMARY') { e.preventDefault(); const d = b.parentNode; d.open = true; let p = b.nextElementSibling; if (!p) { p = make('p'); d.appendChild(p); } setCaret(p, 0); return; }
      const det = b.closest('details');
      if (det && b.tagName === 'P' && !textOf(b).trim() && !b.nextElementSibling && b.previousElementSibling?.tagName !== 'SUMMARY') { e.preventDefault(); b.remove(); const p = make('p'); det.after(p); setCaret(p, 0); queueSave(); return; }
      // --- 엔터 → 구분선
      if (b.tagName === 'P' && textOf(b).trim() === '---') { e.preventDefault(); b.textContent = ''; b.innerHTML = '<br>'; placeCaretEnd(b); applyBlock('hr'); return; }
      // 빈 인용·코드 줄에서 엔터 → 빠져나오기
      const q = b.closest('blockquote');
      if (q && !textOf(q).trim()) { e.preventDefault(); setLine('blockquote'); queueSave(); return; }
      const pre = b.closest('pre');
      if (pre && /\n$/.test(textBefore(pre, r)) && !textOf(pre).slice(textBefore(pre, r).length).trim()) { e.preventDefault(); pre.textContent = textOf(pre).replace(/\n+$/, ''); const p = make('p'); pre.after(p); setCaret(p, 0); queueSave(); return; }
      if (pre) { e.preventDefault(); document.execCommand('insertText', false, '\n'); return; }
    }
    // 제목·인용·코드 맨 앞에서 지우기 → 본문으로
    if (e.key === 'Backspace' && r.collapsed && b && /^(H1|H2|H3|BLOCKQUOTE|PRE)$/.test(b.tagName) && textBefore(b, r) === '') { e.preventDefault(); setLine(b.tagName.toLowerCase()); queueSave(); return; }
    if (e.key === 'Tab') {
      e.preventDefault();
      const cell = b?.closest('td, th');
      if (cell) { moveCell(cell, e.shiftKey); return; }
      if (b?.closest('li')) { document.execCommand(e.shiftKey ? 'outdent' : 'indent'); queueSave(); return; }
      if (b?.closest('pre')) { document.execCommand('insertText', false, '  '); return; }
    }
  });

  // 표에서 Tab: 다음 칸, 마지막 칸이면 줄 추가
  function moveCell(cell, back) {
    const table = cell.closest('table');
    const cells = [...table.querySelectorAll('th, td')];
    let i = cells.indexOf(cell) + (back ? -1 : 1);
    if (i >= cells.length) {
      const tr = table.querySelector('tr:last-child');
      const nr = document.createElement('tr');
      nr.innerHTML = [...tr.children].map(() => '<td><br></td>').join('');
      tr.after(nr);
      cells.push(...nr.children);
      queueSave();
    }
    i = Math.max(0, i);
    const r = document.createRange(); r.selectNodeContents(cells[i]); r.collapse(false);
    getSelection().removeAllRanges(); getSelection().addRange(r);
  }

  // 체크 목록 칸 누르기 · 그림 고르기 · Ctrl+클릭 링크 열기
  doc.addEventListener('mousedown', (e) => {
    const li = e.target.closest?.('ul[data-check] > li');
    if (li && e.target === li && e.offsetX < 22) {
      e.preventDefault();
      if (li.dataset.done === '1') li.removeAttribute('data-done'); else li.setAttribute('data-done', '1');
      queueSave();
    }
  });
  doc.addEventListener('click', (e) => {
    for (const im of doc.querySelectorAll('img.sel')) im.classList.remove('sel');
    if (e.target.tagName === 'IMG') {
      e.target.classList.add('sel');
      const r = document.createRange(); r.selectNode(e.target);
      getSelection().removeAllRanges(); getSelection().addRange(r);
    }
    const a = e.target.closest?.('a[href]');
    if (a && (e.ctrlKey || e.metaKey)) { e.preventDefault(); chrome.tabs.create({ url: a.href }); }
  });

  doc.addEventListener('paste', async (e) => {
    const cd = e.clipboardData;
    const files = [...(cd?.files || [])].filter((f) => f.type.startsWith('image/'));
    e.preventDefault();
    if (files.length) { await insertImages(files); queueSave(); return; }
    const html = cd.getData('text/html');
    const text = cd.getData('text/plain');
    const r = selRange();
    if (r?.startContainer && blockOf(r.startContainer)?.closest('pre')) { document.execCommand('insertText', false, text); return; }
    if (html) insertSmart(sanitize(html));
    else if (text.includes('\n')) insertBlocks(plainToHTML(text));
    else document.execCommand('insertText', false, text);
    normalize();
    queueSave();
  });
  // 패널의 짧은 메모를 끌어다 놓으면 그 자리에 들어간다 (놓일 곳에 남색 선을 보여 줌)
  const isMemo = (dt) => [...(dt?.types || [])].includes('ok87/memo');
  const line = $('dropline');
  const lineAt = (e) => {
    const r = document.caretRangeFromPoint?.(e.clientX, e.clientY);
    const b = r && doc.contains(r.startContainer) ? topOf(r.startContainer) : doc.lastElementChild;
    if (!b) return null;
    const box = b.getBoundingClientRect();
    const after = !(b.tagName === 'P' && !b.textContent && !b.querySelector('img')) && e.clientY > box.top + box.height / 2;
    line.style.top = `${(after ? box.bottom : box.top) - 1}px`;
    line.style.left = `${box.left}px`;
    line.style.width = `${box.width}px`;
    line.hidden = false;
    return r;
  };
  doc.addEventListener('dragover', (e) => {
    if (isMemo(e.dataTransfer)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; lineAt(e); doc.classList.add('memo-over'); return; }
    if ([...e.dataTransfer.items].some((i) => i.kind === 'file')) e.preventDefault();
  });
  doc.addEventListener('dragleave', (e) => { if (!doc.contains(e.relatedTarget)) { line.hidden = true; doc.classList.remove('memo-over'); } });
  doc.addEventListener('drop', async (e) => {
    if (isMemo(e.dataTransfer)) {
      e.preventDefault();
      line.hidden = true;
      doc.classList.remove('memo-over');
      const id = e.dataTransfer.getData('ok87/memo');
      const m = (await loadMemos()).find((x) => x.id === id);
      if (!m) return toast('메모를 찾지 못했어요.');
      const r = document.caretRangeFromPoint?.(e.clientX, e.clientY);
      doc.focus();
      if (r && doc.contains(r.startContainer)) { getSelection().removeAllRanges(); getSelection().addRange(r); } else placeCaretEnd();
      const shots = shotsOf(m);
      const imgs = shots.length ? await loadMemoImgs(shots.map((x) => x.key)) : {};
      const pics = shots.map((x) => imgs[x.key]).filter(Boolean).map((src) => `<img src="${src}" alt="">`).join('');
      const body = m.html ? sanitize(m.html) : plainToHTML(m.text || '');
      const html = `${m.name ? `<h3>${esc(m.name)}</h3>` : ''}${body}${pics}`;
      // 한 줄짜리 글이면 놓은 자리에 그대로, 여러 줄이면 그 줄 아래에 블록으로
      if (!m.name && !pics && !m.html && !String(m.text || '').includes('\n')) document.execCommand('insertText', false, m.text || '');
      else insertSmart(html);
      normalize();
      queueSave();
      renderOutline();
      toast('메모를 넣었어요. 메모는 패널에 그대로 남아 있어요.');
      return;
    }
    const files = [...e.dataTransfer.files].filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    e.preventDefault();
    const r = document.caretRangeFromPoint?.(e.clientX, e.clientY);
    if (r) { getSelection().removeAllRanges(); getSelection().addRange(r); }
    await insertImages(files);
    queueSave();
  });

  document.addEventListener('selectionchange', () => {
    requestAnimationFrame(() => { updateFmt(); stat(); hint(); });
    if (!slash.hidden && slashQuery() == null) closeSlash();
  });
  doc.addEventListener('blur', () => hint());
  document.addEventListener('mousedown', (e) => {
    if (!menu.hidden && !menu.contains(e.target) && !e.target.closest('#bar .tb')) closeMenu();
    if (!slash.hidden && !slash.contains(e.target)) closeSlash();
  });
  $('scroll').addEventListener('scroll', () => { markOutline(); if (!fmt.hidden) updateFmt(); if (!slash.hidden) closeSlash(); }, { passive: true });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!menu.hidden) { closeMenu(true); return; }
      if (review) { closeReview(); return; }
      if (!docsEl.hidden) showDocs(false);
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p' && !e.shiftKey) { closeReview(); fmt.hidden = true; } // 인쇄 전에 검토 표시 끄기
  });
  window.addEventListener('beforeprint', () => { for (const el of doc.querySelectorAll('.hint')) el.classList.remove('hint'); });
}

// ───────── 글 형식 (템플릿) ─────────
function openTemplates(anchor) {
  const r = selRange();
  savedRange = r?.cloneRange() || null;
  const rect = anchor || (r ? caretRect(r) : doc.getBoundingClientRect());
  openMenu(`<h6>글 형식</h6>${TEMPLATES.map((x, i) => `<button type="button" class="mi" data-i="${i}"><span class="ic">${ic('form', 15)}</span><span class="tx">${x.t}<small>${x.s}</small></span></button>`).join('')}`, rect.left, rect.bottom + 6);
  menu.onclick = (e) => {
    const b = e.target.closest('.mi');
    if (!b) return;
    const t = TEMPLATES[Number(b.dataset.i)];
    closeMenu(true);
    useTemplate(t);
  };
}
function useTemplate(t) {
  if (isEmptyDoc()) {
    snap('형식을 되돌렸어요. 빈 새 글이에요.'); // 되돌리기(Ctrl+Z)하면 빈 새 글로
    doc.innerHTML = t.html;
    if (!titleEl.value.trim() && t.title) { titleEl.value = t.title; fitTitle(); setTitle(); }
    normalize();
    doc.focus();
    const first = doc.querySelector('h2 + p, td, p');
    if (first) setCaret(first, Infinity);
  } else insertBlocks(t.html);
  queueSave();
  renderOutline();
  hint();
}
// 빈 글이면 제목 아래에 형식 고르기 줄을 보여 준다
function formRow() {
  let row = $('forms');
  const show = isEmptyDoc() && !busy;
  if (!show) { row?.remove(); return; }
  if (row) return;
  row = document.createElement('div');
  row.id = 'forms';
  row.innerHTML = `<span>형식으로 시작</span>${TEMPLATES.map((x, i) => `<button type="button" class="chip2" data-i="${i}">${x.t}</button>`).join('')}`;
  $('page').insertBefore(row, doc);
  row.onclick = (e) => { const b = e.target.closest('.chip2'); if (b) { useTemplate(TEMPLATES[Number(b.dataset.i)]); row.remove(); } };
}

// ───────── 글자색 · 정렬 ─────────
const COLOR_NAMES = { '': '기본', mute: '회색', navy: '남색', sky: '하늘', rose: '빨강' };
function openColors(rect) {
  savedRange = selRange()?.cloneRange() || null;
  openMenu(`<h6>글자색</h6><div class="swatches">${Object.entries(COLOR_NAMES).map(([k, n]) => `<button type="button" class="sw-c" data-c="${k}" title="${n}"><i data-c="${k}">가</i><small>${n}</small></button>`).join('')}</div>`, rect.left - 40, rect.bottom + 8, 'colors');
  menu.onclick = (e) => {
    const b = e.target.closest('.sw-c');
    if (!b) return;
    closeMenu(true);
    paintColor(b.dataset.c);
  };
}
function paintColor(key) {
  const r = selRange();
  if (!r || r.collapsed) return;
  // 고른 글의 기존 색을 빼고 새 색으로 감싼다
  const frag = r.extractContents();
  for (const sp of frag.querySelectorAll('span[data-c]')) sp.replaceWith(...sp.childNodes);
  let node = frag;
  if (key) { const sp = document.createElement('span'); sp.dataset.c = key; sp.appendChild(frag); node = sp; }
  const holder = document.createElement('span');
  holder.appendChild(node);
  const parts = [...holder.childNodes];
  r.insertNode(holder);
  holder.replaceWith(...parts);
  const nr = document.createRange();
  nr.setStartBefore(parts[0]); nr.setEndAfter(parts[parts.length - 1]);
  getSelection().removeAllRanges(); getSelection().addRange(nr);
  // 바깥 색 span 안에서 "기본"을 고르면 그 부분만 바깥으로 꺼낸다
  for (const sp of doc.querySelectorAll('span[data-c] span[data-c]')) if (sp.dataset.c === sp.parentNode.closest('span[data-c]').dataset.c) sp.replaceWith(...sp.childNodes);
  for (const sp of doc.querySelectorAll('span[data-c]')) if (!sp.textContent) sp.remove();
  queueSave();
}
function cycleAlign() {
  const r = selRange();
  if (!r) return;
  const blocks = collectAlignBlocks(r);
  if (!blocks.length) return;
  const curA = blocks[0].getAttribute('data-align') || 'left';
  const next = { left: 'center', center: 'right', right: 'left' }[curA];
  for (const b of blocks) { if (next === 'left') b.removeAttribute('data-align'); else b.setAttribute('data-align', next); }
  const btn = fmt.querySelector('[data-c="align"]');
  if (btn) btn.innerHTML = ic({ left: 'alignL', center: 'alignC', right: 'alignR' }[next], 16);
  queueSave();
}
function collectAlignBlocks(r) {
  const out = [...doc.children].filter((el) => /^(P|H1|H2|H3|BLOCKQUOTE)$/.test(el.tagName) && r.intersectsNode(el));
  if (!out.length) { const b = blockOf(r.startContainer); if (b && /^(P|H1|H2|H3|BLOCKQUOTE)$/.test(b.tagName)) out.push(b); }
  return out;
}

// ───────── 목차 (왼쪽 여백에 제목 목록) ─────────
let outlineTimer = 0;
function outlineSoon() { clearTimeout(outlineTimer); outlineTimer = setTimeout(renderOutline, 400); }
function renderOutline() {
  const nav = $('outline');
  const hs = [...doc.querySelectorAll(':scope > h1, :scope > h2, :scope > h3')].filter((h) => textOf(h).trim());
  if (!prefs.outline || hs.length < 2) { nav.hidden = true; return; }
  nav.hidden = false;
  nav.innerHTML = `<b>목차</b>${hs.map((h, i) => `<a href="#" data-i="${i}" class="o-${h.tagName.toLowerCase()}">${esc(textOf(h).trim().slice(0, 40))}</a>`).join('')}`;
  nav.onclick = (e) => {
    const a = e.target.closest('a');
    if (!a) return;
    e.preventDefault();
    hs[Number(a.dataset.i)]?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  };
  markOutline(hs);
}
function markOutline(hs = [...doc.querySelectorAll(':scope > h1, :scope > h2, :scope > h3')]) {
  const nav = $('outline');
  if (nav.hidden) return;
  let on = 0;
  hs.forEach((h, i) => { if (h.getBoundingClientRect().top < 140) on = i; });
  nav.querySelectorAll('a').forEach((a, i) => a.classList.toggle('on', i === on));
}

// ───────── 보기 설정 ─────────
function applyView() {
  document.body.classList.toggle('autohide', Boolean(prefs.autoHide));
  if (!prefs.autoHide) document.body.classList.remove('bar-on');
  renderOutline();
}
async function savePrefs() { await chrome.storage.local.set({ writerPrefs: prefs }); }
function openView() {
  const row = (k, t, sub) => `<button type="button" class="mi" data-k="${k}"><span class="tx">${t}<small>${sub}</small></span><i class="sw${prefs[k] ? ' on' : ''}"></i></button>`;
  if (!menuAt($('b-view'), `<h6>보기</h6>${row('autoHide', '메뉴 막대 자동 숨김', '평소엔 숨기고 위쪽에 마우스를 올리면 내려와요')}${row('outline', '목차 보기', '제목이 둘 이상이면 왼쪽에 목록')}`)) return;
  menu.onclick = async (e) => {
    const b = e.target.closest('.mi');
    if (!b) return;
    const k = b.dataset.k;
    prefs[k] = !prefs[k];
    b.querySelector('.sw').classList.toggle('on', prefs[k]);
    await savePrefs();
    applyView();
    if (k === 'autoHide' && prefs.autoHide) document.body.classList.add('bar-on'); // 메뉴를 보고 있으니 바로 숨기지는 않음
  };
}
// 위쪽에 마우스를 올리면 막대가 내려오고, 아래로 내려가면 다시 숨는다
function wireAutoHide() {
  let hideTimer = 0;
  const show = () => { clearTimeout(hideTimer); document.body.classList.add('bar-on'); };
  const hideSoon = () => {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (!menu.hidden || !docsEl.hidden || busy || $('bar').matches(':focus-within')) return;
      document.body.classList.remove('bar-on');
    }, 450);
  };
  document.addEventListener('mousemove', (e) => {
    if (!prefs.autoHide) return;
    if (e.clientY < 56) show();
    else if (e.clientY > 110 && document.body.classList.contains('bar-on')) hideSoon();
  }, { passive: true });
  document.addEventListener('mouseleave', () => { if (prefs.autoHide) hideSoon(); });
  // 처음 열 때 잠깐 보여 준다 (숨어 있다는 걸 알 수 있게)
  if (prefs.autoHide) { show(); hideSoon(); setTimeout(hideSoon, 1600); }
}

// ───────── 집중 모드 (포모도로 · 타이머 + 원하면 다른 페이지 막기) ─────────
let focusState = null; // { kind, endsAt, task, block, phase }
async function readFocus() {
  const { pomodoro, timer, strictFocus } = await chrome.storage.local.get(['pomodoro', 'timer', 'strictFocus']);
  const now = Date.now();
  const strictOn = strictFocus && strictFocus.until > now;
  if (pomodoro && pomodoro.endsAt > now) return { kind: 'pomodoro', endsAt: pomodoro.endsAt, task: pomodoro.task || '', phase: pomodoro.phase, block: Boolean(strictOn && strictFocus.kind === 'pomodoro') };
  if (timer && timer.endsAt > now) return { kind: 'timer', endsAt: timer.endsAt, task: timer.label || '', phase: 'work', block: Boolean(strictOn && strictFocus.kind === 'timer') };
  return null;
}
const mmss = (ms) => { const t = Math.max(0, Math.round(ms / 1000)); const m = Math.floor(t / 60); return `${m}:${String(t % 60).padStart(2, '0')}`; };
let focusTick = 0;
function paintFocus() {
  const b = $('b-focus');
  const f = focusState;
  document.body.classList.toggle('focusing', Boolean(f && f.phase === 'work'));
  if (!f) { b.innerHTML = `${ic('focus', 16)}<span>집중</span>`; b.classList.remove('live'); clearInterval(focusTick); focusTick = 0; stat(); return; }
  b.classList.add('live');
  b.innerHTML = `${ic('focus', 16)}<span class="tm">${f.phase === 'break' ? '쉬는 중 ' : ''}${mmss(f.endsAt - Date.now())}</span>`;
  if (!focusTick) focusTick = setInterval(async () => { if (focusState && focusState.endsAt <= Date.now()) focusState = await readFocus(); paintFocus(); }, 1000);
  stat();
}
async function watchFocus() {
  focusState = await readFocus();
  paintFocus();
  chrome.storage.onChanged.addListener(async (c, a) => {
    if (a === 'local' && (c.pomodoro || c.timer || c.strictFocus)) { focusState = await readFocus(); paintFocus(); }
  });
}
function openFocus() {
  const f = focusState;
  if (f) {
    const html = `<h6>${f.kind === 'pomodoro' ? (f.phase === 'break' ? '포모도로 · 쉬는 시간' : '포모도로 집중 중') : '타이머 집중 중'}</h6>
      <p class="note">${f.task ? `"${esc(f.task)}" · ` : ''}${mmss(f.endsAt - Date.now())} 남았어요.${f.block ? ' 다른 웹페이지는 막혀 있어요.' : ''}</p>
      ${f.block ? `<button type="button" class="mi" data-k="pause"><span class="tx">${FOCUS_PAUSE_MINUTES}분만 풀기<small>급할 때 잠깐 다른 페이지 열기</small></span></button>` : ''}
      <button type="button" class="mi" data-k="stop"><span class="tx">그만하기<small>지금까지 한 만큼 공부 기록에 남아요</small></span></button>`;
    if (!menuAt($('b-focus'), html)) return;
    menu.onclick = async (e) => {
      const b = e.target.closest('.mi');
      if (!b) return;
      closeMenu();
      if (b.dataset.k === 'pause') { await chrome.storage.local.set({ focusPause: { until: Date.now() + FOCUS_PAUSE_MINUTES * 60000 } }); toast(`${FOCUS_PAUSE_MINUTES}분 동안 다른 페이지를 열 수 있어요.`); }
      else { await chrome.runtime.sendMessage({ type: 'WRITER_FOCUS', action: 'stop', kind: f.kind }).catch(() => null); toast('집중을 끝냈어요.'); }
    };
    return;
  }
  const mins = [25, 50, 90];
  const html = `<h6>집중 모드</h6>
    <div class="seg2" data-g="kind"><button type="button" data-v="pomodoro" class="${prefs.focusKind === 'pomodoro' ? 'on' : ''}">포모도로<small>끝나면 5분 쉬기</small></button><button type="button" data-v="timer" class="${prefs.focusKind === 'timer' ? 'on' : ''}">타이머<small>시간만 재기</small></button></div>
    <div class="seg2 mins" data-g="min">${mins.map((m) => `<button type="button" data-v="${m}" class="${prefs.focusMin === m ? 'on' : ''}">${m}분</button>`).join('')}<label class="min-in"><input type="number" min="1" max="180" value="${mins.includes(prefs.focusMin) ? '' : prefs.focusMin}" placeholder="직접"><small>분</small></label></div>
    <button type="button" class="mi" data-k="block"><span class="tx">다른 웹페이지 막기<small>이 글 말고는 덮어요 · 급하면 ${FOCUS_PAUSE_MINUTES}분 풀기</small></span><i class="sw${prefs.focusBlock ? ' on' : ''}"></i></button>
    <div class="pop-field"><button type="button" class="go" id="f-go" style="flex:1">시작하기</button></div>
    <p class="note">포모도로를 끝까지 하면 공부 기록에 남고, 이름이 겹치는 습관은 자동으로 체크돼요.</p>`;
  if (!menuAt($('b-focus'), html)) return;
  const pick = (g, v) => { for (const x of menu.querySelectorAll(`.seg2[data-g="${g}"] button`)) x.classList.toggle('on', x.dataset.v === String(v)); };
  const minIn = menu.querySelector('.min-in input');
  menu.onclick = async (e) => {
    const sb = e.target.closest('.seg2 button');
    if (sb) {
      const g = sb.parentNode.dataset.g;
      if (g === 'kind') prefs.focusKind = sb.dataset.v; else { prefs.focusMin = Number(sb.dataset.v); minIn.value = ''; }
      pick(g, sb.dataset.v);
      savePrefs();
      return;
    }
    const mi = e.target.closest('.mi[data-k="block"]');
    if (mi) { prefs.focusBlock = !prefs.focusBlock; mi.querySelector('.sw').classList.toggle('on', prefs.focusBlock); savePrefs(); return; }
    if (e.target.closest('#f-go')) {
      const typed = Number(minIn.value);
      if (typed >= 1 && typed <= 180) { prefs.focusMin = Math.round(typed); savePrefs(); }
      closeMenu();
      const task = titleEl.value.trim() || '긴 글 쓰기';
      const r = await chrome.runtime.sendMessage({ type: 'WRITER_FOCUS', action: 'start', kind: prefs.focusKind, minutes: prefs.focusMin, task, block: prefs.focusBlock }).catch(() => null);
      if (!r?.ok) { toast('집중 모드를 켜지 못했어요.'); return; }
      toast(`${prefs.focusMin}분 집중 시작!${prefs.focusBlock ? ' 다른 웹페이지는 막아 둘게요.' : ''}`);
      doc.focus();
    }
  };
  minIn.addEventListener('input', () => { if (minIn.value) pick('min', ''); });
}

// ───────── 되돌리기: 크롬 기본 되돌리기가 더 할 게 없으면, 줄 옮기기·형식 적용 같은 큰 변화를 되돌린다 ─────────
const snaps = [];
function snap(msg = '되돌렸어요.') {
  snaps.push({ html: cleanHTML(), title: titleEl.value, msg });
  if (snaps.length > 30) snaps.shift();
}
function undo() {
  const before = doc.innerHTML;
  document.execCommand('undo');
  if (doc.innerHTML !== before || !snaps.length) return;
  const x = snaps.pop();
  doc.innerHTML = x.html || '<p><br></p>';
  titleEl.value = x.title; fitTitle(); setTitle();
  normalize(); queueSave(); renderOutline(); stat(); hint(); clearLine();
  placeCaretEnd(doc.firstElementChild || doc);
  toast(x.msg);
}

// ───────── 한 줄 전체 잡기 ─────────
// 줄 = 목록 한 칸(li) 또는 맨 위 블록(문단·제목·표·그림…). 왼쪽 손잡이를 누르거나 Esc 로 잡는다.
const handle = $('handle');
let picked = null;
function lineOf(node) {
  let n = node?.nodeType === 3 ? node.parentNode : node;
  if (!n || !doc.contains(n) || n === doc) return null;
  const li = n.closest('li');
  if (li && doc.contains(li)) return li;
  return topOf(n);
}
function pickLine(el) {
  clearLine();
  picked = el;
  el.classList.add('line-on');
  getSelection().removeAllRanges();
  doc.blur();
  showHandle(el, true);
}
function clearLine() {
  if (picked) picked.classList.remove('line-on');
  picked = null;
}
function deleteLine(el) {
  snap('지운 줄을 되살렸어요.');
  const next = el.nextElementSibling || el.previousElementSibling;
  const list = el.tagName === 'LI' ? el.parentNode : null;
  el.remove();
  if (list && !list.children.length) list.remove();
  normalize();
  queueSave(); renderOutline(); stat();
  return next && doc.contains(next) ? next : doc.lastElementChild;
}
function moveLine(el, dir) {
  const sib = dir < 0 ? el.previousElementSibling : el.nextElementSibling;
  if (!sib) return false;
  snap('줄 옮기기를 되돌렸어요.');
  if (dir < 0) sib.before(el); else sib.after(el);
  queueSave(); renderOutline();
  el.scrollIntoView({ block: 'nearest' });
  return true;
}
function dupLine(el) {
  snap('복제를 되돌렸어요.');
  const c = el.cloneNode(true);
  c.classList.remove('line-on');
  el.after(c);
  queueSave(); renderOutline(); stat();
  return c;
}
// 잡은 줄에서 누르는 키
document.addEventListener('keydown', (e) => {
  if (!picked || !document.contains(picked)) { picked = null; return; }
  if (e.isComposing || !menu.hidden) return;
  const mod = e.ctrlKey || e.metaKey;
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); const n = deleteLine(picked); picked = null; if (n) pickLine(n); return; }
  if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); moveLine(picked, e.key === 'ArrowUp' ? -1 : 1); showHandle(picked, true); return; }
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); const n = e.key === 'ArrowUp' ? picked.previousElementSibling : picked.nextElementSibling; if (n) pickLine(n); return; }
  if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); pickLine(dupLine(picked)); return; }
  if (mod && e.key.toLowerCase() === 'c') { e.preventDefault(); navigator.clipboard.writeText(picked.innerText || '').then(() => toast('그 줄을 복사했어요.')); return; }
  if (mod && e.key.toLowerCase() === 'x') { e.preventDefault(); navigator.clipboard.writeText(picked.innerText || ''); const n = deleteLine(picked); picked = null; if (n) pickLine(n); return; }
  if (e.key === 'Escape') { e.preventDefault(); clearLine(); hideHandle(); return; }
  if (e.key === 'Enter') { e.preventDefault(); const el = picked; clearLine(); doc.focus(); setCaret(el, Infinity); return; }
  if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); return; }
  // 그냥 글자를 치면 잡기를 풀고 그 줄 끝에서 이어 쓴다
  if (e.key.length === 1 && !mod) { const el = picked; clearLine(); doc.focus(); setCaret(el, Infinity); }
}, true);
document.addEventListener('mousedown', (e) => { if (picked && !handle.contains(e.target) && !menu.contains(e.target)) clearLine(); });

// 손잡이: 줄에 마우스를 올리면 왼쪽에 ⋮⋮ (누르면 그 줄 전체 잡기 + 메뉴) 와 + (아래에 새 줄)
let handleFor = null;
let handleHide = 0;
function showHandle(el, keep = false) {
  clearTimeout(handleHide);
  handleFor = el;
  const r = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  const lineH = parseFloat(cs.lineHeight) || 26;
  const top = el.tagName === 'TABLE' || el.tagName === 'IMG' ? r.top + 4 : r.top + parseFloat(cs.paddingTop || 0) + Math.max(0, (lineH - 26) / 2);
  const left = (el.tagName === 'LI' ? el.parentNode.getBoundingClientRect().left : r.left) - 58;
  handle.style.top = `${Math.round(top)}px`;
  handle.style.left = `${Math.round(left)}px`;
  handle.hidden = false;
  handle.classList.toggle('keep', keep);
}
function hideHandle() { handle.hidden = true; handleFor = null; }
handle.innerHTML = `<button type="button" class="hd-add" title="아래에 새 줄 (누르면 / 메뉴)">${icon('plus', 15)}</button><button type="button" class="hd-grip" title="눌러서 한 줄 전체 잡기 · Esc 로도 돼요"><svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg></button>`;
handle.addEventListener('mousedown', (e) => e.preventDefault());
handle.querySelector('.hd-grip').onclick = () => { if (gripDragged) { gripDragged = false; return; } if (handleFor) { pickLine(handleFor); openLineMenu(); } };
handle.querySelector('.hd-add').onclick = () => {
  if (!handleFor) return;
  const p = document.createElement('p');
  p.innerHTML = '<br>';
  const at = handleFor.tagName === 'LI' ? handleFor.closest('ul, ol') : handleFor;
  snap('새 줄을 되돌렸어요.');
  (topOf(at) || at).after(p);
  doc.focus();
  setCaret(p, 0);
  document.execCommand('insertText', false, '/');
};
function openLineMenu() {
  const r = handle.getBoundingClientRect();
  const row = (k, t, kb) => `<button type="button" class="mi" data-k="${k}"><span class="tx">${t}</span>${kb ? `<kbd>${kb}</kbd>` : ''}</button>`;
  openMenu(`<h6>이 줄</h6>${row('del', '지우기', 'Del')}${row('dup', '복제', 'Ctrl+D')}${row('up', '위로', 'Alt+↑')}${row('down', '아래로', 'Alt+↓')}${row('copy', '글 복사', 'Ctrl+C')}<hr>
    <div class="turn">${['p', 'h1', 'h2', 'h3', 'ul', 'ol', 'check', 'blockquote'].map((k) => `<button type="button" class="chip2" data-turn="${k}">${{ p: '본문', h1: '제목1', h2: '제목2', h3: '제목3', ul: '글머리', ol: '번호', check: '체크', blockquote: '인용' }[k]}</button>`).join('')}</div>`, r.left, r.bottom + 6, 'line');
  menu.onclick = (e) => {
    const el = picked;
    if (!el) return closeMenu();
    const turn = e.target.closest('[data-turn]');
    if (turn) {
      closeMenu(); clearLine();
      snap('줄 모양 바꾸기를 되돌렸어요.');
      doc.focus(); setCaret(el, 0); applyBlock(turn.dataset.turn);
      return;
    }
    const b = e.target.closest('.mi');
    if (!b) return;
    const k = b.dataset.k;
    if (k === 'del') { closeMenu(); const n = deleteLine(el); picked = null; hideHandle(); if (n) pickLine(n); }
    else if (k === 'dup') { closeMenu(); pickLine(dupLine(el)); }
    else if (k === 'up' || k === 'down') { moveLine(el, k === 'up' ? -1 : 1); showHandle(el, true); const hr = handle.getBoundingClientRect(); place(menu, hr.left, hr.bottom + 6); }
    else if (k === 'copy') { closeMenu(); navigator.clipboard.writeText(el.innerText || '').then(() => toast('그 줄을 복사했어요.')); }
  };
}
doc.addEventListener('mousemove', (e) => {
  if (picked) return;
  const ln = lineOf(e.target);
  if (ln && ln !== handleFor) showHandle(ln);
});
$('scroll').addEventListener('mousemove', (e) => {
  if (picked || handle.contains(e.target)) return;
  if (!doc.contains(e.target)) { const pr = $('page').getBoundingClientRect(); if (e.clientX < pr.left - 20 || e.clientX > pr.right) { clearTimeout(handleHide); handleHide = setTimeout(hideHandle, 300); } }
});
$('scroll').addEventListener('scroll', () => { if (handleFor && !handle.hidden) showHandle(handleFor, handle.classList.contains('keep')); }, { passive: true });
doc.addEventListener('input', () => { if (!handle.classList.contains('keep')) hideHandle(); });

// ───────── 표: 16×16 칸 고르기로 크기 정하기 ─────────
function openGrid() {
  const r = selRange();
  savedRange = r?.cloneRange() || null;
  const rect = r ? caretRect(r) : doc.getBoundingClientRect();
  const N = 16;
  openMenu(`<h6>표 크기 <b class="g-lab">3 × 3</b></h6><div class="grid16" style="--n:${N}">${Array.from({ length: N * N }, (_, i) => `<i data-r="${Math.floor(i / N) + 1}" data-c="${(i % N) + 1}"></i>`).join('')}</div><p class="note">첫 줄은 제목 칸이 돼요. 나중에 + 로 늘릴 수 있어요.</p>`, rect.left, rect.bottom + 6, 'grid');
  const grid = menu.querySelector('.grid16');
  const lab = menu.querySelector('.g-lab');
  const paint = (R, C) => { for (const c of grid.children) c.classList.toggle('on', Number(c.dataset.r) <= R && Number(c.dataset.c) <= C); lab.textContent = `${R} × ${C}`; };
  paint(3, 3);
  grid.addEventListener('mouseover', (e) => { const c = e.target.closest('i'); if (c) paint(Number(c.dataset.r), Number(c.dataset.c)); });
  grid.addEventListener('click', (e) => {
    const c = e.target.closest('i');
    if (!c) return;
    const R = Number(c.dataset.r), C = Number(c.dataset.c);
    closeMenu(true);
    insertTable(R, C);
  });
}
function insertTable(R, C) {
  const row = (t) => `<tr>${`<${t}><br></${t}>`.repeat(C)}</tr>`;
  insertBlocks(`<table><tbody>${row('th')}${row('td').repeat(R - 1)}</tbody></table><p><br></p>`, 'first-cell');
  normalize(); queueSave();
}

// ───────── 표: 사이·바깥 + 버튼으로 행·열 추가 ─────────
const tbl = $('tbltools');
tbl.innerHTML = `<button type="button" class="tt-row" title="여기에 행 추가">${icon('plus', 12)}</button><button type="button" class="tt-col" title="여기에 열 추가">${icon('plus', 12)}</button>
  <button type="button" class="tt-bottom" title="맨 아래에 행 추가">${icon('plus', 13)}</button><button type="button" class="tt-right" title="맨 오른쪽에 열 추가">${icon('plus', 13)}</button>`;
let tblFor = null;
let rowAt = -1, colAt = -1;
let tblHide = 0;
tbl.addEventListener('mousedown', (e) => e.preventDefault());
function rowsOf(t) { return [...t.querySelectorAll('tr')]; }
function colsOf(t) { const tr = t.querySelector('tr'); return tr ? [...tr.children] : []; }
function placeTbl(t, e) {
  clearTimeout(tblHide);
  tblFor = t;
  const tr = t.getBoundingClientRect();
  const B = tbl.querySelector('.tt-bottom'), Rt = tbl.querySelector('.tt-right'), R = tbl.querySelector('.tt-row'), C = tbl.querySelector('.tt-col');
  tbl.hidden = false;
  Object.assign(B.style, { left: `${tr.left}px`, top: `${tr.bottom + 4}px`, width: `${tr.width}px` });
  Object.assign(Rt.style, { left: `${tr.right + 4}px`, top: `${tr.top}px`, height: `${tr.height}px` });
  // 마우스에서 가장 가까운 행 경계 · 열 경계
  const rows = rowsOf(t);
  const ys = [tr.top, ...rows.map((r) => r.getBoundingClientRect().bottom)];
  const cells = colsOf(t);
  const xs = [tr.left, ...cells.map((c) => c.getBoundingClientRect().right)];
  let ri = -1, ci = -1;
  if (e) {
    const nearY = ys.map((y, i) => [Math.abs(y - e.clientY), i]).sort((a, b) => a[0] - b[0])[0];
    const nearX = xs.map((x, i) => [Math.abs(x - e.clientX), i]).sort((a, b) => a[0] - b[0])[0];
    if (nearY[0] < 9 && e.clientX < tr.left + 60) ri = nearY[1];
    if (nearX[0] < 9 && e.clientY < tr.top + 40) ci = nearX[1];
    // 바깥 왼쪽·위쪽 여백에서도
    if (e.clientX < tr.left && nearY[0] < 14) ri = nearY[1];
    if (e.clientY < tr.top && nearX[0] < 14) ci = nearX[1];
  }
  rowAt = ri; colAt = ci;
  R.hidden = ri < 0; C.hidden = ci < 0;
  if (ri >= 0) Object.assign(R.style, { left: `${tr.left - 9}px`, top: `${ys[ri] - 9}px` });
  if (ci >= 0) Object.assign(C.style, { left: `${xs[ci] - 9}px`, top: `${tr.top - 9}px` });
}
function addRow(t, at) {
  snap('행 추가를 되돌렸어요.');
  const rows = rowsOf(t);
  const n = Math.max(...rows.map((r) => r.children.length));
  const nr = document.createElement('tr');
  nr.innerHTML = '<td><br></td>'.repeat(n);
  if (at >= rows.length) rows[rows.length - 1].after(nr); else rows[at].before(nr);
  queueSave();
  setCaret(nr.firstElementChild, 0);
}
function addCol(t, at) {
  snap('열 추가를 되돌렸어요.');
  for (const tr of rowsOf(t)) {
    const cells = [...tr.children];
    const head = cells.length && cells.every((c) => c.tagName === 'TH');
    const c = document.createElement(head ? 'th' : 'td');
    c.innerHTML = '<br>';
    if (at >= cells.length) tr.appendChild(c); else cells[at].before(c);
  }
  queueSave();
}
tbl.querySelector('.tt-bottom').onclick = () => { if (tblFor) { addRow(tblFor, Infinity); placeTbl(tblFor); } };
tbl.querySelector('.tt-right').onclick = () => { if (tblFor) { addCol(tblFor, Infinity); placeTbl(tblFor); } };
tbl.querySelector('.tt-row').onclick = () => { if (tblFor && rowAt >= 0) { addRow(tblFor, rowAt); placeTbl(tblFor); } };
tbl.querySelector('.tt-col').onclick = () => { if (tblFor && colAt >= 0) { addCol(tblFor, colAt); placeTbl(tblFor); } };
document.addEventListener('mousemove', (e) => {
  if (tbl.contains(e.target)) { clearTimeout(tblHide); return; }
  const t = [...doc.querySelectorAll('table')].find((x) => { const r = x.getBoundingClientRect(); return e.clientX > r.left - 34 && e.clientX < r.right + 34 && e.clientY > r.top - 34 && e.clientY < r.bottom + 34; });
  if (t) placeTbl(t, e);
  else if (!tbl.hidden) { clearTimeout(tblHide); tblHide = setTimeout(() => { tbl.hidden = true; tblFor = null; }, 250); }
}, { passive: true });
$('scroll').addEventListener('scroll', () => { if (tblFor && !tbl.hidden) placeTbl(tblFor); }, { passive: true });

// ───────── 꾹 누르기: 들어서 끌어 순서 바꾸기 · 표는 그 표만 내보내기 ─────────
// 줄(문단·제목·목록 한 칸·그림·표…)을 0.45초 꾹 누르면 들린다. 그대로 끌면 남색 선 자리로 옮겨지고,
// 움직이지 않고 떼면 표는 "이 표만 내보내기" 메뉴, 다른 줄은 한 줄 전체 잡기가 된다. 손잡이 ⋮⋮ 는 누르자마자 끌 수 있다.
const HOLD_MS = 450;
const ghost = document.createElement('div');
ghost.id = 'liftghost';
ghost.hidden = true;
document.body.appendChild(ghost);
let hold = null; // { el, x, y, timer, lifted, moved, target, after }
let gripDragged = false;
function unitOf(node) {
  const n = node?.nodeType === 3 ? node.parentNode : node;
  if (!n || !doc.contains(n) || n === doc) return null;
  const t = n.closest('table');
  if (t && doc.contains(t)) return topOf(t);
  return lineOf(n);
}
function startHold(el, e, now = false) {
  cancelHold();
  hold = { el, x: e.clientX, y: e.clientY, lifted: false, moved: false, target: null, after: false };
  if (now) lift();
  else hold.timer = setTimeout(lift, HOLD_MS);
}
function lift() {
  if (!hold) return;
  hold.lifted = true;
  clearLine(); hideHandle(); closeMenu(); fmt.hidden = true;
  getSelection().removeAllRanges();
  document.body.classList.add('lifting');
  hold.el.classList.add('lifted');
  const txt = hold.el.tagName === 'TABLE' ? `표 ${hold.el.rows.length} × ${hold.el.rows[0]?.cells.length || 0}` : hold.el.tagName === 'IMG' || (!hold.el.textContent.trim() && hold.el.querySelector('img')) ? '그림' : (hold.el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 40) || '빈 줄';
  ghost.textContent = txt;
  ghost.hidden = false;
  moveGhost(hold.x, hold.y);
  navigator.vibrate?.(8);
}
function moveGhost(x, y) { ghost.style.transform = `translate(${x + 14}px, ${y + 10}px)`; }
function cancelHold() {
  if (!hold) return;
  clearTimeout(hold.timer);
  hold.el.classList.remove('lifted');
  document.body.classList.remove('lifting');
  ghost.hidden = true;
  $('dropline').hidden = true;
  hold = null;
}
// 끌 때 놓일 곳: 같은 묶음(맨 위 블록끼리, 목록 칸끼리) 안에서 가장 가까운 경계
function dropSpot(x, y) {
  const el = hold.el;
  const sibs = [...el.parentNode.children].filter((c) => c !== el);
  if (!sibs.length) return null;
  let best = null;
  for (const c of sibs) {
    const r = c.getBoundingClientRect();
    for (const [after, yy] of [[false, r.top], [true, r.bottom]]) {
      const d = Math.abs(yy - y);
      if (!best || d < best.d) best = { c, after, d, yy, r };
    }
  }
  return best;
}
doc.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || e.pointerType === 'pen') return;
  if (e.target.closest('summary') && e.offsetX < 20) return;
  const el = unitOf(e.target);
  if (el) startHold(el, e);
});
handle.querySelector('.hd-grip').addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || !handleFor) return;
  const el = handleFor.closest('table') ? topOf(handleFor) : handleFor;
  startHold(el, e);
  clearTimeout(hold.timer); // 손잡이는 움직이기 시작하면 바로 들린다
  hold.grip = true;
});
document.addEventListener('pointermove', (e) => {
  if (!hold) return;
  const far = Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 6;
  if (!hold.lifted) {
    if (!far) return;
    // 손잡이에서 시작했으면 바로 들기, 본문에서는 꾹 누르기 전에 움직이면 보통 글 고르기
    if (hold.grip) { gripDragged = true; lift(); } else { cancelHold(); return; }
  }
  e.preventDefault();
  getSelection().removeAllRanges();
  if (far) hold.moved = true;
  moveGhost(e.clientX, e.clientY);
  const s = dropSpot(e.clientX, e.clientY);
  const line = $('dropline');
  if (!s) { line.hidden = true; hold.target = null; return; }
  hold.target = s.c; hold.after = s.after;
  const box = hold.el.tagName === 'LI' ? hold.el.parentNode.getBoundingClientRect() : s.r;
  line.style.top = `${s.yy - 1}px`;
  line.style.left = `${box.left}px`;
  line.style.width = `${Math.max(box.width, 80)}px`;
  line.hidden = false;
  // 화면 끝 가까이 끌면 따라 내려가기
  const sc = $('scroll');
  if (e.clientY > innerHeight - 50) sc.scrollBy(0, 14); else if (e.clientY < 90) sc.scrollBy(0, -14);
}, { passive: false });
document.addEventListener('pointerup', (e) => {
  if (!hold) return;
  const h = hold;
  if (!h.lifted) { cancelHold(); return; }
  e.preventDefault();
  const { el, target, after, moved } = h;
  cancelHold();
  if (moved && target && target !== el && (after ? target.nextElementSibling : target.previousElementSibling) !== el) {
    snap('옮기기를 되돌렸어요.');
    if (after) target.after(el); else target.before(el);
    normalize(); queueSave(); renderOutline();
    el.classList.add('landed');
    setTimeout(() => el.classList.remove('landed'), 400);
    toast('옮겼어요. Ctrl+Z로 되돌릴 수 있어요.');
  } else if (!moved && el.tagName === 'TABLE') {
    openTableMenu(el, e.clientX, e.clientY);
  } else if (!moved) {
    pickLine(el);
  }
});
document.addEventListener('pointercancel', cancelHold);
document.addEventListener('keydown', (e) => { if (hold?.lifted && e.key === 'Escape') { e.preventDefault(); cancelHold(); } }, true);
// 꾹 누르는 중 브라우저 기본 끌기·오른쪽 메뉴 막기
doc.addEventListener('dragstart', (e) => { if (hold?.lifted) e.preventDefault(); });
doc.addEventListener('contextmenu', (e) => { if (hold?.lifted) e.preventDefault(); });

// 이 표만 내보내기
function tableCells(t) { return [...t.rows].map((r) => [...r.cells].map((c) => (c.innerText || '').replace(/\r/g, '').trim())); }
function openTableMenu(t, x, y) {
  const row = (k, ic, tt, sm) => `<button type="button" class="mi" data-k="${k}"><span class="ic">${ic}</span><span class="tx">${tt}<small>${sm}</small></span></button>`;
  openMenu(`<h6>이 표만 · ${t.rows.length} × ${t.rows[0]?.cells.length || 0}</h6>
    ${row('copy', icon('copy', 15), '표 복사', '엑셀 · 구글 시트 · 노션에 바로 붙여 넣기')}
    ${row('csv', 'CSV', '엑셀 파일 (CSV)', '엑셀 · 구글 시트에서 열려요')}
    ${row('docx', 'W', 'Word', '표만 들어 있는 .docx')}
    ${row('md', 'MD', '마크다운', '노션 · 깃허브 표')}
    <hr><p class="note">꾹 누른 채 끌면 표 자리를 옮길 수 있어요.</p>`, x - 20, y + 12, 'tblx');
  menu.onclick = async (e) => {
    const b = e.target.closest('.mi');
    if (!b) return;
    closeMenu();
    const k = b.dataset.k;
    const name = `${fileName()} 표`;
    const root = document.createElement('div');
    root.appendChild(t.cloneNode(true));
    const cells = tableCells(t);
    try {
      if (k === 'copy') {
        const tsv = cells.map((r) => r.map((c) => (/[\t\n"]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join('\t')).join('\n');
        await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([root.innerHTML], { type: 'text/html' }), 'text/plain': new Blob([tsv], { type: 'text/plain' }) })]);
        toast('표를 복사했어요. 엑셀·시트에 붙여 넣으면 칸이 그대로 들어가요.');
      } else if (k === 'csv') {
        const csv = cells.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\r\n');
        download(new Blob(['﻿', csv], { type: 'text/csv;charset=utf-8' }), 'csv', name);
        toast('표를 CSV로 받았어요. 엑셀에서 바로 열려요.');
      } else if (k === 'docx') {
        download(await toDocx(root, ''), 'docx', name);
        toast('표를 Word 파일로 받았어요.');
      } else if (k === 'md') {
        download(new Blob([toMarkdown(root, '')], { type: 'text/markdown;charset=utf-8' }), 'md', name);
        toast('표를 마크다운으로 받았어요.');
      }
    } catch (err) {
      toast(`내보내지 못했어요: ${err?.message || err}`);
    }
  };
}

// ── 연결 (제텔카스텐): 글 아래에 이 글이 가리키는 것 · 이 글을 가리키는 메모·글 ──
// 본문에 [[제목]] 이라고 쓰면 그 메모·긴 글로 이어진다 (저장되면 반영)
let linksT = 0;
async function renderLinks() {
  const box = $('zk-back');
  if (!box || !cur) return;
  const g = await buildGraph().catch(() => null);
  if (!g) return;
  const key = `w:${cur.id}`;
  const { out, back } = neighborsOf(g, key);
  const linked = [...out, ...back.filter((x) => x.via === 'button')];
  const pointed = back.filter((x) => x.via === 'typed' && !out.some((o) => o.key === x.key));
  if (!linked.length && !pointed.length) { box.hidden = true; return; }
  const chip = (n) => `<button type="button" class="zk-wchip" data-k="${n.key}" title="${esc(n.sub || n.title)}">${icon(n.kind === 'w' ? 'writing' : 'memo', 13)}<span>${esc(n.title)}</span></button>`;
  box.hidden = false;
  box.innerHTML = `
    ${linked.length ? `<div class="zk-wrow"><span class="zk-wh">${icon('link', 13)}연결</span>${linked.map(chip).join('')}</div>` : ''}
    ${pointed.length ? `<div class="zk-wrow"><span class="zk-wh">이 글을 가리키는 글 <i>${pointed.length}</i></span>${pointed.map(chip).join('')}</div>` : ''}
    <button type="button" class="zk-wmap">${icon('mindmap', 13)}연결 지도 보기</button>`;
  for (const b of box.querySelectorAll('.zk-wchip')) b.onclick = () => {
    const k = b.dataset.k;
    if (k.startsWith('w:')) location.hash = k.slice(2);
    else toast(b.title);
  };
  box.querySelector('.zk-wmap').onclick = async () => { const r = await buildLinkMap(key); if (r?.error) toast(r.error); };
}
chrome.storage.onChanged.addListener((c, a) => {
  if (a === 'local' && (c.memos || c.noteLinks || c.writings)) { clearTimeout(linksT); linksT = setTimeout(renderLinks, 400); }
});

// 패널 계산기의 그래프 → 지금 열려 있는 글의 커서 자리에 그림으로 넣기 ('writerInbox' = [{ doc, html, at }])
// (이 화면이 글을 저장하므로 패널이 글을 직접 고치지 않고 여기에 맡긴다. 가져가면 목록에서 지워서 패널이 알 수 있다)
let inboxBusy = false;
async function takeWriterInbox() {
  if (inboxBusy || !cur) return;
  inboxBusy = true;
  try {
    const { writerInbox = [] } = await chrome.storage.local.get('writerInbox');
    const mine = writerInbox.filter((x) => x.doc === cur.id && /^<img src="data:image\/png;base64,[A-Za-z0-9+/=]+" alt="[^"<>]*">$/.test(x.html || ''));
    if (!mine.length) return;
    await chrome.storage.local.set({ writerInbox: writerInbox.filter((x) => !mine.includes(x)) });
    doc.focus();
    if (savedRange && !selRange()) { getSelection().removeAllRanges(); getSelection().addRange(savedRange); }
    else if (!selRange()) placeCaretEnd();
    for (const x of mine) insertSmart(x.html);
    normalize();
    queueSave();
    renderOutline();
    toast('계산기 그래프를 넣었어요.');
  } finally { inboxBusy = false; }
}
chrome.storage.onChanged.addListener((c, a) => { if (a === 'local' && c.writerInbox && (c.writerInbox.newValue || []).length) takeWriterInbox(); });
