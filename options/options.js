// 옵션 페이지: 키 저장/테스트/삭제, 시메지 on/off, 모듈 on/off, 위치, 트리거, 단축키
import { getSettings, saveSettings, maskKey as mask } from '../config/settings.js';
import { MODULES } from '../modules/index.js';
import { setTheme } from '../ui/theme.js';
import { getBlue, setBlue, blueActive, scheduleEnd } from '../config/bluelight.js';
import { okConfirm } from '../modules/ui.js';
import { usageView } from '../background/ai-usage.js';
import { AI_DAILY_LIMIT, GEMINI_MODEL, GEMINI_FALLBACK_MODEL } from '../config/defaults.js';
import { loadPatterns, clearPatterns } from '../modules/patterns/store.js';
import { chromeUserName } from '../config/user-name.js';
import './sync-card.js'; // 구글 계정 동기화 카드
import { loadMemory, memoryLines, removeMemory, clearMemory, addMemoryText } from '../background/user-memory.js';
import { MEMORY_MAX } from '../config/defaults.js';

const $ = (id) => document.getElementById(id);

// 사이드패널 안에서 열렸으면(?embed=1) 칸마다 서랍(접었다 펴기)으로 바꾼다
const params = new URLSearchParams(location.search);
if (params.has('embed')) {
  document.body.classList.add('embed');
  const open = params.get('open') || '';
  for (const section of document.querySelectorAll('body > section')) {
    const details = document.createElement('details');
    details.className = 'drawer';
    details.open = section.id === open;
    const summary = document.createElement('summary');
    summary.textContent = section.querySelector('h2')?.textContent || '';
    section.replaceWith(details);
    details.append(summary, section);
  }
  if (open) document.getElementById(open)?.scrollIntoView();
}

// OK87 창 알림 종류 (설정 notify의 키)
const NOTIFY_KINDS = ['schedule', 'timer', 'pomodoro', 'rest', 'water'];

// 트리거 입력칸 ↔ 설정값
const TRIGGER_FIELDS = [
  ['trg-morning-on', 'morning', 'on', 'checked'],
  ['trg-morning-time', 'morning', 'time', 'value'],
  ['trg-before-on', 'scheduleBefore', 'on', 'checked'],
  ['trg-before-min', 'scheduleBefore', 'minutes', 'number'],
  ['trg-limit-on', 'limitWarn', 'on', 'checked'],
  ['trg-limit-pct', 'limitWarn', 'percent', 'number'],
  ['trg-evening-on', 'evening', 'on', 'checked'],
  ['trg-evening-time', 'evening', 'time', 'value'],
  ['trg-rest-on', 'rest', 'on', 'checked'],
  ['trg-rest-min', 'rest', 'minutes', 'number'],
  ['trg-water-on', 'water', 'on', 'checked'],
  ['trg-water-min', 'water', 'minutes', 'number']
];

async function renderLocation() {
  const { location } = await chrome.storage.local.get('location');
  const how = { manual: '직접 선택', browser: '내 컴퓨터 위치', auto: '인터넷 주소로 추정, 틀릴 수 있어요', default: '기본값' }[location?.source] || '아직 없음';
  $('location-status').textContent = location ? `현재 위치: ${location.city} (${how})` : '현재 위치: 아직 없음 (패널을 열면 자동 감지)';
}

// ---- 기상청 키 ----
async function renderKma() {
  const s = await getSettings();
  const res = await chrome.runtime.sendMessage({ type: 'KMA_STATUS' }).catch(() => null);
  const pill = $('kma-pill');
  const st = res?.status;
  const from = res?.from;
  pill.className = 'kma-pill';
  if (!from) { pill.textContent = 'Open-Meteo 사용 중'; }
  else if (st?.ok) { pill.textContent = '기상청 연결됨'; pill.classList.add('on'); }
  else if (st && !st.ok) { pill.textContent = '기상청 대기 중'; pill.classList.add('wait'); }
  else { pill.textContent = '기상청 준비됨'; pill.classList.add('wait'); }
  const where = s.kmaKey ? `현재 키: ${mask(s.kmaKey)}` : from === 'file' ? '현재 키: 내 PC 파일(config/keys.local.json)에 있는 키' : '현재 키: 없음';
  $('kma-status').textContent = where + (st && !st.ok && from ? ` · 지금은 Open-Meteo로 대신 보여 줘요 (${st.error})` : '');
}

