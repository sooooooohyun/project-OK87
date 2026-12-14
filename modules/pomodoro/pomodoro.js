// 포모도로 모듈 (패널). 진행 중일 때만 보인다. 할 일 옆 🍅 버튼이나 대화로 시작.
import { serial } from '../serial.js';
let box = null;
let listening = false;
let timer = null; // 화면 숫자만 1초마다 바꾸는 용도 (시간 재기는 서비스 워커 알람)

const render = serial(renderNow);

async function renderNow() {
  clearInterval(timer); // 화면이 없어도 지난 1초 타이머는 꼭 멈춘다
  if (!box?.isConnected) return; // 카드가 닫혀 있으면 다시 그리지 않음
  const { pomodoro } = await chrome.storage.local.get('pomodoro');
  if (!pomodoro) {
    box.innerHTML = '';
    return;
  }
  const work = pomodoro.phase === 'work';
  // 전체 시간: 새로 저장된 값(startedAt)이 있으면 그걸로, 예전 값이면 25분/5분으로 짐작
  const total = pomodoro.startedAt ? pomodoro.endsAt - pomodoro.startedAt : (work ? 25 : 5) * 60000;
  const R = 34; const C = 2 * Math.PI * R;
  box.innerHTML = `
    <div class="pomo ${work ? 'work' : 'rest'}">
      <div class="pomo-ring">
        <svg viewBox="0 0 80 80" aria-hidden="true">
          <circle class="ring-bg" cx="40" cy="40" r="${R}"></circle>
          <circle class="ring-fg" cx="40" cy="40" r="${R}" stroke-dasharray="${C.toFixed(1)}"></circle>
        </svg>
        <div class="pomo-center"><b class="pomo-time"></b><span class="pomo-phase">${work ? '집중' : '휴식'}</span></div>
      </div>
      <div class="pomo-info">
        <div class="pomo-icon">${work ? '집중' : '휴식'}</div>
        <div class="pomo-task"></div>
        <button class="pomo-stop">그만하기</button>
      </div>
    </div>`;
  box.querySelector('.pomo-task').textContent = pomodoro.task || (pomodoro.open ? '끄라고 하실 때까지' : work ? `${Math.round(total / 60000)}분 집중` : '잠깐 쉬어 가요');
  box.querySelector('.pomo-stop').onclick = () => chrome.runtime.sendMessage({ type: 'POMODORO_STOP' });
  const fg = box.querySelector('.ring-fg');
  const tick = () => {
    if (!box.isConnected) { clearInterval(timer); return; }
    const leftMs = Math.max(0, pomodoro.endsAt - Date.now());
    // 끄라고 할 때까지: 남은 시간 대신 지난 시간, 링은 꽉 채운 채
    const left = Math.round((pomodoro.open ? Date.now() - pomodoro.startedAt : leftMs) / 1000);
    box.querySelector('.pomo-time').textContent =
      `${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`;
    // 남은 만큼만 링이 남는다
    fg.style.strokeDashoffset = (pomodoro.open ? 0 : C * (1 - leftMs / total)).toFixed(1);
  };
  tick();
  timer = setInterval(tick, 1000);
}

export default {
  id: 'pomodoro',
  name: '포모도로 타이머',
  enabled: true,
  alwaysVisible: true, // 진행 중일 때만 내용이 생긴다

  panelView(container) {
    box = container;
    if (!listening) {
      listening = true;
      chrome.storage.onChanged.addListener((changes) => { if (changes.pomodoro) render(); });
    }
    render();
  },

  handlers: {
    // AI가 actions에 "pomodoro:할 일"을 넣으면 시작 버튼을 보여 주는 대신 바로 시작하지 않는다.
    // (사용자가 🍅 버튼을 누르거나 "포모도로 시작"이라고 말해야 시작)
  }
};
