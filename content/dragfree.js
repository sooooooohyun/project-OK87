// 드래그 프리: 드래그·복사·우클릭·글 고르기를 막아 둔 사이트에서 그 제한을 푼다 (사이트별로 켜고, 기억한다).
// 'dragFree' = { sites: [호스트] }   호스트는 맨 위 페이지 기준 (블로그 본문이 iframe 안에 있어도 같이 풀린다)
// 푸는 것:
//  ① CSS user-select:none, -webkit-user-drag, 투명한 선택 색  → 글을 고를 수 있게
//  ② contextmenu · copy · cut · selectstart · dragstart 를 막는 페이지 코드 → 우리 리스너가 먼저(document_start, window 캡처) 받아서 전달을 끊는다.
//     브라우저 기본 동작(우클릭 메뉴, 복사)은 그대로 일어난다. 붙여넣기(paste)는 편집기를 깨뜨릴 수 있어 건드리지 않는다.
//  ③ Ctrl/⌘ + C · A · X 를 막는 키 처리
//  ④ 글 위를 덮은 투명한 막(오버레이) → 마우스가 통과하게 (꺼지면 원래대로)
(() => {
  if (window.__ok87DragFree) return;
  window.__ok87DragFree = true;

  // 맨 위 페이지의 호스트 (iframe 안이면 조상 주소에서)
  function topHost() {
    try {
      const anc = location.ancestorOrigins;
      const origin = anc && anc.length ? anc[anc.length - 1] : location.origin;
      return new URL(origin).hostname.replace(/^www\./, '');
    } catch { return location.hostname.replace(/^www\./, ''); }
  }
  const host = topHost();
  if (!host) return;

  const CSS = `
    html, body, body *:not(input):not(textarea):not(select):not(button) {
      -webkit-user-select: text !important; user-select: text !important;
      -webkit-touch-callout: default !important;
    }
    img, a { -webkit-user-drag: auto !important; }
    ::selection { background: rgba(59, 82, 135, .28) !important; }`;
  const BLOCKED = ['contextmenu', 'copy', 'cut', 'selectstart', 'dragstart'];
  let on = false;
  let styleEl = null;
  const freed = new Set(); // pointer-events를 풀어 준 막

  // 페이지보다 먼저 받아서 페이지의 막는 코드까지 못 가게 한다 (기본 동작은 그대로)
  function guard(e) {
    if (!on) return;
    // 우리 확장의 화면(시메지 버튼 등)은 건드리지 않는다
    if (e.composedPath?.().some((n) => n?.id && String(n.id).startsWith('ok87-'))) return;
    e.stopImmediatePropagation();
  }
  function keyGuard(e) {
    if (!on || !(e.ctrlKey || e.metaKey) || e.altKey) return;
    const k = String(e.key || '').toLowerCase();
    if (k === 'c' || k === 'a' || k === 'x') e.stopImmediatePropagation();
  }
  for (const t of BLOCKED) window.addEventListener(t, guard, true);
  window.addEventListener('keydown', keyGuard, true);

  // 옛날 방식 on~ 속성 (document.oncontextmenu = ... return false)도 함께 비운다
  function clearInline() {
    for (const node of [document, document.documentElement, document.body]) {
      if (!node) continue;
      for (const t of BLOCKED) {
        try { if (node['on' + t]) node['on' + t] = null; } catch {}
        if (node.removeAttribute && node.getAttribute?.('on' + t)) node.removeAttribute('on' + t);
      }
    }
  }

  // 글 위를 덮은 투명한 막: 화면의 큰 부분을 덮고, 글·그림이 없고, 거의 투명한 것
  function freeOverlays() {
    if (!on || !document.body || window.top !== window) return;
    const W = window.innerWidth; const H = window.innerHeight;
    const pts = [[0.5, 0.5], [0.3, 0.4], [0.7, 0.6], [0.5, 0.25], [0.5, 0.75]];
    for (const [fx, fy] of pts) {
      const stack = document.elementsFromPoint(W * fx, H * fy);
      for (const el of stack) {
        if (el === document.body || el === document.documentElement) break;
        if (freed.has(el) || String(el.id || '').startsWith('ok87-')) continue;
        if (!isVeil(el, W, H)) break; // 맨 위가 진짜 내용이면 그만
        el.dataset.ok87Veil = el.style.getPropertyValue('pointer-events') || '-';
        el.style.setProperty('pointer-events', 'none', 'important');
        freed.add(el);
      }
    }
  }
  function isVeil(el, W, H) {
    if (/^(IMG|VIDEO|CANVAS|IFRAME|svg|INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(el.tagName)) return false;
    const cs = getComputedStyle(el);
    if (cs.position !== 'fixed' && cs.position !== 'absolute') return false;
    const r = el.getBoundingClientRect();
    if (r.width * r.height < W * H * 0.3) return false;
    if ((el.innerText || '').trim()) return false;
    if (el.querySelector('img, video, canvas, iframe, svg, input, button')) return false;
    const bg = /rgba?\(([^)]+)\)/.exec(cs.backgroundColor);
    const alpha = bg ? (bg[1].split(',')[3] === undefined ? 1 : Number(bg[1].split(',')[3])) : 0;
    const clearBg = alpha < 0.05 && cs.backgroundImage === 'none';
    return Number(cs.opacity) < 0.05 || clearBg;
  }
  function restoreOverlays() {
    for (const el of freed) {
      const v = el.dataset.ok87Veil;
      if (v === '-') el.style.removeProperty('pointer-events'); else el.style.setProperty('pointer-events', v);
      delete el.dataset.ok87Veil;
    }
    freed.clear();
  }

  let mo = null;
  let moTimer = 0;
  function apply(next) {
    on = next;
    if (on) {
      if (!styleEl) {
        styleEl = document.createElement('style');
        styleEl.id = 'ok87-dragfree-style';
        styleEl.textContent = CSS;
      }
      if (!styleEl.isConnected) (document.head || document.documentElement).appendChild(styleEl);
      clearInline();
      freeOverlays();
      // 나중에 덮이는 막·속성도 따라 푼다 (잦은 변화는 한 번에 모아서)
      if (!mo) {
        mo = new MutationObserver(() => {
          clearTimeout(moTimer);
          moTimer = setTimeout(() => {
            if (!on) return;
            if (styleEl && !styleEl.isConnected) (document.head || document.documentElement).appendChild(styleEl);
            clearInline(); freeOverlays();
          }, 600);
        });
        mo.observe(document.documentElement, { childList: true, subtree: true });
      }
    } else {
      styleEl?.remove();
      mo?.disconnect(); mo = null;
      clearTimeout(moTimer);
      restoreOverlays();
    }
  }
  const wants = (df) => Boolean(df && (df.sites || []).includes(host));
  chrome.storage.local.get('dragFree').then(({ dragFree }) => apply(wants(dragFree))).catch(() => {});
  chrome.storage.onChanged.addListener((c, area) => {
    if (area === 'local' && c.dragFree && wants(c.dragFree.newValue) !== on) apply(wants(c.dragFree.newValue));
  });
  document.addEventListener('DOMContentLoaded', () => { if (on) apply(true); });
  window.addEventListener('load', () => { if (on) apply(true); });
})();
