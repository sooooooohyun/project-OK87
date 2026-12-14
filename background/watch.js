// 조건 알림 (AI 안 씀): "비 오면 알려 줘", "내일 비 오면 아침에 알려 줘", "영하로 떨어지면", "미세먼지 나쁘면", "이번 달 예산 넘으면"
// 규칙: storage 'watchRules' = [{ id, cond, label, th, date, notBefore, repeat, note, expires, lastFired, createdAt }]
//   cond: rain | cold | hot | dust | budget | spend
// 확인: 30분 알람 + 날씨 캐시·가계부가 바뀔 때. 날씨는 getWeather()의 캐시가 새것이면 다시 받지 않는다.
// 맞으면 OK87 창 알림 + 캐릭터 한마디. 한 번짜리는 알린 뒤 지우고, "~마다"는 하루(예산은 한 달)에 한 번만.
import { todayStr, addDays, formatKo } from '../modules/date-utils.js';
import { getWeather, getLocation } from '../modules/weather/service.js';
import { loadLedger, loadLedgerSettings, monthSummary, thisMonth, won } from '../modules/ledger/store.js';
import { notify } from './notify.js';
import { speak } from './scheduler.js';

const KEY = 'watchRules';
const ALARM = 'ok87-watch';
const MAX_RULES = 20;
const DRAFT_TTL = 10 * 60000;
const RAIN_CODES = [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 68, 69, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96, 99];
const RAIN_POP = 60; // 강수확률 이 이상이면 "비 예보"
const AIR_CACHE_MIN = 60;
const QUIET = [7, 23]; // 밤에는 날씨 알림을 미룬다 (7시~23시만)

const load = async () => { const r = await chrome.storage.local.get(KEY); return Array.isArray(r[KEY]) ? r[KEY] : []; };
const save = (list) => chrome.storage.local.set({ [KEY]: list });
const hhmm = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const dayWord = (d) => (d === todayStr() ? '오늘' : d === addDays(todayStr(), 1) ? '내일' : d === addDays(todayStr(), 2) ? '모레' : formatKo(d));

export function describeRule(r) {
  const when = r.date ? `${dayWord(r.date)}${r.notBefore ? ` ${r.notBefore} 이후` : ''} ` : r.repeat ? '그럴 때마다 ' : '';
  const what = {
    rain: '비·눈 예보가 있으면',
    cold: `기온이 ${r.th}°C 이하로 내려가면`,
    hot: `기온이 ${r.th}°C 이상 올라가면`,
    dust: '미세먼지가 나쁨이면',
    budget: '이번 달 지출이 예산을 넘으면',
    spend: `이번 달 지출이 ${won(r.th)}을(를) 넘으면`
  }[r.cond] || r.label;
  return `${when}${what} 알립니다${r.repeat ? ' (하루 한 번)' : ''}`;
}

// ── 말로 만든 규칙 → 확인 카드 ──
export async function watchDraft(rule) {
  const r = sanitize(rule);
  if (!r) return { reply: '어떤 조건인지 이해하지 못했습니다.' };
  if (r.cond === 'budget') {
    const { budget } = await loadLedgerSettings();
    if (!(budget > 0)) return { reply: '가계부 예산이 아직 없습니다. 가계부 카드에서 이번 달 예산을 먼저 정하십시오.', open: 'ledger' };
  }
  await chrome.storage.local.set({ watchDraft: { ...r, at: Date.now() } });
  return {
    reply: `${describeRule(r)}.${r.note ? `\n알림 말: "${r.note}"` : ''}`,
    choices: [{ label: '알림 켜기', action: 'watch:arm' }, { label: '취소', action: 'watch:cancel' }]
  };
}

