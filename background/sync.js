// 구글 계정 동기화 (서버 없음). 서비스 워커에서만 실행.
// 로그인: chrome.identity.getAuthToken (크롬에 로그인한 구글 계정으로 버튼 한 번). 클라이언트 ID는 manifest.json의 oauth2에 개발자가 한 번 넣는다.
//   크롬이 토큰을 알아서 저장·갱신해서 한 시간마다 다시 로그인할 필요가 없다.
// 저장 위치: 내 구글 드라이브의 '앱 전용 숨김 폴더'(appDataFolder). 드라이브 화면에는 안 보이고, 이 클라이언트 ID로만 읽힌다.
// 파일 하나(ok87-sync.json.gz)에 chrome.storage.local 을 통째로(아래 EXCLUDE 빼고) gzip으로 담는다.
// 합치기: 마지막으로 맞춘 상태(syncBase)를 기준으로 3방향 병합.
//   - 한쪽만 바뀐 건 바뀐 쪽을 쓴다.
//   - 둘 다 바뀐 목록([{ id, … }])은 항목별로 합친다 (한쪽에서 지운 건 지우고, 새로 만든 건 둘 다 남긴다).
//   - 둘 다 바뀐 객체(settings 등)는 칸별로 합친다. 같은 칸을 둘 다 고쳤으면 더 최근에 고친 쪽.
const DRIVE = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const FILE_NAME = 'ok87-sync.json.gz';
const ALARM = 'ok87-sync';          // 자동 동기화 (주기)
const ALARM_SOON = 'ok87-sync-soon'; // 고친 뒤 잠깐 있다가 한 번
const EVERY_MIN = 15;
const SOON_MIN = 0.5;

// 동기화하지 않는 것: 이 컴퓨터에만 의미 있는 것, 금방 바뀌는 상태, 캐시, 동기화 자신
const EXCLUDE = new Set([
  'mailToken',
  'panelOpen', 'pendingMessage', 'pendingAsk', 'shimejiCmd', 'aiThinking', 'aiNoThinking',
  'weather', 'condition', 'airQuality', 'kmaStatus', 'location', 'rates', 'aiCache', 'aiUsage', 'aiQuota',
  'usage', 'tracking', 'released', 'restStreak', 'waterMinutes', 'triggerLog',
  'pomodoro', 'timer', 'focusPlan', 'focusPause', 'strictFocus',
  'tabVolumes', 'volumeActive', 'fabPos', 'penUiPos', 'penVeil', 'penSnap', 'penClip',
  'snackDrops', 'bookmarkBackup', 'dlPick'
]);
const EXCLUDE_RE = /^sync|(Draft|Ask|Cache|Token)$/;
// API 키는 옮기지 않는다 (키는 컴퓨터마다 따로 넣는다)
const SECRET_KEYS = ['bareunKey'];
const SECRET_FIELDS = { settings: ['apiKey', 'kmaKey'] };

// manifest.json 에 진짜 클라이언트 ID가 들어 있나 (자리 표시만 있으면 아직 설정 전)
export const clientReady = () => /^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(chrome.runtime.getManifest().oauth2?.client_id || '');
const syncable = (k) => !EXCLUDE.has(k) && !EXCLUDE_RE.test(k);
const err = (message, code = '') => Object.assign(new Error(message), { code });

// ── 상태 ──
// 'syncState' = { email, on, auto, lastAt, last: { ok, msg, up, down }, needLogin }
async function getState() {
  const { syncState } = await chrome.storage.local.get('syncState');
  return { email: '', on: false, auto: true, lastAt: 0, last: null, needLogin: false, ...syncState };
}
async function setState(patch) {
  const s = { ...(await getState()), ...patch };
  await chrome.storage.local.set({ syncState: s });
  return s;
}

