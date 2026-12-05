// 서비스 워커: 메시지 허브, 패널 상태 관리
import { DEFAULT_SETTINGS } from '../config/defaults.js';
import { getSettings } from '../config/settings.js';
import { callAI, testKey } from './ai.js';
import { localAnswer } from './local-intents.js';
import { initScheduler, clearSpeech, speak, handleChoice, pastSummary } from './scheduler.js';
import { summarizePage } from './ai.js';
import { startPomodoro, stopPomodoro } from '../modules/pomodoro/service.js';
import { addMemo } from '../modules/memo/store.js';
import { forecastFor } from '../modules/weather/service.js';
import { runAITask } from './ai-tasks.js';
import { convert } from '../modules/exchange/service.js';
import { lookupWord, translate } from '../modules/dictionary/service.js';
import { addReadLater } from '../modules/readlater/store.js';
import { POMODORO_LINES } from '../config/fallback-lines.js';
import { POMODORO_WORK_MINUTES } from '../config/defaults.js';
import { getWeather, searchCity, setManualLocation, getLocation } from '../modules/weather/service.js';
import { loadLimits } from '../modules/limiter/store.js';
import { ensurePet, reward, petOnce, feed } from '../modules/pet/store.js';
import { FEED_LINES } from '../config/fallback-lines.js';
import { addHabit } from '../modules/habits/store.js';
import { todayStr } from '../modules/date-utils.js';

// 설치 직후 옵션 페이지 열기 (온보딩)
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  // 확장 프로그램을 새로 고치면 패널 연결이 끊기므로 '닫힘'으로 초기화
  await chrome.storage.local.set({ panelOpen: false });
  if (reason === 'install') {
    await chrome.storage.local.set({ settings: DEFAULT_SETTINGS });
    chrome.runtime.openOptionsPage();
  }
  setupActionButton();
  setupContextMenu();
  await ensurePet();
});

// 우클릭 메뉴: 선택한 글자를 메모로 저장
function setupContextMenu() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'ok87-memo', title: 'Ok87 메모에 저장', contexts: ['selection'] });
    chrome.contextMenus.create({ id: 'ok87-dict', title: 'Ok87로 뜻 찾기 / 번역', contexts: ['selection'] });
    chrome.contextMenus.create({ id: 'ok87-later', title: 'Ok87 나중에 읽기', contexts: ['page', 'link'] });
  });
}
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === 'ok87-later') {
    const url = info.linkUrl || info.pageUrl;
    const ok = await addReadLater(url, info.linkUrl ? info.selectionText || url : tab?.title);
    await speak(ok ? '나중에 읽기에 넣었어요!' : '이 페이지는 넣을 수 없어요.');
    return;
  }
  if (info.menuItemId === 'ok87-dict' && info.selectionText) {
    const text = info.selectionText.trim();
    // 영어 한 단어면 사전, 아니면 번역
    if (/^[a-zA-Z][a-zA-Z'-]{0,40}$/.test(text)) {
      const r = await lookupWord(text);
      await speak(r.ok ? `${r.word}: ${r.meanings.map((x) => x.def).join(' / ')}${r.ko ? `\n→ ${r.ko}` : ''}` : r.reason);
    } else {
      const r = await translate(text);
      await speak(r.ok ? `번역: ${r.text}` : r.reason);
    }
    return;
  }
  if (info.menuItemId !== 'ok87-memo' || !info.selectionText) return;
  const { settings } = await chrome.storage.local.get('settings');
  if (settings?.modules?.memo === false) return;
  await addMemo({ text: info.selectionText, url: tab?.url || info.pageUrl || '', title: tab?.title || '' });
  await speak('메모에 저장했어요!');
});

chrome.runtime.onStartup.addListener(() => {
  // 브라우저를 새로 켜면 패널은 닫혀 있는 상태
  chrome.storage.local.set({ panelOpen: false });
  setupActionButton();
});

// 툴바 아이콘 클릭 → 사이드패널 (없으면 새 탭으로 대체)
function setupActionButton() {
  if (chrome.sidePanel?.setPanelBehavior) {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(console.warn);
  }
}
chrome.action.onClicked.addListener(() => {
  // sidePanel이 있으면 이 이벤트는 안 온다. 없을 때만 새 탭으로 연다.
  chrome.tabs.create({ url: chrome.runtime.getURL('sidepanel/index.html') });
});

