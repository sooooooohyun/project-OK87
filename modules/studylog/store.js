// 공부(집중) 시간 기록. 포모도로가 끝나거나 중간에 멈추면 쌓인다.
// 'studyLog' = { 'YYYY-MM-DD': { min, count, tasks: { 이름: 분 } } }  (최근 90일만)
import { todayStr } from '../date-utils.js';

export async function recordStudy(minutes, task = '') {
  const min = Math.round(Number(minutes) || 0);
  if (min < 1) return;
  const { studyLog = {} } = await chrome.storage.local.get('studyLog');
  const day = todayStr();
  const d = studyLog[day] || { min: 0, count: 0, tasks: {} };
  d.min += min;
  d.count += 1;
  const name = String(task || '').trim().slice(0, 40) || '이름 없음';
  d.tasks = { ...d.tasks, [name]: (d.tasks?.[name] || 0) + min };
  studyLog[day] = d;
  const keep = Object.keys(studyLog).sort().slice(-90);
  await chrome.storage.local.set({ studyLog: Object.fromEntries(keep.map((k) => [k, studyLog[k]])) });
}
