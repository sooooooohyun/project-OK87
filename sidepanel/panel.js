// 사이드패널
import { MAX_INPUT_LENGTH, CHAT_LOG_MAX } from '../config/defaults.js';
import { getSettings, saveSettings } from '../config/settings.js';
import { FALLBACK_LINES, PET_LINES, FEED_LINES } from '../config/fallback-lines.js';
import { loadPet, levelOf } from '../modules/pet/store.js';
import { PORTRAIT, WEATHER_OUTFIT } from '../config/images.js';
import { MODULES } from '../modules/index.js';
import { addMemo } from '../modules/memo/store.js';
import { okConfirm, activeTab, hostOf, matchText } from '../modules/ui.js';
import { icon as iconSvg, hasIcon } from '../ui/icons.js';
import { featureFromWord } from '../config/slash-commands.js';
import { SLASH_COMMANDS } from '../config/slash-commands.js';
import { BOARD_GROUPS } from '../config/features.js';
import '../ui/theme.js'; // 밝은/어두운 테마
import { undoMemory } from '../background/user-memory.js';
import { showSong, restoreSong, onSongFinal } from './song-card.js';
import './drop-anywhere.js'; // 그림·엑셀 파일을 패널 아무 데나 놓으면 바로 저장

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
  upOutfitBody = outfit?.body || null;
  if (pose !== 'up') showImage($('layer-body'), PORTRAIT.poses[pose].body, showDefault);
  else if (outfit?.body) showImage($('layer-body'), outfit.body, showDefault);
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
  showImage($('layer-pin'), PORTRAIT.pin);
  paintPoseLayers();
  setFace('normal');
}

// ---- 팔 포즈: 평소엔 손을 볼에 댄 기본(up). 포모도로 집중 중에는 팔을 내리고 공부하는 팔을 얹는다 ----
// 포즈마다 몸·목걸이·팔·땋은 머리를 한 벌로 바꾸고, 팔이 없는 포즈는 눈 그림도 팔 없는 것으로 바꾼다(eyeFile).
let pose = 'up'; let upOutfitBody = null; let poseTimer = 0;
function paintPoseLayers() {
  const P = PORTRAIT.poses[pose];
  showImage($('layer-necklace'), P.necklace);
  showImage($('layer-arms'), P.arms);
  paintBraid();
  paintBlush();
  if (pose !== 'up') showImage($('layer-body'), P.body);
}
// 땋은 머리: 평소 / 팔 내리는 중 왼쪽 / 쓰다듬기·말하기처럼 움직임 있을 때 오른쪽
let braidMove = false;
function paintBraid() {
  const B = PORTRAIT.braid;
  showImage($('layer-braid'), braidMove && !REDUCED.matches ? B.right : (PORTRAIT.poses[pose].braid || B.default));
}
// 홍조: 호감도가 일정 이상이거나 쓰다듬는 중일 때
let petting = false;
function paintBlush() { showImage($('layer-blush'), levelIndex >= 2 || petting ? PORTRAIT.fx.blush : null); }
function setPose(name) {
  if (name === pose || !PORTRAIT.poses[name]) return;
  clearTimeout(poseTimer);
  const from = pose; pose = name;
  const swap = () => { if (from === 'up' || name === 'up') showImage($('layer-body'), name === 'up' ? (upOutfitBody || PORTRAIT.body.default) : PORTRAIT.poses[name].body); paintPoseLayers(); lifeGen++; paintLife();
    if (petting) showImage($('layer-face'), PORTRAIT.poses[pose].noArms ? PORTRAIT.pettedNoArms : PORTRAIT.petted); };
  // 기본 ↔ 공부 사이는 팔 내리는 중 그림을 잠깐 거친다
  if (REDUCED.matches || from === 'lowering' || name === 'lowering') { swap(); return; }
  pose = 'lowering'; swap();
  poseTimer = setTimeout(() => { pose = name; swap(); }, 260);
}
async function updatePose() {
  const { pomodoro } = await chrome.storage.local.get('pomodoro');
  const on = pomodoro?.phase === 'work' && pomodoro.endsAt > Date.now();
  setPose(on ? 'study' : 'up');
  clearTimeout(updatePose.t);
  if (on) updatePose.t = setTimeout(updatePose, pomodoro.endsAt - Date.now() + 300);
}
chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.pomodoro) updatePose(); });

// 평소 표정: 친한 친구 단계부터는 웃는 얼굴 (그림이 없으면 보통 얼굴)
let levelIndex = 0;
function setFace(name) {
  lifeOn = false;
  paintBlush();
  if (name === 'normal' && levelIndex >= 2) {
    showImage($('layer-face'), PORTRAIT.face.happy, () => lifeStart());
    return;
  }
  if (name === 'normal' || !PORTRAIT.face[name]) { lifeStart(); return; }
  showImage($('layer-face'), PORTRAIT.face[name], () => lifeStart());
}

// ---- 살아 있는 표정: 불규칙한 눈 깜빡임, 가끔 왼쪽 곁눈질, 말할 때 입 움직임 ----
// 기본 표정 그림일 때만 움직인다 (웃는 얼굴 같은 다른 표정 그림은 그대로 둔다).
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)');
let lifeOn = false; let lidState = 'open'; let gazeLeft = false; let gazeFlip = false; let mouthOpen = false;
let blinkTimer = 0; let gazeTimer = 0; let mouthTimers = [];
let lifeGen = 0; const preloaded = [];
const rnd = (a, b) => a + Math.random() * (b - a);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function eyeFile() {
  const E = PORTRAIT.poses[pose]?.noArms ? PORTRAIT.eyesNoArms : PORTRAIT.eyes; const left = gazeLeft;
  if (lidState === 'closed') return left && E.closedLeft ? E.closedLeft : E.closed;
  if (lidState === 'half') return left ? E.halfLeft : E.half;
  return left ? E.openLeft : E.open;
}
function paintLife() {
  const face = $('layer-face'); const mouth = $('layer-mouth');
  if (!lifeOn) { mouth.hidden = true; return; }
  const f = eyeFile();
  const src = chrome.runtime.getURL(`assets/${f}`);
  if (face.getAttribute('src') !== src) { face.hidden = false; face.onerror = () => { face.hidden = true; }; face.src = src; }
  const m = mouthOpen ? PORTRAIT.mouth.open : PORTRAIT.mouth.closed;
  const msrc = chrome.runtime.getURL(`assets/${m}`);
  mouth.hidden = false;
  mouth.onerror = () => { mouth.hidden = true; };
  if (mouth.getAttribute('src') !== msrc) mouth.src = msrc;
}
function lifeStart() {
  lifeOn = true; lidState = 'open'; mouthOpen = false; gazeFlip = false;
  lifeGen++; // 진행 중이던 깜빡임은 버린다
  // 눈·입 그림은 한 번만 미리 읽어 붙잡아 둔다 (오래 두면 캐시에서 빠져 첫 프레임이 튄다)
  if (!preloaded.length) {
    for (const f of Object.values(PORTRAIT.eyes).concat(Object.values(PORTRAIT.eyesNoArms), Object.values(PORTRAIT.mouth))) {
      const im = new Image(); im.src = chrome.runtime.getURL(`assets/${f}`);
      im.decode?.().catch(() => {});
      preloaded.push(im);
    }
  }
  paintLife();
  if (!blinkTimer) scheduleBlink();
  if (!gazeTimer) scheduleGaze();
}
async function blinkOnce() {
  const gen = lifeGen; const t0 = performance.now();
  // 뜸 → 반쯤 → 감음 → 반쯤 → 뜸. 눈동자 방향은 눈을 감은 순간에만 바뀐다 (휙 돌아가지 않고, 뜰 때 이미 그쪽을 보고 있다)
  for (const [st, ms] of [['half', rnd(45, 70)], ['closed', rnd(55, 95)], ['half', rnd(60, 90)], ['open', 0]]) {
    // 타이머가 밀렸거나(0.7초 넘김) 화면이 가려졌으면 반쯤 감은 채 멈추지 않고 바로 뜬 눈으로
    if (!lifeOn || gen !== lifeGen || document.hidden || performance.now() - t0 > 700) {
      if (gen === lifeGen) { lidState = 'open'; paintLife(); }
      return;
    }
    lidState = st;
    if (st === 'closed' && gazeFlip) { gazeLeft = !gazeLeft; gazeFlip = false; scheduleGaze(); }
    paintLife();
    if (ms) await wait(ms);
  }
}
function scheduleBlink() {
  // 2~6초 사이 제멋대로. 가끔(약 18%) 연달아 두 번 깜빡인다
  clearTimeout(blinkTimer);
  blinkTimer = setTimeout(async () => {
    blinkTimer = 0;
    if (lifeOn && !REDUCED.matches && !document.hidden) {
      await blinkOnce();
      if (Math.random() < 0.18) { await wait(rnd(110, 200)); await blinkOnce(); }
    }
    scheduleBlink();
  }, rnd(2200, 6200));
}
// 가려진 동안엔 깜빡임을 멈추고, 다시 보이면 뜬 눈에서 새로 시작한다 (밀린 타이머가 한꺼번에 터지지 않게)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    clearTimeout(blinkTimer); blinkTimer = 0; lifeGen++;
    if (lifeOn) { lidState = 'open'; gazeFlip = false; paintLife(); }
  } else if (lifeOn && !blinkTimer) {
    lidState = 'open'; paintLife(); scheduleBlink();
  }
});
// 왼쪽 보기는 가끔만: 10~25초 뒤 다음 깜빡임에서 왼쪽으로 옮기고, 6~14초(그 사이 몇 번 깜빡인 뒤) 또 한 번 깜빡이며 정면으로 돌아온다
function scheduleGaze() {
  clearTimeout(gazeTimer);
  gazeTimer = setTimeout(() => { gazeTimer = 0; if (!REDUCED.matches) gazeFlip = true; }, gazeLeft ? rnd(6000, 14000) : rnd(10000, 25000));
}
// 말할 때: 글자 수에 맞춰 입을 여닫되 박자는 불규칙하게, 쉼표·마침표에서는 입을 다물고 잠깐 쉰다
function talkMouth(text) {
  mouthTimers.forEach(clearTimeout); mouthTimers = [];
  mouthOpen = false; paintLife();
  if (REDUCED.matches || !text) return;
  braidMove = true; paintBraid();
  const chars = [...String(text)].slice(0, 90);
  let t = 0;
  const at = (ms, open) => mouthTimers.push(setTimeout(() => { mouthOpen = open && lifeOn; paintLife(); }, ms));
  for (let i = 0; i < chars.length; i += Math.round(rnd(1, 2))) {
    const c = chars[i];
    if (/[.,!?…~]|\n/.test(c)) { at(t, false); t += rnd(240, 380); continue; }
    if (/\s/.test(c)) continue;
    at(t, true); t += rnd(70, 135);
    at(t, false); t += rnd(55, 115);
  }
  at(t + 40, false);
  mouthTimers.push(setTimeout(() => { braidMove = false; paintBraid(); }, t + 400));
}

// ---- 호감도는 숫자로 보여 주지 않고, 표정으로만 드러난다 ----
async function renderPetStatus() {
  const pet = await loadPet();
  const level = levelOf(pet.affection);
  const changed = level.index !== levelIndex;
  levelIndex = level.index;
  if (changed) setFace('normal');
}


