// 블루라이트 차단 모드 (맨 위 프레임만, 그 아래 iframe까지 한 번에 덮는다).
// 화면 맨 위 층(top layer)에 따뜻한 주황 막을 'multiply'로 겹쳐 파란빛을 줄인다. 클릭은 그대로 통과.
// top layer에 두면 페이지 다크 모드(html filter)·전체 화면 영상보다도 위에 그려진다.
// 'blueLight' = { on, level, auto, from, to, skipUntil }  (계산 규칙은 config/bluelight.js 와 같다)
(() => {
  if (window.top !== window || window.__ok87Blue) return;
  window.__ok87Blue = { active: () => active(bl) }; // 동그라미 버튼(fab.js)이 켜짐 표시에 쓴다
  const DEF = { on: false, level: 40, auto: false, from: '21:00', to: '07:00', skipUntil: 0 };
  const mins = (s) => { const m = /^(\d{1,2}):(\d{2})$/.exec(s || ''); return m ? (Number(m[1]) % 24) * 60 + Number(m[2]) : null; };
  function active(bl) {
    if (bl.on) return true;
    if (!bl.auto || Date.now() < (bl.skipUntil || 0)) return false;
    const f = mins(bl.from); const t = mins(bl.to);
    if (f == null || t == null || f === t) return false;
    const d = new Date(); const cur = d.getHours() * 60 + d.getMinutes();
    return f < t ? cur >= f && cur < t : cur >= f || cur < t;
  }
  let bl = DEF;
  let veil = null;
  let offTimer = 0;
  const alpha = () => Math.min(0.72, Math.max(0.04, (Number(bl.level) || 40) / 100 * 0.8));

  function make() {
    const el = document.createElement('div');
    el.id = 'ok87bl-veil'; // 'ok87-' 로 시작하면 페이지 다크 CSS가 뒤집어 버려서 일부러 다르게
    el.setAttribute('aria-hidden', 'true');
    if ('popover' in el) el.popover = 'manual';
    el.style.cssText = [
      'position:fixed', 'inset:0', 'width:100vw', 'height:100vh', 'max-width:none', 'max-height:none',
      'margin:0', 'padding:0', 'border:0', 'display:block', 'overflow:hidden', 'z-index:2147483647', 'pointer-events:none',
      'filter:none', 'transform:none', 'clip-path:none', 'visibility:visible', 'animation:none', 'outline:none', 'box-shadow:none',
      'background:rgb(255,146,48)', 'mix-blend-mode:multiply', 'opacity:0',
      'transition:opacity .9s cubic-bezier(.32,.72,0,1)'
    ].map((d) => d + ' !important').join(';');
    return el;
  }
  // 맨 위로 (나중에 열린 전체 화면·대화상자보다도 위)
  function raise() {
    if (!veil) return;
    const parent = document.body || document.documentElement;
    if (veil.parentNode !== parent) parent.appendChild(veil);
    try { if (veil.matches(':popover-open')) veil.hidePopover(); veil.showPopover(); } catch {}
  }
  function paint() {
    const on = active(bl);
    if (on) {
      clearTimeout(offTimer);
      if (!veil) { veil = make(); raise(); }
      else if (!veil.isConnected) raise();
      void getComputedStyle(veil).opacity; // 처음 붙인 막도 0에서 스르륵 나타나게
      veil.style.setProperty('opacity', String(alpha()), 'important');
    } else if (veil) {
      veil.style.setProperty('opacity', '0', 'important');
      const v = veil;
      offTimer = setTimeout(() => { v.remove(); if (veil === v) veil = null; }, 950);
    }
  }
  function load(raw) { bl = { ...DEF, ...(raw || {}) }; paint(); }
  chrome.storage.local.get('blueLight').then(({ blueLight }) => load(blueLight)).catch(() => {});
  chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.blueLight) load(c.blueLight.newValue); });
  // 예약 시간 확인 (1분마다, 탭으로 돌아올 때)
  setInterval(paint, 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) paint(); });
  // 몸통이 생기면 그 안으로 옮기고, 전체 화면이 되면 다시 맨 위로
  document.addEventListener('DOMContentLoaded', raise);
  document.addEventListener('fullscreenchange', () => setTimeout(raise, 60));
  // 웹페이지가 몸통을 통째로 갈아 끼워도 다시 붙인다
  new MutationObserver(() => { if (veil && !veil.isConnected) raise(); })
    .observe(document.documentElement, { childList: true });
})();
