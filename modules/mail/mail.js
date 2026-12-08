// 메일 카드: ① 묶음 (학교·교수님·회사처럼 받는 사람 + 인사말·서명 저장) ② Gmail 정리 (규칙 라벨, 광고 보관, 애매한 것만 AI)
// 묶음은 로그인 없이 쓴다: Gmail 새 창으로 열기, 주소 복사, 그리고 Gmail·네이버 메일 쓰기 화면의 '묶음' 버튼(content/mailfill.js).
// 정리는 Gmail 연결이 필요하고, 실제로 바꾸는 건 서비스 워커(background/mail.js)가 미리 보기 확인 뒤에만 한다.
import { loadGroups, addGroup, updateGroup, deleteGroup, gmailComposeUrl, loadSort, saveSort, addRule, deleteRule } from './store.js';
import { emptyHTML, toggleHTML, ensureConsent, esc } from '../ui.js';
import { icon } from '../../ui/icons.js';

let box = null;
let listening = false;
const view = { tab: 'groups', open: '', saved: '', plan: null, checked: new Set(), busy: '', msg: '', guide: false };
const STARTERS = [['학교', '안녕하세요.\n'], ['교수님', '교수님, 안녕하세요.\n'], ['회사', '안녕하세요.\n']];
const send = (type, extra = {}) => chrome.runtime.sendMessage({ type, ...extra }).catch((e) => ({ ok: false, reason: e.message }));
const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? '방금' : m < 60 ? `${m}분 전` : m < 1440 ? `${Math.round(m / 60)}시간 전` : `${Math.round(m / 1440)}일 전`; };

async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

// ── ① 묶음 ──
function groupRow(g) {
  const open = view.open === g.id;
  const who = g.to.length ? `${esc(g.to[0])}${g.to.length > 1 ? ` 외 ${g.to.length - 1}명` : ''}` : '받는 사람 없음';
  return `
    <li class="ml-g${open ? ' open' : ''}" data-id="${g.id}">
      <div class="ml-g-row">
        <button type="button" class="ml-g-main" data-act="toggle" aria-expanded="${open}">
          <span class="ml-av">${esc([...g.name][0] || '')}</span>
          <span class="ml-g-txt"><b>${esc(g.name)}</b><span>${who}${g.cc.length ? ` · 참조 ${g.cc.length}` : ''}</span></span>
        </button>
        <button type="button" class="ml-ic" data-act="gmail" title="Gmail로 새 메일 쓰기">${icon('send', 15)}</button>
        <button type="button" class="ml-ic" data-act="copy" title="주소 복사">${icon('copy', 15)}</button>
      </div>
      ${open ? `
      <form class="ml-edit">
        <label><span>받는 사람</span><input class="ok-field" name="to" value="${esc(g.to.join(', '))}" placeholder="a@school.ac.kr, b@…"></label>
        <label><span>참조</span><input class="ok-field" name="cc" value="${esc(g.cc.join(', '))}" placeholder="없으면 비워 두기"></label>
        <label><span>제목</span><input class="ok-field" name="subject" value="${esc(g.subject)}" maxlength="120" placeholder="[과목] 과제 제출"></label>
        <label><span>인사말</span><textarea class="ok-field" name="greeting" rows="2" maxlength="600" placeholder="교수님, 안녕하세요.">${esc(g.greeting)}</textarea></label>
        <label><span>서명</span><textarea class="ok-field" name="signature" rows="2" maxlength="600" placeholder="OO학과 20xxxxxx 홍길동 드림">${esc(g.signature)}</textarea></label>
        <div class="ml-edit-foot">
          <button type="button" class="ml-del" data-act="del">묶음 삭제</button>
          <span class="ml-saved small" aria-live="polite">${view.saved === g.id ? '저장했어요' : ''}</span>
          <button type="submit" class="ok-primary ml-save">저장</button>
        </div>
      </form>` : ''}
    </li>`;
}

