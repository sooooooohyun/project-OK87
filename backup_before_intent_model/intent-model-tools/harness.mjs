// chrome 스텁 + localAnswer 실행기
const store = {};
globalThis.chrome = {
  storage: { local: { get: async (k) => { if (k == null) return { ...store }; const ks = Array.isArray(k) ? k : typeof k === 'string' ? [k] : Object.keys(k); const o = {}; for (const x of ks) o[x] = store[x] ?? (typeof k === 'object' && !Array.isArray(k) ? k[x] : undefined); return o; }, set: async (o) => Object.assign(store, o), remove: async () => {} }, onChanged: { addListener() {} } },
  runtime: { getURL: (p) => p, id: 'x', sendMessage: async () => {}, onMessage: { addListener() {} } },
  tabs: { query: async () => [] }, alarms: { create() {}, clear() {}, onAlarm: { addListener() {} } },
  i18n: { getUILanguage: () => 'ko' }
};
globalThis.fetch = async () => { throw new Error('offline'); };
const LI = await import(process.env.LI || '../ext/background/local-intents.js');
export const ALL = ['todo','schedule','memo','pomodoro','timer','weather','limiter','tabs','bookmarks','sessions','downloads','exchange','dictionary','calc','units','dday','vocab','quiz','habits','packing','ledger','highlights','clipboard','report','charcount','cite','wrongnote','studylog','mindmap','mail','tarot','readlater','color','volume'];
export const ctx = () => ({ todos: ['장보기','치과 예약','우산 챙기기','과제 제출','빨래 돌리기','과제'].map((text, i) => ({ id: 't' + i, text, date: new Date().toISOString().slice(0, 10), done: false })), schedules: [], limits: [], weather: null, activeModules: ALL, hasKey: true, focusing: false });
export const localAnswer = LI.localAnswer;