// ── 고친 시각 기록 (같은 칸을 두 컴퓨터에서 고쳤을 때 누가 최근인지) ──
const applying = new Set(); // 동기화가 직접 쓴 키는 '내가 고친 것'으로 세지 않는다
let stampQueue = {};
let stampTimer = 0;
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'local') return;
  if (changes.syncState) setupAlarms(changes.syncState.newValue);
  const now = Date.now();
  let touched = false;
  for (const k of Object.keys(changes)) {
    if (!syncable(k)) continue;
    if (applying.has(k)) { applying.delete(k); continue; }
    stampQueue[k] = now;
    touched = true;
  }
  if (!touched) return;
  clearTimeout(stampTimer);
  stampTimer = setTimeout(flushStamps, 300);
});
async function flushStamps() {
  const q = stampQueue; stampQueue = {};
  if (!Object.keys(q).length) return;
  const s = await getState();
  if (!s.on) return;
  const { syncStamps = {} } = await chrome.storage.local.get('syncStamps');
  await chrome.storage.local.set({ syncStamps: { ...syncStamps, ...q } });
  if (s.auto) {
    const soon = await chrome.alarms.get(ALARM_SOON);
    if (!soon) chrome.alarms.create(ALARM_SOON, { delayInMinutes: SOON_MIN });
  }
}

function setupAlarms(s) {
  if (s?.on && s?.auto) chrome.alarms.create(ALARM, { periodInMinutes: EVERY_MIN, delayInMinutes: 1 });
  else { chrome.alarms.clear(ALARM); chrome.alarms.clear(ALARM_SOON); }
}
chrome.alarms.onAlarm.addListener((a) => { if (a.name === ALARM || a.name === ALARM_SOON) runSync({ interactive: false }).catch(() => {}); });
chrome.runtime.onStartup.addListener(async () => {
  const s = await getState();
  setupAlarms(s);
  if (s.on && s.auto) runSync({ interactive: false }).catch(() => {});
});

// ── 로그인 토큰 (크롬이 캐시·갱신) ──
async function getToken(interactive) {
  if (!chrome.identity?.getAuthToken) throw err('이 브라우저에서는 구글 로그인을 쓸 수 없어요. 크롬에서 열어 주세요.', 'noIdentity');
  if (!clientReady()) throw err('동기화 준비가 아직 안 됐어요 (manifest.json 클라이언트 ID).', 'noClient');
  try {
    const r = await chrome.identity.getAuthToken({ interactive });
    const token = typeof r === 'string' ? r : r?.token;
    if (!token) throw new Error('no token');
    return token;
  } catch (e) {
    const m = String(e?.message || e);
    const raw = ` (크롬 메시지: ${m})`;
    // 크롬이 돌려주는 오류 글을 보고 원인을 쉽게 알려 준다. 원래 글도 같이 보여 준다.
    if (/bad client id|invalid_client|unauthorized_client/i.test(m)) throw err(`구글 클라이언트가 이 확장 프로그램(ID ${chrome.runtime.id})용이 아니에요. Google Cloud 클라이언트의 항목 ID를 확인해 주세요.${raw}`, 'noClient');
    if (/not signed in|sign ?in/i.test(m)) throw err(`크롬에 구글 계정으로 로그인돼 있지 않아요. 크롬 오른쪽 위 프로필에서 로그인한 뒤 다시 눌러 주세요.${raw}`, 'auth');
    if (/access_denied|not.*test|developer/i.test(m)) throw err(`이 구글 계정이 테스트 사용자로 등록돼 있지 않아요. Google Cloud › OAuth 동의 화면 › 테스트 사용자에 크롬에 로그인한 계정을 넣어 주세요.${raw}`, 'auth');
    if (/did not approve|turned down|cancel/i.test(m)) throw err('로그인 창에서 허용하지 않아서 멈췄어요. 다시 눌러서 허용해 주세요.', 'auth');
    if (!interactive) throw err('다시 로그인이 필요해요.', 'auth');
    throw err(`로그인하지 못했어요.${raw}`, 'auth');
  }
}
async function dropToken(token) {
  if (token) await chrome.identity.removeCachedAuthToken({ token }).catch(() => {});
}

