// 사이드패널
import { MAX_INPUT_LENGTH, CHAT_LOG_MAX } from '../config/defaults.js';
import { getSettings, saveSettings, maskKey } from '../config/settings.js';
import { FALLBACK_LINES, PET_LINES, FEED_LINES } from '../config/fallback-lines.js';
import { loadPet, hungerOf, levelOf } from '../modules/pet/store.js';
import { PET_HUNGRY_ALERT } from '../config/defaults.js';
import { PORTRAIT, WEATHER_OUTFIT } from '../config/images.js';
import { MODULES } from '../modules/index.js';

const $ = (id) => document.getElementById(id);

// 패널이 열렸다고 서비스 워커에 알림 (패널을 닫으면 자동으로 끊김)
// 서비스 워커가 잠들었다 깨면 연결이 끊기므로 다시 연결한다
function connectPort() {
  try {
    const port = chrome.runtime.connect({ name: 'sidepanel' });
    port.onDisconnect.addListener(() => setTimeout(connectPort, 500));
  } catch {
    // 확장 프로그램을 새로 고친 직후라면 패널을 다시 열면 된다
  }
}
connectPort();

// ---- 초상화 (그림이 없으면 빈 자리 표시) ----
function showImage(img, fileName, onFail) {
  if (!fileName) { img.hidden = true; return; }
  img.hidden = false;
  img.onerror = () => { img.hidden = true; onFail?.(); };
  img.src = chrome.runtime.getURL(`assets/${fileName}`);
}

// 날씨에 맞는 옷·소품 고르기 (그림이 없으면 기본 옷 + 이모지 배지)
async function drawPortrait() {
  const { weather } = await chrome.storage.local.get('weather');
  const outfit = weather ? WEATHER_OUTFIT.find((o) => { try { return o.when(weather); } catch { return false; } }) : null;
  $('portrait-fallback').hidden = true;
  $('portrait-badge').hidden = true;
  const showDefault = () => showImage($('layer-body'), PORTRAIT.body.default, () => {
    $('portrait-fallback').hidden = false;
  });
  if (outfit?.body) showImage($('layer-body'), outfit.body, showDefault);
  else showDefault();
  showImage($('layer-prop'), outfit?.prop, () => {
    // 소품 그림이 없으면 이모지 배지
    $('portrait-badge').textContent = outfit?.emoji || '';
    $('portrait-badge').hidden = !outfit?.emoji;
  });
  if (!outfit?.prop && outfit?.emoji) {
    $('portrait-badge').textContent = outfit.emoji;
    $('portrait-badge').hidden = false;
  }
  setFace('normal');
}

// 평소 표정: 친한 친구 단계부터는 웃는 얼굴 (그림이 없으면 보통 얼굴)
let levelIndex = 0;
function setFace(name) {
  if (name === 'normal' && levelIndex >= 2) {
    showImage($('layer-face'), PORTRAIT.face.happy, () => showImage($('layer-face'), PORTRAIT.face.normal));
    return;
  }
  showImage($('layer-face'), PORTRAIT.face[name], () => showImage($('layer-face'), PORTRAIT.face.normal));
}

// ---- 호감도·간식·배고픔 표시 (숫자는 store가 계산) ----
async function renderPetStatus() {
  const pet = await loadPet();
  const level = levelOf(pet.affection);
  const hunger = hungerOf(pet);
  const changed = level.index !== levelIndex;
  levelIndex = level.index;
  $('pet-level').textContent = `💕 ${level.name}`;
  $('pet-level').title = `호감도 ${pet.affection}` + (level.next !== null ? ` · 다음 단계까지 ${level.next}` : ' · 최고 단계') +
    '\n할 일 완료, 습관 체크, 쓰다듬기, 밥 주기로 올라요';
  $('pet-snacks').textContent = `🍙 ${pet.snacks}`;
  $('pet-hunger').title = `배고픔 ${hunger}/100`;
  $('pet-hunger-bar').style.width = `${hunger}%`;
  $('pet-hunger').classList.toggle('hungry', hunger >= PET_HUNGRY_ALERT);
  if (changed) setFace('normal');
}
setInterval(renderPetStatus, 60000); // 배고픔은 시간이 지나면 오르므로 1분마다 다시 그림 (화면만)