// ---- Genius 키 (노래 찾기) ----
async function renderGenius() {
  const s = await getSettings();
  $('genius-status').textContent = s.geniusKey ? `현재 키: ${mask(s.geniusKey)}` : '현재 키: 없음 (키 없는 검색만 써요)';
}

async function render() {
  const s = await getSettings();
  for (const [id, key, field, kind] of TRIGGER_FIELDS) {
    if (kind === 'checked') $(id).checked = Boolean(s.triggers[key][field]);
    else $(id).value = s.triggers[key][field];
  }
  $('consent-page').checked = Boolean(s.consent.pageText);
  $('consent-tabs').checked = Boolean(s.consent.tabs);
  $('consent-bookmarks').checked = Boolean(s.consent.bookmarks);
  renderLocation();
  renderKma();
  renderGenius();
  $('key-status').textContent = `현재 키: ${mask(s.apiKey)}`;
  $('shimeji-enabled').checked = s.shimejiEnabled;
  if (document.activeElement !== $('user-name')) $('user-name').value = s.userName || '';
  document.querySelectorAll('.size-seg button').forEach((b) => b.classList.toggle('on', Number(b.dataset.size) === (s.shimejiSize || 128)));
  chromeUserName().then((n) => { $('user-name').placeholder = n ? `비워 두면: ${n}` : '비워 두면: 사용자님'; });
  $('focus-block').checked = s.focusBlock !== false;
  $('intent-model').checked = s.intentModel !== false;
  $('song-ai').checked = s.songAI === true;
  $('notify-on').checked = s.notify.on;
  for (const k of NOTIFY_KINDS) $(`notify-${k}`).checked = s.notify[k] !== false;
  $('notify-kinds').classList.toggle('off', !s.notify.on);
  $('fab-enabled').checked = s.fabEnabled !== false;
  renderPatterns(s);

  const list = $('module-list');
  list.innerHTML = '';
  for (const mod of MODULES.filter((m) => m.id !== 'pomodoro')) { // 포모도로는 진행 중일 때 저절로 보임
    const label = document.createElement('label');
    label.innerHTML = `<input type="checkbox"> ${mod.name}<br>`;
    const box = label.querySelector('input');
    box.checked = Boolean(s.pinned[mod.id]);
    box.addEventListener('change', async () => {
      const cur = await getSettings();
      await saveSettings({ pinned: { ...cur.pinned, [mod.id]: box.checked } });
    });
    list.appendChild(label);
  }
}

$('btn-save-key').addEventListener('click', async () => {
  const key = $('api-key').value.trim();
  if (!key) return;
  $('key-result').textContent = '테스트 중...';
  // 짧은 호출로 확인하고, 성공했을 때만 저장
  let res;
  try {
    res = await chrome.runtime.sendMessage({ type: 'TEST_KEY', apiKey: key });
  } catch (err) {
    res = { ok: false, error: `확장 프로그램 내부 오류예요. (${err.message})` };
  }
  if (res?.ok) {
    await saveSettings({ apiKey: key });
    $('api-key').value = '';
    $('key-result').textContent = '저장했어요. 이제 대화할 수 있어요.';
  } else {
    $('key-result').textContent = `${res?.error || '연결에 실패했어요.'}`;
  }
  render();
});

$('btn-delete-key').addEventListener('click', async () => {
  await saveSettings({ apiKey: '' });
  $('key-result').textContent = '키를 삭제했어요.';
  render();
});

$('shimeji-enabled').addEventListener('change', (e) => saveSettings({ shimejiEnabled: e.target.checked }));
document.querySelectorAll('.size-seg button').forEach((b) => {
  b.onclick = async () => {
    await saveSettings({ shimejiSize: Number(b.dataset.size) });
    document.querySelectorAll('.size-seg button').forEach((x) => x.classList.toggle('on', x === b));
  };
});
$('user-name').addEventListener('change', (e) => saveSettings({ userName: e.target.value.trim().slice(0, 20) }));
$('focus-block').addEventListener('change', (e) => saveSettings({ focusBlock: e.target.checked }));
$('fab-enabled').addEventListener('change', (e) => saveSettings({ fabEnabled: e.target.checked }));
$('intent-model').addEventListener('change', (e) => saveSettings({ intentModel: e.target.checked }));
$('song-ai').addEventListener('change', (e) => saveSettings({ songAI: e.target.checked }));

