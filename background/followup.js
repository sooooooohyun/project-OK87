// 직전 말에 이어지는 한마디: "응"/"아니", "원래대로", "그거 지워줘", "방금 들어간 일정 삭제해줘" (AI 안 씀)
// storage 'lastTurn' = { at, choices, theme, listed: [{ kind, id }], symptom }  바로 앞 한 번만 기억한다
import { findDateExprs } from './date-parse.js';
import { deviceAction } from './device-actions.js';
import { occursOn } from '../modules/schedule/store.js';
import { todayStr, formatKo } from '../modules/date-utils.js';

const KEY = 'lastTurn';
const FRESH = 5 * 60000;
const YES = /^(응+|웅|어|ㅇㅇ|ㅇㅋ|그래|네|넵|예|좋아|해\s*줘|오케이|ok|okay)[.!~]*$/i;
const NO = /^(아니+|아냐|아니야|ㄴㄴ|ㄴ|취소|취소해|됐어|하지\s*마)[.!~]*$/;
const KEEP = /(취소|그대로|괜찮|아니|안\s*함|나중|말기)/;
const BACK = /^(?:다시\s*)?(?:원래대로|원상\s*복구|되돌려)\s*(?:해\s*줘|돌려\s*줘|해|줘)?[.!~]*$/;
const DEL_THAT = /^(?:아\s*)?(?:그거|그것|그\s*일정|그\s*할\s*일|방금\s*(?:그\s*)?(?:거|것))\s*(?:은|는|을|를)?\s*(?:좀\s*)?(?:지워|삭제|빼|없애|취소)\s*(?:해\s*)?(?:줘|주라|줄래|버려)?[.!~]*$/;
const DEL_NEW = /^(?:아\s*)?(?:방금|아까|금방|마지막(?:에|으로)?)\s*(?:들어간|넣은|추가\s*(?:한|된)|만든|만들어진|등록\s*(?:한|된)|적은|적힌|잡은|잡힌)\s*(일정|할\s*일|거|것)?\s*(?:은|는|을|를)?\s*(?:좀\s*)?(?:지워|삭제|빼|없애|취소)\s*(?:해\s*)?(?:줘|주라|줄래|버려)?[.!~]*$/;
const PAIN = /^(?:나\s*)?(?:아+\s*)?(배|머리|목|허리|속)\s*(?:가|이)?\s*(?:너무\s*|좀\s*)?(?:아프다|아파|아픔|아파요|쓰려|쓰리다)[.!~ㅠㅜ]*$/;
const COMMAND = /(줘|주라|켜|꺼|열어|지워|검색|알려)\s*[.!~]*$/;

const get = async () => (await chrome.storage.local.get(KEY))[KEY] || null;
const said = (reply, extra = {}) => ({ ok: true, local: true, data: { intent: 'chat', reply, todos: [], schedules: [], limits: [], actions: [], ...extra } });

// 돌려줌: { res } (바로 답) | { choice } (버튼을 대신 누르기) | { askAI: 글 } | null
export async function followUp(text, { hasKey = false } = {}) {
  const t = String(text || '').trim();
  const last = await get();
  const fresh = last && Date.now() - last.at < FRESH ? last : null;
  if (fresh?.choices?.length && (YES.test(t) || NO.test(t))) {
    const real = fresh.choices.filter((c) => !String(c.action).startsWith('panel:'));
    const go = real.filter((c) => !KEEP.test(c.label));
    if (NO.test(t)) {
      const stop = real.find((c) => KEEP.test(c.label));
      return stop ? { choice: stop.action } : { res: said('알겠습니다. 하지 않겠습니다.') };
    }
    if (go.length === 1 || /^전부/.test(go[0]?.label || '')) return { choice: go[0].action };
    if (go.length > 1) return { res: said('어느 쪽인지 아래에서 골라 주십시오.', { choices: fresh.choices }) };
  }
  if (BACK.test(t) && fresh?.theme) {
    const r = await deviceAction(fresh.theme);
    if (r) return { res: said(r.reply, { actions: [fresh.theme] }) };
  }
  if (/^(이제\s*)?(끝|끝이야|끝이다|끝났어|그만|그만할래)[.!~]*$/.test(t)) {
    const { pomodoro } = await chrome.storage.local.get('pomodoro');
    if (pomodoro?.open) return { choice: 'pomo:stop' };
  }
  const nw = DEL_NEW.exec(t);
  if (nw) return { res: await askDelete(await newest(nw[1])) };
  if (DEL_THAT.test(t)) return { res: await askDelete(fresh?.listed?.length ? fresh.listed : await newest('', 10 * 60000)) };
  if (hasKey && PAIN.test(t)) {
    await chrome.storage.local.set({ [KEY]: { at: Date.now(), symptom: t } });
    return { res: said('어디가 어떻게 아프십니까? 언제부터인지, 콕콕 찌르는지 더부룩한지 같이 말씀해 주십시오.', { keepTurn: true }) };
  }
  if (fresh?.symptom && !t.startsWith('/') && !COMMAND.test(t) && !YES.test(t) && !NO.test(t)) return { askAI: `${fresh.symptom}. 증상: ${t}` };
  return null;
}

