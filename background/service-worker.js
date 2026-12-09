// 서비스 워커: 메시지 허브, 패널 상태 관리
import { ledgerAction } from './ledger-actions.js';
import { DEFAULT_SETTINGS, FEATURES, POMODORO_WORK_MINUTES, FOCUS_BLOCK_SITES } from '../config/defaults.js';
import { getSettings } from '../config/settings.js';
import { callAI, testKey, summarizePage } from './ai.js';
import { localAnswer } from './local-intents.js';
import { initScheduler, clearSpeech, speak, handleChoice, pastSummary } from './scheduler.js';
import { initNotify, notify } from './notify.js';
import { NOTIFY_LINES } from '../config/fallback-lines.js';
import { startPomodoro, stopPomodoro, allowForSession } from '../modules/pomodoro/service.js';
import { addMemo } from '../modules/memo/store.js';
import { startShot, finishShot, finishPage, keyShot, noteShot } from './memo-shot.js';
import { saveImageFromUrl } from './image-save.js';
import { startTablePick, finishTablePick, tableFromImage } from './table-import.js';
import { createMap, openMap } from '../modules/mindmap/store.js';
import { writerChat, writerAction, writerLocal, writerFocus } from './writer-bridge.js';
import { runAITask } from './ai-tasks.js';
import { convert } from '../modules/exchange/service.js';
import { lookupWord, translate } from '../modules/dictionary/service.js';
import { addReadLater } from '../modules/readlater/store.js';
import { POMODORO_LINES, TIMER_LINES, FEED_LINES } from '../config/fallback-lines.js';
import { startTimer, stopTimer, addTimer } from '../modules/timer/service.js';
import { formatDuration } from '../modules/timer/duration.js';
import { studyAction, saveVocab } from './study-actions.js';
import { deviceAction } from './device-actions.js';
import { initVolume, getVolume, setVolume, setMuted, resetVolume } from '../modules/volume/service.js';
import { matchSite, loadLimits } from '../modules/limiter/store.js';
import { getWeather, searchCity, setManualLocation, getLocation, setBrowserLocation, forecastFor, getKmaKey } from '../modules/weather/service.js';
import { testKmaKey } from '../modules/weather/kma.js';
import { ensurePet, reward, petOnce, dropSnack, eatSnack, chatAffection } from '../modules/pet/store.js';
import { RUDE_REPLY } from '../modules/pet/kindness.js';
import { addHabit } from '../modules/habits/store.js';
import { todayStr, addDays } from '../modules/date-utils.js';
import { addClip } from '../modules/clipboard/store.js';
import { addHighlight, removeHighlight, highlightsToMemo } from '../modules/highlights/store.js';
import { addColor } from '../modules/color/store.js';
import { todayReport, reportLine } from '../modules/report/report.js';
import { mailMessage } from './mail.js';
import { initPatterns, notePatternUse, notePatternMsg, patternForAI, patternSpeech, patternChoice } from './patterns.js';
import { activeTab } from '../modules/ui.js';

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
    chrome.contextMenus.create({ id: 'ok87-img', title: 'Ok87 그림 저장 (PNG·JPG로 받기)', contexts: ['image'] });
    chrome.contextMenus.create({ id: 'ok87-table', title: 'Ok87 표 가져오기', contexts: ['page', 'image'] });
  });
}
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === 'ok87-img') {
    const r = await saveImageFromUrl({ srcUrl: info.srcUrl, pageUrl: tab?.url || info.pageUrl || '', title: tab?.title || '' });
    await speak(r.ok ? '그림을 메모에 기록했습니다. 메모 카드에서 PNG·JPG로 받을 수 있습니다.' : r.reason);
    return;
  }
  if (info.menuItemId === 'ok87-table') {
    const r = await startTablePick({ tab });
    if (!r.ok) await speak(r.reason);
    return;
  }
  if (info.menuItemId === 'ok87-shot') {
    const r = await startShot({ tab });
    if (!r.ok) await speak(r.reason);
    return;
  }
  if (info.menuItemId === 'ok87-later') {
    const url = info.linkUrl || info.pageUrl;
    const ok = await addReadLater(url, info.linkUrl ? info.selectionText || url : tab?.title);
    await speak(ok ? '나중에 읽기에 기록했습니다.' : '이 페이지는 처리할 수 없습니다.');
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
  await speak('메모에 기록했습니다.');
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
  // 처리 중 오류가 나도 보낸 쪽이 기다리다 멈추지 않게 항상 답한다
  handleMessage(msg, sender).then(sendResponse, (err) => {
    console.warn('[Ok87] 메시지 처리 오류:', msg?.type, err);
    sendResponse({ ok: false, reason: '처리 오류. 다시 시도하십시오.', reply: '처리 오류. 다시 시도하십시오.' });
  });
  return true; // 비동기 응답
});

