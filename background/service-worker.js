// 서비스 워커: 메시지 허브, 패널 상태 관리
import { ledgerAction } from './ledger-actions.js';
import { DEFAULT_SETTINGS, FEATURES, POMODORO_WORK_MINUTES, FOCUS_BLOCK_SITES, TALK_HISTORY_LINES, TALK_HISTORY_CHARS } from '../config/defaults.js';
import { getSettings } from '../config/settings.js';
import { callAI, callTalk, testKey, summarizePage } from './ai.js';
import { localAnswer } from './local-intents.js';
import { fixKeyboard } from './keyboard-typo.js';
import { followUp, noteTurn, lastChoice } from './followup.js';
import { classifyIntent, decide, LABEL_KO } from './intent-model/intent-model.js';
import { rescue } from './intent-model/rescue.js';
import { initScheduler, clearSpeech, speak, handleChoice, pastSummary } from './scheduler.js';
import { initNotify, notify } from './notify.js';
import { NOTIFY_LINES } from '../config/fallback-lines.js';
import { startPomodoro, stopPomodoro, allowForSession } from '../modules/pomodoro/service.js';
import { addMemo } from '../modules/memo/store.js';
import { startShot, finishShot, finishPage, finishBox, keyShot, noteShot } from './memo-shot.js';
import { saveImageFromUrl } from './image-save.js';
import { startTablePick, finishTablePick, tableFromImage, createBlankTableMemo, createNamedTableMemo, createVerticalTableMemo } from './table-import.js';
import { createMap, openMap, loadMaps, loadMap, inboxImage } from '../modules/mindmap/store.js';
import { writerChat, writerAction, writerLocal, writerFocus } from './writer-bridge.js';
import { runAITask } from './ai-tasks.js';
import { readAloud, ttsMessage } from './read-aloud.js';
import { tarotAI } from './tarot-ai.js';
import { geminiCalls } from './providers/gemini.js';
import { songAskIntent, songChat, enrichSong, testGeniusKey, rememberSong, findSong, findSongByHint, songReply } from './song-find.js';
import { convert } from '../modules/exchange/service.js';
import { lookupWord, translate } from '../modules/dictionary/service.js';
import { addReadLater } from '../modules/readlater/store.js';
import { POMODORO_LINES, TIMER_LINES, FEED_LINES } from '../config/fallback-lines.js';
import { startTimer, stopTimer, addTimer } from '../modules/timer/service.js';
import { formatDuration } from '../modules/timer/duration.js';
import { studyAction, saveVocab } from './study-actions.js';
import { deviceAction } from './device-actions.js';
import { downloadFind } from './download-actions.js';
import { draftPlan, planChoice } from './focus-plan.js';
import { ytGateAction } from './yt-gate.js';
import { limitAction } from './limit-off.js';
import { todoAction } from './todo-actions.js';
import { namedDateAction, initNamedDates } from './named-dates.js';
import { repeatAlarmAction, initRepeatAlarms } from './repeat-alarm.js';
import { siteOpenAction, initSiteOpen, loadUserSites } from './site-open.js';
import { activeAction, pomoChoice } from './active-off.js';
import { watchDraft, watchChoice, initWatch } from './watch.js';
import { initVolume, getVolume, setVolume, setMuted, resetVolume } from '../modules/volume/service.js';
import { matchSite, loadLimits } from '../modules/limiter/store.js';
import { getWeather, searchCity, setManualLocation, getLocation, setBrowserLocation, forecastFor, getKmaKey } from '../modules/weather/service.js';
import { testKmaKey } from '../modules/weather/kma.js';
import { ensurePet, reward, petOnce, dropSnack, eatSnack, chatAffection } from '../modules/pet/store.js';
import { RUDE_REPLY } from '../modules/pet/kindness.js';
import { addHabit } from '../modules/habits/store.js';
import { todayStr, addDays, formatKo } from '../modules/date-utils.js';
import { addClip } from '../modules/clipboard/store.js';
import { addHighlight, removeHighlight, highlightsToMemo } from '../modules/highlights/store.js';
import { addColor } from '../modules/color/store.js';
import { todayReport, reportLine } from '../modules/report/report.js';
import { mailMessage } from './mail.js';
import { syncMessage } from './sync.js';
import { initPatterns, notePatternUse, notePatternMsg, patternForAI, patternSpeech, patternChoice } from './patterns.js';
import { activeTab } from '../modules/ui.js';
import { initCleanup } from './cleanup.js';
import { initTabLog, recentTabs, tabLogChoice, closeAsk } from './tab-log.js';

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
    chrome.contextMenus.create({ id: 'ok87-read', title: 'Ok87로 소리 내어 읽기', contexts: ['selection', 'page'] });
    chrome.contextMenus.create({ id: 'ok87-later', title: 'Ok87 나중에 읽기', contexts: ['page', 'link'] });
    chrome.contextMenus.create({ id: 'ok87-shot', title: 'Ok87 스크린샷 메모', contexts: ['page', 'image'] });
    chrome.contextMenus.create({ id: 'ok87-img', title: 'Ok87 그림 저장 (PNG·JPG로 받기)', contexts: ['image'] });
    chrome.contextMenus.create({ id: 'ok87-table', title: 'Ok87 표 가져오기', contexts: ['page', 'image'] });
  });
}
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === 'ok87-read') {
    const r = await readAloud('start', tab);
    if (!r?.ok) await speak(r?.reply || '읽기를 시작하지 못했습니다.');
    return;
  }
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

