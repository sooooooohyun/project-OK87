// 스크린샷 메모: 보고 있는 화면 일부를 잘라 메모에 담는다.
// 흐름: 시작(패널 버튼 · /스크린샷 · 우클릭) → 페이지에 content/shot.js를 넣어 영역 고르기
//      → 고른 영역만 잘라 작게 줄이고 webp로 압축 → 메모에 저장 → 페이지에서 한 줄 메모 받기
import { addMemo, updateMemo, attachShot } from '../modules/memo/store.js';
import { inboxImage } from '../modules/mindmap/store.js';
import { MEMO_SHOT_MAX_SIDE, MEMO_SHOT_QUALITY, MEMO_PAGE_MAX_SCREENS, MEMO_PAGE_MAX_HEIGHT, MEMO_SHOT_MAX_BYTES } from '../config/defaults.js';

const area = () => chrome.storage.session || chrome.storage.local;

// 돌려줌: { ok, reason? }
// attachTo: 이미 있는 메모 id (그 메모에 사진을 붙임)
// toMap: { map, node, back } 마인드맵 가지에 붙일 때 (찍고 나면 back 탭으로 돌아감)
export async function startShot({ folder = '', tab = null, attachTo = '', toMap = null } = {}) {
  const t = tab || (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0];
  if (!t?.id || !/^https?:/.test(t.url || '')) return { ok: false, reason: '스크린샷은 일반 웹페이지에서만 찍을 수 있어요.' };
  await area().set({ memoShot: { tabId: t.id, folder: String(folder || ''), attachTo: String(attachTo || ''), toMap, at: Date.now() } });
  try {
    await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content/shot.js'] });
    return { ok: true };
  } catch (err) {
    console.warn('[Ok87] 스크린샷 시작 실패:', err);
    return { ok: false, reason: '이 페이지에서는 캡처할 수 없어요. (크롬 웹스토어 같은 곳은 막혀 있어요)' };
  }
}

// content/shot.js가 고른 영역 (CSS 픽셀). 돌려줌: { ok, id, thumb } 또는 { ok: false, reason }
export async function finishShot(msg, sender) {
  const { memoShot } = await area().get('memoShot');
  await area().remove('memoShot');
  if (msg.cancel) return { ok: false };
  const tab = sender.tab;
  if (!tab || !memoShot || memoShot.tabId !== tab.id || Date.now() - memoShot.at > 10 * 60000) return { ok: false, reason: '캡처 시간이 지났어요. 다시 해 주세요.' };
  try {
    const shot = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 95 });
    const bmp = await createImageBitmap(await (await fetch(shot)).blob());
    // 화면 배율(레티나·확대) 맞추기: 캡처 그림 폭 ÷ 창 폭
    const k = bmp.width / Math.max(1, Number(msg.vw) || bmp.width);
    const r = msg.rect || {};
    const sx = clamp(Math.round(r.x * k), 0, bmp.width - 1);
    const sy = clamp(Math.round(r.y * k), 0, bmp.height - 1);
    const sw = clamp(Math.round(r.w * k), 1, bmp.width - sx);
    const sh = clamp(Math.round(r.h * k), 1, bmp.height - sy);
    const scale = Math.min(1, MEMO_SHOT_MAX_SIDE / Math.max(sw, sh));
    const w = Math.max(1, Math.round(sw * scale));
    const h = Math.max(1, Math.round(sh * scale));
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, sx, sy, sw, sh, 0, 0, w, h);
    bmp.close?.();
    const blob = await canvas.convertToBlob({ type: 'image/webp', quality: MEMO_SHOT_QUALITY });
    const data = await toDataURL(blob);
    return save(memoShot, tab, { data, w, h });
  } catch (err) {
    console.warn('[Ok87] 스크린샷 실패:', err);
    return { ok: false, reason: '캡처하지 못했어요. 다시 해 주세요.' };
  }
}

