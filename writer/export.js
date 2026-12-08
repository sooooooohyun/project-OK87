// 긴 글 내보내기: Word(.docx) · 마크다운(.md, 노션 호환) · 텍스트(.txt) · HTML. PDF 는 인쇄(writer.js)로 한다.
// 입력은 글쓰기 화면 본문을 복제한 DOM (검토 표시 등은 이미 빠진 상태).
import { makeZip } from './zip.js';

const BLOCK = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'BLOCKQUOTE', 'PRE', 'TABLE', 'HR', 'IMG', 'DETAILS']);
// 글자색 (span data-c) → 내보낼 때 쓰는 색
const COLOR_HEX = { mute: '7B90BB', navy: '3B5287', sky: '5A73A6', rose: 'C4566D' };
// 토글 안쪽 (제목 summary 는 빼고)
const inner = (det) => { const d = document.createElement('div'); for (const c of det.childNodes) if (!(c.nodeType === 1 && c.tagName === 'SUMMARY')) d.appendChild(c.cloneNode(true)); return d; };
const xml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const isCheck = (ul) => ul?.tagName === 'UL' && ul.hasAttribute('data-check');
const safeHref = (a) => { const h = a.getAttribute('href') || ''; return /^(https?:|mailto:)/i.test(h) ? h : ''; };

// 맨 위에 글자만 떠 있는 줄은 문단으로 묶어서 다룬다
function blocksOf(root) {
  const out = [];
  let loose = null;
  for (const n of [...root.childNodes]) {
    if (n.nodeType === 1 && BLOCK.has(n.tagName)) { loose = null; out.push(n); continue; }
    if (n.nodeType === 3 && !n.textContent.trim() && !loose) continue;
    if (n.nodeType === 1 && n.tagName === 'BR' && !loose) continue;
    if (!loose) { loose = document.createElement('p'); out.push(loose); }
    loose.appendChild(n.cloneNode(true));
  }
  return out;
}

// ───────── 맨 글자 (.txt) ─────────
export function toText(root, title) {
  const lines = [];
  const walk = (el, depth = 0) => {
    for (const b of blocksOf(el)) {
      const t = b.tagName;
      if (t === 'UL' || t === 'OL') {
        [...b.children].forEach((li, i) => {
          const mark = isCheck(b) ? (li.dataset.done === '1' ? '☑' : '☐') : t === 'OL' ? `${i + 1}.` : '•';
          const own = [...li.childNodes].filter((x) => !(x.nodeType === 1 && /^(UL|OL)$/.test(x.tagName)));
          const d = document.createElement('div'); own.forEach((x) => d.appendChild(x.cloneNode(true)));
          lines.push(`${'  '.repeat(depth)}${mark} ${d.textContent.trim()}`);
          for (const sub of li.querySelectorAll(':scope > ul, :scope > ol')) { const w = document.createElement('div'); w.appendChild(sub.cloneNode(true)); walk(w, depth + 1); }
        });
        lines.push('');
      } else if (t === 'TABLE') {
        for (const tr of b.querySelectorAll('tr')) lines.push([...tr.children].map((c) => c.textContent.replace(/\s+/g, ' ').trim()).join(' | '));
        lines.push('');
      } else if (t === 'HR') lines.push('──────────', '');
      else if (t === 'IMG') lines.push('[그림]', '');
      else if (t === 'BLOCKQUOTE') lines.push(...b.textContent.split('\n').map((x) => `> ${x}`), '');
      else if (t === 'DETAILS') { lines.push(`▸ ${b.querySelector('summary')?.textContent.trim() || ''}`); walk(inner(b), depth + 1); }
      else lines.push(b.textContent.replace(/ /g, ' '), '');
    }
  };
  walk(root);
  return `${title ? `${title}\n\n` : ''}${lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`;
}