// ---- 초상화·프로필 그림 끌어내기 막기 (누르기·쓰다듬기는 그대로) ----
document.addEventListener('dragstart', (e) => {
  const el = e.target instanceof Element ? e.target : e.target?.parentElement;
  if (el?.closest('#portrait, .dm-av, .pf-av')) e.preventDefault();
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
  // 쓰다듬는 표정 (팔 포즈에 맞는 그림) + 홍조 + 땋은 머리가 살짝 움직임
  lifeOn = false; petting = true; braidMove = true;
  showImage($('layer-face'), PORTRAIT.poses[pose].noArms ? PORTRAIT.pettedNoArms : PORTRAIT.petted, () => setFace('normal'));
  paintBlush(); paintBraid();
  setTimeout(() => { petting = false; braidMove = false; paintBlush(); paintBraid(); }, 2000);
  const heart = $('portrait-heart');
  if (heart) { heart.hidden = false; setTimeout(() => { heart.hidden = true; }, 1500); }
  setTimeout(() => setFace('normal'), 2000);
}

// ---- 대사 ----
function say(text, { talking = true, reason = '', note = '' } = {}) {
  setThinking(false);
  $('speech').textContent = text;
  $('speech-choices').innerHTML = '';
  $('speech-mem')?.remove();
  const extra = reason ? `원인: ${reason}` : note;
  $('speech-reason').hidden = !extra;
  $('speech-reason').textContent = extra;
  setFace('normal');
  if (talking) talkMouth(text);
}

// ---- 생각 말풍선: AI에게 물어보는 동안만 (서비스 워커가 session 'aiThinking'을 켜고 끈다) ----
// word: Gemini에 물어보는 중이면 "음..", 내 컴퓨터(규칙·분류 모델·무료 검색)에서 처리 중이면 "흐음.."
function setThinking(on, word = '음..') {
  const box = $('speech-box');
  if (on && box.classList.contains('thinking')) { const tt = box.querySelector('.think-text'); if (tt) tt.textContent = word; return; }
  if (box.classList.contains('thinking') === on) return;
  box.classList.toggle('thinking', on);
  if (logOpen) showTyping(on);
  // 생각 말풍선이 꺼지지 않고 남는 일이 없게: 켜진 지 80초가 지나면 스스로 끈다 (서비스 워커가 꺼짐 신호를 못 보냈을 때)
  clearTimeout(setThinking.guard);
  if (on) setThinking.guard = setTimeout(() => { if (box.classList.contains('thinking')) { setThinking(false); say('응답이 오지 않았습니다. 잠시 후 다시 시도해 주십시오.', { talking: false }); } }, 80000);
  if (on) {
    $('speech').innerHTML = '<span class="think-dots"><i></i><i></i><i></i></span><span class="think-text">' + word + '</span>';
    $('speech-choices').innerHTML = '';
    $('speech-reason').hidden = true;
    $('speech-mem')?.remove();
  }
}

// ---- "기억해 둘게요" 칩: AI가 사용자에 대한 사실을 기억하거나 지웠을 때 말풍선 아래에 붙는다 ----
// mem = { added: [{id,text}], removed: [{id,text,at}] } (background/user-memory.js applyMemory 결과)
function showMemory(mem) {
  $('speech-mem')?.remove();
  if (!mem || !(mem.added?.length || mem.removed?.length)) return;
  const fresh = mem.added?.length ? mem.added : mem.removed;
  const label = !mem.added?.length ? '잊었어요' : mem.removed?.length ? '기억을 고쳤어요' : '기억해 둘게요';
  const el = document.createElement('div');
  el.id = 'speech-mem';
  el.className = `mem-chip${mem.added?.length ? '' : ' forgot'}`;
  el.innerHTML = `<span class="mem-ic">${iconSvg('bookmarks', 13, 2)}</span>
    <span class="mem-body"><b>${label}</b><span class="mem-t">${esc(fresh.map((m) => m.text).join(' · '))}</span></span>
    <button type="button" class="mem-btn mem-undo">취소</button>
    <button type="button" class="mem-btn mem-open" title="기억 목록 보기" aria-label="기억 목록 보기"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9.5 6 6 6-6 6"/></svg></button>`;
  el.addEventListener('click', (e) => e.stopPropagation()); // 말풍선 클릭(지난 대화 열기)으로 번지지 않게
  el.querySelector('.mem-undo').onclick = async () => {
    await undoMemory(mem).catch(() => {});
    el.classList.add('done');
    el.querySelector('.mem-body').innerHTML = '<b>취소했어요</b><span class="mem-t">기억을 원래대로 돌렸어요</span>';
    el.querySelectorAll('.mem-btn').forEach((b) => b.remove());
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 200); }, 1400);
  };
  el.querySelector(".mem-open").onclick = () => showSettings(true, 'memory');
  $('speech-reason').after(el);
}
chrome.storage.onChanged.addListener((c, area) => {
  if (area !== 'session' && area !== 'local') return;
  if (!c.aiThinking) return;
  if (c.aiThinking.newValue) setThinking(true, '음..'); // Gemini를 실제로 부르는 순간부터
  else if (!pendingLocalThink) setThinking(false);
});

// 노래 찾기: 먼저 나온 곡만 말하고 "더 확인하고 있습니다"로 끝났던 말을 다 찾은 뒤의 최종 문구로 바꾼다 (말풍선 + 대화 기록의 그 줄. 줄이 아직 없으면 false)
const SONG_PENDING = /더 확인하고 있습니다/;
const SONG_ANY = /노래를 찾지 못했습니다|일 수도 있습니다\. 가사가|입니다\. 카드에|먼저 나왔습니다/; // "AI로 더 찾기" 뒤에 바꿔 쓸 이전 노래 답
let songFinalReply = ''; // 대화 기록에 줄이 쓰이기 전에 최종 결과가 먼저 온 경우
async function applySongFinal(reply, replace = false) {
  const was = replace ? SONG_ANY : SONG_PENDING;
  if (replace || SONG_PENDING.test($('speech').textContent)) say(reply);
  const { chatLog = [] } = await chrome.storage.local.get('chatLog');
  let i = -1;
  chatLog.forEach((m, k) => { if (m.who !== 'user' && was.test(m.text)) i = k; });
  if (i < 0) return false;
  chatLog[i] = { ...chatLog[i], text: reply };
  await chrome.storage.local.set({ chatLog });
  if (logOpen) renderLog();
  return true;
}
onSongFinal(async (reply, _song, replace) => { if (!(await applySongFinal(reply, replace)) && !replace) songFinalReply = reply; });

// ---- 대화 기록 (chrome.storage.local 'chatLog') ----
async function addLog(who, text) {
  const { chatLog = [] } = await chrome.storage.local.get('chatLog');
  chatLog.push({ who, text, time: Date.now() });
  await chrome.storage.local.set({ chatLog: chatLog.slice(-CHAT_LOG_MAX) });
  if (logOpen) renderLog();
}

// 프로필 사진: 초상화 그림이 있으면 그걸 동그랗게 잘라서, 없으면 캐릭터 이모지
function avatarHTML() {
  const imgs = ['layer-body', 'layer-face', 'layer-mouth', 'layer-pin'].map((id) => $(id)).filter((im) => im?.src && im.naturalWidth && !im.hidden);
  if (imgs.length) return imgs.map((im) => `<img src="${im.src}" alt="" draggable="false">`).join('');
  return `<span class="dm-ic">${iconSvg('bot', 18, 1.8)}</span>`;
}
const dayKey = (t) => new Date(t).toDateString();
const dayLabelKo = (t) => new Date(t).toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' });
const hm = (t) => new Date(t).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' });

// 지난 대화: 인스타 DM·카톡처럼. 날짜 구분선, 같은 사람 연속 말은 한 묶음(프사·이름은 첫 말에만, 시간은 마지막 말 옆에만)
async function renderLog() {
  const { chatLog = [] } = await chrome.storage.local.get('chatLog');
  const list = $('chat-log-list');
  document.querySelector('.dm-av-head').innerHTML = avatarHTML();
  list.innerHTML = '';
  if (!chatLog.length) {
    list.innerHTML = `<div class="dm-empty"><span class="dm-av dm-av-big">${avatarHTML()}</span><b>Ok87</b><p>아직 나눈 대화가 없어요.<br>아래 입력창에 말을 걸어 보세요!</p></div>`;
    return;
  }
  const same = (a, b) => a && b && a.who === b.who && dayKey(a.time) === dayKey(b.time) && Math.abs(b.time - a.time) < 3 * 60e3;
  chatLog.forEach((item, i) => {
    const prev = chatLog[i - 1];
    const next = chatLog[i + 1];
    if (!prev || dayKey(prev.time) !== dayKey(item.time)) {
      const sep = document.createElement('div');
      sep.className = 'dm-date';
      sep.textContent = dayLabelKo(item.time);
      list.appendChild(sep);
    }
    const first = !same(prev, item);
    const last = !same(item, next);
    const bot = item.who !== 'user';
    const row = document.createElement('div');
    row.className = `dm-row ${bot ? 'bot' : 'user'}${first ? ' first' : ''}${last ? ' last' : ''}`;
    row.innerHTML = bot
      ? `<span class="dm-av">${first ? avatarHTML() : ''}</span><div class="dm-col">${first ? '<span class="dm-name">Ok87</span>' : ''}<div class="dm-line"><span class="dm-bubble"></span>${last ? '<span class="dm-time"></span>' : ''}</div></div>`
      : `<div class="dm-col"><div class="dm-line">${last ? '<span class="dm-time"></span>' : ''}<span class="dm-bubble"></span></div></div>`;
    row.querySelector('.dm-bubble').textContent = item.text;
    if (last) row.querySelector('.dm-time').textContent = hm(item.time);
    list.appendChild(row);
  });
  if ($('speech-box').classList.contains('thinking')) showTyping(true);
  list.scrollTop = list.scrollHeight; // 가장 최근 대화가 보이게 아래로
}
// AI가 생각하는 동안 대화창 맨 아래에 "입력 중…" 말풍선
function showTyping(on) {
  const list = $('chat-log-list');
  list.querySelector('.dm-typing')?.remove();
  if (!on) return;
  const row = document.createElement('div');
  row.className = 'dm-row bot first last dm-typing';
  row.innerHTML = `<span class="dm-av">${avatarHTML()}</span><div class="dm-col"><div class="dm-line"><span class="dm-bubble"><span class="think-dots"><i></i><i></i><i></i></span></span></div></div>`;
  list.appendChild(row);
  list.scrollTop = list.scrollHeight;
}

// 지난 대화창 열기/닫기: 캐릭터 영역이 아래 카드 영역까지 부드럽게 늘어나고, 그 위를 메신저가 덮는다
let logOpen = false;
async function setLogOpen(open) {
  if (open === logOpen) return;
  logOpen = open;
  const ch = $('character');
  const log = $('chat-log');
  const from = ch.offsetHeight;
  if (open) {
    await renderLog();
    const to = from + $('content').offsetHeight;
    ch.style.height = `${from}px`;
    ch.getBoundingClientRect();
    ch.style.height = `${Math.max(to, 320)}px`;
    log.classList.add('open');
    log.setAttribute('aria-hidden', 'false');
    $('chat-log-list').scrollTop = $('chat-log-list').scrollHeight;
  } else {
    log.classList.remove('open');
    log.setAttribute('aria-hidden', 'true');
    // 원래 높이(말풍선 + 초상화)로 돌아간 뒤 고정 높이를 푼다
    ch.style.height = 'auto';
    const natural = ch.offsetHeight;
    ch.style.height = `${from}px`;
    ch.getBoundingClientRect();
    ch.style.height = `${natural}px`;
    setTimeout(() => { if (!logOpen) ch.style.height = ''; }, 450);
  }
}
$('speech-box').addEventListener('click', () => setLogOpen(true));

