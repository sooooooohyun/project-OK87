// 타이머 카드 (패널). 돌고 있으면 동그란 링 + 남은 시간, 아니면 빠른 시작 버튼.
import { serial } from '../serial.js';
import { formatDuration, parseDuration } from './duration.js';
import { ICON } from '../ui.js';
const PLAY = ICON.play;
let box = null;
let listening = false;
let tickTimer = null;

const render = serial(renderNow);
const send = (msg) => chrome.runtime.sendMessage(msg).catch(() => null);

async function renderNow() {
  clearInterval(tickTimer);
  if (!box?.isConnected) return;
  const { timer } = await chrome.storage.local.get('timer');
  if (!timer || timer.endsAt <= Date.now()) {
    // 빠른 시작
    box.innerHTML = `
      <div class="timer-idle">
        <div class="timer-head"><h2>⏲️ 타이머</h2></div>
        <div class="timer-quick"></div>
        <form class="ok-bar timer-custom">
          <input type="text" class="timer-input" placeholder="직접 입력 (7분)">
          <button type="submit" class="ok-go no-spin" title="시작">${PLAY}</button>
        </form>
      </div>`;
    const quick = box.querySelector('.timer-quick');
    for (const min of [1, 3, 5, 10, 15, 30]) {
      const b = document.createElement('button');
      b.className = 'timer-tile';
      b.innerHTML = `<b>${min}</b><span>분</span>`;
      b.onclick = () => send({ type: 'TIMER_START', seconds: min * 60 });
      quick.appendChild(b);
    }
    box.querySelector('.timer-custom').onsubmit = (e) => {
      e.preventDefault();
      const text = box.querySelector('.timer-input').value;
      const sec = parseDuration(text) || (Number(text) > 0 ? Number(text) * 60 : 0); // 숫자만 쓰면 분
      if (!sec) { box.querySelector('.timer-input').focus(); return; }
      const label = text.replace(/(\d+(?:\.\d+)?)\s*(시간|분|초)\s*(반)?/g, '').replace(/타이머/g, '').trim();
      send({ type: 'TIMER_START', seconds: sec, label });
    };
    return;
  }
  const total = timer.endsAt - timer.startedAt;
  const R = 34; const C = 2 * Math.PI * R;
  box.innerHTML = `
    <div class="pomo timer">
      <div class="pomo-ring">
        <svg viewBox="0 0 80 80" aria-hidden="true">
          <circle class="ring-bg" cx="40" cy="40" r="${R}"></circle>
          <circle class="ring-fg" cx="40" cy="40" r="${R}" stroke-dasharray="${C.toFixed(1)}"></circle>
        </svg>
        <div class="pomo-center"><b class="pomo-time"></b><span class="pomo-phase">남음</span></div>
      </div>
      <div class="pomo-info">
        <div class="pomo-icon">⏲️ 타이머</div>
        <div class="pomo-task"></div>
        <div class="timer-btns"><button class="ok-ghost timer-plus">＋1분</button><button class="ok-ghost timer-stop">■ 그만</button></div>
      </div>
    </div>`;
  box.querySelector('.pomo-task').textContent = timer.label || `${formatDuration(timer.seconds)} 타이머`;
  box.querySelector('.timer-plus').onclick = () => send({ type: 'TIMER_ADD', seconds: 60 });
  box.querySelector('.timer-stop').onclick = () => send({ type: 'TIMER_STOP' });
  const fg = box.querySelector('.ring-fg');
  const tick = () => {
    if (!box.isConnected) { clearInterval(tickTimer); return; }
    const leftMs = Math.max(0, timer.endsAt - Date.now());
    const left = Math.ceil(leftMs / 1000);
    const h = Math.floor(left / 3600); const m = Math.floor((left % 3600) / 60); const s = left % 60;
    box.querySelector('.pomo-time').textContent = h
      ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
      : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    fg.style.strokeDashoffset = (C * (1 - leftMs / total)).toFixed(1);
    if (leftMs <= 0) clearInterval(tickTimer);
  };
  tick();
  tickTimer = setInterval(tick, 1000);
}

export default {
  id: 'timer',
  name: '타이머',
  icon: '⏲️',
  enabled: true,
  alwaysVisible: false,

  panelView(container) {
    box = container;
    if (!listening) {
      listening = true;
      chrome.storage.onChanged.addListener((changes) => { if (changes.timer) render(); });
    }
    render();
  },

  handlers: {}
};