async function renderGroups(el) {
  const groups = await loadGroups();
  el.innerHTML = `
    ${groups.length ? `<ul class="ml-list">${groups.map(groupRow).join('')}</ul>`
      : `${emptyHTML('', '자주 보내는 곳을 묶어 두세요', '주소·인사말·서명을 한 번에 채워 줘요.')}
         <div class="ml-starters">${STARTERS.map(([n], i) => `<button type="button" class="ok-ghost" data-start="${i}">${icon('plus', 13)}${n}</button>`).join('')}</div>`}
    <form class="ok-bar ml-add">
      <input class="ml-add-n" placeholder="묶음 이름" maxlength="20" required style="flex:.8">
      <i class="sep"></i>
      <input class="ml-add-to" placeholder="받는 사람 주소" style="flex:1.4">
      <button type="submit" class="ok-go" title="묶음 추가">${icon('plus', 16)}</button>
    </form>
    <p class="small ml-tip">Gmail·네이버 메일 쓰기 화면의 <b>묶음</b> 버튼으로도 채워져요.</p>`;

  el.querySelector('.ml-add').onsubmit = async (e) => {
    e.preventDefault();
    const g = await addGroup({ name: el.querySelector('.ml-add-n').value, to: el.querySelector('.ml-add-to').value });
    if (g) view.open = g.id;
  };
  for (const b of el.querySelectorAll('[data-start]')) b.onclick = async () => {
    const [name, greeting] = STARTERS[Number(b.dataset.start)];
    const g = await addGroup({ name, greeting });
    if (g) view.open = g.id;
  };
  for (const li of el.querySelectorAll('.ml-g')) {
    const g = groups.find((x) => x.id === li.dataset.id);
    li.querySelector('[data-act=toggle]').onclick = () => { view.open = view.open === g.id ? '' : g.id; render(); };
    li.querySelector('[data-act=gmail]').onclick = () => chrome.tabs.create({ url: gmailComposeUrl(g) });
    li.querySelector('[data-act=copy]').onclick = async (e) => {
      const ok = await copy([...g.to, ...g.cc].join(', '));
      const b = e.currentTarget; b.classList.add('done'); b.title = ok ? '복사했어요' : '복사 실패';
      setTimeout(() => { b.classList.remove('done'); b.title = '주소 복사'; }, 1200);
    };
    const form = li.querySelector('.ml-edit');
    if (!form) continue;
    form.onsubmit = async (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(form));
      view.open = g.id; view.saved = g.id;
      clearTimeout(view.savedT); view.savedT = setTimeout(() => { view.saved = ''; render(); }, 1600);
      await updateGroup(g.id, f);
    };
    form.querySelector('[data-act=del]').onclick = async (e) => {
      const b = e.currentTarget;
      if (!b.classList.contains('arm')) { b.classList.add('arm'); b.textContent = '한 번 더 누르면 삭제'; setTimeout(() => { b.classList.remove('arm'); b.textContent = '묶음 삭제'; }, 2500); return; }
      view.open = '';
      await deleteGroup(g.id);
    };
  }
}

// ── ② Gmail 정리 ──
const KIND = { rule: '규칙', promo: '광고', ai: 'AI 제안' };

function setupHTML(s, info) {
  return `
    <div class="ml-connect">
      <div class="ml-c-top">${icon('mail', 18)}<div><b>Gmail 연결</b><p class="small">라벨을 붙이고 광고를 보관함으로 옮겨요. 메일은 지우지 않아요.</p></div></div>
      <label class="ml-cid"><span>클라이언트 ID</span><input class="ok-field ml-cid-in" value="${esc(s.clientId)}" placeholder="….apps.googleusercontent.com" spellcheck="false"></label>
      <button type="button" class="ok-primary ml-go" ${view.busy ? 'disabled' : ''}>${view.busy === 'connect' ? '연결하는 중…' : 'Google로 연결'}</button>
      <button type="button" class="ml-guide-btn" aria-expanded="${view.guide}">${icon('help', 13)}클라이언트 ID 만드는 법</button>
      ${view.guide ? `
      <ol class="ml-steps">
        <li><a href="https://console.cloud.google.com/projectcreate" target="_blank">Google Cloud</a>에서 새 프로젝트를 만들어요.</li>
        <li><a href="https://console.cloud.google.com/apis/library/gmail.googleapis.com" target="_blank">Gmail API</a> 화면에서 <b>사용</b>을 눌러요.</li>
        <li><a href="https://console.cloud.google.com/auth/overview" target="_blank">OAuth 동의 화면</a>에서 외부(External)로 만들고, <b>테스트 사용자</b>에 내 Gmail 주소를 넣어요.</li>
        <li><a href="https://console.cloud.google.com/auth/clients" target="_blank">클라이언트</a>에서 만들기 → 유형 <b>웹 애플리케이션</b>, 승인된 리디렉션 URI에 아래 주소를 넣어요.
          <button type="button" class="ml-uri" title="눌러서 복사"><code>${esc(info.redirect)}</code>${icon('copy', 13)}</button></li>
        <li>만들어진 <b>클라이언트 ID</b>를 위 칸에 붙여 넣고 연결을 눌러요. "확인되지 않은 앱" 화면이 나오면 계속을 눌러요.</li>
      </ol>` : ''}
      ${view.msg ? `<p class="ml-msg">${esc(view.msg)}</p>` : ''}
    </div>`;
}

