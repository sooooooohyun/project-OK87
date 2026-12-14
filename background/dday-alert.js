// D-day 알림 (하루에 한 번씩만): D-DAY 당일 / D+ 100일마다·매년 / 지난 D- 정리
import { loadDdays, dueDdays, cleanupDdays } from '../modules/dday/store.js';
import { todayStr } from '../modules/date-utils.js';
import { notify } from './notify.js';

export async function checkDdays() {
  const today = todayStr();
  const { ddayNotified } = await chrome.storage.local.get('ddayNotified');
  const seen = ddayNotified?.date === today ? ddayNotified.ids : [];
  const due = dueDdays(await loadDdays(), today).filter((d) => !seen.includes(d.id));
  if (due.length) {
    // 알림이 꺼져 있어도 기록은 남겨 다시 시도하지 않게 한다
    await chrome.storage.local.set({ ddayNotified: { date: today, ids: [...seen, ...due.map((d) => d.id)] } });
    for (const d of due) await notify('schedule', 'D-day', d.text);
  }
  await cleanupDdays(); // 어제 이전 D-는 이제 지운다
}
