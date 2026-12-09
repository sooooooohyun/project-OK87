// 오늘의 리포트 (기능 판에는 없음: /리포트, "오늘 어땠어?" 로 연다)
// 숫자는 전부 코드가 센 값: 집중 시간(studyLog), 끝낸 할 일(doneLog + 오늘 끝낸 todos), 많이 간 사이트(usage)
import { todayStr } from '../date-utils.js';
import { emptyHTML, esc } from '../ui.js';
import { loadPatterns, summarize, hourLabel } from '../patterns/store.js';
import { FEATURE_WORDS } from '../../config/slash-commands.js';
import { PATTERN_MIN_DAYS } from '../../config/defaults.js';

let box = null;
let listening = false;
const fmtMin = (m) => (m >= 60 ? `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''}` : `${m}분`);

// 패널·서비스 워커 공용: 오늘 숫자 모으기
export async function todayReport() {
  const today = todayStr();
  const { studyLog = {}, doneLog = {}, todos = [], usage, ledger = [] } = await chrome.storage.local.get(['studyLog', 'doneLog', 'todos', 'usage', 'ledger']);
  // 가계부 연동: 오늘 쓴 돈
  const spent = (Array.isArray(ledger) ? ledger : []).filter((e) => e.date === today).reduce((n, e) => n + (Number(e.amount) || 0), 0);
  const study = studyLog[today] || { min: 0, count: 0 };
  const done = [...new Set([...(doneLog[today] || []), ...todos.filter((t) => t.done && t.date === today).map((t) => t.text)])];
  const domains = usage?.date === today ? Object.entries(usage.domains || {}) : [];
  // 같은 사이트의 하위 주소(m.youtube.com 등)는 합친다
  const merged = {};
  for (const [d, sec] of domains) {
    const k = d.split('.').slice(-2).join('.') === 'co.kr' ? d.split('.').slice(-3).join('.') : d.split('.').slice(-2).join('.');
    merged[k] = (merged[k] || 0) + sec;
  }
  const sites = Object.entries(merged).map(([site, sec]) => ({ site, min: Math.round(sec / 60) })).filter((s) => s.min >= 1)
    .sort((a, b) => b.min - a.min);
  const webMin = sites.reduce((n, s) => n + s.min, 0);
  return { focusMin: Math.round(study.min || 0), sessions: study.count || 0, done, sites: sites.slice(0, 5), webMin, spent };
}

// 비서가 할 짧은 한마디 (긴 내용은 카드가 보여 준다)
export function reportLine(r) {
  const parts = [];
  parts.push(r.focusMin ? `집중 ${fmtMin(r.focusMin)}` : '집중 기록은 아직 없고');
  parts.push(`할 일 ${r.done.length}개 끝`);
  if (r.spent) parts.push(`쓴 돈 ${r.spent.toLocaleString('ko-KR')}원`);
  if (r.sites[0]) parts.push(`제일 많이 간 곳은 ${r.sites[0].site}(${fmtMin(r.sites[0].min)})`);
  return `오늘은 ${parts.join(', ')}이에요.`;
}

