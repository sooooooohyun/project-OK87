// 탭 볼륨 카드: 소리 나는 탭(+ 볼륨을 바꿔 둔 탭, 지금 탭)마다 막대로 0~600% 세세하게.
// 막대 앞 70%는 0~100%(세세하게), 뒤 30%는 100~600% 부스트 구간. 100% 근처에선 살짝 달라붙는다.
import { emptyHTML, esc, hostOf } from '../ui.js';

const MAX = 600, POS = 1000, KNEE = 700; // 막대 값 0~1000, 700 = 100%
const toPos = (v) => (v <= 100 ? v * KNEE / 100 : KNEE + (v - 100) * (POS - KNEE) / (MAX - 100));
function toPct(p) {
  if (p >= KNEE - 7 && p <= KNEE + 4) return 100; // 100%에 자석처럼
  if (p <= KNEE) return Math.round(p * 100 / KNEE);
  return Math.min(MAX, Math.round((100 + (p - KNEE) * (MAX - 100) / (POS - KNEE)) / 5) * 5);
}
const BOLT = '<svg viewBox="0 0 24 24" width="11" height="11" fill="currentColor" aria-hidden="true"><path d="M13.5 2 5 13.5h6L10 22l9-12h-6.2z"/></svg>';

let box = null;
let listening = false;
let renderTimer = null;
let dragging = false; // 막대를 끄는 중엔 다시 그리지 않음
const area = chrome.storage.session || chrome.storage.local;
const send = (msg) => chrome.runtime.sendMessage(msg).catch(() => null);
const SPK = '<path d="M4 9.5v5h3.8L13 18.5v-13L7.8 9.5z"/>';
const icon = (v, muted) => `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SPK}${muted || v === 0 ? '<path d="m16.5 9.5 5 5m0-5-5 5"/>' : v < 50 ? '<path d="M16.3 9.2a4 4 0 0 1 0 5.6"/>' : '<path d="M16.3 9.2a4 4 0 0 1 0 5.6M18.8 6.7a7.5 7.5 0 0 1 0 10.6"/>'}</svg>`;

function later() {
  clearTimeout(renderTimer);
  renderTimer = setTimeout(() => { if (!dragging) render(); }, 150);
}

async function render() {
  if (!box?.isConnected) return;
  const { tabVolumes = {} } = await area.get('tabVolumes');
  const all = (await chrome.tabs.query({})).filter((t) => /^https?:/.test(t.url || ''));
  const [active] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  const list = all.filter((t) => t.audible || t.mutedInfo?.muted || t.id in tabVolumes || t.id === active?.id)
    .sort((a, b) => (b.audible - a.audible) || ((b.id === active?.id) - (a.id === active?.id)));
  injectStyle();
  box.innerHTML = `
    <div class="vol">
      <div class="vol-head"><h2>탭 볼륨</h2>${Object.keys(tabVolumes).length ? '<button class="ok-ghost vol-all">모두 원래대로</button>' : ''}</div>
      <ul class="vol-list"></ul>
      <p class="vol-note">100%를 넘기면 소리를 키우면서 찢어짐 방지가 자동으로 켜져요. 넷플릭스 같은 보호 영상이나 일부 사이트는 100%까지만 돼요.</p>
    </div>`;
  const ul = box.querySelector('.vol-list');
  if (!list.length) ul.outerHTML = emptyHTML('', '소리 나는 탭이 없어요', '음악이나 영상을 틀면 여기에 나타나요.');
  for (const t of list) {
    const v = tabVolumes[t.id] ?? 100;
    const muted = Boolean(t.mutedInfo?.muted);
    const li = document.createElement('li');
    li.className = 'vol-row' + (muted ? ' muted' : '') + (t.audible ? ' playing' : '') + (v > 100 ? ' boost' : '');
    li.innerHTML = `
      <div class="vol-top">
        <span class="vol-fav">${t.favIconUrl ? `<img src="${esc(t.favIconUrl)}" alt="">` : ''}</span>
        <div class="vol-info"><b>${esc(t.title || hostOf(t.url))}</b>
          <span>${esc(hostOf(t.url))}${t.audible ? ' · <i class="vol-eq"><s></s><s></s><s></s></i> 재생 중' : t.id === active?.id ? ' · 지금 탭' : ''}<em class="vol-badge">${BOLT}부스트</em></span></div>
        <button class="vol-mute" title="${muted ? '음소거 풀기' : '음소거'}">${icon(v, muted)}</button>
      </div>
      <div class="vol-ctrl">
        <div class="vol-slide"><input type="range" class="vol-range" min="0" max="${POS}" step="1" value="${toPos(v)}" style="--v:${toPos(v) / 10}%" aria-label="볼륨" aria-valuetext="${v}%"><i class="vol-tick" title="100%"></i></div>
        <span class="vol-pct">${v}%</span>
        <button class="vol-reset" title="원래대로 (100%)"${v === 100 && !muted ? ' disabled' : ''}><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4.5v4h4"/></svg></button>
      </div>`;
    const range = li.querySelector('.vol-range');
    const pct = li.querySelector('.vol-pct');
    const muteBtn = li.querySelector('.vol-mute');
    let timer = null;
    range.oninput = () => {
      dragging = true;
      const n = toPct(Number(range.value));
      range.style.setProperty('--v', `${toPos(n) / 10}%`);
      range.setAttribute('aria-valuetext', `${n}%`);
      pct.textContent = `${n}%`;
      li.classList.toggle('boost', n > 100);
      muteBtn.innerHTML = icon(n, muted);
      clearTimeout(timer);
      timer = setTimeout(() => send({ type: 'VOLUME_SET', tabId: t.id, pct: n }), 60); // 끄는 동안 바로바로
    };
    range.onchange = async () => { clearTimeout(timer); await send({ type: 'VOLUME_SET', tabId: t.id, pct: toPct(Number(range.value)) }); dragging = false; later(); };
    muteBtn.onclick = () => send({ type: 'VOLUME_MUTE', tabId: t.id, muted: !muted });
    li.querySelector('.vol-reset').onclick = () => send({ type: 'VOLUME_RESET', tabId: t.id });
    ul.appendChild(li);
  }
  const allBtn = box.querySelector('.vol-all');
  if (allBtn) allBtn.onclick = async () => { for (const id of Object.keys(tabVolumes)) await send({ type: 'VOLUME_RESET', tabId: Number(id) }); };
}

