// 사용 패턴: 언제 쓰는지, 무슨 기능을 자주 쓰는지, 어디를 많이 가는지, 언제 집중하는지.
// 전부 내 컴퓨터(chrome.storage.local)에만 저장하고, 숫자는 코드가 센다. AI에는 요약 몇 줄만 보낸다.
// 'patterns' = { days: { 'YYYY-MM-DD': {
//    a:  { 시: 분 },   켜 두고 쓴 시간 (자리 비움 제외)
//    fm: { 시: 분 },   집중한 시간 (포모도로 집중·타이머)
//    st: { 시: 번 },   공부 기능을 연 횟수 (단어장·오답노트 등)
//    f:  { 기능: 번 }, 기능을 쓴 횟수
//    s:  { 사이트: 분 } 많이 간 사이트 (그날 상위 몇 곳만)
// } } }  최근 PATTERN_KEEP_DAYS일만 남긴다.
import { todayStr, addDays } from '../date-utils.js';
import { PATTERN_KEEP_DAYS, PATTERN_MIN_DAYS } from '../../config/defaults.js';

// 공부로 치는 기능 (이 기능을 연 시각 = 공부를 시작한 시각)
export const STUDY_FEATURES = ['pomodoro', 'timer', 'vocab', 'wrongnote', 'studylog', 'mindmap', 'dictionary', 'calc'];

const blank = () => ({ a: {}, fm: {}, st: {}, f: {}, s: {} });

export async function loadPatterns() {
  const { patterns } = await chrome.storage.local.get('patterns');
  return patterns?.days ? patterns : { days: {} };
}

// 오래된 날 정리 후 저장
async function savePatterns(p) {
  const cut = addDays(todayStr(), -(PATTERN_KEEP_DAYS - 1));
  for (const d of Object.keys(p.days)) if (d < cut) delete p.days[d];
  await chrome.storage.local.set({ patterns: p });
}

// 기능을 썼다 (패널 카드 열기, 대화로 부르기, 페이지 버튼 등)
export async function noteUse(ids, at = new Date()) {
  const list = [...new Set((Array.isArray(ids) ? ids : [ids]).map(String))].filter((x) => x && x !== 'chat').slice(0, 5);
  if (!list.length) return;
  const p = await loadPatterns();
  const day = (p.days[todayStr()] ||= blank());
  const h = String(at.getHours());
  for (const id of list) {
    day.f[id] = (day.f[id] || 0) + 1;
    if (STUDY_FEATURES.includes(id)) day.st[h] = (day.st[h] || 0) + 1;
  }
  await savePatterns(p);
}

// 1분 눈금에서 모은 분(세션 저장소 버퍼)을 하루 기록에 더한다
export async function addMinutes(date, { a = {}, fm = {} }, sites = null) {
  const p = await loadPatterns();
  const day = (p.days[date] ||= blank());
  for (const [h, n] of Object.entries(a)) day.a[h] = (day.a[h] || 0) + n;
  for (const [h, n] of Object.entries(fm)) day.fm[h] = (day.fm[h] || 0) + n;
  if (sites) day.s = sites;
  await savePatterns(p);
}

export async function clearPatterns() {
  await chrome.storage.local.remove('patterns');
  if (chrome.storage.session) await chrome.storage.session.remove('patBuf').catch(() => {});
}

// ---- 분석 (코드가 계산) ----
export function hourLabel(h) {
  h = ((h % 24) + 24) % 24;
  if (h === 0) return '밤 12시';
  if (h < 6) return `새벽 ${h}시`;
  if (h < 12) return `오전 ${h}시`;
  if (h === 12) return '낮 12시';
  if (h < 18) return `오후 ${h - 12}시`;
  if (h < 21) return `저녁 ${h - 12}시`;
  return `밤 ${h - 12}시`;
}

const sumHours = (days, key) => {
  const out = Array(24).fill(0);
  for (const d of days) for (const [h, n] of Object.entries(d[key] || {})) out[Number(h)] += n;
  return out;
};