// 사이드패널 열림/닫힘 감지 (패널이 포트를 연결함)
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'sidepanel') return;
  chrome.storage.local.set({ panelOpen: true });
  port.onDisconnect.addListener(() => chrome.storage.local.set({ panelOpen: false }));
});

// 메시지 허브: { type, ... }
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  handleMessage(msg, sender).then(sendResponse);
  return true; // 비동기 응답
});

async function handleMessage(msg, sender) {
  switch (msg.type) {
    case 'OPEN_PANEL': {
      // 시메지 클릭 → 패널 열기
      try {
        if (chrome.sidePanel?.open && sender.tab) {
          await chrome.sidePanel.open({ tabId: sender.tab.id });
        } else {
          await chrome.tabs.create({ url: chrome.runtime.getURL('sidepanel/index.html') });
        }
        return { ok: true };
      } catch (err) {
        console.warn('[Ok87] 패널 열기 실패:', err);
        return { ok: false };
      }
    }
    case 'CHAT': {
      // "습관 추가 물 마시기" → 바로 추가 (틀리면 ✕로 지우기)
      const hm = /^습관\s*(?:추가|등록|넣어)\s*[:：]?\s*(.+)$|^(.+?)\s*습관\s*(?:추가|넣어|등록)(?:해\s*줘?|줘)?$/.exec(String(msg.text || '').trim());
      const hs = await getSettings();
      if (hm && hs.modules.habits) {
        const h = await addHabit(hm[1] || hm[2]);
        return { ok: true, local: true, data: { intent: 'habits', todos: [], schedules: [], limits: [], actions: [],
          reply: h ? `습관에 "${h.text}" 넣었어요! 매일 체크하면 🔥가 쌓여요. 틀렸으면 ✕로 지워 주세요.` : '이미 있는 습관이거나 더 넣을 수 없어요.' } };
      }
      const settings = await getSettings();
      const activeModules = Object.keys(settings.modules).filter((id) => settings.modules[id]);
      const { todos, schedules, weather } = await chrome.storage.local.get(['todos', 'schedules', 'weather']);
      const ctx = {
        activeModules,
        todos: Array.isArray(todos) ? todos : [],
        schedules: Array.isArray(schedules) ? schedules : [],
        limits: await loadLimits(),
        weather: settings.modules.weather ? weather : null
      };
      // 1) 기본 질문은 코드로 바로 답한다 (AI 사용 안 함, 키 없어도 됨)
      const local = await localAnswer(msg.text, ctx);
      if (local) {
        if (local.actions.includes('pomodoro:start')) {
          await startPomodoro('');
          local.reply = POMODORO_LINES.started('', POMODORO_WORK_MINUTES);
        }
        return { ok: true, data: local, local: true };
      }
      // 2) 나머지만 AI에게
      const { condition } = await chrome.storage.local.get('condition');
      return callAI({ apiKey: settings.apiKey, userText: msg.text, ...ctx, condition });
    }
    case 'GET_WEATHER':
      return { ok: true, weather: await getWeather({ force: Boolean(msg.force) }) };
    case 'SEARCH_CITY':
      try {
        return { ok: true, results: await searchCity(msg.name) };
      } catch (err) {
        return { ok: false, error: err.message };
      }
    case 'SET_LOCATION':
      // msg.location이 null이면 자동 감지로 돌아감
      await setManualLocation(msg.location);
      await getWeather({ force: true });
      return { ok: true, location: await getLocation() };
    case 'PAST_SUMMARY':
      return { ok: true, past: await pastSummary() };
    case 'CHOICE':
      return { ok: true, ...(await handleChoice(String(msg.action || ''))) };
    case 'POMODORO_START':
      await startPomodoro(msg.task || '');
      return { ok: true };
    case 'POMODORO_STOP':
      await stopPomodoro();
      return { ok: true };
    case 'FORECAST_FOR':
      return { ok: true, forecast: await forecastFor(msg.place, msg.date) };
    case 'SUMMARIZE_PAGE': {
      // 페이지 글을 AI로 보내는 기능: 동의가 저장돼 있을 때만
      const settings = await getSettings();
      if (!settings.consent?.pageText) return { ok: false, reply: '동의가 필요해요.', reason: '동의 안 함' };
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      if (!tab?.id || !/^https?:/.test(tab.url || '')) {
        return { ok: false, reply: '이 페이지는 읽을 수 없어요. 일반 웹페이지에서 해 주세요.', reason: '지원하지 않는 페이지' };
      }
      let page;
      try {
        page = await chrome.tabs.sendMessage(tab.id, { type: 'GET_PAGE_TEXT' });
      } catch {
        return { ok: false, reply: '페이지를 새로고침(F5)한 뒤 다시 해 주세요.', reason: '페이지와 연결 안 됨' };
      }
      return summarizePage(settings.apiKey, { title: tab.title, url: tab.url, text: page?.text || '' });
    }
    case 'AI_TASK': {
      // 탭·북마크 분류: 동의가 있을 때만 AI로 보낸다
      const settings = await getSettings();
      const need = msg.task === 'bookmarkFolders' ? 'bookmarks' : 'tabs';
      if (!settings.consent?.[need]) return { ok: false, reason: '동의가 필요해요.' };
      return runAITask(settings.apiKey, msg.task, msg.payload || {});
    }
    case 'EXCHANGE':
      return convert(msg.amount, msg.from, msg.to);
    case 'DICTIONARY': {
      const r = await lookupWord(msg.word || '');
      if (!r.ok) return r;
      const lines = r.meanings.map((x) => `· (${x.part}) ${x.def}${x.example ? `\n   예) ${x.example}` : ''}`);
      return { ok: true, text: `${r.word} ${r.phonetic}\n${lines.join('\n')}${r.ko ? `\n→ ${r.ko}` : ''}` };
    }
    case 'TRANSLATE':
      return translate(msg.text || '');
    case 'TEST_SPEECH':
      // 설정 페이지의 "말 걸기 테스트" 버튼
      await speak('테스트예요! 이렇게 먼저 말을 걸어요.');
      return { ok: true };
    case 'CLEAR_SPEECH':
      await clearSpeech();
      return { ok: true };
    case 'TEST_KEY':
      return testKey(msg.apiKey);
    case 'PET_PET':
      // 쓰다듬기 (하루 횟수 제한은 store가 센다)
      return { ok: true, ...(await petQueue(() => petOnce())) };
    case 'PET_FEED': {
      const r = await petQueue(() => feed());
      const lines = FEED_LINES.fed;
      const reply = r.result === 'fed' ? lines[Math.floor(Math.random() * lines.length)]
        : r.result === 'full' ? FEED_LINES.full : FEED_LINES.noSnack;
      return { ok: true, ...r, reply: r.levelUp ? `${reply}\n${FEED_LINES.levelUp(r.levelUp)}` : reply };
    }
    default:
      return { ok: false, error: '알 수 없는 메시지' };
  }
}

