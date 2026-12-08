// 웹페이지 그림 우클릭 → "Ok87 그림 저장": 원본 그대로 메모에 넣는다 (서비스 워커 쪽, DOM 없음)
// 받을 때 PNG·JPG 변환은 패널 메모 카드에서 한다.
import { addMemo } from '../modules/memo/store.js';
import { IMG_SAVE_MAX_BYTES, IMG_SAVE_MAX_SIDE } from '../config/defaults.js';

const EXT_MIME = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif',
  bmp: 'image/bmp', svg: 'image/svg+xml', ico: 'image/x-icon', apng: 'image/apng'
};

// 돌려줌: { ok, reason? }
export async function saveImageFromUrl({ srcUrl, pageUrl = '', title = '' }) {
  if (!srcUrl || /^blob:/i.test(srcUrl)) return { ok: false, reason: '이 그림은 바로 가져올 수 없어요. 스크린샷으로 담아 주세요.' };
  try {
    const res = await fetch(srcUrl, { credentials: 'include' });
    if (!res.ok) throw new Error(String(res.status));
    let blob = await res.blob();
    const path = (() => { try { return new URL(srcUrl).pathname; } catch { return ''; } })();
    const file = decodeURIComponent((/[^/]+$/.exec(path) || [''])[0]);
    const ext = (/\.([a-z0-9]{2,5})$/i.exec(file) || [])[1]?.toLowerCase() || '';
    let mime = String(blob.type || '').toLowerCase();
    if (!mime.startsWith('image/')) mime = EXT_MIME[ext] || '';
    if (!mime) return { ok: false, reason: '그림 파일이 아니에요.' };
    if (blob.type !== mime) blob = new Blob([blob], { type: mime });
    let w = 0, h = 0, data = '';
    if (mime === 'image/svg+xml') {
      ({ w, h } = svgSize(await blob.text()));
      data = await toDataURL(blob);
    } else {
      const bmp = await createImageBitmap(blob);
      w = bmp.width; h = bmp.height;
      if (blob.size > IMG_SAVE_MAX_BYTES || Math.max(w, h) > IMG_SAVE_MAX_SIDE * 1.5) {
        const k = Math.min(1, IMG_SAVE_MAX_SIDE / Math.max(w, h));
        const c = new OffscreenCanvas(Math.round(w * k), Math.round(h * k));
        c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
        data = await toDataURL(await c.convertToBlob({ type: 'image/webp', quality: 0.9 }));
        w = c.width; h = c.height;
      } else data = await toDataURL(blob);
      bmp.close?.();
    }
    const name = file.replace(/\.[a-z0-9]{2,5}$/i, '').slice(0, 60);
    const memo = await addMemo({ text: '', url: pageUrl, title, img: { data, w, h, fmt: mime, name } });
    return memo ? { ok: true, id: memo.id } : { ok: false, reason: '저장하지 못했어요.' };
  } catch (err) {
    console.warn('[Ok87] 그림 저장 실패:', err);
    return { ok: false, reason: '그림을 받아 오지 못했어요. 스크린샷으로 담아 보세요.' };
  }
}

function svgSize(text) {
  const head = text.slice(0, 2000);
  const num = (re) => Number((re.exec(head) || [])[1]) || 0;
  let w = num(/<svg[^>]*\swidth="([\d.]+)(?:px)?"/i);
  let h = num(/<svg[^>]*\sheight="([\d.]+)(?:px)?"/i);
  const vb = /viewBox="[\d.\-]+[\s,]+[\d.\-]+[\s,]+([\d.]+)[\s,]+([\d.]+)"/i.exec(head);
  if ((!w || !h) && vb) { w = Number(vb[1]); h = Number(vb[2]); }
  return { w: Math.round(w) || 1024, h: Math.round(h) || 1024 };
}

export async function toDataURL(blob) {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  return `data:${blob.type || 'application/octet-stream'};base64,${btoa(s)}`;
}
