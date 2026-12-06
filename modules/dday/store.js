// D-day. 'ddays' = [{ id, title, date }]
export async function loadDdays() {
  const { ddays } = await chrome.storage.local.get('ddays');
  return Array.isArray(ddays) ? ddays : [];
}
export async function addDday(title, date) {
  const t = String(title || '').trim().slice(0, 40);
  if (!t || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const list = (await loadDdays()).filter((x) => !(x.title === t && x.date === date));
  list.push({ id: crypto.randomUUID(), title: t, date });
  list.sort((a, b) => a.date.localeCompare(b.date));
  await chrome.storage.local.set({ ddays: list.slice(0, 30) });
  return true;
}
export async function deleteDday(id) {
  await chrome.storage.local.set({ ddays: (await loadDdays()).filter((x) => x.id !== id) });
}
// D-3, D-DAY, D+2
export function ddayLabel(diff) { return diff === 0 ? 'D-DAY' : diff > 0 ? `D-${diff}` : `D+${-diff}`; }
