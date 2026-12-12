// 스크린샷 메모: 페이지 위에서 담을 영역을 드래그로 고른다. (필요할 때만 서비스 워커가 넣는 스크립트)
// 고른 뒤 → 서비스 워커가 캡처·압축·저장 → 여기서 "한 줄 메모" 칸을 띄워 받는다.
(() => {
  if (window.__ok87Shot) { window.__ok87Shot(); return; }
  const OUR = ['ok87-shimeji-host', 'ok87-fab-host', 'ok87-snack-host'];
  const FONT = '"Pretendard", system-ui, -apple-system, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
  let busy = false;

  const css = `
    :host { all: initial; }
    * { box-sizing: border-box; font-family: ${FONT}; }
    .mask { position: fixed; inset: 0; cursor: crosshair; background: rgba(15, 22, 38, .38); z-index: 1; }
    .mask.has { background: transparent; }
    .sel { position: fixed; display: none; border: 2px solid #ffffff; border-radius: 4px; z-index: 2; pointer-events: none;
      box-shadow: 0 0 0 1px #3b5287, 0 0 0 100vmax rgba(15, 22, 38, .45); }
    .size { position: absolute; left: -2px; bottom: calc(100% + 6px); padding: 2px 8px; border-radius: 8px;
      background: #3b5287; color: #ffffff; font-size: 11px; font-weight: 600; white-space: nowrap; }
    .hint { position: fixed; top: 16px; left: 50%; transform: translateX(-50%); z-index: 3; display: flex; align-items: center; gap: 8px;
      padding: 8px 16px; border-radius: 8px; background: #3b5287; color: #ffffff;
      font-size: 13px; font-weight: 600; box-shadow: 0 10px 24px -10px rgba(15, 22, 38, .7); pointer-events: none; white-space: nowrap; }
    .hint { pointer-events: auto; padding: 5px 6px 5px 16px; }
    .hint .t { margin-right: 4px; }
    .hint button { display: inline-flex; align-items: center; gap: 6px; padding: 6px 12px; border: none; border-radius: 8px; cursor: pointer;
      background: rgba(255,255,255,.16); color: #ffffff; font: inherit; font-size: 12px; font-weight: 600; transition: background .2s, transform .15s; }
    .hint button:hover { background: #ffffff; color: #3b5287; }
    .hint button:active { transform: scale(.95); }
    .hint button.x { width: 30px; height: 30px; padding: 0; justify-content: center; font-size: 13px; }
    .hint kbd { padding: 0 5px; border-radius: 6px; background: rgba(255,255,255,.18); font: inherit; font-size: 10px; opacity: .85; }
    .hint button:hover kbd { background: #e4e9f3; }
    .busy { position: fixed; inset: 0; z-index: 6; cursor: progress; }
    .note { position: fixed; z-index: 4; width: 300px; display: flex; flex-direction: column; gap: 8px; padding: 10px; border-radius: 12px;
      background: #ffffff; color: #172238; box-shadow: 0 1px 2px rgba(23, 34, 56, .06), 0 18px 40px -14px rgba(23, 34, 56, .45);
      animation: pop .28s cubic-bezier(.2, 0, 0, 1); }
    @keyframes pop { from { opacity: 0; transform: translateY(6px) scale(.97); } }
    .top { display: flex; align-items: center; gap: 10px; }
    .top img { width: 46px; height: 46px; object-fit: cover; border-radius: 8px; background: #f0f3f9; flex: none; }
    .top b { flex: 1; font-size: 13px; font-weight: 650; }
    .top small { display: block; font-size: 11px; font-weight: 600; color: #7b90bb; }
    .x { flex: none; width: 26px; height: 26px; border: none; border-radius: 50%; background: transparent; color: #a3b3d2; cursor: pointer; font-size: 13px; }
    .x:hover { background: #f0f3f9; color: #3b5287; }
    form { margin: 0; display: flex; align-items: center; gap: 4px; padding: 3px 3px 3px 14px; border-radius: 8px; background: #f0f3f9; border: 1.5px solid transparent; }
    form:focus-within { background: #ffffff; border-color: #5a73a6; }
    input { flex: 1; min-width: 0; padding: 7px 2px; border: none; outline: none; background: transparent; color: #172238; font-size: 13px; }
    input::placeholder { color: #a3b3d2; }
    .go { flex: none; width: 30px; height: 30px; border: none; border-radius: 50%; display: grid; place-items: center; cursor: pointer;
      color: #ffffff; background: #3b5287; }
    .toast { position: fixed; left: 50%; bottom: 28px; transform: translateX(-50%); z-index: 5; padding: 9px 18px; border-radius: 8px;
      background: #243556; color: #ffffff; font-size: 13px; font-weight: 600; box-shadow: 0 10px 24px -10px rgba(15, 22, 38, .7); animation: pop .25s; }
    /* 스크롤 칸 고르기: 따로 스크롤되는 칸을 점선으로 보여 주고, 마우스를 올린 칸만 밝게 */
    .hint button.on { background: #ffffff; color: #3b5287; }
    .hint .sep { width: 1px; height: 18px; margin: 0 2px; background: rgba(255,255,255,.22); }
    .hint button.pet { padding: 6px 10px; }
    .hint button.pet .sw { position: relative; width: 26px; height: 15px; border-radius: 99px; background: rgba(255,255,255,.24); transition: background .25s; }
    .hint button.pet .sw::after { content: ''; position: absolute; top: 2px; left: 2px; width: 11px; height: 11px; border-radius: 50%; background: #ffffff;
      box-shadow: 0 1px 3px rgba(15, 22, 38, .35); transition: transform .28s cubic-bezier(.3, 1.4, .5, 1); }
    .hint button.pet.on .sw { background: #3b5287; }
    .hint button.pet.on .sw::after { transform: translateX(11px); }
    .hint button.pet:hover .sw { background: #c9d3e6; }
    .hint button.pet.on:hover .sw { background: #3b5287; }
    .hint button.on kbd { background: #e4e9f3; }
    .mask.boxing { cursor: pointer; background: rgba(15, 22, 38, .22); }
    .mask.boxing.has { background: transparent; }
    .cands { position: fixed; inset: 0; z-index: 1; pointer-events: none; }
    .cand { position: fixed; border: 1.5px dashed rgba(255, 255, 255, .85); border-radius: 6px;
      box-shadow: 0 0 0 1px rgba(59, 82, 135, .55), inset 0 0 0 1px rgba(59, 82, 135, .35);
      background: rgba(90, 115, 166, .10); opacity: 0; animation: candIn .42s cubic-bezier(.2, 0, 0, 1) forwards; }
    @keyframes candIn { from { opacity: 0; transform: scale(.985); } to { opacity: 1; transform: none; } }
    .box { position: fixed; display: none; z-index: 2; pointer-events: none; border: 2px solid #ffffff; border-radius: 6px;
      box-shadow: 0 0 0 1px #3b5287, 0 0 0 4px rgba(90, 115, 166, .35), 0 0 0 100vmax rgba(15, 22, 38, .45);
      transition: left .2s cubic-bezier(.2, 0, 0, 1), top .2s cubic-bezier(.2, 0, 0, 1), width .2s cubic-bezier(.2, 0, 0, 1), height .2s cubic-bezier(.2, 0, 0, 1); }
    .box .tag { position: absolute; left: -2px; bottom: calc(100% + 6px); display: inline-flex; align-items: center; gap: 6px;
      padding: 3px 10px 3px 8px; border-radius: 8px; background: #3b5287; color: #ffffff; font-size: 11px; font-weight: 600; white-space: nowrap;
      box-shadow: 0 6px 16px -8px rgba(15, 22, 38, .7); }
    .box.low .tag { bottom: auto; top: 6px; left: 6px; }
    .box .tag svg { flex: none; }
    .box .tag i { font-style: normal; opacity: .72; font-weight: 500; }
    .box.pulse { animation: boxPulse .5s cubic-bezier(.2, 0, 0, 1); }
    @keyframes boxPulse { 40% { box-shadow: 0 0 0 1px #3b5287, 0 0 0 9px rgba(90, 115, 166, .28), 0 0 0 100vmax rgba(15, 22, 38, .45); } }`;

  function makeHost() {
    const host = document.createElement('div');
    host.id = 'ok87-shot-host';
    host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;';
    const shadow = host.attachShadow({ mode: 'closed' });
    shadow.innerHTML = `<style>${css}</style><div></div>`;
    document.documentElement.appendChild(host);
    return { host, root: shadow.lastChild };
  }

  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  let keyHandler = null;
  // 우리 캐릭터·버튼은 사진에 안 나오게 잠깐 숨긴다
  const hideOurs = () => {
    const els = OUR.map((id) => document.getElementById(id)).filter(Boolean);
    for (const el of els) el.style.setProperty('visibility', 'hidden', 'important');
    return els;
  };
  const showOurs = (els) => { for (const el of els) el.style.removeProperty('visibility'); };
  // 시메지 켜고 끄기: 켜 두면 사진에도 나오고, 끄면 고르는 동안부터 숨긴다 (마지막 선택 기억)
  let petOn = false;
  const PET = 'ok87-shimeji-host';
  const setPet = (on) => {
    petOn = on;
    const el = document.getElementById(PET);
    if (el) { if (on) el.style.removeProperty('visibility'); else el.style.setProperty('visibility', 'hidden', 'important'); }
  };
  const petBack = () => document.getElementById(PET)?.style.removeProperty('visibility'); // 끝나면 다시 보이게
  const hideForShot = () => {
    const els = OUR.filter((id) => id !== PET || !petOn).map((id) => document.getElementById(id)).filter(Boolean);
    for (const el of els) el.style.setProperty('visibility', 'hidden', 'important');
    return els;
  };
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === 'MEMO_SHOT_KEY' && keyHandler) keyHandler(msg.key);
  });

  function start() {
    if (busy) return;
    busy = true;
    document.getElementById('ok87-shot-host')?.remove();
    const { host, root } = makeHost();
    host.style.pointerEvents = 'auto';
    root.insertAdjacentHTML('beforeend', `
      <div class="mask"></div><div class="cands"></div><div class="sel"><span class="size"></span></div>
      <div class="box"><span class="tag"></span></div>
      <div class="hint"><span class="t">드래그해서 고르기</span>
        <button type="button" class="b-view" title="지금 보이는 화면 그대로 (Enter)">화면 전체 <kbd>Enter</kbd></button>
        <button type="button" class="b-page" title="스크롤 끝까지 이어 붙여서 (P)">페이지 전체 <kbd>P</kbd></button>
        <button type="button" class="b-box" title="페이지 안에서 따로 스크롤되는 칸만 끝까지 (S)">스크롤 칸 <kbd>S</kbd></button>
        <span class="sep"></span>
        <button type="button" class="pet b-pet" title="시메지를 사진에 넣을지 (H)">시메지 <span class="sw"></span></button>
        <button type="button" class="x b-cancel" title="취소 (Esc)"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M7 7l10 10M17 7 7 17"/></svg></button></div>`);
    const mask = root.querySelector('.mask');
    const sel = root.querySelector('.sel');
    const size = root.querySelector('.size');
    let p0 = null;
    let rect = null;

    const draw = (x, y) => {
      rect = { x: Math.min(p0.x, x), y: Math.min(p0.y, y), w: Math.abs(x - p0.x), h: Math.abs(y - p0.y) };
      Object.assign(sel.style, { display: 'block', left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.w}px`, height: `${rect.h}px` });
      size.textContent = `${Math.round(rect.w)} × ${Math.round(rect.h)}`;
      mask.classList.add('has');
    };
    mask.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      if (boxing) { if (hoverBox(e.clientX, e.clientY)) doneBox(boxEl); return; }
      p0 = { x: e.clientX, y: e.clientY }; mask.setPointerCapture(e.pointerId);
    });
    mask.addEventListener('pointermove', (e) => {
      if (boxing) { last = { x: e.clientX, y: e.clientY }; if (!raf) raf = requestAnimationFrame(() => { raf = 0; hoverBox(last.x, last.y); }); return; }
      if (p0) draw(e.clientX, e.clientY);
    });
    mask.addEventListener('pointerup', () => {
      if (!p0) return;
      p0 = null;
      if (rect && rect.w >= 8 && rect.h >= 8) done(rect);
      else { rect = null; sel.style.display = 'none'; mask.classList.remove('has'); }
    });
    // ── 스크롤 칸 고르기 ──
    const tHint = root.querySelector('.hint .t');
    const bBox = root.querySelector('.b-box');
    const candsEl = root.querySelector('.cands');
    const box = root.querySelector('.box');
    const tag = box.querySelector('.tag');
    let boxing = false, boxEl = null, raf = 0, last = null, list = [];
    const ICON = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="3" width="14" height="18" rx="3"/><path d="M12 8v8M9.5 13.5 12 16l2.5-2.5"/></svg>';
    const showBox = (el) => {
      boxEl = el;
      if (!el) { box.style.display = 'none'; mask.classList.remove('has'); return; }
      const r = clipRect(el);
      Object.assign(box.style, { display: 'block', left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
      box.classList.toggle('low', r.y < 30);
      tag.innerHTML = `${ICON}눌러서 칸 전체 찍기 <i>${el.scrollHeight.toLocaleString()}px</i>`;
      mask.classList.add('has');
    };
    function hoverBox(x, y) {
      const el = scrollerAt(x, y, host);
      if (el !== boxEl) showBox(el);
      return el;
    }
    const paintCands = () => {
      candsEl.innerHTML = '';
      list.forEach((el, i) => {
        const r = clipRect(el);
        if (r.w < 2 || r.h < 2) return;
        const d = document.createElement('div');
        d.className = 'cand';
        Object.assign(d.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px`, animationDelay: `${Math.min(i, 8) * 40}ms` });
        candsEl.appendChild(d);
      });
    };
    const onScroll = () => { if (!boxing) return; paintCands(); if (boxEl) showBox(boxEl); };
    const boxMode = (on) => {
      if (on) {
        list = findScrollers(host);
        if (!list.length) { flash('이 화면에는 따로 스크롤되는 칸이 없어요.'); return; }
      }
      boxing = on;
      p0 = null; rect = null; sel.style.display = 'none';
      mask.classList.toggle('boxing', on);
      mask.classList.remove('has');
      bBox.classList.toggle('on', on);
      tHint.textContent = on ? '스크롤되는 칸을 눌러 고르기' : '드래그해서 고르기';
      if (on) { paintCands(); if (list.length === 1) { showBox(list[0]); box.classList.add('pulse'); } }
      else { candsEl.innerHTML = ''; showBox(null); }
    };
    const flash = (text) => { const old = tHint.textContent; tHint.textContent = text; setTimeout(() => { if (tHint.textContent === text) tHint.textContent = old; }, 1800); };
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);

    const cancel = () => { quit(); petBack(); chrome.runtime.sendMessage({ type: 'MEMO_SHOT_AREA', cancel: true }).catch(() => {}); };
    const view = () => done({ x: 0, y: 0, w: innerWidth, h: innerHeight });
    // 키: 페이지에 포커스가 있을 때는 여기서, 패널에 있을 때는 패널 → 서비스 워커 → 여기(onKeyMsg)로 온다
    const act = (key) => {
      if (key === 'Escape') cancel();
      else if (key === 'Enter') view();
      else if (key === 'p' || key === 'P') page();
      else if (key === 's' || key === 'S') boxMode(!boxing);
      else if (key === 'h' || key === 'H') togglePet();
      else return false;
      return true;
    };
    const onKey = (e) => { if (!e.isComposing && act(e.key)) { e.preventDefault(); e.stopPropagation(); } };
    window.addEventListener('keydown', onKey, true);
    keyHandler = act;
    root.querySelector('.b-view').onclick = view;
    root.querySelector('.b-page').onclick = () => page();
    bBox.onclick = () => boxMode(!boxing);
    const bPet = root.querySelector('.b-pet');
    const paintPet = () => { bPet.classList.toggle('on', petOn); bPet.title = petOn ? '시메지가 사진에 나와요. 누르면 숨겨요 (H)' : '시메지를 숨기고 찍어요. 누르면 보여요 (H)'; };
    const togglePet = () => { setPet(!petOn); paintPet(); chrome.storage.local.set({ shotPetOn: petOn }).catch(() => {}); };
    bPet.onclick = togglePet;
    paintPet();
    setPet(petOn);
    chrome.storage.local.get('shotPetOn').then(({ shotPetOn }) => { if (!!shotPetOn !== petOn) { setPet(!!shotPetOn); paintPet(); } }).catch(() => {});
    root.querySelector('.b-cancel').onclick = cancel;
    const quit = () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
      if (raf) cancelAnimationFrame(raf);
      keyHandler = null; host.remove(); busy = false;
    };

    // 스크롤 칸 전체: 서비스 워커가 그 칸만 조금씩 내리며 찍어 이어 붙인다
    async function doneBox(el) {
      if (!el) return;
      const near = clipRect(el);
      quit();
      busy = true;
      el.setAttribute('data-ok87-box', '1');
      const hidden = hideForShot();
      const cover = makeHost(); // 찍는 동안 클릭·스크롤 막기 (투명)
      cover.host.style.pointerEvents = 'auto';
      cover.root.innerHTML = '<div class="busy"></div>';
      await frame();
      let res = null;
      try { res = await chrome.runtime.sendMessage({ type: 'MEMO_SHOT_BOX' }); } catch { res = null; }
      el.removeAttribute('data-ok87-box');
      cover.host.remove();
      showOurs(hidden); petBack();
      busy = false;
      if (res?.attached) toast(res.toast || '메모에 스크린샷을 붙였어요!');
      else if (res?.ok) askNote({ x: near.x, y: near.y, w: near.w, h: Math.min(near.h, innerHeight - near.y) }, res);
      else toast(res?.reason || '칸을 찍지 못했어요. 페이지를 새로고침하고 다시 해 주세요.');
    }

    // 페이지 전체: 서비스 워커가 스크롤하면서 여러 번 찍어 이어 붙인다
    async function page() {
      quit();
      busy = true;
      const hidden = hideForShot();
      const cover = makeHost(); // 찍는 동안 클릭·스크롤 막기 (투명)
      cover.host.style.pointerEvents = 'auto';
      cover.root.innerHTML = '<div class="busy"></div>';
      let res = null;
      try { res = await chrome.runtime.sendMessage({ type: 'MEMO_SHOT_PAGE' }); } catch { res = null; }
      cover.host.remove();
      showOurs(hidden); petBack();
      busy = false;
      const r = { x: innerWidth / 2 - 150, y: 70, w: 300, h: 0 };
      if (res?.attached) toast(res.toast || '메모에 스크린샷을 붙였어요!');
      else if (res?.ok) askNote(r, res);
      else toast(res?.reason || '캡처하지 못했어요. 페이지를 새로고침하고 다시 해 주세요.');
    }

    async function done(r) {
      quit();
      busy = true;
      const hidden = hideForShot();
      await frame();
      let res = null;
      try {
        res = await chrome.runtime.sendMessage({ type: 'MEMO_SHOT_AREA', rect: r, vw: innerWidth, vh: innerHeight });
      } catch { res = null; }
      showOurs(hidden); petBack();
      busy = false;
      if (res?.attached) toast(res.toast || '메모에 스크린샷을 붙였어요!');
      else if (res?.ok) askNote(r, res);
      else toast(res?.reason || '캡처하지 못했어요. 확장 프로그램을 새로고침했다면 페이지도 새로고침해 주세요.');
    }
  }

  // 따로 스크롤되는 칸인지 (페이지 자체 스크롤은 '페이지 전체'가 맡는다)
  function isScroller(el) {
    if (!el || el === document.body || el === document.documentElement || el.nodeType !== 1) return false;
    if (el.scrollHeight - el.clientHeight < 24 || el.clientHeight < 60 || el.clientWidth < 80) return false;
    return /(auto|scroll|overlay)/.test(getComputedStyle(el).overflowY);
  }
  const parentOf = (n) => n.parentElement || (n.getRootNode?.() instanceof ShadowRoot ? n.getRootNode().host : null);
  const ours = (el, host) => el === host || OUR.includes(el.id) || el.id === 'ok87-shot-host';
  // 마우스 아래에서 가장 가까운 스크롤 칸
  function scrollerAt(x, y, host) {
    for (const top of document.elementsFromPoint(x, y)) {
      if (ours(top, host)) continue;
      for (let n = top; n && n !== document.body && n !== document.documentElement; n = parentOf(n)) if (isScroller(n)) return n;
      return null;
    }
    return null;
  }
  // 지금 화면에 보이는 스크롤 칸들 (바깥 칸 안에 든 작은 칸도 포함, 최대 24개)
  function findScrollers(host) {
    const out = [];
    const all = document.body ? document.body.getElementsByTagName('*') : [];
    for (let i = 0; i < all.length && out.length < 24; i++) {
      const el = all[i];
      if (el.scrollHeight - el.clientHeight < 24 || ours(el, host)) continue;
      if (!isScroller(el)) continue;
      const r = clipRect(el);
      if (r.w > 40 && r.h > 40) out.push(el);
    }
    return out;
  }
  // 칸에서 화면에 보이는 부분 (테두리 안쪽)
  function clipRect(el) {
    const b = el.getBoundingClientRect();
    const x0 = Math.max(0, b.left), y0 = Math.max(0, b.top);
    const x1 = Math.min(innerWidth, b.right), y1 = Math.min(innerHeight, b.bottom);
    return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
  }

  // 캡처 뒤: 고른 영역 아래(자리가 없으면 위)에 한 줄 메모 칸
  function askNote(r, res) {
    const { host, root } = makeHost();
    root.insertAdjacentHTML('beforeend', `
      <div class="note" style="pointer-events:auto">
        <div class="top"><img alt=""><b>메모에 담았어요<small>한 줄 남겨 두면 나중에 찾기 쉬워요</small></b><button class="x" title="닫기"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M7 7l10 10M17 7 7 17"/></svg></button></div>
        <form><input maxlength="300" placeholder="무슨 화면인지 한 줄 (Enter)"><button class="go" title="저장">
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg></button></form>
      </div>`);
    const box = root.querySelector('.note');
    root.querySelector('img').src = res.thumb || '';
    const W = 300;
    const left = Math.min(Math.max(8, r.x), innerWidth - W - 8);
    const below = r.y + r.h + 10;
    const top = below + 130 < innerHeight ? below : Math.max(8, Math.min(r.y - 130, innerHeight - 140));
    Object.assign(box.style, { left: `${left}px`, top: `${top}px` });
    const input = root.querySelector('input');
    const close = () => { window.removeEventListener('pointerdown', outside, true); host.remove(); };
    const outside = (e) => { if (!e.composedPath().includes(host)) close(); };
    setTimeout(() => window.addEventListener('pointerdown', outside, true), 0);
    // 페이지 단축키(유튜브 등)가 글자 입력을 가로채지 않게
    for (const ev of ['keydown', 'keyup', 'keypress']) input.addEventListener(ev, (e) => { e.stopPropagation(); if (ev === 'keydown' && e.key === 'Escape') close(); });
    root.querySelector('.x').onclick = close;
    root.querySelector('form').onsubmit = async (e) => {
      e.preventDefault();
      const text = input.value.trim();
      close();
      if (text) await chrome.runtime.sendMessage({ type: 'MEMO_SHOT_NOTE', id: res.id, text }).catch(() => {});
      toast(text ? '메모까지 저장했어요!' : '스크린샷만 저장했어요.');
    };
    input.focus({ preventScroll: true });
  }

  function toast(text) {
    const { host, root } = makeHost();
    const t = document.createElement('div');
    t.className = 'toast';
    t.textContent = text;
    root.appendChild(t);
    setTimeout(() => host.remove(), 2200);
  }

  window.__ok87Shot = start;
  start();
})();
