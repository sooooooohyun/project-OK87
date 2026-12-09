// 블루라이트 차단 모드 설정. 'blueLight' = { on, level(5~90), auto, from:'HH:MM', to:'HH:MM', skipUntil }
// 켜져 있으면(on) 늘 켜고, 예약(auto)이면 from~to 사이에만 켠다. 예약 시간 중에 끄면 그 시간이 끝날 때까지(skipUntil) 쉰다.
// content/bluelight.js 와 ui/bluelight.js 가 같은 규칙으로 화면에 따뜻한 필터를 씌운다 (거기엔 이 계산이 복사돼 있다).
export const BLUE_DEFAULT = { on: false, level: 40, auto: false, from: '21:00', to: '07:00', skipUntil: 0 };
export const BLUE_LEVELS = [{ label: '약하게', v: 20 }, { label: '보통', v: 40 }, { label: '강하게', v: 65 }];

const mins = (s) => { const m = /^(\d{1,2}):(\d{2})$/.exec(s || ''); return m ? (Number(m[1]) % 24) * 60 + Number(m[2]) : null; };

// 지금이 예약 시간 안인지. 안이면 그 시간이 끝나는 시각(ms)을 돌려준다, 밖이면 0
export function scheduleEnd(bl, now = new Date()) {
  const f = mins(bl.from); const t = mins(bl.to);
  if (f == null || t == null || f === t) return 0;
  const cur = now.getHours() * 60 + now.getMinutes();
  const inside = f < t ? cur >= f && cur < t : cur >= f || cur < t; // 밤을 넘기는 예약(21:00~07:00)
  if (!inside) return 0;
  const end = new Date(now); end.setHours(Math.floor(t / 60), t % 60, 0, 0);
  if (end <= now) end.setDate(end.getDate() + 1);
  return end.getTime();
}
export function blueActive(raw, now = new Date()) {
  const bl = { ...BLUE_DEFAULT, ...(raw || {}) };
  if (bl.on) return true;
  return Boolean(bl.auto && scheduleEnd(bl, now) && now.getTime() >= (bl.skipUntil || 0));
}
export async function getBlue() {
  const { blueLight } = await chrome.storage.local.get('blueLight');
  return { ...BLUE_DEFAULT, ...(blueLight || {}) };
}
// 켜기/끄기: 예약 시간 중에 끄면 그 예약이 끝날 때까지 다시 안 켠다
export async function setBlue(patch) {
  const bl = { ...(await getBlue()), ...patch };
  if ('on' in patch) {
    if (patch.on) bl.skipUntil = 0;
    else bl.skipUntil = bl.auto ? scheduleEnd(bl) : 0;
  }
  if ('level' in patch) bl.level = Math.max(5, Math.min(90, Math.round(Number(patch.level) || BLUE_DEFAULT.level)));
  await chrome.storage.local.set({ blueLight: bl });
  return bl;
}