// ---- 초상화 접기 / 펼치기 ('portraitFolded'에 기억) ----
// 접으면 그림이 살짝 줄며 흐려진 채 위로 말려 들어가고, 손잡이에 작은 얼굴이 동그랗게 남는다
function applyPortraitFold(folded, { animate = true } = {}) {
  const ch = $('character');
  const btn = $('btn-portrait');
  if (!animate) ch.classList.add('pf-instant');
  if (folded) btn.querySelector('.pf-av').innerHTML = avatarHTML();
  ch.classList.toggle('folded', folded);
  btn.setAttribute('aria-expanded', String(!folded));
  btn.title = folded ? '초상화 펼치기' : '초상화 접기';
  btn.setAttribute('aria-label', btn.title);
  if (!animate) requestAnimationFrame(() => requestAnimationFrame(() => ch.classList.remove('pf-instant')));
}
$('btn-portrait').addEventListener('click', async (e) => {
  e.stopPropagation();
  if (logOpen) return;
  const folded = !$('character').classList.contains('folded');
  applyPortraitFold(folded);
  await chrome.storage.local.set({ portraitFolded: folded });
});
chrome.storage.local.get('portraitFolded').then(({ portraitFolded }) => applyPortraitFold(Boolean(portraitFolded), { animate: false }));
// 접힌 손잡이의 작은 얼굴은 그림이 바뀌면(날씨 옷 등) 따라 바뀐다
['layer-body', 'layer-face', 'layer-mouth', 'layer-pin'].forEach((id) => $(id).addEventListener('load', () => {
  if ($('character').classList.contains('folded')) $('btn-portrait').querySelector('.pf-av').innerHTML = avatarHTML();
}));
// 펼친 대화창은 아무 데나 누르면 접힌다 (버튼·링크 누르기, 글자 드래그로 고르기는 빼고)
$('chat-log').addEventListener('click', (e) => {
  if (e.target.closest('button, a, input, textarea, .dm-head')) return;
  if (String(window.getSelection?.() || '').trim()) return;
  setLogOpen(false);
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && logOpen) setLogOpen(false); });
$('btn-close-log').addEventListener('click', (e) => { e.stopPropagation(); setLogOpen(false); });
$('btn-clear-log').addEventListener('click', async (e) => {
  e.stopPropagation();
  if (!(await okConfirm('지난 대화를 모두 지울까요?', { ok: '모두 지우기', danger: true }))) return;
  await chrome.storage.local.set({ chatLog: [] });
  renderLog();
});

// ---- 기능 카드 그리기 ----
// 기본은 대화만 보인다. 카드는 ① 설정에서 고정한 기능, ② 대화에서 쓴 기능(✕로 닫기), ③ 진행 중인 포모도로만 그린다.
const opened = []; // 대화나 🧰 버튼으로 연 카드 (최근 것이 위)

