// 탭 볼륨 카드: 소리 나는 탭(+ 볼륨을 바꿔 둔 탭, 지금 탭)마다 막대로 0~100% 세세하게.
import { emptyHTML } from '../ui.js';

let box = null;
let listening = false;
let renderTimer = null;
let dragging = false; // 막대를 끄는 중엔 다시 그리지 않음
const area = chrome.storage.session || chrome.storage.local;
const send = (msg) => chrome.runtime.sendMessage(msg).catch(() => null);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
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
  box.innerHTML = `
    <div class="vol">
      <div class="vol-head"><h2>탭 볼륨</h2>${Object.keys(tabVolumes).length ? '<button class="ok-ghost vol-all">모두 원래대로</button>' : ''}</div>
      <ul class="vol-list"></ul>
    </div>`;
  const ul = box.querySelector('.vol-list');
  if (!list.length) ul.outerHTML = emptyHTML('', '소리 나는 탭이 없어요', '음악이나 영상을 틀면 여기에 나타나요.');
  for (const t of list) {
    const v = tabVolumes[t.id] ?? 100;
    const muted = Boolean(t.mutedInfo?.muted);
    const li = document.createElement('li');
    li.className = 'vol-row' + (muted ? ' muted' : '') + (t.audible ? ' playing' : '');
    li.innerHTML = `
      <div class="vol-top">
        <span class="vol-fav">${t.favIconUrl ? `<img src="${esc(t.favIconUrl)}" alt="">` : ''}</span>
        <div class="vol-info"><b>${esc(t.title || hostOf(t.url))}</b>
          <span>${esc(hostOf(t.url))}${t.audible ? ' · <i class="vol-eq"><s></s><s></s><s></s></i> 재생 중' : t.id === active?.id ? ' · 지금 탭' : ''}</span></div>
        <button class="vol-mute" title="${muted ? '음소거 풀기' : '음소거'}">${icon(v, muted)}</button>
      </div>
      <div class="vol-ctrl">
        <input type="range" class="vol-range" min="0" max="100" step="1" value="${v}" style="--v:${v}%">
        <span class="vol-pct">${v}%</span>
        <button class="vol-reset" title="원래대로 (100%)"${v === 100 && !muted ? ' disabled' : ''}><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4.5v4h4"/></svg></button>
      </div>`;
    const range = li.querySelector('.vol-range');
    const pct = li.querySelector('.vol-pct');
    const muteBtn = li.querySelector('.vol-mute');
    let timer = null;
    range.oninput = () => {
      dragging = true;
      const n = Number(range.value);
      range.style.setProperty('--v', `${n}%`);
      pct.textContent = `${n}%`;
      muteBtn.innerHTML = icon(n, muted);
      clearTimeout(timer);
      timer = setTimeout(() => send({ type: 'VOLUME_SET', tabId: t.id, pct: n }), 60); // 끄는 동안 바로바로
    };
    range.onchange = async () => { clearTimeout(timer); await send({ type: 'VOLUME_SET', tabId: t.id, pct: Number(range.value) }); dragging = false; later(); };
    muteBtn.onclick = () => send({ type: 'VOLUME_MUTE', tabId: t.id, muted: !muted });
    li.querySelector('.vol-reset').onclick = () => send({ type: 'VOLUME_RESET', tabId: t.id });
    ul.appendChild(li);
  }
  const allBtn = box.querySelector('.vol-all');
  if (allBtn) allBtn.onclick = async () => { for (const id of Object.keys(tabVolumes)) await send({ type: 'VOLUME_RESET', tabId: Number(id) }); };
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
