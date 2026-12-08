// 그림 저장 · 변환 (패널·마인드맵 화면에서 씀. DOM이 있는 곳 전용)
//  - 웹페이지에서 끌어 온 그림(주소)·내 컴퓨터 파일·붙여 넣은 그림을 받아서 원본 그대로 저장한다.
//  - 받을 때는 PNG / JPG 로 바꿔서 내려받는다. 크롬이 열 수 있는 형식(JPG·JFIF·PNG·GIF·WebP·AVIF·BMP·SVG·ICO)은 다 된다.
//  - 너무 큰 그림만 WebP로 한 번 줄여서 저장한다 (저장 공간 보호).
import { IMG_SAVE_MAX_BYTES, IMG_SAVE_MAX_SIDE } from '../../config/defaults.js';

// 확장자·MIME → 보여 줄 이름
const FMT = {
  'image/jpeg': 'JPG', 'image/pjpeg': 'JPG', 'image/png': 'PNG', 'image/gif': 'GIF', 'image/webp': 'WEBP', 'image/avif': 'AVIF',
  'image/bmp': 'BMP', 'image/x-ms-bmp': 'BMP', 'image/svg+xml': 'SVG', 'image/x-icon': 'ICO', 'image/vnd.microsoft.icon': 'ICO',
  'image/apng': 'APNG', 'image/tiff': 'TIFF', 'image/heic': 'HEIC', 'image/heif': 'HEIF'
};
const EXT_MIME = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', pjpeg: 'image/jpeg', pjp: 'image/jpeg', png: 'image/png', apng: 'image/apng',
  gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', svg: 'image/svg+xml', ico: 'image/x-icon', cur: 'image/x-icon',
  tif: 'image/tiff', tiff: 'image/tiff', heic: 'image/heic', heif: 'image/heif'
};
export const fmtLabel = (mime, name = '') => {
  const ext = extOf(name);
  if (ext === 'jfif') return 'JFIF';
  return FMT[String(mime || '').toLowerCase()] || (ext ? ext.toUpperCase() : '그림');
};
const extOf = (name) => (/\.([a-z0-9]{2,5})(?:$|[?#])/i.exec(String(name || '')) || [])[1]?.toLowerCase() || '';

// 끌어다 놓은 것에 그림이 있는지 (dragover 중에는 내용은 못 보고 종류만 보인다)
export function dragHasImage(dt) {
  if (!dt) return false;
  const types = [...(dt.types || [])];
  if ([...(dt.items || [])].some((x) => x.kind === 'file' && /^image\//.test(x.type))) return true;
  return types.includes('Files') || types.includes('text/uri-list') || types.includes('text/html');
}

// 놓은 것에서 그림 꺼내기 → [{ blob?, url?, name }]
export function imagesFromDrop(dt) {
  const out = [];
  for (const f of dt.files || []) if (/^image\//.test(f.type) || EXT_MIME[extOf(f.name)]) out.push({ blob: f, name: f.name });
  if (out.length) return out;
  // 웹페이지 그림을 끌면: text/html 에 <img src>, text/uri-list 에 주소
  const html = dt.getData('text/html');
  if (html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    for (const img of doc.querySelectorAll('img')) {
      const src = img.getAttribute('src') || '';
      if (src) out.push({ url: src, name: img.getAttribute('alt') || '' });
    }
    // <picture> 안 srcset 이 더 크면 그걸 (첫 후보만)
  }
  if (!out.length) {
    const uri = (dt.getData('text/uri-list') || dt.getData('text/plain') || '').split(/\r?\n/).find((x) => x && !x.startsWith('#'));
    if (uri && /^(https?:|data:image\/)/i.test(uri.trim())) out.push({ url: uri.trim(), name: '' });
  }
  return out.slice(0, 12);
}

// 붙여 넣은 그림 (Ctrl+V)
export function imagesFromPaste(cd) {
  const out = [];
  for (const it of cd?.items || []) if (it.kind === 'file' && /^image\//.test(it.type)) { const f = it.getAsFile(); if (f) out.push({ blob: f, name: f.name || '' }); }
  return out;
}

// 그림 하나 → 저장할 모양 { data(dataURL), w, h, fmt(MIME), name }
export async function ingestImage({ blob = null, url = '', name = '' }) {
  if (!blob) {
    if (!url) throw new Error('그림이 없어요.');
    if (/^blob:/i.test(url)) throw new Error('이 그림은 바로 가져올 수 없어요. 우클릭 → "Ok87 그림 저장"을 써 주세요.');
    const res = await fetch(url, { credentials: 'include' }).catch(() => null);
    if (!res?.ok) throw new Error('그림을 받아 오지 못했어요. (사이트가 막았을 수 있어요)');
    blob = await res.blob();
    if (!name) name = decodeURIComponent((/[^/?#]+(?=$|[?#])/.exec(new URL(url, location.href).pathname) || [''])[0]);
  }
  let mime = String(blob.type || '').toLowerCase();
  if (!mime.startsWith('image/')) mime = EXT_MIME[extOf(name)] || mime;
  if (!mime.startsWith('image/')) mime = sniff(new Uint8Array(await blob.slice(0, 32).arrayBuffer())) || mime;
  if (!mime.startsWith('image/')) throw new Error('그림 파일이 아니에요.');
  if (blob.type !== mime) blob = new Blob([blob], { type: mime });
  const img = await loadImg(blob);
  let w = img.naturalWidth || 0;
  let h = img.naturalHeight || 0;
  if (!w || !h) { w = 1024; h = 1024; } // 크기 없는 SVG
  // 너무 크면 한 번 줄여서 WebP로 (원래 형식 이름은 기억)
  if (blob.size > IMG_SAVE_MAX_BYTES || Math.max(w, h) > IMG_SAVE_MAX_SIDE * 1.5) {
    const k = Math.min(1, IMG_SAVE_MAX_SIDE / Math.max(w, h));
    const c = draw(img, Math.round(w * k), Math.round(h * k));
    const small = await new Promise((r) => c.toBlob(r, 'image/webp', 0.9));
    return { data: await toDataURL(small), w: c.width, h: c.height, fmt: mime, name: cleanName(name), shrunk: true };
  }
  return { data: await toDataURL(blob), w, h, fmt: mime, name: cleanName(name) };
}

// 저장된 그림 → PNG / JPG 파일로 내려받기. type: 'png' | 'jpeg'
export async function downloadAs(data, type, baseName = 'Ok87 그림') {
  const blob = await convert(data, type);
  const url = URL.createObjectURL(blob);
  const filename = `${cleanName(baseName) || 'Ok87 그림'}.${type === 'jpeg' ? 'jpg' : 'png'}`;
  try {
    await chrome.downloads.download({ url, filename, saveAs: false });
  } catch {
    Object.assign(document.createElement('a'), { href: url, download: filename }).click();
  }
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return filename;
}

// 그림 → PNG / JPG Blob. JPG는 투명한 곳을 흰색으로 채운다 (검게 나오지 않게)
export async function convert(data, type) {
  const blob = await (await fetch(data)).blob();
  const img = await loadImg(blob);
  const w = img.naturalWidth || 1024;
  const h = img.naturalHeight || 1024;
  const c = draw(img, w, h, type === 'jpeg' ? '#ffffff' : '');
  return new Promise((r) => c.toBlob(r, type === 'jpeg' ? 'image/jpeg' : 'image/png', 0.95));
}

// 그림 → AI로 보낼 작은 JPG (표 읽기용). 돌려줌: { mime, b64 }
export async function forAI(data, maxSide = 1600) {
  const img = await loadImg(await (await fetch(data)).blob());
  const w = img.naturalWidth || 1024;
  const h = img.naturalHeight || 1024;
  const k = Math.min(1, maxSide / Math.max(w, h));
  const c = draw(img, Math.round(w * k), Math.round(h * k), '#ffffff');
  const url = c.toDataURL('image/jpeg', 0.88);
  return { mime: 'image/jpeg', b64: url.slice(url.indexOf(',') + 1) };
}

function draw(img, w, h, fill = '') {
  const c = document.createElement('canvas');
  c.width = Math.max(1, w); c.height = Math.max(1, h);
  const ctx = c.getContext('2d');
  if (fill) { ctx.fillStyle = fill; ctx.fillRect(0, 0, c.width, c.height); }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

// <img>로 읽기: SVG·ICO·AVIF 까지 브라우저가 아는 건 다 열린다
function loadImg(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error(/heic|heif|tiff/.test(blob.type) ? '이 형식(HEIC·TIFF)은 크롬이 열지 못해요.' : '그림을 열지 못했어요.')); };
    img.src = url;
  });
}

// 파일 앞부분으로 형식 알아내기 (서버가 형식을 안 알려 줄 때)
function sniff(b) {
  const hex = [...b.slice(0, 12)].map((x) => x.toString(16).padStart(2, '0')).join('');
  if (hex.startsWith('ffd8ff')) return 'image/jpeg';
  if (hex.startsWith('89504e47')) return 'image/png';
  if (hex.startsWith('47494638')) return 'image/gif';
  if (hex.startsWith('52494646') && hex.slice(16, 24) === '57454250') return 'image/webp';
  if (hex.slice(8, 24) === '6674797061766966') return 'image/avif';
  if (hex.startsWith('424d')) return 'image/bmp';
  if (hex.startsWith('00000100')) return 'image/x-icon';
  const head = new TextDecoder().decode(b).trim();
  if (/^<(\?xml|svg)/i.test(head)) return 'image/svg+xml';
  return '';
}

function cleanName(n) {
  return String(n || '').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
}

export async function toDataURL(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}