function renderModules(settings) {
  const box = $('modules');
  box.innerHTML = '';
  const pinned = (m) => Boolean(settings.pinned[m.id]);

  // 🧰 기능 서랍: 패널 맨 위 남색 판. 쓰는 중인 기능이 맨 앞 줄, 펼치면 묶음별 아이콘 격자
  box.appendChild(renderLauncher(settings, pinned));

  const pomodoro = MODULES.find((m) => m.id === 'pomodoro');
  const order = [
    pomodoro, // 진행 중일 때만 내용이 생긴다
    ...opened.map((id) => MODULES.find((m) => m.id === id)).filter((m) => m && !pinned(m)),
    ...MODULES.filter((m) => pinned(m) && m.id !== 'pomodoro')
  ];
  for (const mod of order) {
    const section = document.createElement('section');
    section.id = `module-${mod.id}`;
    if (opened.includes(mod.id) && !pinned(mod)) {
      section.className = 'hidden-module';
      const close = document.createElement('button');
      close.className = 'hidden-close';
      close.title = '닫기';
      close.innerHTML = iconSvg('close', 14, 2);
      close.onclick = () => toggleCard(mod.id);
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

// 켜진 기능 카드로 스르륵 이동하고, 도착하면 카드가 살짝 반짝인다
function goToCard(id) {
  const card = $(`module-${id}`);
  if (!card) return;
  card.scrollIntoView({ behavior: 'smooth', block: 'start' });
  // 'flash'는 단어 카드 이름과 겹쳐 글씨가 하얘졌었다 → 따로 이름을 쓰고 끝나면 뗀다
  card.classList.remove('card-arrive');
  void card.offsetWidth;
  card.classList.add('card-arrive');
  clearTimeout(card._arriveT);
  card._arriveT = setTimeout(() => card.classList.remove('card-arrive'), 1300);
}

// ---- 기능 서랍 (아이폰 홈 화면처럼 둥근 아이콘 격자) ----
// 판에 보이는 건 자주 쓰는 기능만 (config/features.js). 가끔 쓰는 기능은 판 대신 비서·/ 명령어·검색으로 연다.
const APP_GROUPS = BOARD_GROUPS;
// 아이콘 밑에 들어갈 짧은 이름과 아이콘 (모듈에 아이콘이 없으면 여기 것)
const APP_LOOK = {
  summary: ['📄', '페이지 요약'],
  todo: ['📝', '할 일'], habits: ['✅', '습관'], schedule: ['📌', '일정'], packing: ['🎒', '준비물'],
  tabs: ['🗂️', '탭'], bookmarks: ['🔖', '북마크'], sessions: ['💾', '세션'], readlater: ['📚', '나중에'],
  downloads: ['📥', '다운로드'], weather: ['🌤️', '날씨'], exchange: ['💱', '환율'], dictionary: ['📖', '사전'],
  memo: ['🗒️', '메모'], limiter: ['⏱️', '시간제한'], timer: ['⏲️', '타이머'],
  vocab: ['📒', '단어장'], calc: ['🧮', '계산기'], wrongnote: ['❌', '오답노트'], studylog: ['📊', '공부기록'],
  charcount: ['✍️', '글자 수'], cite: ['🔗', '출처'], units: ['📏', '단위'], dday: ['📆', 'D-day'], volume: ['🎚️', '탭 볼륨'],
  color: ['🎨', '색 추출'], highlights: ['🖍️', '형광펜'], clipboard: ['📋', '클립보드'], report: ['📈', '리포트'],
  mindmap: ['🧠', '마인드맵']
};
let launcherSlide = null; // 지금 보고 있는 칸 (다시 그려도 유지)
let launcherAt = null; // 지금 보는 묶음 이름·몇 번째 칸 (즐겨찾기 수가 바뀌어도 같은 묶음에 머물게)
let launcherSearch = { open: false, q: '', focus: false }; // 아래로 끌어서 연 검색 (다시 그려도 유지)
// 검색에 걸리는 다른 말 (영어·비슷한 말)
const SEARCH_WORDS = {
  summary: '페이지 요약 정리 웹페이지 summary',
  todo: '할일 투두 todo task', habits: '습관 habit 루틴', schedule: '일정 캘린더 달력 calendar', packing: '준비물 짐 체크리스트',
  tabs: '탭 정리 tab', bookmarks: '북마크 즐겨찾기 bookmark', sessions: '세션 탭저장 session', readlater: '나중에 읽기 read later',
  downloads: '다운로드 파일 download', weather: '날씨 기온 weather', exchange: '환율 달러 엔화 돈 exchange', dictionary: '사전 번역 뜻 영어 dictionary translate',
  memo: '메모 노트 memo note 그림 이미지 사진 저장 jpg png 변환 표 테이블 table image', limiter: '시간제한 차단 사이트 limit', timer: '타이머 알람 시간 timer', vocab: '단어장 영단어 단어 voca word',
  calc: '계산기 계산 calculator', wrongnote: '오답노트 오답 틀린문제', studylog: '공부기록 통계 집중시간 study', charcount: '글자수 글자 세기 자소서 count',
  cite: '출처 인용 참고문헌 apa mla cite', units: '단위변환 단위 길이 무게 unit', dday: '디데이 d-day 시험 마감', volume: '볼륨 소리 음량 음소거 volume',
  color: '색 추출 스포이드 컬러 hex rgb color picker', highlights: '형광펜 하이라이트 밑줄 highlight', clipboard: '클립보드 복사 기록 붙여넣기 clipboard',
  report: '오늘의 리포트 하루 정리 통계 집중 사이트 report',
  mindmap: '마인드맵 마맵 생각정리 브레인스토밍 가지 mindmap mind map'
};
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const choOf = (str) => [...str].map((c) => { const k = c.charCodeAt(0) - 0xac00; return k >= 0 && k < 11172 ? CHO[Math.floor(k / 588)] : c; }).join('');
function searchMatch(mod, q) {
  const [, label] = APP_LOOK[mod.id] || [null, mod.name];
  const hay = [label, mod.name, mod.id, SEARCH_WORDS[mod.id] || ''].join(' ').toLowerCase().replace(/\s+/g, '');
  const k = q.toLowerCase().replace(/\s+/g, '');
  if (!k) return true;
  return /^[ㄱ-ㅎ]+$/.test(k) ? choOf(hay).includes(k) : hay.includes(k);
}

function renderLauncher(settings, pinned) {
  const wrap = document.createElement('section');
  wrap.id = 'launcher';
  // 페이지 요약은 카드가 아니라 누르면 바로 요약하는 '단축 앱'
  const usable = [...MODULES.filter((m) => m.id !== 'pomodoro'), { id: 'summary', name: '페이지 요약', run: () => summarizeNow() }];
  const isOn = (m) => opened.includes(m.id) || pinned(m);
  const inUse = usable.filter(isOn);
  // 즐겨찾기: 별표한 순서대로. 아이콘을 길게 누르거나 오른쪽 클릭하면 넣고 뺀다
  const favIds = (settings.favorites || []).filter((id) => usable.some((m) => m.id === id));
  const isFav = (m) => favIds.includes(m.id);
  const favs = favIds.map((id) => usable.find((m) => m.id === id));

  const app = (mod, i) => {
    const [icon, label] = APP_LOOK[mod.id] || [mod.icon || '🧩', mod.name]; // 이모지는 아이콘이 없을 때만
    const b = document.createElement('button');
    b.className = 'app';
    b.dataset.id = mod.id;
    b.style.setProperty('--i', i); // 통통통 차례로 튀어나오는 순서
    b.title = pinned(mod) ? `${mod.name} (설정에서 늘 띄워 둠)` : mod.name;
    b.innerHTML = '<span class="app-icon"></span><span class="app-label"></span>';
    b.querySelector('.app-icon').innerHTML = iconSvg(hasIcon(mod.id) ? mod.id : 'app', 24);
    b.querySelector('.app-label').textContent = label;
    b.classList.toggle('fav', isFav(mod));
    if (isFav(mod)) b.querySelector('.app-icon').insertAdjacentHTML('beforeend', `<i class="app-star">${iconSvg('star', 10, 2)}</i>`);
    // 길게 누르기(0.45초) 또는 오른쪽 클릭 = 즐겨찾기 넣기/빼기
    let lp = null;
    const lpCancel = () => { clearTimeout(lp?.t); lp = null; b.classList.remove('pressing'); };
    b.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      lp = { x: e.clientX, y: e.clientY, t: setTimeout(() => { b.dataset.longPressed = '1'; lpCancel(); toggleFavorite(mod.id); }, 450) };
      b.classList.add('pressing');
    });
    b.addEventListener('pointermove', (e) => { if (lp && Math.hypot(e.clientX - lp.x, e.clientY - lp.y) > 6) lpCancel(); });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, lpCancel);
    b.addEventListener('contextmenu', (e) => { e.preventDefault(); toggleFavorite(mod.id); });
    b.addEventListener('click', (e) => { if (b.dataset.longPressed) { delete b.dataset.longPressed; e.stopImmediatePropagation(); e.preventDefault(); } }, true);
    if (mod.run) { b.onclick = mod.run; return b; }
    b.classList.toggle('on', isOn(mod));
    // 꺼져 있으면 누르면 켜기. 켜져 있으면 한 번 = 그 카드로 이동, 두 번(더블클릭) = 끄기
    let clickTimer = null;
    b.onclick = () => {
      // 색 추출처럼 누르자마자 동작하는 기능: 동작부터 (스포이드는 누른 순간에 열어야 함) + 카드
      if (mod.launch) { mod.launch(); if (!isOn(mod)) toggleCard(mod.id); else goToCard(mod.id); return; }
      if (!isOn(mod)) { toggleCard(mod.id); return; }
      clearTimeout(clickTimer);
      clickTimer = setTimeout(() => { goToCard(mod.id); chrome.runtime.sendMessage({ type: 'PATTERN_USE', ids: [mod.id] }).catch(() => {}); }, 230); // 더블클릭인지 잠깐 기다림
    };
    b.ondblclick = () => {
      clearTimeout(clickTimer);
      if (!isOn(mod)) return;
      if (pinned(mod)) { goToCard(mod.id); say('이 기능은 설정에서 "늘 띄워 둘 기능"으로 지정되어 있어 여기서는 끌 수 없습니다.', { talking: false }); return; }
      toggleCard(mod.id);
    };
    return b;
  };

  // 묶음: 즐겨찾기 · 켜짐 + 계획·공부·도구 (판에 없는 기능은 '켜짐'·검색에서만 보인다)
  const groups = [
    { name: '즐겨찾기', fav: true, mods: favs },
    { name: '켜짐', mods: inUse },
    ...APP_GROUPS.map((g) => ({ name: g.name, mods: g.ids.map((id) => usable.find((m) => m.id === id)).filter(Boolean) }))
  ].filter((g, i) => i <= 1 || g.mods.length);

  // 한 줄에 들어가는 개수만큼 잘라서 칸(slide)을 만든다. 넘치면 같은 묶음 안에서 < > 로 넘긴다.
  const width = ($('content')?.clientWidth || 340) - 16 - 20 - 48; // 패널 여백·판 여백·화살표 자리
  const PER = Math.max(3, Math.min(5, Math.floor(width / 58)));
  const slides = []; // { g: 묶음 번호, part: 몇 번째 칸, parts: 칸 수, mods }
  groups.forEach((g, gi) => {
    const parts = Math.max(1, Math.ceil(g.mods.length / PER));
    for (let p = 0; p < parts; p++) slides.push({ g: gi, part: p, parts, mods: g.mods.slice(p * PER, p * PER + PER) });
  });
  const firstOf = (gi) => slides.findIndex((s) => s.g === gi);
  const gIdx = launcherAt ? groups.findIndex((g) => g.name === launcherAt.name) : -1;
  if (gIdx >= 0) { // 다시 그려도 보던 묶음에 그대로 (즐겨찾기 수가 바뀌어 칸 번호가 밀려도)
    const parts = slides.filter((s) => s.g === gIdx).length;
    launcherSlide = firstOf(gIdx) + Math.min(launcherAt.part, parts - 1);
  } else if (launcherSlide === null || launcherSlide >= slides.length) launcherSlide = favs.length ? 0 : inUse.length ? firstOf(1) : firstOf(2);

  // 위: 묶음 이름 탭 (흰 알약이 미끄러지며 따라감)
  const tabs = document.createElement('div');
  tabs.className = 'lp-tabs';
  tabs.style.setProperty('--n', groups.length);
  tabs.innerHTML = '<span class="lp-pill"></span>';
  groups.forEach((g, i) => {
    const t = document.createElement('button');
    t.className = 'lp-tab';
    t.textContent = g.name;
    if (g.fav) { t.classList.add('lp-tab-fav'); t.innerHTML = iconSvg('star', 15, 2); t.title = '즐겨찾기'; t.setAttribute('aria-label', '즐겨찾기'); }
    if (i === 1 && inUse.length) {
      const c = document.createElement('span');
      c.className = 'lp-badge';
      c.textContent = inUse.length;
      t.appendChild(c);
    }
    t.onclick = () => go(firstOf(i));
    tabs.appendChild(t);
  });

  // 가운데: 칸들이 옆으로 나란히 놓인 띠 + 양옆 < > 화살표
  const stage = document.createElement('div');
  stage.className = 'lp-stage';
  const prev = document.createElement('button');
  prev.className = 'lp-arrow prev';
  prev.setAttribute('aria-label', '이전');
  prev.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const next = document.createElement('button');
  next.className = 'lp-arrow next';
  next.setAttribute('aria-label', '다음');
  next.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const view = document.createElement('div');
  view.className = 'lp-view';
  const track = document.createElement('div');
  track.className = 'lp-track';
  slides.forEach((sl) => {
    const page = document.createElement('div');
    page.className = 'lp-page';
    if (sl.mods.length) {
      const grid = document.createElement('div');
      grid.className = 'app-grid';
      grid.style.setProperty('--per', PER);
      sl.mods.forEach((m, i) => grid.appendChild(app(m, i)));
      page.appendChild(grid);
    } else {
      page.innerHTML = groups[sl.g].fav
        ? `<p class="launcher-hint fav-hint">${iconSvg('star', 14, 2)}<span>아이콘을 길게 누르면 여기 모여요</span></p>`
        : '<p class="launcher-hint">켜 둔 기능이 없어요. 옆 탭에서 골라 보세요.</p>';
    }
    track.appendChild(page);
  });
  view.appendChild(track);
  stage.append(prev, view, next);
  prev.onclick = () => go(launcherSlide - 1);
  next.onclick = () => go(launcherSlide + 1);

  // 아래: 점 — 묶음 안에 칸이 여러 개면 그 칸들, 아니면 묶음들
  const dots = document.createElement('div');
  dots.className = 'lp-dots';

  function renderDots() {
    const cur = slides[launcherSlide];
    dots.innerHTML = '';
    const inner = cur.parts > 1;
    const count = inner ? cur.parts : groups.length;
    for (let i = 0; i < count; i++) {
      const d = document.createElement('button');
      d.className = 'lp-dot';
      d.classList.toggle('active', inner ? i === cur.part : i === cur.g);
      d.setAttribute('aria-label', inner ? `${groups[cur.g].name} ${i + 1}쪽` : `${groups[i].name}`);
      d.onclick = () => go(inner ? firstOf(cur.g) + i : firstOf(i));
      dots.appendChild(d);
    }
    dots.classList.toggle('inner', inner);
  }

  function go(i, animate = true) {
    launcherSlide = Math.max(0, Math.min(slides.length - 1, i));
    const cur = slides[launcherSlide];
    launcherAt = { name: groups[cur.g].name, part: cur.part };
    track.classList.toggle('no-anim', !animate);
    track.style.transform = `translateX(${-launcherSlide * 100}%)`;
    tabs.style.setProperty('--k', cur.g);
    tabs.querySelectorAll('.lp-tab').forEach((t, k) => t.classList.toggle('active', k === cur.g));
    // 화살표는 그 묶음 안에 칸이 더 있을 때만
    stage.classList.toggle('has-more', cur.parts > 1);
    prev.disabled = cur.part === 0;
    next.disabled = cur.part === cur.parts - 1;
    renderDots();
    track.querySelectorAll('.lp-page').forEach((pg, k) => {
      const active = k === launcherSlide;
      if (active && animate) { pg.classList.remove('arrive'); void pg.offsetWidth; } // 아이콘 통통통 다시
      pg.classList.toggle('arrive', active);
    });
  }

  // 판을 옆으로 밀어서 넘기기 (마우스·터치) + 가로 휠
  let drag = null;
  view.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y: e.clientY, dx: 0, w: view.clientWidth, moved: false };
  });
  view.addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (!e.buttons) { end(); return; } // 버튼을 판 밖에서 뗐으면 (pointerup을 못 받음) 여기서 끝낸다
    drag.dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.moved) {
      if (Math.abs(drag.dx) < 6 && Math.abs(dy) < 6) return;
      // 위아래로 더 많이 움직였으면 검색 끌기에 맡긴다 (판은 움직이지 않음)
      if (Math.abs(dy) >= Math.abs(drag.dx)) { drag = null; return; }
      drag.moved = true;
      view.setPointerCapture(e.pointerId);
    }
    const edge = (launcherSlide === 0 && drag.dx > 0) || (launcherSlide === slides.length - 1 && drag.dx < 0);
    const dx = edge ? drag.dx * 0.3 : drag.dx; // 끝에서는 고무줄처럼 덜 따라옴
    track.classList.add('no-anim');
    track.style.transform = `translateX(calc(${-launcherSlide * 100}% + ${dx}px))`;
  });
  function end() {
    if (!drag) return;
    const { dx, moved, w } = drag;
    drag = null;
    if (!moved) return;
    view.dataset.justDragged = '1';
    setTimeout(() => { delete view.dataset.justDragged; }, 0);
    const step = Math.abs(dx) > Math.min(60, w * 0.18) ? (dx < 0 ? 1 : -1) : 0;
    go(launcherSlide + step);
  }
  view.addEventListener('pointerup', end);
  view.addEventListener('pointercancel', end);
  view.addEventListener('lostpointercapture', end);
  view.addEventListener('click', (e) => { if (view.dataset.justDragged) { e.stopPropagation(); e.preventDefault(); } }, true);
  let wheelLock = 0;
  view.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaX) < Math.abs(e.deltaY) || Math.abs(e.deltaX) < 20 || Date.now() < wheelLock) return;
    e.preventDefault();
    wheelLock = Date.now() + 500;
    go(launcherSlide + (e.deltaX > 0 ? 1 : -1));
  }, { passive: false });

  // 탭의 흰 알약을 잡고 끌어도 넘어간다 (알약과 칸이 손을 따라오다 가까운 묶음에 착)
  let tdrag = null;
  tabs.addEventListener('pointerdown', (e) => {
    tdrag = { x: e.clientX, k0: slides[launcherSlide].g, k: slides[launcherSlide].g, moved: false, w: (tabs.clientWidth - 6) / groups.length };
  });
  tabs.addEventListener('pointerdown', (e) => { tdrag && (tdrag.y = e.clientY); });
  tabs.addEventListener('pointermove', (e) => {
    if (!tdrag) return;
    if (!e.buttons) { tend(); return; } // 탭 밖에서 버튼을 뗀 경우: 남아 있던 끌기를 버린다 (예전엔 마우스만 올려도 알약이 따라옴)
    const dx = e.clientX - tdrag.x;
    const dy = e.clientY - (tdrag.y ?? e.clientY);
    if (!tdrag.moved && Math.abs(dx) < 5 && Math.abs(dy) < 5) return;
    if (!tdrag.moved && Math.abs(dy) >= Math.abs(dx)) { tdrag = null; return; } // 위아래 끌기 = 검색 열기 쪽
    if (!tdrag.moved) { tdrag.moved = true; tabs.setPointerCapture(e.pointerId); tabs.classList.add('dragging'); track.classList.add('no-anim'); }
    tdrag.k = Math.max(0, Math.min(groups.length - 1, tdrag.k0 + dx / tdrag.w));
    tabs.style.setProperty('--k', tdrag.k);
    // 묶음 사이 위치를 칸 위치로 바꿔서 띠도 같이 움직임
    const lo = Math.floor(tdrag.k); const hi = Math.min(groups.length - 1, lo + 1);
    const pos = firstOf(lo) + (firstOf(hi) - firstOf(lo)) * (tdrag.k - lo);
    track.style.transform = `translateX(${-pos * 100}%)`;
  });
  function tend() {
    if (!tdrag) return;
    const { moved, k } = tdrag;
    tdrag = null;
    tabs.classList.remove('dragging');
    if (!moved) return;
    tabs.dataset.justDragged = '1';
    setTimeout(() => { delete tabs.dataset.justDragged; }, 0);
    go(firstOf(Math.round(k)));
  }
  tabs.addEventListener('pointerup', tend);
  tabs.addEventListener('pointercancel', tend);
  tabs.addEventListener('lostpointercapture', tend);
  tabs.addEventListener('click', (e) => { if (tabs.dataset.justDragged) { e.stopPropagation(); e.preventDefault(); } }, true);

  // ── 검색: 평소엔 숨어 있고, 판을 아래로 끌면 (폰 알림창처럼) 스르륵 나온다 ──
  const search = document.createElement('div');
  search.className = 'lp-search';
  search.innerHTML = `<label class="lp-search-in">
      <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="2.4"/><path d="M16 16l4.5 4.5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>
      <input type="text" placeholder="기능 찾기 (타이머, ㅌㅇㅁ)" maxlength="30" spellcheck="false">
      <button type="button" class="lp-search-x" title="닫기">${iconSvg('close', 12, 2)}</button></label>`;
  const results = document.createElement('div');
  results.className = 'lp-results';
  const sInput = search.querySelector('input');
  const pullHint = document.createElement('div');
  pullHint.className = 'lp-pull';
  pullHint.innerHTML = '<i></i>';
  pullHint.title = '아래로 끌면 기능 검색';

  function drawResults() {
    const q = launcherSearch.q.trim();
    const searching = launcherSearch.open && q;
    wrap.classList.toggle('searching', Boolean(searching));
    results.innerHTML = '';
    if (!searching) return;
    const hits = usable.filter((m) => searchMatch(m, q));
    if (!hits.length) {
      results.innerHTML = `<p class="launcher-hint">"${q.replace(/[<>&"]/g, '')}" 기능은 없어요</p>`;
      return;
    }
    const grid = document.createElement('div');
    grid.className = 'app-grid wrap';
    grid.style.setProperty('--per', PER);
    hits.forEach((m, i) => grid.appendChild(app(m, i)));
    results.appendChild(grid);
  }
  function setSearch(open, { focus = open } = {}) {
    launcherSearch.open = open;
    if (!open) { launcherSearch.q = ''; sInput.value = ''; }
    wrap.classList.toggle('search-open', open);
    search.style.height = '';
    search.classList.remove('pulling');
    drawResults();
    if (open && focus) setTimeout(() => sInput.focus(), 180);
  }
  sInput.addEventListener('input', () => { launcherSearch.q = sInput.value; drawResults(); });
  sInput.addEventListener('focus', () => { launcherSearch.focus = true; });
  sInput.addEventListener('blur', () => { launcherSearch.focus = false; });
  sInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); setSearch(false); }
    if (e.key === 'Enter') { e.preventDefault(); results.querySelector('.app')?.click(); } // 엔터 = 첫 번째 결과
  });
  search.querySelector('.lp-search-x').onclick = () => setSearch(false);

  // 위아래로 끌기: 아래 = 검색 열기, 위 = 닫기 (옆으로 끄는 건 기존처럼 칸 넘기기)
  const PULL_MAX = 46;
  let vdrag = null;
  const vStart = (e) => { if (e.button === 0) vdrag = { y: e.clientY, x: e.clientX, axis: null, dy: 0, el: e.currentTarget }; };
  const vMove = (e) => {
    if (!vdrag) return;
    if (!e.buttons) { vEnd(); return; } // 버튼이 이미 떼어졌으면 끝
    const dx = e.clientX - vdrag.x;
    vdrag.dy = e.clientY - vdrag.y;
    if (!vdrag.axis) {
      if (Math.max(Math.abs(dx), Math.abs(vdrag.dy)) < 6) return;
      vdrag.axis = Math.abs(vdrag.dy) >= Math.abs(dx) ? 'y' : 'x';
      if (vdrag.axis === 'y') vdrag.el.setPointerCapture?.(e.pointerId);
    }
    if (vdrag.axis !== 'y') return;
    e.preventDefault();
    const open = launcherSearch.open;
    const h = open ? Math.max(0, PULL_MAX + Math.min(0, vdrag.dy)) : Math.max(0, Math.min(PULL_MAX + 8, vdrag.dy * 0.6));
    search.classList.add('pulling');
    search.style.height = `${h}px`;
    search.style.opacity = String(Math.min(1, h / PULL_MAX));
  };
  function vEnd() {
    if (!vdrag) return;
    const { axis, dy } = vdrag;
    vdrag = null;
    if (axis !== 'y') return;
    go(launcherSlide); // 판이 칸 사이에 멈춰 있지 않게 늘 제자리로
    view.dataset.justDragged = '1';
    tabs.dataset.justDragged = '1';
    setTimeout(() => { delete view.dataset.justDragged; delete tabs.dataset.justDragged; }, 0);
    search.style.opacity = '';
    if (!launcherSearch.open) setSearch(dy * 0.6 > 26);
    else setSearch(!(dy < -20));
  }
  for (const el of [tabs, view, pullHint, results]) {
    el.addEventListener('pointerdown', vStart);
    el.addEventListener('pointermove', vMove);
    el.addEventListener('pointerup', vEnd);
    el.addEventListener('pointercancel', vEnd);
    el.addEventListener('lostpointercapture', vEnd);
  }

  wrap.append(tabs, search, pullHint, stage, results, dots);
  go(launcherSlide, false);
  // 다시 그려도 검색 상태 유지
  if (launcherSearch.open) {
    sInput.value = launcherSearch.q;
    wrap.classList.add('search-open');
    drawResults();
    if (launcherSearch.focus) setTimeout(() => { sInput.focus(); sInput.setSelectionRange(sInput.value.length, sInput.value.length); }, 0);
  }
  return wrap;
}

