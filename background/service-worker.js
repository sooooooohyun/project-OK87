// 서비스 워커: 메시지 허브, 패널 상태 관리
import { DEFAULT_SETTINGS, FEATURES } from '../config/defaults.js';
import { getSettings } from '../config/settings.js';
import { callAI, testKey } from './ai.js';
import { localAnswer } from './local-intents.js';
import { initScheduler, clearSpeech, speak, handleChoice, pastSummary } from './scheduler.js';
import { summarizePage } from './ai.js';
import { startPomodoro, stopPomodoro, allowForSession } from '../modules/pomodoro/service.js';
import { addMemo } from '../modules/memo/store.js';
import { startShot, finishShot, finishPage, keyShot, noteShot } from './memo-shot.js';
import { forecastFor } from '../modules/weather/service.js';
import { runAITask } from './ai-tasks.js';
import { convert } from '../modules/exchange/service.js';
import { lookupWord, translate } from '../modules/dictionary/service.js';
import { addReadLater } from '../modules/readlater/store.js';
import { POMODORO_LINES, TIMER_LINES } from '../config/fallback-lines.js';
import { startTimer, stopTimer, addTimer } from '../modules/timer/service.js';
import { formatDuration } from '../modules/timer/duration.js';
import { studyAction, saveVocab } from './study-actions.js';
import { deviceAction } from './device-actions.js';
import { initVolume, getVolume, setVolume, setMuted, resetVolume } from '../modules/volume/service.js';
import { POMODORO_WORK_MINUTES, FOCUS_BLOCK_SITES } from '../config/defaults.js';
import { matchSite } from '../modules/limiter/store.js';
import { getWeather, searchCity, setManualLocation, getLocation, setBrowserLocation } from '../modules/weather/service.js';
import { loadLimits } from '../modules/limiter/store.js';
import { ensurePet, reward, petOnce, dropSnack, eatSnack } from '../modules/pet/store.js';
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
    chrome.contextMenus.create({ id: 'ok87-vocab', title: 'Ok87 단어장에 저장', contexts: ['selection'] });
    chrome.contextMenus.create({ id: 'ok87-later', title: 'Ok87 나중에 읽기', contexts: ['page', 'link'] });
    chrome.contextMenus.create({ id: 'ok87-shot', title: 'Ok87 스크린샷 메모', contexts: ['page', 'image'] });
  });
}
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === 'ok87-shot') {
    const r = await startShot({ tab });
    if (!r.ok) await speak(r.reason);
    return;
  }
  if (info.menuItemId === 'ok87-later') {
    const url = info.linkUrl || info.pageUrl;
    const ok = await addReadLater(url, info.linkUrl ? info.selectionText || url : tab?.title);
    await speak(ok ? '나중에 읽기에 넣었어요!' : '이 페이지는 넣을 수 없어요.');
    return;
  }
  if (info.menuItemId === 'ok87-vocab' && info.selectionText) {
    await speak((await saveVocab(info.selectionText.trim().slice(0, 40))).reply);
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

// 값이 바뀔 때만 저장 (저장하면 열린 모든 탭이 깨어나므로. 패널은 서비스 워커가 잠들 때마다 다시 연결한다)
async function setPanelOpen(open) {
  const { panelOpen } = await chrome.storage.local.get('panelOpen');
  if (Boolean(panelOpen) !== open) await chrome.storage.local.set({ panelOpen: open });
}

// 사이드패널 열림/닫힘 감지 (패널이 포트를 연결함)
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'sidepanel') return;
  setPanelOpen(true);
  port.onDisconnect.addListener(() => setPanelOpen(false));
});