async function api(url, { method = 'GET', headers = {}, body, interactive = false, raw = false } = {}) {
  let token = await getToken(interactive);
  let res = await fetch(url, { method, headers: { Authorization: `Bearer ${token}`, ...headers }, body });
  if (res.status === 401) { // 크롬에 남은 토큰이 만료됐으면 버리고 한 번 더
    await dropToken(token);
    token = await getToken(interactive);
    res = await fetch(url, { method, headers: { Authorization: `Bearer ${token}`, ...headers }, body });
    if (res.status === 401) { await dropToken(token); throw err('다시 로그인이 필요해요.', 'auth'); }
  }
  if (!res.ok) {
    let msg = ''; try { msg = (await res.json())?.error?.message || ''; } catch {}
    if (res.status === 403 && /has not been used|is disabled/i.test(msg)) throw err('Google Cloud에서 Google Drive API를 켜 주세요.', 'api');
    throw err(`드라이브 오류 ${res.status} ${msg}`.trim());
  }
  return raw ? res : res.json().catch(() => ({}));
}

// ── gzip ──
async function gzip(text) {
  const cs = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Response(cs).blob();
}
async function gunzip(blob) {
  const ds = blob.stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(ds).text();
}

// ── 드라이브 파일 ──
async function findFile(interactive) {
  const q = new URLSearchParams({ spaces: 'appDataFolder', q: `name='${FILE_NAME}' and trashed=false`, fields: 'files(id,modifiedTime,size)', orderBy: 'modifiedTime desc', pageSize: '10' });
  const r = await api(`${DRIVE}/files?${q}`, { interactive });
  return r.files?.[0] || null;
}
async function download(id, interactive) {
  const res = await api(`${DRIVE}/files/${encodeURIComponent(id)}?alt=media`, { interactive, raw: true });
  const text = await gunzip(await res.blob());
  const doc = JSON.parse(text);
  if (!doc || doc.app !== 'ok87' || typeof doc.data !== 'object') throw err('드라이브 파일을 읽지 못했어요.');
  return doc;
}
// 크기에 상관없이 한 번에 올리는 '재개 가능 업로드' (세션 열기 → 본문 PUT)
async function upload(id, doc, interactive) {
  const blob = await gzip(JSON.stringify(doc));
  const meta = id ? {} : { name: FILE_NAME, parents: ['appDataFolder'], mimeType: 'application/gzip' };
  const url = id ? `${UPLOAD}/files/${encodeURIComponent(id)}?uploadType=resumable` : `${UPLOAD}/files?uploadType=resumable`;
  const start = await api(url, {
    method: id ? 'PATCH' : 'POST', interactive, raw: true,
    headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': 'application/gzip', 'X-Upload-Content-Length': String(blob.size) },
    body: JSON.stringify(meta)
  });
  const loc = start.headers.get('Location');
  if (!loc) throw err('드라이브에 올리지 못했어요.');
  const token = await getToken(false);
  const res = await fetch(loc, { method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/gzip' }, body: blob });
  if (!res.ok) throw err(`드라이브에 올리지 못했어요 (${res.status}).`);
  return { bytes: blob.size };
}

// ── 3방향 병합 ──
// 칸 순서와 상관없이 같은 값인가
const stable = (v) => Array.isArray(v) ? `[${v.map(stable).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`
  : JSON.stringify(v) ?? 'undefined';
const same = (a, b) => a === b || stable(a) === stable(b);
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const idList = (v) => Array.isArray(v) && v.length > 0 && v.every((x) => isObj(x) && (typeof x.id === 'string' || typeof x.id === 'number'));
// localWins: 같은 칸을 둘 다 고쳤을 때 이 컴퓨터 쪽이 더 최근인가
function merge3(base, local, remote, localWins) {
  if (same(local, remote)) return local;
  if (base !== undefined && same(local, base)) return remote;
  if (base !== undefined && same(remote, base)) return local;
  // 기준이 없는데 한쪽에만 있으면 (처음 합칠 때 등) 있는 쪽을 남긴다
  if (base === undefined && local === undefined) return remote;
  if (base === undefined && remote === undefined) return local;
  // 둘 다 바뀜
  if (Array.isArray(local) && Array.isArray(remote) && (idList(local) || !local.length) && (idList(remote) || !remote.length)) {
    const B = new Map((Array.isArray(base) ? base : []).filter(isObj).map((x) => [String(x.id), x]));
    const L = new Map(local.map((x) => [String(x.id), x]));
    const R = new Map(remote.map((x) => [String(x.id), x]));
    const order = [...(localWins ? local : remote), ...(localWins ? remote : local)].map((x) => String(x.id));
    const out = []; const seen = new Set();
    for (const id of order) {
      if (seen.has(id)) continue; seen.add(id);
      const b = B.get(id), l = L.get(id), r = R.get(id);
      if (l && r) out.push(merge3(b, l, r, localWins));
      else if (l) { if (!(b && same(b, l))) out.push(l); }      // 저쪽에서 지웠고 이쪽은 안 고쳤으면 지운다
      else if (r) { if (!(b && same(b, r))) out.push(r); }
    }
    return out;
  }
  if (isObj(local) && isObj(remote)) {
    const out = {};
    for (const k of new Set([...Object.keys(remote), ...Object.keys(local)])) {
      const v = merge3(isObj(base) ? base[k] : undefined, local[k], remote[k], localWins);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  return localWins ? local : remote;
}

function stripSecrets(data) {
  const out = { ...data };
  for (const k of SECRET_KEYS) delete out[k];
  for (const [k, fields] of Object.entries(SECRET_FIELDS)) {
    if (isObj(out[k])) { out[k] = { ...out[k] }; for (const f of fields) delete out[k][f]; }
  }
  return out;
}
// 키를 빼고 합친 결과에 이 컴퓨터의 키를 다시 끼운다
function keepLocalSecrets(merged, local) {
  const out = { ...merged };
  for (const k of SECRET_KEYS) { if (local[k] !== undefined) out[k] = local[k]; else delete out[k]; }
  for (const [k, fields] of Object.entries(SECRET_FIELDS)) {
    if (!isObj(out[k])) continue;
    out[k] = { ...out[k] };
    for (const f of fields) { if (isObj(local[k]) && local[k][f] !== undefined) out[k][f] = local[k][f]; else delete out[k][f]; }
  }
  return out;
}

// ── 한 번 동기화 ──
let running = null;
export function runSync(opts) {
  if (!running) running = doSync(opts).finally(() => { running = null; });
  return running;
}

async function doSync({ interactive = false, mode = 'merge' } = {}) {
  const s = await getState();
  if (!s.on && !interactive) return { ok: false, reason: '동기화가 꺼져 있어요.' };
  await chrome.storage.local.set({ syncBusy: true }).catch(() => {});
  try {
    const all = await chrome.storage.local.get(null);
    const startStamps = { ...(all.syncStamps || {}) };
    let local = Object.fromEntries(Object.entries(all).filter(([k]) => syncable(k)));
    const localView = stripSecrets(local);

    const file = await findFile(interactive);
    const remote = file ? await download(file.id, interactive) : null;
    const base = all.syncBase && !(mode === 'push' || mode === 'pull') ? all.syncBase : undefined;
    const rStamps = remote?.stamps || {};

    let merged = {};
    if (!remote || mode === 'push') merged = localView;
    else if (mode === 'pull') merged = { ...remote.data };
    else {
      for (const k of new Set([...Object.keys(remote.data), ...Object.keys(localView)])) {
        if (!syncable(k)) continue;
        const localWins = (startStamps[k] || 0) > (rStamps[k] || 0);
        const v = merge3(base?.[k], localView[k], remote.data[k], localWins);
        if (v !== undefined) merged[k] = v;
      }
    }
    merged = stripSecrets(merged);

    // 이 컴퓨터에 쓰기 (동기화하는 동안 사용자가 또 고친 칸은 건드리지 않는다 → 다음 번에 올라간다)
    const { syncStamps: nowStamps = {} } = await chrome.storage.local.get('syncStamps');
    const target = keepLocalSecrets(merged, local);
    const toSet = {}; const toRemove = [];
    for (const k of new Set([...Object.keys(local), ...Object.keys(target)])) {
      if (!syncable(k)) continue;
      if ((nowStamps[k] || 0) !== (startStamps[k] || 0)) continue;
      if (target[k] === undefined) { if (local[k] !== undefined) toRemove.push(k); }
      else if (!same(target[k], local[k])) toSet[k] = target[k];
    }
    for (const k of [...Object.keys(toSet), ...toRemove]) applying.add(k);
    if (Object.keys(toSet).length) await chrome.storage.local.set(toSet);
    if (toRemove.length) await chrome.storage.local.remove(toRemove);
    setTimeout(() => applying.clear(), 2000);

    // 드라이브에 올리기 (바뀐 게 있을 때만)
    const stamps = {};
    for (const k of Object.keys(merged)) stamps[k] = Math.max(startStamps[k] || 0, rStamps[k] || 0);
    const changedRemote = !remote || !same(remote.data, merged);
    let bytes = 0;
    if (changedRemote) {
      const doc = { app: 'ok87', v: 1, savedAt: Date.now(), from: navigator.userAgent.slice(0, 80), stamps, data: merged };
      bytes = (await upload(file?.id, doc, interactive)).bytes;
    }
    const down = Object.keys(toSet).length + toRemove.length;
    const msg = !changedRemote && !down ? '이미 같아요.' : `${down ? `받은 것 ${down}개` : ''}${down && changedRemote ? ' · ' : ''}${changedRemote ? '드라이브에 올렸어요' : ''}`;
    await chrome.storage.local.set({ syncBase: merged, syncStamps: { ...nowStamps, ...stamps } });
    await setState({ lastAt: Date.now(), needLogin: false, last: { ok: true, msg, down, up: changedRemote, bytes } });
    return { ok: true, msg, down, up: changedRemote };
  } catch (e) {
    const needLogin = e.code === 'auth';
    await setState({ needLogin, last: { ok: false, msg: e.message || '동기화하지 못했어요.' } });
    throw e;
  } finally {
    await chrome.storage.local.remove('syncBusy').catch(() => {});
  }
}

const fail = (e) => ({ ok: false, reason: e.message || '실패했어요.', code: e.code || '' });

// 설정 화면 메시지: SYNC_*
export async function syncMessage(msg) {
  try {
    switch (msg.type) {
      case 'SYNC_INFO':
        return { ok: true, state: await getState(), ready: clientReady(), extId: chrome.runtime.id, hasIdentity: Boolean(chrome.identity?.getAuthToken) };
      case 'SYNC_CONNECT': {
        await getToken(true);
        const me = await api('https://www.googleapis.com/oauth2/v3/userinfo').catch(() => ({}));
        const file = await findFile(false);
        await setState({ email: me.email || '', on: true, needLogin: false });
        // 드라이브에 이미 데이터가 있으면 어떻게 맞출지 화면에서 고르게 한다
        if (file) return { ok: true, email: me.email || '', remote: { modifiedTime: file.modifiedTime, size: Number(file.size || 0) } };
        const r = await runSync({ interactive: true, mode: 'push' });
        return { ok: true, email: me.email || '', ...r };
      }
      case 'SYNC_NOW': {
        const mode = ['merge', 'push', 'pull'].includes(msg.mode) ? msg.mode : 'merge';
        return await runSync({ interactive: true, mode });
      }
      case 'SYNC_LOGIN': {
        await getToken(true);
        await setState({ needLogin: false });
        return await runSync({ interactive: true });
      }
      case 'SYNC_SET': {
        const patch = {};
        if ('auto' in msg) patch.auto = Boolean(msg.auto);
        await setState(patch);
        return { ok: true };
      }
      case 'SYNC_OFF': {
        const token = await getToken(false).catch(() => '');
        if (msg.wipe && token) {
          const f = await findFile(false).catch(() => null);
          if (f) await api(`${DRIVE}/files/${encodeURIComponent(f.id)}`, { method: 'DELETE', raw: true }).catch(() => {});
        }
        if (token) {
          fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, { method: 'POST' }).catch(() => {});
          await dropToken(token);
        }
        await chrome.storage.local.remove(['syncBase', 'syncStamps']);
        await setState({ on: false, email: '', needLogin: false, last: null, lastAt: 0 });
        return { ok: true };
      }
    }
    return { ok: false, reason: '알 수 없는 요청' };
  } catch (e) {
    return fail(e);
  }
}
