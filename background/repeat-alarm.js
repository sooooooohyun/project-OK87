// 반복 알람 (AI 안 씀): "세 시간마다 알람 맞춰 줘 운동해야 해", "30분마다 물 마시라고 알려 줘"
// storage 'repeatAlarms' = [{ id, every(분), label, createdAt }]. chrome.alarms 'ok87-rep:<id>' 가 every 분마다 울린다.
// 밤 11시~아침 7시에는 울리지 않는다 (잠 깨우지 않게).
import { notify } from './notify.js';
import { speak } from './scheduler.js';

const KEY = 'repeatAlarms';
const PREFIX = 'ok87-rep:';
const MAX = 10;

const everyText = (min) => (min % 60 === 0 ? `${min / 60}시간` : min > 60 ? `${Math.floor(min / 60)}시간 ${min % 60}분` : `${min}분`);
const load = async () => (await chrome.storage.local.get(KEY))[KEY] || [];

export async function repeatAlarmAction(action) {
  const list = await load();
  if (action.startsWith('repalarm:set:')) {
    const [m, label = '알람'] = action.slice(13).split('|');
    const every = Math.min(Math.max(Number(m) || 0, 5), 24 * 60);
    if (!every) return { reply: '몇 분마다 울릴지 이해하지 못했습니다.' };
    // 같은 이름이 있으면 간격만 바꾼다
    const old = list.find((x) => x.label === label);
    if (old) await chrome.alarms.clear(PREFIX + old.id);
    if (!old && list.length >= MAX) return { reply: `반복 알람은 ${MAX}개까지입니다. 안 쓰는 건 "○○ 알람 꺼 줘"로 끄십시오.` };
    const item = { id: old?.id || crypto.randomUUID(), every, label, createdAt: Date.now() };
    await chrome.storage.local.set({ [KEY]: old ? list.map((x) => (x.id === old.id ? item : x)) : [...list, item] });
    await chrome.alarms.create(PREFIX + item.id, { delayInMinutes: every, periodInMinutes: every });
    const first = new Date(Date.now() + every * 60000);
    const hm = `${String(first.getHours()).padStart(2, '0')}:${String(first.getMinutes()).padStart(2, '0')}`;
    return { reply: `${everyText(every)}마다 "${label}" 알람을 켰습니다. 첫 알람은 ${hm}입니다. 밤 11시~아침 7시에는 울리지 않습니다. 끄려면 "${label} 알람 꺼 줘"라고 하십시오.` };
  }
  if (action.startsWith('repalarm:off:')) {
    const q = action.slice(13);
    const hit = q === 'all' ? list : list.filter((x) => x.label.includes(q) || q.includes(x.label));
    if (!hit.length) return { reply: list.length ? `"${q}" 반복 알람은 없습니다. 지금 켜진 것: ${list.map((x) => x.label).join(', ')}` : '켜진 반복 알람이 없습니다.' };
    for (const x of hit) await chrome.alarms.clear(PREFIX + x.id);
    await chrome.storage.local.set({ [KEY]: list.filter((x) => !hit.includes(x)) });
    return { reply: `반복 알람 ${hit.map((x) => `"${x.label}"`).join(', ')}을(를) 껐습니다.` };
  }
  if (action === 'repalarm:list') {
    if (!list.length) return { reply: '켜진 반복 알람이 없습니다.' };
    return { reply: `반복 알람 ${list.length}개입니다.\n` + list.map((x) => `· ${everyText(x.every)}마다 ${x.label}`).join('\n') };
  }
  return null;
}

export function initRepeatAlarms() {
  chrome.alarms.onAlarm.addListener(async (a) => {
    if (!a.name.startsWith(PREFIX)) return;
    const id = a.name.slice(PREFIX.length);
    const item = (await load()).find((x) => x.id === id);
    if (!item) { chrome.alarms.clear(a.name); return; }
    const h = new Date().getHours();
    if (h >= 23 || h < 7) return;
    const msg = item.label === '알람' ? `${everyText(item.every)}이 지났습니다.` : `${item.label} 시간입니다.`;
    await notify('timer', '반복 알람', msg).catch(() => {});
    await speak(msg).catch(() => {});
  });
  // 서비스 워커가 다시 깨어났는데 알람이 사라졌으면 되살린다
  load().then(async (list) => {
    for (const x of list) if (!(await chrome.alarms.get(PREFIX + x.id))) chrome.alarms.create(PREFIX + x.id, { delayInMinutes: x.every, periodInMinutes: x.every });
  });
}
