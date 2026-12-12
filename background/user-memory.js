// AI 대화가 기억하는 "사용자에 대한 사실" (예: "매운 음식 싫어함")
// 저장: chrome.storage.local 'userMemory' = [{ id, text, at }]  (오래된 것 → 새 것 순)
// 토큰 절약: 개수 상한 + 한 줄 길이 상한 + AI에게 보내는 글자 예산. 겹치는 사실은 하나로 합친다.
// 패널·설정·서비스 워커가 같이 쓴다 (chrome.storage만 씀).
import { MEMORY_MAX, MEMORY_TEXT_MAX, MEMORY_PROMPT_CHARS } from '../config/defaults.js';

const KEY = 'userMemory';

export async function loadMemory() {
  const { [KEY]: list } = await chrome.storage.local.get(KEY);
  return Array.isArray(list) ? list.filter((m) => m && typeof m.text === 'string') : [];
}
const save = (list) => chrome.storage.local.set({ [KEY]: list });

// 비교용: 띄어쓰기·문장부호·끝말("~함/~해요")을 빼서 같은 뜻을 잡는다
const norm = (s) => String(s).toLowerCase().replace(/[\s.,!?~·'"()\-]/g, '').replace(/(입니다|이에요|예요|해요|합니다|임|함|음)$/, '');

// 저장하면 안 되는 것 (비밀번호, 긴 숫자, 주민·카드·계좌, 주소) — AI가 실수로 줘도 코드가 버린다
const SECRET = /비밀\s*번호|비번|패스워드|password|주민|카드\s*번호|계좌|\d{6,}|\d+[-\s]\d+[-\s]\d+/i;

// AI가 준 한 줄을 다듬는다. 못 쓰면 ''
export function cleanFact(t) {
  const s = String(t || '').replace(/\s+/g, ' ').replace(/^[-•·\d.)\s]+/, '').trim();
  if (s.length < 2 || SECRET.test(s)) return '';
  return s.slice(0, MEMORY_TEXT_MAX);
}

// AI에게 보낼 줄 (번호는 forget에 쓴다). 새 것부터 글자 예산까지만.
export function memoryLines(list) {
  const out = [];
  let used = 0;
  for (let i = list.length - 1; i >= 0; i--) {
    const line = `${i + 1}. ${list[i].text}`;
    if (used + line.length > MEMORY_PROMPT_CHARS) break;
    used += line.length + 1;
    out.unshift(line);
  }
  return out.join('\n');
}

// AI 답을 반영한다. remember: 새 사실 글, forget: 지울 번호(memoryLines의 번호)
// 결과: { added: [{id,text}], removed: [{id,text,at}] }  (패널이 "기억해 둘게요" 칩과 되돌리기에 씀)
export async function applyMemory({ remember = [], forget = [] } = {}) {
  let list = await loadMemory();
  const removed = [];
  // 1) 바뀌었거나 잊으라고 한 것
  const drop = new Set((Array.isArray(forget) ? forget : []).map((n) => Number(n) - 1).filter((i) => i >= 0 && i < list.length));
  for (const i of drop) removed.push(list[i]);
  list = list.filter((_, i) => !drop.has(i));
  // 2) 새 사실: 같은 뜻이 있으면 그 자리를 새 글로 바꾸고(최신으로), 없으면 추가
  const added = [];
  for (const raw of (Array.isArray(remember) ? remember : []).slice(0, 3)) {
    const text = cleanFact(raw);
    if (!text) continue;
    const n = norm(text);
    const same = list.findIndex((m) => { const o = norm(m.text); return o === n || (o.length >= 4 && n.includes(o)) || (n.length >= 4 && o.includes(n)); });
    if (same >= 0) {
      if (norm(list[same].text) === n) continue; // 완전히 같은 말이면 그대로 (표시도 안 함)
      removed.push(list[same]);
      list.splice(same, 1);
    }
    const item = { id: `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, text, at: Date.now() };
    list.push(item);
    added.push(item);
  }
  // 3) 상한을 넘으면 가장 오래된 것부터 뺀다
  while (list.length > MEMORY_MAX) list.shift();
  if (added.length || removed.length) await save(list);
  return { added, removed };
}

export async function removeMemory(id) {
  await save((await loadMemory()).filter((m) => m.id !== id));
}
export async function clearMemory() { await save([]); }
// 패널 칩의 "되돌리기": 방금 넣은 건 빼고, 방금 지운 건 되살린다
export async function undoMemory({ added = [], removed = [] }) {
  const ids = new Set(added.map((m) => m.id));
  const list = (await loadMemory()).filter((m) => !ids.has(m.id));
  for (const m of removed) if (!list.some((x) => x.id === m.id)) list.push(m);
  list.sort((a, b) => (a.at || 0) - (b.at || 0));
  await save(list.slice(-MEMORY_MAX));
}
// 직접 추가 (설정 화면)
export async function addMemoryText(text) {
  const r = await applyMemory({ remember: [text] });
  return r.added.length > 0;
}