async function handleMessage(msg, sender) {
  if (String(msg?.type).startsWith('MAIL_')) return mailMessage(msg); // 메일 묶음·Gmail 정리 (background/mail.js)
  notePatternMsg(msg.type); // 사용 패턴: 페이지 버튼 등으로 쓴 기능도 센다
  switch (msg.type) {
    case 'PATTERN_USE':
      await notePatternUse(msg.ids);
      return { ok: true };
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
    // 마인드맵 가지에 스크린샷: 고른 탭으로 가서 찍고, 끝나면 마인드맵 탭으로 돌아온다
    case 'MAP_SHOT_START': {
      const tab = await chrome.tabs.get(Number(msg.tabId)).catch(() => null);
      if (!tab) return { ok: false, reason: '대상 탭이 닫혔습니다.' };
      await chrome.tabs.update(tab.id, { active: true });
      await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
      return startShot({ tab, toMap: { map: String(msg.map || ''), node: String(msg.node || ''), back: Number(msg.back) || 0 } });
    }
    // 웹페이지 표 가져오기 (진짜 표는 그대로, 그림 표는 AI)
    case 'TABLE_PICK_START':
      return startTablePick({ folder: msg.folder });
    case 'TABLE_PICK':
      return finishTablePick(msg, sender);
    case 'TABLE_FROM_IMAGE': {
      // 메모에 저장한 그림 → 표 (패널에서 동의를 받은 뒤에만 옴)
      const settings = await getSettings();
      if (!settings.consent?.tableImage) return { ok: false, reason: '동의가 필요합니다.' };
      if (!msg.b64) return { ok: false, reason: '그림이 감지되지 않았습니다.' };
      return aiThinking(() => tableFromImage(settings.apiKey, { mime: String(msg.mime || 'image/jpeg'), b64: String(msg.b64) },
        { url: String(msg.url || ''), title: String(msg.title || ''), folder: String(msg.folder || '') }));
    }
    case 'IMAGE_SAVE_URL':
      return saveImageFromUrl({ srcUrl: String(msg.url || ''), pageUrl: String(msg.pageUrl || ''), title: String(msg.title || '') });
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
      if (!text) return { ok: false, reply: '저장할 글이 없습니다.' };
      await addMemo({ text, url: sender.tab?.url || '', title: sender.tab?.title || '' });
      return { ok: true, reply: '메모에 기록했습니다.' };
    }
    case 'FAB_LATER': {
      const ok = await addReadLater(sender.tab?.url, sender.tab?.title);
      return { ok, reply: ok ? '나중에 읽기에 기록했습니다.' : '이 페이지는 처리할 수 없습니다.' };
    }
    // 웹페이지 도구 (content/pagetools.js, fab.js): 클립보드 기록 · 형광펜 · 색 추출
    case 'CLIP_ADD':
      return { ok: await addClip({ text: msg.text, url: sender.tab?.url || '', title: sender.tab?.title || '' }) };
    case 'HL_ADD':
      return { ok: Boolean(await addHighlight(sender.tab?.url || '', sender.tab?.title || '', msg.item)) };
    case 'HL_REMOVE':
      await removeHighlight(sender.tab?.url || '', String(msg.id || ''));
      return { ok: true };
    case 'HL_TO_MEMO':
      return { ok: Boolean(await highlightsToMemo(sender.tab?.url || '')) };
    case 'COLOR_SAVE':
      return { ok: await addColor(msg.hex) };
    case 'CHAT': {
      // 대화 친절도 → 호감도 (AI 안 씀). 욕설이면 크게 깎이고 AI에 보내지 않는다
      const ka = await chatAffection(String(msg.text || '')).catch(() => null);
      if (ka?.rude) return { ok: true, local: true, data: { intent: 'chat', reply: RUDE_REPLY, todos: [], schedules: [], limits: [], actions: [] } };
      // 긴 글 탭을 보고 있을 때 "이거 보완해 줘" → 그 글을 고쳐서 글 화면에 바뀐 곳을 보여 준다
      const wr = await writerChat(String(msg.text || ''));
      if (wr) return wr;
      // "습관 추가 물 마시기" → 바로 추가 (틀리면 ✕로 지우기)
      const hm = /^습관\s*(?:추가|등록|넣어)\s*[:：]?\s*(.+)$|^(.+?)\s*습관\s*(?:추가|넣어|등록)(?:해\s*줘?|줘)?$/.exec(String(msg.text || '').trim());
      if (hm) {
        const h = await addHabit(hm[1] || hm[2]);
        return { ok: true, local: true, data: { intent: 'habits', todos: [], schedules: [], limits: [], actions: [],
          reply: h ? `습관 "${h.text}" 등록했습니다. 매일 체크하시면 연속 기록이 쌓입니다. 잘못 들어갔으면 ✕로 지우십시오.` : '이미 있는 습관이거나 한도 초과입니다.' } };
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
      if (local) return { ok: true, data: await runLocalActions(local), local: true };
      // 2) 나머지만 AI에게
      const { condition } = await chrome.storage.local.get('condition');
      const patterns = await patternForAI().catch(() => ''); // 사용 패턴 요약 몇 줄 (꺼져 있거나 아직 모자라면 '')
      return aiThinking(() => callAI({ apiKey: settings.apiKey, userText: msg.text, ...ctx, condition, patterns }));
    }
    case 'GET_WEATHER':
      return { ok: true, weather: await getWeather({ force: Boolean(msg.force) }) };
    case 'KMA_STATUS': {
      // 설정 화면: 기상청 키가 어디서 왔는지 + 마지막 연결 결과
      const { from } = await getKmaKey();
      const { kmaStatus } = await chrome.storage.local.get('kmaStatus');
      return { ok: true, from, status: kmaStatus || null };
    }
    case 'TEST_KMA_KEY':
      try {
        await testKmaKey(String(msg.key || ''));
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err.message };
      }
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
      if (String(msg.action || '').startsWith('pattern:')) return { ok: true, ...(await patternChoice(String(msg.action))) };
      if (String(msg.action || '').startsWith('ledger:')) return { ok: true, ...(await ledgerAction(String(msg.action))) };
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
      if (!settings.consent?.pageText) return { ok: false, reply: '동의가 필요합니다.', reason: '동의 안 함' };
      const tab = await activeTab();
      if (!tab?.id || !/^https?:/.test(tab.url || '')) {
        return { ok: false, reply: '이 페이지는 읽을 수 없습니다. 일반 웹페이지에서 실행하십시오.', reason: '지원하지 않는 페이지' };
      }
      let page;
      try {
        page = await chrome.tabs.sendMessage(tab.id, { type: 'GET_PAGE_TEXT' });
      } catch {
        return { ok: false, reply: '페이지 연결 실패. 새로고침(F5) 후 다시 시도하십시오.', reason: '페이지와 연결 안 됨' };
      }
      const res = await aiThinking(() => summarizePage(settings.apiKey, { title: tab.title, url: tab.url, text: page?.text || '' }));
      return { ...res, page: { title: tab.title || '', url: tab.url, icon: /^https:/.test(tab.favIconUrl || '') ? tab.favIconUrl : '' } };
    }
    case 'WRITER_FOCUS':
      return writerFocus(msg);
    case 'WRITER_AI':
    case 'WRITER_BAREUN':
      return aiThinking(() => writerAction(msg));
    case 'AI_TASK': {
      // 탭·북마크 분류: 동의가 있을 때만 AI로 보낸다
      const settings = await getSettings();
      const need = msg.task === 'bookmarkFolders' ? 'bookmarks' : 'tabs';
      if (!settings.consent?.[need]) return { ok: false, reason: '동의가 필요합니다.' };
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
    case 'TEST_NOTIFY': {
      // 설정 페이지의 "알림 테스트" 버튼 (설정이 꺼져 있어도 보낸다)
      const level = await chrome.notifications.getPermissionLevel().catch(() => 'granted');
      await notify('test', NOTIFY_LINES.test.title, NOTIFY_LINES.test.message);
      return { ok: level === 'granted', level };
    }
    case 'TEST_SPEECH':
      // 설정 페이지의 "말 걸기 테스트" 버튼
      await speak('[알림] 테스트입니다. 이런 식으로 먼저 보고합니다.');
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
        reply = FEED_LINES.fedLine(r.level?.index);
        if (r.levelUp) reply += `\n${FEED_LINES.levelUp(r.levelUp)}`;
      }
      return { ok: true, ...r, reply };
    }
    default:
      return { ok: false, error: '알 수 없는 메시지' };
  }
}