// ---- 사용 패턴 (끄기·지우기) ----
async function renderPatterns(s) {
  $('pattern-learn').checked = s.patternLearn !== false;
  $('pattern-tips').checked = s.patternTips !== false;
  $('pattern-tips').disabled = s.patternLearn === false;
  const n = Object.keys((await loadPatterns()).days).length;
  $('pattern-status').textContent = n ? `지금 ${n}일치 기록이 있어요. (최근 4주만 남겨요)` : '아직 기록이 없어요.';
  $('btn-pattern-clear').disabled = !n;
}
$('pattern-learn').addEventListener('change', async (e) => { await saveSettings({ patternLearn: e.target.checked }); renderPatterns(await getSettings()); });
$('pattern-tips').addEventListener('change', (e) => saveSettings({ patternTips: e.target.checked }));
$('btn-pattern-clear').addEventListener('click', async () => {
  if (!(await okConfirm('사용 패턴 기록을 모두 지울까요?\n되돌릴 수 없어요.', { ok: '모두 지우기', danger: true }))) return;
  await clearPatterns();
  renderPatterns(await getSettings());
});

render();

// ---- 트리거 저장 (값이 바뀔 때마다) ----
for (const [id, key, field, kind] of TRIGGER_FIELDS) {
  $(id).addEventListener('change', async () => {
    const s = await getSettings();
    let value = kind === 'checked' ? $(id).checked : $(id).value;
    if (kind === 'number') {
      const n = Math.round(Number(value));
      const min = Number($(id).min);
      const max = Number($(id).max);
      if (!Number.isFinite(n) || n < min || n > max) { render(); return; } // 범위 밖이면 되돌림
      value = n;
    }
    if (field === 'time' && !/^\d{2}:\d{2}$/.test(value)) { render(); return; }
    s.triggers[key][field] = value;
    await saveSettings({ triggers: s.triggers });
  });
}

// ---- 위치 ----
$('btn-search-city').addEventListener('click', async () => {
  const name = $('city-name').value.trim();
  if (!name) return;
  const box = $('city-results');
  box.textContent = '찾는 중...';
  const res = await chrome.runtime.sendMessage({ type: 'SEARCH_CITY', name }).catch(() => null);
  box.innerHTML = '';
  if (!res?.ok || !res.results.length) { box.textContent = '찾지 못했어요. 다른 이름으로 해 보세요.'; return; }
  for (const r of res.results) {
    const btn = document.createElement('button');
    btn.textContent = `${r.city} (${r.detail})`;
    btn.onclick = async () => {
      await chrome.runtime.sendMessage({ type: 'SET_LOCATION', location: r });
      box.innerHTML = '';
      renderLocation();
    };
    box.appendChild(btn);
  }
});
// 내 컴퓨터 위치 (Windows 위치 서비스·와이파이 기준이라 IP보다 정확하다)
$('btn-browser-location').addEventListener('click', () => {
  if (!navigator.geolocation) { $('location-status').textContent = '이 브라우저는 위치를 알려 주지 않아요. 도시 이름으로 찾아 주세요.'; return; }
  $('location-status').textContent = '위치 찾는 중... (몇 초 걸릴 수 있어요)';
  navigator.geolocation.getCurrentPosition(async (pos) => {
    const res = await chrome.runtime.sendMessage({
      type: 'SET_LOCATION_COORDS', latitude: pos.coords.latitude, longitude: pos.coords.longitude
    }).catch(() => null);
    if (!res?.ok) $('location-status').textContent = '위치를 저장하지 못했어요. 도시 이름으로 찾아 주세요.';
    else renderLocation();
  }, (err) => {
    $('location-status').textContent = err.code === 1
      ? '위치 권한이 꺼져 있어요. Windows 설정 → 개인 정보 → 위치에서 켜거나, 도시 이름으로 찾아 주세요.'
      : '위치를 찾지 못했어요. 도시 이름으로 찾아 주세요.';
  }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 });
});

