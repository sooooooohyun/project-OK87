// 기억해 둘 날 (AI 안 씀): "3월 22일은 동생 생일이야", "엄마 생신은 음력 8월 15일"
// storage 'namedDates' = [{ id, who, kind, month, day, lunar, remind(며칠 전 알림, 0=없음), notified:{'YYYY-MM-DD':true}, createdAt }]
// "엄마 생신 전날 선물 사야 해" 같은 말은 local-intents.js 가 여기 계산으로 날짜를 바꿔 넣는다.
// 미리 알림: 한 시간마다 확인, 오전 9시~밤 10시 사이에 한 번씩 (크롬 알림 + 캐릭터 한마디).
import { todayStr, addDays, daysBetween, formatKo } from '../modules/date-utils.js';
import { addDday } from '../modules/dday/store.js';

const KEY = 'namedDates';
const ALARM = 'ok87-ndates';
const MAX = 60;

// 사람 말 → 저장 이름 ("엄마" = "어머니")
const WHO_ALIAS = [
  [/^(엄마|어머니|어머님|어무니|모친|울\s*엄마|우리\s*엄마)$/, '어머니'],
  [/^(아빠|아버지|아버님|부친|울\s*아빠|우리\s*아빠)$/, '아버지'],
  [/^(할머니|할머님|할매)$/, '할머니'], [/^(할아버지|할아버님|할배)$/, '할아버지'],
  [/^(와이프|아내|마누라|부인)$/, '아내'], [/^(남편|신랑)$/, '남편'],
  [/^(여친|여자\s*친구)$/, '여자친구'], [/^(남친|남자\s*친구)$/, '남자친구'],
  [/^(내|나|제|저|내\s*거)$/, '나']
];
export function normWho(w) {
  const x = String(w || '').trim().replace(/\s*(의|이|가)$/, '');
  for (const [re, to] of WHO_ALIAS) if (re.test(x)) return to;
  return x;
}
export function normKind(k) {
  if (/날$/.test(String(k || '').trim())) return String(k).trim().replace(/\s+/g, ' ').replace(/(\S)날$/, '$1 날'); // "사귄 날"
  const x = String(k || '').replace(/\s+/g, '');
  if (/생신|생일/.test(x)) return '생일';
  if (/결혼기념일/.test(x)) return '결혼기념일';
  if (/기일|제사/.test(x)) return '기일';
  return x || '기념일';
}
const ELDER = /^(어머니|아버지|할머니|할아버지|장모님|장인어른|시어머니|시아버지|외할머니|외할아버지|이모|고모|삼촌|큰아버지|큰어머니)$/;
export function nameOf(e) {
  if (/날$/.test(e.kind)) return e.kind; // "사귄 날", "만난 날"
  const kind = e.kind === '생일' && ELDER.test(e.who) ? '생신' : e.kind;
  return e.who === '나' ? kind : `${e.who} ${kind}`;
}

// 음력 → 양력: 한국 음력(dangi) 달력으로 하루씩 맞춰 본다 (윤달은 건너뜀)
const dangi = (() => { try { return new Intl.DateTimeFormat('ko-KR-u-ca-dangi', { month: 'numeric', day: 'numeric' }); } catch { return null; } })();
function lunarOf(ds) {
  const parts = dangi.formatToParts(new Date(ds + 'T12:00:00'));
  const m = parts.find((p) => p.type === 'month')?.value || '';
  return { month: Number.parseInt(m, 10), leap: /\D/.test(m), day: Number(parts.find((p) => p.type === 'day')?.value) };
}

// 오늘(포함) 이후 처음 오는 날
export function nextOccurrence(e, base = todayStr()) {
  if (e.lunar && dangi) {
    for (let i = 0; i < 400; i++) {
      const d = addDays(base, i);
      const l = lunarOf(d);
      if (!l.leap && l.month === e.month && l.day === e.day) return d;
    }
    return '';
  }
  const y = Number(base.slice(0, 4));
  for (const yy of [y, y + 1, y + 2, y + 3, y + 4]) {
    const d = `${yy}-${String(e.month).padStart(2, '0')}-${String(e.day).padStart(2, '0')}`;
    const ok = new Date(d + 'T12:00:00');
    if (ok.getMonth() + 1 !== e.month) continue; // 2월 29일 같은 날은 있는 해에만
    if (d >= base) return d;
  }
  return '';
}

