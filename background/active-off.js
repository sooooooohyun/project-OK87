// "켜진 거 전부 꺼 줘", "아까 했던 것들 지워 줘" (AI 안 씀)
// 1) 무엇이 켜져 있는지 / 아까 무엇을 넣었는지 모아서 보여 준다 → 2) 사용자가 버튼을 누르면 그때 끄거나 지운다.
// active:list            → 지금 켜져 있는 것 목록 + [전부 끄기 / 지금 도는 것만 / 취소]
// active:off:all|run     → 끈다 (run = 집중·예약·타이머·블루라이트만, 사이트 제한·반복 알람·조건 알림·사이트 예약은 둔다)
// recent:list            → 최근 3시간 안에 넣은 것 목록 + [전부 지우기 / 취소]
// recent:del             → 목록에 보여 준 것만 지운다 (보여 준 뒤 새로 생긴 건 건드리지 않음)
import { stopPomodoro, startPomodoro } from '../modules/pomodoro/service.js';
import { POMODORO_WORK_MINUTES } from '../config/defaults.js';
import { POMODORO_LINES } from '../config/fallback-lines.js';
import { stopTimer } from '../modules/timer/service.js';
import { getBlue, setBlue, blueActive } from '../config/bluelight.js';
import { formatKo } from '../modules/date-utils.js';

const RECENT_MS = 3 * 3600000;
const DRAFT_TTL = 10 * 60000;
const hm = (ms) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const get = async (keys) => chrome.storage.local.get(keys);
const arr = (x) => (Array.isArray(x) ? x : []);

// 지금 켜져 있는 것: [{ key, run, label, off() }]
export async function activeItems(now = Date.now()) {
  const s = await get(['pomodoro', 'focusPlan', 'strictFocus', 'timer', 'limits', 'repeatAlarms', 'watchRules', 'siteOpens']);
  const out = [];
  if (s.pomodoro?.phase === 'work' && s.pomodoro.endsAt > now) out.push({ key: 'pomodoro', run: true, label: `포모도로 집중${s.pomodoro.task ? ` "${s.pomodoro.task}"` : ''} (${hm(s.pomodoro.endsAt)}까지)`, off: () => stopPomodoro() });
  else if (s.pomodoro?.phase === 'break' && s.pomodoro.endsAt > now) out.push({ key: 'pomodoro', run: true, label: '포모도로 쉬는 시간', off: () => stopPomodoro() });
  if (s.focusPlan && s.focusPlan.until > now) {
    const what = s.focusPlan.allowLabel ? `${s.focusPlan.allowLabel}만 허용` : s.focusPlan.blockLabel ? `${s.focusPlan.blockLabel} 차단` : '모든 사이트 덮기';
    out.push({ key: 'focusPlan', run: true, label: `집중 예약 ${s.focusPlan.from > now ? `${hm(s.focusPlan.from)}~` : ''}${hm(s.focusPlan.until)}까지 (${what})`, off: () => chrome.storage.local.remove(['focusPlan', 'focusPlanDraft', 'focusPause']) });
  }
  if (s.strictFocus && (!s.strictFocus.until || s.strictFocus.until > now)) out.push({ key: 'strictFocus', run: true, label: '긴 글 집중 (다른 탭 덮기)', off: () => chrome.storage.local.set({ strictFocus: null }) });
  if (s.timer && s.timer.endsAt > now) out.push({ key: 'timer', run: true, label: `타이머${s.timer.label ? ` "${s.timer.label}"` : ''} (${hm(s.timer.endsAt)}에 울림)`, off: () => stopTimer() });
  const bl = await getBlue();
  if (blueActive(bl)) out.push({ key: 'blue', run: true, label: `블루라이트 차단 (${bl.level}%)`, off: () => setBlue({ on: false }) });
  for (const l of arr(s.limits)) out.push({ key: `limit:${l.id}`, run: false, label: `사이트 사용 제한: ${l.site} 하루 ${l.todayMinutes ?? l.minutes}분`, off: async () => { const { limits } = await get('limits'); await chrome.storage.local.set({ limits: arr(limits).filter((x) => x.id !== l.id) }); } });
  for (const r of arr(s.repeatAlarms)) out.push({ key: `rep:${r.id}`, run: false, label: `반복 알람: "${r.label}" ${r.every}분마다`, off: async () => { await chrome.alarms.clear(`ok87-rep:${r.id}`); const { repeatAlarms } = await get('repeatAlarms'); await chrome.storage.local.set({ repeatAlarms: arr(repeatAlarms).filter((x) => x.id !== r.id) }); } });
  if (arr(s.watchRules).length) out.push({ key: 'watch', run: false, label: `조건 알림 ${s.watchRules.length}개 (비·추위 등)`, off: async () => { await chrome.storage.local.set({ watchRules: [] }); await chrome.alarms.clear('ok87-watch').catch(() => {}); } });
  for (const o of arr(s.siteOpens).filter((x) => x.at > now)) out.push({ key: `site:${o.id}`, run: false, label: `사이트 열기 예약: ${formatKo(dayOf(o.at))} ${hm(o.at)} ${o.label}`, off: async () => { await chrome.alarms.clear(`ok87-siteopen:${o.id}`); const { siteOpens } = await get('siteOpens'); await chrome.storage.local.set({ siteOpens: arr(siteOpens).filter((x) => x.id !== o.id) }); } });
  return out;
}
const dayOf = (ms) => { const x = new Date(ms); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };

// 최근에 넣은 것: [{ key, label, del() }]
export async function recentItems(now = Date.now()) {
  const since = now - RECENT_MS;
  const s = await get(['todos', 'schedules', 'memos', 'ledger', 'limits', 'repeatAlarms', 'watchRules', 'siteOpens', 'focusPlan', 'lastDone', 'pomodoro', 'timer']);
  const out = [];
  const drop = (key, id) => async () => { const cur = (await get(key))[key]; await chrome.storage.local.set({ [key]: arr(cur).filter((x) => x.id !== id) }); };
  for (const t of arr(s.todos).filter((x) => x.createdAt >= since)) out.push({ key: `todo:${t.id}`, label: `할 일: ${formatKo(t.date)}${t.time ? ' ' + t.time : ''} ${t.text}`, del: drop('todos', t.id) });
  for (const c of arr(s.schedules).filter((x) => x.createdAt >= since)) out.push({ key: `sch:${c.id}`, label: `일정: ${c.type === 'weekly' ? '매주' : formatKo(c.date)}${c.start ? ' ' + c.start + (c.end ? '~' + c.end : '') : ''} ${c.title}`, del: drop('schedules', c.id) });
  for (const m of arr(s.memos).filter((x) => x.createdAt >= since)) out.push({ key: `memo:${m.id}`, label: `메모: ${String(m.name || m.text || '').slice(0, 24)}`, del: drop('memos', m.id) });
  for (const e of arr(s.ledger).filter((x) => x.createdAt >= since)) out.push({ key: `led:${e.id}`, label: `가계부: ${e.text} ${Number(e.amount).toLocaleString('ko-KR')}원`, del: drop('ledger', e.id) });
  for (const l of arr(s.limits).filter((x) => x.createdAt >= since)) out.push({ key: `limit:${l.id}`, label: `사이트 사용 제한: ${l.site} 하루 ${l.todayMinutes ?? l.minutes}분`, del: drop('limits', l.id) });
  for (const r of arr(s.repeatAlarms).filter((x) => x.createdAt >= since)) out.push({ key: `rep:${r.id}`, label: `반복 알람: "${r.label}"`, del: async () => { await chrome.alarms.clear(`ok87-rep:${r.id}`); await drop('repeatAlarms', r.id)(); } });
  for (const w of arr(s.watchRules).filter((x) => x.createdAt >= since)) out.push({ key: `watch:${w.id}`, label: '조건 알림 1개', del: drop('watchRules', w.id) });
  for (const o of arr(s.siteOpens).filter((x) => x.createdAt >= since)) out.push({ key: `site:${o.id}`, label: `사이트 열기 예약: ${hm(o.at)} ${o.label}`, del: async () => { await chrome.alarms.clear(`ok87-siteopen:${o.id}`); await drop('siteOpens', o.id)(); } });
  if (s.focusPlan && s.focusPlan.until > now && (s.focusPlan.armedAt || 0) >= since) out.push({ key: 'focusPlan', label: `집중 예약 ${hm(s.focusPlan.until)}까지`, del: () => chrome.storage.local.remove(['focusPlan', 'focusPlanDraft', 'focusPause']) });
  if (s.pomodoro?.endsAt > now && s.pomodoro.startedAt >= since) out.push({ key: 'pomodoro', label: '포모도로 집중', del: () => stopPomodoro() });
  if (s.timer?.endsAt > now && s.timer.startedAt >= since) out.push({ key: 'timer', label: `타이머${s.timer.label ? ` "${s.timer.label}"` : ''}`, del: () => stopTimer() });
  return out;
}

