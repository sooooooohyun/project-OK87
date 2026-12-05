// Gemini API 호출. 이 파일은 ai.js에서만 부른다.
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
  let detail = '';
  try { detail = (await res.json())?.error?.message || ''; } catch {}
  const err = new Error(`Gemini 오류 ${res.status}: ${detail}`);
  err.status = res.status;
  throw err;
}

// 잠깐 기다리기
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// 다시 해 볼 만한 오류인지 (서버가 바쁨, 한도, 시간 초과)
const isBusy = (err) => [429, 500, 503, 'timeout'].includes(err?.status);

// 모델 하나에 한 번 요청
async function post(model, apiKey, body) {
  const res = await fetchWithTimeout(`${BASE}/${model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify(body)
  }, AI_TIMEOUT_MS);
  await throwIfError(res);
  return res.json();
}

// 생각 단계를 줄여서 요청하고, 모델이 그 설정을 모르면(400) 빼고 다시 요청
async function requestOnce(model, apiKey, body) {
  const fast = {
    ...body,
    generationConfig: { ...body.generationConfig, thinkingConfig: { thinkingLevel: THINKING_LEVEL } }
  };
  try {
    return await post(model, apiKey, fast);
  } catch (err) {
    if (err.status !== 400) throw err;
    return post(model, apiKey, body);
  }
}

// 대화 호출. JSON으로 받아서 객체로 돌려준다.
// 바쁘면: 기본 모델 → 1초 뒤 한 번 더 → 가벼운 모델 순서로 시도한다.
export async function callGemini({ apiKey, systemText, userText, schema }) {
  const body = {
    systemInstruction: { parts: [{ text: systemText }] },
    contents: [{ role: 'user', parts: [{ text: userText }] }],
    generationConfig: { responseMimeType: 'application/json', responseSchema: schema }
  };
  const tries = [
    { model: GEMINI_MODEL, delay: 0 },
    { model: GEMINI_MODEL, delay: 1000 },
    { model: GEMINI_FALLBACK_MODEL, delay: 0 }
  ];

  let data;
  let lastErr;
  for (const t of tries) {
    if (t.delay) await wait(t.delay);
    try {
      data = await requestOnce(t.model, apiKey, body);
      break;
    } catch (err) {
      lastErr = err;
      if (!isBusy(err)) throw err; // 키 오류 같은 건 다시 해도 소용없음
      console.warn(`[Ok87] ${t.model} 바쁨, 다음 시도`, err.status);
    }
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