// 패널에 포커스가 있을 때 누른 Enter/Esc/P → 페이지의 고르기 화면으로 전달
export async function keyShot({ key }) {
  const { memoShot } = await area().get('memoShot');
  if (!memoShot?.tabId) return { ok: false };
  await chrome.tabs.sendMessage(memoShot.tabId, { type: 'MEMO_SHOT_KEY', key }).catch(() => {});
  return { ok: true };
}

// 페이지 전체: 위에서부터 한 화면씩 스크롤하며 찍어 이어 붙인다.
// 고정 머리글(position: fixed/sticky)은 두 번째 장부터 숨겨 반복되지 않게. 끝나면 스크롤 원래대로.
export async function finishPage(sender) {
  const { memoShot } = await area().get('memoShot');
  await area().remove('memoShot');
  const tab = sender.tab;
  if (!tab || !memoShot || memoShot.tabId !== tab.id) return { ok: false, reason: '캡처 시간이 지났어요. 다시 해 주세요.' };
  const run = async (func, args = []) => (await chrome.scripting.executeScript({ target: { tabId: tab.id }, func, args }))[0]?.result;
  const info = await run(() => {
    const el = document.scrollingElement || document.documentElement;
    return { total: el.scrollHeight, vh: innerHeight, vw: innerWidth, y0: scrollY };
  });
  if (!info) return { ok: false, reason: '이 페이지는 캡처할 수 없어요.' };
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const scrollTo = (y) => run((yy) => new Promise((res) => {
    window.scrollTo({ top: yy, left: 0, behavior: 'instant' });
    requestAnimationFrame(() => requestAnimationFrame(() => res(scrollY)));
  }), [y]);
  let canvas = null, ctx = null, k = 1, s = 1, maxCss = 0;
  let last = 0;
  try {
    for (let y = 0, i = 0; ; i++) {
      const ay = await scrollTo(y);
      if (i === 1) {
        // 둘째 장부터 고정 머리글 숨기기
        await run(() => {
          for (const el of document.querySelectorAll('body *')) {
            const p = getComputedStyle(el).position;
            if (p === 'fixed' || p === 'sticky') { el.dataset.ok87Hid = el.style.visibility || '-'; el.style.setProperty('visibility', 'hidden', 'important'); }
          }
        });
      }
      await pause(Math.max(0, 550 - (Date.now() - last))); // 캡처는 1초에 2번까지
      last = Date.now();
      const bmp = await createImageBitmap(await (await fetch(await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 92 }))).blob());
      if (!canvas) {
        k = bmp.width / Math.max(1, info.vw);
        s = Math.min(1, MEMO_SHOT_MAX_SIDE / bmp.width);
        maxCss = Math.min(info.total, info.vh * MEMO_PAGE_MAX_SCREENS, Math.floor(MEMO_PAGE_MAX_HEIGHT / (k * s)));
        canvas = new OffscreenCanvas(Math.round(bmp.width * s), Math.round(maxCss * k * s));
        ctx = canvas.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
      }
      ctx.drawImage(bmp, 0, Math.round(ay * k * s), Math.round(bmp.width * s), Math.round(bmp.height * s));
      bmp.close?.();
      const next = ay + info.vh;
      if (next >= maxCss || ay < y - 2 || (i > 0 && ay === y - info.vh)) break; // 끝까지 왔거나 더 안 내려감
      y = next;
    }
  } catch (err) {
    console.warn('[Ok87] 페이지 전체 캡처 실패:', err);
    canvas = null;
  } finally {
    await run((y0) => {
      for (const el of document.querySelectorAll('[data-ok87-hid]')) {
        const v = el.dataset.ok87Hid; el.style.removeProperty('visibility'); if (v !== '-') el.style.visibility = v; delete el.dataset.ok87Hid;
      }
      window.scrollTo({ top: y0, left: 0, behavior: 'instant' });
    }, [info.y0]).catch(() => {});
  }
  if (!canvas) return { ok: false, reason: '페이지 전체를 찍지 못했어요. 화면 전체로 해 보세요.' };
  let blob = await canvas.convertToBlob({ type: 'image/webp', quality: MEMO_SHOT_QUALITY });
  if (blob.size > MEMO_SHOT_MAX_BYTES) blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.5 }); // 너무 크면 한 번 더 줄이기
  const data = await toDataURL(blob);
  return save(memoShot, tab, { data, w: canvas.width, h: canvas.height });
}