const list = (items) => items.slice(0, 12).map((x) => `· ${x.label}`).join('\n') + (items.length > 12 ? `\n· 그 밖에 ${items.length - 12}개` : '');

export async function activeAction(action) {
  if (action === 'active:list') {
    const items = await activeItems();
    if (!items.length) return { reply: '지금 켜져 있는 기능이 없습니다.' };
    const run = items.filter((x) => x.run);
    await chrome.storage.local.set({ activeDraft: { keys: items.map((x) => x.key), at: Date.now() } });
    const choices = [{ label: `전부 끄기 (${items.length})`, action: 'active:off:all' }];
    if (run.length && run.length < items.length) choices.push({ label: `지금 도는 것만 (${run.length})`, action: 'active:off:run' });
    choices.push({ label: '취소', action: 'active:cancel' });
    return { reply: `지금 켜져 있는 것 ${items.length}개입니다.\n${list(items)}\n끌까요?`, choices };
  }
  if (action === 'active:cancel' || action === 'recent:cancel') {
    await chrome.storage.local.remove(['activeDraft', 'recentDraft']);
    return { reply: '그대로 두었습니다.' };
  }
  const off = /^active:off:(all|run)$/.exec(action);
  if (off) {
    const { activeDraft: d } = await get('activeDraft');
    if (!d || Date.now() - d.at > DRAFT_TTL) return { reply: '확인 시간이 지났습니다. 다시 말씀하십시오.' };
    const items = (await activeItems()).filter((x) => d.keys.includes(x.key) && (off[1] === 'all' || x.run));
    for (const x of items) await x.off();
    await chrome.storage.local.remove('activeDraft');
    return { reply: items.length ? `${items.length}개를 껐습니다.\n${list(items)}` : '끌 것이 남아 있지 않습니다.' };
  }
  if (action === 'recent:list') {
    const items = await recentItems();
    if (!items.length) return { reply: '최근 3시간 안에 넣은 것이 없습니다. 지울 것을 직접 말씀하십시오. 예: "장보기 지워 줘"' };
    await chrome.storage.local.set({ recentDraft: { keys: items.map((x) => x.key), at: Date.now() } });
    return { reply: `최근 3시간 안에 넣은 것 ${items.length}개입니다.\n${list(items)}\n전부 지울까요?`, choices: [{ label: `전부 지우기 (${items.length})`, action: 'recent:del' }, { label: '취소', action: 'recent:cancel' }] };
  }
  if (action === 'recent:del') {
    const { recentDraft: d } = await get('recentDraft');
    if (!d || Date.now() - d.at > DRAFT_TTL) return { reply: '확인 시간이 지났습니다. 다시 말씀하십시오.' };
    const items = (await recentItems(Date.now())).filter((x) => d.keys.includes(x.key));
    for (const x of items) await x.del();
    await chrome.storage.local.remove('recentDraft');
    return { reply: items.length ? `${items.length}개를 지웠습니다.\n${list(items)}` : '지울 것이 남아 있지 않습니다.', open: 'todo' };
  }
  return null;
}

// 집중 끄기/켜기 (말 또는 되묻기 버튼). 끄기는 포모도로·집중 예약·긴 글 집중 중 켜져 있는 걸 끈다
export async function pomoChoice(action) {
  if (action.startsWith('pomo:start:')) {
    const task = action.slice(11).slice(0, 100);
    await startPomodoro(task, POMODORO_WORK_MINUTES);
    return { reply: POMODORO_LINES.started(task, POMODORO_WORK_MINUTES) };
  }
  if (action !== 'pomo:stop') return { reply: '' };
  const { pomodoro, focusPlan, strictFocus } = await chrome.storage.local.get(['pomodoro', 'focusPlan', 'strictFocus']);
  const now = Date.now();
  const done = [];
  if (pomodoro && pomodoro.endsAt > now) { await stopPomodoro(); done.push('포모도로'); }
  if (focusPlan && focusPlan.until > now) { await chrome.storage.local.remove(['focusPlan', 'focusPlanDraft', 'focusPause']); done.push('집중 예약'); }
  if (strictFocus && (!strictFocus.until || strictFocus.until > now)) { await chrome.storage.local.set({ strictFocus: null }); done.push('긴 글 집중'); }
  return { reply: done.length ? `${done.join(', ')}을(를) 껐습니다. …수고하셨습니다.` : '켜져 있는 집중이 없습니다.' };
}

