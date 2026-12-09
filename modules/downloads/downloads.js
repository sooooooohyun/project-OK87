// 다운로드 정리: 최근 다운로드를 살펴보고 정리할 만한 것을 알려 준다.
// 말로 찾은 후보("아까 받은 거 지워 줘")는 storage 'dlPick'에 있고, 이 카드 맨 위에 보여 준다.
// 파일 삭제는 사용자가 고르고 확인 창에서 "삭제"를 눌렀을 때만 한다. "기록만 지우기"는 Chrome 기록만 지우고 파일은 둔다.
import { section, button, note, esc, okConfirm } from '../ui.js';
import { icon } from '../../ui/icons.js';

const state = { open: false };
let box = null;
let listening = false;
const DAYS = 30;
const BIG = 100 * 1024 * 1024;
const PICK_TTL = 30 * 60000; // 말로 찾은 후보는 30분 동안만 보여 준다

const mb = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);
const ago = (iso) => {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return '방금';
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  return `${Math.floor(s / 86400)}일 전`;
};

async function analyze(out) {
  const since = new Date(Date.now() - DAYS * 86400000).toISOString();
  const items = (await chrome.downloads.search({ startedAfter: since, state: 'complete', limit: 500 }))
    .filter((d) => d.exists !== false);
  if (!items.length) { out.replaceChildren(note(`최근 ${DAYS}일 동안 다운로드한 파일이 없어요.`)); return; }
  const name = (d) => d.filename.split(/[\\/]/).pop();
  const installers = items.filter((d) => /\.(exe|msi|dmg|pkg)$/i.test(name(d)) && Date.now() - new Date(d.startTime) > 7 * 86400000);
  const copies = items.filter((d) => /\(\d+\)\.[^.]+$/.test(name(d)));
  const big = items.filter((d) => d.fileSize >= BIG);
  const total = items.reduce((s, d) => s + (d.fileSize || 0), 0);

  out.replaceChildren(note(`최근 ${DAYS}일: 파일 ${items.length}개, ${mb(total)}`));
  const groups = [
    ['설치 끝난 지 오래된 설치 파일', installers],
    ['같은 파일을 또 받은 것 (1), (2)…', copies],
    [`100MB 넘는 큰 파일`, big]
  ];
  for (const [title, list] of groups) {
    if (!list.length) continue;
    const h = note(`• ${title} ${list.length}개`);
    const ul = document.createElement('ul');
    ul.className = 'todo-list';
    for (const d of list.slice(0, 10)) {
      const li = document.createElement('li');
      li.className = 'todo-row';
      const span = Object.assign(document.createElement('span'), { className: 'todo-text', textContent: `${name(d)} (${mb(d.fileSize || 0)})` });
      li.append(span,
        button('폴더', () => chrome.downloads.show(d.id), '파일이 있는 폴더 열기'),
        button('목록에서 지우기', async () => { await chrome.downloads.erase({ id: d.id }); li.remove(); }, '파일은 그대로, 기록만 지워요'));
      ul.appendChild(li);
    }
    out.append(h, ul);
  }
  if (!installers.length && !copies.length && !big.length) out.append(note('정리할 만한 파일이 없어요.'));
  else out.append(note('파일을 지우려면 "중복된 거 지워 줘"처럼 말씀하십시오. 고르고 확인한 뒤에만 지웁니다.'));
}

// ── 말로 찾은 후보 ──
async function loadPick() {
  const { dlPick } = await chrome.storage.local.get('dlPick');
  return dlPick && Date.now() - (dlPick.at || 0) < PICK_TTL ? dlPick : null;
}
const savePick = (p) => (p && p.items.length ? chrome.storage.local.set({ dlPick: p }) : chrome.storage.local.remove('dlPick'));

