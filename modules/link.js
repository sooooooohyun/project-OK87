// 기능끼리 이어 주는 작은 도구 (패널 안에서만 씀)
//  sendTo('charcount', { text })  → 그 카드를 열고(패널이 'ok87:open'을 받아서) 데이터를 건네준다
//  takeFor('charcount')           → 카드가 그려질 때 건네받은 데이터를 한 번만 꺼낸다
//  pickMemo(anchor)               → 메모 고르기 창. 고른 메모의 맨 글자(꾸밈 없는 text)를 돌려준다
//  saveMemo(text, extra)          → 메모로 저장
import { loadMemos, addMemo } from './memo/store.js';
import { icon } from '../ui/icons.js';

const inbox = new Map();
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function sendTo(id, data = null) {
  if (data) inbox.set(id, data);
  window.dispatchEvent(new CustomEvent('ok87:open', { detail: { id } }));
}
export function takeFor(id) {
  const d = inbox.get(id);
  inbox.delete(id);
  return d || null;
}

// 메모의 맨 글자 (꾸민 글이어도 text 칸은 꾸밈 없는 글)
export const memoText = (m) => String(m?.text || '').replace(/ /g, ' ').trim();

export async function saveMemo(text, extra = {}) {
  return addMemo({ text: String(text || '').trim(), ...extra });
}

// 버튼을 잠깐 "✓ 저장됨"으로 바꿨다 되돌린다
export function flashDone(btn, label = '저장됨') {
  if (!btn) return;
  const old = btn.innerHTML;
  btn.innerHTML = `${icon('check', 13, 2.6)}${label}`;
  btn.classList.add('done');
  btn.disabled = true;
  setTimeout(() => { if (btn.isConnected) { btn.innerHTML = old; btn.classList.remove('done'); btn.disabled = false; } }, 1400);
}

// ── 메모 고르기 창: 버튼 아래로 스르륵 펼쳐지는 카드 (검색 + 최근 메모) ──
let openSheet = null;
export function pickMemo(anchor) {
  openSheet?.close(null);
  return new Promise(async (resolve) => {
    const memos = (await loadMemos()).filter((m) => memoText(m));
    const sheet = document.createElement('div');
    sheet.className = 'lk-sheet';
    sheet.innerHTML = `
      <div class="lk-top"><span>${icon('memo', 14)}메모에서 가져오기</span><button type="button" class="lk-x" title="닫기">${icon('close', 14, 2.4)}</button></div>
      ${memos.length > 4 ? `<label class="lk-search">${icon('search', 13)}<input type="search" placeholder="메모 찾기" maxlength="40"></label>` : ''}
      <ul class="lk-list"></ul>`;
    const ul = sheet.querySelector('.lk-list');
    const draw = (q = '') => {
      const low = q.trim().toLowerCase();
      const list = memos.filter((m) => !low || memoText(m).toLowerCase().includes(low)).slice(0, 30);
      ul.innerHTML = list.length
        ? list.map((m, i) => `<li><button type="button" data-id="${m.id}" style="--i:${Math.min(i, 8)}">
            ${m.pinned ? `<i class="lk-pin">${icon('pin', 11, 2.4)}</i>` : ''}<span>${esc(memoText(m).slice(0, 90))}</span>
            <small>${memoText(m).length.toLocaleString()}자</small></button></li>`).join('')
        : `<li class="lk-none">${memos.length ? '찾는 메모가 없어요' : '아직 글이 있는 메모가 없어요'}</li>`;
    };
    draw();
    const close = (val) => {
      if (openSheet !== ctl) return;
      openSheet = null;
      document.removeEventListener('pointerdown', outside, true);
      sheet.classList.add('out');
      setTimeout(() => sheet.remove(), 160);
      resolve(val);
    };
    const ctl = { close };
    openSheet = ctl;
    const outside = (e) => { if (!sheet.contains(e.target) && e.target !== anchor && !anchor.contains(e.target)) close(null); };
    ul.onclick = (e) => {
      const b = e.target.closest('button[data-id]');
      if (b) close(memoText(memos.find((m) => m.id === b.dataset.id)));
    };
    sheet.querySelector('.lk-x').onclick = () => close(null);
    const s = sheet.querySelector('.lk-search input');
    if (s) s.oninput = () => draw(s.value);
    sheet.onkeydown = (e) => { if (e.key === 'Escape') close(null); };
    // 버튼이 들어 있는 줄 바로 아래에 붙인다
    const host = anchor.closest('[data-lk-host]') || anchor.parentElement;
    host.after(sheet);
    setTimeout(() => document.addEventListener('pointerdown', outside, true), 0);
    (s || sheet.querySelector('button[data-id]'))?.focus({ preventScroll: true });
  });
}