$('btn-feed').addEventListener('click', async () => {
  const res = await chrome.runtime.sendMessage({ type: 'PET_FEED' }).catch(() => null);
  if (!res?.ok) return;
  say(res.reply, { talking: false });
  if (res.result === 'fed') {
    showImage($('layer-face'), PORTRAIT.face.eat, () => showImage($('layer-face'), PORTRAIT.face.happy));
    setTimeout(() => setFace('normal'), 2000);
  }
});

// ---- 쓰다듬기: 초상화 위쪽(머리)에서 좌우로 6번 이상 문지르면 기뻐함 ----
function setupPetting() {
  const box = $('portrait');
  if (!box) return;
  let lastX = null; let dir = 0; let turns = []; let cooldown = 0;
  box.addEventListener('mousemove', (e) => {
    const r = box.getBoundingClientRect();
    if (e.clientY - r.top > r.height * 0.35) { lastX = null; return; }
    if (lastX !== null) {
      const dx = e.clientX - lastX;
      if (Math.abs(dx) >= 3) {
        const d = dx > 0 ? 1 : -1;
        if (dir && d !== dir) turns.push(Date.now());
        dir = d;
      }
    }
    lastX = e.clientX;
    const now = Date.now();
    turns = turns.filter((t) => now - t < 1500);
    if (turns.length >= 6 && now > cooldown) {
      turns = []; cooldown = now + 4000;
      pet();
    }
  });
  box.addEventListener('mouseleave', () => { lastX = null; dir = 0; turns = []; });
}

async function pet() {
  // 호감도는 서비스 워커가 올린다 (하루 횟수 제한 포함)
  const res = await chrome.runtime.sendMessage({ type: 'PET_PET' }).catch(() => null);
  const index = res?.level?.index ?? levelIndex;
  const lines = PET_LINES[Math.min(index, PET_LINES.length - 1)];
  const line = lines[Math.floor(Math.random() * lines.length)];
  say(res?.levelUp ? `${line}\n${FEED_LINES.levelUp(res.levelUp)}` : line, { talking: false });
  showImage($('layer-face'), PORTRAIT.face.happy, () => setFace('normal'));
  const heart = $('portrait-heart');
  if (heart) { heart.hidden = false; setTimeout(() => { heart.hidden = true; }, 1500); }
  setTimeout(() => setFace('normal'), 2000);
}

// ---- 대사 ----
function say(text, { talking = true, reason = '', note = '' } = {}) {
  $('speech').textContent = text;
  $('speech-choices').innerHTML = '';
  const extra = reason ? `원인: ${reason}` : note;
  $('speech-reason').hidden = !extra;
  $('speech-reason').textContent = extra;
  setFace(talking ? 'talk' : 'normal');
  if (talking) setTimeout(() => setFace('normal'), 1500);
}

// ---- 대화 기록 (chrome.storage.local 'chatLog') ----
async function addLog(who, text) {
  const { chatLog = [] } = await chrome.storage.local.get('chatLog');
  chatLog.push({ who, text, time: Date.now() });
  await chrome.storage.local.set({ chatLog: chatLog.slice(-CHAT_LOG_MAX) });
  if (!$('chat-log').hidden) renderLog();
}

async function renderLog() {
  const { chatLog = [] } = await chrome.storage.local.get('chatLog');
  const list = $('chat-log-list');
  list.innerHTML = chatLog.length ? '' : '<p class="small">아직 대화가 없어요.</p>';
  for (const item of chatLog) {
    const div = document.createElement('div');
    div.className = `log-item ${item.who}`;
    const time = new Date(item.time).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
    div.innerHTML = `<span class="log-time"></span><br><span class="log-text"></span>`;
    div.querySelector('.log-time').textContent = `${item.who === 'user' ? '나' : 'Ok87'} · ${time}`;
    div.querySelector('.log-text').textContent = item.text;
    list.appendChild(div);
  }
  // 가장 최근 대화가 보이게 아래로
  $('speech-box').scrollIntoView({ block: 'end' });
}

$('speech-box').addEventListener('click', async () => {
  const log = $('chat-log');
  log.hidden = !log.hidden;
  if (!log.hidden) await renderLog();
});
$('btn-clear-log').addEventListener('click', async () => {
  await chrome.storage.local.set({ chatLog: [] });
  renderLog();
});

// ---- 모듈 그리기 (꺼진 모듈은 안 보임) ----
// 숨은 모듈은 openHidden에 들어 있을 때만 그린다 (대화나 🧰 버튼으로 연다)
const openHidden = new Set();