// ───────── 마크다운 (.md): 노션에 끌어다 놓으면 제목·목록·체크·표가 살아난다 ─────────
function mdInline(node) {
  let s = '';
  for (const n of node.childNodes) {
    if (n.nodeType === 3) { s += n.textContent.replace(/ /g, ' ').replace(/([\\`*_[\]<>])/g, '\\$1'); continue; }
    if (n.nodeType !== 1) continue;
    const t = n.tagName;
    if (t === 'BR') { s += '  \n'; continue; }
    if (t === 'IMG') { const src = n.getAttribute('src') || ''; s += /^https?:/.test(src) ? `![${n.alt || '그림'}](${src})` : '(그림)'; continue; }
    if (/^(UL|OL)$/.test(t)) continue;
    const inner = mdInline(n);
    if (!inner.trim()) { s += inner; continue; }
    const wrap = (m) => { const lead = inner.match(/^\s*/)[0]; const tail = inner.match(/\s*$/)[0]; return `${lead}${m}${inner.trim()}${m}${tail}`; };
    if (t === 'B' || t === 'STRONG') s += wrap('**');
    else if (t === 'I' || t === 'EM') s += wrap('*');
    else if (t === 'S' || t === 'DEL' || t === 'STRIKE') s += wrap('~~');
    else if (t === 'CODE') s += `\`${n.textContent}\``;
    else if (t === 'A' && safeHref(n)) s += `[${inner}](${safeHref(n)})`;
    else s += inner;
  }
  return s;
}
function mdList(list, indent) {
  const out = [];
  [...list.children].forEach((li, i) => {
    const mark = isCheck(list) ? `- [${li.dataset.done === '1' ? 'x' : ' '}] ` : list.tagName === 'OL' ? `${i + 1}. ` : '- ';
    out.push(`${indent}${mark}${mdInline(li).trim()}`);
    for (const sub of li.querySelectorAll(':scope > ul, :scope > ol')) out.push(...mdList(sub, indent + ' '.repeat(mark.length > 4 ? 4 : mark.length)));
  });
  return out;
}
export function toMarkdown(root, title) {
  const out = title ? [`# ${title}`, ''] : [];
  for (const b of blocksOf(root)) {
    const t = b.tagName;
    if (/^H[1-6]$/.test(t)) out.push(`${'#'.repeat(Math.min(Number(t[1]) + (title ? 1 : 0), 6))} ${mdInline(b).trim()}`, '');
    else if (t === 'UL' || t === 'OL') out.push(...mdList(b, ''), '');
    else if (t === 'BLOCKQUOTE' || b.hasAttribute?.('data-callout')) out.push(...mdInline(b).split('\n').map((x) => `> ${x.trim()}`), '');
    else if (t === 'DETAILS') { const h = mdInline(b.querySelector('summary') || document.createElement('i')).trim(); out.push(...(h ? [`**${h}**`, ''] : []), toMarkdown(inner(b), '').trim(), ''); }
    else if (t === 'PRE') out.push('```', b.textContent.replace(/\n$/, ''), '```', '');
    else if (t === 'HR') out.push('---', '');
    else if (t === 'IMG') out.push(mdInline({ childNodes: [b] }), '');
    else if (t === 'TABLE') {
      const rows = [...b.querySelectorAll('tr')].map((tr) => [...tr.children].map((c) => mdInline(c).replace(/\n/g, ' ').replace(/\|/g, '\\|').trim()));
      if (!rows.length) continue;
      const w = Math.max(...rows.map((r) => r.length));
      const fill = (r) => `| ${[...r, ...Array(w - r.length).fill('')].join(' | ')} |`;
      out.push(fill(rows[0]), `|${' --- |'.repeat(w)}`, ...rows.slice(1).map(fill), '');
    } else {
      const s = mdInline(b).trim();
      if (s) out.push(s, '');
    }
  }
  return `${out.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`;
}

// ───────── HTML (.html): 그대로 열어 보거나 구글 문서에 올릴 수 있는 한 파일 ─────────
export function toHTML(root, title) {
  const css = `body{max-width:720px;margin:48px auto;padding:0 24px;font-family:'Pretendard','Malgun Gothic','Apple SD Gothic Neo',sans-serif;font-size:16px;line-height:1.75;color:#172238;word-break:keep-all}
h1,h2,h3{color:#172238;line-height:1.35;letter-spacing:-.01em}h1.title{font-size:32px;margin-bottom:24px}
a{color:#3b5287}blockquote{margin:12px 0;padding:2px 0 2px 16px;border-left:3px solid #5a73a6;color:#2f4470}
pre{padding:14px 16px;border-radius:8px;background:#f0f3f9;white-space:pre-wrap;font:13.5px/1.6 Consolas,monospace}code{background:#f0f3f9;padding:1px 5px;border-radius:4px}
table{border-collapse:collapse;width:100%}th,td{border:1px solid #c5d0e5;padding:7px 10px;text-align:left;vertical-align:top}th{background:#f0f3f9}
img{max-width:100%;border-radius:8px}hr{border:none;height:1px;background:#d6deec;margin:28px 0}mark{background:#e4e9f3}
p[data-callout]{padding:12px 16px;border-radius:8px;background:#f7f9fc;border:1px solid #e4e9f3}details{margin:8px 0}summary{font-weight:600;cursor:pointer}details>:not(summary){margin-left:22px}
[data-align=center]{text-align:center}[data-align=right]{text-align:right}span[data-c=mute]{color:#7b90bb}span[data-c=navy]{color:#3b5287}span[data-c=sky]{color:#5a73a6}span[data-c=rose]{color:#c4566d}
ul[data-check]{list-style:none;padding-left:4px}ul[data-check]>li::before{content:'☐ ';color:#5a73a6}ul[data-check]>li[data-done="1"]::before{content:'☑ '}`;
  return `<!DOCTYPE html>\n<html lang="ko">\n<head>\n<meta charset="UTF-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${xml(title || '긴 글')}</title>\n<style>${css}</style>\n</head>\n<body>\n${title ? `<h1 class="title">${xml(title)}</h1>\n` : ''}${root.innerHTML}\n</body>\n</html>\n`;
}

// ───────── Word (.docx) ─────────
const FONT = '<w:rFonts w:ascii="Malgun Gothic" w:hAnsi="Malgun Gothic" w:eastAsia="맑은 고딕" w:cs="Malgun Gothic"/>';
const MONO = '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:eastAsia="맑은 고딕" w:cs="Consolas"/>';
const EMU = 9525; // 1px
const MAX_W = 6 * 914400; // 6인치 (A4 여백 안)

// 그림을 PNG/JPEG 바이트로 (Word 는 webp 를 못 읽어서 다시 그린다)
async function imageBytes(src) {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = src;
  await img.decode();
  const w = img.naturalWidth || 1, h = img.naturalHeight || 1;
  const keep = /^data:image\/(png|jpeg)/.test(src);
  let bytes, ext;
  if (keep) {
    const b64 = src.split(',')[1];
    bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    ext = src.startsWith('data:image/png') ? 'png' : 'jpeg';
  } else {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d').drawImage(img, 0, 0);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    bytes = new Uint8Array(await blob.arrayBuffer());
    ext = 'png';
  }
  return { bytes, ext, w, h };
}

export async function toDocx(root, title) {
  const rels = []; // { id, type, target, mode? }
  const media = []; // { name, bytes }
  const nums = []; // { id, abs, start }
  let relN = 3; // rId1 styles, rId2 numbering
  let picN = 0;
  const imgInfo = new Map();
  for (const img of root.querySelectorAll('img')) {
    try {
      const info = await imageBytes(img.getAttribute('src') || '');
      const id = `rId${relN++}`;
      const name = `image${media.length + 1}.${info.ext}`;
      media.push({ name, bytes: info.bytes });
      rels.push({ id, type: 'image', target: `media/${name}` });
      // 화면에 보이던 크기 기준, 너비 6인치 넘으면 줄인다
      let cx = info.w * EMU, cy = info.h * EMU;
      if (cx > MAX_W) { cy = Math.round(cy * MAX_W / cx); cx = MAX_W; }
      imgInfo.set(img, { id, cx, cy });
    } catch { /* 못 읽는 그림은 뺀다 */ }
  }
  const drawing = (img) => {
    const g = imgInfo.get(img);
    if (!g) return '';
    picN++;
    return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${g.cx}" cy="${g.cy}"/><wp:docPr id="${picN}" name="그림 ${picN}"/>`
      + '<wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr>'
      + '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">'
      + `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${picN}" name="image${picN}"/><pic:cNvPicPr/></pic:nvPicPr>`
      + `<pic:blipFill><a:blip r:embed="${g.id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>`
      + `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${g.cx}" cy="${g.cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>`
      + '</a:graphicData></a:graphic></wp:inline></w:drawing></w:r>';
  };
  const linkRel = (href) => {
    const id = `rId${relN++}`;
    rels.push({ id, type: 'hyperlink', target: href, mode: 'External' });
    return id;
  };

  // 글자 조각 → w:r 들
  const runs = (node, f = {}) => {
    let s = '';
    for (const n of node.childNodes) {
      if (n.nodeType === 3) {
        const text = n.textContent.replace(/ /g, ' ');
        if (!text) continue;
        const pr = `${f.code ? MONO : ''}${f.b ? '<w:b/><w:bCs/>' : ''}${f.i ? '<w:i/><w:iCs/>' : ''}${f.u || f.link ? '<w:u w:val="single"/>' : ''}${f.s ? '<w:strike/>' : ''}`
          + `${f.link ? '<w:color w:val="3B5287"/>' : f.color ? `<w:color w:val="${f.color}"/>` : ''}${f.mark ? '<w:shd w:val="clear" w:color="auto" w:fill="E4E9F3"/>' : ''}${f.code ? '<w:shd w:val="clear" w:color="auto" w:fill="F0F3F9"/>' : ''}`;
        const parts = text.split('\n');
        s += parts.map((p, i) => `${i ? '<w:r><w:br/></w:r>' : ''}${p ? `<w:r>${pr ? `<w:rPr>${pr}</w:rPr>` : ''}<w:t xml:space="preserve">${xml(p)}</w:t></w:r>` : ''}`).join('');
        continue;
      }
      if (n.nodeType !== 1) continue;
      const t = n.tagName;
      if (t === 'BR') { if (n.nextSibling) s += '<w:r><w:br/></w:r>'; continue; } // 줄 끝의 <br> 은 빈 줄이 아님
      if (t === 'IMG') { s += drawing(n); continue; }
      if (/^(UL|OL)$/.test(t)) continue; // 목록 안의 목록은 따로 그린다
      const g = { ...f };
      if (t === 'B' || t === 'STRONG') g.b = true;
      if (t === 'I' || t === 'EM') g.i = true;
      if (t === 'U') g.u = true;
      if (t === 'S' || t === 'DEL' || t === 'STRIKE') g.s = true;
      if (t === 'CODE') g.code = true;
      if (t === 'MARK') g.mark = true;
      if (t === 'SPAN' && COLOR_HEX[n.dataset.c]) g.color = COLOR_HEX[n.dataset.c];
      if (t === 'A' && safeHref(n)) { s += `<w:hyperlink r:id="${linkRel(safeHref(n))}" w:history="1">${runs(n, { ...g, link: true })}</w:hyperlink>`; continue; }
      s += runs(n, g);
    }
    return s;
  };
  const para = (inner, { style = '', numId = 0, ilvl = 0, ind = 0, border = false, align = '' } = {}) => {
    const pPr = `${style ? `<w:pStyle w:val="${style}"/>` : ''}${numId ? `<w:numPr><w:ilvl w:val="${ilvl}"/><w:numId w:val="${numId}"/></w:numPr>` : ''}`
      + `${border ? '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="C5D0E5"/></w:pBdr>' : ''}${ind ? `<w:ind w:left="${ind}"/>` : ''}${align ? `<w:jc w:val="${align === 'right' ? 'right' : 'center'}"/>` : ''}`;
    return `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${inner}</w:p>`;
  };
  const newNum = (ordered) => { const id = nums.length + 1; nums.push({ id, abs: ordered ? 1 : 0 }); return id; };

  const list = (el, depth, ordered, numId) => {
    let s = '';
    const check = isCheck(el);
    for (const li of el.children) {
      if (check) s += para(`<w:r><w:t xml:space="preserve">${li.dataset.done === '1' ? '☑' : '☐'} </w:t></w:r>${runs(li)}`, { style: 'ListParagraph', ind: 360 * (depth + 1) });
      else s += para(runs(li), { style: 'ListParagraph', numId, ilvl: Math.min(depth, 8) });
      for (const sub of li.querySelectorAll(':scope > ul, :scope > ol')) {
        const subOrdered = sub.tagName === 'OL';
        s += list(sub, depth + 1, subOrdered, subOrdered === ordered ? numId : newNum(subOrdered));
      }
    }
    return s;
  };
  const table = (el) => {
    const rows = [...el.querySelectorAll('tr')];
    const cols = Math.max(1, ...rows.map((r) => [...r.children].reduce((a, c) => a + (parseInt(c.getAttribute('colspan'), 10) || 1), 0)));
    const w = Math.floor(9000 / cols);
    let s = `<w:tbl><w:tblPr><w:tblStyle w:val="OkTable"/><w:tblW w:w="5000" w:type="pct"/><w:tblLook w:val="04A0" w:firstRow="1"/></w:tblPr><w:tblGrid>${`<w:gridCol w:w="${w}"/>`.repeat(cols)}</w:tblGrid>`;
    for (const tr of rows) {
      s += '<w:tr>';
      for (const c of tr.children) {
        const span = parseInt(c.getAttribute('colspan'), 10) || 1;
        const head = c.tagName === 'TH';
        s += `<w:tc><w:tcPr><w:tcW w:w="${w * span}" w:type="dxa"/>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ''}${head ? '<w:shd w:val="clear" w:color="auto" w:fill="F0F3F9"/>' : ''}</w:tcPr>`
          + `${para(runs(c, { b: head }), { style: 'TableText' })}</w:tc>`;
      }
      s += '</w:tr>';
    }
    return `${s}</w:tbl>${para('')}`;
  };

  const blocksXml = (container) => {
    let out = '';
    for (const b of blocksOf(container)) {
      const t = b.tagName;
      const align = b.getAttribute?.('data-align') || '';
      if (/^H[1-6]$/.test(t)) out += para(runs(b), { style: `Heading${Math.min(Number(t[1]), 3)}`, align });
      else if (t === 'UL' || t === 'OL') out += list(b, 0, t === 'OL', isCheck(b) ? 0 : newNum(t === 'OL'));
      else if (t === 'BLOCKQUOTE') out += para(runs(b), { style: 'Quote', align });
      else if (t === 'PRE') out += para(runs(b, { code: true }), { style: 'Code' });
      else if (t === 'HR') out += para('', { border: true });
      else if (t === 'TABLE') out += table(b);
      else if (t === 'IMG') out += para(drawing(b));
      else if (t === 'DETAILS') out += para(runs(b.querySelector('summary') || document.createElement('i'), { b: true })) + blocksXml(inner(b));
      else if (b.hasAttribute?.('data-callout')) out += para(runs(b), { style: 'Callout', align });
      else out += para(runs(b), { align });
    }
    return out;
  };
  let body = title ? para(`<w:r><w:t xml:space="preserve">${xml(title)}</w:t></w:r>`, { style: 'Title' }) : '';
  body += blocksXml(root);

  const document_ = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">'
    + `<w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1300" w:bottom="1440" w:left="1300" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`;

  const lvls = (ordered) => Array.from({ length: 9 }, (_, i) => {
    const fmt = ordered ? ['decimal', 'lowerLetter', 'lowerRoman'][i % 3] : 'bullet';
    const text = ordered ? `%${i + 1}.` : ['•', '◦', '▪'][i % 3];
    return `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${360 * (i + 1) + 360}" w:hanging="360"/></w:pPr>${ordered ? '' : `<w:rPr>${FONT}</w:rPr>`}</w:lvl>`;
  }).join('');
  const numbering = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
    + `<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${lvls(false)}</w:abstractNum>`
    + `<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${lvls(true)}</w:abstractNum>`
    // 번호 목록마다 1부터 다시 시작
    + nums.map((n) => `<w:num w:numId="${n.id}"><w:abstractNumId w:val="${n.abs}"/>${n.abs ? '<w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride>' : ''}</w:num>`).join('')
    + '</w:numbering>';

  const st = (id, name, pPr, rPr, extra = '') => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/>${extra}<w:qFormat/><w:pPr>${pPr}</w:pPr><w:rPr>${rPr}</w:rPr></w:style>`;
  const styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
    + `<w:docDefaults><w:rPrDefault><w:rPr>${FONT}<w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="ko-KR" w:eastAsia="ko-KR"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="312" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>`
    + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/><w:rPr><w:color w:val="172238"/></w:rPr></w:style>'
    + st('Title', 'Title', '<w:spacing w:after="320"/>', '<w:b/><w:sz w:val="44"/><w:color w:val="172238"/>')
    + st('Heading1', 'heading 1', '<w:keepNext/><w:spacing w:before="360" w:after="120"/><w:outlineLvl w:val="0"/>', '<w:b/><w:sz w:val="34"/><w:color w:val="243556"/>')
    + st('Heading2', 'heading 2', '<w:keepNext/><w:spacing w:before="300" w:after="100"/><w:outlineLvl w:val="1"/>', '<w:b/><w:sz w:val="28"/><w:color w:val="243556"/>')
    + st('Heading3', 'heading 3', '<w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="2"/>', '<w:b/><w:sz w:val="24"/><w:color w:val="2F4470"/>')
    + st('Quote', 'Quote', '<w:pBdr><w:left w:val="single" w:sz="18" w:space="10" w:color="5A73A6"/></w:pBdr><w:ind w:left="240"/>', '<w:color w:val="2F4470"/>')
    + st('Callout', 'Callout', '<w:shd w:val="clear" w:color="auto" w:fill="F0F3F9"/><w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="3B5287"/></w:pBdr><w:ind w:left="160" w:right="160"/><w:spacing w:before="80" w:after="200"/>', '')
    + st('Code', 'Code', '<w:shd w:val="clear" w:color="auto" w:fill="F0F3F9"/><w:spacing w:after="0" w:line="276" w:lineRule="auto"/>', `${MONO}<w:sz w:val="19"/>`)
    + st('ListParagraph', 'List Paragraph', '<w:spacing w:after="60"/><w:contextualSpacing/>', '')
    + st('TableText', 'Table Text', '<w:spacing w:after="0" w:line="276" w:lineRule="auto"/>', '<w:sz w:val="20"/>')
    + '<w:style w:type="table" w:styleId="OkTable"><w:name w:val="Ok Table"/><w:tblPr><w:tblBorders>'
    + ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((s) => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="C5D0E5"/>`).join('')
    + '</w:tblBorders><w:tblCellMar><w:top w:w="60" w:type="dxa"/><w:left w:w="110" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/><w:right w:w="110" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>'
    + '</w:styles>';

  const T = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const docRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + `<Relationship Id="rId1" Type="${T}/styles" Target="styles.xml"/><Relationship Id="rId2" Type="${T}/numbering" Target="numbering.xml"/>`
    + rels.map((r) => `<Relationship Id="${r.id}" Type="${T}/${r.type}" Target="${xml(r.target)}"${r.mode ? ` TargetMode="${r.mode}"` : ''}/>`).join('')
    + '</Relationships>';
  const types = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
    + '<Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/>'
    + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
    + '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
    + '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>'
    + '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
    + '</Types>';
  const rootRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + `<Relationship Id="rId1" Type="${T}/officeDocument" Target="word/document.xml"/>`
    + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>';
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const core = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
    + `<dc:title>${xml(title || '')}</dc:title><dc:creator>Ok87</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`;

  return makeZip([
    { name: '[Content_Types].xml', data: types },
    { name: '_rels/.rels', data: rootRels },
    { name: 'docProps/core.xml', data: core },
    { name: 'word/document.xml', data: document_ },
    { name: 'word/styles.xml', data: styles },
    { name: 'word/numbering.xml', data: numbering },
    { name: 'word/_rels/document.xml.rels', data: docRels },
    ...media.map((m) => ({ name: `word/media/${m.name}`, data: m.bytes }))
  ], 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
}
