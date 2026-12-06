// 단어장 저장소 (사전과 따로). 패널·서비스 워커 둘 다 쓴다.
// 'vocab' = [{ id, w, ko, ex, exKo, addedAt, level, due }]  level: 외운 단계(0~6), due: 다음 복습 날짜
// 'vocabDaily' = { date, words: [단어...] }  오늘의 추천 5개 (하루 동안 그대로)
import { WORD_BANK } from './words.js';
import { todayStr, addDays } from '../date-utils.js';

export const DAILY_COUNT = 5;
const MAX = 500;
const GAPS = [1, 2, 4, 7, 15, 30]; // 간격 반복: 맞힐수록 복습 간격이 길어진다 (일)

let chain = Promise.resolve();
const queued = (fn) => (chain = chain.then(fn, fn));

export async function loadVocab() {
  const { vocab } = await chrome.storage.local.get('vocab');
  return Array.isArray(vocab) ? vocab : [];
}

const norm = (w) => String(w || '').trim().toLowerCase();
export const findInBank = (w) => WORD_BANK.find((x) => x.w === norm(w)) || null;

// 돌려줌: 'added' | 'exists' | 'bad' | 'full'
export function addWord({ w, ko = '', ex = '', exKo = '' }) {
  return queued(async () => {
    const word = String(w || '').trim().slice(0, 60);
    if (!word) return 'bad';
    const list = await loadVocab();
    if (list.some((x) => norm(x.w) === norm(word))) return 'exists';
    if (list.length >= MAX) return 'full';
    const bank = findInBank(word);
    list.unshift({
      id: crypto.randomUUID(), w: word,
      ko: String(ko || bank?.ko || '').slice(0, 120),
      ex: String(ex || bank?.ex || '').slice(0, 200),
      exKo: String(exKo || bank?.exKo || '').slice(0, 200),
      addedAt: Date.now(), level: 0, due: addDays(todayStr(), 1)
    });
    await chrome.storage.local.set({ vocab: list });
    return 'added';
  });
}

export function deleteWord(id) {
  return queued(async () => chrome.storage.local.set({ vocab: (await loadVocab()).filter((x) => x.id !== id) }));
}

// 복습 결과. knew: 알았으면 다음 단계(간격↑), 몰랐으면 처음부터(내일 다시)
export function reviewWord(id, knew) {
  return queued(async () => {
    const list = await loadVocab();
    const x = list.find((v) => v.id === id);
    if (!x) return;
    x.level = knew ? Math.min(GAPS.length, (x.level || 0) + 1) : 0;
    x.due = addDays(todayStr(), GAPS[Math.min(GAPS.length - 1, knew ? x.level : 0)]);
    await chrome.storage.local.set({ vocab: list });
  });
}

export const isDue = (x) => (x.level || 0) < GAPS.length && (x.due || '') <= todayStr();
export async function dueWords() { return (await loadVocab()).filter(isDue); }

// 날짜로 섞기 (같은 날엔 늘 같은 순서)
function seeded(seed) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; };
}

// 오늘의 추천 단어 (이미 단어장에 있는 건 빼고). more: 다른 5개로 바꾸기
export function dailyWords(more = false) {
  return queued(async () => {
    const today = todayStr();
    const { vocabDaily } = await chrome.storage.local.get('vocabDaily');
    if (!more && vocabDaily?.date === today && vocabDaily.words?.length) {
      return vocabDaily.words.map(findInBank).filter(Boolean);
    }
    const saved = new Set((await loadVocab()).map((x) => norm(x.w)));
    const shown = more && vocabDaily?.date === today ? new Set(vocabDaily.words) : new Set();
    let pool = WORD_BANK.filter((x) => !saved.has(x.w) && !shown.has(x.w));
    if (pool.length < DAILY_COUNT) pool = WORD_BANK.filter((x) => !shown.has(x.w));
    const rnd = seeded(today + (more ? Math.random() : ''));
    const arr = [...pool];
    for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; }
    const pick = arr.slice(0, DAILY_COUNT);
    await chrome.storage.local.set({ vocabDaily: { date: today, words: pick.map((x) => x.w) } });
    return pick;
  });
}
