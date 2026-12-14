// 가벼운 함수 그래프 (캔버스 하나, 라이브러리 없음).
// 끌면 움직이고, 휠·버튼으로 확대·축소, 만지면(마우스를 올리면) 그 x 의 값을 보여 준다.
// 화면 색은 패널 색(라이트/다크)을 그대로 따르고, 내보내는 PNG 는 항상 흰 바탕 + 남색이라 어디에 붙여도 깔끔하다.
import { compile } from './sci.js';

export const COLORS = ['#1f3566', '#3d7ccc', '#c2415d'];       // 남색 · 파랑 · 장미 (그래프 선 색, 라이트)
const DARK_COLORS = ['#a3b3d2', '#6fa8e8', '#e7a3b2'];          // 다크에서는 밝게
const LIGHT = { bg: '#ffffff', grid: 'rgba(23,34,56,.08)', axis: 'rgba(23,34,56,.45)', text: '#5a6b8c', ink: '#172238' };

const niceStep = (raw) => {
  const p = 10 ** Math.floor(Math.log10(raw));
  const f = raw / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
};
const fmt = (v) => {
  if (Math.abs(v) < 1e-12) return '0';
  const a = Math.abs(v);
  if (a >= 1e6 || a < 1e-4) return v.toExponential(1).replace('e+', 'e');
  return String(Number(v.toPrecision(6)));
};

