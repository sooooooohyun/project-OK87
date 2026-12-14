// 컴퓨터에서 끌어온 표 파일 읽기 (엑셀 .xlsx · .csv · .tsv) — 라이브러리 없이 크롬 내장 기능만 쓴다.
//  - .xlsx 는 zip 안에 xml 이 들어 있는 파일: DecompressionStream 으로 풀어서 첫 시트를 읽는다.
//  - 옛 .xls 는 구조가 달라서 못 읽는다 → 안내 문구를 돌려준다.
// 돌려주는 모양: { rows: string[][], name }  또는 { error }

export const SHEET_EXT = /\.(xlsx|xlsm|csv|tsv|xls)$/i;
const MAX_ROWS = 400;
const MAX_COLS = 30;

export const isSheetFile = (f) => SHEET_EXT.test(f?.name || '');

export async function readSheetFile(file) {
  const name = String(file.name || '').replace(/\.[a-z0-9]+$/i, '');
  const ext = (/\.([a-z0-9]+)$/i.exec(file.name || '') || [])[1]?.toLowerCase();
  try {
    let rows;
    if (ext === 'xls') return { error: '옛 엑셀(.xls)은 바로 못 읽어요. 엑셀에서 "다른 이름으로 저장 → .xlsx 또는 CSV"로 저장해서 끌어 주세요.' };
    if (ext === 'csv' || ext === 'tsv') rows = parseDelimited(await decodeText(file), ext === 'tsv' ? '\t' : '');
    else rows = await readXlsx(await file.arrayBuffer());
    rows = tidyRegion(rows);
    if (!rows.length) return { error: '표 안에 글자가 없어요.' };
    return { rows, name };
  } catch (e) {
    return { error: e?.message || '표 파일을 읽지 못했어요.' };
  }
}

// CSV 는 한글이 EUC-KR 로 저장된 것도 많다 → UTF-8 이 깨지면 EUC-KR 로 다시 읽기
async function decodeText(file) {
  const buf = await file.arrayBuffer();
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^﻿/, ''); } catch {}
  try { return new TextDecoder('euc-kr').decode(buf); } catch { return new TextDecoder().decode(buf); }
}

// 따옴표·쉼표·줄바꿈을 지키며 나누기. 구분자를 안 주면 첫 줄에서 알아낸다
export function parseDelimited(text, sep = '') {
  const s = String(text).replace(/\r\n?/g, '\n');
  if (!sep) {
    const head = s.split('\n', 1)[0];
    const cnt = (ch) => head.split(ch).length - 1;
    sep = cnt('\t') > cnt(',') && cnt('\t') > cnt(';') ? '\t' : cnt(';') > cnt(',') ? ';' : ',';
  }
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < s.length && rows.length <= MAX_ROWS; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
    } else if (c === '"' && !cell) q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.slice(0, MAX_COLS));
}