$('btn-save-kma').addEventListener('click', async () => {
  const key = $('kma-key').value.trim();
  if (!key) return;
  $('kma-result').textContent = '기상청에 물어보는 중...';
  const res = await chrome.runtime.sendMessage({ type: 'TEST_KMA_KEY', key }).catch((err) => ({ ok: false, error: err.message }));
  // 발급 직후엔 1~2시간 동안 안 될 수 있어서, 실패해도 저장해 두고 그동안은 Open-Meteo를 쓴다
  await saveSettings({ kmaKey: key });
  $('kma-key').value = '';
  $('kma-result').textContent = res?.ok
    ? '저장했어요. 이제 기상청 날씨로 보여 줘요.'
    : `저장은 했어요. ${res?.error || '기상청 연결 실패'} 그동안은 Open-Meteo로 보여 줘요.`;
  await chrome.runtime.sendMessage({ type: 'GET_WEATHER', force: true }).catch(() => {});
  renderKma();
});

$('btn-save-genius').addEventListener('click', async () => {
  const key = $('genius-key').value.trim();
  if (!key) return;
  $('genius-result').textContent = 'Genius에 물어보는 중...';
  const res = await chrome.runtime.sendMessage({ type: 'TEST_GENIUS_KEY', key }).catch((err) => ({ ok: false, error: err.message }));
  if (res?.ok) {
    await saveSettings({ geniusKey: key });
    $('genius-key').value = '';
    $('genius-result').textContent = '저장했어요. 노래 찾기에 Genius 공식 검색도 같이 써요.';
  } else {
    $('genius-result').textContent = `저장하지 않았어요. ${res?.error || '연결 실패'}`;
  }
  renderGenius();
});

$('btn-delete-genius').addEventListener('click', async () => {
  await saveSettings({ geniusKey: '' });
  $('genius-result').textContent = '키를 삭제했어요.';
  renderGenius();
});

$('btn-delete-kma').addEventListener('click', async () => {
  await saveSettings({ kmaKey: '' });
  $('kma-result').textContent = '키를 삭제했어요.';
  await chrome.runtime.sendMessage({ type: 'GET_WEATHER', force: true }).catch(() => {});
  renderKma();
});

$('btn-auto-location').addEventListener('click', async () => {
  $('location-status').textContent = '감지 중...';
  await chrome.runtime.sendMessage({ type: 'SET_LOCATION', location: null }).catch(() => {});
  renderLocation();
});

// ---- 단축키 (chrome:// 페이지는 링크로 못 열어서 탭으로 연다) ----
$('btn-shortcuts').addEventListener('click', () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }));

// ---- 말 걸기 테스트 (패널을 닫고 웹페이지를 보면서 누르면 말풍선과 ! 가 보인다) ----
$('btn-test-speech').addEventListener('click', () => chrome.runtime.sendMessage({ type: 'TEST_SPEECH' }));

// ---- OK87 창 알림 ----
for (const id of ['notify-on', ...NOTIFY_KINDS.map((k) => `notify-${k}`)]) {
  $(id).addEventListener('change', async () => {
    const s = await getSettings();
    const key = id === 'notify-on' ? 'on' : id.slice(7);
    await saveSettings({ notify: { ...s.notify, [key]: $(id).checked } });
    $('notify-kinds').classList.toggle('off', !$('notify-on').checked);
  });
}
$('btn-test-notify').addEventListener('click', async () => {
  const box = $('notify-preview');
  box.classList.remove('pop'); void box.offsetWidth; box.classList.add('pop');
  const res = await chrome.runtime.sendMessage({ type: 'TEST_NOTIFY' }).catch(() => null);
  $('notify-status').textContent = !res ? '알림을 보내지 못했어요. 확장 프로그램을 새로고침해 주세요.'
    : '보냈어요. 패널이나 페이지 오른쪽 아래를 확인해 주세요.';
});

// ---- AI 전송 동의 (철회도 여기서) ----
$('consent-page').addEventListener('change', async () => {
  const s = await getSettings();
  await saveSettings({ consent: { ...s.consent, pageText: $('consent-page').checked } });
});

for (const [id, key] of [['consent-tabs', 'tabs'], ['consent-bookmarks', 'bookmarks']]) {
  $(id).addEventListener('change', async () => {
    const s = await getSettings();
    await saveSettings({ consent: { ...s.consent, [key]: $(id).checked } });
  });
}

// 페이지 위 버튼에서 끄고 켠 값이 바로 보이게
chrome.storage.onChanged.addListener(async (changes) => {
  if (!changes.settings) return;
  const s = await getSettings();
  $('shimeji-enabled').checked = s.shimejiEnabled;
  $('fab-enabled').checked = s.fabEnabled !== false;
  renderPatterns(s);
});

