// 사용 패턴 기록 + 가끔 맞춤 제안 (서비스 워커)
// - 1분 눈금('trigger-tick' 알람)마다: 자리에 있으면 이 시각의 사용 1분, 집중 중이면 집중 1분을 센다.
//   매분 local에 쓰면 열린 탭이 전부 깨어나니, 세션 저장소에 모았다가 PATTERN_FLUSH_MIN분마다 한 번 옮긴다.
// - 공부하던 시각이 되면 하루 한 번만 "보통 이때 공부하던데 집중 켤까요?" 하고 물어본다.
import { getSettings, saveSettings } from '../config/settings.js';
import { todayStr } from '../modules/date-utils.js';
import { loadPatterns, addMinutes, summarize, noteUse, hourLabel, patternPrompt, patternLine } from '../modules/patterns/store.js';
import { FEATURE_WORDS } from '../config/slash-commands.js';
import { PATTERN_FLUSH_MIN } from '../config/defaults.js';
import { speak } from './scheduler.js';

const BUF = chrome.storage.session || chrome.storage.local;
const nameOf = (id) => ({ summary: '페이지 요약', todo: '할 일' }[id] || FEATURE_WORDS[id]?.[0] || id);

// 페이지 위 버튼 등 메시지 → 기능 (패널 밖에서 쓴 것도 센다)
const MSG_FEATURE = {
  FAB_MEMO: 'memo', MEMO_SHOT_START: 'memo', FAB_SHOT: 'memo', FAB_LATER: 'readlater', CLIP_ADD: 'clipboard',
  HL_ADD: 'highlights', COLOR_SAVE: 'color', TABLE_PICK_START: 'memo', MAP_SHOT_START: 'mindmap',
  POMODORO_START: 'pomodoro', TIMER_START: 'timer', VOCAB_ADD: 'vocab', SUMMARIZE_PAGE: 'summary',
  DICTIONARY: 'dictionary', TRANSLATE: 'dictionary', EXCHANGE: 'exchange', VOLUME_SET: 'volume'
};

async function learning() {
  const s = await getSettings();
  return s.patternLearn !== false;
}

// 패널·메시지에서 기능을 썼을 때
export async function notePatternUse(ids) {
  if (!(await learning())) return;
  await noteUse(ids).catch(() => {});
}
export function notePatternMsg(type) {
  const id = MSG_FEATURE[type];
  if (id) notePatternUse(id);
}

// 요즘 패턴 요약 (켜져 있을 때만)
export async function patternSummary() {
  if (!(await learning())) return null;
  return summarize(await loadPatterns());
}
// AI 프롬프트에 넣을 몇 줄
export async function patternForAI() {
  const s = await patternSummary();
  return s ? patternPrompt(s, nameOf) : '';
}
export async function patternSpeech() {
  const s = await patternSummary();
  return s ? patternLine(s, nameOf) : '사용 패턴 기억하기가 꺼져 있어요. 설정 → 사용 패턴에서 켤 수 있어요.';
}

// 지금 사이트별 오늘 사용 시간(분) 상위 몇 곳
async function topSitesToday() {
  const { usage } = await chrome.storage.local.get('usage');
  if (usage?.date !== todayStr()) return null;
  const merged = {};
  for (const [d, sec] of Object.entries(usage.domains || {})) {
    const k = d.split('.').slice(-2).join('.') === 'co.kr' ? d.split('.').slice(-3).join('.') : d.split('.').slice(-2).join('.');
    merged[k] = (merged[k] || 0) + sec;
  }
  return Object.fromEntries(Object.entries(merged).map(([s, sec]) => [s, Math.round(sec / 60)]).filter(([, m]) => m >= 1)
    .sort((a, b) => b[1] - a[1]).slice(0, 8));
}

async function tick() {
  if (!(await learning())) return;
  const state = await chrome.idle.queryState(60).catch(() => 'active');
  const now = new Date();
  const today = todayStr();
  const h = String(now.getHours());
  const { pomodoro, timer } = await chrome.storage.local.get(['pomodoro', 'timer']);
  const focusing = (pomodoro?.phase === 'work' && pomodoro.endsAt > Date.now()) || (timer?.endsAt > Date.now());

  let { patBuf: buf } = await BUF.get('patBuf');
  if (buf && buf.date !== today) { await addMinutes(buf.date, buf); buf = null; } // 날이 바뀌면 어제 것 먼저 옮김
  buf ||= { date: today, a: {}, fm: {}, n: 0 };
  if (state === 'active' || focusing) buf.a[h] = (buf.a[h] || 0) + 1;
  if (focusing) buf.fm[h] = (buf.fm[h] || 0) + 1;
  buf.n += 1;
  if (buf.n >= PATTERN_FLUSH_MIN) {
    await addMinutes(today, buf, await topSitesToday());
    await BUF.set({ patBuf: { date: today, a: {}, fm: {}, n: 0 } });
  } else {
    await BUF.set({ patBuf: buf });
  }
  if (state === 'active' && !focusing) await maybeSuggest(now).catch(() => {});
}

// 하루 한 번: 평소 공부하던 시각의 처음 15분 안에, 아직 집중을 안 했으면 물어본다
async function maybeSuggest(now) {
  const s = await getSettings();
  if (s.patternTips === false || now.getMinutes() >= 15) return;
  const today = todayStr();
  const { patternTip, pendingMessage } = await chrome.storage.local.get(['patternTip', 'pendingMessage']);
  if (patternTip === today || pendingMessage?.text) return; // 다른 말이 기다리고 있으면 끼어들지 않는다
  const p = await loadPatterns();
  const sum = summarize(p, now);
  if (!sum.ready || !sum.study || sum.study.hour !== now.getHours()) return;
  const d = p.days[today];
  if ((d?.fm?.[sum.study.hour] || 0) > 0) return; // 이미 하고 있음
  await chrome.storage.local.set({ patternTip: today });
  await speak(`${hourLabel(sum.study.hour)}면 보통 공부하던데, 25분 집중 켤까요?`, [
    { label: '25분 집중', action: 'ask:pomo:1500' },
    { label: '나중에', action: 'none' },
    { label: '이런 제안 그만', action: 'pattern:tips-off' }
  ]);
}

// 선택 버튼 "이런 제안 그만"
export async function patternChoice(action) {
  if (action === 'pattern:tips-off') {
    await saveSettings({ patternTips: false });
    return { reply: '알겠어요, 먼저 제안하지 않을게요. 설정 → 사용 패턴에서 다시 켤 수 있어요.' };
  }
  return { reply: '알겠어요!' };
}

export function initPatterns() {
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === 'trigger-tick') tick().catch((err) => console.warn('[Ok87] 패턴 기록 오류:', err));
  });
}
