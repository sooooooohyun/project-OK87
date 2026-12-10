// 집중 중 유튜브 분류: 채팅 동작(ytgate:) 처리. 판정은 modules/limiter/yt-gate.js, 화면은 content/ytgate.js
//   ytgate:set:<only|except>:<분류,...>:<분|mid|>  "강의만 볼래", "2시간 동안 유튜브 노래만", "게임 영상만 막아 줘"
//   ytgate:start:<분|mid|later>                    시간 고르기 카드에서 누름
//   ytgate:chan:add / ytgate:chan:del               "이 채널은 허용" (지금 보는 유튜브 영상의 채널)
//   ytgate:status                                   지금 허용 분류 알려 주기
//   ...:full                                        "그림 그리려고"처럼 할 일이 있으면 다른 사이트도 덮는다 (유튜브·음악 사이트만 열림)
//   ytgate:widen:<분류,...>                          "유튜브 음악 말고 다른 사이트도 전부 집중할래" → 지금 집중을 넓히거나 새로 (확인 카드)
// 저장: 'ytGate' = { mode, kinds, channels }  ·  유튜브만 거르는 집중은 'focusPlan' = { ..., ytOnly: true }
import { normalizeGate, gateLine, kindsLabel, YT_KINDS } from '../modules/limiter/yt-gate.js';
import { matchSite } from '../modules/limiter/store.js';
import { allowForSession } from '../modules/pomodoro/service.js';
import { MUSIC_SITES } from './local-intents.js';
import { draftPlan } from './focus-plan.js';
import { todayStr } from '../modules/date-utils.js';

const YT = 'youtube.com';
const hasYT = (list) => (list || []).some((s) => matchSite(YT, s) || matchSite('www.youtube.com', s));
const midnight = () => { const d = new Date(); d.setHours(24, 0, 0, 0); return d.getTime(); };
const leftWord = (ms) => { const m = Math.max(1, Math.round((ms - Date.now()) / 60000)); return m >= 60 ? `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''}` : `${m}분`; };
const hm = (ms) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

export async function loadGate() {
  return normalizeGate((await chrome.storage.local.get('ytGate')).ytGate);
}

// 지금 도는 집중에 유튜브를 거르는 쪽으로 넣는다. 돌려줌: 끝나는 시각(없으면 0)
async function applyToRunningFocus() {
  const now = Date.now();
  const { focusPlan, strictFocus, pomodoro, timer } = await chrome.storage.local.get(['focusPlan', 'strictFocus', 'pomodoro', 'timer']);
  const working = pomodoro?.phase === 'work' && pomodoro.endsAt > now;
  if (focusPlan?.until > now && focusPlan.from <= now) {
    let next = focusPlan;
    if (focusPlan.ytOnly) next = focusPlan;
    else if (focusPlan.block?.length) next = { ...focusPlan, block: focusPlan.block.filter((s) => !matchSite(YT, s)), ytGate: true }; // 막던 유튜브를 거르기로
    else if (!hasYT(focusPlan.allow)) next = { ...focusPlan, allow: [...(focusPlan.allow || []), YT] };
    if (next !== focusPlan) await chrome.storage.local.set({ focusPlan: next });
    return focusPlan.until;
  }
  const strictRun = strictFocus?.until > now && (strictFocus.kind === 'timer' ? timer?.endsAt > now : working);
  if (strictRun) {
    if (!hasYT(strictFocus.allow)) await chrome.storage.local.set({ strictFocus: { ...strictFocus, allow: [...(strictFocus.allow || []), YT] } });
    return strictFocus.kind === 'timer' ? timer.endsAt : pomodoro.endsAt;
  }
  if (working) { await allowForSession(YT); return pomodoro.endsAt; }
  return 0;
}

async function startYtOnly(until) {
  await chrome.storage.local.set({ focusPlan: { from: Date.now(), until, allow: [], allowLabel: '', block: [], blockLabel: '', task: '', ytOnly: true, src: 'chat' }, focusPause: null });
}
// 유튜브(분류 거르기)만 열고 나머지 사이트를 다 덮는 집중의 허용 목록. 음악이 허용이면 음악 사이트도 연다
function fullAllow(gate) {
  const music = gate.mode === 'only' ? gate.kinds.includes('music') : !gate.kinds.includes('music');
  return { allow: [...new Set([YT, ...(music ? MUSIC_SITES : [])])], allowLabel: music ? '유튜브·음악 사이트' : '유튜브' };
}
async function startFull(until, gate) {
  await chrome.storage.local.set({ focusPlan: { from: Date.now(), until, ...fullAllow(gate), block: [], blockLabel: '', task: '', src: 'chat' }, focusPause: null });
}
const FULL_NOTE = '다른 사이트는 모두 덮습니다.';
const YT_ONLY_NOTE = '다른 사이트는 그대로 열립니다. 다른 사이트도 막으려면 "다른 사이트도 전부 막아 줘"라고 하십시오.';

