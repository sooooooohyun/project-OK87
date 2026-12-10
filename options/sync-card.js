// 설정 › 구글 계정 동기화 카드. 실제 일은 서비스 워커(background/sync.js)가 한다.
import { icon } from '../ui/icons.js';
import { okConfirm, esc } from '../modules/ui.js';

const $ = (id) => document.getElementById(id);
const send = (msg) => chrome.runtime.sendMessage(msg).catch((e) => ({ ok: false, reason: e.message }));
const view = { busy: '', guide: false, choice: null, info: null };

function ago(t) {
  if (!t) return '아직 안 했어요';
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return '방금';
  if (m < 60) return `${m}분 전`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h}시간 전` : new Date(t).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' });
}

function setMsg(text = '', bad = false) {
  const el = $('sync-msg');
  el.textContent = text;
  el.classList.toggle('bad', bad);
}

function pill(s) {
  const p = $('sync-pill');
  p.className = 'kma-pill';
  if (!s.on) { p.textContent = '꺼짐'; return; }
  if (s.needLogin) { p.classList.add('warn'); p.textContent = '로그인 필요'; return; }
  if (view.busy === 'now' || view.busy === 'choice') { p.classList.add('wait'); p.textContent = '맞추는 중'; return; }
  p.classList.add('on'); p.textContent = '켜짐';
}

function setupHTML(s, info) {
  const cid = s.clientId || info.mailClientId || '';
  return `
    <div class="sy-body">
      <label class="sy-cid"><span>OAuth 클라이언트 ID${info.mailClientId && !s.clientId ? ' · Gmail 정리에 넣은 ID를 그대로 가져왔어요' : ''}</span>
        <input class="ok-field" id="sync-cid" value="${esc(cid)}" placeholder="….apps.googleusercontent.com" spellcheck="false" autocomplete="off"></label>
      <button type="button" class="ok-primary sy-go" id="sync-go" ${view.busy ? 'disabled' : ''}>${icon('cloud', 16)}${view.busy === 'connect' ? '로그인 창을 기다리는 중…' : 'Google로 로그인하고 동기화 켜기'}</button>
      <details class="fold" ${view.guide ? 'open' : ''} id="sync-guide" style="margin-top:12px">
        <summary class="note">클라이언트 ID 만드는 법 (처음 한 번)</summary>
        <ol class="sy-steps">
          <li><a href="https://console.cloud.google.com/projectcreate" target="_blank">Google Cloud</a>에서 프로젝트를 만들어요. Gmail 정리 때 만든 게 있으면 그걸 써요.</li>
          <li><a href="https://console.cloud.google.com/apis/library/drive.googleapis.com" target="_blank">Google Drive API</a> 화면에서 <b>사용</b>을 눌러요.</li>
          <li><a href="https://console.cloud.google.com/auth/overview" target="_blank">OAuth 동의 화면</a>을 외부(External)로 만들고 <b>테스트 사용자</b>에 내 Gmail 주소를 넣어요.</li>
          <li><a href="https://console.cloud.google.com/auth/clients" target="_blank">클라이언트</a> → 만들기 → 유형 <b>웹 애플리케이션</b>, 승인된 리디렉션 URI에 아래 주소를 넣어요.
            <button type="button" class="sy-uri" id="sync-uri" title="눌러서 복사"><code>${esc(info.redirect)}</code>${icon('copy', 13)}</button></li>
          <li>만들어진 <b>클라이언트 ID</b>를 위 칸에 붙여 넣고 로그인을 눌러요. "확인되지 않은 앱"이 나오면 <b>계속</b>을 눌러요.</li>
        </ol>
        <p class="note">다른 컴퓨터에서도 같은 클라이언트 ID와 같은 구글 계정으로 로그인하면 돼요.</p>
      </details>
    </div>`;
}

function choiceHTML(c) {
  const when = c.remote?.modifiedTime ? new Date(c.remote.modifiedTime).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  return `
    <div class="sy-body">
      <p class="note">드라이브에 이미 Ok87 데이터가 있어요${when ? ` (${esc(when)} 저장)` : ''}. 이 컴퓨터 데이터와 어떻게 맞출까요?</p>
      <div class="sy-choice">
        <button type="button" class="rec" data-mode="merge" ${view.busy ? 'disabled' : ''}><i></i><div><b>합치기 (추천)</b><span>목록은 양쪽 항목을 모두 남기고, 같은 설정은 드라이브 쪽을 따라요.</span></div></button>
        <button type="button" data-mode="pull" ${view.busy ? 'disabled' : ''}><i></i><div><b>드라이브 것으로 바꾸기</b><span>이 컴퓨터의 Ok87 데이터를 드라이브 것으로 덮어써요. 새 컴퓨터에 알맞아요.</span></div></button>
        <button type="button" data-mode="push" ${view.busy ? 'disabled' : ''}><i></i><div><b>이 컴퓨터 것으로 올리기</b><span>드라이브 데이터를 이 컴퓨터 것으로 덮어써요.</span></div></button>
      </div>
    </div>`;
}

function onHTML(s) {
  const last = s.last;
  const sub = s.needLogin ? '<span class="bad">로그인이 끝났어요. 다시 로그인해 주세요.</span>'
    : `<span>마지막 동기화 ${ago(s.lastAt)}${last?.ok && last.msg ? ` · ${esc(last.msg)}` : ''}</span>`;
  const btn = s.needLogin
    ? `<button type="button" class="ok-primary sy-now" id="sync-login" ${view.busy ? 'disabled' : ''}>${icon('refresh', 15)}다시 로그인</button>`
    : `<button type="button" class="ok-primary sy-now ${view.busy === 'now' ? 'spin' : ''}" id="sync-now" ${view.busy ? 'disabled' : ''}>${icon('refresh', 15)}${view.busy === 'now' ? '맞추는 중' : '지금 동기화'}</button>`;
  return `
    <div class="sy-body">
      <div class="sy-acct">
        <span class="sy-avatar">${esc((s.email || '?')[0].toUpperCase())}</span>
        <div class="sy-acct-t"><b>${esc(s.email || '구글 계정')}</b>${sub}</div>
        ${btn}
      </div>
      <div class="sy-row">
        <div><b>자동 동기화</b><p class="note">고치고 30초 뒤, 그리고 15분마다 조용히 맞춰요.</p></div>
        <label class="nt-switch" title="자동 동기화"><input id="sync-auto" type="checkbox" ${s.auto ? 'checked' : ''}><span></span></label>
      </div>
      <div class="sy-foot">
        <span class="note">API 키·타이머·집중 모드·사용 시간·날씨는 컴퓨터마다 따로예요.</span>
        <button type="button" class="ok-ghost" id="sync-off" ${view.busy ? 'disabled' : ''}>연결 끊기</button>
      </div>
    </div>`;
}

async function render() {
  const info = view.info = await send({ type: 'SYNC_INFO' });
  if (!info?.ok) return;
  const s = info.state;
  $('sync-badge').innerHTML = icon('cloud', 20);
  pill(s);
  const body = $('sync-body');
  const mode = view.choice ? 'choice' : s.on ? 'on' : 'setup';
  const keep = body.dataset.mode === mode; // 같은 화면이면 등장 모션을 다시 틀지 않는다
  body.innerHTML = mode === 'choice' ? choiceHTML(view.choice) : mode === 'on' ? onHTML(s) : setupHTML(s, info);
  if (keep) body.querySelector('.sy-body')?.style.setProperty('animation', 'none');
  body.dataset.mode = mode;
  bind(s);
}

async function act(busy, fn) {
  view.busy = busy; setMsg(''); await render();
  try { await fn(); } finally { view.busy = ''; await render(); }
}

function bind(s) {
  $('sync-guide')?.addEventListener('toggle', (e) => { view.guide = e.target.open; });
  $('sync-uri')?.addEventListener('click', async (e) => {
    await navigator.clipboard.writeText(view.info.redirect).catch(() => {});
    e.currentTarget.classList.add('done'); setMsg('리디렉션 주소를 복사했어요.');
  });
  $('sync-go')?.addEventListener('click', () => act('connect', async () => {
    const r = await send({ type: 'SYNC_CONNECT', clientId: $('sync-cid').value });
    if (!r?.ok) return setMsg(r?.reason || '연결하지 못했어요.', true);
    if (r.remote) { view.choice = r; setMsg(`${r.email || '구글 계정'}으로 로그인했어요.`); }
    else setMsg('동기화를 켜고 이 컴퓨터 데이터를 드라이브에 올렸어요.');
  }));
  document.querySelectorAll('.sy-choice button').forEach((b) => b.addEventListener('click', async () => {
    const m = b.dataset.mode;
    if (m !== 'merge') {
      const ok = await okConfirm(m === 'pull' ? '이 컴퓨터 데이터를 드라이브 것으로 바꿀까요?\n지금 이 컴퓨터에만 있는 할 일·메모는 사라져요.' : '드라이브 데이터를 이 컴퓨터 것으로 덮어쓸까요?\n다른 컴퓨터에서 올린 내용은 사라져요.', { ok: '바꾸기', danger: true });
      if (!ok) return;
    }
    await act('choice', async () => {
      const r = await send({ type: 'SYNC_NOW', mode: m });
      if (!r?.ok) return setMsg(r?.reason || '동기화하지 못했어요.', true);
      view.choice = null;
      setMsg(`맞췄어요. ${r.msg || ''}`);
    });
  }));
  $('sync-now')?.addEventListener('click', () => act('now', async () => {
    const r = await send({ type: 'SYNC_NOW' });
    setMsg(r?.ok ? `맞췄어요. ${r.msg || ''}` : (r?.reason || '동기화하지 못했어요.'), !r?.ok);
  }));
  $('sync-login')?.addEventListener('click', () => act('now', async () => {
    const r = await send({ type: 'SYNC_LOGIN' });
    setMsg(r?.ok ? '다시 연결했어요.' : (r?.reason || '로그인하지 못했어요.'), !r?.ok);
  }));
  $('sync-auto')?.addEventListener('change', (e) => send({ type: 'SYNC_SET', auto: e.target.checked }));
  $('sync-off')?.addEventListener('click', async () => {
    if (!await okConfirm('동기화 연결을 끊을까요?\n이 컴퓨터의 데이터는 그대로 남아요.', { ok: '끊기' })) return;
    const wipe = await okConfirm('드라이브에 저장된 Ok87 데이터도 지울까요?\n다른 컴퓨터에서 계속 쓸 거면 남겨 두세요.', { ok: '드라이브에서도 지우기', cancel: '남겨 두기', danger: true });
    await act('off', async () => {
      const r = await send({ type: 'SYNC_OFF', wipe });
      setMsg(r?.ok ? (wipe ? '연결을 끊고 드라이브 데이터도 지웠어요.' : '연결을 끊었어요.') : (r?.reason || '실패했어요.'), !r?.ok);
    });
  });
}

// 자동 동기화가 끝나면 '마지막 동기화'가 바로 바뀌게
chrome.storage.onChanged.addListener((c, area) => {
  if (area !== 'local' || !c.syncState || view.busy) return;
  if ($('sync-body').dataset.mode === 'setup' && !c.syncState.newValue?.on) return; // 입력 중인 클라이언트 ID를 지우지 않게
  render();
});
setInterval(() => { if (!view.busy && $('sync-body').dataset.mode === 'on') render(); }, 60_000); // '몇 분 전' 글자 갱신
render();