export function describe(e) {
  const next = nextOccurrence(e);
  const left = next ? daysBetween(todayStr(), next) : null;
  const base = `${e.lunar ? '음력 ' : ''}${e.month}월 ${e.day}일`;
  const when = next ? (e.lunar ? ` (다음은 양력 ${formatKo(next)})` : '') + (left === 0 ? ', 오늘' : `, ${left}일 남음`) : '';
  return `${nameOf(e)}: ${base}${when}${e.remind ? `, ${e.remind === 7 ? '일주일' : e.remind === 1 ? '하루' : e.remind + '일'} 전 알림` : ''}`;
}

// 받침 따라 조사 ("어머니 생신을", "동생 생일을", "사귄 날을")
function jo(word, a, b) {
  const c = String(word).trim().slice(-1).charCodeAt(0);
  const fin = c >= 0xac00 && c <= 0xd7a3 ? (c - 0xac00) % 28 !== 0 : false;
  return word + (fin ? a : b);
}

const load = async () => (await chrome.storage.local.get(KEY))[KEY] || [];

// ndate:save:{who,kind,month,day,lunar}
// ndate:remind:<id>|<days>
// ndate:list / ndate:delask:<who|kind> / ndate:del:<id> / ndate:keep
// ndate:ask:{who,kind,orig}  → 되묻기 기억 (다음 한 마디에 날짜가 오면 저장하고 원래 부탁을 이어서 처리)
export async function namedDateAction(action) {
  const list = await load();
  if (action.startsWith('ndate:save:')) {
    let q; try { q = JSON.parse(action.slice(11)); } catch { return { reply: '날짜를 이해하지 못했습니다.' }; }
    const who = normWho(q.who), kind = normKind(q.kind);
    const old = list.find((x) => x.who === who && x.kind === kind);
    const item = { id: old?.id || crypto.randomUUID(), who, kind, month: q.month, day: q.day, ...(q.year ? { year: q.year } : {}), lunar: Boolean(q.lunar), remind: old?.remind || 0, notified: {}, createdAt: Date.now() };
    if (!old && list.length >= MAX) return { reply: `기억해 둘 날은 ${MAX}개까지입니다.` };
    await chrome.storage.local.set({ [KEY]: old ? list.map((x) => (x.id === old.id ? item : x)) : [...list, item], ndateAsk: null });
    const next = nextOccurrence(item);
    const extra = item.lunar && next ? ` 다음은 양력 ${formatKo(next)}입니다.` : '';
    const reply = `${jo(nameOf(item), '을', '를')} ${item.lunar ? '음력 ' : ''}${item.year ? item.year + '년 ' : ''}${item.month}월 ${item.day}일로 ${old ? '바꿨습니다' : '기억했습니다'}. 매년 반복됩니다.${extra}`;
    if (item.remind) return { reply: reply + ` ${item.remind}일 전 알림은 그대로입니다.` };
    return { reply: reply + ' 미리 알림을 받으시겠습니까.', choices: [
      { label: '하루 전 알림', action: `ndate:remind:${item.id}|1` },
      { label: '일주일 전 알림', action: `ndate:remind:${item.id}|7` },
      { label: '알림 없이', action: `ndate:remind:${item.id}|0` }
    ] };
  }
  if (action.startsWith('ndate:remind:')) {
    const [id, d] = action.slice(13).split('|');
    const days = Math.min(Math.max(Number(d) || 0, 0), 30);
    const e = list.find((x) => x.id === id);
    if (!e) return { reply: '그 날짜를 찾지 못했습니다.' };
    await chrome.storage.local.set({ [KEY]: list.map((x) => (x.id === id ? { ...x, remind: days } : x)) });
    return { reply: days ? `${nameOf(e)} ${days === 7 ? '일주일' : days === 1 ? '하루' : days + '일'} 전과 당일 아침에 알립니다.` : `${jo(nameOf(e), '은', '는')} 알림 없이 기억만 해 두겠습니다.` };
  }
  if (action === 'ndate:list') {
    if (!list.length) return { reply: '기억해 둔 날이 없습니다. "3월 22일은 동생 생일이야"처럼 말씀하십시오.' };
    const sorted = [...list].sort((a, b) => (nextOccurrence(a) || '9').localeCompare(nextOccurrence(b) || '9'));
    return { reply: `기억해 둔 날 ${list.length}개입니다.\n` + sorted.map((e) => `· ${describe(e)}`).join('\n') + '\n바꾸려면 "동생 생일 3월 23일로 바꿔 줘", 지우려면 "동생 생일 지워 줘"라고 하십시오.' };
  }
  if (action.startsWith('ndate:delask:')) {
    const [w, k] = action.slice(13).split('|');
    const who = normWho(w), kind = k ? normKind(k) : '';
    const e = list.find((x) => x.who === who && (!kind || x.kind === kind));
    if (!e) return { reply: `${who} ${kind || '날짜'} 기록은 없습니다.` };
    return { reply: `${nameOf(e)} (${e.lunar ? '음력 ' : ''}${e.month}월 ${e.day}일) 기록을 지우시겠습니까.`, choices: [
      { label: '지우기', action: `ndate:del:${e.id}` }, { label: '그대로 두기', action: 'ndate:keep' }] };
  }
  if (action.startsWith('ndate:del:')) {
    const e = list.find((x) => x.id === action.slice(10));
    if (!e) return { reply: '이미 지워졌습니다.' };
    await chrome.storage.local.set({ [KEY]: list.filter((x) => x.id !== e.id) });
    return { reply: `${jo(nameOf(e), '을', '를')} 지웠습니다.` };
  }
  if (action === 'ndate:keep') return { reply: '그대로 두었습니다.' };
  if (action.startsWith('ndate:dday:')) {
    const [date, title] = action.slice(11).split('|');
    return { reply: (await addDday(title, date)) ? `디데이 "${title}" 등록했습니다.` : '디데이를 등록하지 못했습니다.', open: 'dday' };
  }
  if (action.startsWith('ndate:ask:')) {
    let q; try { q = JSON.parse(action.slice(10)); } catch { q = null; }
    if (q) await chrome.storage.local.set({ ndateAsk: { ...q, at: Date.now() } });
    return null;
  }
  if (action === 'ndate:askclear') { await chrome.storage.local.remove('ndateAsk'); return null; }
  return null;
}

