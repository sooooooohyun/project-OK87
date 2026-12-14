// 최근에 연 탭 기억: "나 방금 무슨 탭 켰었지", "아까 열었던 탭 뭐였지", "방금 닫은 탭 뭐였지"
// chrome.tabs 이벤트만 쓴다 (새 권한 없음). 저장: 'tabLog' = [{ id, url, title, at, closedAt? }] 최근 것이 앞, 40개까지
// 기록이 아직 없으면(설치 직후) 열려 있는 탭을 탭 번호 순으로 본다 (번호가 클수록 나중에 연 탭).
const KEY = 'tabLog';
const MAX = 40;
const webUrl = (u) => /^https?:|^file:/.test(u || '');

async function load() {
  const { tabLog } = await chrome.storage.local.get(KEY);
  return Array.isArray(tabLog) ? tabLog : [];
}
let chain = Promise.resolve();
function edit(fn) {
  chain = chain.then(async () => {
    const list = await load();
    const out = fn(list);
    if (out) await chrome.storage.local.set({ [KEY]: out.slice(0, MAX) });
  }).catch(() => {});
  return chain;
}

export function initTabLog() {
  chrome.tabs.onCreated.addListener((tab) => edit((l) => [
    { id: tab.id, url: tab.pendingUrl || tab.url || '', title: tab.title || '', at: Date.now() },
    ...l.filter((x) => x.id !== tab.id)
  ]));
  chrome.tabs.onUpdated.addListener((id, info, tab) => {
    if (!info.url && !info.title) return;
    edit((l) => {
      const x = l.find((y) => y.id === id && !y.closedAt);
      if (!x) return null; // 기록에 없는 탭(예전부터 열려 있던 탭)은 그대로
      if (tab.url) x.url = tab.url;
      if (tab.title) x.title = tab.title;
      return l;
    });
  });
  chrome.tabs.onRemoved.addListener((id) => edit((l) => {
    const x = l.find((y) => y.id === id && !y.closedAt);
    if (!x) return null;
    x.closedAt = Date.now();
    return l;
  }));
}

const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
function ago(ms) {
  if (!ms) return '';
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return '방금';
  if (m < 60) return `${m}분 전`;
  if (m < 24 * 60) return `${Math.round(m / 60)}시간 전`;
  return `${Math.round(m / 1440)}일 전`;
}

// kind: 'opened' | 'closed' → { reply, choices }
export async function recentTabs(kind = 'opened') {
  const open = await chrome.tabs.query({});
  const openIds = new Set(open.map((t) => t.id));
  // 브라우저를 다시 켜면 탭 번호가 바뀐다: 지금 없는데 닫힌 표시가 없으면 닫힌 탭으로
  let log = (await load()).filter((x) => webUrl(x.url))
    .map((x) => (!x.closedAt && !openIds.has(x.id) ? { ...x, closedAt: x.at } : x));
  let list;
  if (kind === 'closed') list = log.filter((x) => x.closedAt).sort((a, b) => b.closedAt - a.closedAt);
  else {
    list = log;
    if (!list.length) list = open.filter((t) => webUrl(t.url)).sort((a, b) => b.id - a.id).map((t) => ({ id: t.id, url: t.url, title: t.title || '', at: 0 }));
  }
  list = list.slice(0, 5);
  if (!list.length) return { reply: kind === 'closed' ? '최근에 닫은 탭 기록이 없습니다.' : '최근에 연 탭 기록이 없습니다. 지금부터 새로 여는 탭을 기억합니다.' };
  const name = (x) => clip(x.title || host(x.url) || x.url, 30);
  const when = (x) => ago(kind === 'closed' ? x.closedAt : x.at);
  const at = (x) => (when(x) === '방금' ? '방금' : `${when(x)}에`);
  const first = list[0];
  const head = kind === 'closed'
    ? `가장 최근에 닫은 탭은 "${name(first)}" (${host(first.url)})입니다.${when(first) ? ` ${at(first)} 닫았습니다.` : ''}`
    : `가장 최근에 연 탭은 "${name(first)}" (${host(first.url)})입니다.${when(first) ? ` ${at(first)} 열었습니다.` : ''}${first.closedAt ? ' 지금은 닫혀 있습니다.' : ''}`;
  const more = list.slice(1).map((x) => `· ${when(x) ? when(x) + ' ' : ''}${name(x)}${kind !== 'closed' && x.closedAt ? ' (닫힘)' : ''}`);
  const choices = list.slice(0, 3).map((x) => (openIds.has(x.id) && !x.closedAt
    ? { label: `${clip(x.title || host(x.url), 14)} 보기`, action: `tablog:go:${x.id}` }
    : { label: `${clip(x.title || host(x.url), 12)} 다시 열기`, action: `tablog:reopen:${x.url}` }));
  return { reply: more.length ? `${head}\n그 전에 ${kind === 'closed' ? '닫은' : '연'} 탭입니다.\n${more.join('\n')}` : head, choices };
}

