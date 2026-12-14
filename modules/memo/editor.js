// 메모 글 꾸미기 (패널 전용): 굵게 · 기울임 · 크기 3단계 · 목록 · 체크 · 인용 · 표 + 노션식 자동 서식.
//  표: 막대의 표 버튼 → 칸 수 고르기. 표 안에서 Tab / Shift+Tab = 다음 / 앞 칸 (마지막 칸에서 Tab = 줄 추가)
//  "- " / "* " → 점 목록, "1. " → 번호 목록, "[] " → 체크 목록, "> " → 인용, "# " → 큰 글씨
//  Tab / Shift+Tab → 목록 들여쓰기 / 내어쓰기, Ctrl+B · Ctrl+I, Ctrl+Enter 저장, Esc 취소
import { icon } from '../../ui/icons.js';
import { tidyRegion } from './sheetfile.js';

// ── 허용하는 태그·속성만 남긴다 (붙여 넣은 웹 글의 스타일·스크립트는 버림) ──
const KEEP = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'S', 'BR', 'DIV', 'P', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'FONT', 'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TH', 'TD']);
const SPAN_MAX = 20;
const RENAME = { STRONG: 'b', EM: 'i', P: 'div' };
const HTML_MAX = 20000;

export function sanitize(html) {
  const doc = new DOMParser().parseFromString(`<body>${String(html || '').slice(0, HTML_MAX * 2)}</body>`, 'text/html');
  const walk = (src, dst) => {
    for (const n of [...src.childNodes]) {
      if (n.nodeType === 3) { dst.appendChild(document.createTextNode(n.textContent)); continue; }
      if (n.nodeType !== 1) continue;
      if (!KEEP.has(n.tagName)) { walk(n, dst); continue; } // 태그만 버리고 글은 살림
      const el = document.createElement(RENAME[n.tagName] || n.tagName.toLowerCase());
      if (n.tagName === 'FONT' && ['2', '3', '5'].includes(n.getAttribute('size'))) el.setAttribute('size', n.getAttribute('size'));
      if (n.tagName === 'UL' && n.hasAttribute('data-check')) el.setAttribute('data-check', '1');
      if (n.tagName === 'LI' && n.getAttribute('data-done') === '1') el.setAttribute('data-done', '1');
      if (n.tagName === 'TD' || n.tagName === 'TH') {
        for (const a of ['colspan', 'rowspan']) {
          const v = Math.min(SPAN_MAX, parseInt(n.getAttribute(a), 10) || 1);
          if (v > 1) el.setAttribute(a, String(v));
        }
      }
      walk(n, el);
      dst.appendChild(el);
    }
  };
  const out = document.createElement('div');
  walk(doc.body, out);
  return out.innerHTML.slice(0, HTML_MAX);
}

// 꾸민 글 → 검색·퀴즈·할 일에 쓰는 맨 글자
export function toText(html) {
  const d = document.createElement('div');
  d.innerHTML = sanitize(html);
  for (const li of d.querySelectorAll('ul[data-check] > li')) li.prepend(li.dataset.done ? '☑ ' : '☐ ');
  for (const li of d.querySelectorAll('ul:not([data-check]) > li')) li.prepend('• ');
  for (const ol of d.querySelectorAll('ol')) [...ol.children].forEach((li, i) => li.prepend(`${i + 1}. `));
  // 표: 한 줄에 "칸 | 칸"
  for (const tr of d.querySelectorAll('tr')) {
    const line = [...tr.children].map((c) => c.textContent.replace(/\s+/g, ' ').trim()).join(' | ');
    if (!line.replace(/[|\s]/g, '')) { tr.remove(); continue; } // 빈 줄은 빼기
    tr.replaceWith(Object.assign(document.createElement('div'), { textContent: line }));
  }
  for (const t of d.querySelectorAll('table, thead, tbody, tfoot')) t.replaceWith(...t.childNodes);
  for (const el of d.querySelectorAll('br')) el.after('\n');
  for (const el of d.querySelectorAll('div, li, blockquote, ul, ol')) { el.before('\n'); el.after('\n'); }
  return d.textContent.replace(/[ \t]*\n\s*\n+/g, '\n').trim();
}

// 맨 글자 메모 → 편집기에 넣을 HTML
export function textToHTML(text) {
  const d = document.createElement('div');
  d.textContent = String(text || '');
  return d.innerHTML.replace(/\n/g, '<br>');
}

