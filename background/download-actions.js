// 말로 다운로드 지우기: local-intents.js 의 downloadIntent()가 만든 조건으로 Chrome 다운로드 기록에서 후보를 찾는다.
// 여기서는 찾기만 한다. 찾은 후보는 storage 'dlPick'에 두고, 다운로드 카드(modules/downloads)가 보여 준다.
// 실제 삭제(removeFile + erase)는 카드에서 사용자가 확인을 누른 뒤에만 한다.

const EXT = {
  pdf: ['pdf'],
  image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'heic', 'bmp', 'svg', 'avif'],
  video: ['mp4', 'mov', 'mkv', 'avi', 'webm', 'wmv'],
  audio: ['mp3', 'wav', 'm4a', 'flac', 'ogg', 'aac'],
  zip: ['zip', 'rar', '7z', 'alz', 'egg', 'tar', 'gz'],
  installer: ['exe', 'msi', 'dmg', 'pkg', 'apk'],
  hwp: ['hwp', 'hwpx'],
  word: ['doc', 'docx'],
  excel: ['xls', 'xlsx', 'csv'],
  ppt: ['ppt', 'pptx'],
  doc: ['pdf', 'hwp', 'hwpx', 'doc', 'docx', 'txt', 'rtf', 'odt', 'xls', 'xlsx', 'ppt', 'pptx']
};
const MAX_ITEMS = 20;
const BIG = 100 * 1024 * 1024;

export const baseName = (p) => String(p || '').split(/[\\/]/).pop();
const extOf = (n) => (/\.([^.]+)$/.exec(n)?.[1] || '').toLowerCase();
const squash = (s) => String(s || '').toLowerCase().replace(/[\s_\-.]+/g, '');

// 시간 말 → [시작, 끝] (ms)
function windowOf(time, now = Date.now()) {
  const mid = new Date(now); mid.setHours(0, 0, 0, 0);
  const day = 86400000;
  if (time === 'now') return [now - 15 * 60000, now];
  if (time === 'earlier') return [now - 3 * 3600000, now];
  if (time === 'today') return [mid.getTime(), now];
  if (time === 'yesterday') return [mid.getTime() - day, mid.getTime()];
  if (time === 'day2') return [mid.getTime() - 2 * day, mid.getTime() - day];
  if (time === 'week') return [now - 7 * day, now];
  if (time === 'recent') return [now - day, now];
  const m = /^min:(\d+)$/.exec(time || '');
  if (m) { const n = Number(m[1]); return [now - Math.max(n * 1.5, n + 10) * 60000, now]; }
  return null; // 'last' 또는 시간 말 없음
}

export async function downloadFind(q = {}) {
  if (!chrome.downloads?.search) return { reply: '이 브라우저에서는 다운로드 기록을 볼 수 없습니다.' };
  const label = String(q.label || '받은 파일').slice(0, 60);
  const all = (await chrome.downloads.search({ orderBy: ['-startTime'], limit: 400 }))
    .filter((d) => d.state === 'complete' && d.filename && d.exists !== false);
  // 종류·이름·중복·크기 거르기
  const exts = new Set((q.types || []).flatMap((t) => EXT[t] || []));
  const name = squash(q.name);
  let list = all.filter((d) => {
    const n = baseName(d.filename);
    if (exts.size && !exts.has(extOf(n))) return false;
    if (name && !squash(n).includes(name) && !squash(d.url).includes(name)) return false;
    if (q.dup && !/\(\d+\)\.[^.]+$/.test(n)) return false;
    if (q.big && !(d.fileSize >= BIG || d.totalBytes >= BIG)) return false;
    return true;
  });
  const win = windowOf(q.time);
  let note = '';
  if (win) {
    const inWin = list.filter((d) => { const t = Date.parse(d.startTime); return t >= win[0] && t <= win[1]; });
    // "방금/아까"인데 그 시간에 없으면 가장 최근 것 하나를 보여 준다
    if (!inWin.length && (q.time === 'now' || q.time === 'earlier' || /^min:/.test(q.time)) && list.length) {
      list = list.slice(0, 1);
      note = '그 시간에는 없어서 가장 최근 파일을 찾았습니다.';
    } else list = inWin;
  }
  const hasFilter = exts.size || name || q.dup || q.big;
  if (q.time === 'last' || (!win && !hasFilter && !q.all)) list = list.slice(0, q.time === 'last' ? 1 : 5);
  list = list.slice(0, MAX_ITEMS);
  // 미리 체크: "다/전부"이거나 조건이 구체적이면 전부, "아까 받은 거"처럼 하나를 말하면 가장 최근 것만
  const checkAll = q.all || hasFilter || list.length === 1;
  const items = list.map((d, i) => ({
    id: d.id, name: baseName(d.filename), size: d.fileSize || d.totalBytes || 0, time: d.startTime, checked: checkAll || i === 0
  }));
  await chrome.storage.local.set({ dlPick: { at: Date.now(), label, mode: q.mode === 'record' ? 'record' : 'file', items } });
  if (!items.length) return { reply: `${label}을(를) 찾지 못했습니다. 다운로드 카드에서 직접 살펴보십시오.` };
  const picked = items.filter((x) => x.checked).length;
  const lead = note || `${label} ${items.length}개를 찾았습니다.`;
  return { reply: `${lead} 아래 카드에서 ${picked}개를 골라 두었습니다. 확인 후 지우십시오.` };
}