// 기능 판만 새로 그리기 (카드들은 그대로). pop = 별이 톡 튀어나올 기능들
function redrawLauncher(settings, pop = []) {
  const old = $('launcher');
  if (!old) return;
  const fresh = renderLauncher(settings, (m) => Boolean(settings.pinned[m.id]));
  fresh.classList.add('no-enter');
  old.replaceWith(fresh);
  const out = settings.favBump?.out || [];
  fresh.querySelectorAll('.lp-page .app').forEach((b) => {
    if (pop.includes(b.dataset.id)) b.classList.add('fav-pop');
    if (out.includes(b.dataset.id) && Date.now() - (settings.favBump?.at || 0) < 5000) b.classList.add('fav-out');
  });
}

// 즐겨찾기 넣기/빼기 (길게 누르기·오른쪽 클릭). 그리기는 저장 알림(onChanged)에서
async function toggleFavorite(id) {
  const settings = await getSettings();
  const list = (settings.favorites || []).filter((x) => x !== id);
  const added = list.length === (settings.favorites || []).length;
  if (added) list.push(id);
  await saveSettings({ favorites: list, favBump: { add: added ? [id] : [], out: added ? [] : [id], at: Date.now(), here: true } });
  const [, label] = APP_LOOK[id] || [null, MODULES.find((m) => m.id === id)?.name || '페이지 요약'];
  const c = label.charCodeAt(label.length - 1); const obj = c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 ? '을' : '를';
  say(added ? `${label}${obj} 즐겨찾기에 기록했습니다.` : `${label}${obj} 즐겨찾기에서 삭제했습니다.`, { talking: false });
}