// ---- 규칙 답이 마음에 안 들 때 AI로 넘기기 ----
const ESCALATE = /^(?:아\s*|아니\s*|야\s*|좀\s*)*(?:(?:좀\s*)?(?:더|다시|제대로|잘)\s*(?:좀\s*)?(?:생각\s*해|생각해\s*봐|생각\s*좀|알아\s*들어|알아\s*봐|찾아\s*봐|해\s*봐)|못\s*알아\s*(?:듣|들)|말\s*(?:을|귀를?)?\s*못\s*알아|이해를?\s*못\s*하|답답(?:해|하네|하다|하잖아)|제대로\s*(?:좀\s*)?(?:해|알아|대답)|그게\s*아니(?:잖아|야|라고)|(?:ai|AI|에이아이)(?:로|한테|에게)\s*(?:물어|해|넘겨|다시))/;
async function escalateToAI(text) {
  const t = text.trim();
  const { lastChat } = await chrome.storage.local.get('lastChat');
  const em = ESCALATE.exec(t);
  // 불평만 한 말이어야 한다 ("더 생각해 보니 내일 가야겠다"는 아님). "그게 아니잖아, 구글 말이야"처럼 보충은 받음
  const tail = em ? t.slice(em.index + em[0].length) : '';
  const isEsc = em && t.length <= 40 && (/^[\s가-힣]{0,4}[\s.?!~ㅠㅜㅡ]*$/.test(tail) || /그게\s*아니/.test(em[0]));
  if (!isEsc) {
    // 다음에 "다시 생각해 봐"라고 하면 넘길 수 있게 마지막 부탁을 기억 (10분)
    if (t && !t.startsWith('/')) await chrome.storage.local.set({ lastChat: { text: t.slice(0, 500), at: Date.now() } });
    return null;
  }
  if (!lastChat?.text || Date.now() - (lastChat.at || 0) > 10 * 60000) return null; // 넘길 부탁이 없으면 평소처럼
  const settings = await getSettings();
  if (!settings.apiKey) return { ok: true, local: true, data: { intent: 'chat', todos: [], schedules: [], limits: [], actions: [],
    reply: 'AI 키가 없어서 더 깊이 생각할 수 없습니다. 설정에서 키를 등록하시거나, 조금 다르게 말씀해 주십시오.' } };
  const extra = /그게\s*아니/.test(em[0]) ? tail.replace(/^[\s,.]+/, '').trim() : '';
  const userText = `${lastChat.text}${extra ? `\n(보충: ${extra})` : ''}\n(앞서 규칙으로 답한 내용이 맞지 않았다고 함. 다시 정확히 처리할 것)`;
  const { todos, schedules, weather, condition } = await chrome.storage.local.get(['todos', 'schedules', 'weather', 'condition']);
  const patterns = await patternForAI().catch(() => '');
  const limits = await loadLimits();
  return aiThinking(() => callAI({ apiKey: settings.apiKey, userText, activeModules: FEATURES, todos: todos || [], schedules: schedules || [],
    limits, weather: weather || null, condition, patterns }), { tellShimeji: true });
}

// 메시지 허브: { type, ... }
// AI에게 물어보는 동안 패널 말풍선을 '생각 말풍선'으로 (코드로 바로 답할 땐 안 씀)
async function aiThinking(fn, { tellShimeji = false } = {}) {
  // 생각 말풍선("음..")은 Gemini를 실제로 부르는 순간에만 켜진다 (providers/gemini.js). 여기서는 켜지 않는다.
  let res;
  try { res = await fn(); addResultDetails(res); return res; } finally {
    if (tellShimeji) await shimejiTellAnswer(res).catch(() => {});
  }
}
// AI 답이 "할 일 1건 기록했습니다."처럼 뭉뚱그려 오면, 무엇을 언제로 넣었는지 줄을 붙인다
function addResultDetails(res) {
  const d = res?.ok ? res.data : null;
  if (!d) return;
  const lines = [];
  for (const t of (Array.isArray(d.todos) ? d.todos : []).slice(0, 6)) {
    const text = typeof t === 'string' ? t : t?.text;
    if (!text) continue;
    const date = typeof t === 'object' && /^\d{4}-\d{2}-\d{2}$/.test(t.date || '') ? t.date : todayStr();
    lines.push(`· 할 일: ${formatKo(date)}${t?.time ? ' ' + t.time : ''} ${text}`);
  }
  const WD = ['일', '월', '화', '수', '목', '금', '토'];
  for (const sc of (Array.isArray(d.schedules) ? d.schedules : []).slice(0, 5)) {
    if (!sc?.title) continue;
    const when = sc.type === 'weekly' ? `매주 ${(sc.days || []).map((x) => WD[x]).join('·')}` : sc.date ? formatKo(sc.date) + (sc.endDate ? `~${formatKo(sc.endDate)}` : '') : '';
    lines.push(`· 일정: ${when}${sc.start ? ' ' + sc.start + (sc.end ? '~' + sc.end : '') : ''} ${sc.title}`);
  }
  for (const l of (Array.isArray(d.limits) ? d.limits : []).slice(0, 4)) if (l?.site) lines.push(`· 제한: ${l.site} 하루 ${l.minutes}분`);
  const missing = lines.filter((x) => !String(d.reply || '').includes(x.replace(/^· \S+: /, '').split(' ').pop()));
  if (missing.length) d.reply = `${String(d.reply || '').trim()}\n${lines.join('\n')}`.trim();
}

// 패널을 닫은 사이에 AI 답이 오면 시메지가 짧게 알린다 (누르면 패널이 열리고 전체 답이 보임). 패널이 열려 있으면 조용히.
const SHIMEJI_ANSWER_LINES = ['답 나왔습니다. 패널에서 확인하십시오.', '처리 끝났습니다. 저를 누르면 보여 드립니다.', '생각 끝났습니다. 패널을 여십시오.'];
async function shimejiTellAnswer(res) {
  if (!res?.ok || !res.data?.reply) return;
  const { panelOpen } = await chrome.storage.local.get('panelOpen');
  if (panelOpen) return;
  const reply = String(res.data.reply).trim();
  const short = SHIMEJI_ANSWER_LINES[Math.floor(Math.random() * SHIMEJI_ANSWER_LINES.length)];
  await chrome.storage.local.set({ pendingMessage: { text: reply, short, choices: res.data.choices || [], at: Date.now() } });
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // 처리 중 오류가 나도 보낸 쪽이 기다리다 멈추지 않게 항상 답한다
  const before = geminiCalls();
  handleMessage(msg, sender).then(async (res) => {
    // "응", "그거 지워줘"가 가리킬 수 있게 방금 답을 기억
    if (msg?.type === 'CHAT') await noteTurn(msg.text, res?.data).catch(() => {});
    else if (msg?.type === 'CHOICE') await noteTurn('', res).catch(() => {});
    // 이 말에 Gemini를 썼는지 패널에 알려 준다 (답 아래 "음.." / "흐음..")
    if (res && typeof res === 'object' && (msg?.type === 'CHAT' || msg?.type === 'TALK')) res.usedGemini = geminiCalls() > before;
    sendResponse(res);
  }, (err) => {
    console.warn('[Ok87] 메시지 처리 오류:', msg?.type, err);
    sendResponse({ ok: false, reason: '처리 오류. 다시 시도하십시오.', reply: '처리 오류. 다시 시도하십시오.' });
  });
  return true; // 비동기 응답
});

