// Gemini API 호출. 이 파일은 ai.js에서만 부른다.
import { recordUsage, recordAsk, learnQuota } from '../ai-usage.js';
import { GEMINI_MODEL, GEMINI_FALLBACK_MODEL, AI_TIMEOUT_MS, KEY_TEST_TIMEOUT_MS, THINKING_LEVEL } from '../../config/defaults.js';

const BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

// 시간 제한이 있는 fetch. 너무 오래 걸리면 중단한다.
async function fetchWithTimeout(url, options, ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (err) {
    if (err.name === 'AbortError') {
      const e = new Error('시간 초과');
      e.status = 'timeout';
      throw e;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

// 응답이 실패면 구글이 보내 준 오류 내용을 담아 에러를 던진다
async function throwIfError(res) {
  if (res.ok) return;
  let body = null;
  try { body = await res.json(); } catch {}
  const err = new Error(`Gemini 오류 ${res.status}: ${body?.error?.message || ''}`);
  err.status = res.status;
  err.body = body;
  throw err;
}

// 잠깐 기다리기
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// 같은 모델로 1초 뒤 다시 해 볼 만한 오류 (서버가 잠깐 바쁨)
const isTransient = (err) => [500, 503].includes(err?.status);
// 다른 모델로 넘어가 볼 만한 오류 (바쁨, 한도, 시간 초과)
// 429(한도)는 같은 모델로 다시 해도 또 걸리고 요청만 낭비되니 바로 다른 모델로 간다.
const isBusy = (err) => [429, 500, 503, 'timeout'].includes(err?.status);

// 모델 하나에 한 번 요청
async function post(model, apiKey, body) {
  let res;
  try {
    res = await fetchWithTimeout(`${BASE}/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify(body)
    }, AI_TIMEOUT_MS);
  } catch (err) {
    // 시간 초과는 구글에 도착한 요청이라 같이 센다 (인터넷이 끊긴 건 안 셈)
    if (err.status === 'timeout') recordUsage(model, null, true);
    throw err;
  }
  // 실패한 요청(400·429·503)도 구글 집계에 들어가므로 같이 센다
  if (!res.ok) {
    recordUsage(model, null, true);
    try { await throwIfError(res); } catch (err) {
      if (err.status === 429) await learnQuota(model, err.body); // 구글이 알려 준 하루 한도 기억
      throw err;
    }
  }
  const data = await res.json();
  recordUsage(model, data?.usageMetadata);
  return data;
}

// 생각(thinking) 토큰은 출력 값으로 청구되니 최대한 줄인다.
// 모델마다 받는 설정이 달라서 순서대로 해 보고, 통한 방법을 모델별로 기억한다 (다음부터 400 낭비 없음):
//   level  → thinkingLevel: 'minimal' (Gemini 3 이후)
//   budget → thinkingBudget: 0 (Gemini 2.5, 생각 끄기)
//   none   → 설정 없이 (둘 다 모르는 모델)
// 세션 저장소에 둬서 브라우저를 다시 켜면 다시 확인한다 (-latest 이름이 새 모델로 바뀌어도 따라감)
const THINK_MODES = ['level', 'budget', 'none'];
const thinkArea = chrome.storage.session || chrome.storage.local;
function withThinking(body, mode) {
  if (mode === 'none') return body;
  const thinkingConfig = mode === 'level' ? { thinkingLevel: THINKING_LEVEL } : { thinkingBudget: 0 };
  return { ...body, generationConfig: { ...body.generationConfig, thinkingConfig } };
}
async function requestOnce(model, apiKey, body) {
  const { aiThinkMode = {} } = await thinkArea.get('aiThinkMode');
  const known = aiThinkMode[model];
  const modes = known ? [known] : THINK_MODES;
  let lastErr;
  for (const mode of modes) {
    try {
      const data = await post(model, apiKey, withThinking(body, mode));
      if (!known) await thinkArea.set({ aiThinkMode: { ...aiThinkMode, [model]: mode } });
      return data;
    } catch (err) {
      lastErr = err;
      // 생각 설정 때문에 거절된 게 아니면(키 오류 등) 다른 설정으로 다시 보내 봐야 낭비
      if (err.status !== 400 || known || !/think/i.test(err.message)) throw err;
    }
  }
  throw lastErr;
}

// 대화 호출. JSON으로 받아서 객체로 돌려준다.
// 실패하면: 기본 모델 → (잠깐 바쁨이면 1초 뒤 한 번 더) → 대신 모델 순서로 시도한다.
// maxTokens: 답 길이 상한 (config/defaults.js의 AI_MAX_OUTPUT)
// images: [{ mime, b64 }] 그림도 같이 보낼 때 (표 그림 읽기 등). 글보다 앞에 둔다.
// Gemini를 실제로 부르는 동안만 패널에 "음.." 생각 말풍선을 띄운다 (규칙·무료 검색으로 끝나는 말은 안 띄움).
// 이번 메시지가 Gemini를 썼는지 알 수 있게 부른 횟수도 센다.
let geminiCallCount = 0;
let geminiActive = 0;
export const geminiCalls = () => geminiCallCount;
export async function callGemini(args) {
  const area = chrome.storage.session || chrome.storage.local;
  geminiCallCount++;
  geminiActive++;
  await area.set({ aiThinking: Date.now() }).catch(() => {});
  try { return await callGeminiInner(args); } finally {
    if (--geminiActive <= 0) { geminiActive = 0; await area.remove('aiThinking').catch(() => {}); }
  }
}

async function callGeminiInner({ apiKey, systemText, userText, schema, maxTokens, images = [] }) {
  recordAsk();
  const parts = [...images.map((x) => ({ inlineData: { mimeType: x.mime, data: x.b64 } })), { text: userText }];
  const body = {
    systemInstruction: { parts: [{ text: systemText }] },
    contents: [{ role: 'user', parts }],
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: schema,
      ...(maxTokens ? { maxOutputTokens: maxTokens } : {})
    }
  };

  let data;
  let lastErr;
  for (const model of [GEMINI_MODEL, GEMINI_FALLBACK_MODEL]) {
    for (let attempt = 0; attempt < 2 && !data; attempt++) {
      try {
        data = await requestOnce(model, apiKey, body);
      } catch (err) {
        lastErr = err;
        if (!isBusy(err)) throw err; // 키 오류 같은 건 다시 해도 소용없음
        console.warn(`[Ok87] ${model} 실패(${err.status}), 다음 시도`);
        if (attempt === 0 && model === GEMINI_MODEL && isTransient(err)) await wait(1000);
        else break; // 한도·시간 초과는 같은 모델로 다시 하지 않음
      }
    }
    if (data) break;
  }
  if (!data) throw lastErr;

  // 글자 조각이 여러 개로 올 수 있어서 모두 이어 붙인다
  const text = (data?.candidates?.[0]?.content?.parts || [])
    .filter((p) => typeof p.text === 'string' && !p.thought)
    .map((p) => p.text)
    .join('');
  if (!text) throw new Error('Gemini 응답이 비어 있음');
  return JSON.parse(text); // 파싱 실패하면 ai.js에서 폴백
}

// 키 확인: 글을 만들지 않고 모델 정보만 물어봐서 빠르다
export async function checkGeminiKey(apiKey) {
  const res = await fetchWithTimeout(`${BASE}/${GEMINI_MODEL}`, {
    headers: { 'x-goog-api-key': apiKey }
  }, KEY_TEST_TIMEOUT_MS);
  await throwIfError(res);
}