// 요즘 패턴 (최근 4주, 코드가 센 값). 24칸 막대 = 시간대별 사용, 진한 칸 = 보통 공부하는 시각
async function patternHTML() {
  const { settings } = await chrome.storage.local.get('settings');
  if (settings?.patternLearn === false) return '<div class="rp-pt"><h3 class="rp-sub">요즘 패턴</h3><p class="small">사용 패턴 기억하기가 꺼져 있어요. 설정 → 사용 패턴에서 켤 수 있어요.</p></div>';
  const p = summarize(await loadPatterns());
  if (!p.ready) {
    return `<div class="rp-pt"><h3 class="rp-sub">요즘 패턴</h3><div class="rp-pt-wait"><span class="rp-track"><i style="--w:${Math.round((p.days / PATTERN_MIN_DAYS) * 100)}%"></i></span><span>${p.days}/${PATTERN_MIN_DAYS}일 · 며칠 더 쓰면 보여요</span></div></div>`;
  }
  const max = Math.max(1, ...p.hours);
  const inPeak = (h) => p.peak && ((h - p.peak.from + 24) % 24) < 3;
  const bars = p.hours.map((m, h) => `<i class="${p.study?.hour === h ? 'study' : inPeak(h) ? 'peak' : ''}" style="--h:${Math.max(4, Math.round((m / max) * 100))}%" title="${h}시 · ${m}분"></i>`).join('');
  const name = (id) => ({ summary: '페이지 요약', todo: '할 일' }[id] || FEATURE_WORDS[id]?.[0] || id);
  const facts = [];
  if (p.peak) facts.push(`<li><span>주로 쓰는 시간</span><b>${hourLabel(p.peak.from)} ~ ${hourLabel(p.peak.to)}</b></li>`);
  if (p.study) facts.push(`<li><span>보통 공부하는 시각</span><b>${hourLabel(p.study.hour)}쯤</b><i>2주 중 ${p.study.days}일</i></li>`);
  if (p.sites[0]) facts.push(`<li><span>많이 가는 곳</span><b>${esc(p.sites[0].site)}</b><i>하루 ${fmtMin(p.sites[0].avg)}</i></li>`);
  return `<div class="rp-pt">
    <h3 class="rp-sub">요즘 패턴 <em>최근 ${p.days}일</em></h3>
    <div class="rp-pt-chart" aria-label="시간대별 사용">${bars}</div>
    <div class="rp-pt-axis"><span>0</span><span>6</span><span>12</span><span>18</span><span>24</span></div>
    ${facts.length ? `<ul class="rp-pt-facts">${facts.join('')}</ul>` : ''}
    ${p.features.length ? `<div class="rp-pt-feat">${p.features.slice(0, 4).map((f) => `<span class="chip">${esc(name(f.id))}<i>${f.n}</i></span>`).join('')}</div>` : ''}</div>`;
}

async function render() {
  if (!box?.isConnected) return;
  const r = await todayReport();
  const pattern = await patternHTML().catch(() => '');
  const max = Math.max(1, ...r.sites.map((s) => s.min));
  const d = new Date();
  box.innerHTML = `
    <div class="rp">
      <div class="rp-head"><h2>오늘의 리포트</h2><span class="rp-date">${d.getMonth() + 1}월 ${d.getDate()}일</span></div>
      <div class="rp-stats${r.spent ? ' has-money' : ''}">
        <div><span>집중</span><b>${fmtMin(r.focusMin)}</b><i>${r.sessions ? `${r.sessions}번` : '–'}</i></div>
        <div><span>끝낸 할 일</span><b>${r.done.length}개</b><i>&nbsp;</i></div>
        <div><span>웹 사용</span><b>${fmtMin(r.webMin)}</b><i>${r.sites.length ? `${r.sites.length}곳 이상` : '–'}</i></div>
        ${r.spent ? `<div><span>쓴 돈</span><b>${r.spent.toLocaleString('ko-KR')}원</b><i>가계부</i></div>` : ''}
      </div>
      <h3 class="rp-sub">많이 간 사이트</h3>
      ${r.sites.length ? `<ul class="rp-sites">${r.sites.map((s) => `
        <li><span class="rp-site">${esc(s.site)}</span><span class="rp-track"><i style="--w:${Math.round((s.min / max) * 100)}%"></i></span><b>${fmtMin(s.min)}</b></li>`).join('')}</ul>`
      : '<p class="small">오늘 둘러본 사이트가 아직 없어요.</p>'}
      <h3 class="rp-sub">끝낸 할 일</h3>
      ${r.done.length ? `<ul class="rp-done">${r.done.slice(0, 8).map((t) => `<li>${esc(t)}</li>`).join('')}${r.done.length > 8 ? `<li class="more">외 ${r.done.length - 8}개</li>` : ''}</ul>`
      : emptyHTML('', '아직 끝낸 일이 없어요', '할 일을 체크하면 여기 쌓여요.')}
      ${pattern}
    </div>`;
}

export default {
  id: 'report', name: '오늘의 리포트', enabled: true, alwaysVisible: false,
  panelView(container) {
    box = container;
    if (!listening) {
      listening = true;
      chrome.storage.onChanged.addListener((c) => { if (c.studyLog || c.doneLog || c.todos || c.ledger || c.usage || c.patterns || c.settings) render(); });
    }
    render();
  },
  handlers: {}
};