// 반환: { days, ready, hours[24](분), peak: {from,to}, study: {hour, days} | null, features: [{id,n}], sites: [{site, avg}] }
export function summarize(p, now = new Date()) {
  const today = todayStr();
  const recent = (n) => Object.entries(p.days || {}).filter(([d]) => d > addDays(today, -n) && d <= today).map(([, v]) => v);
  const all = recent(PATTERN_KEEP_DAYS);
  const active = all.filter((d) => Object.keys(d.a || {}).length || Object.keys(d.f || {}).length);
  const two = recent(14);
  const hours = sumHours(all, 'a');

  // 가장 많이 쓰는 3시간 구간
  let peak = null;
  let best = 0;
  for (let h = 0; h < 24; h++) {
    const n = hours[h] + hours[(h + 1) % 24] + hours[(h + 2) % 24];
    if (n > best) { best = n; peak = { from: h, to: (h + 3) % 24 }; }
  }

  // 공부 시각: 집중 10분 이상이거나 공부 기능을 연 날 수가 가장 많은 시 (최근 2주, 3일 이상)
  const dayCount = Array(24).fill(0);
  for (const d of two) {
    for (let h = 0; h < 24; h++) if ((d.fm?.[h] || 0) >= 10 || (d.st?.[h] || 0) >= 1) dayCount[h] += 1;
  }
  const sh = dayCount.indexOf(Math.max(...dayCount));
  const study = dayCount[sh] >= 3 ? { hour: sh, days: dayCount[sh] } : null;

  const fcount = {};
  for (const d of two) for (const [id, n] of Object.entries(d.f || {})) fcount[id] = (fcount[id] || 0) + n;
  const features = Object.entries(fcount).filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, n]) => ({ id, n }));

  const week = recent(7);
  const scount = {};
  for (const d of week) for (const [s, m] of Object.entries(d.s || {})) scount[s] = (scount[s] || 0) + m;
  const wdays = Math.max(1, week.filter((d) => Object.keys(d.a || {}).length).length);
  const sites = Object.entries(scount).map(([site, m]) => ({ site, avg: Math.round(m / wdays) })).filter((x) => x.avg >= 5)
    .sort((a, b) => b.avg - a.avg).slice(0, 3);

  return { days: active.length, ready: active.length >= PATTERN_MIN_DAYS, hours, peak: best ? peak : null, study, features, sites, hourNow: now.getHours() };
}

// AI 프롬프트에 넣을 짧은 요약 (몇 줄, 토큰 절약). 데이터가 부족하면 ''
export function patternPrompt(sum, nameOf = (id) => id) {
  if (!sum?.ready) return '';
  const parts = [];
  if (sum.features.length) parts.push(`자주 쓰는 기능: ${sum.features.slice(0, 4).map((f) => nameOf(f.id)).join(', ')}`);
  if (sum.peak) parts.push(`주로 쓰는 시간: ${sum.peak.from}~${sum.peak.to || 24}시`);
  if (sum.study) parts.push(`공부·집중은 보통 ${sum.study.hour}시쯤 (최근 2주 중 ${sum.study.days}일)`);
  if (sum.sites.length) parts.push(`많이 가는 사이트(하루 평균): ${sum.sites.map((s) => `${s.site} ${s.avg}분`).join(', ')}`);
  return parts.length ? `최근 ${sum.days}일 기준\n- ${parts.join('\n- ')}` : '';
}

// 비서가 할 한마디 ("/패턴")
export function patternLine(sum, nameOf = (id) => id) {
  if (!sum.ready) return `아직 ${sum.days}일치라 패턴을 말하기 일러요. ${PATTERN_MIN_DAYS}일쯤 쓰면 보여 드릴게요.`;
  const parts = [];
  if (sum.peak) parts.push(`주로 ${hourLabel(sum.peak.from)}~${hourLabel(sum.peak.to)}에 쓰고`);
  if (sum.study) parts.push(`공부는 보통 ${hourLabel(sum.study.hour)}쯤 해요`);
  if (sum.features[0]) parts.push(`제일 자주 쓰는 건 ${sum.features.slice(0, 2).map((f) => nameOf(f.id)).join('·')}이에요`);
  return parts.length ? `${parts.join(', ')}.` : '아직 뚜렷한 패턴은 없어요.';
}