function planHTML(plan) {
  if (!plan.length) return `<div class="ml-plan">${emptyHTML('', '정리할 메일이 없어요', '최근 2주 받은편지함을 살펴봤어요.')}</div>`;
  const by = {};
  plan.forEach((x, i) => (by[`${x.kind}|${x.label}`] ||= []).push(i));
  const n = view.checked.size;
  return `
    <div class="ml-plan">
      ${Object.entries(by).map(([k, idx]) => {
        const [kind, label] = k.split('|');
        return `<details class="ml-pg" ${kind === 'ai' ? 'open' : ''}><summary><span class="ml-tag ${kind}">${KIND[kind]}</span><b>${esc(label)}</b><span class="ml-n">${idx.length}</span>${kind === 'promo' ? '<span class="small">보관함으로</span>' : ''}</summary>
          <ul>${idx.map((i) => `<li><label><input type="checkbox" data-i="${i}" ${view.checked.has(i) ? 'checked' : ''}><span class="ml-from">${esc(plan[i].from)}</span><span class="ml-sub">${esc(plan[i].subject)}</span></label></li>`).join('')}</ul></details>`;
      }).join('')}
      <div class="ml-plan-foot">
        <button type="button" class="ok-ghost ml-cancel">${view.fromPending ? '모두 무시' : '취소'}</button>
        <button type="button" class="ok-primary ml-apply" ${n && !view.busy ? '' : 'disabled'}>${view.busy === 'apply' ? '정리하는 중…' : `${n}개 정리`}</button>
      </div>
    </div>`;
}