export async function ytGateAction(action) {
  const a = String(action || '');
  const gate = await loadGate();

  let m = /^ytgate:set:(only|except):([a-z,]+):(\d*|mid)(:full)?$/.exec(a);
  if (m) {
    const kinds = m[2].split(',').filter((k) => YT_KINDS[k]);
    if (!kinds.length) return { reply: '어떤 영상만 볼지 알아듣지 못했습니다. "강의만", "음악이랑 뉴스만"처럼 말씀하십시오.' };
    const next = normalizeGate({ ...gate, mode: m[1], kinds });
    await chrome.storage.local.set({ ytGate: next });
    const line = `유튜브는 ${gateLine(next).replace(/습니다\.$/, '습니다')}`;
    const full = !!m[4];
    const { focusPlan: running } = await chrome.storage.local.get('focusPlan');
    if (full && running?.ytOnly && running.until > Date.now() && running.from <= Date.now()) return widen(next); // 유튜브만 거르던 집중 → 다른 사이트도
    const ends = await applyToRunningFocus();
    if (ends) return { reply: `확인. 지금 집중이 끝날 때까지(${leftWord(ends)}) ${line}.\n홈·추천·쇼츠는 가리고 검색창만 남깁니다.` };
    if (m[3]) {
      const until = m[3] === 'mid' ? midnight() : Date.now() + Math.min(24 * 60, Number(m[3])) * 60000;
      if (full) await startFull(until, next); else await startYtOnly(until);
      return { reply: `확인. ${m[3] === 'mid' ? '오늘 자정까지' : `${hm(until)}까지 ${leftWord(until)} 동안`} ${line}.\n${full ? FULL_NOTE : YT_ONLY_NOTE} 그만하려면 "집중 예약 꺼 줘"라고 하십시오.` };
    }
    const f = full ? ':full' : '';
    return {
      reply: `${line}.${full ? ` ${FULL_NOTE}` : ''} 이 분류는 다음 집중에도 씁니다.\n지금 바로 걸려면 시간을 고르십시오.`,
      choices: [
        { label: '1시간', action: `ytgate:start:60${f}` },
        { label: '2시간', action: `ytgate:start:120${f}` },
        { label: '오늘 자정까지', action: `ytgate:start:mid${f}` },
        { label: '다음 집중부터', action: 'ytgate:start:later' }
      ]
    };
  }

  m = /^ytgate:start:(\d+|mid|later)(:full)?$/.exec(a);
  if (m) {
    if (m[1] === 'later') return { reply: `알겠습니다. 다음 집중 때 유튜브는 ${kindsLabel(gate.kinds)}${gate.mode === 'except' ? ' 영상만 막습니다.' : ' 영상만 엽니다.'}` };
    const ends = await applyToRunningFocus();
    if (ends) return { reply: `이미 집중 중입니다. 끝날 때까지(${leftWord(ends)}) 유튜브는 ${gateLine(gate)}` };
    const until = m[1] === 'mid' ? midnight() : Date.now() + Math.min(24 * 60, Number(m[1])) * 60000;
    if (m[2]) await startFull(until, gate); else await startYtOnly(until);
    return { reply: `시작했습니다. ${hm(until)}까지 유튜브는 ${gateLine(gate)}\n${m[2] ? FULL_NOTE : YT_ONLY_NOTE} 그만하려면 "집중 예약 꺼 줘"라고 하십시오.` };
  }

  m = /^ytgate:widen:([a-z,]*)$/.exec(a);
  if (m) {
    const kinds = m[1].split(',').filter((k) => YT_KINDS[k]);
    return widen(kinds.length ? normalizeGate({ ...gate, mode: 'only', kinds }) : gate);
  }

  if (a === 'ytgate:chan:add' || a === 'ytgate:chan:del') {
    const info = await currentChannel();
    if (!info) return { reply: '유튜브 영상을 띄운 탭에서 말씀하십시오. 지금 탭에서는 채널을 찾지 못했습니다.' };
    if (a === 'ytgate:chan:add') {
      if (!gate.channels.some((c) => c.id === info.channelId)) gate.channels.push({ id: info.channelId, name: info.channel });
      await chrome.storage.local.set({ ytGate: gate });
      return { reply: `"${info.channel || '이 채널'}" 채널은 집중 중에도 늘 엽니다.\n빼려면 "이 채널 허용 취소"라고 하십시오.` };
    }
    const before = gate.channels.length;
    gate.channels = gate.channels.filter((c) => c.id !== info.channelId);
    await chrome.storage.local.set({ ytGate: gate });
    return { reply: before !== gate.channels.length ? `"${info.channel || '이 채널'}" 채널 허용을 뺐습니다.` : `"${info.channel || '이 채널'}"은 따로 허용한 채널이 아닙니다.` };
  }

  if (a === 'ytgate:status') {
    const ch = gate.channels.length ? `\n늘 여는 채널: ${gate.channels.slice(0, 5).map((c) => c.name || c.id).join(', ')}${gate.channels.length > 5 ? ` 외 ${gate.channels.length - 5}개` : ''}` : '';
    return { reply: `집중 중 유튜브는 ${gateLine(gate)}${ch}` };
  }
  return null;
}