// 코드로 바로 답한 말(local-intents)에 붙은 동작을 실제로 한다. 데이터를 바꾸는 일은 여기서만 (local-intents는 말만 정한다)
async function runLocalActions(local) {
  const has = (a) => local.actions.includes(a);
  const arg = (prefix) => { const a = local.actions.find((x) => x.startsWith(prefix)); return a == null ? null : a.slice(prefix.length); };
  const setAsk = arg('ask:set:');
  if (setAsk != null) await chrome.storage.local.set({ pendingAsk: { seconds: Number(setAsk), at: Date.now() } });
  if (has('timer:start')) {
    const sec = Number(arg('sec:')) || 60;
    const label = arg('label:') || '';
    const real = await startTimer(sec, label);
    local.reply = TIMER_LINES.started(label, formatDuration(real));
  }
  // 공부 기능 (단어장·퀴즈·D-day·공부 기록)
  const studyAct = local.actions.find((a) => /^(quiz|vocab|dday|study|vol|theme|pagedark|bluelight|dragfree|set):/.test(a));
  if (studyAct) {
    const r = /^(vol|theme|pagedark|bluelight|dragfree|set):/.test(studyAct) ? await deviceAction(studyAct) : await studyAction(studyAct);
    if (r?.reply != null) local.reply = r.reply;
    if (r?.choices) local.choices = r.choices;
    if (r?.open) local.intent = r.open;
  }
  // 가계부 (물어보기 · 기록 · 이번 달 합계)
  const ledgerAct = local.actions.find((a) => a.startsWith('ledger:'));
  if (ledgerAct) {
    const r = await ledgerAction(ledgerAct);
    local.reply = r.reply;
    if (r.choices) local.choices = r.choices;
    if (r.open) local.intent = r.open;
  }
  if (has('timer:stop')) local.reply = (await stopTimer()) ? TIMER_LINES.stopped : TIMER_LINES.none;
  // 데이터를 바꾸는 동작은 여기서 (local-intents는 말만 정한다)
  if (has('pomodoro:start')) {
    const task = arg('task:') || '';
    const min = Number(arg('min:')) || POMODORO_WORK_MINUTES;
    await startPomodoro(task, min);
    local.reply = POMODORO_LINES.started(task, min);
  }
  if (has('pomodoro:stop')) await stopPomodoro();
  const allowAct = arg('focus:allow:');
  if (allowAct != null) local.reply = await allowSite(allowAct);
  if (has('pet:feed')) {
    // 화면 아무 데나 간식을 놓는다 (시메지가 배고플 때 먹으러 감)
    local.reply = FEED_LINES.dropReply(await dropSnack());
  }
  if (has('memo:shot')) {
    const r = await startShot();
    local.reply = r.ok ? '페이지에서 드래그로 영역을 지정하거나, 위 막대에서 화면 전체 · 페이지 전체를 고르십시오.' : r.reason;
  }
  if (has('reader:toggle')) local.reply = await toggleReader();
  if (has('table:pick')) {
    const r = await startTablePick();
    local.reply = r.ok ? '가져올 표를 선택하십시오. 그림으로 된 표는 AI가 칸 단위로 읽습니다.' : r.reason;
  }
  await writerLocal(local);
  const mapAct = arg('mindmap:new:');
  if (mapAct != null) {
    const m = await createMap(mapAct);
    if (m) { await openMap(m.id); local.reply = `"${m.title}" 마인드맵을 새 탭에 열었습니다.`; } else local.reply = '마인드맵 한도 초과. 안 쓰는 것을 지우십시오.';
  }
  if (has('hl:memo')) {
    const tab = await activeTab();
    const m = tab?.url && await highlightsToMemo(tab.url);
    local.reply = m ? '이 페이지 형광펜을 메모 하나로 정리했습니다.' : '이 페이지에는 칠한 문장이 없습니다. 아래에서 다른 페이지 것도 모을 수 있습니다.';
    if (!m) local.intent = 'highlights';
  }
  if (has('report:today')) local.reply = reportLine(await todayReport());
  if (has('pattern:line')) local.reply = await patternSpeech();
  if (has('readlater:current')) {
    const tab = await activeTab();
    const ok = tab && await addReadLater(tab.url, tab.title);
    local.reply = ok ? `"${(tab.title || tab.url).slice(0, 40)}"을(를) 나중에 읽기에 기록했습니다.` : '이 페이지는 처리할 수 없습니다. 일반 웹페이지에서 실행하십시오.';
  }
  return local;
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
    const newly = [];
    for (const t of changes.todos.newValue || []) {
      if (t.done && !before.has(t.id)) { keys.push(['todo', `todo:${t.id}`]); newly.push(t.text); }
    }
    if (newly.length) logDone(newly).catch(() => {});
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

// 오늘의 리포트용: 그날 끝낸 할 일 (날짜가 지난 할 일을 오늘 끝내도 오늘로 센다). 14일만 보관
async function logDone(texts) {
  const { doneLog = {} } = await chrome.storage.local.get('doneLog');
  const today = todayStr();
  doneLog[today] = [...new Set([...(doneLog[today] || []), ...texts.map((t) => String(t).slice(0, 100))])].slice(-200);
  const cut = addDays(today, -14);
  for (const d of Object.keys(doneLog)) if (d < cut) delete doneLog[d];
  await chrome.storage.local.set({ doneLog });
}

ensurePet().catch(() => {});
initScheduler();
// 크롬 알림 버튼: 'timer:<초>:<이름>' 한 번 더, 'focus:<할 일>' 집중 개시
initNotify(async (action) => {
  const [kind, a1 = '', a2 = ''] = action.split(':');
  if (kind === 'timer') {
    const label = decodeURIComponent(a2);
    const sec = await startTimer(Number(a1), label);
    await speak(TIMER_LINES.started(label, formatDuration(sec)));
  } else if (kind === 'focus') {
    const task = decodeURIComponent(a1);
    await startPomodoro(task);
    await speak(POMODORO_LINES.started(task, POMODORO_WORK_MINUTES));
  }
});
initPatterns(); // 사용 패턴 기록 (같은 1분 알람)
initVolume(); // 닫힌 탭의 볼륨 기록 지우기

// 읽기 모드 켜고 끄기 (지금 보고 있는 탭)
async function toggleReader() {
  const tab = await activeTab();
  if (!tab?.id || !/^https?:/.test(tab.url || '')) return '여기서는 읽기 모드를 켤 수 없습니다. 일반 웹페이지에서 실행하십시오.';
  try {
    const r = await chrome.tabs.sendMessage(tab.id, { type: 'PT_READER' });
    return r?.reply || '읽기 모드 실행 실패.';
  } catch {
    return '페이지 연결 실패. 새로고침(F5) 후 다시 시도하십시오.';
  }
}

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
    const tab = await activeTab();
    try { host = new URL(tab?.url || '').hostname.replace(/^www\./, ''); } catch { host = ''; }
    if (!host) return '대상 사이트를 특정할 수 없습니다. 사이트 이름(예: 유튜브)을 함께 말씀하십시오.';
  }
  const site = FOCUS_BLOCK_SITES.find((s) => s === host || matchSite(host, s));
  if (!site) return `${host}는 집중 시간 차단 대상이 아닙니다. 그대로 쓰셔도 됩니다.`;
  const r = await allowForSession(site);
  if (r === 'notFocusing') return '현재 집중 시간이 아니므로 차단되어 있지 않습니다.';
  if (r === 'already') return `${site}는 이번 집중 동안 이미 허용되어 있습니다.`;
  if (target === 'music') return `확인. 이번 집중 동안만 ${site}를 허용합니다. 종료 후 다시 차단됩니다. …음악은 집중에 도움이 됩니다.`;
  return `확인. 이번 집중 동안만 ${site}를 허용합니다. 종료 후 다시 차단됩니다.`;
}