async function handleMessage(msg, sender) {
  if (String(msg?.type).startsWith('SYNC_')) return syncMessage(msg); // 구글 계정 동기화 (background/sync.js)
  if (String(msg?.type).startsWith('MAIL_')) return mailMessage(msg); // 메일 묶음·Gmail 정리 (background/mail.js)
  if (String(msg?.type).startsWith('TTS_')) return ttsMessage(msg, sender); // 읽어 주기 소리 (background/read-aloud.js)
  notePatternMsg(msg.type); // 사용 패턴: 페이지 버튼 등으로 쓴 기능도 센다
  switch (msg.type) {
    case 'PEN_ZOOM': {
      // 페이지 위 펜툴의 확대 · 축소. step: 1 / -1 / 0(100%) / null(지금 배율만 알려 줌)
      const id = sender.tab?.id; if (id == null) return { ok: false };
      const STEPS = [0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];
      let z = await chrome.tabs.getZoom(id);
      if (msg.step === 0) z = 1;
      else if (msg.step === 1) z = STEPS.find((v) => v > z + 0.01) ?? 5;
      else if (msg.step === -1) z = [...STEPS].reverse().find((v) => v < z - 0.01) ?? 0.5;
      if (msg.step != null) await chrome.tabs.setZoom(id, z);
      return { ok: true, zoom: z };
    }
    case 'PEN_FETCH': {
      // 이미지 따기: 페이지가 막은(교차 출처) 그림도 확장 권한으로 읽어 dataURL로 넘긴다
      try {
        const u = String(msg.url || ''); if (!/^https?:/.test(u)) return { ok: false };
        const res = await fetch(u, { credentials: 'include' }); if (!res.ok) return { ok: false };
        const blob = await res.blob(); if (!/^image\//.test(blob.type) || blob.size > 15e6) return { ok: false };
        const buf = new Uint8Array(await blob.arrayBuffer()); let s = '';
        for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
        return { ok: true, data: `data:${blob.type};base64,${btoa(s)}` };
      } catch { return { ok: false }; }
    }
    case 'PEN_MAPS': {
      const list = await loadMaps();
      return { ok: true, maps: list.slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).map((m) => ({ id: m.id, title: m.title, count: m.count })) };
    }
    case 'PEN_SEND': {
      // 펜툴 그림(PNG)을 메모 · 마인드맵으로
      const data = String(msg.data || ''); if (!data.startsWith('data:image/png;base64,')) return { ok: false, reply: '그림을 만들지 못했어요.' };
      const img = { data, w: Math.round(msg.w) || 1, h: Math.round(msg.h) || 1 };
      const page = { url: sender.tab?.url || '', title: sender.tab?.title || '' };
      if (msg.to === 'memo') { await addMemo({ text: '', ...page, img: { ...img, fmt: 'image/png', name: String(msg.name || '펜툴 그림').slice(0, 60) } }); return { ok: true }; }
      let mapId = msg.map;
      if (msg.to === 'newmap') { const m = await createMap(String(msg.name || '펜툴 그림')); if (!m) return { ok: false, reply: '마인드맵이 너무 많아요. 안 쓰는 걸 지워 주세요.' }; mapId = m.id; }
      const map = await loadMap(mapId); if (!map) return { ok: false, reply: '마인드맵을 찾지 못했어요.' };
      const rootNode = map.nodes.find((n) => !n.parent) || map.nodes[0];
      await inboxImage(mapId, rootNode.id, { ...img, ...page });
      if (msg.to === 'newmap') await openMap(mapId);
      return { ok: true };
    }
    case 'PEN_TABS': {
      // 펜툴 '탭 이동' 목록: 같은 창의 탭들 (펜툴을 띄울 수 있는지, 이미 그린 게 있는지)
      const winId = sender.tab?.windowId;
      const tabs = await chrome.tabs.query(winId != null ? { windowId: winId } : { currentWindow: true });
      const out = [];
      for (const t of tabs) {
        const ok = /^https?:|^file:/.test(t.url || '');
        let pen = false;
        if (ok && !t.discarded) { try { const [r] = await chrome.scripting.executeScript({ target: { tabId: t.id }, func: () => Boolean(window.__ok87Pen?.has?.()) }); pen = Boolean(r?.result); } catch { /* 권한 없는 탭 */ } }
        out.push({ id: t.id, title: t.title, url: t.url, icon: t.favIconUrl || '', active: t.id === sender.tab?.id, ok, pen });
      }
      return { ok: true, tabs: out };
    }
    case 'PEN_GO':
    case 'FAB_PEN': {
      // 탭으로 가서(펜툴 막대의 탭 이동) 또는 지금 탭에서(동그라미 버튼) 펜툴을 띄운다. 이미 있으면 그린 것 그대로 다시 보이기
      const id = msg.type === 'PEN_GO' ? Number(msg.id) : sender.tab?.id; if (id == null) return { ok: false };
      const t = await chrome.tabs.get(id).catch(() => null); if (!t) return { ok: false, reply: '탭을 찾지 못했어요.' };
      if (msg.type === 'PEN_GO') await chrome.tabs.update(id, { active: true });
      if (!/^https?:|^file:/.test(t.url || '')) return { ok: false, reply: '이 페이지에는 펜툴을 띄울 수 없어요.' };
      try {
        const [r] = await chrome.scripting.executeScript({ target: { tabId: id }, func: (fab) => { const p = window.__ok87Pen; if (!p) return 'none'; if (fab) { p.toggle(); return 'toggled'; } if (p.show) { p.show(); return 'shown'; } return p.isOn?.() ? 'shown' : (p.toggle(), 'shown'); }, args: [msg.type === 'FAB_PEN'] });
        if (r?.result === 'none') await chrome.scripting.executeScript({ target: { tabId: id }, files: ['content/pentool.js'] });
        return { ok: true };
      } catch (err) { console.warn('[Ok87] 펜툴 띄우기 실패:', err); return { ok: false, reply: '펜툴을 띄우지 못했어요. 페이지를 새로고침해 주세요.' }; }
    }
    case 'FAB_TABS': {
      const tabs = await chrome.tabs.query(sender.tab?.windowId != null ? { windowId: sender.tab.windowId } : { currentWindow: true });
      return { ok: true, tabs: tabs.map((t) => ({ id: t.id, title: t.title, url: t.url, icon: t.favIconUrl || '', active: t.id === sender.tab?.id })) };
    }
    case 'FAB_TAB_GO': {
      await chrome.tabs.update(Number(msg.id), { active: true }).catch(() => {});
      return { ok: true };
    }
    case 'PEN_SAVE': {
      // 펜툴 저장 (SVG 또는 PNG). 이름은 파일 이름에 못 쓰는 글자만 바꾼다
      const name = String(msg.name || 'ok87').replace(/[\\/:*?"<>|~]/g, '_').replace(/^\.+/, '').slice(0, 80) || 'ok87';
      const ext = msg.ext === 'png' ? 'png' : 'svg';
      const url = String(msg.url || '');
      if (!url.startsWith(ext === 'png' ? 'data:image/png;base64,' : 'data:image/svg+xml;base64,') || url.length > 4e7) return { ok: false };
      await chrome.downloads.download({ url, filename: `${name}.${ext}`, conflictAction: 'uniquify' });
      return { ok: true };
    }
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
    case 'MEMO_SHOT_BOX':
      return finishBox(sender);
    case 'MEMO_SHOT_KEY':
      return keyShot(msg);
    case 'MEMO_SHOT_NOTE':
      return noteShot(msg);
    // 페이지 위 동그라미 버튼의 빠른 기능 (지금 보고 있는 탭 기준)
    case 'TAROT_AI':
      return aiThinking(() => tarotAI(msg));
    case 'FAB_READ':
      return readAloud(msg.cmd || 'start', sender.tab);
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
    case 'TALK': {
      // 대화 모드 (또는 명령 모드에서 맨 앞 ?): 규칙 해석·기능 실행 없이 AI와 자유 대화
      const text = String(msg.text || '').trim();
      const ka = await chatAffection(text).catch(() => null); // 호감도·욕설 거르기는 명령 모드와 같다
      if (ka?.rude) return { ok: true, local: true, data: { intent: 'chat', reply: RUDE_REPLY, todos: [], schedules: [], limits: [], actions: [] } };
      const settings = await getSettings();
      if (!settings.apiKey) return { ok: true, local: true, data: { intent: 'chat', todos: [], schedules: [], limits: [], actions: [],
        reply: '대화 모드는 AI 키가 있어야 합니다. 설정에서 키를 등록하시거나 명령 모드로 바꾸십시오.' } };
      // 흐름을 잇도록 최근 대화 몇 줄만 같이 보낸다 (패널이 방금 넣은 이번 말은 뺀다)
      const { chatLog = [], weather } = await chrome.storage.local.get(['chatLog', 'weather']);
      const log = Array.isArray(chatLog) ? chatLog.slice() : [];
      if (log.length && log[log.length - 1].who === 'user') log.pop();
      const history = log.slice(-TALK_HISTORY_LINES).map((m) => ({ who: m.who === 'user' ? 'user' : 'bot',
        text: String(m.text || '').replace(/^[?？]\s*/, '').slice(0, TALK_HISTORY_CHARS) })).filter((m) => m.text);
      return aiThinking(() => callTalk({ apiKey: settings.apiKey, userText: text, history, weather: weather || null }), { tellShimeji: true });
    }
    case 'CHAT': {
      msg = { ...msg, text: fixKeyboard(msg.text) }; // 한/영 키를 안 바꾸고 친 말 (dkssud → 안녕)
      // "좀 더 생각해 봐", "못 알아듣네", "답답해" → 방금 한 부탁을 AI에게 다시 (규칙으로 답한 게 틀렸을 때)
      const esc = await escalateToAI(String(msg.text || ''));
      if (esc) return esc;
      // 대화 친절도 → 호감도 (AI 안 씀). 욕설이면 크게 깎이고 AI에 보내지 않는다
      const ka = await chatAffection(String(msg.text || '')).catch(() => null);
      if (ka?.rude) return { ok: true, local: true, data: { intent: 'chat', reply: RUDE_REPLY, todos: [], schedules: [], limits: [], actions: [] } };
      const settings = await getSettings();
      // 직전 말에 이어지는 한마디: "응"/"아니", "원래대로", "그거 지워줘"
      const fu = await followUp(String(msg.text || ''), { hasKey: Boolean(settings.apiKey) }).catch((err) => { console.warn('[Ok87] 이어받기 실패:', err); return null; });
      if (fu?.res) return fu.res;
      if (fu?.choice) {
        const r = await handleMessage({ type: 'CHOICE', action: fu.choice }, sender);
        return { ok: true, local: true, data: { intent: r?.open || 'chat', reply: r?.reply || '처리했습니다.', choices: r?.choices, todos: [], schedules: [], limits: [], actions: [] } };
      }
      const askAI = fu?.askAI || null;
      // 긴 글 탭을 보고 있을 때 "이거 보완해 줘" → 그 글을 고쳐서 글 화면에 바뀐 곳을 보여 준다
      const wr = await writerChat(String(msg.text || ''));
      if (wr) return wr;
      // "다시 런런런 이 노래가 뭐더라", "/노래찾기 가사" → 무료 가사 검색 먼저, 못 찾으면 그때만 Gemini (background/song-find.js)
      if (songAskIntent(String(msg.text || ''))) {
        const song = await aiThinking(() => songChat(String(msg.text || '')).catch((err) => { console.warn('[Ok87] 노래 찾기 실패:', err); return null; }));
        if (song) { await rememberLast(song.data).catch(() => {}); return song; }
      }
      // "습관 추가 물 마시기" → 바로 추가 (틀리면 ✕로 지우기)
      const hm = /^습관\s*(?:추가|등록|넣어)\s*[:：]?\s*(.+)$|^(.+?)\s*습관\s*(?:추가|넣어|등록)(?:해\s*줘?|줘)?$/.exec(String(msg.text || '').trim());
      if (hm) {
        const h = await addHabit(hm[1] || hm[2]);
        return { ok: true, local: true, data: { intent: 'habits', todos: [], schedules: [], limits: [], actions: [],
          reply: h ? `습관 "${h.text}" 등록했습니다. 매일 체크하시면 연속 기록이 쌓입니다. 잘못 들어갔으면 ✕로 지우십시오.` : '이미 있는 습관이거나 한도 초과입니다.' } };
      }
      const activeModules = FEATURES; // AI는 모든 기능을 쓸 수 있다 (패널 카드 고정과 상관없음)
      const { todos, schedules, weather, pomodoro, pendingAsk, namedDates, ndateAsk, siteOpenAsk, lastDone, lastCalc } = await chrome.storage.local.get(['todos', 'schedules', 'weather', 'pomodoro', 'pendingAsk', 'namedDates', 'ndateAsk', 'siteOpenAsk', 'lastDone', 'lastCalc']);
      const ctx = {
        activeModules,
        todos: Array.isArray(todos) ? todos : [],
        schedules: Array.isArray(schedules) ? schedules : [],
        limits: await loadLimits(),
        weather: weather || null,
        namedDates: Array.isArray(namedDates) ? namedDates : [],
        ndateAsk: ndateAsk || null,
        siteOpenAsk: siteOpenAsk || null, // 모르는 사이트라 주소를 되물은 예약 (한 마디 동안)
        userSites: await loadUserSites().catch(() => []), // 채팅으로 등록한 사이트
        lastDone: lastDone || null, // 바로 전에 넣은 일 ("방금 넣은 거 할 일에도")
        lastCalc: lastCalc || null // 바로 전에 계산한 값 ("그거 회식비로" → 가계부)
      };
      // 1) 기본 질문은 코드로 바로 답한다 (AI 사용 안 함, 키 없어도 됨)
      const focusing = pomodoro?.phase === 'work' && pomodoro.endsAt > Date.now();
      let local = askAI ? null : await localAnswer(msg.text, { ...ctx, hasKey: Boolean(settings.apiKey), focusing, pendingAsk: pendingAsk || null });
      if (local && Number.isFinite(local.calcValue)) await chrome.storage.local.set({ lastCalc: { v: local.calcValue, at: Date.now() } });
      // 1-2) 작은 분류 모델 (설정에서 끌 수 있음). 규칙이 다른 종류로 잘못 읽은 것 같으면 AI에게 넘기고, 못 알아들은 말에는 힌트를 붙인다.
      let hint = null, vetoed = null;
      if (settings.intentModel !== false && !pendingAsk && !askAI && !local?.sure && !String(msg.text).trim().startsWith('/')) {
        const pred = await classifyIntent(msg.text);
        if (pred) {
          const d = decide({ local, pred });
          if (d.route === 'ai') {
            // Gemini 키를 아끼려고, 넘기기 전에 모델이 본 종류에 맞춰 말을 바로잡아 규칙으로 한 번 더 읽어 본다 (규칙의 답이 모델이 본 종류와 같을 때만 받는다)
            const top = pred[0];
            const again = top.label !== 'chat' && top.p >= 0.25
              ? await rescue({ text: msg.text, label: top.label, run: (x) => localAnswer(x, { ...ctx, hasKey: Boolean(settings.apiKey), focusing, pendingAsk: null }) })
              : null;
            if (again) local = again;
            else {
              hint = d.hint ? LABEL_KO[d.hint.label] || null : null;
              // 키가 없으면 AI로 넘겨도 답이 없으니 규칙의 답을 그대로 쓴다
              if (local && settings.apiKey) { vetoed = local; local = null; }
            }
          }
        }
      }
      // 되묻기 기억은 다음 한 마디까지만 (답했든 딴말했든 지운다)
      if (pendingAsk) await chrome.storage.local.remove('pendingAsk');
      if (ndateAsk) await chrome.storage.local.remove('ndateAsk'); // "생신이 언제입니까" 되묻기도 한 마디까지만
      if (siteOpenAsk) await chrome.storage.local.remove('siteOpenAsk'); // 사이트 주소 되묻기도 한 마디까지만 (주소를 받으면 action이 먼저 읽어 둠)
      if (local?.parts) {
        // 한 문장에 여러 가지: 조각마다 실행하고 답을 합친다
        const done = [];
        for (const p of local.parts) done.push(await runLocalActions(p));
        local.reply = [...new Set(done.map((p) => p.reply).filter(Boolean))].join('\n'); // 같은 말(메모 두 번)은 한 번만
        const ch = done.flatMap((p) => p.choices || []);
        if (ch.length) local.choices = ch.slice(0, 4);
        const main = done.find((p) => p.intent !== 'chat');
        if (main) local.intent = main.intent;
        delete local.parts;
        await rememberLast(local);
        return { ok: true, data: local, local: true };
      }
      if (local) { const data = await runLocalActions(local); await rememberLast(data); return { ok: true, data, local: true }; }
      // "○○ 켜줘"인데 모르는 이름이면 북마크에서 찾아 연다
      const mark = askAI ? null : await openFromBookmarks(msg.text).catch(() => null);
      if (mark) return { ok: true, local: true, data: { intent: 'chat', reply: mark, todos: [], schedules: [], limits: [], actions: [] } };
      // 2) 나머지만 AI에게
      const { condition } = await chrome.storage.local.get('condition');
      const patterns = await patternForAI().catch(() => ''); // 사용 패턴 요약 몇 줄 (꺼져 있거나 아직 모자라면 '')
      const ai = await aiThinking(() => callAI({ apiKey: settings.apiKey, userText: askAI || msg.text, ...ctx, condition, patterns, intentHint: hint }), { tellShimeji: true });
      // AI가 실패했는데 규칙의 답이 있었다면 그걸 쓴다 (넘기기만 하고 아무 답도 못 받는 일이 없게)
      if (!ai?.ok && vetoed) { const data = await runLocalActions(vetoed); await rememberLast(data); return { ok: true, data, local: true }; }
      await rememberLast(ai?.data).catch(() => {});
      return ai;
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
      if (String(msg.action || '').startsWith('last:')) return { ok: true, ...(await lastChoice(String(msg.action))) };
      if (String(msg.action || '').startsWith('pattern:')) return { ok: true, ...(await patternChoice(String(msg.action))) };
      if (String(msg.action || '').startsWith('ndate:')) return { ok: true, ...((await namedDateAction(String(msg.action))) || { reply: '' }) };
      if (String(msg.action || '').startsWith('todo:')) return { ok: true, ...((await todoAction(String(msg.action))) || { reply: '' }) };
      if (String(msg.action || '').startsWith('schedule:')) return { ok: true, ...((await todoAction(String(msg.action))) || { reply: '' }) };
      if (String(msg.action || '').startsWith('watch:')) return { ok: true, ...(await watchChoice(String(msg.action))) };
      if (String(msg.action || '').startsWith('focusplan:')) return { ok: true, ...(await planChoice(String(msg.action))) };
      if (String(msg.action || '').startsWith('ytgate:')) return { ok: true, ...((await ytGateAction(String(msg.action))) || { reply: '' }) };
      if (String(msg.action || '').startsWith('limit:')) return { ok: true, ...((await limitAction(String(msg.action))) || { reply: '' }) };
      if (/^(active|recent):/.test(String(msg.action || ''))) return { ok: true, ...((await activeAction(String(msg.action))) || { reply: '' }) };
      if (String(msg.action || '').startsWith('tablog:')) return { ok: true, ...(await tabLogChoice(String(msg.action))) };
      if (String(msg.action || '').startsWith('pomo:')) return { ok: true, ...(await pomoChoice(String(msg.action))) };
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
    case 'SONG_PICK': // 카드에서 다른 후보를 고름 → 다음에 같은 말이면 그 곡부터
      await rememberSong(String(msg.lyric || ''), msg.song || {}, true);
      return { ok: true };
    case 'SONG_ENRICH':
      // 노래 찾기 카드에서 다른 후보를 눌렀을 때 앨범 그림·미리듣기 붙이기
      return { ok: true, song: await enrichSong(msg.song || {}) };
    case 'SONG_AI': { // 카드의 "AI로 더 찾기" 버튼: 누른 것이 허락이므로 Gemini를 한 번 부른다
      const lyric = String(msg.lyric || '').slice(0, 300);
      if (!lyric) return { ok: false };
      const r = await findSong(lyric, { forceAI: true });
      return { ok: true, song: r, reply: songReply(r) };
    }
    case 'SONG_HINT': { // 카드의 "제목이나 가수 알아요": 힌트를 제목/가수 후보로 무료 검색 (Gemini 안 씀)
      const lyric = String(msg.lyric || '').slice(0, 300), hint = String(msg.hint || '').slice(0, 60).trim();
      if (!lyric || !hint) return { ok: false };
      const r = await findSongByHint(lyric, hint);
      return { ok: true, song: r, reply: songReply(r) };
    }
    case 'TEST_GENIUS_KEY':
      return testGeniusKey(String(msg.key || ''));
    case 'TEST_NOTIFY': {
      // 설정 페이지의 "알림 테스트" 버튼 (사이드패널/페이지 오른쪽 아래 창 알림)
      await notify('test', NOTIFY_LINES.test.title, NOTIFY_LINES.test.message);
      return { ok: true, level: 'granted' };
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

// 방금 넣은 할 일·일정을 적어 둔다 → "방금 넣은 거 일정에도 넣어 줘"가 가리킬 수 있게 (local-intents.js refIntent)
async function rememberLast(data) {
  const sc = Array.isArray(data?.schedules) ? data.schedules.find((x) => x?.title && x.type === 'date') : null;
  const td = Array.isArray(data?.todos) ? data.todos.find((x) => x?.text) : null;
  if (sc) await chrome.storage.local.set({ lastDone: { kind: 'schedule', title: sc.title, date: sc.date, start: sc.start || '', end: sc.end || '', at: Date.now() } });
  else if (td) {
    const m = /^(.*?)\s*\(~(\d{2}:\d{2})\)$/.exec(td.text);
    await chrome.storage.local.set({ lastDone: { kind: 'todo', title: m ? m[1] : td.text, date: td.date || todayStr(), start: td.time || '', end: m ? m[2] : '', at: Date.now() } });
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
  // 메모 (조각이 여러 개면 여러 번)
  for (const a of local.actions.filter((x) => x.startsWith('memo:add:'))) await addMemo({ text: a.slice(9) });
  const tableAct = arg('table:create:');
  if (tableAct != null) {
    const m = /^(\d+)x(\d+)$/i.exec(tableAct);
    if (m) {
      const memo = await createBlankTableMemo(Number(m[1]), Number(m[2]));
      local.reply = memo ? `${m[1]}×${m[2]} 표를 메모에 만들었습니다.` : '표를 만들지 못했습니다.';
      local.intent = 'memo';
    }
  }
  const tableHeaders = arg('table:headers:');
  if (tableHeaders != null) {
    const memo = await createNamedTableMemo(tableHeaders.split('|').map((x) => x.trim()).filter(Boolean));
    local.reply = memo ? '가로 열 이름을 붙인 표를 메모에 만들었습니다.' : '표 열 이름을 읽지 못했습니다.';
    local.intent = 'memo';
  }
  const tableVertical = arg('table:vertical:');
  if (tableVertical != null) {
    const memo = await createVerticalTableMemo(tableVertical.split('|').map((x) => x.trim()).filter(Boolean));
    local.reply = memo ? '세로 항목 이름을 붙인 표를 메모에 만들었습니다.' : '표 항목 이름을 읽지 못했습니다.';
    local.intent = 'memo';
  }
  // 열린 현재 탭의 검색칸에만 입력한다. 새 탭은 만들지 않고 열려 있는 페이지를 사용한다.
  const pageSearch = arg('page:search:');
  if (pageSearch != null) {
    const tab = await activeTab();
    if (!tab?.id) local.reply = '열려 있는 창을 찾지 못했습니다.';
    else {
      try {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          args: [pageSearch],
          func: (query) => {
            const input = document.querySelector('input[type="search"], input[name="q"], textarea[name="q"], input[role="searchbox"], input[type="text"]');
            if (!input) return false;
            input.focus();
            input.value = query;
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.dispatchEvent(new Event('change', { bubbles: true }));
            const form = input.closest('form');
            if (form) form.requestSubmit ? form.requestSubmit() : form.submit();
            else input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
            return true;
          }
        });
        local.reply = `열린 창의 검색칸에 "${pageSearch}"를 입력했습니다.`;
      } catch {
        local.reply = '이 페이지에서는 검색칸을 찾지 못했습니다.';
      }
    }
  }
  // 집중 예약: 확인 카드만 띄운다 (예약은 사용자가 누른 뒤)
  const planAct = arg('focusplan:draft:');
  if (planAct != null) {
    let p = null;
    try { p = JSON.parse(planAct); } catch { p = null; }
    const r = p ? await draftPlan(p) : { reply: '집중 예약을 이해하지 못했습니다.' };
    local.reply = r.reply;
    if (r.choices) local.choices = r.choices;
  }
  if (has('focusplan:off')) local.reply = (await planChoice('focusplan:off')).reply;
  // 집중 중 유튜브 분류 ("강의만 볼래", "이 채널은 허용") → background/yt-gate.js
  const ytAct = local.actions.find((a) => a.startsWith('ytgate:'));
  if (ytAct) {
    const r = await ytGateAction(ytAct);
    if (r) { local.reply = r.reply; if (r.choices) local.choices = r.choices; }
  }
  // 사이트 시간 제한 지우기·오늘만 풀기 ("유튜브 120분 제한 없애줘") → background/limit-off.js
  const limAct = local.actions.find((a) => a.startsWith('limit:'));
  if (limAct) {
    const r = await limitAction(limAct);
    if (r) { local.reply = r.reply; if (r.choices) local.choices = r.choices; if (r.open) local.intent = r.open; }
  }
  // 기억해 둘 날 (생일·기념일): 저장·목록·지우기 확인·되묻기
  for (const a of local.actions.filter((x) => x.startsWith('ndate:'))) {
    const r = await namedDateAction(a);
    if (r) { local.reply = [local.reply, r.reply].filter(Boolean).join('\n'); if (r.choices) local.choices = r.choices; if (r.open) local.intent = r.open; }
  }
  // 반복 알람 ("세 시간마다 알람 맞춰 줘 운동해야 해", "운동 알람 꺼 줘")
  for (const a of local.actions.filter((x) => x.startsWith('repalarm:'))) {
    const r = await repeatAlarmAction(a);
    if (r) local.reply = r.reply;
  }
  // 정한 시각에 사이트 탭 열기 · 사이트 등록 · 예약 목록/취소 (background/site-open.js)
  for (const a of local.actions.filter((x) => x.startsWith('siteopen:'))) {
    const r = await siteOpenAction(a);
    if (r) local.reply = [local.reply, r.reply].filter(Boolean).join('\n');
  }
  // 할 일 끝내기 ("장보기 다 했어"). 지우기는 확인 카드 → CHOICE todo:del:
  for (const a of local.actions.filter((x) => x.startsWith('todo:done:'))) {
    const r = await todoAction(a);
    if (r) local.reply = r.reply;
  }
  // 조건 알림: "비 오면 알려 줘" → 확인 카드, "비 알림 꺼 줘", "조건 알림 뭐 있어"
  const watchAct = local.actions.find((a) => a.startsWith('watch:'));
  if (watchAct) {
    let r;
    if (watchAct.startsWith('watch:draft:')) { let q = null; try { q = JSON.parse(watchAct.slice(12)); } catch { q = null; } r = q ? await watchDraft(q) : { reply: '조건을 이해하지 못했습니다.' }; }
    else r = await watchChoice(watchAct);
    if (r) { local.reply = r.reply; if (r.choices) local.choices = r.choices; if (r.open) local.intent = r.open; }
  }
  // 사이트 열기: "네이버 켜 줘" → 이미 열린 탭이 있으면 그 탭으로, 없으면 새 탭 (검색은 늘 새 탭)
  const webActs = local.actions.filter((a) => a.startsWith('web:open:')).slice(0, 4);
  if (webActs.length) {
    const lines = [];
    for (const a of webActs) lines.push(await openSite(a.slice(9)));
    local.reply = lines.join('\n');
  }
  // 말로 다운로드 지우기: 후보만 찾아서 카드에 올린다 (지우기는 카드에서 사용자가 확인한 뒤)
  const dlFind = arg('dl:find:');
  if (dlFind != null) {
    let q = {};
    try { q = JSON.parse(dlFind); } catch { q = {}; }
    local.reply = (await downloadFind(q).catch(() => ({ reply: '다운로드 기록을 읽지 못했습니다.' }))).reply;
  }
  // 데이터를 바꾸는 동작은 여기서 (local-intents는 말만 정한다)
  if (has('pomodoro:start')) {
    const task = arg('task:') || '';
    const min = Number(arg('min:')) || POMODORO_WORK_MINUTES;
    const openEnd = has('open:1');
    await startPomodoro(task, min, { open: openEnd });
    local.reply = openEnd ? '끄라고 하실 때까지 집중합니다. 끝낼 때는 "집중 꺼줘"라고 하십시오.' : POMODORO_LINES.started(task, min);
  }
  if (has('pomodoro:stop')) local.reply = (await pomoChoice('pomo:stop')).reply;
  // 한꺼번에 끄기·지우기: 목록 + 확인 버튼만 (끄고 지우는 건 버튼을 누른 뒤)
  const bulkAct = local.actions.find((a) => a === 'active:list' || a === 'recent:list');
  if (bulkAct) { const r = await activeAction(bulkAct); local.reply = r.reply; if (r.choices) local.choices = r.choices; }
  // 최근 탭 ("나 방금 무슨 탭 켰었지")
  const tabAct = local.actions.find((a) => a === 'tablog:opened' || a === 'tablog:closed');
  if (tabAct) { const r = await recentTabs(tabAct.slice(7)); local.reply = r.reply; if (r.choices) local.choices = r.choices; }
  // "방금 켰던 탭 꺼 줘" → 어떤 탭인지 보여 주고 닫기 확인
  const closeAct = arg('tablog:close:');
  if (closeAct != null) { const r = await closeAsk(closeAct === 'current' ? 'current' : Number(closeAct) || 1); local.reply = r.reply; if (r.choices) local.choices = r.choices; }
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
  if (has('scroll:start') || has('scroll:stop')) local.reply = await autoScroll(has('scroll:start'));
  if (has('reader:toggle')) local.reply = await toggleReader();
  for (const c of ['start', 'stop']) if (has(`tts:${c}`)) local.reply = (await readAloud(c)).reply;
  const tarotQ = arg('tarot:ask:');
  if (tarotQ != null) await chrome.storage.local.set({ tarotAsk: { q: tarotQ.slice(0, 80), at: Date.now() } });
  if (has('table:pick')) {
    const r = await startTablePick();
    local.reply = r.ok ? '가져올 표를 선택하십시오. 그림으로 된 표는 AI가 칸 단위로 읽습니다.' : r.reason;
  }
  await writerLocal(local);
  if (has('pen:open')) {
    // 지금 보는 웹페이지 위에 펜툴(흰 막 + 따라 그리기)을 띄운다. 일반 웹페이지가 아니면 펜툴 전용 탭을 연다.
    const tab = await activeTab();
    let injected = false;
    if (tab?.id && /^https?:|^file:/.test(tab.url || '')) {
      try { await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content/pentool.js'] }); injected = true; } catch (err) { console.warn('[Ok87] 펜툴 넣기 실패:', err); }
    }
    if (injected) local.reply = '페이지 위에 펜툴을 띄웠습니다. 위 막대에서 배경 투명도를 조절하고 이미지를 따라 그리십시오. Esc로 닫습니다.';
    else { local.reply = '이 페이지에는 띄울 수 없어서 펜툴을 새 탭에 열었습니다.';
    const base = chrome.runtime.getURL('pen/index.html');
    const same = (await chrome.tabs.query({})).find((t) => (t.url || '').startsWith(base));
    if (same) { await chrome.tabs.update(same.id, { active: true }); await chrome.windows.update(same.windowId, { focused: true }).catch(() => {}); }
    else await chrome.tabs.create({ url: base }); }
  }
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
initCleanup(); // 안 쓰는 캐시·초안·지난 날씨 자동 정리 (background/cleanup.js)
// 창 알림 버튼: 'timer:<초>:<이름>' 한 번 더, 'focus:<할 일>' 집중 개시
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
  } else if (kind === 'water' || kind === 'rest') {
    await handleChoice(action);
  }
});
initPatterns(); // 사용 패턴 기록 (같은 1분 알람)
initVolume(); // 닫힌 탭의 볼륨 기록 지우기
initRepeatAlarms();
initSiteOpen(); // 정한 시각에 사이트 탭 열기
initNamedDates();
initWatch(); // 조건 알림 (비 오면, 영하면, 예산 넘으면)
initTabLog(); // 최근에 연 탭 기억 ("방금 무슨 탭 켰었지")

// "롤 20 켜줘"처럼 사전에 없는 이름: 북마크 제목·주소에서 찾는다
async function openFromBookmarks(text) {
  const m = /^(.{2,20}?)\s*(?:을|를)?\s*(?:켜\s*줘|켜|열어\s*줘|열어|들어가\s*줘)[.!~]*$/.exec(String(text || '').trim());
  if (!m) return null;
  const squash = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const q = squash(m[1]);
  if (q.length < 2) return null;
  const all = [];
  const walk = (nodes) => { for (const n of nodes || []) { if (n.url) all.push(n); else walk(n.children); } };
  walk(await chrome.bookmarks.getTree());
  const web = all.filter((b) => /^https?:/.test(b.url));
  const host = (u) => { try { return squash(new URL(u).hostname.replace(/^www\./, '')); } catch { return ''; } };
  const hit = web.find((b) => squash(b.title) === q) || web.find((b) => squash(b.title).includes(q)) || web.find((b) => host(b.url).includes(q));
  if (!hit) return null;
  await chrome.tabs.create({ url: hit.url });
  return `북마크에서 "${(hit.title || hit.url).slice(0, 40)}"을(를) 열었습니다.`;
}

// 지금 탭 자동 스크롤. 마우스·키보드를 건드리면 멈춘다
async function autoScroll(on) {
  const tab = await activeTab();
  if (!tab?.id || !/^https?:|^file:/.test(tab.url || '')) return '이 페이지는 스크롤할 수 없습니다. 일반 웹페이지에서 실행하십시오.';
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, args: [on], func: (start) => {
      window.__ok87Scroll?.();
      if (!start) return;
      let id = 0, y = window.scrollY, prev = 0;
      const stop = () => { cancelAnimationFrame(id); for (const e of ['wheel', 'keydown', 'mousedown', 'touchstart']) removeEventListener(e, stop, true); window.__ok87Scroll = null; };
      const step = (now) => {
        y += prev ? Math.min(now - prev, 100) * 0.06 : 0;
        prev = now;
        window.scrollTo({ top: y, behavior: 'instant' });
        if (y >= document.documentElement.scrollHeight - innerHeight) return stop();
        id = requestAnimationFrame(step);
      };
      for (const e of ['wheel', 'keydown', 'mousedown', 'touchstart']) addEventListener(e, stop, true);
      window.__ok87Scroll = stop;
      id = requestAnimationFrame(step);
    } });
  } catch { return '이 페이지는 스크롤할 수 없습니다.'; }
  return on ? '천천히 내립니다. 휠이나 키를 건드리면 멈춥니다.' : '스크롤을 멈췄습니다.';
}

// web:open:<주소>|<부를 이름>[|new]  (local-intents.js siteIntent)
async function openSite(act) {
  const [url, label = '사이트', flag] = act.split('|');
  if (!/^https:\/\//.test(url)) return '열 수 없는 주소입니다.';
  const josa = (w) => { const c = String(w).charCodeAt(w.length - 1) - 0xac00; return w + (c >= 0 && c <= 11171 ? (c % 28 ? '을' : '를') : '을(를)'); };
  if (flag !== 'new') {
    const base = new URL(url);
    const same = (await chrome.tabs.query({})).find((t) => {
      try { const u = new URL(t.url || ''); return u.hostname.replace(/^www\./, '') === base.hostname.replace(/^www\./, '') && u.pathname.startsWith(base.pathname); } catch { return false; }
    });
    if (same) {
      await chrome.tabs.update(same.id, { active: true });
      await chrome.windows.update(same.windowId, { focused: true }).catch(() => {});
      return `이미 열린 ${label} 탭으로 이동했습니다.`;
    }
  }
  await chrome.tabs.create({ url });
  return flag === 'new' ? `${label}했습니다.` : `${josa(label)} 열었습니다.`;
}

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