async function toggleCard(id, forceOpen = false) {
  const i = opened.indexOf(id);
  if (i >= 0 && !forceOpen) opened.splice(i, 1);
  else if (i < 0) {
    opened.unshift(id);
    if (!forceOpen) chrome.runtime.sendMessage({ type: 'PATTERN_USE', ids: [id] }).catch(() => {}); // 사용 패턴 (직접 연 것만)
  }
  renderModules(await getSettings());
  if (opened.includes(id)) $(`module-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// 기능끼리 연동: 다른 카드가 "이 기능 열어 줘"라고 하면 (modules/link.js의 sendTo)
// 이미 떠 있는 카드는 그 카드만 다시 그리고(건넨 내용 받기), 없으면 연다. 도착하면 반짝.
window.addEventListener('ok87:open', async (e) => {
  const id = e.detail?.id;
  const mod = MODULES.find((m) => m.id === id);
  if (!mod) return;
  const sec = $(`module-${id}`);
  if (sec) {
    mod.panelView(sec.classList.contains('hidden-module') ? sec.lastElementChild : sec);
  } else {
    if (!opened.includes(id)) opened.unshift(id);
    renderModules(await getSettings());
  }
  requestAnimationFrame(() => goToCard(id));
});

// ---- 설정 화면 (캡슐 버튼 → 패널 안에서 열기, 다시 누르면 돌아오기) ----
// open: 처음부터 펼쳐 둘 칸의 id (예: 'location')
const MAIN_PARTS = ['character', 'input-area', 'content'];
const SLIDE_OUT_MS = 180; // CSS의 ok87-slide-out 시간과 같게
let switching = false;

// 화면 바꾸기: 지금 화면이 옆으로 쓱 빠지고, 새 화면이 반대쪽에서 쓱 들어온다
function slide(els, cls) {
  for (const el of els) {
    el.classList.remove('slide-in-left', 'slide-in-right', 'slide-out-left', 'slide-out-right');
    void el.offsetWidth; // 애니메이션을 처음부터 다시
    el.classList.add(cls);
  }
}
function showSettings(show, open = '') {
  if (switching) return; // 바뀌는 중에 또 누르면 무시
  const isOpen = !$('settings-view').hidden;
  $('btn-capsule').classList.toggle('on', show); // 손잡이가 미끄러진다
  $('btn-capsule').setAttribute('aria-checked', String(show));
  if (show) {
    // 열 때마다 새로 불러와서 최신 값을 보여 준다 (나가는 동안 미리 불러옴)
    $('settings-frame').src = chrome.runtime.getURL(`options/options.html?embed=1${open ? `&open=${open}` : ''}`);
  }
  if (show === isOpen) return;
  switching = true;
  const main = MAIN_PARTS.map($);
  const outgoing = show ? main : [$('settings-view')];
  const incoming = show ? [$('settings-view')] : main;
  slide(outgoing, show ? 'slide-out-left' : 'slide-out-right');
  setTimeout(() => {
    for (const el of outgoing) el.hidden = true;
    for (const el of incoming) el.hidden = false;
    slide(incoming, show ? 'slide-in-right' : 'slide-in-left');
    if (!show) $('settings-frame').removeAttribute('src');
    switching = false;
  }, SLIDE_OUT_MS);
}
$('btn-capsule').addEventListener('click', () => {
  if ($('btn-capsule').dataset.justDragged) return; // 끌어서 바꾼 직후의 클릭은 무시
  showSettings($('settings-view').hidden);
});
// 대화 ↔ 설정 스위치: 손잡이를 잡고 옆으로 밀어도 바뀐다
(() => {
  const sw = $('btn-capsule');
  const knob = sw.querySelector('.knob');
  let d = null;
  sw.addEventListener('pointerdown', (e) => {
    const max = sw.clientWidth / 2 - 3;
    d = { x: e.clientX, max, start: sw.classList.contains('on') ? max : 0, pos: 0, moved: false };
  });
  sw.addEventListener('pointermove', (e) => {
    if (!d) return;
    const dx = e.clientX - d.x;
    if (!d.moved && Math.abs(dx) < 4) return;
    if (!d.moved) { d.moved = true; sw.setPointerCapture(e.pointerId); knob.style.transition = 'none'; }
    d.pos = Math.max(0, Math.min(d.max, d.start + dx));
    knob.style.transform = `translateX(${d.pos}px)`;
  });
  const end = () => {
    if (!d) return;
    const { moved, pos, max } = d;
    d = null;
    if (!moved) return;
    sw.dataset.justDragged = '1';
    setTimeout(() => { delete sw.dataset.justDragged; }, 0);
    knob.style.transition = '';
    knob.style.transform = ''; // CSS(.on)가 정한 자리로 통 하고 돌아감
    const wantSettings = pos > max / 2;
    if (wantSettings !== !$('settings-view').hidden) showSettings(wantSettings);
  };
  sw.addEventListener('pointerup', end);
  sw.addEventListener('pointercancel', end);
})();
// 날씨 카드의 📍 버튼 등에서 특정 칸을 열 때
window.addEventListener('ok87-open-settings', (e) => showSettings(true, e.detail || ''));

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
    say('키 저장 완료. 대화 기능이 활성화되었습니다.');
  } else {
    $('key-result').textContent = `${res?.error || '연결에 실패했어요.'}`;
  }
});

$('btn-skip-key').addEventListener('click', async () => {
  await saveSettings({ keySkipped: true });
  $('onboarding').hidden = true;
  say(FALLBACK_LINES.noKey);
});

// ---- 슬래시 명령어 목록: 입력창에 / 를 치면 뜬다 ----
// ---- / 명령어: 칠 때마다 입력창 바로 위에 맞는 것 3~4개만 칩으로 (전체 목록은 왼쪽 / 버튼) ----
const SLASH_CHIPS = 4;
let slashUse = {}; // 명령어별 쓴 횟수 → 자주 쓴 것이 먼저
chrome.storage.local.get('slashUse').then(({ slashUse: u }) => { slashUse = u || {}; }).catch(() => {});
function countSlashUse(text) {
  const m = /^\/(\S+)/.exec(text);
  const c = m && SLASH_COMMANDS.find((x) => x.names.includes(m[1].toLowerCase()));
  if (!c) return;
  slashUse[c.names[0]] = (slashUse[c.names[0]] || 0) + 1;
  chrome.storage.local.set({ slashUse });
}
function slashMatches() {
  const v = $('user-input').value;
  const m = /^\/(\S*)$/.exec(v); // 명령어 이름을 치는 중일 때만 (띄어쓰기 전)
  if (!m) return [];
  const typed = m[1].toLowerCase();
  const byUse = (x, y) => (slashUse[y.names[0]] || 0) - (slashUse[x.names[0]] || 0);
  if (!typed) return slashFull ? SLASH_COMMANDS : [...SLASH_COMMANDS].sort(byUse);
  // 이름: 한글 · 초성("/ㅌㄷ" → 투두) · 치는 중인 글자("/툳") · 영어. 설명에 들어 있는 것도 뒤에 붙인다 ("/어둡" → 다크)
  const scored = [];
  SLASH_COMMANDS.forEach((c, i) => {
    let s = -1;
    for (const n of c.names) { const m = matchText(typed, n); if (m) s = Math.max(s, m.score); }
    const d = c.desc.toLowerCase().includes(typed) ? 30 : -1;
    s = Math.max(s, d);
    if (s >= 0) scored.push({ c, i, s });
  });
  scored.sort((x, y) => y.s - x.s || byUse(x.c, y.c) || x.i - y.i);
  return scored.map((x) => x.c);
}
let slashSel = 0; // 화살표로 고른 것
let slashFull = false; // / 버튼으로 연 전체 목록인지
const slashShown = () => (slashFull ? slashMatches() : slashMatches().slice(0, SLASH_CHIPS));
const slashIcon = (c, size) => {
  const fid = (c.ic && hasIcon(c.ic)) ? c.ic : featureFromWord(c.names[0]);
  return iconSvg(fid && hasIcon(fid) ? fid : 'app', size);
};
function renderSlashMenu() {
  const menu = $('slash-menu');
  const list = slashShown();
  menu.hidden = !list.length;
  menu.innerHTML = '';
  menu.classList.toggle('full', slashFull);
  if (!list.length) return;
  slashSel = Math.min(slashSel, list.length - 1);
  if (slashFull) {
    // 전체 목록: 묶음별 줄
    let lastG = '';
    list.forEach((c, i) => {
      if (c.g !== lastG) {
        lastG = c.g;
        const h = document.createElement('div');
        h.className = 'slash-group';
        h.textContent = c.g;
        menu.appendChild(h);
      }
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'slash-row' + (i === slashSel ? ' sel' : '');
      row.innerHTML = `<span class="s-ic">${slashIcon(c, 16)}</span><span class="s-tx"><b></b><span></span></span>`;
      row.querySelector('b').textContent = '/' + c.names[0];
      row.querySelector('.s-tx > span').textContent = c.desc;
      row.onmousedown = (e) => e.preventDefault();
      row.onclick = () => pickSlash(c);
      menu.appendChild(row);
    });
    return;
  }
  // 추천 칩 + 고른 것의 설명 한 줄
  const hint = document.createElement('div');
  hint.className = 'sg-hint';
  hint.textContent = 'Tab으로 넣기';
  const chips = document.createElement('div');
  chips.className = 'sg-row';
  list.forEach((c, i) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'sg' + (i === slashSel ? ' sel' : '');
    chip.innerHTML = `<span class="sg-ic">${slashIcon(c, 14)}</span><span></span>`;
    chip.lastChild.textContent = '/' + c.names[0];
    chip.onmousedown = (e) => e.preventDefault();
    chip.onmouseenter = () => { if (slashSel !== i) { slashSel = i; renderSlashMenu(); } };
    chip.onclick = () => pickSlash(c);
    chips.appendChild(chip);
  });
  const c = list[slashSel];
  const detail = document.createElement('div');
  detail.className = 'sg-detail';
  detail.innerHTML = `<span class="s-ic">${slashIcon(c, 16)}</span><span class="s-tx"><b></b><span></span></span>`;
  const en = c.names.find((n) => /^[a-z]/i.test(n));
  detail.querySelector('b').textContent = '/' + c.names[0] + (en ? `  /${en}` : '');
  detail.querySelector('.s-tx > span').textContent = `${c.desc} · 예) ${c.hint}`;
  detail.onmousedown = (e) => e.preventDefault();
  detail.onclick = () => pickSlash(c);
  menu.append(hint, chips, detail);
}
function pickSlash(c) {
  $('user-input').value = `/${c.names[0]} `;
  slashFull = false;
  fitInput();
  $('slash-menu').hidden = true;
  $('user-input').focus();
}
$('user-input').addEventListener('input', () => { slashSel = 0; slashFull = false; renderSlashMenu(); });
$('user-input').addEventListener('keydown', (e) => {
  // ↑↓: 고르기, Tab·Enter: 고른 명령어 넣기, Esc: 닫기
  if ($('slash-menu').hidden) return;
  const list = slashShown();
  const back = e.key === 'ArrowUp';
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    slashSel = (slashSel + (back ? -1 : 1) + list.length) % list.length;
    renderSlashMenu();
    $('slash-menu').querySelector('.slash-row.sel')?.scrollIntoView({ block: 'nearest' });
  }
  if (e.key === 'Tab' || (e.key === 'Enter' && !e.isComposing && list.length && !list[slashSel]?.names.includes($('user-input').value.slice(1).toLowerCase()))) {
    e.preventDefault(); e.stopImmediatePropagation(); const c = list[slashSel]; if (c) pickSlash(c);
  }
  if (e.key === 'Escape') { $('slash-menu').hidden = true; slashFull = false; }
});
$('user-input').addEventListener('blur', () => setTimeout(() => { $('slash-menu').hidden = true; }, 150));

// 입력칸: 글이 길어지면 여러 줄로 늘어나고, Enter = 보내기, Shift+Enter = 줄바꿈
function fitInput() {
  const el = $('user-input');
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight}px`;
  $('btn-send').disabled = !el.value.trim();
  document.querySelector('.compose').classList.toggle('has-text', Boolean(el.value.trim()));
}
$('user-input').addEventListener('input', fitInput);
// ↑ / ↓ (입력칸이 비었거나 불러온 말 그대로일 때): 내가 보냈던 말을 다시 불러오기
let recall = null; // { list, i }
$('user-input').addEventListener('input', () => { recall = null; });
$('user-input').addEventListener('keydown', async (e) => {
  if ((e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || e.isComposing || !$('slash-menu').hidden) return;
  const el = $('user-input');
  if (el.value && (!recall || el.value !== recall.list[recall.i])) return; // 쓰던 글이 있으면 평소처럼 커서 이동
  if (!recall) {
    if (e.key === 'ArrowDown') return;
    const { chatLog = [] } = await chrome.storage.local.get('chatLog');
    const list = [...new Set(chatLog.filter((m) => m.who === 'user').map((m) => m.text).reverse())].slice(0, 30).reverse();
    if (!list.length) return;
    recall = { list, i: list.length };
  }
  e.preventDefault();
  const i = recall.i + (e.key === 'ArrowUp' ? -1 : 1);
  if (i < 0) return;
  if (i >= recall.list.length) { recall = null; el.value = ''; fitInput(); return; }
  recall.i = i;
  el.value = recall.list[i];
  fitInput();
  el.setSelectionRange(el.value.length, el.value.length);
});
$('user-input').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.shiftKey || e.isComposing || e.keyCode === 229) return; // 한글 조합 중에는 보내지 않음
  e.preventDefault();
  $('input-area').requestSubmit();
});

// ---- 명령 / 대화 모드 ----
// 명령: 지금처럼 규칙(자연어 명령)이 먼저 처리하고 나머지만 AI. 대화: 모든 말을 AI가 대화로 답한다 (기능 실행 안 함)
// 명령 모드에서도 맨 앞에 ?를 붙이면 그 한 번만 대화로. 대화 모드에서도 / 명령어는 명령으로 처리한다
const ASK_ONCE = /^[?？]\s*/;
const MODE_PLACEHOLDER = { cmd: '메시지 보내기…', talk: 'AI에게 물어보기…' };
let pendingLocalThink = false; // 보낸 말의 답을 기다리는 중 (이때 Gemini가 끝나도 "흐음.." 말풍선은 답이 올 때까지 둔다)
let chatMode = 'cmd';
function applyChatMode(mode, { announce = false } = {}) {
  chatMode = mode === 'talk' ? 'talk' : 'cmd';
  const btn = $('btn-mode');
  btn.classList.toggle('on', chatMode === 'talk');
  btn.setAttribute('aria-checked', String(chatMode === 'talk'));
  document.querySelector('.compose').classList.toggle('talk', chatMode === 'talk');
  $('user-input').placeholder = MODE_PLACEHOLDER[chatMode];
  markAskOnce();
  if (announce) say(chatMode === 'talk'
    ? '대화 모드. 모든 말에 AI가 답합니다. 기능은 / 명령어로 쓰십시오.'
    : '명령 모드. 할 일·일정 같은 말은 바로 처리합니다. 맨 앞에 ?를 붙이면 AI에게 묻습니다.', { talking: false });
}
async function setChatMode(mode) {
  applyChatMode(mode, { announce: true });
  await chrome.storage.local.set({ chatMode });
  $('user-input').focus();
}
// 명령 모드에서 ?로 시작하면 입력창이 잠깐 대화 모드 모양이 된다 (이번 한 번만 AI에게 간다는 표시)
function markAskOnce() {
  const once = chatMode === 'cmd' && ASK_ONCE.test($('user-input').value);
  document.querySelector('.compose').classList.toggle('ask-once', once);
  $('btn-mode').classList.toggle('peek', once);
}
$('btn-mode').addEventListener('click', () => setChatMode(chatMode === 'talk' ? 'cmd' : 'talk'));
$('user-input').addEventListener('input', markAskOnce);
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === '.' && !e.isComposing) { e.preventDefault(); setChatMode(chatMode === 'talk' ? 'cmd' : 'talk'); }
});
chrome.storage.local.get('chatMode').then(({ chatMode: m }) => applyChatMode(m));
chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.chatMode && c.chatMode.newValue !== chatMode) applyChatMode(c.chatMode.newValue); });