export function createGraph(canvas, { env, onView } = {}) {
  const ctx = canvas.getContext('2d');
  const state = { fns: [], view: { cx: 0, cy: 0, s: 36 }, hover: null }; // s = 1칸(단위)이 몇 픽셀인지
  let W = 0, H = 0, dpr = 1, raf = 0;

  function palette() {
    const cs = getComputedStyle(canvas);
    const get = (n, d) => cs.getPropertyValue(n).trim() || d;
    const dark = document.documentElement.dataset.theme === 'dark';
    return {
      bg: get('--surface', dark ? '#162033' : '#ffffff'),
      grid: get('--line', 'rgba(23,34,56,.08)'),
      axis: get('--faint', '#7b90bb'),
      text: get('--mute', '#5a6b8c'),
      ink: get('--ink', '#172238'),
      colors: dark ? DARK_COLORS : COLORS
    };
  }

  function resize() {
    const r = canvas.getBoundingClientRect();
    if (!r.width) return;
    dpr = Math.min(window.devicePixelRatio || 1, 3);
    W = Math.round(r.width); H = Math.round(r.height);
    canvas.width = W * dpr; canvas.height = H * dpr;
    draw();
  }

  const toPx = (x, y, v = state.view) => [W / 2 + (x - v.cx) * v.s, H / 2 - (y - v.cy) * v.s];
  const toXY = (px, py, v = state.view) => [v.cx + (px - W / 2) / v.s, v.cy - (py - H / 2) / v.s];

  // c = 그릴 곳, w×h = 크기, pal = 색, view = 보이는 범위
  function paint(c, w, h, pal, view, { hover = null, legend = false, scale = 1 } = {}) {
    const px = (x) => w / 2 + (x - view.cx) * view.s;
    const py = (y) => h / 2 - (y - view.cy) * view.s;
    c.fillStyle = pal.bg; c.fillRect(0, 0, w, h);
    const step = niceStep(60 / view.s);
    const [x0, y1] = [view.cx - w / 2 / view.s, view.cy + h / 2 / view.s];
    const [x1, y0] = [view.cx + w / 2 / view.s, view.cy - h / 2 / view.s];
    c.lineWidth = 1; c.font = `${10.5 * scale}px system-ui, sans-serif`;
    // 격자 + 눈금 글자
    c.strokeStyle = pal.grid; c.fillStyle = pal.text; c.beginPath();
    for (let x = Math.ceil(x0 / step) * step; x <= x1; x += step) { const X = Math.round(px(x)) + .5; c.moveTo(X, 0); c.lineTo(X, h); }
    for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) { const Y = Math.round(py(y)) + .5; c.moveTo(0, Y); c.lineTo(w, Y); }
    c.stroke();
    const ax = Math.min(Math.max(px(0), 0), w), ay = Math.min(Math.max(py(0), 0), h);
    c.strokeStyle = pal.axis; c.beginPath(); c.moveTo(0, Math.round(ay) + .5); c.lineTo(w, Math.round(ay) + .5); c.moveTo(Math.round(ax) + .5, 0); c.lineTo(Math.round(ax) + .5, h); c.stroke();
    c.textBaseline = 'top'; c.textAlign = 'center';
    const ly = ay > h - 16 * scale ? ay - 14 * scale : ay + 3 * scale;
    for (let x = Math.ceil(x0 / step) * step; x <= x1; x += step) if (Math.abs(x) > step / 2) c.fillText(fmt(x), Math.min(Math.max(px(x), 14 * scale), w - 14 * scale), ly);
    c.textAlign = ax > w - 34 * scale ? 'right' : 'left';
    const lx = ax > w - 34 * scale ? ax - 4 * scale : ax + 4 * scale;
    c.textBaseline = 'middle';
    for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) if (Math.abs(y) > step / 2) c.fillText(fmt(y), lx, Math.min(Math.max(py(y), 8 * scale), h - 8 * scale));
    // 곡선
    c.save(); c.beginPath(); c.rect(0, 0, w, h); c.clip();
    c.lineJoin = 'round'; c.lineCap = 'round'; c.lineWidth = 2.2 * scale;
    state.fns.forEach((f, i) => {
      if (!f.fn) return;
      c.strokeStyle = pal.colors[i % pal.colors.length]; c.beginPath();
      let pen = false, prev = NaN;
      const n = Math.ceil(w / (1.2 * scale));
      for (let k = 0; k <= n; k++) {
        const X = (k / n) * w;
        const y = f.fn((X - w / 2) / view.s + view.cx);
        const Y = py(y);
        if (!Number.isFinite(Y) || Math.abs(Y) > 1e5) { pen = false; prev = NaN; continue; }
        if (pen && Math.abs(Y - prev) > h * 1.2) pen = false; // 점근선(tan 같은 끊어진 곳)에서는 잇지 않는다
        if (pen) c.lineTo(X, Y); else c.moveTo(X, Y);
        pen = true; prev = Y;
      }
      c.stroke();
    });
    c.restore();
    // 범례 (PNG 에만)
    if (legend) {
      c.textAlign = 'left'; c.textBaseline = 'middle'; c.font = `600 ${12 * scale}px system-ui, sans-serif`;
      let y = 16 * scale;
      state.fns.forEach((f, i) => {
        if (!f.fn) return;
        c.fillStyle = pal.colors[i % pal.colors.length]; c.fillRect(12 * scale, y - 2 * scale, 14 * scale, 4 * scale);
        c.fillStyle = pal.ink; c.fillText(`y = ${f.src}`, 32 * scale, y);
        y += 20 * scale;
      });
    }
    // 만졌을 때 값
    if (hover) {
      const f = state.fns.find((q) => q.fn);
      if (f) {
        const hx = (hover - w / 2) / view.s + view.cx, hy = f.fn(hx);
        c.strokeStyle = pal.axis; c.setLineDash([3, 3]); c.beginPath(); c.moveTo(hover + .5, 0); c.lineTo(hover + .5, h); c.stroke(); c.setLineDash([]);
        if (Number.isFinite(hy)) {
          const Y = py(hy);
          c.fillStyle = pal.colors[state.fns.indexOf(f) % pal.colors.length]; c.beginPath(); c.arc(hover, Y, 4, 0, 6.3); c.fill();
          c.strokeStyle = pal.bg; c.lineWidth = 1.5; c.stroke();
          const txt = `x ${fmt(hx)}  y ${fmt(hy)}`;
          c.font = '600 11px system-ui, sans-serif';
          const tw = c.measureText(txt).width + 14, bx = Math.min(Math.max(hover - tw / 2, 4), w - tw - 4), by = Y < 34 ? Y + 12 : Y - 30;
          c.fillStyle = pal.ink; c.beginPath(); c.roundRect(bx, by, tw, 22, 11); c.fill();
          c.fillStyle = pal.bg; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(txt, bx + 7, by + 11.5);
        }
      }
    }
  }

  function draw() {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      if (!W) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      paint(ctx, W, H, palette(), state.view, { hover: state.hover });
    });
  }

  // ── 식 ──
  function setFns(list) {
    state.fns = list.map((src) => {
      const t = String(src || '').trim();
      if (!t) return { src: '', fn: null, err: '' };
      try { const { fn } = compile(t, env); return { src: t, fn, err: '' }; } catch (e) { return { src: t, fn: null, err: e.message }; }
    });
    draw();
    return state.fns.map((f) => f.err);
  }

  // ── 움직이기 ──
  const changed = () => { draw(); onView?.({ ...state.view }); };
  let drag = null;
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY, cx: state.view.cx, cy: state.view.cy, moved: false };
  });
  canvas.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect();
    if (drag) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
      if (drag.moved) { state.hover = null; state.view.cx = drag.cx - dx / state.view.s; state.view.cy = drag.cy + dy / state.view.s; canvas.classList.add('grab'); changed(); return; }
    }
    state.hover = e.clientX - r.left; draw();
  });
  const end = () => { drag = null; canvas.classList.remove('grab'); };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('pointerleave', () => { state.hover = null; draw(); });
  function zoomAt(f, px, py) {
    const v = state.view;
    const s = Math.min(Math.max(v.s * f, 0.5), 5000);
    const [x, y] = toXY(px, py);
    v.s = s;
    v.cx = x - (px - W / 2) / s; v.cy = y + (py - H / 2) / s;
    changed();
  }
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = canvas.getBoundingClientRect();
    zoomAt(Math.exp(-e.deltaY * 0.0016), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });
  canvas.addEventListener('dblclick', () => reset());

  function reset() { state.view = { cx: 0, cy: 0, s: 36 }; changed(); }
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  const mo = new MutationObserver(draw); // 라이트 ↔ 다크 바뀌면 다시 그리기
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  // ── PNG (항상 흰 바탕) ──
  function exportPNG(width = 960, height = 600) {
    const c = document.createElement('canvas');
    c.width = width; c.height = height;
    const ratio = width / (W || 300);
    const view = { cx: state.view.cx, cy: state.view.cy, s: state.view.s * ratio };
    // 화면과 같은 영역이 보이도록 높이 비율도 맞춘다
    view.s = state.view.s * Math.min(width / (W || 300), height / (H || 190));
    paint(c.getContext('2d'), width, height, { ...LIGHT, colors: COLORS }, view, { legend: true, scale: width / 480 });
    return { dataUrl: c.toDataURL('image/png'), w: width, h: height };
  }

  return {
    setFns, reset, resize, exportPNG, draw,
    zoom: (f) => zoomAt(f, W / 2, H / 2),
    getView: () => ({ ...state.view }),
    setView: (v) => { if (v && Number.isFinite(v.cx) && Number.isFinite(v.cy) && v.s > 0) { state.view = { cx: v.cx, cy: v.cy, s: v.s }; draw(); } },
    destroy() { ro.disconnect(); mo.disconnect(); cancelAnimationFrame(raf); }
  };
}