function pickView(pick) {
  const wrap = document.createElement('div');
  wrap.className = 'dl-pick';
  const fileFirst = pick.mode !== 'record';
  wrap.innerHTML = `
    <div class="dl-pick-h"><b>${esc(pick.label)}</b><span class="dl-pick-n"></span>
      <button class="dl-pick-x" title="닫기" aria-label="닫기">${icon('close', 14)}</button></div>
    <ul class="dl-pick-list"></ul>
    <div class="dl-pick-acts"><button class="ok-ghost dl-alt"></button><button class="ok-primary dl-go"></button></div>`;
  const ul = wrap.querySelector('.dl-pick-list');
  const go = wrap.querySelector('.dl-go');
  const alt = wrap.querySelector('.dl-alt');
  const sync = () => {
    const n = pick.items.filter((x) => x.checked).length;
    wrap.querySelector('.dl-pick-n').textContent = `${n}/${pick.items.length}`;
    go.textContent = !n ? '지울 파일을 고르십시오' : fileFirst ? `파일 ${n}개 삭제` : `기록 ${n}개 지우기`;
    alt.textContent = fileFirst ? '기록만 지우기' : '파일도 삭제';
    go.classList.toggle('danger', fileFirst);
    go.disabled = alt.disabled = n === 0;
  };
  for (const it of pick.items) {
    const li = document.createElement('li');
    li.className = `dl-pick-row${it.checked ? ' on' : ''}`;
    li.tabIndex = 0;
    li.setAttribute('role', 'checkbox');
    li.setAttribute('aria-checked', String(Boolean(it.checked)));
    li.innerHTML = `<span class="dl-ck">${icon('check', 12, 2.6)}</span>
      <span class="dl-nm" title="${esc(it.name)}">${esc(it.name)}</span>
      <span class="dl-meta">${esc(ago(it.time))} · ${esc(mb(it.size || 0))}</span>
      <button class="dl-open" title="폴더에서 보기" aria-label="폴더에서 보기">${icon('folder', 14)}</button>`;
    const toggle = () => {
      it.checked = !it.checked;
      li.classList.toggle('on', it.checked);
      li.setAttribute('aria-checked', String(it.checked));
      sync();
    };
    li.onclick = (e) => { if (!e.target.closest('.dl-open')) toggle(); };
    li.onkeydown = (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggle(); } };
    li.querySelector('.dl-open').onclick = () => chrome.downloads.show(it.id);
    ul.appendChild(li);
  }
  sync();

  const run = async (withFile) => {
    const chosen = pick.items.filter((x) => x.checked);
    if (!chosen.length) return;
    if (withFile) {
      const names = chosen.slice(0, 3).map((x) => x.name).join(', ') + (chosen.length > 3 ? ` 외 ${chosen.length - 3}개` : '');
      const ok = await okConfirm(`파일 ${chosen.length}개를 삭제하시겠습니까?\n컴퓨터에서 지워지며 되돌릴 수 없습니다.\n${names}`, { ok: '삭제', danger: true });
      if (!ok) return;
    }
    let files = 0;
    for (const it of chosen) {
      if (withFile) {
        try { await chrome.downloads.removeFile(it.id); files++; } catch { /* 이미 옮기거나 지운 파일: 기록만 지운다 */ }
      }
      await chrome.downloads.erase({ id: it.id }).catch(() => {});
    }
    pick.items = pick.items.filter((x) => !x.checked);
    const msg = withFile
      ? `파일 ${files}개를 삭제했습니다.${files < chosen.length ? ` ${chosen.length - files}개는 이미 없어서 기록만 지웠습니다.` : ''}`
      : `기록 ${chosen.length}개를 지웠습니다. 파일은 그대로입니다.`;
    flash = { msg, at: Date.now() };
    await savePick(pick); // onChanged → 다시 그림
  };
  go.onclick = () => run(fileFirst);
  alt.onclick = () => run(!fileFirst);
  wrap.querySelector('.dl-pick-x').onclick = () => chrome.storage.local.remove('dlPick');
  return wrap;
}

let flash = null; // 지운 뒤 잠깐 보여 주는 결과 한 줄
async function render() {
  if (!box?.isConnected) return; // 카드가 닫혀 있으면 다시 그리지 않음
  const pick = await loadPick();
  const details = section(box, '다운로드 정리', state);
  if (pick?.items?.length) details.append(pickView(pick));
  if (flash && Date.now() - flash.at < 6000) { const p = note(flash.msg); p.className = 'dl-flash'; details.append(p); }
  const out = document.createElement('div');
  details.append(button('살펴보기', () => analyze(out)), out);
}

export default {
  id: 'downloads',
  name: '다운로드 정리',
  icon: '📥',
  enabled: true,
  alwaysVisible: false,
  panelView(container) {
    box = container; state.open = true; render();
    if (!listening) {
      listening = true;
      chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.dlPick?.newValue && box?.isConnected) { state.open = true; render(); } else if (area === 'local' && c.dlPick && !c.dlPick.newValue) render(); });
    }
  },
  handlers: {}
};