// ---- 대화 ----
$('user-input').maxLength = MAX_INPUT_LENGTH;
$('input-area').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = $('user-input').value.trim();
  if (!text) return;
  $('user-input').value = '';
  recall = null;
  fitInput();
  $('slash-menu').hidden = true;
  countSlashUse(text);
  // 어디로 보낼지: 대화 모드 또는 ?로 시작 → AI 대화, / 명령어는 모드와 상관없이 명령
  let send = text;
  let talk = chatMode === 'talk';
  if (ASK_ONCE.test(text)) { send = text.replace(ASK_ONCE, '').trim(); talk = true; }
  if (send.startsWith('/')) talk = false;
  markAskOnce();
  if (!send) return;
  await addLog('user', text);
  let res;
  // 답이 0.3초 안에 오면 아무것도 안 띄우고, 더 걸리면 먼저 "흐음.." (Gemini를 실제로 부르면 "음.."으로 바뀐다)
  pendingLocalThink = true;
  const thinkTimer = setTimeout(() => { if (pendingLocalThink) setThinking(true, '흐음..'); }, 300);
  try {
    // 서비스 워커가 멈추거나 답이 안 와도 "음.."에서 영원히 기다리지 않게 75초(Gemini 제한 30초 × 2 + 여유)에서 끊는다
    res = await Promise.race([
      chrome.runtime.sendMessage({ type: talk ? 'TALK' : 'CHAT', text: send }),
      new Promise((resolve) => setTimeout(() => resolve({ ok: false, reason: '응답이 너무 오래 걸려서 멈췄어요.' }), 75000))
    ]);
  } catch (err) {
    res = { ok: false, reason: `확장 프로그램 내부 오류 (${err.message})` };
  }
  pendingLocalThink = false;
  clearTimeout(thinkTimer);
  setThinking(false);
  if (res?.ok && res.data.closeCards) for (const id of [...opened]) await toggleCard(id, false); // "아래 메뉴 다 닫아 줘"
  if (res?.ok && res.data.panel === 'summarize') { summarizeNow(); return; } // /요약, "이 페이지 요약해줘" → 요약 카드
  if (res?.ok) {
    // 답이 비어 오면(드물게 AI가 빈 답을 줄 때) 그냥 넘어가지 않고 다시 물어본다
    if (!String(res.data.reply || '').trim()) res.data.reply = '…입력 해석 불가. 조금 더 구체적으로 말씀하십시오.';
    say(res.data.reply, { note: res.local && !talk ? '이 정도는 간단.' : '' });
    showMemory(res.data.memory);
    if (res.data.song) { await showSong($('song-card'), res.data.song); $('content').scrollTo({ top: 0, behavior: 'smooth' }); } // 가사로 노래 찾기 → 위쪽 카드
    if (Array.isArray(res.data.choices) && res.data.choices.length) showChoices(res.data.choices); // 예: 준비물 만들까요?
    await addLog('bot', res.data.reply);
    if (songFinalReply) { const r = songFinalReply; songFinalReply = ''; await applySongFinal(r); } // 로그를 쓰는 사이 최종 결과가 먼저 도착한 경우
    // 대화 모드의 긴 답은 말풍선(4줄)에 다 안 들어가니 메신저 창을 펼쳐 전부 보여 준다
    if (res.data.talk && (res.data.reply.length > 110 || res.data.reply.split('\n').length > 4)) setLogOpen(true);
    // 대화에서 쓴 기능의 카드를 대화 아래에 붙인다 (고정된 카드는 이미 보임)
    const settings = await getSettings();
    const used = new Set([res.data.intent]);
    if (res.data.todos?.length) used.add('todo');
    if (res.data.schedules?.length) used.add('schedule');
    if (res.data.limits?.length) used.add('limiter');
    chrome.runtime.sendMessage({ type: 'PATTERN_USE', ids: [...used] }).catch(() => {}); // 사용 패턴
    for (const id of used) {
      const mod = MODULES.find((m) => m.id === id);
      if (mod && mod.id !== 'pomodoro' && !settings.pinned[id] && !opened.includes(id)) await toggleCard(id, true);
    }
    // 모든 기능에 AI 응답 전달 (예: 할 일 추가). 카드가 안 보여도 저장은 된다
    for (const mod of MODULES) mod.handlers.onAIResponse?.(res.data);
  } else {
    const line = res?.reply || FALLBACK_LINES.error;
    flusteredSweat();
    say(line, { reason: res?.reason });
    await addLog('bot', line);
  }
});

// ---- 시작 ----
async function init() {
  const settings = await getSettings();
  await renderPetStatus();
  await updatePose();
  drawPortrait();
  $('onboarding').hidden = Boolean(settings.apiKey || settings.keySkipped);
  say(settings.apiKey ? FALLBACK_LINES.greeting : FALLBACK_LINES.noKey, { talking: false });
  renderModules(settings);
  await showPending();
  applyFabPending(); // 패널이 닫혀 있을 때 동그라미 버튼으로 부탁한 것
  // 지난 할 일·일정이 있으면 하루 한 번 정리할지 물어보기
  const res = await chrome.runtime.sendMessage({ type: 'PAST_SUMMARY' }).catch(() => null);
  if (res?.past) {
    say(res.past.text, { talking: false });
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
    // 패널 안에서만 하는 동작 (서비스 워커로 안 보냄): 명령어 참조 열기, 입력창에 명령어 넣기
    if (String(c.action).startsWith('panel:')) {
      btn.className = c.action === 'panel:cmdref' ? 'choice-ref' : 'choice-cmd';
      btn.onclick = (e) => {
        e.stopPropagation();
        if (c.action === 'panel:cmdref') openCmdRef();
        else fillCommand(c.action.slice(11));
      };
      box.appendChild(btn);
      continue;
    }
    btn.onclick = async (e) => {
      e.stopPropagation(); // 대화 기록이 열리지 않게
      box.innerHTML = '';
      await addLog('user', c.label);
      const res = await chrome.runtime.sendMessage({ type: 'CHOICE', action: c.action }).catch(() => null);
      if (res?.reply) {
        say(res.reply);
        await addLog('bot', res.reply);
      }
      if (Array.isArray(res?.choices) && res.choices.length) showChoices(res.choices); // 예: 퀴즈 다음 문제
      if (res?.open && MODULES.some((m) => m.id === res.open) && !opened.includes(res.open)) await toggleCard(res.open, true);
    };
    box.appendChild(btn);
  }
}

// ---- 명령어 참조: 오른쪽에서 옆으로 밀려 들어오는 판. 누르면 입력창에 넣고 다시 밀려 나간다 ----
function fillCommand(name) {
  $('user-input').value = `/${name} `;
  fitInput();
  $('slash-menu').hidden = true;
  const el = $('user-input');
  el.focus();
  el.setSelectionRange(el.value.length, el.value.length);
  const box = el.closest('.compose');
  box?.classList.remove('got'); void box?.offsetWidth; box?.classList.add('got'); // 넣었다는 반짝임
}
function openCmdRef() {
  let sheet = $('cmd-ref');
  if (!sheet) {
    sheet = document.createElement('div');
    sheet.id = 'cmd-ref';
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-label', '명령어 참조');
    sheet.innerHTML = `
      <div class="cr-head">
        <button type="button" class="cr-back" title="닫기 (Esc)" aria-label="닫기">${iconSvg('left', 18, 2.4)}</button>
        <b>명령어</b><span class="cr-n">${SLASH_COMMANDS.length}개</span>
      </div>
      <label class="cr-search">${iconSvg('search', 15)}<input type="search" placeholder="명령어 찾기" maxlength="20"></label>
      <div class="cr-list"></div>`;
    document.body.appendChild(sheet);
    sheet.querySelector('.cr-back').onclick = closeCmdRef;
    const q = sheet.querySelector('input');
    q.oninput = () => renderCmdRef(q.value.trim().toLowerCase());
    sheet.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); closeCmdRef(); } });
  }
  sheet.querySelector('input').value = '';
  renderCmdRef('');
  sheet.classList.remove('out');
  void sheet.offsetWidth; // 처음 넣었을 때도 밀려 들어오는 움직임이 보이게
  sheet.classList.add('in');
  document.body.classList.add('cr-open');
  setTimeout(() => sheet.querySelector('input').focus({ preventScroll: true }), 320);
}
function closeCmdRef() {
  const sheet = $('cmd-ref');
  if (!sheet) return;
  sheet.classList.remove('in');
  sheet.classList.add('out');
  document.body.classList.remove('cr-open');
}
function renderCmdRef(q) {
  const list = $('cmd-ref').querySelector('.cr-list');
  const hit = (c) => !q || c.names.some((n) => n.toLowerCase().includes(q)) || c.desc.toLowerCase().includes(q) || c.g.includes(q);
  // 찾을 때는 이름이 맞는 것부터 한 줄로, 아니면 묶음별로
  const rank = (c) => (c.names.some((n) => n.toLowerCase().startsWith(q)) ? 0 : c.names.some((n) => n.toLowerCase().includes(q)) ? 1 : 2);
  const groups = q ? ['찾은 명령어'] : [...new Set(SLASH_COMMANDS.map((c) => c.g))];
  let i = 0;
  list.innerHTML = '';
  for (const g of groups) {
    const cmds = q ? SLASH_COMMANDS.filter(hit).sort((a, b) => rank(a) - rank(b)) : SLASH_COMMANDS.filter((c) => c.g === g);
    if (!cmds.length) continue;
    const h = document.createElement('div');
    h.className = 'cr-group';
    h.textContent = g;
    h.style.setProperty('--i', Math.min(i++, 14));
    list.appendChild(h);
    for (const c of cmds) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'cr-row';
      row.style.setProperty('--i', Math.min(i++, 14));
      row.innerHTML = `<span class="s-ic">${slashIcon(c, 16)}</span><span class="cr-tx"><b></b><span></span><i></i></span><span class="cr-go">${iconSvg('right', 14, 2.4)}</span>`;
      row.querySelector('b').textContent = '/' + c.names[0];
      row.querySelector('.cr-tx > span').textContent = c.desc;
      row.querySelector('i').textContent = c.hint;
      row.onclick = () => { row.classList.add('pick'); setTimeout(() => { closeCmdRef(); fillCommand(c.names[0]); }, 140); };
      list.appendChild(row);
    }
  }
  if (!list.children.length) list.innerHTML = '<p class="cr-none">맞는 명령어가 없어요</p>';
}

// ---- 캐릭터가 먼저 건 말 (트리거) 보여 주기 ----
async function showPending() {
  const { pendingMessage } = await chrome.storage.local.get('pendingMessage');
  if (!pendingMessage?.text) return;
  say(pendingMessage.text);
  showChoices(pendingMessage.choices);
  await addLog('bot', pendingMessage.text);
  chrome.runtime.sendMessage({ type: 'CLEAR_SPEECH' }).catch(() => {});
}

