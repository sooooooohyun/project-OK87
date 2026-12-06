// 탭 정리: 중복 탭, 사이트별 묶기, 주제별 묶기(AI), 오래 안 본 탭, 할 일 관련 탭 모으기(AI)
// 모든 동작은 미리 보기 → 사용자가 "실행"을 눌러야 실행된다.
import { section, button, note, preview, ensureConsent, hostOf } from '../ui.js';
import { todayStr } from '../date-utils.js';

const state = { open: false };
let box = null;
const OLD_DAYS = 3; // 이만큼 안 본 탭을 "오래된 탭"으로 본다

const normalUrl = (u) => String(u || '').split('#')[0];
const isWeb = (t) => /^https?:/.test(t.url || '');

async function currentTabs() {
  return (await chrome.tabs.query({ currentWindow: true })).filter(isWeb);
}

// 닫기 전에 세션으로 백업해서 나중에 다시 열 수 있게
async function backupTabs(tabs, label) {
  const { sessions = [] } = await chrome.storage.local.get('sessions');
  sessions.unshift({
    id: crypto.randomUUID(), name: `${label} (${todayStr()})`, createdAt: Date.now(),
    tabs: tabs.map((t) => ({ url: t.url, title: t.title }))
  });
  await chrome.storage.local.set({ sessions: sessions.slice(0, 50) });
}

async function groupTabs(groups) {
  // groups: [{ name, tabIds }]
  for (const g of groups) {
    if (!g.tabIds.length) continue;
    const groupId = await chrome.tabs.group({ tabIds: g.tabIds });
    if (chrome.tabGroups?.update) await chrome.tabGroups.update(groupId, { title: g.name, collapsed: false });
  }
}

function render() {
  if (!box?.isConnected) return; // 카드가 닫혀 있으면 다시 그리지 않음
  const details = section(box, '탭 정리', state);
  const out = document.createElement('div');

  const findDuplicates = async () => {
    const tabs = await currentTabs();
    const seen = new Map();
    const dups = [];
    for (const t of tabs) {
      const key = normalUrl(t.url);
      if (seen.has(key) && !t.active && !t.pinned) dups.push(t); else seen.set(key, t);
    }
    if (!dups.length) { out.replaceChildren(note('중복 탭이 없어요.')); return; }
    preview(out, `같은 주소 탭 ${dups.length}개를 닫을까요? (닫은 탭은 세션에 백업돼요)`,
      dups.map((t) => t.title || t.url), '닫기', async () => {
        await backupTabs(dups, '닫은 중복 탭');
        await chrome.tabs.remove(dups.map((t) => t.id));
        return `${dups.length}개를 닫았어요.`;
      });
  };

  const byDomain = async () => {
    const tabs = (await currentTabs()).filter((t) => !t.pinned);
    const map = new Map();
    for (const t of tabs) {
      const h = hostOf(t.url);
      if (!map.has(h)) map.set(h, []);
      map.get(h).push(t);
    }
    const groups = [...map.entries()].filter(([, ts]) => ts.length >= 2)
      .map(([h, ts]) => ({ name: h, tabIds: ts.map((t) => t.id) }));
    if (!groups.length) { out.replaceChildren(note('같은 사이트 탭이 2개 이상인 곳이 없어요.')); return; }
    preview(out, '사이트별로 이렇게 묶을까요?', groups.map((g) => `${g.name} (${g.tabIds.length}개)`), '묶기',
      async () => { await groupTabs(groups); return '묶었어요.'; });
  };

  // AI 분류 (주제별 / 할 일 관련)
  const aiGroup = async (task, todo = '') => {
    if (!(await ensureConsent('tabs', '탭 제목과 사이트 주소'))) return;
    const tabs = (await currentTabs()).filter((t) => !t.pinned);
    if (tabs.length < 2) { out.replaceChildren(note('묶을 탭이 너무 적어요.')); return; }
    out.replaceChildren(note('AI가 분류하는 중...'));
    const items = tabs.map((t, i) => ({ n: i + 1, title: t.title || '', host: hostOf(t.url) }));
    const res = await chrome.runtime.sendMessage({ type: 'AI_TASK', task, payload: { items, todo } }).catch(() => null);
    if (!res?.ok) { out.replaceChildren(note(`${res?.reason || '실패했어요.'}`)); return; }
    // AI가 준 번호 → 실제 탭 id (코드가 변환·검증)
    const groups = res.groups.map((g) => ({ name: g.name, tabIds: g.ids.map((n) => tabs[n - 1]?.id).filter(Boolean) }))
      .filter((g) => g.tabIds.length);
    const lines = groups.flatMap((g) => [`[${g.name}]`, ...g.tabIds.map((id) => '  ' + (tabs.find((t) => t.id === id)?.title || ''))]);
    preview(out, 'AI 제안이에요. 이렇게 묶을까요?', lines, '묶기', async () => { await groupTabs(groups); return '묶었어요.'; });
  };

  const oldTabs = async () => {
    const tabs = await currentTabs();
    if (!tabs.some((t) => typeof t.lastAccessed === 'number')) {
      out.replaceChildren(note('이 Chrome 버전은 탭을 마지막으로 본 시간을 알려 주지 않아요.'));
      return;
    }
    const limit = Date.now() - OLD_DAYS * 86400000;
    const old = tabs.filter((t) => !t.active && !t.pinned && t.lastAccessed && t.lastAccessed < limit);
    if (!old.length) { out.replaceChildren(note(`${OLD_DAYS}일 넘게 안 본 탭이 없어요.`)); return; }
    preview(out, `${OLD_DAYS}일 넘게 안 본 탭 ${old.length}개를 닫을까요? (세션에 백업돼요)`,
      old.map((t) => t.title || t.url), '닫기', async () => {
        await backupTabs(old, '오래된 탭');
        await chrome.tabs.remove(old.map((t) => t.id));
        return `${old.length}개를 닫았어요. "세션"에서 다시 열 수 있어요.`;
      });
  };

  const focusTodo = async () => {
    const { todos = [] } = await chrome.storage.local.get('todos');
    const mine = todos.filter((t) => t.date === todayStr() && !t.done);
    if (!mine.length) { out.replaceChildren(note('오늘 남은 할 일이 없어요.')); return; }
    const select = document.createElement('select');
    for (const t of mine) select.append(new Option(t.text, t.text));
    out.replaceChildren(note('어떤 할 일에 맞는 탭을 모을까요?'), select,
      button('모으기', () => aiGroup('tabFocus', select.value)));
  };

  const row = document.createElement('div');
  row.className = 'tool-row';
  row.append(
    button('중복 탭', findDuplicates),
    button('사이트별 묶기', byDomain),
    button('주제별 묶기 (AI)', () => aiGroup('tabTopics')),
    button('오래된 탭', oldTabs),
    button('할 일 탭 모으기 (AI)', focusTodo)
  );
  details.append(row, out);
}

export default {
  id: 'tabs',
  name: '탭 정리',
  icon: '🗂️',
  enabled: true,
  alwaysVisible: false, // 평소엔 숨김. 대화나 🧰 버튼으로 연다.
  panelView(container) { box = container; state.open = true; render(); },
  handlers: {}
};