// ---- AI 사용량 게이지 (구글 AI Studio와 같은 기준: 미국 서부 날짜, 실패 요청·생각 토큰 포함) ----
const MODEL_LABEL = { [GEMINI_MODEL]: '기본', [GEMINI_FALLBACK_MODEL]: '대신 쓴 모델' };
async function renderUsage() {
  const { aiUsage, aiQuota } = await chrome.storage.local.get(['aiUsage', 'aiQuota']);
  const v = usageView(aiUsage, aiQuota || {}, GEMINI_MODEL);
  const known = Boolean(v.limit);
  const limit = v.limit || AI_DAILY_LIMIT; // 구글이 알려 준 한도가 없으면 추정값
  const pct = Math.min(100, Math.round((v.mainReq / limit) * 100));
  const fill = $('usage-fill');
  fill.style.width = `${pct}%`;
  fill.classList.toggle('warn', pct >= 70 && pct < 100);
  fill.classList.toggle('full', pct >= 100);
  $('usage-text').textContent = `${v.mainReq} / ${limit}회${known ? '' : ' (추정)'} (${pct}%)`;
  const n = (x) => x.toLocaleString('ko-KR');
  const t = v.today;
  const byModel = Object.entries(t.models || {}).filter(([, c]) => c)
    .map(([m, c]) => `${MODEL_LABEL[m] || m} ${c}`).join(', ');
  $('usage-detail').textContent =
    `오늘: 요청 ${n(t.req)}번${byModel && Object.keys(t.models).length > 1 ? ` (${byModel})` : ''} · 입력 토큰 ${n(t.inTok)} · 출력 토큰 ${n(t.outTok)}${t.err ? ` · 오류 ${t.err}번` : ''}`;
  const r = v.range;
  $('usage-range').textContent =
    `최근 28일: 요청 ${n(r.req)}번 · 입력 토큰 ${n(r.inTok)} · 출력 토큰 ${n(r.outTok)}${r.err ? ` · 오류 ${r.err}번` : ''}`;
}
chrome.storage.onChanged.addListener((changes) => {
  if (changes.aiUsage || changes.aiQuota) renderUsage();
});
chrome.storage.onChanged.addListener((c) => { if (c.kmaStatus) renderKma(); });
renderUsage();

// ── 화면 테마 ──
async function drawTheme() {
  const { theme = 'light', pageDark } = await chrome.storage.local.get(['theme', 'pageDark']);
  document.querySelectorAll('.theme-seg button').forEach((b) => b.classList.toggle('on', b.dataset.t === theme));
  $('page-dark').checked = Boolean(pageDark?.all);
}
document.querySelectorAll('.theme-seg button').forEach((b) => { b.onclick = () => setTheme(b.dataset.t); });
$('page-dark').addEventListener('change', async (e) => {
  const { pageDark = {} } = await chrome.storage.local.get('pageDark');
  await chrome.storage.local.set({ pageDark: { ...pageDark, all: e.target.checked, except: [] } });
});
chrome.storage.onChanged.addListener((c) => { if (c.theme || c.pageDark) drawTheme(); });
drawTheme();

// ── 블루라이트 차단 (config/bluelight.js) ──
const blAlpha = (lv) => Math.min(0.72, Math.max(0.04, lv / 100 * 0.8)); // content/bluelight.js 와 같은 계산
async function drawBlue() {
  const bl = await getBlue();
  const on = blueActive(bl);
  $('bl-on').checked = on;
  $('bluelight').classList.toggle('on', on);
  if (document.activeElement !== $('bl-level')) $('bl-level').value = bl.level;
  $('bl-level-v').textContent = `${bl.level}%`;
  document.querySelector('.bl-preview').style.setProperty('--a', blAlpha(bl.level));
  $('bl-auto').checked = bl.auto;
  $('bl-from').value = bl.from; $('bl-to').value = bl.to;
  document.querySelector('.bl-auto').classList.toggle('off', !bl.auto);
  const sched = bl.auto ? scheduleEnd(bl) : 0;
  $('bl-state').textContent = on
    ? (bl.on ? '켜져 있어요. 끌 때까지 계속 따뜻한 색이에요.' : `예약으로 켜져 있어요. ${bl.to}에 저절로 꺼져요.`)
    : (bl.auto ? (sched ? `오늘은 꺼 뒀어요. 다음 ${bl.from}에 다시 켜져요.` : `${bl.from}에 저절로 켜져요.`) : '꺼져 있어요. /블루라이트 나 동그라미 버튼으로도 켤 수 있어요.');
}
$('bl-on').addEventListener('change', (e) => setBlue({ on: e.target.checked }));
let blRaf = 0;
$('bl-level').addEventListener('input', (e) => {
  const v = Number(e.target.value);
  $('bl-level-v').textContent = `${v}%`;
  document.querySelector('.bl-preview').style.setProperty('--a', blAlpha(v));
  cancelAnimationFrame(blRaf);
  blRaf = requestAnimationFrame(() => setBlue({ level: v }));
});
$('bl-auto').addEventListener('change', (e) => setBlue(e.target.checked ? { auto: true, on: false } : { auto: false }).then(() => e.target.checked && setBlue({ skipUntil: 0 })));
for (const id of ['bl-from', 'bl-to']) $(id).addEventListener('change', () => setBlue({ from: $('bl-from').value || '21:00', to: $('bl-to').value || '07:00', skipUntil: 0 }));
chrome.storage.onChanged.addListener((c) => { if (c.blueLight) drawBlue(); });
setInterval(drawBlue, 60 * 1000);
drawBlue();

