// 집중 예약: "내일 하루종일 그림 그려야 하는데 노래 말고 다른 탭 켜면 다 꺼 줘"
// local-intents.js 의 focusPlanIntent()가 만든 계획 → 확인 카드(선택 버튼) → 사용자가 누르면 예약.
// 저장: 'focusPlan' = { from, until, allow: [사이트], allowLabel, task }  → content/overlay.js 가 그 시간 동안 허용 사이트 말고 모든 웹페이지를 덮는다.
// (긴 글 집중의 'strictFocus'와 따로 두어 서로 지우지 않는다)
import { todayStr, addDays, formatKo } from '../modules/date-utils.js';
import { addSchedule, normalizeSchedule } from '../modules/schedule/store.js';
import { normalizeGate, gateLine } from '../modules/limiter/yt-gate.js';
import { matchSite } from '../modules/limiter/store.js';

const DRAFT_TTL = 10 * 60000;
const hm = (ms) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const todayOf = (ms) => { const x = new Date(ms); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const at = (date, time) => new Date(`${date}T${time || '00:00'}:00`).getTime();
const dayWord = (date) => (date === todayStr() ? '오늘' : date === addDays(todayStr(), 1) ? '내일' : date === addDays(todayStr(), 2) ? '모레' : formatKo(date));

function windowOf(p, now = Date.now()) {
  const today = p.date === todayStr();
  const dayStart = at(p.date);
  const dayEnd = at(addDays(p.date, 1));
  if (p.mins > 0) return [now, now + Math.min(p.mins, 24 * 60) * 60000];
  if (p.allDay) return [today ? now : dayStart, dayEnd];
  const from = p.start ? at(p.date, p.start) : today ? now : dayStart;
  const until = p.end ? at(p.date, p.end) : dayEnd;
  return [from, until];
}

function describe(plan) {
  const day = dayWord(plan.date);
  if (plan.mins > 0) return `지금부터 ${plan.mins >= 60 ? `${Math.floor(plan.mins / 60)}시간${plan.mins % 60 ? ` ${plan.mins % 60}분` : ''}` : `${plan.mins}분`} 동안`;
  if (plan.allDay) return `${day} 하루 종일`;
  if (plan.start && plan.end) return `${day} ${plan.start}~${plan.end}`;
  if (plan.end) return `${day} ${plan.end}까지`;
  return `${day} 자정까지`;
}

// "음악만 들을 수 있습니다." / "강의 영상만 볼 수 있습니다." (말한 분류가 없으면 저장된 분류)
async function ytLine(kinds) {
  const { ytGate } = await chrome.storage.local.get('ytGate');
  const g = normalizeGate(ytGate);
  return gateLine(kinds?.length ? { ...g, mode: 'only', kinds } : g);
}

export async function draftPlan(plan) {
  const [from, until] = windowOf(plan);
  if (!(until > from) || until <= Date.now()) return { reply: '그 시간은 이미 지났습니다. 시간을 다시 말씀하십시오.' };
  const allow = (Array.isArray(plan.allow) ? plan.allow : []).map(String).slice(0, 30);
  const task = String(plan.task || '').slice(0, 40);
  const block = (Array.isArray(plan.block) ? plan.block : []).map(String).slice(0, 30); // set 보다 먼저 (전에는 순서가 뒤집혀 카드가 안 떴음)
  const ytKinds = (Array.isArray(plan.ytKinds) ? plan.ytKinds : []).map(String).slice(0, 7);
  await chrome.storage.local.set({ focusPlanDraft: { ...plan, allow, block, task, ytKinds, from, until, at: Date.now() } });
  const what = block.length ? `${plan.blockLabel || '말한 사이트'}만` : plan.allowLabel ? `${plan.allowLabel} 말고 모든 웹페이지를` : '모든 웹페이지를';
  const yt = !block.length && allow.some((h) => matchSite('youtube.com', h)) ? `\n유튜브는 ${(await ytLine(ytKinds)).replace(/\.$/, '')}. 홈·추천·쇼츠는 가립니다.` : '';
  const reply = `${describe(plan)} ${what} 덮겠습니다.${yt}${task ? `\n일정에 "${task}"도 같이 넣습니다.` : ''}\n급하면 덮인 화면에서 잠깐 풀 수 있습니다.`;
  // "내일 3시부터 4시까지 … 집중모드"처럼 나중 시간을 말하면 사이트는 그대로 두고 일정만 넣는 선택도 준다
  const onlySched = plan.later && task ? [{ label: '일정만', action: 'focusplan:arm:2' }] : [];
  const choices = task
    ? [{ label: '예약 + 일정 추가', action: 'focusplan:arm:1' }, ...onlySched, { label: '예약만', action: 'focusplan:arm:0' }, { label: '취소', action: 'focusplan:cancel' }]
    : [{ label: '예약', action: 'focusplan:arm:0' }, { label: '취소', action: 'focusplan:cancel' }];
  return { reply, choices };
}

export async function planChoice(action) {
  if (action === 'focusplan:cancel') {
    await chrome.storage.local.remove('focusPlanDraft');
    return { reply: '취소했습니다.' };
  }
  if (action === 'focusplan:off') {
    const { focusPlan } = await chrome.storage.local.get('focusPlan');
    await chrome.storage.local.remove(['focusPlan', 'focusPlanDraft']);
    return { reply: focusPlan ? '집중 예약을 껐습니다. 이제 모든 사이트가 열립니다.' : '켜져 있는 집중 예약이 없습니다.' };
  }
  const m = /^focusplan:arm:([012])$/.exec(action);
  if (!m) return null;
  const { focusPlanDraft: d } = await chrome.storage.local.get('focusPlanDraft');
  if (!d || Date.now() - (d.at || 0) > DRAFT_TTL) return { reply: '확인 시간이 지났습니다. 다시 말씀하십시오.' };
  if (m[1] === '2') { // 일정만
    await chrome.storage.local.remove('focusPlanDraft');
    const item = d.task && normalizeSchedule({ type: 'date', title: d.task, date: d.date, start: d.allDay ? '' : hm(d.from), end: d.allDay ? '' : hm(d.until) });
    if (!item) return { reply: '일정을 넣지 못했습니다.' };
    await addSchedule(item);
    await chrome.storage.local.set({ lastDone: { kind: 'schedule', title: item.title, date: item.date, start: item.start, end: item.end, at: Date.now() } });
    return { reply: `${formatKo(d.date)}${item.start ? ` ${item.start}${item.end ? '~' + item.end : ''}` : ''} "${d.task}" 일정에 넣었습니다.`, open: 'schedule' };
  }
  if (d.ytKinds?.length) { // 말한 분류("유튜브 강의 말고 다 꺼 줘")를 유튜브 거르기 분류로
    const { ytGate } = await chrome.storage.local.get('ytGate');
    await chrome.storage.local.set({ ytGate: normalizeGate({ ...normalizeGate(ytGate), mode: 'only', kinds: d.ytKinds }) });
  }
  await chrome.storage.local.set({ focusPlan: { armedAt: Date.now(), from: d.from, until: d.until, allow: d.allow, allowLabel: d.allowLabel || '', block: d.block || [], blockLabel: d.blockLabel || '', task: d.task || '', src: 'chat' }, focusPause: null });
  await chrome.storage.local.remove('focusPlanDraft');
  let sched = '';
  if (m[1] === '1' && d.task) {
    const item = normalizeSchedule({ type: 'date', title: d.task, date: d.date, start: d.allDay ? '' : hm(d.from), end: d.allDay ? '' : hm(d.until) });
    if (item) { await addSchedule(item); sched = ` 일정에 "${d.task}"를 넣었습니다.`; }
  }
  // "방금 넣은 거 할 일에도 넣어 줘"가 가리킬 수 있게 적어 둔다
  const endSameDay = todayOf(d.until - 1) === todayOf(d.from);
  const title = d.task || (d.block?.length ? `집중 (${d.blockLabel || '사이트'} 차단)` : d.allowLabel ? `집중 (${d.allowLabel}만 허용)` : '집중');
  await chrome.storage.local.set({ lastDone: { kind: sched ? 'schedule' : 'focus', title, date: todayOf(d.from), start: d.allDay ? '' : hm(d.from), end: d.allDay ? '' : endSameDay ? hm(d.until) : '23:59', at: Date.now() } });
  const what = d.block?.length ? `${d.blockLabel || '말한 사이트'}만 ` : d.allowLabel ? `${d.allowLabel} 말고는 ` : '';
  return { reply: `예약했습니다. ${describe(d)} ${what}덮습니다.${sched}\n그만하려면 "집중 예약 꺼 줘"라고 하십시오.`, open: sched ? 'schedule' : undefined };
}