async function renderSort(el) {
  const [s, info] = await Promise.all([loadSort(), send('MAIL_INFO')]);
  if (!s.email) {
    el.innerHTML = setupHTML(s, info || {});
    el.querySelector('.ml-go').onclick = async () => {
      const clientId = el.querySelector('.ml-cid-in').value.trim();
      if (!/\.apps\.googleusercontent\.com$/.test(clientId)) { view.msg = '클라이언트 ID는 ….apps.googleusercontent.com 으로 끝나요.'; return render(); }
      view.busy = 'connect'; view.msg = ''; render();
      const r = await send('MAIL_CONNECT', { clientId });
      view.busy = ''; view.msg = r?.ok ? '' : (r?.reason || '연결하지 못했어요.');
      render();
    };
    el.querySelector('.ml-guide-btn').onclick = () => { view.guide = !view.guide; render(); };
    el.querySelector('.ml-uri')?.addEventListener('click', async (e) => { await copy(info.redirect); e.currentTarget.classList.add('done'); });
    return;
  }
  const groups = await loadGroups();
  const ruleLess = groups.filter((g) => g.to.length && !s.rules.some((r) => r.label === g.name));
  el.innerHTML = `
    <div class="ml-acct">
      <span class="ml-dot${s.needLogin ? ' warn' : ''}"></span>
      <span class="ml-acct-t"><b>${esc(s.email)}</b><span class="small">${s.needLogin ? '다시 로그인이 필요해요' : s.last ? `마지막 정리 ${ago(s.last.at)} · ${s.last.total}개` : '아직 정리 전'}</span></span>
      ${s.last?.undo?.length ? '<button type="button" class="ok-ghost ml-undo">되돌리기</button>' : ''}
      <button type="button" class="ml-ic ml-out" title="연결 끊기">${icon('close', 14)}</button>
    </div>
    ${s.pending.length && !view.plan ? `<button type="button" class="ml-pending">${icon('bot', 14)}AI가 고른 메일 ${s.pending.length}개가 확인을 기다려요<span>보기 ›</span></button>` : ''}
    ${view.plan ? planHTML(view.plan) : `
    <div class="ml-sub-h"><b>규칙</b><span class="small">위에서부터 먼저 맞는 것</span></div>
    ${s.rules.length ? `<ul class="ml-rules">${s.rules.map((r) => `
      <li><span class="ml-tag">${r.by === 'from' ? '보낸 사람' : '키워드'}</span><span class="ml-rm" title="${esc(r.match)}">${esc(r.match)}</span>${icon('right', 13)}<b>${esc(r.label)}</b><button class="row-del" data-id="${r.id}" title="삭제">✕</button></li>`).join('')}</ul>`
      : '<p class="small ml-none">규칙이 없으면 광고 정리만 해요.</p>'}
    ${ruleLess.length ? `<div class="ml-from-g"><span class="small">묶음으로 규칙 만들기</span>${ruleLess.slice(0, 4).map((g) => `<button type="button" class="ok-ghost" data-g="${g.id}">${icon('plus', 12)}${esc(g.name)}</button>`).join('')}</div>` : ''}
    <form class="ok-bar ml-rule-add">
      <select class="ml-r-by" style="flex:0 0 auto"><option value="from">보낸 사람</option><option value="word">키워드</option></select>
      <i class="sep"></i>
      <input class="ml-r-m" placeholder="@school.ac.kr" maxlength="60" required style="flex:1.3">
      <i class="sep"></i>
      <input class="ml-r-l" placeholder="라벨" maxlength="30" required style="flex:.8">
      <button type="submit" class="ok-go" title="규칙 추가">${icon('plus', 16)}</button>
    </form>
    <div class="ok-tools ml-opts">
      ${toggleHTML('ml-t-promo', '광고는 보관함으로', s.promo)}
      ${toggleHTML('ml-t-ai', '애매한 건 AI에게', s.ai)}
      ${toggleHTML('ml-t-auto', '1시간마다 자동', s.auto)}
    </div>
    <button type="button" class="ok-primary ml-preview" ${view.busy ? 'disabled' : ''}>${view.busy === 'preview' ? '받은편지함 살펴보는 중…' : '정리 미리 보기'}</button>
    ${view.msg ? `<p class="ml-msg">${esc(view.msg)}</p>` : ''}`}`;

  el.querySelector('.ml-out').onclick = async (e) => {
    const b = e.currentTarget;
    if (!b.classList.contains('arm')) { b.classList.add('arm'); b.title = '한 번 더 누르면 연결 끊기'; setTimeout(() => b.classList.remove('arm'), 2500); return; }
    view.plan = null; await send('MAIL_DISCONNECT');
  };
  el.querySelector('.ml-undo')?.addEventListener('click', async () => {
    view.busy = 'undo'; const r = await send('MAIL_UNDO'); view.busy = '';
    view.msg = r?.ok ? '마지막 정리를 되돌렸어요.' : (r?.reason || '되돌리지 못했어요.'); render();
  });
  el.querySelector('.ml-pending')?.addEventListener('click', () => {
    view.plan = s.pending.map((x) => ({ ...x, kind: 'ai' })); view.fromPending = true; view.checked = new Set(view.plan.map((_, i) => i)); render();
  });
  if (view.plan) return bindPlan(el);

  for (const b of el.querySelectorAll('.ml-rules .row-del')) b.onclick = () => deleteRule(b.dataset.id);
  for (const b of el.querySelectorAll('[data-g]')) b.onclick = () => { const g = groups.find((x) => x.id === b.dataset.g); addRule('from', g.to.join(','), g.name); };
  const by = el.querySelector('.ml-r-by');
  by.onchange = () => { el.querySelector('.ml-r-m').placeholder = by.value === 'from' ? '@school.ac.kr' : '과제, 수강신청'; };
  el.querySelector('.ml-rule-add').onsubmit = async (e) => {
    e.preventDefault();
    const ok = await addRule(by.value, el.querySelector('.ml-r-m').value, el.querySelector('.ml-r-l').value);
    if (!ok) { view.msg = '규칙을 넣지 못했어요 (최대 30개).'; render(); }
  };
  el.querySelector('.ml-t-promo').onclick = () => saveSort({ promo: !s.promo });
  el.querySelector('.ml-t-ai').onclick = async () => {
    if (!s.ai && !(await ensureConsent('mail', '메일의 보낸 사람과 제목'))) return;
    if (!s.ai) {
      const { settings } = await chrome.storage.local.get('settings');
      if (!settings?.apiKey) { view.msg = 'AI 제안은 Gemini 키를 넣으면 쓸 수 있어요.'; }
    }
    await saveSort({ ai: !s.ai });
  };
  el.querySelector('.ml-t-auto').onclick = async () => { await saveSort({ auto: !s.auto }); send('MAIL_AUTO'); };
  el.querySelector('.ml-preview').onclick = preview;
}

