// 구글 계정 동기화 (서버 없음). 서비스 워커에서만 실행.
// 로그인: chrome.identity.launchWebAuthFlow + 사용자가 넣은 OAuth 클라이언트 ID (Gmail 정리와 같은 방식, 같은 ID를 써도 된다).
// 저장 위치: 내 구글 드라이브의 '앱 전용 숨김 폴더'(appDataFolder). 드라이브 화면에는 안 보이고, 이 클라이언트 ID로만 읽힌다.
// 파일 하나(ok87-sync.json.gz)에 chrome.storage.local 을 통째로(아래 EXCLUDE 빼고) gzip으로 담는다.
// 합치기: 마지막으로 맞춘 상태(syncBase)를 기준으로 3방향 병합.
//   - 한쪽만 바뀐 건 바뀐 쪽을 쓴다.
//   - 둘 다 바뀐 목록([{ id, … }])은 항목별로 합친다 (한쪽에서 지운 건 지우고, 새로 만든 건 둘 다 남긴다).
//   - 둘 다 바뀐 객체(settings 등)는 칸별로 합친다. 같은 칸을 둘 다 고쳤으면 더 최근에 고친 쪽.
import { loadSort } from '../modules/mail/store.js';

const SCOPE = 'https://www.googleapis.com/auth/drive.appdata openid email';
const DRIVE = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const FILE_NAME = 'ok87-sync.json.gz';
const ALARM = 'ok87-sync';          // 자동 동기화 (주기)
const ALARM_SOON = 'ok87-sync-soon'; // 고친 뒤 잠깐 있다가 한 번
const EVERY_MIN = 15;
const SOON_MIN = 0.5;
const tokenArea = chrome.storage.session || chrome.storage.local; // 토큰은 브라우저를 끄면 사라지게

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

export const redirectUrl = () => chrome.identity?.getRedirectURL?.() || '';
const syncable = (k) => !EXCLUDE.has(k) && !EXCLUDE_RE.test(k);
const err = (message, code = '') => Object.assign(new Error(message), { code });

// ── 상태 ──
// 'syncState' = { clientId, email, on, auto, lastAt, last: { ok, msg, up, down }, needLogin }
async function getState() {
  const { syncState } = await chrome.storage.local.get('syncState');
  return { clientId: '', email: '', on: false, auto: true, lastAt: 0, last: null, needLogin: false, ...syncState };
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

// ── 로그인 토큰 ──
async function getToken(interactive) {
  const { syncToken } = await tokenArea.get('syncToken');
  if (syncToken?.token && syncToken.exp > Date.now() + 60_000) return syncToken.token;
  const s = await getState();
  if (!s.clientId) throw err('클라이언트 ID가 없어요.', 'noClient');
  if (!chrome.identity?.launchWebAuthFlow) throw err('이 브라우저에서는 로그인 창을 열 수 없어요.', 'noIdentity');
  const p = new URLSearchParams({
    client_id: s.clientId, response_type: 'token', redirect_uri: redirectUrl(), scope: SCOPE,
    include_granted_scopes: 'true', prompt: interactive ? 'select_account' : 'none'
  });
  if (s.email) p.set('login_hint', s.email);
  let back;
  try {
    back = await chrome.identity.launchWebAuthFlow({
      url: `https://accounts.google.com/o/oauth2/v2/auth?${p}`, interactive,
      ...(interactive ? {} : { abortOnLoadForNonInteractive: false, timeoutMsForNonInteractive: 8000 })
    });
  } catch {
    throw err(interactive ? '로그인을 마치지 못했어요.' : '다시 로그인이 필요해요.', 'auth');
  }
  const h = new URLSearchParams(new URL(back).hash.slice(1));
  const token = h.get('access_token');
  if (!token) throw err(h.get('error') === 'access_denied' ? '허락하지 않아서 연결을 멈췄어요.' : '다시 로그인이 필요해요.', 'auth');
  if (!String(h.get('scope') || '').includes('drive.appdata')) throw err('드라이브 저장 권한을 허락해야 동기화할 수 있어요.', 'auth');
  await tokenArea.set({ syncToken: { token, exp: Date.now() + Number(h.get('expires_in') || 3600) * 1000 } });
  return token;
}

async function api(url, { method = 'GET', headers = {}, body, interactive = false, raw = false } = {}) {
  const token = await getToken(interactive);
  const res = await fetch(url, { method, headers: { Authorization: `Bearer ${token}`, ...headers }, body });
  if (res.status === 401) { await tokenArea.remove('syncToken'); throw err('다시 로그인이 필요해요.', 'auth'); }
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
      case 'SYNC_INFO': {
        const s = await getState();
        const mail = await loadSort().catch(() => ({}));
        return { ok: true, state: s, redirect: redirectUrl(), mailClientId: mail?.clientId || '' };
      }
      case 'SYNC_CONNECT': {
        const clientId = String(msg.clientId || '').trim().slice(0, 200);
        if (!/\.apps\.googleusercontent\.com$/.test(clientId)) return { ok: false, reason: '클라이언트 ID는 ….apps.googleusercontent.com 으로 끝나요.' };
        await setState({ clientId });
        await tokenArea.remove('syncToken');
        await getToken(true);
        const me = await api('https://www.googleapis.com/oauth2/v3/userinfo').catch(() => ({}));
        const file = await findFile(false);
        await setState({ email: me.email || '', on: true, needLogin: false });
        // 처음 연결: 드라이브에 이미 데이터가 있으면 어떻게 할지 화면에서 고르게 한다
        if (file) return { ok: true, email: me.email || '', remote: { modifiedTime: file.modifiedTime, size: Number(file.size || 0) }, first: !(await chrome.storage.local.get('syncBase')).syncBase };
        const r = await runSync({ interactive: true, mode: 'push' });
        return { ok: true, email: me.email || '', ...r };
      }
      case 'SYNC_NOW': {
        const mode = ['merge', 'push', 'pull'].includes(msg.mode) ? msg.mode : 'merge';
        return await runSync({ interactive: true, mode });
      }
      case 'SYNC_LOGIN': {
        await tokenArea.remove('syncToken');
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
        const { syncToken } = await tokenArea.get('syncToken');
        if (msg.wipe && syncToken?.token) {
          const f = await findFile(false).catch(() => null);
          if (f) await api(`${DRIVE}/files/${encodeURIComponent(f.id)}`, { method: 'DELETE', raw: true }).catch(() => {});
        }
        if (syncToken?.token) fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(syncToken.token)}`, { method: 'POST' }).catch(() => {});
        await tokenArea.remove('syncToken');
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
