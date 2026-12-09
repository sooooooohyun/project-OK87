// 확장 자체 화면(패널·설정·긴 글·마인드맵)에도 블루라이트 차단 막을 씌운다. ui/theme.js 가 불러온다.
// 웹페이지 쪽(content/bluelight.js)과 같은 색·세기·예약 규칙.
import { BLUE_DEFAULT, blueActive } from '../config/bluelight.js';

let bl = BLUE_DEFAULT;
let veil = null;
let offTimer = 0;
const alpha = () => Math.min(0.72, Math.max(0.04, (Number(bl.level) || 40) / 100 * 0.8));

function make() {
  const el = document.createElement('div');
  el.id = 'ok87bl-veil';
  el.setAttribute('aria-hidden', 'true');
  el.popover = 'manual'; // 맨 위 층: 대화상자·메뉴보다도 위
  el.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;max-width:none;max-height:none;margin:0;padding:0;border:0;'
    + 'display:block;pointer-events:none;background:rgb(255,146,48);mix-blend-mode:multiply;opacity:0;'
    + 'transition:opacity .9s cubic-bezier(.32,.72,0,1);';
  return el;
}
function raise() {
  if (!veil) return;
  if (!veil.isConnected) (document.body || document.documentElement).appendChild(veil);
  try { if (veil.matches(':popover-open')) veil.hidePopover(); veil.showPopover(); } catch {}
}
function paint() {
  if (blueActive(bl)) {
    clearTimeout(offTimer);
    if (!veil) veil = make();
    if (!veil.isConnected) raise();
    void getComputedStyle(veil).opacity;
    veil.style.opacity = String(alpha());
  } else if (veil) {
    veil.style.opacity = '0';
    const v = veil;
    offTimer = setTimeout(() => { v.remove(); if (veil === v) veil = null; }, 950);
  }
}
const load = (raw) => { bl = { ...BLUE_DEFAULT, ...(raw || {}) }; paint(); };
chrome.storage.local.get('blueLight').then(({ blueLight }) => load(blueLight)).catch(() => {});
chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.blueLight) load(c.blueLight.newValue); });
setInterval(paint, 60 * 1000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) paint(); });
// 다른 대화상자가 맨 위 층에 새로 뜨면 막을 다시 그 위로
document.addEventListener('toggle', (e) => { if (veil && e.target !== veil && e.newState === 'open') raise(); }, true);