// ── xlsx ──
async function readXlsx(buf) {
  const files = await unzip(buf, (n) => /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(n));
  const text = (n) => (files[n] ? new TextDecoder().decode(files[n]) : '');
  // 첫 번째 시트 파일 찾기 (workbook → rels)
  let sheetPath = '';
  const wb = text('xl/workbook.xml');
  const rid = /<sheet\b[^>]*\br:id="([^"]+)"/.exec(wb)?.[1];
  if (rid) {
    for (const m of text('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b[^>]*>/g)) {
      if (new RegExp(`\\bId="${rid}"`).test(m[0])) { const t = /\bTarget="([^"]+)"/.exec(m[0])?.[1]; if (t) sheetPath = t.replace(/^\/?(xl\/)?/, 'xl/'); }
    }
  }
  if (!files[sheetPath]) sheetPath = Object.keys(files).filter((n) => n.startsWith('xl/worksheets/')).sort()[0] || '';
  if (!sheetPath) throw new Error('엑셀 파일 안에서 시트를 찾지 못했어요.');
  const shared = [];
  for (const si of text('xl/sharedStrings.xml').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) {
    shared.push([...si[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((t) => unxml(t[1])).join(''));
  }
  const rows = [];
  for (const rm of text(sheetPath).matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
    const ri = (Number(/\br="(\d+)"/.exec(rm[1])?.[1]) || rows.length + 1) - 1;
    if (ri >= MAX_ROWS) break;
    const row = [];
    for (const cm of rm[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1];
      const ref = /\br="([A-Z]+)\d+"/.exec(attrs)?.[1];
      const ci = ref ? colIndex(ref) : row.length;
      if (ci >= MAX_COLS) continue;
      const t = /\bt="(\w+)"/.exec(attrs)?.[1] || '';
      const body = cm[2] || '';
      const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
      let val = '';
      if (t === 'inlineStr') val = [...body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((x) => unxml(x[1])).join('');
      else if (v == null) val = '';
      else if (t === 's') val = shared[Number(v)] ?? '';
      else if (t === 'b') val = v === '1' ? 'TRUE' : 'FALSE';
      else if (t === 'str' || t === 'e') val = unxml(v);
      else val = fmtNum(v);
      while (row.length < ci) row.push('');
      row[ci] = val;
    }
    while (rows.length < ri) rows.push([]);
    rows[ri] = row;
  }
  return rows;
}

const unxml = (s) => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&');
const colIndex = (L) => [...L].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
// 숫자는 부동소수점 찌꺼기(0.30000000000000004) 없이
function fmtNum(v) {
  const n = Number(v);
  return Number.isFinite(n) ? String(Math.round(n * 1e10) / 1e10) : unxml(v);
}

// 아주 작은 zip 풀기: 끝 목록 → 각 파일 (저장/deflate 만)
async function unzip(buf, want) {
  const dv = new DataView(buf);
  const u8 = new Uint8Array(buf);
  let end = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error('엑셀(.xlsx) 파일이 아니에요.');
  const n = dv.getUint16(end + 10, true);
  let p = dv.getUint32(end + 16, true);
  const out = {};
  for (let k = 0; k < n; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
    const off = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + elen + clen;
    if (!want(name)) continue;
    const ds = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true);
    const raw = u8.subarray(ds, ds + csize);
    out[name] = method === 0 ? raw : await inflate(raw);
  }
  return out;
}
async function inflate(raw) {
  const ds = new DecompressionStream('deflate-raw');
  const w = ds.writable.getWriter();
  w.write(raw); w.close();
  return new Uint8Array(await new Response(ds.readable).arrayBuffer());
}

// ── 채워진 표 영역만 고르기 ──
// 앞뒤의 빈 줄·빈 열을 자르고, 빈 줄·빈 열로 갈라진 덩어리가 여럿이면 가장 많이 채워진 덩어리만 남긴다.
export function tidyRegion(rows) {
  const g = (rows || []).map((r) => (r || []).map((c) => String(c ?? '').replace(/\s+/g, ' ').trim()));
  const R = g.length;
  const C = Math.max(0, ...g.map((r) => r.length));
  if (!R || !C) return [];
  const seen = Array.from({ length: R }, () => new Array(C).fill(false));
  const filled = (r, c) => Boolean(g[r][c]);
  let best = null;
  // 칸이 이웃(위·아래·왼·오른, 대각선까지)과 이어진 덩어리 찾기. 사이에 빈 칸 하나쯤은 같은 표로 본다(합친 칸·빈 칸 때문).
  for (let r0 = 0; r0 < R; r0++) for (let c0 = 0; c0 < C; c0++) {
    if (!filled(r0, c0) || seen[r0][c0]) continue;
    const st = [[r0, c0]];
    seen[r0][c0] = true;
    let top = r0, bot = r0, left = c0, right = c0, n = 0;
    while (st.length) {
      const [r, c] = st.pop();
      n++;
      top = Math.min(top, r); bot = Math.max(bot, r); left = Math.min(left, c); right = Math.max(right, c);
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        const nr = r + dr, nc = c + dc;
        if (nr < 0 || nc < 0 || nr >= R || nc >= C || seen[nr][nc] || !filled(nr, nc)) continue;
        seen[nr][nc] = true; st.push([nr, nc]);
      }
    }
    if (!best || n > best.n) best = { n, top, bot, left, right };
  }
  if (!best) return [];
  const out = [];
  for (let r = best.top; r <= best.bot; r++) {
    const row = [];
    for (let c = best.left; c <= best.right; c++) row.push(g[r][c] || '');
    out.push(row);
  }
  return out.filter((r) => r.some(Boolean)).slice(0, MAX_ROWS);
}

// 줄들 → 표 HTML (머리줄 = 첫 줄)
const escH = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
export function rowsToTableHTML(rows) {
  const n = Math.max(...rows.map((r) => r.length));
  const tr = (r, tag) => `<tr>${Array.from({ length: n }, (_, i) => `<${tag}>${escH(r[i] || '') || '<br>'}</${tag}>`).join('')}</tr>`;
  return `<table><tbody>${rows.map((r, i) => tr(r, i === 0 ? 'th' : 'td')).join('')}</tbody></table><p><br></p>`;
}