// 부스트 구간 모양 (공용 CSS를 건드리지 않으려고 여기서 한 번만 넣는다). 색은 역할 토큰 → 다크 모드 자동.
function injectStyle() {
  if (document.getElementById('ok87-vol-boost')) return;
  const st = document.createElement('style');
  st.id = 'ok87-vol-boost';
  st.textContent = `
html:root .vol-slide { position: relative; flex: 1; min-width: 0; display: flex; align-items: center; }
html:root .vol-slide .vol-range { width: 100%; }
html:root .vol-tick { position: absolute; left: calc(7px + (100% - 14px) * .7); top: 50%; width: 2px; height: 10px; margin: -5px 0 0 -1px;
  border-radius: 1px; background: var(--line-2); pointer-events: none; transition: background .2s, height .2s; }
html:root .vol-row.boost .vol-tick { background: var(--surface); height: 4px; margin-top: -2px; }
html:root .vol-row.boost .vol-range::-webkit-slider-runnable-track {
  background: linear-gradient(90deg, var(--accent-text, var(--accent)) 0 70%, #3b5287 70%, #7b90bb var(--v), var(--track) var(--v)) !important; }
html[data-theme="dark"]:root .vol-row.boost .vol-range::-webkit-slider-runnable-track {
  background: linear-gradient(90deg, var(--accent-text) 0 70%, #7b90bb 70%, #d6deec var(--v), var(--track) var(--v)) !important; }
html:root .vol-row.boost .vol-range::-webkit-slider-thumb { border-color: #5a73a6 !important; animation: vol-glow 1.8s ease-in-out infinite; }
@keyframes vol-glow { 0%, 100% { box-shadow: 0 0 0 0 rgba(90, 115, 166, .4); } 50% { box-shadow: 0 0 0 5px rgba(90, 115, 166, 0); } }
html:root .vol-pct { width: 44px; transition: color .2s; }
html:root .vol-row.boost .vol-pct { color: #3b5287 !important; }
html[data-theme="dark"]:root .vol-row.boost .vol-pct { color: #d6deec !important; }
html:root .vol-badge { display: inline-flex; align-items: center; gap: 2px; margin-left: 6px; padding: 1px 6px 1px 4px; border-radius: 999px;
  font-style: normal; font-size: 10px; font-weight: 600; letter-spacing: -.01em; color: #ffffff; background: linear-gradient(135deg, #243556, #5a73a6);
  opacity: 0; transform: translateY(2px) scale(.9); transition: opacity .2s cubic-bezier(.2,.7,.3,1), transform .25s cubic-bezier(.2,.7,.3,1); pointer-events: none; }
html:root .vol-row.boost .vol-badge { opacity: 1; transform: none; }
html[data-theme="dark"]:root .vol-badge { background: linear-gradient(135deg, #3b5287, #7b90bb); }
@media (prefers-reduced-motion: reduce) { html:root .vol-row.boost .vol-range::-webkit-slider-thumb { animation: none; } html:root .vol-badge { transition: none; } }`;
  document.head.appendChild(st);
}

export default {
  id: 'volume', name: '탭 볼륨', icon: '🎚️', enabled: true, alwaysVisible: false,
  panelView(container) {
    box = container;
    if (!listening) {
      listening = true;
      chrome.tabs.onUpdated.addListener((id, info) => { if ('audible' in info || 'mutedInfo' in info || 'title' in info) later(); });
      chrome.tabs.onRemoved.addListener(later);
      chrome.tabs.onActivated.addListener(later);
      chrome.storage.onChanged.addListener((c) => { if (c.tabVolumes) later(); });
    }
    render();
  },
  handlers: {}
};