// ---- AI 기억 (AI 대화가 골라 둔 사용자 사실) ----
let memLocalAt = 0; // 이 화면에서 바꾼 직후엔 storage 변경 알림으로 또 그리지 않는다
const memAgo = (t) => { const d = Math.floor((Date.now() - (t || 0)) / 86400000); return d <= 0 ? '오늘' : d < 30 ? `${d}일 전` : `${Math.floor(d / 30)}달 전`; };
async function renderMemory(animateId = '') {
  const s = await getSettings();
  const on = s.aiMemory !== false;
  $('mem-on').checked = on;
  const list = await loadMemory();
  // 매 요청에 붙는 양: 한국어는 대략 글자 수 × 0.6 토큰으로 어림 (구글 토크나이저 기준 근삿값)
  const chars = memoryLines(list).length;
  const tokens = chars ? Math.round(chars * 0.6) + 25 : 0;
  $('mem-meter').style.setProperty('--p', `${Math.round((list.length / MEMORY_MAX) * 100)}%`);
  $('mem-count').textContent = on ? `${list.length}/${MEMORY_MAX}개 · 요청마다 약 ${tokens}토큰` : `꺼짐 · ${list.length}개 보관 중 (AI에 안 보냄)`;
  const box = $('mem-list');
  box.className = list.length ? 'mem-list' : '';
  box.innerHTML = list.length ? '' : '<div class="mem-empty"><b>아직 기억한 게 없어요</b>대화에서 취향을 말하면 여기에 쌓여요.</div>';
  for (const m of list.slice().reverse()) {
    const row = document.createElement('div');
    row.className = `mem-row${m.id === animateId ? ' new' : ''}`;
    row.innerHTML = '<span></span><small></small><button type="button" title="지우기" aria-label="지우기"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg></button>';
    row.querySelector('span').textContent = m.text;
    row.querySelector('span').title = m.text;
    row.querySelector('small').textContent = memAgo(m.at);
    row.querySelector('button').onclick = async () => {
      memLocalAt = Date.now();
      row.classList.add('gone');
      await removeMemory(m.id);
      setTimeout(() => renderMemory(), 180);
    };
    box.appendChild(row);
  }
  $('btn-mem-clear').disabled = !list.length;
}
$('mem-on').addEventListener('change', async (e) => { await saveSettings({ aiMemory: e.target.checked }); renderMemory(); });
$('mem-add').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = $('mem-input').value.trim();
  if (!text) return;
  memLocalAt = Date.now();
  const ok = await addMemoryText(text);
  $('mem-input').value = '';
  const list = await loadMemory();
  renderMemory(ok ? list[list.length - 1]?.id : '');
});
$('btn-mem-clear').addEventListener('click', async () => {
  if (!(await okConfirm('AI 기억을 모두 지울까요?\n되돌릴 수 없어요.', { ok: '모두 지우기', danger: true }))) return;
  memLocalAt = Date.now();
  await clearMemory();
  renderMemory();
});
// 패널에서 대화하다 새로 기억하면 바로 반영
chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.userMemory && Date.now() - memLocalAt > 600) renderMemory(); });
renderMemory();