let ok87NoticeTimer = 0;
async function showOk87Toast() {
  const { ok87Toast } = await chrome.storage.local.get('ok87Toast');
  const box = $('ok87-notice');
  if (!box || !ok87Toast) return;
  box.querySelector('b').textContent = ok87Toast.title || '[알림]';
  box.querySelector('span').textContent = ok87Toast.message || '';
  const button = box.querySelector('button');
  if (ok87Toast.button) {
    button.hidden = false;
    button.textContent = ok87Toast.button.label;
    button.onclick = async () => {
      await chrome.runtime.sendMessage({ type: 'CHOICE', action: ok87Toast.button.action }).catch(() => {});
      box.hidden = true;
    };
  } else {
    button.hidden = true;
    button.onclick = null;
  }
  box.hidden = false;
  clearTimeout(ok87NoticeTimer);
  ok87NoticeTimer = setTimeout(() => { box.hidden = true; }, 7000);
}
// ---- 페이지 동그라미 버튼(fab.js)에서 나눈 대화 ----
// 동그라미에서 한 말·답은 chatLog에 함께 쌓이고(지난 대화에 보임), AI가 준 할 일·일정 후보 같은 결과는 'fabAiPending'에 담겨 온다.
// 동그라미는 패널이 닫혀 있을 때만 보이니, 다음에 패널을 열 때 각 기능에 넘긴다 (패널 대화와 똑같이)
async function applyFabPending() {
  const { fabAiPending } = await chrome.storage.local.get('fabAiPending');
  if (!Array.isArray(fabAiPending) || !fabAiPending.length) return;
  await chrome.storage.local.remove('fabAiPending');
  for (const data of fabAiPending) {
    for (const mod of MODULES) { try { mod.handlers.onAIResponse?.(data); } catch {} }
  }
}
chrome.storage.onChanged.addListener((c, area) => {
  if (area !== 'local') return;
  if (c.fabAiPending?.newValue?.length) applyFabPending();
});
chrome.storage.onChanged.addListener((changes) => {
  if (changes.pendingMessage?.newValue) showPending();
  if (changes.ok87Toast?.newValue) showOk87Toast();
  if (changes.weather) drawPortrait();
  if (changes.pet) renderPetStatus();
});
showOk87Toast();

// ---- 현재 페이지 요약: 캐릭터가 읽어 주지 않고 위쪽 요약 카드에 정리 (처음 한 번 동의를 받는다) ----
const summaryArea = chrome.storage.session || chrome.storage.local;
const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function renderSummary(st) {
  const card = $('summary-card');
  if (!st) { card.hidden = true; card.innerHTML = ''; return; }
  card.hidden = false;
  const host = hostOf(st.url);
  const head = `
    <div class="sum-head">
      <span class="sum-badge">페이지 요약</span>
      <button class="sum-x" type="button" title="닫기" aria-label="요약 닫기">${iconSvg('close', 14, 2)}</button>
    </div>
    <div class="sum-page">
      ${st.icon ? `<img class="sum-fav" alt="" src="${esc(st.icon)}">` : '<span class="sum-fav sum-fav-blank"></span>'}
      <div class="sum-meta"><b>${esc(st.title || host || '이 페이지')}</b><span>${esc(host)}</span></div>
    </div>`;
  if (st.loading) {
    card.innerHTML = head + '<div class="sum-skel"><i></i><i></i><i></i><i></i></div><p class="sum-note">읽고 정리하는 중…</p>';
  } else if (st.error) {
    card.innerHTML = head + `<p class="sum-err">${esc(st.error)}</p><div class="sum-actions"><button class="ok-ghost sum-retry" type="button">↻ 다시 해 보기</button></div>`;
  } else {
    card.innerHTML = head +
      (st.headline ? `<p class="sum-headline">${esc(st.headline)}</p>` : '') +
      `<ol class="sum-points">${st.points.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>
      <div class="sum-actions">
        <button class="ok-ghost sum-copy" type="button">${iconSvg('copy', 14)}복사</button>
        <button class="ok-ghost sum-memo" type="button">${iconSvg('memo', 14)}메모에 저장</button>
        <button class="ok-ghost sum-retry" type="button" title="다시 요약">↻</button>
      </div>`;
  }
  card.querySelector('.sum-x').onclick = () => { summaryArea.remove('pageSummary'); renderSummary(null); };
  const fav = card.querySelector('.sum-fav');
  if (fav) fav.onerror = () => fav.remove();
  const retry = card.querySelector('.sum-retry');
  if (retry) retry.onclick = () => summarizeNow();
  const text = () => `${st.title || ''}\n${st.url || ''}\n\n${st.headline ? st.headline + '\n' : ''}${(st.points || []).map((x) => '• ' + x).join('\n')}`;
  const copy = card.querySelector('.sum-copy');
  if (copy) copy.onclick = async () => {
    await navigator.clipboard.writeText(text()).catch(() => {});
    const was = copy.innerHTML; copy.textContent = '복사됨'; setTimeout(() => { copy.innerHTML = was; }, 1400);
  };
  const memo = card.querySelector('.sum-memo');
  if (memo) memo.onclick = async () => {
    await addMemo({ text: `${st.headline || st.title || '페이지 요약'}\n${st.points.map((x) => '• ' + x).join('\n')}`, url: st.url || '', title: st.title || '' });
    memo.textContent = '저장됨'; memo.disabled = true;
  };
}

async function summarizeNow() {
  const settings = await getSettings();
  if (!settings.consent.pageText) {
    const ok = await okConfirm('이 페이지 글을 Gemini(구글 AI)로 보내 요약할까요?\n개인 정보가 있는 페이지에서는 쓰지 마세요. 설정에서 언제든 철회할 수 있어요.', { ok: '동의하고 요약' });
    if (!ok) return;
    await saveSettings({ consent: { ...settings.consent, pageText: true } });
  }
  const tab = await activeTab();
  const icon = /^https:/.test(tab?.favIconUrl || '') ? tab.favIconUrl : '';
  renderSummary({ loading: true, title: tab?.title, url: tab?.url, icon });
  $('content').scrollTo({ top: 0, behavior: 'smooth' });
  const res = await chrome.runtime.sendMessage({ type: 'SUMMARIZE_PAGE' }).catch((err) => ({ ok: false, reason: err.message }));
  const page = res?.page || { title: tab?.title, url: tab?.url, icon };
  if (res?.ok) {
    const st = { title: page.title, url: page.url, icon: page.icon || '', headline: res.data.headline || '', points: res.data.points || [], at: Date.now() };
    await summaryArea.set({ pageSummary: st });
    renderSummary(st);
    say(res.data.reply || '요약 완료. 카드에 정리했습니다.', { talking: false });
  } else {
    renderSummary({ ...page, error: res?.reply || FALLBACK_LINES.error });
    say(res?.reply || FALLBACK_LINES.error, { reason: res?.reason });
  }
}
restoreSong($('song-card'));
summaryArea.get('pageSummary').then(({ pageSummary }) => { if (pageSummary?.points?.length) renderSummary(pageSummary); }).catch(() => {});

// 설정이 바뀌면 설정 영역과 모듈만 다시 그림 (대사는 그대로)
// 즐겨찾기만 바뀌었으면 기능 판만 다시 그린다 (카드가 다시 올라오며 깜빡이지 않게)
const sansFav = (st) => JSON.stringify({ ...st, favorites: undefined, favBump: undefined });
chrome.storage.onChanged.addListener(async (changes) => {
  if (!changes.settings) return;
  const { oldValue = {}, newValue = {} } = changes.settings;
  const settings = await getSettings();
  // (처음 저장할 때 기본값이 같이 채워져도, 즐겨찾기 저장이면 판만)
  if (sansFav(oldValue) === sansFav(newValue) || (newValue.favBump && newValue.favBump.at !== oldValue.favBump?.at)) {
    const bump = newValue.favBump;
    const fresh = bump && bump.at !== oldValue.favBump?.at && Date.now() - bump.at < 5000;
    if (fresh && bump.add?.length && !bump.here) launcherAt = { name: '즐겨찾기', part: 0 }; // 채팅으로 넣으면 별 탭을 보여 준다
    redrawLauncher(settings, fresh ? bump.add || [] : []);
    return;
  }
  renderModules(settings);
});

setupPetting();
init();

// ---- 이모지 대신 선 아이콘: 맨 위 줄 + 카드 제목 ----
$('btn-close-log').innerHTML = iconSvg('down', 20, 2.2);
$('btn-clear-log').innerHTML = iconSvg('trash', 18, 2);
// 입력창 왼쪽 / 버튼: 명령어 목록 열기
$('btn-slash').addEventListener('click', () => {
  const el = $('user-input');
  const opening = !(slashFull && !$('slash-menu').hidden);
  if (!opening) { $('slash-menu').hidden = true; slashFull = false; el.focus(); return; } // 한 번 더 누르면 닫기
  el.value = '/';
  fitInput();
  el.focus();
  el.setSelectionRange(1, 1);
  slashSel = 0;
  slashFull = true;
  renderSlashMenu();
});
$('btn-slash').addEventListener('mousedown', (e) => e.preventDefault()); // 입력창 포커스 유지
document.querySelector('.label-chat').innerHTML = iconSvg('chat', 15, 2.2) + '<span>대화</span>';
document.querySelector('.label-settings').innerHTML = iconSvg('settings', 15, 2.2) + '<span>설정</span>';
const EMOJI_HEAD = /^[\p{Extended_Pictographic}\u2600-\u27BF\uFE0F\u200D\s]+/u;
function decorateHeads() {
  for (const sec of document.querySelectorAll('#modules section[id^="module-"]')) {
    const id = sec.id.slice(7);
    const head = sec.querySelector('h2, summary > b');
    if (!head || head.dataset.ic || !hasIcon(id)) continue;
    const t = head.firstChild;
    if (t && t.nodeType === 3) t.textContent = t.textContent.replace(EMOJI_HEAD, '');
    head.insertAdjacentHTML('afterbegin', `<span class="ok-ic">${iconSvg(id, 15, 2.2)}</span>`);
    head.dataset.ic = '1';
  }
}
new MutationObserver(decorateHeads).observe($('modules'), { childList: true, subtree: true });
decorateHeads();


// ---- 볼 잡아당기기: 볼을 누르고 있으면 살짝 → (0.35초 뒤) 세게, 놓으면 돌아오는 중 → 원래대로 ----
function setupCheekPull() {
  const box = $('portrait'); const layer = $('layer-cheek');
  if (layer) layer.style.transformOrigin = '61% 51%'; // 볼 중심 (그림 좌표 약 53~69% × 44~58%)
  if (!box || !layer) return;
  let timer = 0; let gen = 0;
  const set = (key) => showImage(layer, PORTRAIT.cheek[gazeLeft ? 'left' : 'default'][key]);
  const inCheek = (e) => { // 그림 칸 기준 볼 자리 (오른쪽 볼, 그림 좌표 약 53~69% × 44~58%)
    const r = box.getBoundingClientRect(); const x = (e.clientX - r.left) / r.width; const y = (e.clientY - r.top) / r.height;
    return x > 0.5 && x < 0.72 && y > 0.42 && y < 0.6;
  };
  const release = () => {
    if (!timer && layer.hidden) return;
    clearTimeout(timer); timer = 0;
    const g = ++gen;
    if (layer.hidden) return;
    set('returning');
    if (REDUCED.matches) { layer.hidden = true; return; }
    // 놓으면 탱글하게: 빠르게 돌아가며 볼이 반대로 살짝 튕겼다 멈춘다 (0.24초). 끝나면 원래 볼로
    layer.animate([
      { transform: 'scale(1.12, 0.9)', offset: 0 },
      { transform: 'scale(0.93, 1.08)', offset: 0.35 },
      { transform: 'scale(1.04, 0.97)', offset: 0.65 },
      { transform: 'scale(1)', offset: 1 }
    ], { duration: 240, easing: 'cubic-bezier(.2,.9,.3,1)' });
    setTimeout(() => { if (g === gen) layer.hidden = true; }, 240);
  };
  box.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !inCheek(e)) return;
    gen++; set('light');
    timer = setTimeout(() => { timer = 0; set('strong'); }, 350);
  });
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);
  box.addEventListener('mouseleave', release);
}
setupCheekPull();
// 당황할 때(AI 호출 실패 등) 땀 한 방울을 잠깐 보여 준다
function flusteredSweat() {
  const el = $('layer-sweat');
  showImage(el, PORTRAIT.fx.sweat);
  setTimeout(() => { el.hidden = true; }, 2600);
}