// ---- 호감도 보상: 할 일을 끝내거나 습관을 체크하면 (같은 일은 한 번만) ----
// pet 저장은 읽고-고치고-쓰기라서 겹치지 않게 한 줄로 세운다
let petChain = Promise.resolve();
function petQueue(fn) {
  const next = petChain.then(fn);
  petChain = next.catch(() => {});
  return next;
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  const keys = [];
  if (changes.todos) {
    const before = new Set((changes.todos.oldValue || []).filter((t) => t.done).map((t) => t.id));
    for (const t of changes.todos.newValue || []) {
      if (t.done && !before.has(t.id)) keys.push(['todo', `todo:${t.id}`]);
    }
  }
  if (changes.habits) {
    const today = todayStr();
    const before = new Set((changes.habits.oldValue || []).filter((h) => h.days?.includes(today)).map((h) => h.id));
    for (const h of changes.habits.newValue || []) {
      if (h.days?.includes(today) && !before.has(h.id)) keys.push(['habit', `habit:${h.id}:${today}`]);
    }
  }
  if (!keys.length) return;
  petQueue(async () => {
    let levelUp = null;
    for (const [kind, key] of keys) {
      const r = await reward(kind, key);
      if (r?.levelUp) levelUp = r.levelUp;
    }
    if (levelUp) await speak(FEED_LINES.levelUp(levelUp));
  }).catch((err) => console.warn('[Ok87] 호감도 오류:', err));
});

ensurePet().catch(() => {});
initScheduler();
