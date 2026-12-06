// AI 사용량 세기 (기록은 서비스 워커에서만). 구글은 남은 할당량을 알려 주는 API가 없어서
// 이 확장이 보낸 요청 수와 응답의 토큰 수를 직접 센다. 구글 AI Studio 사용량 화면과 같은 기준으로 센다:
//  - 하루는 미국 서부(태평양) 시간 자정 기준 (구글 하루 한도가 초기화되는 시각, 한국 오후 4~5시)
//  - 실패한 요청(400·429·503·시간 초과)도 요청 수에 넣는다 (구글도 센다)
//  - 입력 토큰 / 출력 토큰(생각 토큰 포함)을 나눠 센다
//  - 모델별 요청 수도 센다 (구글 하루 한도는 모델마다 따로)
// 저장: 'aiUsage' = { v: 2, days: { 'YYYY-MM-DD'(태평양 날짜): { asks, req, err, inTok, outTok, models: { 모델: 요청 수 } } } }
// 하루 한도: 구글이 429(한도 초과)로 알려 준 값을 'aiQuota' = { 모델: 하루 요청 수 }에 저장해 자동으로 쓴다.

const KEEP_DAYS = 35; // 28일 보기 + 여유
const PT = 'America/Los_Angeles';

// 태평양 시간 기준 날짜 "YYYY-MM-DD"
export function ptDay(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: PT, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

// 예전 형식(내 컴퓨터 날짜, 합계만)을 새 형식으로 옮긴다
function migrate(u) {
  if (u?.v === 2) return u;
  const days = {};
  if (u?.day) days[u.day] = { asks: u.asks || 0, req: u.requests || 0, err: 0, inTok: u.tokens || 0, outTok: 0, models: {} };
  return { v: 2, days };
}

let queue = Promise.resolve();
function update(fn) {
  queue = queue.then(async () => {
    const { aiUsage } = await chrome.storage.local.get('aiUsage');
    const u = migrate(aiUsage);
    const day = ptDay();
    const d = u.days[day] || (u.days[day] = { asks: 0, req: 0, err: 0, inTok: 0, outTok: 0, models: {} });
    fn(d);
    // 오래된 날은 지운다
    const keys = Object.keys(u.days).sort();
    for (const k of keys.slice(0, Math.max(0, keys.length - KEEP_DAYS))) delete u.days[k];
    await chrome.storage.local.set({ aiUsage: u });
  }).catch((err) => console.warn('[Ok87] 사용량 기록 오류:', err));
  return queue;
}

// AI에게 일을 한 번 맡길 때 (요청이 여러 번 나가도 1번)
export function recordAsk() {
  return update((d) => { d.asks += 1; });
}

// 구글에 요청 한 번을 보냈을 때. meta: 응답의 usageMetadata (실패한 요청이면 null)
export function recordUsage(model, meta, failed = false) {
  const inTok = (Number(meta?.promptTokenCount) || 0) + (Number(meta?.toolUsePromptTokenCount) || 0);
  const outTok = (Number(meta?.candidatesTokenCount) || 0) + (Number(meta?.thoughtsTokenCount) || 0);
  return update((d) => {
    d.req += 1;
    if (failed) d.err += 1;
    d.inTok += inTok;
    d.outTok += outTok;
    d.models[model] = (d.models[model] || 0) + 1;
  });
}

// 429 응답에서 구글이 알려 준 "하루 요청 한도"를 꺼내 모델별로 저장한다
export async function learnQuota(model, errorBody) {
  try {
    for (const det of errorBody?.error?.details || []) {
      for (const v of det?.violations || []) {
        const id = String(v?.quotaId || v?.quotaMetric || '');
        const n = Number(v?.quotaValue);
        if (!/PerDay/i.test(id) || !Number.isFinite(n) || n <= 0) continue;
        const m = model; // 요청에 쓴 이름(-latest 포함)으로 저장해야 화면에서 바로 찾는다
        const { aiQuota = {} } = await chrome.storage.local.get('aiQuota');
        if (aiQuota[m] !== n) await chrome.storage.local.set({ aiQuota: { ...aiQuota, [m]: n } });
      }
    }
  } catch { /* 한도를 못 읽어도 기능에는 지장 없음 */ }
}

// 화면에 보여 줄 값: 오늘(태평양 날짜)과 최근 28일 합계
export function usageView(aiUsage, aiQuota = {}, mainModel = '') {
  const u = migrate(aiUsage);
  const today = ptDay();
  const empty = { asks: 0, req: 0, err: 0, inTok: 0, outTok: 0, models: {} };
  const t = { ...empty, ...(u.days[today] || {}) };
  const since = ptDay(new Date(Date.now() - 27 * 86400000));
  const r = { req: 0, err: 0, inTok: 0, outTok: 0, asks: 0 };
  for (const [day, d] of Object.entries(u.days)) {
    if (day < since || day > today) continue;
    for (const k of Object.keys(r)) r[k] += d[k] || 0;
  }
  // 하루 한도: 구글이 알려 준 기본 모델의 값 (아직 모르면 null)
  return { today: t, mainReq: t.models?.[mainModel] || 0, range: r, limit: aiQuota[mainModel] || null };
}