async function checkNamedDates() {
  const h = new Date().getHours();
  if (h < 9 || h >= 22) return;
  const list = await load();
  const today = todayStr();
  let changed = false;
  const { notify } = await import('./notify.js');
  const { speak } = await import('./scheduler.js');
  for (const e of list) {
    if (!e.remind) continue;
    const next = nextOccurrence(e);
    if (!next) continue;
    const left = daysBetween(today, next);
    if (left !== e.remind && left !== 0) continue;
    const key = `${next}:${left}`;
    if (e.notified?.[key]) continue;
    e.notified = { ...(e.notified || {}), [key]: true };
    changed = true;
    const msg = left === 0 ? `오늘은 ${nameOf(e)}입니다.` : `${left === 7 ? '일주일' : left === 1 ? '하루' : left + '일'} 뒤 ${formatKo(next)}, ${nameOf(e)}입니다. 준비하십시오.`;
    await notify('schedule', '기억해 둘 날', msg).catch(() => {});
    await speak(msg).catch(() => {});
  }
  if (changed) await chrome.storage.local.set({ [KEY]: list });
}

export function initNamedDates() {
  chrome.alarms.get(ALARM).then((a) => { if (!a) chrome.alarms.create(ALARM, { delayInMinutes: 1, periodInMinutes: 60 }); });
  chrome.alarms.onAlarm.addListener((a) => { if (a.name === ALARM) checkNamedDates(); });
}
