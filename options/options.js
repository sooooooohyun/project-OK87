// 옵션 페이지: 키 저장/테스트/삭제, 시메지 on/off, 모듈 on/off, 위치, 트리거, 단축키
import { getSettings, saveSettings, maskKey as mask } from '../config/settings.js';
import { MODULES } from '../modules/index.js';

const $ = (id) => document.getElementById(id);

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
  ['trg-rest-min', 'rest', 'minutes', 'number']
];

async function renderLocation() {
  const { location } = await chrome.storage.local.get('location');
  const how = { manual: '직접 선택', auto: '자동 감지', default: '기본값' }[location?.source] || '아직 없음';
  $('location-status').textContent = location ? `현재 위치: ${location.city} (${how})` : '현재 위치: 아직 없음 (패널을 열면 자동 감지)';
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
  $('key-status').textContent = `현재 키: ${mask(s.apiKey)}`;
  $('shimeji-enabled').checked = s.shimejiEnabled;
  $('focus-block').checked = s.focusBlock !== false;

  const list = $('module-list');
  list.innerHTML = '';
  for (const mod of MODULES) {
    const label = document.createElement('label');
    label.innerHTML = `<input type="checkbox"> ${mod.name}<br>`;
    const box = label.querySelector('input');
    box.checked = Boolean(s.modules[mod.id]);
    box.addEventListener('change', async () => {
      const cur = await getSettings();
      await saveSettings({ modules: { ...cur.modules, [mod.id]: box.checked } });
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
    $('key-result').textContent = '✅ 저장 완료! 이제 대화할 수 있어요.';
  } else {
    $('key-result').textContent = `❌ ${res?.error || '연결에 실패했어요.'}`;
  }
  render();
});

$('btn-delete-key').addEventListener('click', async () => {
  await saveSettings({ apiKey: '' });
  $('key-result').textContent = '키를 삭제했어요.';
  render();
});

$('shimeji-enabled').addEventListener('change', (e) => saveSettings({ shimejiEnabled: e.target.checked }));
$('focus-block').addEventListener('change', (e) => saveSettings({ focusBlock: e.target.checked }));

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
$('btn-auto-location').addEventListener('click', async () => {
  $('location-status').textContent = '감지 중...';
  await chrome.runtime.sendMessage({ type: 'SET_LOCATION', location: null }).catch(() => {});
  renderLocation();
});

// ---- 단축키 (chrome:// 페이지는 링크로 못 열어서 탭으로 연다) ----
$('btn-shortcuts').addEventListener('click', () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }));

// ---- 말 걸기 테스트 (패널을 닫고 웹페이지를 보면서 누르면 말풍선과 ! 가 보인다) ----
$('btn-test-speech').addEventListener('click', () => chrome.runtime.sendMessage({ type: 'TEST_SPEECH' }));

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