function renderModules(settings) {
  const box = $('modules');
  box.innerHTML = '';
  const hidden = MODULES.filter((m) => !m.alwaysVisible && settings.modules[m.id]);

  // 🧰 숨은 기능 버튼 줄
  if (hidden.length) {
    const bar = document.createElement('div');
    bar.id = 'hidden-bar';
    bar.innerHTML = '<span class="small">🧰 더 보기</span>';
    for (const mod of hidden) {
      const b = document.createElement('button');
      b.textContent = `${mod.icon || ''} ${mod.name}`;
      b.classList.toggle('on', openHidden.has(mod.id));
      b.onclick = () => toggleHidden(mod.id);
      bar.appendChild(b);
    }
    box.appendChild(bar);
  }

  // 열린 숨은 모듈을 맨 위에, 그다음 늘 보이는 모듈
  const order = [
    ...hidden.filter((m) => openHidden.has(m.id)),
    ...MODULES.filter((m) => m.alwaysVisible && settings.modules[m.id])
  ];
  for (const mod of order) {
    const section = document.createElement('section');
    section.id = `module-${mod.id}`;
    if (!mod.alwaysVisible) {
      section.className = 'hidden-module';
      const close = document.createElement('button');
      close.className = 'hidden-close';
      close.title = '닫기';
      close.textContent = '✕';
      close.onclick = () => toggleHidden(mod.id);
      const inner = document.createElement('div');
      section.append(close, inner);
      box.appendChild(section);
      mod.panelView(inner);
    } else {
      box.appendChild(section);
      mod.panelView(section);
    }
  }
}