// 메시지 허브: { type, ... }
// AI에게 물어보는 동안 패널 말풍선을 '생각 말풍선'으로 (코드로 바로 답할 땐 안 씀)
async function aiThinking(fn) {
  const area = chrome.storage.session || chrome.storage.local;
  await area.set({ aiThinking: Date.now() }).catch(() => {});
  try { return await fn(); } finally { await area.remove('aiThinking').catch(() => {}); }
}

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
    // 스크린샷 메모 (패널 버튼 → 페이지에서 영역 고르기 → 저장 → 한 줄 메모)
    case 'MEMO_SHOT_START':
      return startShot({ folder: msg.folder, attachTo: msg.attachTo });
    case 'MEMO_SHOT_AREA':
      return finishShot(msg, sender);
    case 'MEMO_SHOT_PAGE':
      return finishPage(sender);
    case 'MEMO_SHOT_KEY':
      return keyShot(msg);
    case 'MEMO_SHOT_NOTE':
      return noteShot(msg);
    // 페이지 위 동그라미 버튼의 빠른 기능 (지금 보고 있는 탭 기준)
    case 'FAB_SHOT':
      return startShot({ tab: sender.tab });
    case 'FAB_MEMO': {
      const text = String(msg.text || '').trim().slice(0, 5000);
      if (!text) return { ok: false, reply: '저장할 글이 없어요.' };
      await addMemo({ text, url: sender.tab?.url || '', title: sender.tab?.title || '' });
      return { ok: true, reply: '메모에 저장했어요!' };
    }
    case 'FAB_LATER': {
      const ok = await addReadLater(sender.tab?.url, sender.tab?.title);
      return { ok, reply: ok ? '나중에 읽기에 넣었어요!' : '이 페이지는 넣을 수 없어요.' };
    }
    case 'CHAT': {
      // "습관 추가 물 마시기" → 바로 추가 (틀리면 ✕로 지우기)
      const hm = /^습관\s*(?:추가|등록|넣어)\s*[:：]?\s*(.+)$|^(.+?)\s*습관\s*(?:추가|넣어|등록)(?:해\s*줘?|줘)?$/.exec(String(msg.text || '').trim());
      if (hm) {
        const h = await addHabit(hm[1] || hm[2]);
        return { ok: true, local: true, data: { intent: 'habits', todos: [], schedules: [], limits: [], actions: [],
          reply: h ? `습관에 "${h.text}" 넣었어요! 매일 체크하면가 쌓여요. 틀렸으면 ✕로 지워 주세요.` : '이미 있는 습관이거나 더 넣을 수 없어요.' } };
      }
      const settings = await getSettings();
      const activeModules = FEATURES; // AI는 모든 기능을 쓸 수 있다 (패널 카드 고정과 상관없음)
      const { todos, schedules, weather, pomodoro, pendingAsk } = await chrome.storage.local.get(['todos', 'schedules', 'weather', 'pomodoro', 'pendingAsk']);
      const ctx = {
        activeModules,
        todos: Array.isArray(todos) ? todos : [],
        schedules: Array.isArray(schedules) ? schedules : [],
        limits: await loadLimits(),
        weather: weather || null
      };
      // 1) 기본 질문은 코드로 바로 답한다 (AI 사용 안 함, 키 없어도 됨)
      const focusing = pomodoro?.phase === 'work' && pomodoro.endsAt > Date.now();
      const local = await localAnswer(msg.text, { ...ctx, hasKey: Boolean(settings.apiKey), focusing, pendingAsk: pendingAsk || null });
      // 되묻기 기억은 다음 한 마디까지만 (답했든 딴말했든 지운다)
      if (pendingAsk) await chrome.storage.local.remove('pendingAsk');
      if (local) {
        const setAsk = local.actions.find((a) => a.startsWith('ask:set:'));
        if (setAsk) await chrome.storage.local.set({ pendingAsk: { seconds: Number(setAsk.slice(8)), at: Date.now() } });
        if (local.actions.includes('timer:start')) {
          const sec = Number((local.actions.find((a) => a.startsWith('sec:')) || '').slice(4)) || 60;
          const label = (local.actions.find((a) => a.startsWith('label:')) || '').slice(6);
          const real = await startTimer(sec, label);
          local.reply = TIMER_LINES.started(label, formatDuration(real));
        }
        // 공부 기능 (단어장·퀴즈·D-day·공부 기록)
        const studyAct = local.actions.find((a) => /^(quiz|vocab|dday|study|vol|theme|pagedark|set):/.test(a));
        if (studyAct) {
          const r = /^(vol|theme|pagedark|set):/.test(studyAct) ? await deviceAction(studyAct) : await studyAction(studyAct);
          if (r?.reply != null) local.reply = r.reply;
          if (r?.choices) local.choices = r.choices;
          if (r?.open) local.intent = r.open;
        }
        if (local.actions.includes('timer:stop')) local.reply = (await stopTimer()) ? TIMER_LINES.stopped : TIMER_LINES.none;
        // 데이터를 바꾸는 동작은 여기서 (local-intents는 말만 정한다)
        if (local.actions.includes('pomodoro:start')) {
          const task = (local.actions.find((a) => a.startsWith('task:')) || '').slice(5);
          const min = Number((local.actions.find((a) => a.startsWith('min:')) || '').slice(4)) || POMODORO_WORK_MINUTES;
          await startPomodoro(task, min);
          local.reply = POMODORO_LINES.started(task, min);
        }
        if (local.actions.includes('pomodoro:stop')) await stopPomodoro();
        const allowAct = local.actions.find((a) => a.startsWith('focus:allow:'));
        if (allowAct) local.reply = await allowSite(allowAct.slice(12));
        if (local.actions.includes('pet:feed')) {
          // 화면 아무 데나 간식을 놓는다 (시메지가 배고플 때 먹으러 감)
          local.reply = FEED_LINES.dropReply(await dropSnack());
        }
        if (local.actions.includes('memo:shot')) {
          const r = await startShot();
          local.reply = r.ok ? '페이지에서 드래그로 고르거나, 위 막대에서 화면 전체 · 페이지 전체를 골라 주세요!' : r.reason;
        }
        if (local.actions.includes('readlater:current')) {
          const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
          const ok = tab && await addReadLater(tab.url, tab.title);
          local.reply = ok ? `"${(tab.title || tab.url).slice(0, 40)}"을(를) 나중에 읽기에 넣었어요!` : '이 페이지는 넣을 수 없어요. 일반 웹페이지에서 해 주세요.';
        }
        return { ok: true, data: local, local: true };
      }
      // 2) 나머지만 AI에게
      const { condition } = await chrome.storage.local.get('condition');
      return aiThinking(() => callAI({ apiKey: settings.apiKey, userText: msg.text, ...ctx, condition }));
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
    case 'SET_LOCATION_COORDS': {
      // 설정 페이지에서 "내 컴퓨터 위치 쓰기"
      const location = await setBrowserLocation(msg.latitude, msg.longitude);
      if (!location) return { ok: false };
      await getWeather({ force: true });
      return { ok: true, location };
    }
    case 'OPEN_LOCATION_SETTINGS':
      await chrome.tabs.create({ url: chrome.runtime.getURL('options/options.html#location') });
      return { ok: true };
    case 'PAST_SUMMARY':
      return { ok: true, past: await pastSummary() };
    case 'CHOICE':
      return { ok: true, ...(await handleChoice(String(msg.action || ''))) };
    case 'POMODORO_START':
      await startPomodoro(msg.task || '', msg.minutes);
      return { ok: true };
    case 'VOLUME_HELLO':
      // 페이지(프레임)가 새로 열림 → 이 탭에 정해 둔 볼륨
      return { pct: sender?.tab?.id != null ? await getVolume(sender.tab.id) : 100 };
    case 'VOLUME_SET':
      return { ok: true, pct: await setVolume(Number(msg.tabId), msg.pct) };
    case 'VOLUME_MUTE':
      await setMuted(Number(msg.tabId), msg.muted);
      return { ok: true };
    case 'VOLUME_RESET':
      await resetVolume(Number(msg.tabId));
      return { ok: true };
    case 'VOCAB_ADD':
      return { ok: true, ...(await saveVocab(msg.w, msg.ko)) };
    case 'TIMER_START': {
      const sec = await startTimer(Number(msg.seconds) || 60, msg.label || '');
      return { ok: true, reply: TIMER_LINES.started(msg.label || '', formatDuration(sec)) };
    }
    case 'TIMER_STOP':
      await stopTimer();
      return { ok: true };
    case 'TIMER_ADD':
      await addTimer(Number(msg.seconds) || 60);
      return { ok: true };
    case 'FOCUS_ALLOW':
      // 집중 차단 화면의 "필요해요" 버튼 (그 페이지 주소)
      return { ok: true, reply: await allowSite(String(msg.host || '')) };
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
      const res = await aiThinking(() => summarizePage(settings.apiKey, { title: tab.title, url: tab.url, text: page?.text || '' }));
      return { ...res, page: { title: tab.title || '', url: tab.url, icon: /^https:/.test(tab.favIconUrl || '') ? tab.favIconUrl : '' } };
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
      return { ...r, ok: true, text: `${r.word} ${r.phonetic}\n${lines.join('\n')}${r.ko ? `\n→ ${r.ko}` : ''}` };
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
    case 'SNACK_DROP': {
      // 간식 사서 놓기. x, y = 화면 비율 위치 (없으면 아무 데나)
      const r = await dropSnack(msg.x, msg.y);
      return { ok: true, ...r, reply: FEED_LINES.dropReply(r) };
    }
    case 'SNACK_EAT': {
      // 시메지가 간식에 닿음 (배고플 때만 먹음)
      const r = await eatSnack(String(msg.id || ''));
      let reply = '';
      if (r.result === 'ate') {
        reply = FEED_LINES.fed[Math.floor(Math.random() * FEED_LINES.fed.length)];
        if (r.levelUp) reply += `\n${FEED_LINES.levelUp(r.levelUp)}`;
      }
      return { ok: true, ...r, reply };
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
initVolume(); // 닫힌 탭의 볼륨 기록 지우기

// 이번 집중 동안만 사이트 열기. target: 차단 목록 주소, 페이지 주소(host), 또는 'current'(지금 보는 탭)
async function allowSite(target) {
  let host = target;
  if (target === 'music') {
    // 막히는 사이트 중 소리가 나던 탭 → 아무 막힌 탭 → 유튜브 순서로 고른다
    const tabs = await chrome.tabs.query({});
    const hostOfTab = (tb) => { try { return new URL(tb.url || '').hostname.replace(/^www\./, ''); } catch { return ''; } };
    const blocked = tabs.filter((tb) => FOCUS_BLOCK_SITES.some((s) => matchSite(hostOfTab(tb), s)));
    const pick = blocked.find((tb) => tb.audible) || blocked.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0];
    host = pick ? hostOfTab(pick) : 'youtube.com';
  }
  if (target === 'current') {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    try { host = new URL(tab?.url || '').hostname.replace(/^www\./, ''); } catch { host = ''; }
    if (!host) return '어느 사이트인지 모르겠어요. 사이트 이름(예: 유튜브)을 같이 말해 주세요.';
  }
  const site = FOCUS_BLOCK_SITES.find((s) => s === host || matchSite(host, s));
  if (!site) return `${host}는 원래 집중 시간에 안 막혀요. 그냥 쓰면 돼요!`;
  const r = await allowForSession(site);
  if (r === 'notFocusing') return '지금은 집중 시간이 아니라서 막혀 있지 않아요.';
  if (r === 'already') return `${site}는 이미 이번 집중 동안 열어 뒀어요.`;
  if (target === 'music') return `좋아요, 노래 들으면서 해요! 이번 집중 동안만 ${site}를 열어 둘게요. 끝나면 다시 막혀요.`;
  return `알겠어요! 이번 집중 동안만 ${site}를 열어 둘게요. 끝나면 다시 막혀요.`;
}