// "유튜브 음악 말고 다른 사이트도 전부 집중할래"
//   유튜브만 거르던 집중 / 말한 사이트만 막던 집중 → 같은 끝 시각으로 유튜브(·음악 사이트) 말고 다 덮기
//   포모도로·긴 글 집중 중 → 그 끝까지 같은 식으로 · 아무 집중도 없으면 오늘 자정까지 확인 카드
async function widen(gate) {
  await chrome.storage.local.set({ ytGate: gate });
  const now = Date.now();
  const { focusPlan, strictFocus, pomodoro, timer } = await chrome.storage.local.get(['focusPlan', 'strictFocus', 'pomodoro', 'timer']);
  const line = `유튜브는 ${gateLine(gate).replace(/습니다\.$/, '습니다')}`;
  const fa = fullAllow(gate);
  if (focusPlan?.until > now && focusPlan.from <= now) {
    if (!focusPlan.ytOnly && !focusPlan.block?.length) { // 이미 다 덮는 중: 유튜브만 열어 둔다
      if (!hasYT(focusPlan.allow)) await chrome.storage.local.set({ focusPlan: { ...focusPlan, allow: [...(focusPlan.allow || []), YT] } });
      return { reply: `이미 다른 사이트는 덮고 있습니다. 끝날 때까지(${leftWord(focusPlan.until)}) ${line}.` };
    }
    await chrome.storage.local.set({ focusPlan: { ...focusPlan, ytOnly: false, ytGate: false, block: [], blockLabel: '', allow: fa.allow, allowLabel: fa.allowLabel }, focusPause: null });
    return { reply: `확인. 끝날 때까지(${hm(focusPlan.until)}, ${leftWord(focusPlan.until)}) ${fa.allowLabel} 말고 모든 사이트를 덮습니다. ${line}.` };
  }
  const working = pomodoro?.phase === 'work' && pomodoro.endsAt > now;
  const strictEnd = strictFocus?.until > now ? (strictFocus.kind === 'timer' ? timer?.endsAt : working && pomodoro.endsAt) : 0;
  const end = strictEnd > now ? strictEnd : working ? pomodoro.endsAt : 0;
  if (end) {
    await startFull(end, gate);
    return { reply: `확인. 지금 집중이 끝날 때까지(${leftWord(end)}) ${fa.allowLabel} 말고 모든 사이트를 덮습니다. ${line}.` };
  }
  // 걸린 집중이 없으면 기존 집중 예약처럼 확인 카드 (오늘 자정까지)
  return draftPlan({ date: todayStr(), allDay: false, start: '', end: '', mins: 0, ...fa, task: '', ytKinds: gate.mode === 'only' ? gate.kinds : [] });
}

// 지금 탭(유튜브 영상)의 채널
async function currentChannel() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }).catch(() => []);
  if (!tab?.id || !/^https:\/\/(www\.|m\.)?youtube\.com\//.test(tab.url || '')) return null;
  const r = await chrome.tabs.sendMessage(tab.id, { type: 'YT_GATE_INFO' }).catch(() => null);
  return r?.channelId ? r : null;
}
