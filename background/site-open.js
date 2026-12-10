// 정한 시각에 사이트 탭 열기 (AI 안 씀): "내일 3시에 티켓팅하거든 10분 전에 티켓링크 켜 줘"
// 말은 local-intents.js 의 siteOpenIntent 가 알아듣고, 여기서는 저장·알람·탭 열기만 한다. 따로 화면은 없다 (채팅으로만).
// storage 'siteOpens' = [{ id, url, label, at(여는 시각 ms), target(행사 시각 ms), lead(분), what, createdAt }]
// storage 'userSites' = [{ name, url, at }]  사용자가 채팅으로 등록한 사이트 ("티켓베이는 ticketbay.co.kr 이야")
// storage 'siteOpenAsk' = 모르는 사이트라 주소를 되물었을 때 기다리는 예약 (한 마디 동안만)
// 크롬이 꺼져 있어 시각을 놓친 예약은 나중에 켜져도 열지 않고 지나간다 (사용자 요청 12/9).
import { notify } from './notify.js';
import { SITE_OPEN_MAX, SITE_OPEN_LATE_MIN, USER_SITES_MAX } from '../config/defaults.js';

const KEY = 'siteOpens';
const SITES_KEY = 'userSites';
const ASK_KEY = 'siteOpenAsk';
const PREFIX = 'ok87-siteopen:';

const load = async (k) => (await chrome.storage.local.get(k))[k] || [];
const pad = (n) => String(n).padStart(2, '0');
const hm = (ms) => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const WD = ['일', '월', '화', '수', '목', '금', '토'];

// "오늘 14:50", "내일(12월 10일 목) 14:50", "12월 12일(토) 09:00"
export function whenText(ms, now = Date.now()) {
  const d = new Date(ms);
  const day = Math.round((new Date(ymd(d)) - new Date(ymd(new Date(now)))) / 86400000);
  const md = `${d.getMonth() + 1}월 ${d.getDate()}일 ${WD[d.getDay()]}`;
  const word = day === 0 ? '오늘' : day === 1 ? '내일' : day === 2 ? '모레' : '';
  return word ? `${word}(${md}) ${hm(ms)}` : `${md}요일 ${hm(ms)}`;
}

const josa = (w, a, b) => { const c = String(w).charCodeAt(String(w).length - 1) - 0xac00; return w + (c >= 0 && c <= 11171 ? (c % 28 ? a : b) : a); };
const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };

// 주소 다듬기: "ticketbay.co.kr" → "https://ticketbay.co.kr/". http·https만 받는다.
export function cleanUrl(raw) {
  let u = String(raw || '').trim().replace(/[)\]>.,!?。'"]+$/, '');
  if (!u) return '';
  if (!/^https?:\/\//i.test(u)) u = `https://${u}`;
  try {
    const x = new URL(u);
    if (!/^https?:$/.test(x.protocol) || !x.hostname.includes('.')) return '';
    return x.href;
  } catch { return ''; }
}

export async function loadUserSites() {
  const list = await load(SITES_KEY);
  return Array.isArray(list) ? list.filter((x) => x?.name && x?.url) : [];
}

async function registerSite(name, url) {
  const list = await loadUserSites();
  const n = String(name).trim().slice(0, 30);
  const rest = list.filter((x) => x.name !== n);
  if (rest.length >= USER_SITES_MAX) return { error: `사이트는 ${USER_SITES_MAX}개까지 등록됩니다. 안 쓰는 건 "○○ 사이트 등록 지워 줘"로 지우십시오.` };
  await chrome.storage.local.set({ [SITES_KEY]: [...rest, { name: n, url, at: Date.now() }] });
  return { replaced: rest.length !== list.length };
}

async function schedule(p) {
  const list = (await load(KEY)).filter((x) => x.at > Date.now() - SITE_OPEN_LATE_MIN * 60000);
  const url = cleanUrl(p.url);
  if (!url) return { reply: '열 수 없는 주소입니다. https:// 로 시작하는 주소를 보내 주십시오.' };
  const at = Number(p.at);
  if (!at || at <= Date.now()) return { reply: `${hm(at || Date.now())}은 이미 지났습니다. 다른 시각을 말씀하십시오.` };
  if (at > Date.now() + 366 * 86400000) return { reply: '1년 안의 시각만 예약할 수 있습니다.' };
  // 같은 사이트를 같은 시각에 두 번 잡지 않는다
  const dup = list.find((x) => x.url === url && Math.abs(x.at - at) < 60000);
  if (dup) return { reply: `${whenText(at)}에 ${josa(dup.label, '을', '를')} 여는 예약이 이미 있습니다.` };
  if (list.length >= SITE_OPEN_MAX) return { reply: `사이트 열기 예약은 ${SITE_OPEN_MAX}개까지입니다. "사이트 예약 목록"으로 보고 안 쓰는 건 취소하십시오.` };
  const item = { id: crypto.randomUUID(), url, label: String(p.label || hostOf(url)).slice(0, 30), at, target: Number(p.target) || at, lead: Number(p.lead) || 0, what: String(p.what || '').slice(0, 20), createdAt: Date.now() };
  await chrome.storage.local.set({ [KEY]: [...list, item].sort((a, b) => a.at - b.at) });
  await chrome.alarms.create(PREFIX + item.id, { when: at });
  // 오전/오후를 안 말했으면 반대쪽으로 고치는 법을 알려 준다
  let amb = '';
  if (p.amb) {
    const h = new Date(item.target).getHours();
    amb = `\n${h < 12 ? '오후였다면' : '오전이었다면'} 취소하고 "${h < 12 ? '오후' : '오전'} ${h % 12 || 12}시"처럼 다시 말씀하십시오.`;
  }
  return { reply: scheduledText(item) + amb, item };
}

// "내일(12월 10일 목) 14:50에 티켓링크 탭을 열겠습니다. 15:00 티켓팅 10분 전입니다."
function scheduledText(x) {
  const why = x.lead ? ` ${hm(x.target)} ${x.what || '시작'} ${x.lead}분 전입니다.` : x.what ? ` ${x.what} 시각입니다.` : '';
  return `${whenText(x.at)}에 ${x.label} 탭을 열겠습니다.${why}\n주소: ${x.url}\n그때 크롬이 꺼져 있으면 열지 않습니다. 취소하려면 "${x.label} 예약 취소"라고 하십시오.`;
}

const lineOf = (x) => `· ${whenText(x.at)}  ${x.label}${x.lead ? `  (${hm(x.target)} ${x.what || '시작'} ${x.lead}분 전)` : x.what ? `  (${x.what})` : ''}`;

export async function siteOpenAction(action) {
  if (action.startsWith('siteopen:set:')) {
    let p = null;
    try { p = JSON.parse(action.slice(13)); } catch { p = null; }
    if (!p) return { reply: '예약을 이해하지 못했습니다.' };
    return schedule(p);
  }
  // 모르는 사이트: 주소를 되묻고 예약 내용은 한 마디 동안 기억한다
  if (action.startsWith('siteopen:ask:')) {
    let p = null;
    try { p = JSON.parse(action.slice(13)); } catch { p = null; }
    if (!p) return { reply: '예약을 이해하지 못했습니다.' };
    await chrome.storage.local.set({ [ASK_KEY]: { ...p, ts: Date.now() } });
    const name = p.name ? `"${p.name}"` : '그 사이트';
    return { reply: `${josa(name, '은', '는')} 제가 모르는 사이트입니다. 주소(링크)를 보내 주시면 ${p.name ? '이름으로 등록하고 ' : ''}${whenText(p.at)}에 열겠습니다.` };
  }
  // 되물은 뒤 받은 주소: 이름으로 등록하고 예약을 이어서 잡는다
  if (action.startsWith('siteopen:link:')) {
    // 되물은 예약은 말과 함께 넘어온다 (서비스 워커가 한 마디 뒤 storage에서 지우므로)
    let q = {};
    try { q = JSON.parse(action.slice(14)); } catch { q = {}; }
    const url = cleanUrl(q.url);
    const ask = q.ask || (await chrome.storage.local.get(ASK_KEY))[ASK_KEY];
    await chrome.storage.local.remove(ASK_KEY);
    if (!url) return { reply: '주소를 읽지 못했습니다. https:// 로 시작하는 주소를 보내 주십시오.' };
    if (!ask) return { reply: '기다리던 예약이 없습니다. 언제 어느 사이트를 열지 다시 말씀하십시오.' };
    let regLine = '';
    if (ask.name) {
      const r = await registerSite(ask.name, url);
      regLine = r.error ? r.error : `"${ask.name}" 사이트를 ${hostOf(url)}(으)로 등록했습니다.\n`;
    }
    const r = await schedule({ ...ask, url, label: ask.name || hostOf(url) });
    return { reply: regLine + r.reply };
  }
  if (action === 'siteopen:askclear') {
    await chrome.storage.local.remove(ASK_KEY);
    return { reply: '알겠습니다. 예약하지 않았습니다.' };
  }
  if (action === 'siteopen:list') {
    const list = (await load(KEY)).filter((x) => x.at > Date.now());
    if (!list.length) return { reply: '예약된 사이트 열기가 없습니다.' };
    return { reply: `사이트 열기 예약 ${list.length}개입니다.\n${list.map(lineOf).join('\n')}` };
  }
  if (action.startsWith('siteopen:off:')) {
    const q = action.slice(13).trim();
    const list = (await load(KEY)).filter((x) => x.at > Date.now());
    const low = q.toLowerCase();
    const hit = q === 'all' ? list : list.filter((x) => x.label.toLowerCase().includes(low) || low.includes(x.label.toLowerCase()) || hostOf(x.url).includes(low) || (x.what && q.includes(x.what)));
    if (!hit.length) return { reply: list.length ? `"${q}" 사이트 열기 예약은 없습니다. 지금 있는 것:\n${list.map(lineOf).join('\n')}` : '예약된 사이트 열기가 없습니다.' };
    for (const x of hit) await chrome.alarms.clear(PREFIX + x.id);
    await chrome.storage.local.set({ [KEY]: list.filter((x) => !hit.includes(x)) });
    return { reply: `사이트 열기 예약 ${hit.length}개를 취소했습니다.\n${hit.map(lineOf).join('\n')}` };
  }
  if (action.startsWith('siteopen:reg:')) {
    const [name, raw] = action.slice(13).split('|');
    const url = cleanUrl(raw);
    if (!name || !url) return { reply: '이름과 주소를 같이 말씀하십시오. 예: 티켓베이는 ticketbay.co.kr 이야' };
    const r = await registerSite(name, url);
    if (r.error) return { reply: r.error };
    return { reply: `"${name}" 사이트를 ${url} 로 ${r.replaced ? '바꿔 ' : ''}등록했습니다. 이제 "${name} 켜 줘", "내일 3시에 ${name} 열어 줘"처럼 말씀하시면 됩니다.` };
  }
  if (action.startsWith('siteopen:unreg:')) {
    const name = action.slice(15).trim();
    const list = await loadUserSites();
    const hit = list.filter((x) => x.name === name || x.name.includes(name) || name.includes(x.name));
    if (!hit.length) return { reply: list.length ? `"${name}"(으)로 등록한 사이트는 없습니다. 등록한 것: ${list.map((x) => x.name).join(', ')}` : '직접 등록한 사이트가 없습니다.' };
    await chrome.storage.local.set({ [SITES_KEY]: list.filter((x) => !hit.includes(x)) });
    return { reply: `등록한 사이트 ${hit.map((x) => `"${x.name}"`).join(', ')}을(를) 지웠습니다.` };
  }
  if (action === 'siteopen:sites') {
    const list = await loadUserSites();
    if (!list.length) return { reply: '직접 등록한 사이트가 없습니다. "티켓베이는 ticketbay.co.kr 이야"처럼 말씀하시면 등록됩니다.' };
    return { reply: `직접 등록한 사이트 ${list.length}개입니다.\n${list.map((x) => `· ${x.name}  ${x.url}`).join('\n')}` };
  }
  return null;
}

// 시각이 되면 탭을 연다. 늦게 울린 알람(크롬이 꺼져 있다가 켜짐)은 열지 않고 지운다.
async function fire(id) {
  const list = await load(KEY);
  const item = list.find((x) => x.id === id);
  await chrome.storage.local.set({ [KEY]: list.filter((x) => x.id !== id) });
  if (!item) return;
  if (Date.now() - item.at > SITE_OPEN_LATE_MIN * 60000) return; // 놓친 예약은 그냥 지나간다
  const tab = await chrome.tabs.create({ url: item.url, active: true }).catch(() => null);
  if (tab?.windowId) chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
  const why = item.lead ? `${hm(item.target)} ${item.what || '시작'} ${item.lead}분 전입니다.` : item.what ? `${item.what} 시각입니다.` : '예약하신 시각입니다.';
  await notify('siteopen', `${item.label} 탭을 열었습니다`, why).catch(() => {});
}

export function initSiteOpen() {
  chrome.alarms.onAlarm.addListener((a) => {
    if (a.name.startsWith(PREFIX)) fire(a.name.slice(PREFIX.length));
  });
  // 서비스 워커가 다시 깨어났을 때: 지난 예약은 정리하고, 사라진 알람은 되살린다
  load(KEY).then(async (list) => {
    const live = list.filter((x) => x.at > Date.now() - SITE_OPEN_LATE_MIN * 60000);
    if (live.length !== list.length) await chrome.storage.local.set({ [KEY]: live });
    for (const x of live) if (x.at > Date.now() && !(await chrome.alarms.get(PREFIX + x.id))) chrome.alarms.create(PREFIX + x.id, { when: x.at });
  });
}