async function toggleHidden(id, forceOpen = false) {
  if (openHidden.has(id) && !forceOpen) openHidden.delete(id);
  else openHidden.add(id);
  renderModules(await getSettings());
  if (openHidden.has(id)) $(`module-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ---- 설정 영역 ----
function renderSettings(settings) {
  $('shimeji-enabled').checked = settings.shimejiEnabled;
  $('key-status').textContent = maskKey(settings.apiKey);
}

$('shimeji-enabled').addEventListener('change', (e) => saveSettings({ shimejiEnabled: e.target.checked }));
$('btn-change-key').addEventListener('click', () => {
  $('onboarding').hidden = false;
  $('api-key').focus();
});
$('btn-more-settings').addEventListener('click', () => chrome.runtime.openOptionsPage());
$('btn-delete-key').addEventListener('click', async () => {
  await saveSettings({ apiKey: '' });
  say('키를 삭제했어요. 지금은 간단 모드예요.', { talking: false });
});

// ---- 키 입력 (시작 화면) ----
$('btn-save-key').addEventListener('click', async () => {
  const key = $('api-key').value.trim();
  if (!key) return;
  $('btn-save-key').disabled = true;
  $('key-result').textContent = '테스트 중...';
  let res;
  try {
    res = await chrome.runtime.sendMessage({ type: 'TEST_KEY', apiKey: key });
  } catch (err) {
    res = { ok: false, error: `확장 프로그램 내부 오류 (${err.message})` };
  }
  $('btn-save-key').disabled = false;
  if (res?.ok) {
    $('api-key').value = '';
    $('key-result').textContent = '';
    await saveSettings({ apiKey: key, keySkipped: false });
    $('onboarding').hidden = true;
    say('키 저장 완료! 이제 대화할 수 있어요.');
  } else {
    $('key-result').textContent = `❌ ${res?.error || '연결에 실패했어요.'}`;
  }
});

$('btn-skip-key').addEventListener('click', async () => {
  await saveSettings({ keySkipped: true });
  $('onboarding').hidden = true;
  say(FALLBACK_LINES.noKey);
});

// ---- 대화 ----
$('user-input').maxLength = MAX_INPUT_LENGTH;
$('input-area').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = $('user-input').value.trim();
  if (!text) return;
  $('user-input').value = '';
  say(FALLBACK_LINES.thinking, { talking: false });
  await addLog('user', text);
  let res;
  try {
    res = await chrome.runtime.sendMessage({ type: 'CHAT', text });
  } catch (err) {
    res = { ok: false, reason: `확장 프로그램 내부 오류 (${err.message})` };
  }
  if (res?.ok) {
    say(res.data.reply, { note: res.local ? '⚡ AI 없이 바로 답했어요' : '' });
    await addLog('bot', res.data.reply);
    // 숨은 기능을 부르는 말이면 그 화면을 연다
    const settings = await getSettings();
    const target = MODULES.find((m) => m.id === res.data.intent && !m.alwaysVisible && settings.modules[m.id]);
    if (target && !openHidden.has(target.id)) await toggleHidden(target.id, true);
    // 켜져 있는 모듈에 AI 응답 전달 (예: 할 일 추가)
    for (const mod of MODULES) {
      if (settings.modules[mod.id]) mod.handlers.onAIResponse?.(res.data);
    }
  } else {
    const line = res?.reply || FALLBACK_LINES.error;
    say(line, { reason: res?.reason });
    await addLog('bot', line);
  }
});

// ---- 시작 ----
async function init() {
  const settings = await getSettings();
  await renderPetStatus();
  drawPortrait();
  renderSettings(settings);
  $('onboarding').hidden = Boolean(settings.apiKey || settings.keySkipped);
  say(settings.apiKey ? FALLBACK_LINES.greeting : FALLBACK_LINES.noKey, { talking: false });
  renderModules(settings);
  await showPending();
  // 지난 할 일·일정이 있으면 하루 한 번 정리할지 물어보기
  const res = await chrome.runtime.sendMessage({ type: 'PAST_SUMMARY' }).catch(() => null);
  if (res?.past) {
    say(`🧹 ${res.past.text}`, { talking: false });
    showChoices(res.past.choices);
  }
}

// ---- 선택 버튼 (컨디션 체크인, 이월 제안 등) ----
function showChoices(choices = []) {
  const box = $('speech-choices');
  box.innerHTML = '';
  for (const c of choices) {
    const btn = document.createElement('button');
    btn.textContent = c.label;
    btn.onclick = async (e) => {
      e.stopPropagation(); // 대화 기록이 열리지 않게
      box.innerHTML = '';
      await addLog('user', c.label);
      const res = await chrome.runtime.sendMessage({ type: 'CHOICE', action: c.action }).catch(() => null);
      if (res?.reply) {
        say(res.reply);
        await addLog('bot', res.reply);
      }
    };
    box.appendChild(btn);
  }
}

// ---- 캐릭터가 먼저 건 말 (트리거) 보여 주기 ----
async function showPending() {
  const { pendingMessage } = await chrome.storage.local.get('pendingMessage');
  if (!pendingMessage?.text) return;
  say(`🔔 ${pendingMessage.text}`);
  showChoices(pendingMessage.choices);
  await addLog('bot', pendingMessage.text);
  chrome.runtime.sendMessage({ type: 'CLEAR_SPEECH' }).catch(() => {});
}
chrome.storage.onChanged.addListener((changes) => {
  if (changes.pendingMessage?.newValue) showPending();
  if (changes.weather) drawPortrait();
  if (changes.pet) renderPetStatus();
});

// ---- 현재 페이지 요약 (처음 한 번 동의를 받는다) ----
$('btn-summarize').addEventListener('click', async () => {
  const settings = await getSettings();
  if (!settings.consent.pageText) {
    const ok = window.confirm(
      '지금 보고 있는 웹페이지의 글을 Gemini(구글 AI)로 보내서 요약해요.\n' +
      '개인 정보가 있는 페이지에서는 쓰지 마세요.\n\n동의할까요? (설정에서 언제든 철회할 수 있어요)');
    if (!ok) return;
    await saveSettings({ consent: { ...settings.consent, pageText: true } });
  }
  say('페이지를 읽는 중이에요...', { talking: false });
  await addLog('user', '📄 이 페이지 요약');
  const res = await chrome.runtime.sendMessage({ type: 'SUMMARIZE_PAGE' }).catch((err) => ({ ok: false, reason: err.message }));
  const line = res?.ok ? res.data.reply : (res?.reply || FALLBACK_LINES.error);
  say(line, { reason: res?.ok ? '' : res?.reason });
  await addLog('bot', line);
});

// 설정이 바뀌면 설정 영역과 모듈만 다시 그림 (대사는 그대로)
chrome.storage.onChanged.addListener(async (changes) => {
  if (!changes.settings) return;
  const settings = await getSettings();
  renderSettings(settings);
  renderModules(settings);
});

setupPetting();
init();
