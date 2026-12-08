// Gmail·네이버 메일 쓰기 화면에 작은 '묶음' 버튼을 붙인다. 누르면 저장한 묶음(학교·교수님·회사…)이 뜨고,
// 고르면 받는 사람·참조·제목(비어 있을 때만)·인사말·서명을 채운다. 로그인 연결 없이 화면만 채운다 (보내기는 사용자가).
// 묶음 저장소: chrome.storage.local 'mailGroups' (modules/mail/store.js)
(() => {
  if (window.top !== window || window.__ok87MailFill) return;
  window.__ok87MailFill = true;
  const GMAIL = location.hostname === 'mail.google.com';

  const visible = (el) => { if (!el?.isConnected) return false; const r = el.getBoundingClientRect(); return r.width > 40 && r.height > 10; };
  const match = (el, re) => re.test([el.id, el.name, el.placeholder, el.getAttribute('aria-label'), el.title, el.className].filter(Boolean).join(' '));

  // ── 쓰기 칸 찾기 ──
  function subjects() {
    const sel = GMAIL ? 'input[name="subjectbox"]' : 'input[type="text"], input:not([type])';
    // 네이버는 제목처럼 보이는 칸 중 본문 편집기와 같은 상자에 있는 것만 (검색창 등 제외)
    return [...document.querySelectorAll(sel)].filter((el) => visible(el) && (GMAIL || (match(el, /제목|subject/i) && !match(el, /search|검색/i) && rootOf(el) !== document.body)));
  }
  // 제목 칸에서 위로 올라가며 본문(편집 칸·iframe)까지 담은 상자 = 쓰기 창 하나
  function rootOf(subject) {
    let el = subject;
    for (let i = 0; i < 16 && el.parentElement; i++) {
      el = el.parentElement;
      if (el.querySelector('[contenteditable="true"], iframe') && bodyIn(el)) return el;
    }
    return document.body;
  }
  function bodyIn(root) {
    const ce = [...root.querySelectorAll(GMAIL ? 'div[contenteditable="true"][role="textbox"], div[g_editable="true"]' : '[contenteditable="true"]')].filter(visible);
    if (ce.length) return { el: ce.sort((a, b) => b.clientHeight - a.clientHeight)[0], doc: document };
    for (const f of root.querySelectorAll('iframe')) {
      try {
        const d = f.contentDocument;
        const b = d?.querySelector('[contenteditable="true"]') || (d?.body?.isContentEditable || d?.designMode === 'on' ? d.body : null);
        if (b && visible(f)) return { el: b, doc: d };
      } catch {}
    }
    return null;
  }
  const RE_TO = GMAIL ? /^(to|받는사람|받는 사람)|to recipients|받는사람|받는 사람/i : /받는|수신|recipient|(^|[_\s-])to([_\s-]|$)|toinput|to_input/i;
  const RE_CC = /(^|\s)cc|참조/i;
  function recipientInput(root, cc) {
    const ins = [...root.querySelectorAll('input:not([type=hidden]), textarea')].filter((el) => visible(el) && !match(el, /제목|subject|search|검색/i));
    if (cc) return ins.find((el) => match(el, RE_CC) && !match(el, /bcc|숨은/i));
    return ins.find((el) => match(el, RE_TO) && !match(el, RE_CC)) || (GMAIL ? ins.find((el) => el.hasAttribute('peoplekit-id')) : null);
  }

  // 사람이 친 것처럼 넣기 (Gmail·네이버가 주소를 칩으로 바꾸게)
  function typeInto(el, text, doc = document) {
    el.focus();
    const ok = doc.execCommand('insertText', false, text);
    if (!ok || (el.value !== undefined && !String(el.value).includes(text.trim().split(',')[0]))) {
      const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')?.set;
      if (setter) { setter.call(el, (el.value ? el.value + ', ' : '') + text); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }
    }
  }
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const pressEnter = (el) => ['keydown', 'keyup'].forEach((t) => el.dispatchEvent(new KeyboardEvent(t, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true })));

  async function addRecipients(root, addrs, cc) {
    if (!addrs.length) return true;
    let input = recipientInput(root, cc);
    if (!input && cc && GMAIL) {
      // Gmail은 참조 칸이 숨어 있어서 '참조(Cc)'를 먼저 눌러 연다
      const link = [...root.querySelectorAll('[role="link"], span[data-tooltip], span')].find((el) => /^(cc|참조)$/i.test((el.textContent || '').trim()) && visible(el));
      link?.click();
      await wait(200);
      input = recipientInput(root, true);
    }
    if (!input) return false;
    for (const a of addrs) { typeInto(input, `${a}, `); if (!GMAIL) pressEnter(input); await wait(30); }
    input.blur();
    return true;
  }

  function fillBody(root, g) {
    const body = bodyIn(root);
    if (!body) return false;
    const { el, doc } = body;
    const text = (el.innerText || '').trim();
    el.focus();
    const sel = doc.getSelection();
    if (g.greeting && !text.startsWith(g.greeting.trim().split('\n')[0])) {
      const r = doc.createRange(); r.selectNodeContents(el); r.collapse(true);
      sel.removeAllRanges(); sel.addRange(r);
      doc.execCommand('insertText', false, `${g.greeting.trim()}\n\n`);
    }
    if (g.signature && !text.includes(g.signature.trim().split('\n')[0])) {
      // 기존 Gmail 서명(-- …) 위에 넣는다. 없으면 맨 끝
      const sig = el.querySelector('.gmail_signature, [data-smartmail="gmail_signature"]');
      const r = doc.createRange();
      if (sig) { r.setStartBefore(sig.closest('div[dir], div') || sig); r.collapse(true); } else { r.selectNodeContents(el); r.collapse(false); }
      sel.removeAllRanges(); sel.addRange(r);
      doc.execCommand('insertText', false, `\n${g.signature.trim()}`);
    }
    // 커서는 인사말 다음 줄로 (바로 본문을 쓰게)
    if (g.greeting) {
      const lines = el.querySelectorAll('div, p');
      const target = lines[Math.min(lines.length - 1, g.greeting.trim().split('\n').length + 1)] || el;
      const r = doc.createRange(); r.selectNodeContents(target); r.collapse(true);
      sel.removeAllRanges(); sel.addRange(r);
    }
    return true;
  }

  async function fill(subject, g) {
    const root = rootOf(subject);
    const okTo = await addRecipients(root, g.to || [], false);
    if (g.cc?.length) await addRecipients(root, g.cc, true);
    if (g.subject && !subject.value.trim()) typeInto(subject, g.subject);
    const okBody = (g.greeting || g.signature) ? fillBody(root, g) : true;
    if (!okTo && g.to?.length) {
      try { await navigator.clipboard.writeText(g.to.join(', ')); } catch {}
      toast(`받는 사람 칸을 못 찾아서 주소를 복사했어요. 붙여 넣어 주세요.`);
    } else toast(okBody ? `${g.name} 묶음을 채웠어요` : `${g.name}: 주소만 채웠어요`);
  }

  // ── 화면 (Shadow DOM, 남색 + 흰색. 다크 테마면 밤 남색) ──
  const host = document.createElement('div');
  host.id = 'ok87-mailfill-host';
  host.style.cssText = 'position:fixed; z-index:2147483645; top:0; left:0; width:0; height:0;';
  const root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = `
    <style>
      :host { all: initial; font: 13px/1.4 "Pretendard Variable", Pretendard, -apple-system, system-ui, "Malgun Gothic", sans-serif; letter-spacing: -.005em;
        --bg:#ffffff; --line:#e4e9f3; --line-2:#d6deec; --ink:#172238; --mute:#5a73a6; --hover:#f0f3f9; --accent:#3b5287; --accent-hover:#2f4470; --on:#ffffff; --sh:0 1px 2px rgba(23,34,56,.06), 0 8px 24px rgba(23,34,56,.12); }
      :host([data-dark]) { --bg:#162033; --line:rgba(163,179,210,.14); --line-2:rgba(163,179,210,.24); --ink:#f0f3f9; --mute:#a3b3d2; --hover:#1f2c44; --accent:#3b5287; --accent-hover:#5a73a6; --sh:0 1px 2px rgba(0,0,0,.3), 0 12px 32px rgba(0,0,0,.35); }
      svg { width:14px; height:14px; fill:none; stroke:currentColor; stroke-width:2; stroke-linecap:round; stroke-linejoin:round; display:block; flex:none; }
      .pill { position:fixed; display:inline-flex; align-items:center; gap:5px; height:24px; padding:0 9px 0 7px; border-radius:6px; border:1px solid var(--line-2);
        background:var(--bg); color:var(--accent); font:inherit; font-size:12px; font-weight:600; cursor:pointer; transition: background 160ms cubic-bezier(.2,0,0,1), border-color 160ms cubic-bezier(.2,0,0,1); }
      :host([data-dark]) .pill { color:#a3b3d2; }
      .pill:hover, .pill[aria-expanded=true] { background:var(--hover); border-color:var(--accent); }
      .pop { position:fixed; width:248px; max-height:320px; overflow:auto; padding:4px; border-radius:12px; background:var(--bg); border:1px solid var(--line); box-shadow:var(--sh);
        animation: in 180ms cubic-bezier(.2,0,0,1); }
      @keyframes in { from { opacity:0; translate:0 -4px; } to { opacity:1; translate:none; } }
      .h { padding:6px 8px 4px; font-size:11px; font-weight:600; color:var(--mute); }
      .it { display:flex; align-items:center; gap:9px; width:100%; padding:7px 8px; border:0; border-radius:8px; background:none; color:var(--ink); font:inherit; text-align:left; cursor:pointer;
        transition: background 120ms cubic-bezier(.2,0,0,1); }
      .it:hover, .it:focus-visible { background:var(--hover); outline:none; }
      .av { width:26px; height:26px; border-radius:50%; display:grid; place-items:center; background:var(--accent); color:var(--on); font-size:12px; font-weight:600; flex:none; }
      .tx { min-width:0; display:flex; flex-direction:column; }
      .tx b { font-weight:600; font-size:13px; }
      .tx span { font-size:11.5px; color:var(--mute); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
      .empty { padding:12px 10px; color:var(--mute); font-size:12px; line-height:1.5; }
      .foot { display:flex; align-items:center; gap:6px; margin-top:2px; padding:7px 8px; border-top:1px solid var(--line); border-radius:0; color:var(--mute); font-size:12px; }
      .toast { position:fixed; left:50%; bottom:28px; translate:-50% 0; padding:9px 14px; border-radius:8px; background:var(--accent); color:var(--on); font-size:12.5px; font-weight:550; box-shadow:var(--sh);
        animation: in 180ms cubic-bezier(.2,0,0,1); }
      @media (prefers-reduced-motion: reduce) { * { animation:none !important; transition:none !important; } }
    </style>`;
  const ICON = {
    mail: '<svg viewBox="0 0 24 24"><rect x="3.5" y="5.5" width="17" height="13" rx="2.5"/><path d="m4 7 8 6 8-6"/></svg>',
    open: '<svg viewBox="0 0 24 24"><path d="M14 4.5h5.5V10M19.5 4.5 11 13M17 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h4"/></svg>'
  };
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const pills = new Map(); // 제목 칸 → 버튼
  let pop = null;

  function closePop() { pop?.remove(); pop = null; for (const p of pills.values()) p.setAttribute('aria-expanded', 'false'); }
  async function openPop(subject, pill) {
    if (pop) { const same = pill.getAttribute('aria-expanded') === 'true'; closePop(); if (same) return; }
    const { mailGroups = [] } = await chrome.storage.local.get('mailGroups');
    pop = document.createElement('div');
    pop.className = 'pop';
    pop.innerHTML = `<div class="h">자주 보내는 묶음</div>${mailGroups.length ? mailGroups.map((g, i) => `
      <button class="it" data-i="${i}"><span class="av">${esc([...g.name][0] || '')}</span><span class="tx"><b>${esc(g.name)}</b><span>${esc((g.to || []).join(', ') || '받는 사람 없음 · 인사말만')}</span></span></button>`).join('')
      : '<div class="empty">아직 묶음이 없어요.<br>Ok87 패널의 메일 카드에서 만들어요.</div>'}
      <button class="it foot" data-act="panel">${ICON.open}Ok87에서 묶음 관리</button>`;
    const r = pill.getBoundingClientRect();
    pop.style.left = `${Math.max(8, Math.min(innerWidth - 256, r.right - 248))}px`;
    const below = r.bottom + 6 + 320 < innerHeight;
    pop.style[below ? 'top' : 'bottom'] = below ? `${r.bottom + 6}px` : `${innerHeight - r.top + 6}px`;
    root.appendChild(pop);
    pill.setAttribute('aria-expanded', 'true');
    for (const b of pop.querySelectorAll('[data-i]')) b.onclick = () => { const g = mailGroups[Number(b.dataset.i)]; closePop(); fill(subject, g); };
    pop.querySelector('[data-act=panel]').onclick = () => { closePop(); chrome.runtime.sendMessage({ type: 'OPEN_PANEL' }).catch(() => {}); };
  }

  let toastT = 0;
  function toast(text) {
    root.querySelector('.toast')?.remove();
    const t = Object.assign(document.createElement('div'), { className: 'toast', textContent: text });
    root.appendChild(t);
    clearTimeout(toastT); toastT = setTimeout(() => t.remove(), 2600);
  }

  // 제목 칸 오른쪽 끝 안쪽에 버튼을 붙인다 (창을 옮기거나 스크롤해도 따라감)
  function place() {
    const live = subjects();
    for (const [s, p] of pills) if (!live.includes(s)) { p.remove(); pills.delete(s); }
    for (const s of live) {
      let p = pills.get(s);
      if (!p) {
        p = document.createElement('button');
        p.className = 'pill'; p.type = 'button'; p.title = 'Ok87 메일 묶음으로 채우기'; p.setAttribute('aria-expanded', 'false');
        p.innerHTML = `${ICON.mail}묶음`;
        p.onmousedown = (e) => e.preventDefault(); // 쓰던 칸의 커서를 뺏지 않게
        p.onclick = () => openPop(s, p);
        root.appendChild(p); pills.set(s, p);
      }
      const r = s.getBoundingClientRect();
      p.style.left = `${Math.round(r.right - 66)}px`;
      p.style.top = `${Math.round(r.top + (r.height - 24) / 2)}px`;
    }
    if (!pills.size) closePop();
  }

  let raf = 0;
  const schedule = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; place(); }); };
  const start = () => {
    document.documentElement.appendChild(host);
    new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
    addEventListener('resize', schedule);
    addEventListener('scroll', schedule, true);
    addEventListener('mousedown', (e) => { if (pop && !e.composedPath().includes(host)) closePop(); }, true);
    addEventListener('keydown', (e) => { if (e.key === 'Escape') closePop(); }, true);
    setInterval(schedule, 1500); // 창을 끌어 옮겼을 때 (DOM 변화 없이 위치만 바뀌는 경우)
    schedule();
  };
  // 다크 테마 따라가기
  const paintTheme = (t) => {
    const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
    if (dark) host.setAttribute('data-dark', ''); else host.removeAttribute('data-dark');
  };
  chrome.storage.local.get('theme').then(({ theme }) => paintTheme(theme)).catch(() => {});
  chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.theme) paintTheme(c.theme.newValue); });

  if (document.body) start(); else addEventListener('DOMContentLoaded', start, { once: true });
})();
