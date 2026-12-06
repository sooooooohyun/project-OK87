// "1시간 30분", "3분", "2분 반", "30초", "1시간 반" → 초. 시간 표현이 없으면 0.
export function parseDuration(text) {
  const t = String(text || '');
  let sec = 0;
  const h = /(\d+(?:\.\d+)?)\s*시간\s*(반)?/.exec(t);
  if (h) sec += Number(h[1]) * 3600 + (h[2] ? 1800 : 0);
  const m = /(\d+)\s*분\s*(반)?/.exec(t);
  if (m) sec += Number(m[1]) * 60 + (m[2] ? 30 : 0);
  const s = /(\d+)\s*초/.exec(t);
  if (s) sec += Number(s[1]);
  return Math.round(sec);
}

// 시간 표현만 지운 나머지 글자
export function stripDuration(text) {
  return String(text || '')
    .replace(/(\d+(?:\.\d+)?)\s*시간\s*(반)?/g, ' ')
    .replace(/(\d+)\s*분\s*(반)?/g, ' ')
    .replace(/(\d+)\s*초/g, ' ')
    .replace(/동안|뒤에|후에|있다가/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

// 초 → "1시간 30분", "3분", "45초"
export function formatDuration(sec) {
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600); const m = Math.floor((sec % 3600) / 60); const s = sec % 60;
  return [h && `${h}시간`, m && `${m}분`, s && !h && `${s}초`].filter(Boolean).join(' ') || '0초';
}
