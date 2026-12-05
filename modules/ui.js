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
        msg.textContent = `❌ 실패했어요 (${err.message})`;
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
  const ok = window.confirm(`${what}을(를) Gemini(구글 AI)로 보내서 분류해요.\n동의할까요? (설정에서 언제든 철회할 수 있어요)`);
  if (!ok) return false;
  const next = { ...(settings || {}), consent: { ...(settings?.consent || {}), [key]: true } };
  await chrome.storage.local.set({ settings: next });
  return true;
}

export function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}
