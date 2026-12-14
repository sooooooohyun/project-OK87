// 찍은 색 저장 (패널·서비스 워커 공용). 'colors' = [{ hex, at }] 최근 것이 앞
export const COLOR_KEEP = 12;

export async function addColor(hex) {
  const h = String(hex || '').toLowerCase();
  if (!/^#[0-9a-f]{6}$/.test(h)) return false;
  const { colors = [] } = await chrome.storage.local.get('colors');
  const next = [{ hex: h, at: Date.now() }, ...colors.filter((c) => c.hex !== h)].slice(0, COLOR_KEEP);
  await chrome.storage.local.set({ colors: next });
  return true;
}

// 꾹 눌러 지우기 / 되돌리기
export async function removeColor(hex) {
  const { colors = [] } = await chrome.storage.local.get('colors');
  const idx = colors.findIndex((c) => c.hex === hex);
  if (idx < 0) return null;
  const [item] = colors.splice(idx, 1);
  await chrome.storage.local.set({ colors });
  return { item, idx };
}
export async function restoreColor(item, idx) {
  const { colors = [] } = await chrome.storage.local.get('colors');
  if (colors.some((c) => c.hex === item.hex)) return;
  colors.splice(Math.min(idx, colors.length), 0, item);
  await chrome.storage.local.set({ colors: colors.slice(0, COLOR_KEEP) });
}

export function hexToRgb(hex) {
  const n = parseInt(String(hex).slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b); const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0; let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
  }
  return [Math.round(h), Math.round(s * 100), Math.round(l * 100)];
}