async function newest(word = '', within = 6 * 3600000) {
  const { todos = [], schedules = [] } = await chrome.storage.local.get(['todos', 'schedules']);
  const since = Date.now() - within;
  const all = [
    ...todos.map((x) => ({ kind: 'todo', id: x.id, at: x.createdAt || 0 })),
    ...(/할/.test(word) ? [] : schedules.map((x) => ({ kind: 'schedule', id: x.id, at: x.createdAt || 0 })))
  ].filter((x) => x.at >= since).sort((a, b) => b.at - a.at);
  if (!all.length) return [];
  // 한 번에 같이 넣은 것(약 아침·저녁처럼)은 함께
  return all.filter((x) => all[0].at - x.at < 1500);
}

const nameOf = (kind, x) => (kind === 'todo'
  ? `${formatKo(x.date || todayStr())}${x.time ? ' ' + x.time : ''} ${x.text}`
  : `${x.type === 'weekly' ? '매주' : formatKo(x.date)}${x.endDate ? '~' + formatKo(x.endDate) : ''}${x.start ? ' ' + x.start : ''} ${x.title}`);

async function rows(refs) {
  const { todos = [], schedules = [] } = await chrome.storage.local.get(['todos', 'schedules']);
  return refs.map((r) => ({ ...r, item: (r.kind === 'todo' ? todos : schedules).find((x) => x.id === r.id) })).filter((r) => r.item);
}

async function askDelete(refs) {
  const found = await rows(refs);
  if (!found.length) return said('지울 것을 찾지 못했습니다. 이름을 같이 말씀해 주십시오. 예: "치과 지워 줘"');
  await chrome.storage.local.set({ lastDel: found.map(({ kind, id }) => ({ kind, id })) });
  const lines = found.map((r) => `· ${nameOf(r.kind, r.item)}`).join('\n');
  return said(`${lines}\n지울까요?`, { choices: [{ label: '지우기', action: 'last:del', tone: 'danger' }, { label: '그대로 두기', action: 'last:keep' }] });
}

// 확인 버튼(또는 "응")을 누른 뒤에만 지운다
export async function lastChoice(action) {
  const { lastDel = [], todos = [], schedules = [] } = await chrome.storage.local.get(['lastDel', 'todos', 'schedules']);
  await chrome.storage.local.remove('lastDel');
  if (action !== 'last:del') return { reply: '그대로 두었습니다.' };
  const ids = (k) => new Set(lastDel.filter((x) => x.kind === k).map((x) => x.id));
  const td = ids('todo'), sc = ids('schedule');
  if (!td.size && !sc.size) return { reply: '지울 것이 남아 있지 않습니다.' };
  if (td.size) await chrome.storage.local.set({ todos: todos.filter((x) => !td.has(x.id)) });
  if (sc.size) await chrome.storage.local.set({ schedules: schedules.filter((x) => !sc.has(x.id)) });
  return { reply: `${td.size + sc.size}개를 지웠습니다.`, open: 'todo' };
}

// 답이 나간 뒤에 부른다
export async function noteTurn(text, data) {
  if (data?.keepTurn) return;
  const t = String(text || '').trim();
  const next = { at: Date.now() };
  if (Array.isArray(data?.choices) && data.choices.length) next.choices = data.choices.slice(0, 4);
  const acts = Array.isArray(data?.actions) ? data.actions : [];
  if (acts.includes('theme:dark')) next.theme = 'theme:light';
  else if (acts.includes('theme:light')) next.theme = 'theme:dark';
  else {
    const p = acts.find((a) => /^(pagedark:(site|all)|bluelight):(on|off)$/.test(a));
    if (p) next.theme = p.replace(/(on|off)$/, (v) => (v === 'on' ? 'off' : 'on'));
  }
  // 일정·할 일을 물어본 말이면 그날 것을 "그거"로 기억
  if (/(일정|할\s*일|뭐\s*있)/.test(t) && /(뭐|알려|보여|있)/.test(t)) {
    const date = findDateExprs(t)[0]?.date || todayStr();
    const { todos = [], schedules = [] } = await chrome.storage.local.get(['todos', 'schedules']);
    next.listed = [
      ...todos.filter((x) => x.date === date && !x.done).map((x) => ({ kind: 'todo', id: x.id })),
      ...schedules.filter((x) => x.type !== 'weekly' && occursOn(x, date)).map((x) => ({ kind: 'schedule', id: x.id }))
    ].slice(0, 8);
  }
  await chrome.storage.local.set({ [KEY]: next });
}