// 탭으로 나뉜 여러 칸 글인지 (엑셀·구글 시트 복사)
function tsvLike(t) {
  const lines = String(t || '').replace(/\r/g, '').replace(/\n+$/, '').split('\n');
  return lines.some((l) => l.includes('\t')) && lines.every((l) => l.split('\t').length <= 30) && lines.length <= 200;
}
function tsvToTable(t) {
  const esc = (x) => x.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  // 시트를 통째로 복사해도 채워진 표 영역만 남긴다
  const grid = tidyRegion(String(t).replace(/\r/g, '').replace(/\n+$/, '').split('\n').slice(0, 400).map((l) => l.split('\t')));
  const rows = (grid.length ? grid : [[String(t)]]).slice(0, 80).map((r) => r.join('\t'));
  const n = Math.max(...rows.map((r) => r.split('\t').length));
  return `<table><tbody>${rows.map((r) => { const c = r.split('\t'); while (c.length < n) c.push(''); return `<tr>${c.map((x) => `<td>${esc(x.replace(/^"|"$/g, '').trim()) || '<br>'}</td>`).join('')}</tr>`; }).join('')}</tbody></table>`;
}

// 체크 목록의 네모 칸을 눌렀는지 (li 왼쪽 22px)
export function checkHit(e) {
  const li = e.target.closest?.('ul[data-check] > li');
  if (!li) return null;
  const x = e.clientX - li.getBoundingClientRect().left;
  return x >= -4 && x <= 22 ? li : null;
}

const exec = (cmd, val = null) => document.execCommand(cmd, false, val);
const blockOf = (node, root) => {
  let n = node.nodeType === 3 ? node.parentNode : node;
  while (n && n !== root && !/^(DIV|LI|BLOCKQUOTE)$/.test(n.tagName)) n = n.parentNode;
  return n || root;
};

