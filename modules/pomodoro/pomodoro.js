// 포모도로 모듈 (패널). 진행 중일 때만 보인다. 할 일 옆 🍅 버튼이나 대화로 시작.
import { serial } from '../serial.js';
let box = null;
let listening = false;
let timer = null; // 화면 숫자만 1초마다 바꾸는 용도 (시간 재기는 서비스 워커 알람)

const render = serial(renderNow);

async function renderNow() {
  if (!box) return;
  clearInterval(timer);
  const { pomodoro } = await chrome.storage.local.get('pomodoro');
  if (!pomodoro) {
    box.innerHTML = '';
    return;
  }
  box.innerHTML = `
    <div class="pomo">
      <span class="pomo-icon">${pomodoro.phase === 'work' ? '🍅 집중' : '☕ 휴식'}</span>
      <b class="pomo-time"></b>
      <span class="small pomo-task"></span>
      <button class="pomo-stop">그만하기</button>
    </div>`;
  box.querySelector('.pomo-task').textContent = pomodoro.task;
  box.querySelector('.pomo-stop').onclick = () => chrome.runtime.sendMessage({ type: 'POMODORO_STOP' });
  const tick = () => {
    const left = Math.max(0, Math.round((pomodoro.endsAt - Date.now()) / 1000));
    box.querySelector('.pomo-time').textContent =
      `${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`;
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
