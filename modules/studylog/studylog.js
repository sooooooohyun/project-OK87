// 공부 기록 카드: 오늘 집중 시간, 최근 7일 막대, 연속 공부일, 오늘 한 것
import { todayStr, addDays } from '../date-utils.js';

let box = null;
let listening = false;
const fmt = (m) => (m >= 60 ? `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''}` : `${m}분`);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

async function render() {
  if (!box?.isConnected) return;
  const { studyLog = {} } = await chrome.storage.local.get('studyLog');
  const today = todayStr();
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const mins = days.map((d) => studyLog[d]?.min || 0);
  const max = Math.max(60, ...mins);
  const week = mins.reduce((a, b) => a + b, 0);
  let streak = 0;
  for (let d = studyLog[today]?.min ? today : addDays(today, -1); studyLog[d]?.min; d = addDays(d, -1)) streak++;
  const t = studyLog[today] || { min: 0, count: 0, tasks: {} };
  const tasks = Object.entries(t.tasks || {}).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const WD = ['일', '월', '화', '수', '목', '금', '토'];
  box.innerHTML = `
    <div class="sl">
      <div class="sl-head"><h2>공부 기록</h2></div>
      <div class="sl-stats">
        <div><span>오늘</span><b>${fmt(t.min)}</b></div>
        <div><span>이번 7일</span><b>${fmt(week)}</b></div>
        <div><span>연속</span><b>${streak}일</b></div>
      </div>
      <div class="sl-bars">${days.map((d, i) => `
        <div class="sl-bar${d === today ? ' today' : ''}" title="${d} · ${fmt(mins[i])}">
          <i style="height:${Math.round((mins[i] / max) * 100)}%"></i><span>${WD[new Date(d + 'T00:00').getDay()]}</span></div>`).join('')}
      </div>
      ${tasks.length ? `<ul class="sl-tasks">${tasks.map(([n, m]) => `<li><span>${esc(n)}</span><b>${fmt(m)}</b></li>`).join('')}</ul>`
        : '<p class="small">포모도로로 집중한 시간이 여기에 쌓여요.</p>'}
    </div>`;
}

export default {
  id: 'studylog', name: '공부 기록', icon: '📊', enabled: true, alwaysVisible: false,
  panelView(container) {
    box = container;
    if (!listening) { listening = true; chrome.storage.onChanged.addListener((c) => { if (c.studyLog) render(); }); }
    render();
  },
  handlers: {}
};