function sanitize(x) {
  const cond = ['rain', 'cold', 'hot', 'dust', 'budget', 'spend'].includes(x?.cond) ? x.cond : null;
  if (!cond) return null;
  const th = Number(x.th);
  return {
    cond,
    label: String(x.label || '').slice(0, 30),
    th: Number.isFinite(th) ? Math.max(-40, Math.min(cond === 'spend' ? 1e9 : 50, th)) : (cond === 'cold' ? 0 : cond === 'hot' ? 30 : 0),
    date: /^\d{4}-\d{2}-\d{2}$/.test(x.date || '') ? x.date : '',
    notBefore: /^\d{2}:\d{2}$/.test(x.notBefore || '') ? x.notBefore : '',
    repeat: Boolean(x.repeat),
    note: String(x.note || '').replace(/[\p{Extended_Pictographic}]/gu, '').slice(0, 60)
  };
}

export async function watchChoice(action) {
  if (action === 'watch:cancel') { await chrome.storage.local.remove('watchDraft'); return { reply: '취소했습니다.' }; }
  if (action === 'watch:arm') {
    const { watchDraft: d } = await chrome.storage.local.get('watchDraft');
    if (!d || Date.now() - (d.at || 0) > DRAFT_TTL) return { reply: '확인 시간이 지났습니다. 다시 말씀하십시오.' };
    const r = sanitize(d);
    const list = (await load()).filter((x) => !(x.cond === r.cond && x.date === r.date && x.th === r.th)); // 같은 조건은 새 것으로
    const expires = r.date ? new Date(`${addDays(r.date, 1)}T00:00:00`).getTime() : r.repeat ? Date.now() + 60 * 86400000 : Date.now() + 7 * 86400000;
    list.push({ id: crypto.randomUUID(), ...r, expires, lastFired: '', createdAt: Date.now() });
    await save(list.slice(-MAX_RULES));
    await chrome.storage.local.remove('watchDraft');
    await ensureAlarm();
    checkWatches().catch(() => {});
    return { reply: `알림을 켰습니다. ${describeRule(r)}.\n끄려면 "${condWord(r.cond)} 알림 꺼 줘"라고 하십시오.` };
  }
  if (action === 'watch:list') {
    const list = await load();
    if (!list.length) return { reply: '켜 둔 조건 알림이 없습니다. "비 오면 알려 줘"처럼 말씀하십시오.' };
    return { reply: `조건 알림 ${list.length}개입니다.\n` + list.map((r) => `· ${describeRule(r)}`).join('\n') };
  }
  const off = /^watch:off:(\w+)$/.exec(action);
  if (off) {
    const list = await load();
    const keep = off[1] === 'all' ? [] : list.filter((r) => r.cond !== off[1] && !(off[1] === 'cold' && r.cond === 'hot' && false));
    const n = list.length - keep.length;
    await save(keep);
    if (!keep.length) await chrome.alarms.clear(ALARM).catch(() => {});
    return { reply: n ? `${off[1] === 'all' ? '조건' : condWord(off[1])} 알림 ${n}개를 껐습니다.` : '끌 알림이 없습니다.' };
  }
  return null;
}
const condWord = (c) => ({ rain: '비', cold: '추위', hot: '더위', dust: '미세먼지', budget: '예산', spend: '지출' }[c] || '조건');