// 편집기 만들기. 돌려줌: { el, html(), text(), focus(), clear() }
export function mountEditor(host, { html = '', placeholder = '', onSave, onCancel, onShot, compact = false }) {
  host.classList.add('mm-ed');
  if (compact) host.classList.add('compact');
  host.innerHTML = `
    <div class="mm-tb" role="toolbar" aria-label="글 꾸미기">
      <button type="button" data-c="bold" title="굵게 (Ctrl+B)"><b>B</b></button>
      <button type="button" data-c="italic" title="기울임 (Ctrl+I)"><i>I</i></button>
      <span class="mm-tb-sep"></span>
      <span class="mm-sz" title="글자 크기">
        <button type="button" data-s="2" title="작게">가</button><button type="button" data-s="3" title="보통">가</button><button type="button" data-s="5" title="크게">가</button>
      </span>
      <span class="mm-tb-sep"></span>
      <button type="button" data-c="ul" title="점 목록 ( - 띄어쓰기)">${LIST_UL}</button>
      <button type="button" data-c="ol" title="번호 목록 ( 1. 띄어쓰기)">${LIST_OL}</button>
      <button type="button" data-c="check" title="체크 목록 ( [] 띄어쓰기)">${LIST_CK}</button>
      <button type="button" data-c="table" class="mm-tb-table" title="표 넣기">${icon('table', 15)}</button>
      ${onShot ? `<button type="button" data-c="shot" class="mm-tb-shot" title="스크린샷 붙이기">${icon('camera', 15)}</button>` : ''}
    </div>
    <div class="mm-tbl-tools" hidden>
      <button type="button" data-t="row" title="아래에 줄 추가">줄 +</button>
      <button type="button" data-t="col" title="오른쪽에 칸 추가">칸 +</button>
      <button type="button" data-t="delrow" title="이 줄 지우기">줄 −</button>
      <button type="button" data-t="delcol" title="이 칸 지우기">칸 −</button>
      <button type="button" data-t="head" title="첫 줄을 제목 줄로 / 보통 줄로">제목 줄</button>
      <button type="button" data-t="drop" class="mm-tbl-del" title="표 지우기">${icon('trash', 13)}</button>
    </div>
    <div class="mm-area" contenteditable="true" spellcheck="false" data-ph="${placeholder}"></div>`;
  const area = host.querySelector('.mm-area');
  const tblTools = host.querySelector('.mm-tbl-tools');
  area.innerHTML = sanitize(html);
  exec('styleWithCSS', false);
  exec('defaultParagraphSeparator', 'div');

  const fixEmpty = () => { if (!area.textContent.trim() && !area.querySelector('li, table')) area.innerHTML = ''; };
  const sync = () => {
    // 지금 커서 자리의 굵게·기울임·크기를 막대에 표시
    for (const b of host.querySelectorAll('[data-c="bold"], [data-c="italic"]')) b.classList.toggle('on', document.queryCommandState(b.dataset.c));
    // 크기는 커서 자리 글자의 실제 px로 판단 (기본 13px = 보통)
    const n = getSelection().anchorNode;
    const px = area.contains(n) ? parseFloat(getComputedStyle(n.nodeType === 3 ? n.parentNode : n).fontSize) : 13;
    const size = px < 12.5 ? '2' : px > 14.5 ? '5' : '3';
    for (const b of host.querySelectorAll('[data-s]')) b.classList.toggle('on', b.dataset.s === size);
    // 표 안에 있으면 표 도구 줄을 보인다
    const cell = cellAt();
    tblTools.hidden = !cell;
    host.querySelector('.mm-tb-table').classList.toggle('on', Boolean(cell));
    if (cell) lastCell = cell;
  };
  let lastCell = null;
  const cellAt = () => {
    const n = getSelection().anchorNode;
    if (!n || !area.contains(n)) return null;
    const el = n.nodeType === 3 ? n.parentNode : n;
    const c = el.closest?.('td, th');
    return c && area.contains(c) ? c : null;
  };
  const caretIn = (cell, end = false) => {
    const r = document.createRange();
    r.selectNodeContents(cell);
    r.collapse(!end);
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
  };
  const newCell = (tag = 'td') => { const c = document.createElement(tag); c.appendChild(document.createElement('br')); return c; };
  const tableOp = (op) => {
    const cell = cellAt() || (lastCell?.isConnected ? lastCell : null);
    if (!cell) return;
    const tr = cell.parentElement;
    const table = cell.closest('table');
    const rows = [...table.rows];
    const ci = [...tr.children].indexOf(cell);
    if (op === 'row') {
      const nr = document.createElement('tr');
      for (let i = 0; i < Math.max(1, tr.children.length); i++) nr.appendChild(newCell());
      tr.after(nr);
      caretIn(nr.children[Math.min(ci, nr.children.length - 1)]);
    } else if (op === 'col') {
      for (const r of rows) { const ref = r.children[Math.min(ci, r.children.length - 1)]; const c = newCell(r === rows[0] && ref?.tagName === 'TH' ? 'th' : 'td'); if (ref) ref.after(c); else r.appendChild(c); }
      caretIn(tr.children[ci + 1] || cell);
    } else if (op === 'delrow') {
      if (rows.length <= 1) return tableOp('drop');
      const next = tr.nextElementSibling || tr.previousElementSibling;
      tr.remove();
      caretIn(next.children[Math.min(ci, next.children.length - 1)] || next.children[0]);
    } else if (op === 'delcol') {
      if (tr.children.length <= 1) return tableOp('drop');
      for (const r of rows) r.children[Math.min(ci, r.children.length - 1)]?.remove();
      caretIn(tr.children[Math.max(0, ci - 1)]);
    } else if (op === 'head') {
      const first = rows[0];
      const toTh = [...first.children].some((c) => c.tagName === 'TD');
      for (const c of [...first.children]) {
        const n = document.createElement(toTh ? 'th' : 'td');
        for (const a of ['colspan', 'rowspan']) if (c.hasAttribute(a)) n.setAttribute(a, c.getAttribute(a));
        n.append(...c.childNodes);
        c.replaceWith(n);
      }
    } else if (op === 'drop') {
      const after = document.createElement('div');
      after.appendChild(document.createElement('br'));
      table.replaceWith(after);
      caretIn(after);
    }
    sync();
  };
  for (const b of tblTools.querySelectorAll('[data-t]')) {
    b.onmousedown = (e) => e.preventDefault();
    b.onclick = () => { area.focus(); tableOp(b.dataset.t); };
  }

  // 표 크기 고르기 (마우스로 칸을 훑어 고르는 격자)
  let picker = null;
  const closePicker = () => { picker?.remove(); picker = null; document.removeEventListener('mousedown', outPicker, true); };
  const outPicker = (e) => { if (picker && !picker.contains(e.target) && !e.target.closest?.('.mm-tb-table')) closePicker(); };
  let savedRange = null;
  const openPicker = () => {
    if (picker) return closePicker();
    const cur = getSelection();
    savedRange = cur.rangeCount && area.contains(cur.anchorNode) ? cur.getRangeAt(0).cloneRange() : null;
    const N = 6;
    picker = document.createElement('div');
    picker.className = 'mm-grid-pick';
    picker.innerHTML = `<div class="mm-grid">${Array.from({ length: N * N }, (_, i) => `<i data-r="${Math.floor(i / N) + 1}" data-c="${(i % N) + 1}"></i>`).join('')}</div><span class="mm-grid-n">표 크기 고르기</span>`;
    host.querySelector('.mm-tb').after(picker);
    const label = picker.querySelector('.mm-grid-n');
    const cells = [...picker.querySelectorAll('i')];
    let pick = [3, 3];
    const paint = (r, c) => { pick = [r, c]; for (const x of cells) x.classList.toggle('on', Number(x.dataset.r) <= r && Number(x.dataset.c) <= c); label.textContent = `${r}줄 × ${c}칸`; };
    paint(3, 3);
    for (const x of cells) {
      x.onmouseenter = () => paint(Number(x.dataset.r), Number(x.dataset.c));
      x.onmousedown = (e) => e.preventDefault();
      x.onclick = () => { closePicker(); insertTable(...pick); };
    }
    setTimeout(() => document.addEventListener('mousedown', outPicker, true), 0);
  };
  const insertTable = (r, c) => {
    area.focus();
    // 커서를 쓰던 자리로 (없으면 글 끝)
    const s2 = getSelection();
    if (savedRange) { s2.removeAllRanges(); s2.addRange(savedRange); }
    else if (!area.contains(s2.anchorNode)) { const rg = document.createRange(); rg.selectNodeContents(area); rg.collapse(false); s2.removeAllRanges(); s2.addRange(rg); }
    const head = `<tr>${'<th><br></th>'.repeat(c)}</tr>`;
    const body = `<tr>${'<td><br></td>'.repeat(c)}</tr>`.repeat(Math.max(0, r - 1));
    exec('insertHTML', `<table><tbody>${head}${body}</tbody></table><div><br></div>`);
    // 첫 칸으로 커서
    const tables = area.querySelectorAll('table');
    const t = [...tables].find((x) => x.contains(getSelection().anchorNode)) || tables[tables.length - 1];
    if (t) caretIn(t.rows[0].cells[0]);
    sync();
  };

  const makeCheck = () => {
    if (!blockOf(getSelection().anchorNode, area).closest?.('ul')) exec('insertUnorderedList');
    blockOf(getSelection().anchorNode, area).closest?.('ul')?.setAttribute('data-check', '1');
  };
  const run = (c) => {
    area.focus();
    if (c === 'bold' || c === 'italic') exec(c);
    else if (c === 'ul') exec('insertUnorderedList');
    else if (c === 'ol') exec('insertOrderedList');
    else if (c === 'check') makeCheck();
    else if (c === 'table') openPicker();
    else if (c === 'shot') onShot?.();
    sync();
  };
  for (const b of host.querySelectorAll('[data-c]')) {
    b.onmousedown = (e) => e.preventDefault(); // 글 선택이 풀리지 않게
    b.onclick = () => run(b.dataset.c);
  }
  for (const b of host.querySelectorAll('[data-s]')) {
    b.onmousedown = (e) => e.preventDefault();
    b.onclick = () => { area.focus(); exec('fontSize', b.dataset.s); sync(); };
  }

  // 노션식 자동 서식: 줄 맨 앞에 기호 + 띄어쓰기
  const SHORT = [
    [/^[-*•]$/, () => exec('insertUnorderedList')],
    [/^1[.)]$/, () => exec('insertOrderedList')],
    [/^\[\s?\]$/, makeCheck],
    [/^>$/, () => exec('formatBlock', 'blockquote')],
    [/^#$/, () => exec('fontSize', '5')]
  ];
  area.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'Escape') { e.preventDefault(); onCancel?.(); return; }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); onSave?.(); return; }
    if (e.key === 'Enter' && !e.shiftKey) {
      // 인용·큰 글씨 다음 줄은 보통 글로 (노션처럼)
      setTimeout(() => {
        const b = blockOf(getSelection().anchorNode, area);
        if (b.textContent) return;
        const q = b.closest?.('blockquote');
        if (q && !b.closest('li') && !q.textContent) {
          const div = document.createElement('div');
          div.appendChild(document.createElement('br'));
          q.replaceWith(div);
          const r = document.createRange(); r.setStart(div, 0); r.collapse(true);
          const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
        }
        const n = getSelection().anchorNode;
        if (n && parseFloat(getComputedStyle(n.nodeType === 3 ? n.parentNode : n).fontSize) > 14.5) exec('fontSize', '3');
        sync();
      }, 0);
    }
    if (e.key === 'Tab' && cellAt()) {
      // 표 안: 다음 / 앞 칸으로. 마지막 칸에서 Tab 이면 줄 하나 더
      e.preventDefault();
      const cell = cellAt();
      const all = [...cell.closest('table').querySelectorAll('td, th')];
      const i = all.indexOf(cell);
      if (e.shiftKey) { if (i > 0) caretIn(all[i - 1], true); }
      else if (i < all.length - 1) caretIn(all[i + 1], true);
      else tableOp('row');
      sync();
      return;
    }
    if (e.key === 'Tab') {
      const inList = blockOf(getSelection().anchorNode, area).closest?.('li');
      if (inList) { e.preventDefault(); exec(e.shiftKey ? 'outdent' : 'indent'); }
      return;
    }
    if (e.key !== ' ') return;
    const sel = getSelection();
    if (!sel.isCollapsed || !sel.rangeCount) return;
    const block = blockOf(sel.anchorNode, area);
    const r = document.createRange();
    r.setStart(block, 0);
    r.setEnd(sel.anchorNode, sel.anchorOffset);
    const typed = r.toString();
    const hit = SHORT.find(([re]) => re.test(typed));
    if (!hit) return;
    if (block.tagName === 'LI' && !/^[>#]$/.test(typed)) return; // 이미 목록 안이면 그대로
    e.preventDefault();
    for (let i = 0; i < typed.length; i++) exec('delete');
    hit[1]();
    sync();
  });
  area.addEventListener('input', () => { fixEmpty(); sync(); });
  area.addEventListener('keyup', sync);
  area.addEventListener('mouseup', sync);
  // 체크 칸 누르기
  area.addEventListener('mousedown', (e) => {
    const li = checkHit(e);
    if (!li) return;
    e.preventDefault();
    if (li.dataset.done) delete li.dataset.done; else li.dataset.done = '1';
  });
  // 붙여 넣기: 꾸밈은 허용한 것만
  area.addEventListener('paste', (e) => {
    const h = e.clipboardData.getData('text/html');
    const t = e.clipboardData.getData('text/plain');
    e.preventDefault();
    // 스프레드시트에서 복사한 셀(탭으로 나뉜 글)은 표로
    if (!/<table/i.test(h) && tsvLike(t)) { exec('insertHTML', `${tsvToTable(t)}<div><br></div>`); return; }
    exec('insertHTML', h ? sanitize(h) : textToHTML(t));
  });

  return {
    el: area,
    html: () => { fixEmpty(); return sanitize(area.innerHTML); },
    text: () => toText(area.innerHTML),
    focus: () => {
      area.focus();
      const r = document.createRange(); r.selectNodeContents(area); r.collapse(false);
      const s = getSelection(); s.removeAllRanges(); s.addRange(r);
      sync();
    },
    clear: () => { area.innerHTML = ''; }
  };
}

const svg = (d) => `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const LIST_UL = svg('<path d="M9 6.5h11M9 12h11M9 17.5h11"/><circle cx="4.5" cy="6.5" r=".9" fill="currentColor"/><circle cx="4.5" cy="12" r=".9" fill="currentColor"/><circle cx="4.5" cy="17.5" r=".9" fill="currentColor"/>');
const LIST_OL = svg('<path d="M10 6.5h10M10 12h10M10 17.5h10M4 5l1.5-1v5M3.8 14.2c.4-.8 2.4-.9 2.4.4 0 .9-2.4 2-2.4 2.9h2.5"/>');
const LIST_CK = svg('<rect x="3.5" y="4.5" width="6" height="6" rx="1.6"/><path d="m4.8 7.6 1.3 1.3 2.2-2.4M13 7.5h7.5M3.5 15.5h6v6h-6zM13 18.5h7.5"/>');
