// 여러 모듈이 같이 쓰는 작은 화면 도구

// 접었다 펴는 상자. 펼침 상태는 state.open에 기억한다.
export function section(container, title, state) {
  container.innerHTML = '';
  const details = document.createElement('details');
  details.open = Boolean(state.open);
  details.ontoggle = () => { state.open = details.open; };
  const summary = document.createElement('summary');
  summary.innerHTML = '<b></b>';
  summary.querySelector('b').textContent = title;
  details.appendChild(summary);
  container.appendChild(details);
  return details;
}

export function button(label, onClick, title = '') {
  const b = document.createElement('button');
  b.textContent = label;
  if (title) b.title = title;
  b.onclick = onClick;
  return b;
}

export function note(text = '') {
  const p = document.createElement('p');
  p.className = 'small';
  p.textContent = text;
  return p;
}

// 실행 전 미리 보기 + 확인. 사용자가 "실행"을 눌러야 onOk가 돈다.
// lines: 보여 줄 줄 목록 (글자)
export function preview(box, title, lines, okLabel, onOk) {
  box.innerHTML = '';
  const wrap = document.createElement('div');
  wrap.className = 'preview';
  wrap.appendChild(note(title));
  const ul = document.createElement('ul');
  for (const line of lines.slice(0, 60)) {
    const li = document.createElement('li');
    li.textContent = line;
    ul.appendChild(li);
  }
  if (lines.length > 60) ul.appendChild(Object.assign(document.createElement('li'), { textContent: `… 외 ${lines.length - 60}개` }));
  wrap.appendChild(ul);
  const msg = note();
  wrap.append(
    button(okLabel, async () => {
      msg.textContent = '실행 중...';
      try {
        msg.textContent = (await onOk()) || '완료했어요.';
      } catch (err) {
        msg.textContent = `실패했어요 (${err.message})`;
      }
    }),
    button('취소', () => { box.innerHTML = ''; }),
    msg
  );
  box.appendChild(wrap);
}

// AI로 보내기 전 동의 확인 (한 번 동의하면 저장). key: 'tabs' | 'bookmarks'
export async function ensureConsent(key, what) {
  const { settings } = await chrome.storage.local.get('settings');
  if (settings?.consent?.[key]) return true;
  const ok = await okConfirm(`${what}을(를) Gemini(구글 AI)로 보내서 분류할까요?\n한 번 동의하면 다음부터는 묻지 않아요. 설정에서 언제든 철회할 수 있어요.`, { ok: '동의하고 계속' });
  if (!ok) return false;
  const next = { ...(settings || {}), consent: { ...(settings?.consent || {}), [key]: true } };
  await chrome.storage.local.set({ settings: next });
  return true;
}

// HTML에 넣을 글자 바꾸기 (여러 카드가 같이 씀)
export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

// 지금 보고 있는 탭 (못 찾으면 undefined). 서비스 워커·패널 어디서나 쓴다
export async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }).catch(() => []);
  return tab;
}

// ── 예쁜 공통 부품 (HTML 글자로 돌려줌). 새 기능은 이걸 써서 처음부터 같은 모양으로 ──
export const ICON = {
  plus: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>',
  play: '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/></svg>',
  go: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v5h-5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  swap: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M7 4v15M7 19l-3-3M7 19l3-3M17 20V5M17 5l-3 3M17 5l3 3" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
};

// 한 줄 입력 막대: 칸 여러 개 + 오른쪽 동그란 버튼이 알약 하나 안에. fields: [{ cls, ph, type, max, grow, req }]
export function barHTML(cls, fields, icon = 'plus', title = '추가') {
  const inputs = fields.map((f, i) => `${i ? '<i class="sep"></i>' : ''}<input class="${f.cls}" ${f.type ? `type="${f.type}"` : ''} placeholder="${f.ph || ''}" ${f.max ? `maxlength="${f.max}"` : ''} ${f.req ? 'required' : ''} style="flex:${f.grow || 1}">`).join('');
  return `<form class="ok-bar ${cls}">${inputs}<button type="submit" class="ok-go" title="${title}">${ICON[icon] || icon}</button></form>`;
}

// 켜고 끄는 작은 스위치 버튼
export function toggleHTML(cls, label, on) {
  return `<button type="button" class="ok-toggle ${cls}${on ? ' on' : ''}" aria-pressed="${on}"><i></i>${label}</button>`;
}

// 비어 있을 때 화면
export function emptyHTML(icon, title, sub = '') {
  return `<div class="ok-empty"><b>${title}</b>${sub ? `<p>${sub}</p>` : ''}</div>`;
}

// ── 확인 창: 브라우저 기본 confirm 대신 쓰는 남색·흰색 작은 창 ──
// okConfirm('지난 대화를 모두 지울까요?', { ok: '지우기', danger: true }) → Promise<boolean>
// 첫 줄은 제목, 나머지 줄은 작은 설명. Enter = 확인, Esc·바깥 누르기 = 취소.
export function okConfirm(message, { ok = '확인', cancel = '취소', danger = false } = {}) {
  return new Promise((resolve) => {
    const [title, ...rest] = String(message).split('\n');
    const dlg = document.createElement('dialog');
    dlg.className = 'ok-dlg';
    dlg.innerHTML = `<form method="dialog" class="ok-dlg-in">
      <b class="ok-dlg-t"></b><p class="ok-dlg-p"></p>
      <div class="ok-dlg-acts"><button value="no" class="ok-dlg-no" type="submit"></button><button value="yes" class="ok-dlg-yes${danger ? ' danger' : ''}" type="submit"></button></div>
    </form>`;
    dlg.querySelector('.ok-dlg-t').textContent = title;
    const p = dlg.querySelector('.ok-dlg-p');
    const body = rest.join('\n').trim();
    if (body) p.textContent = body; else p.remove();
    dlg.querySelector('.ok-dlg-no').textContent = cancel;
    const yes = dlg.querySelector('.ok-dlg-yes');
    yes.textContent = ok;
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      dlg.classList.add('out');
      setTimeout(() => { dlg.close(); dlg.remove(); }, 140);
      resolve(v);
    };
    dlg.addEventListener('close', () => finish(dlg.returnValue === 'yes'));
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); finish(false); });
    dlg.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); finish(e.submitter?.value === 'yes'); });
    dlg.addEventListener('pointerdown', (e) => { if (e.target === dlg) finish(false); }); // 바깥(배경) 누르기
    document.body.appendChild(dlg);
    dlg.showModal();
    yes.focus();
  });
}