// ── 확인 ──
async function airQuality() {
  const { airQuality: c } = await chrome.storage.local.get('airQuality');
  if (c && Date.now() - c.at < AIR_CACHE_MIN * 60000) return c;
  try {
    const loc = await getLocation();
    const url = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${loc.latitude}&longitude=${loc.longitude}&current=pm10,pm2_5&timezone=auto`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const d = await res.json();
    const next = { at: Date.now(), pm10: Math.round(d.current?.pm10 ?? NaN), pm25: Math.round(d.current?.pm2_5 ?? NaN) };
    await chrome.storage.local.set({ airQuality: next });
    return next;
  } catch (err) {
    console.warn('[Ok87] 미세먼지 실패:', err.message);
    return c || null;
  }
}

// 지금 맞는지: 맞으면 알림 말, 아니면 ''
async function test(r, ctx) {
  if (['rain', 'cold', 'hot', 'dust'].includes(r.cond)) {
    const h = new Date().getHours();
    if (h < QUIET[0] || h >= QUIET[1]) return '';
  }
  if (r.cond === 'rain' || r.cond === 'cold' || r.cond === 'hot') {
    const w = ctx.weather || (ctx.weather = await getWeather());
    if (!w) return '';
    if (r.cond === 'rain') {
      const now = RAIN_CODES.includes(Number(w.current?.code));
      const pop = Number(w.today?.rain);
      if (!now && !(pop >= RAIN_POP)) return '';
      return r.note || (now ? `지금 ${w.city || ''} 비·눈이 오고 있습니다. 우산을 챙기십시오.` : `오늘 강수확률 ${pop}%입니다. 우산을 챙기십시오.`);
    }
    if (r.cond === 'cold') {
      const t = Math.min(Number(w.current?.temp), Number(w.today?.min));
      return t <= r.th ? (r.note || `기온이 ${t}°C까지 내려갑니다. 따뜻하게 입으십시오.`) : '';
    }
    const t = Math.max(Number(w.current?.temp), Number(w.today?.max));
    return t >= r.th ? (r.note || `기온이 ${t}°C까지 올라갑니다. 물을 자주 마시십시오.`) : '';
  }
  if (r.cond === 'dust') {
    const a = ctx.air || (ctx.air = await airQuality());
    if (!a) return '';
    return a.pm10 > 80 || a.pm25 > 35 ? (r.note || `미세먼지 나쁨입니다 (PM10 ${a.pm10}, PM2.5 ${a.pm25}). 마스크를 챙기십시오.`) : '';
  }
  if (r.cond === 'budget' || r.cond === 'spend') {
    const { total } = monthSummary(await loadLedger(), thisMonth());
    const limit = r.cond === 'budget' ? (await loadLedgerSettings()).budget : r.th;
    return limit > 0 && total > limit ? (r.note || `이번 달 지출 ${won(total)}. ${r.cond === 'budget' ? '예산' : '정한 금액'} ${won(limit)}을(를) 넘었습니다.`) : '';
  }
  return '';
}

let running = null;
export function checkWatches({ only = null } = {}) {
  running = (running || Promise.resolve()).then(() => run(only)).catch((err) => console.warn('[Ok87] 조건 알림 오류:', err));
  return running;
}
async function run(only) {
  const list = await load();
  if (!list.length) return;
  const now = Date.now();
  const today = todayStr();
  const ctx = {};
  let changed = false;
  const keep = [];
  for (const r of list) {
    if (r.expires && r.expires < now) { changed = true; continue; }
    const due = (!only || only.includes(r.cond)) && (!r.date || r.date === today) && (!r.notBefore || hhmm() >= r.notBefore)
      && !(r.repeat && r.lastFired === (r.cond === 'budget' || r.cond === 'spend' ? thisMonth() : today));
    if (!due) { keep.push(r); continue; }
    const msg = await test(r, ctx).catch(() => '');
    if (!msg) { keep.push(r); continue; }
    await notify('watch', `${condWord(r.cond)} 알림`, msg);
    await speak(msg);
    changed = true;
    if (r.repeat) keep.push({ ...r, lastFired: r.cond === 'budget' || r.cond === 'spend' ? thisMonth() : today });
  }
  if (changed) await save(keep);
  if (!keep.length) await chrome.alarms.clear(ALARM).catch(() => {});
}

async function ensureAlarm() {
  const a = await chrome.alarms.get(ALARM);
  if (!a) chrome.alarms.create(ALARM, { periodInMinutes: 30, delayInMinutes: 1 });
}

export function initWatch() {
  chrome.alarms.onAlarm.addListener((a) => { if (a.name === ALARM) checkWatches(); });
  // 날씨 캐시가 새로 들어오거나 가계부가 바뀌면 바로 확인 (따로 받아 오지 않음)
  chrome.storage.onChanged.addListener((c, area) => {
    if (area !== 'local') return;
    if (c.weather) checkWatches({ only: ['rain', 'cold', 'hot'] });
    if (c.ledger || c.ledgerSettings) checkWatches({ only: ['budget', 'spend'] });
  });
  load().then((l) => { if (l.length) ensureAlarm(); }).catch(() => {});
}