// 스크롤 칸 전체: 페이지 안에서 따로 스크롤되는 칸(content/shot.js가 data-ok87-box 표시를 붙임)을
// 위에서부터 보이는 높이만큼씩 내리며 찍고, 그 칸 부분만 잘라 세로로 이어 붙인다. 끝나면 스크롤 원래대로.
export async function finishBox(sender) {
  const { memoShot } = await area().get('memoShot');
  await area().remove('memoShot');
  const tab = sender.tab;
  if (!tab || !memoShot || memoShot.tabId !== tab.id) return { ok: false, reason: '캡처 시간이 지났어요. 다시 해 주세요.' };
  const run = async (func, args = []) => (await chrome.scripting.executeScript({ target: { tabId: tab.id }, func, args }))[0]?.result;
  // 칸이 화면 밖으로 걸쳐 있으면 먼저 보이게 맞춘다 (칸이 화면보다 크면 칸 위쪽에 맞춤)
  const info = await run(() => {
    const el = document.querySelector('[data-ok87-box]');
    if (!el) return null;
    const x0 = scrollX, y0 = scrollY;
    const r = el.getBoundingClientRect();
    if (r.top < 0 || r.bottom > innerHeight) {
      const dy = r.height <= innerHeight ? r.top - (innerHeight - r.height) / 2 : r.top;
      window.scrollBy({ top: dy, left: 0, behavior: 'instant' });
    }
    return { x0, y0, st0: el.scrollTop, total: el.scrollHeight, vw: innerWidth };
  });
  if (!info) return { ok: false, reason: '고른 칸을 찾지 못했어요. 다시 해 주세요.' };
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  // 칸을 yy까지 내리고, 실제 내려간 위치와 화면에 보이는 칸 안쪽 영역을 돌려준다
  const step = (y) => run((yy) => new Promise((res) => {
    const el = document.querySelector('[data-ok87-box]');
    if (!el) return res(null);
    el.scrollTo({ top: yy, left: el.scrollLeft, behavior: 'instant' });
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const b = el.getBoundingClientRect();
      const top = b.top + el.clientTop, left = b.left + el.clientLeft;
      res({
        st: el.scrollTop, top,
        vt: Math.max(0, top), vb: Math.min(innerHeight, top + el.clientHeight),
        vl: Math.max(0, left), vr: Math.min(innerWidth, left + el.clientWidth),
        total: el.scrollHeight,
      });
    }));
  }), [y]);
  const MAX_SHOTS = 40;
  let canvas = null, ctx = null, k = 1, s = 1, maxCss = 0, last = 0, prev = -1, filled = 0;
  try {
    for (let y = 0, i = 0; i < MAX_SHOTS; i++) {
      const g = await step(y);
      if (!g || g.vb - g.vt < 8 || g.vr - g.vl < 8) break;
      if (i > 0 && g.st <= prev) break; // 더 안 내려감
      if (i === 1) {
        // 둘째 장부터: 칸 안의 고정 머리글, 칸 위에 떠 있는 고정 요소를 숨겨 반복되지 않게
        await run(() => {
          const box = document.querySelector('[data-ok87-box]');
          if (!box) return;
          const br = box.getBoundingClientRect();
          for (const el of document.querySelectorAll('body *')) {
            if (el === box || el.contains(box)) continue;
            const p = getComputedStyle(el).position;
            if (p !== 'fixed' && p !== 'sticky') continue;
            const r = el.getBoundingClientRect();
            const over = r.right > br.left && r.left < br.right && r.bottom > br.top && r.top < br.bottom;
            if (!box.contains(el) && !over) continue;
            el.dataset.ok87Hid = el.style.visibility || '-';
            el.style.setProperty('visibility', 'hidden', 'important');
          }
        });
      }
      await pause(Math.max(0, 550 - (Date.now() - last))); // 캡처는 1초에 2번까지
      last = Date.now();
      const bmp = await createImageBitmap(await (await fetch(await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 92 }))).blob());
      const vw = g.vr - g.vl, vh = g.vb - g.vt;
      if (!canvas) {
        k = bmp.width / Math.max(1, info.vw);
        s = Math.min(1, MEMO_SHOT_MAX_SIDE / (vw * k));
        maxCss = Math.min(g.total, Math.floor(MEMO_PAGE_MAX_HEIGHT / (k * s)));
        canvas = new OffscreenCanvas(Math.max(1, Math.round(vw * k * s)), Math.max(1, Math.round(maxCss * k * s)));
        ctx = canvas.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      // 이번 장이 담은 칸 안쪽 위치 (칸 맨 위 기준)
      const at = g.st + (g.vt - g.top);
      ctx.drawImage(bmp, Math.round(g.vl * k), Math.round(g.vt * k), Math.round(vw * k), Math.round(vh * k),
        0, Math.round(at * k * s), canvas.width, Math.round(vh * k * s));
      bmp.close?.();
      prev = g.st;
      const end = at + vh;
      filled = Math.max(filled, end);
      if (end >= maxCss - 1) break; // 끝까지 담음
      y = g.st + vh;
    }
  } catch (err) {
    console.warn('[Ok87] 스크롤 칸 캡처 실패:', err);
    canvas = null;
  } finally {
    await run((x0, y0, st0) => {
      for (const el of document.querySelectorAll('[data-ok87-hid]')) {
        const v = el.dataset.ok87Hid; el.style.removeProperty('visibility'); if (v !== '-') el.style.visibility = v; delete el.dataset.ok87Hid;
      }
      document.querySelector('[data-ok87-box]')?.scrollTo({ top: st0, behavior: 'instant' });
      window.scrollTo({ top: y0, left: x0, behavior: 'instant' });
    }, [info.x0, info.y0, info.st0]).catch(() => {});
  }
  if (!canvas) return { ok: false, reason: '이 칸은 찍지 못했어요. 드래그로 골라 보세요.' };
  // 끝까지 못 담았으면 (장 수 한도 등) 빈 아래쪽을 잘라낸다
  let out = canvas;
  const usedH = Math.min(canvas.height, Math.round(filled * k * s));
  if (usedH > 0 && usedH < canvas.height - 2) {
    out = new OffscreenCanvas(canvas.width, usedH);
    out.getContext('2d').drawImage(canvas, 0, 0);
  }
  let blob = await out.convertToBlob({ type: 'image/webp', quality: MEMO_SHOT_QUALITY });
  if (blob.size > MEMO_SHOT_MAX_BYTES) blob = await out.convertToBlob({ type: 'image/webp', quality: 0.5 });
  const data = await toDataURL(blob);
  return save(memoShot, tab, { data, w: out.width, h: out.height });
}

// 페이지에서 적은 한 줄 메모
export async function noteShot({ id, text }) {
  if (id && String(text || '').trim()) await updateMemo(id, { text });
  return { ok: true };
}

// 새 메모로 저장하거나, 고르기 전에 정한 메모에 붙인다
async function save(memoShot, tab, img) {
  if (memoShot.toMap?.map) {
    await inboxImage(memoShot.toMap.map, memoShot.toMap.node, { ...img, url: tab.url || '', title: tab.title || '' });
    const back = memoShot.toMap.back;
    if (back) setTimeout(() => chrome.tabs.update(back, { active: true }).catch(() => {}), 900);
    return { ok: true, attached: true, toast: '마인드맵 가지에 붙였어요!' };
  }
  if (memoShot.attachTo) {
    const m = await attachShot(memoShot.attachTo, img);
    if (m) return { ok: true, id: m.id, thumb: img.data, attached: true };
  }
  const memo = await addMemo({ text: '', url: tab.url || '', title: tab.title || '', folder: memoShot.folder, img });
  return { ok: true, id: memo?.id, thumb: img.data };
}

function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

async function toDataURL(blob) {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  return `data:${blob.type || 'image/webp'};base64,${btoa(s)}`;
}