// 가장 최근에 연(아직 열려 있는) 탭 n개
async function latestOpen(n) {
  const open = (await chrome.tabs.query({})).filter((t) => webUrl(t.url));
  const byId = new Map(open.map((t) => [t.id, t]));
  const log = (await load()).filter((x) => !x.closedAt && byId.has(x.id)).sort((a, b) => b.at - a.at);
  const seen = new Set(log.map((x) => x.id));
  // 기록에 없는 탭(업데이트 전부터 열려 있던 탭)은 탭 번호가 큰 순서로 뒤에 붙인다
  const rest = open.filter((t) => !seen.has(t.id)).sort((a, b) => b.id - a.id).map((t) => ({ id: t.id, at: 0 }));
  return [...log, ...rest].slice(0, n).map((x) => byId.get(x.id));
}

// "방금 켰던 탭 꺼 줘" → 어떤 탭인지 보여 주고 확인 버튼 (탭 닫기는 사용자가 눌러야 실행)
export async function closeAsk(n = 1) {
  const now = n === 'current';
  const tabs = now ? (await chrome.tabs.query({ active: true, lastFocusedWindow: true })).slice(0, 1) : await latestOpen(Math.min(Math.max(n, 1), 5));
  if (!tabs.length) return { reply: '닫을 탭을 찾지 못했습니다.' };
  const name = (t) => `"${clip(t.title || host(t.url), 30)}" (${host(t.url)})`;
  const reply = tabs.length === 1
    ? `${now ? '지금 보고 있는 탭' : '가장 최근에 연 탭'}은 ${name(tabs[0])}입니다. 닫으시겠습니까?`
    : `가장 최근에 연 탭 ${tabs.length}개입니다. 닫으시겠습니까?\n${tabs.map((t) => `· ${name(t)}`).join('\n')}`;
  return { reply, choices: [{ label: tabs.length === 1 ? '닫기' : `${tabs.length}개 닫기`, action: `tablog:doclose:${tabs.map((t) => t.id).join(',')}`, tone: 'danger' }, { label: '그대로 두기', action: 'tablog:keep' }] };
}

// 선택 버튼: tablog:go:<탭 번호>, tablog:reopen:<주소>, tablog:doclose:<번호,번호>, tablog:undo, tablog:keep
export async function tabLogChoice(action) {
  if (action === 'tablog:keep') return { reply: '그대로 두었습니다.' };
  if (action.startsWith('tablog:doclose:')) {
    const ids = action.slice(15).split(',').map(Number).filter(Number.isInteger);
    const tabs = (await Promise.all(ids.map((id) => chrome.tabs.get(id).catch(() => null)))).filter(Boolean);
    if (!tabs.length) return { reply: '그 탭은 이미 닫혀 있습니다.' };
    await chrome.storage.local.set({ tabLogUndo: { urls: tabs.map((t) => t.url).filter(webUrl), at: Date.now() } });
    await chrome.tabs.remove(tabs.map((t) => t.id));
    const what = tabs.length === 1 ? `"${clip(tabs[0].title || host(tabs[0].url), 30)}" 탭을` : `탭 ${tabs.length}개를`;
    return { reply: `${what} 닫았습니다. 실수였으면 되돌리기를 누르십시오.`, choices: [{ label: '되돌리기', action: 'tablog:undo' }] };
  }
  if (action === 'tablog:undo') {
    const { tabLogUndo } = await chrome.storage.local.get('tabLogUndo');
    const urls = (tabLogUndo?.urls || []).filter((u) => /^https?:\/\//.test(u));
    if (!urls.length) return { reply: '되돌릴 탭이 없습니다.' };
    for (const url of urls) await chrome.tabs.create({ url, active: false });
    await chrome.storage.local.remove('tabLogUndo');
    return { reply: `닫은 탭 ${urls.length}개를 다시 열었습니다.` };
  }
  if (action.startsWith('tablog:go:')) {
    const id = Number(action.slice(10));
    const tab = await chrome.tabs.get(id).catch(() => null);
    if (!tab) return { reply: '그 탭은 이미 닫혔습니다.' };
    await chrome.tabs.update(id, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
    return { reply: '' };
  }
  if (action.startsWith('tablog:reopen:')) {
    const url = action.slice(14);
    if (!/^https?:\/\//.test(url)) return { reply: '이 주소는 열 수 없습니다.' };
    await chrome.tabs.create({ url });
    return { reply: '' };
  }
  if (action === 'tablog:opened' || action === 'tablog:closed') return recentTabs(action.slice(7));
  return { reply: '' };
}