// 받은편지함 살펴보기 → 계획(아직 아무것도 안 바꿈). 규칙·광고는 미리 체크, AI 제안도 체크해 두되 하나씩 뺄 수 있다
async function preview() {
  if (view.busy) return;
  view.busy = 'preview'; view.msg = ''; await render();
  const r = await send('MAIL_PREVIEW');
  view.busy = '';
  if (r?.ok) { view.fromPending = false; view.plan = r.plan; view.checked = new Set(r.plan.map((_, i) => i)); } else view.msg = r?.reason || '살펴보지 못했어요.';
  render();
}

function bindPlan(el) {
  for (const c of el.querySelectorAll('.ml-plan input[type=checkbox]')) c.onchange = () => {
    const i = Number(c.dataset.i);
    if (c.checked) view.checked.add(i); else view.checked.delete(i);
    const b = el.querySelector('.ml-apply'); b.disabled = !view.checked.size; b.textContent = `${view.checked.size}개 정리`;
  };
  el.querySelector('.ml-cancel').onclick = async () => {
    if (view.fromPending) await send('MAIL_DISMISS', { all: true }); // AI 대기 목록에서 연 거면 비운다
    view.plan = null; render();
  };
  el.querySelector('.ml-apply').onclick = async () => {
    const items = [...view.checked].map((i) => view.plan[i]).filter(Boolean);
    view.busy = 'apply'; render();
    const r = await send('MAIL_APPLY', { items });
    if (view.fromPending && r?.ok) await send('MAIL_DISMISS', { all: true }); // 확인 끝 (뺀 것은 무시)
    view.busy = ''; view.plan = null;
    view.msg = r?.ok ? `${r.total}개 정리했어요. 마음에 안 들면 되돌리기를 눌러요.` : (r?.reason || '정리하지 못했어요.');
    render();
  };
}

async function render() {
  if (!box?.isConnected) return;
  box.innerHTML = `
    <div class="ml">
      <div class="ml-head"><h2>메일</h2>
        <div class="seg ml-seg"><button type="button" data-t="groups" class="${view.tab === 'groups' ? 'on' : ''}">묶음</button><button type="button" data-t="sort" class="${view.tab === 'sort' ? 'on' : ''}">Gmail 정리</button></div>
      </div>
      <div class="ml-body"></div>
    </div>`;
  for (const b of box.querySelectorAll('.ml-seg button')) b.onclick = () => { if (view.tab !== b.dataset.t) { view.tab = b.dataset.t; view.msg = ''; render(); } };
  const body = box.querySelector('.ml-body');
  if (view.tab === 'groups') await renderGroups(body); else await renderSort(body);
}

export default {
  id: 'mail', name: '메일', icon: '✉️', enabled: true, alwaysVisible: false,
  panelView(container) {
    box = container;
    if (!listening) {
      listening = true;
      chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && (c.mailGroups || c.mailSort) && !view.busy) render(); });
    }
    render();
  },
  handlers: {
    onAIResponse(data) {
      // /메일정리 → 정리 탭 + 미리 보기
      if (!(data?.actions || []).includes('mail:sort')) return;
      view.tab = 'sort'; view.plan = null;
      loadSort().then((s) => (s.email ? preview() : render()));
    }
  }
};
