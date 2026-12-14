// 명령 속 '칸'(날짜·시간·기간·반복·타이머 길이·사이트·검색어·제목·금액·통화·볼륨·탭)을 찾는 작은 모델 (내 컴퓨터 안에서만, 서버 호출 없음)
// 글자마다 (글자, 초성, 중성, 종성, 글자 종류) → 양방향 GRU → 글자마다 칸 태그 + 문장 틀(일정·타이머·검색…).
// 규칙을 대신하지 않는다: 규칙이 못 읽었거나, 읽었는데 모델이 본 칸(기간·끝 시간·검색어 등)이 답에서 빠졌을 때만
//   칸을 바로잡아(오타·붙여 쓰기) 규칙이 읽는 모양으로 다시 써서 규칙에 한 번 더 넣는다. 날짜 계산과 검증은 끝까지 규칙이 한다.
// 학습 도구: backup_before_slot_model/slot-model-tools/ (gen.py → train.py → slots.bin)
const FILE = 'background/slot-model/slots.bin';
let model = null, loading = null;

const CJ = 'ㄱㄲㄳㄴㄵㄶㄷㄸㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅃㅄㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
function featsOf(ch) {
  const o = ch.codePointAt(0);
  if (o >= 0xac00 && o <= 0xd7a3) { const x = o - 0xac00; return [1 + Math.floor(x / 588), 1 + Math.floor((x % 588) / 28), 1 + (x % 28), 1]; }
  const j = CJ.indexOf(ch);
  if (j >= 0) return [20 + j, 0, 0, 2];
  if (/[0-9]/.test(ch)) return [0, 0, 0, 3];
  if (/[a-z]/.test(ch)) return [0, 0, 0, 4];
  if (/[A-Z]/.test(ch)) return [0, 0, 0, 5];
  if (ch === ' ') return [0, 0, 0, 6];
  if ('.,!?~:/-%'.includes(ch)) return [0, 0, 0, 7];
  return [0, 0, 0, 8];
}

export function parseSlotModel(buf) {
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x544c534f) throw new Error('칸 모델 파일이 아닙니다');
  const hl = dv.getUint32(4, true);
  const hdr = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, hl)));
  const base = 8 + hl, W = {};
  for (const t of hdr.tensors) {
    const n = t.shape.reduce((a, b) => a * b, 1);
    if (t.t === 'f32') { W[t.k] = new Float32Array(buf.slice(base + t.o, base + t.o + n * 4)); continue; }
    const q = new Int8Array(buf, base + t.o, n), rows = t.shape.length > 1 ? t.shape[0] : 1, cols = n / rows;
    const s = new Float32Array(buf.slice(base + t.so, base + t.so + rows * 4)), f = new Float32Array(n);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) f[r * cols + c] = q[r * cols + c] * s[r];
    W[t.k] = f; W[t.k + ':shape'] = t.shape;
  }
  const vocab = new Map();
  [...hdr.chars].forEach((c, i) => vocab.set(c, i + 2));
  return { ...hdr, W, vocab };
}

export async function loadSlotModel() {
  if (model) return model;
  if (!loading) {
    loading = fetch(chrome.runtime.getURL(FILE)).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); })
      .then((b) => (model = parseSlotModel(b))).catch((e) => { loading = null; throw e; });
  }
  return loading;
}

const sig = (x) => 1 / (1 + Math.exp(-x));
// y = W x + b  (W: out×in)
function mv(W, b, x, out, inn, y = new Float32Array(out)) {
  for (let i = 0; i < out; i++) { let a = b ? b[i] : 0; const o = i * inn; for (let j = 0; j < inn; j++) a += W[o + j] * x[j]; y[i] = a; }
  return y;
}
function gru(xs, H, P, Wih, Whh, bih, bhh, reverse) {
  const L = xs.length, out = new Array(L);
  let h = new Float32Array(H);
  for (let s = 0; s < L; s++) {
    const t = reverse ? L - 1 - s : s;
    const gi = mv(Wih, bih, xs[t], 3 * H, P), gh = mv(Whh, bhh, h, 3 * H, H), nh = new Float32Array(H);
    for (let k = 0; k < H; k++) {
      const r = sig(gi[k] + gh[k]), z = sig(gi[H + k] + gh[H + k]);
      const n = Math.tanh(gi[2 * H + k] + r * gh[2 * H + k]);
      nh[k] = (1 - z) * n + z * h[k];
    }
    h = nh; out[t] = h;
  }
  return out;
}

// 글자마다 태그 + 문장 틀
export function tagWith(m, text) {
  const chars = [...String(text)].slice(0, 80);
  if (!chars.length) return { chars, tags: [], frame: 'other', fp: 1 };
  const { W, H, labels, frames, vocab } = m;
  const [V, E] = W['ec.weight:shape'], P = W['proj.weight:shape'][0], IN = W['proj.weight:shape'][1];
  const dims = [[W['e1.weight'], 16], [W['e2.weight'], 12], [W['e3.weight'], 12], [W['e4.weight'], 8]];
  const xs = chars.map((ch) => {
    const v = new Float32Array(IN);
    const id = vocab.get(ch) ?? 1;
    for (let d = 0; d < E; d++) v[d] = W['ec.weight'][id * E + d];
    let o = E;
    featsOf(ch).forEach((f, i) => { const [T, D] = dims[i]; for (let d = 0; d < D; d++) v[o + d] = T[f * D + d]; o += D; });
    const p = mv(W['proj.weight'], W['proj.bias'], v, P, IN);
    for (let i = 0; i < P; i++) p[i] = Math.tanh(p[i]);
    return p;
  });
  const f = gru(xs, H, P, W['gru.weight_ih_l0'], W['gru.weight_hh_l0'], W['gru.bias_ih_l0'], W['gru.bias_hh_l0'], false);
  const b = gru(xs, H, P, W['gru.weight_ih_l0_reverse'], W['gru.weight_hh_l0_reverse'], W['gru.bias_ih_l0_reverse'], W['gru.bias_hh_l0_reverse'], true);
  const NL = labels.length, tags = [], mean = new Float32Array(2 * H), mx = new Float32Array(2 * H).fill(-1e9);
  for (let t = 0; t < chars.length; t++) {
    const h = new Float32Array(2 * H); h.set(f[t]); h.set(b[t], H);
    for (let k = 0; k < 2 * H; k++) { mean[k] += h[k] / chars.length; if (h[k] > mx[k]) mx[k] = h[k]; }
    const z = mv(W['out.weight'], W['out.bias'], h, NL, 2 * H);
    let best = 0; for (let k = 1; k < NL; k++) if (z[k] > z[best]) best = k;
    tags.push(labels[best]);
  }
  const pool = new Float32Array(4 * H); pool.set(mean); pool.set(mx, 2 * H);
  const fz = mv(W['fr.weight'], W['fr.bias'], pool, frames.length, 4 * H);
  let fm = -1e9; for (const v of fz) fm = Math.max(fm, v);
  let sum = 0; const fe = [...fz].map((v) => { const e = Math.exp(v - fm); sum += e; return e; });
  let fb = 0; fe.forEach((v, i) => { if (v > fe[fb]) fb = i; });
  return { chars, tags, frame: frames[fb], fp: fe[fb] / sum };
}

// 태그 → 칸 [{ tag, text, s, e }]  (s,e: 글자 위치)
export function spansOf({ chars, tags }) {
  const out = [];
  let cur = null;
  tags.forEach((t, i) => {
    const kind = t === 'O' ? null : t.slice(2);
    if (kind && cur && cur.tag === kind && t.startsWith('I-')) { cur.e = i + 1; return; }
    if (cur) out.push(cur);
    cur = kind ? { tag: kind, s: i, e: i + 1 } : null;
  });
  if (cur) out.push(cur);
  for (const x of out) {
    while (x.e > x.s && chars[x.e - 1] === ' ') x.e--;
    x.text = chars.slice(x.s, x.e).join('');
  }
  return out.filter((x) => x.text.trim());
}

// ── 칸 글자 바로잡기 (오타·끼어든 낱자). 낱자 단위 편집 거리로 아는 말에 맞춘다 ──
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ', JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
const JONG = ['', ...'ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ'];
function jamo(w) {
  let s = '';
  for (const ch of w) {
    const o = ch.codePointAt(0) - 0xac00;
    if (o >= 0 && o <= 11171) s += CHO[Math.floor(o / 588)] + JUNG[Math.floor((o % 588) / 28)] + JONG[o % 28];
    else s += ch;
  }
  return s;
}
function lev(a, b) {
  const m = a.length, n = b.length;
  if (Math.abs(m - n) > 3) return 9;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}
const words = (s) => s.split(' ');
const VOCAB = {
  DATE: words('월욜 화욜 수욜 목욜 금욜 토욜 일욜 오늘 내일 낼 모레 글피 어제 내일모레 이번주 다음주 다다음주 담주 이번 다음 주 주말 월요일 화요일 수요일 목요일 금요일 토요일 일요일 요일 다음달 이번달 크리스마스 성탄절 설날 추석 어린이날 생일 내 일 월 부터'),
  DUR: words('일주일 이주일 삼주 한 주 일 이 삼 사 오 육 칠 팔 구 십 이틀 사흘 나흘 닷새 엿새 이레 열흘 보름 한달 달 두달 석달 개월 두 세'),
  TS: null, TE: null,
  TIME: words('오전 오후 아침 저녁 밤 새벽 낮 점심 정오 자정 한 두 세 네 다섯 여섯 일곱 여덟 아홉 열 열한 열두 시 반 분'),
  REP: words('월욜 화욜 수욜 목욜 금욜 토욜 일욜 매일 매주 평일 주말 마다 격주 매달 매월 월 화 수 목 금 토 일 요일 아침 저녁 점심 밤 으로 월수금 화목'),
  LEN: words('분 초 시간 반 한 두 세 네 다섯 일 이 삼 사 오 육 칠 팔 구 십 이십 삼십 사십 오십 이십오 십오'),
  CUR: words('달러 불 엔 유로 위안 파운드 엔화 달러화 유로화 위안화 바트 동 원'),
  TAB: words('방금 아까 금방 좀전에 켠 킨 연 열었던 켰던 탭 창 마지막 마지막에 맨 이 지금 켜져 있는 오래된 안 쓰는 중복 쇼핑 유튜브 개'),
  VOL: words('반 반으로 반절 절반 조금 좀 많이 최대 최대로 끝까지 최소 퍼 퍼센트 두 배 으로 로')
};
VOCAB.TS = VOCAB.TE = VOCAB.TIME;
const UNIT_AFTER_NUM = words('일 월 시 분 초 시간 주 개월 반 퍼 퍼센트 만 천 백');

// 한글 덩어리를 아는 말로 쪼개 맞추기 (비용 = 낱자 편집 거리). 고칠 수 없으면 null
function segmentFix(w, vocab, sep = '') {
  const n = [...w].length, ch = [...w];
  const dp = new Array(n + 1).fill(null); dp[0] = { c: 0, out: '' };
  for (let i = 1; i <= n; i++) {
    for (let j = Math.max(0, i - 6); j < i; j++) {
      if (!dp[j]) continue;
      const piece = ch.slice(j, i).join(''), pj = jamo(piece);
      let best = null, bc = 9;
      for (const v of vocab) {
        const c = v === piece ? 0 : lev(pj, jamo(v));
        if (c < bc) { bc = c; best = v; }
      }
      // 한 글자 조각은 받침 하나 차이만 (싱→시)
      const lim = piece.length === 1 ? 1 : piece.length === 2 ? 1 : 2;
      if (bc > lim) continue;
      const cost = dp[j].c + bc + 0.01;
      if (!dp[i] || cost < dp[i].c) dp[i] = { c: cost, out: dp[j].out + (dp[j].out ? sep : '') + best };
    }
  }
  const r = dp[n];
  if (!r) return null;
  const budget = n <= 3 ? 1.05 : 2.05;
  return r.c <= budget + n * 0.01 ? r.out : null;
}

const stray = (s) => s.replace(/(?<=[가-힣a-zA-Z0-9])[ㄱ-ㅣ]+(?=[가-힣a-zA-Z0-9\s]|$)/g, '').replace(/^[ㄱ-ㅣ]+(?=[가-힣])/, '');

const NATIVE = { 한: 1, 두: 2, 세: 3, 네: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10, 열한: 11, 열두: 12 };
function tidyTime(t) {
  return t.replace(/(열한|열두|다섯|여섯|일곱|여덟|아홉|한|두|세|네|열)\s*시/g, (m, w) => `${NATIVE[w]}시`)
    .replace(/(오전|오후|아침|저녁|밤|새벽|낮|점심)(?=\d)/g, '$1 ').replace(/시(?=\d|반)/g, '시 ');
}
// 기간을 규칙이 아는 모양으로 ("이주일"→2주, "삼일"→3일, "두 달"→2개월)
const SINO_N = { 일: 1, 이: 2, 삼: 3, 사: 4, 오: 5, 육: 6, 칠: 7, 팔: 8, 구: 9 };
function sinoToNum(w) {
  let n = 0, cur = 0;
  for (const ch of w) { if (ch === '십') { n += (cur || 1) * 10; cur = 0; } else if (SINO_N[ch]) cur = SINO_N[ch]; else return 0; }
  return n + cur;
}
const NATIVE_N = { 한: 1, 두: 2, 세: 3, 석: 3, 네: 4, 넉: 4, 다섯: 5, 여섯: 6 };
function tidyDur(t) {
  const x = t.replace(/\s+/g, '');
  if (/^(일주일|한주)$/.test(x)) return '일주일';
  let m = /^([이삼사오육칠팔구십]{1,3})(주일?|일|개월)$/.exec(x);
  if (m && sinoToNum(m[1])) return `${sinoToNum(m[1])}${m[2] === '일' ? '일' : m[2] === '개월' ? '개월' : '주'}`;
  m = /^(한|두|세|석|네|넉|다섯|여섯)(주|달)$/.exec(x);
  if (m) return m[2] === '주' ? `${NATIVE_N[m[1]]}주` : m[1] === '한' ? '한 달' : `${NATIVE_N[m[1]]}개월`;
  return t;
}
export function normalizeSpan(tag, text, sites = []) {
  let t = stray(text).trim();
  if (!t) return text;
  if (tag === 'LEN' && /(끝|그만|멈추|멈출|끌\s*때|무기한|계속|종료)/.test(t)) return '끝이라고 할 때까지';
  if (tag === 'SITE') return fixSite(t, sites) || t;
  const vocab = VOCAB[tag];
  if (!vocab) return t; // TASK·QUERY·TITLE·AMT·TAB: 사용자의 말 그대로 (끼어든 낱자만 뺀다)
  // 숫자 뒤 단위는 단위 표로, 나머지 한글 덩어리는 그 칸의 말로
  const out = t.replace(/(\d+)?([가-힣]+)/g, (m, num, w) => {
    const fixed = segmentFix(w, num ? [...UNIT_AFTER_NUM, ...vocab] : vocab, tag === 'TAB' ? ' ' : '');
    return (num || '') + (fixed ?? w);
  });
  if (tag === 'DATE' && out === '내') return '낼';
  if (tag === 'DUR') return tidyDur(out);
  return tag === 'TIME' || tag === 'TS' || tag === 'TE' ? tidyTime(out) : out;
}

function fixSite(t, sites) {
  const key = (x) => x.toLowerCase().replace(/\s+/g, '');
  const k = key(t);
  if (sites.some((s) => key(s) === k)) return t;
  const one = [...k].length < 2;
  let best = null, bc = 9;
  for (const s of sites) {
    if (one && [...key(s)].length !== 1) continue;
    const c = lev(jamo(k), jamo(key(s)));
    if (c < bc) { bc = c; best = s; }
  }
  const lim = [...k].length <= 3 ? 1 : 2;
  return bc <= lim && !(one && /[a-z]/.test(k)) ? best : null;
}

// ── 다시 쓰기 ──
const PARTICLE = /^(부터|까지|동안|간|에서|에다|에|으로|로|를|을|은|는|이|가|이라는|라는|이라고|라고|만|내내|마다|도|이랑|랑|하고|짜리|뒤|후|전|쯤|정도|씩|원|짜리)/;
export function substituteText(chars, spans, norm) {
  let out = '', i = 0;
  for (const sp of spans) {
    const before = chars.slice(i, sp.s).join('');
    out += before;
    if (out && !out.endsWith(' ')) out += ' ';
    out += norm.get(sp);
    i = sp.e;
    const next = chars.slice(i).join('');
    if (next && !next.startsWith(' ') && !PARTICLE.test(next)) out += ' ';
  }
  out += chars.slice(i).join('');
  return out.replace(/\s+/g, ' ').trim();
}

const restText = (chars, spans) => chars.filter((_, i) => !spans.some((s) => i >= s.s && i < s.e)).join('');
const first = (sp, norm, tag) => { const x = sp.find((s) => s.tag === tag); return x ? norm.get(x) : ''; };
export function templateText(frame, spans, norm, rest = '') {
  const g = (tag) => first(spans, norm, tag);
  const all = (tag) => spans.filter((s) => s.tag === tag).map((s) => norm.get(s)).join(' ');
  switch (frame) {
    case 'plan': {
      const task = all('TASK');
      if (!task) return '';
      const when = [g('REP'), g('DATE') && (g('DUR') ? `${g('DATE')}부터` : g('DATE')), g('DUR') && `${g('DUR')} 동안`,
        g('TS') && g('TE') ? `${g('TS')}부터 ${g('TE')}까지` : g('TIME') || g('TS')].filter(Boolean).join(' ');
      return when ? `${when} ${task}` : '';
    }
    case 'query': return g('DATE') ? `${g('DATE')} 일정 뭐야` : '';
    case 'timer': return g('LEN') ? `${g('LEN')} 타이머` : '';
    case 'focus': {
      const l = g('LEN');
      if (!l) return '';
      const task = all('TASK');
      return l.startsWith('끝이라고') ? `지금부터 끝이라고 할 때까지 ${task ? task + ' ' : ''}집중` : `${l} ${task ? task + ' ' : ''}집중`;
    }
    case 'search': {
      const q = all('QUERY');
      if (!q) return '';
      if (g('SITE')) return `${g('SITE')}에서 ${q} 검색해줘`;
      if (/뉴/.test(rest)) return `${q} 뉴스 찾아줘`;
      if (/(들을|듣)/.test(rest)) return `${q} 들을래`;
      return `${q} 검색해줘`;
    }
    case 'open': return g('SITE') ? `${g('SITE')} 켜줘` : '';
    case 'writing': return g('TITLE') ? `긴글 메모 켜줘 제목은 ${g('TITLE')}으로` : '';
    case 'mindmap': return g('TITLE') ? `마인드맵 ${g('TITLE')} 만들어줘` : '';
    case 'memo': return all('TASK') ? `메모: ${all('TASK')}` : '';
    case 'exchange': return g('CUR') ? `${g('AMT')}${g('CUR')} 환율` : '';
    case 'volume': {
      const v = g('VOL'), n = /^(\d{1,3})(?!\s*(퍼|%))/.exec(v)?.[1];
      if (n) return `볼륨 ${n}으로`;
      return v ? `소리 ${v} ${/(키|올|높|크게)/.test(rest) ? '키워줘' : '줄여줘'}` : '';
    }
    case 'tab': return g('TAB') ? `${g('TAB')} ${/(열|켜)/.test(rest) && !/(닫|꺼|끄)/.test(rest) ? '다시 열어줘' : '닫아줘'}` : '';
    default: return '';
  }
}

// ── 답에 들어간 칸 / 모델이 본 칸 ──
const todayOf = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export function answerFeats(r) {
  const f = new Set();
  if (!r) return f;
  const items = [...(r.todos || []), ...(r.schedules || [])];
  const today = todayOf();
  for (const x of items) {
    if (x.date && x.date !== today) f.add('date');
    if (x.endDate) { f.add('dur'); f.add('date'); }
    if (x.end) f.add('end');
    if (x.time || x.start) f.add('time');
    if (x.type === 'weekly' || x.type === 'monthly' || x.interval) f.add('rep');
  }
  for (const a of r.actions || []) {
    if (/^web:open:/.test(a)) {
      f.add('site');
      if (/(search|query=|[?&]q=|results|\/w\/|\/q\/|kwd=|keyword=)/.test(a)) { f.add('search'); if (!/^web:open:https:\/\/www\.google\.com\//.test(a)) f.add('sitesearch'); }
    }
    if (/^tablog:/.test(a)) f.add('tab');
    if (/^(mindmap:new|writing:new):\S/.test(a)) f.add('title');
    if (/^(sec|min):\d|^open:1$/.test(a)) f.add('len');
    if (/^vol:/.test(a)) f.add('vol');
    if (/^memo:add:/.test(a)) f.add('memo');
  }
  if (r.intent === 'exchange') f.add('exch');
  return f;
}
const FIXABLE = new Set(['DATE', 'DUR', 'TS', 'TE', 'TIME', 'REP', 'LEN', 'SITE', 'CUR', 'VOL', 'TAB']);
const NEED = { DATE: 'date', DUR: 'dur', TE: 'end', TS: 'time', TIME: 'time', REP: 'rep', QUERY: 'search', SITE: 'site', TITLE: 'title', LEN: 'len', VOL: 'vol', CUR: 'exch' };
export function expectedFeats(frame, spans, norm) {
  const f = new Set();
  for (const s of spans) {
    const k = NEED[s.tag];
    if (!k) continue;
    if (k === 'date' && /^(오늘|지금)$/.test(norm.get(s))) continue;
    if (k === 'site' && frame === 'search') { if (!/^(구글|구굴|google)$/i.test(norm.get(s))) f.add('sitesearch'); continue; } // 검색이면 그 사이트 안에서
    if (k === 'date' && frame === 'other') continue;
    f.add(k);
  }
  if (frame === 'memo') f.add('memo');
  if (spans.some((s) => s.tag === 'TAB' && /(방금|아까|금방|좀전|마지막)/.test(norm.get(s)))) f.add('tab');
  if (frame === 'query') f.clear(); // 일정 묻기는 답에 날짜 칸이 없다 (종류만 맞으면 된다)
  return f;
}
// 틀 → 규칙 답의 종류 (intent-model labelOfAnswer 와 같은 말)
const FRAME_OK = {
  plan: ['plan_add'], query: ['plan_query'], timer: ['timer'], focus: ['focus'], search: ['site_open'], open: ['site_open'],
  writing: ['memo'], mindmap: ['page_tools'], memo: ['memo'], exchange: ['exchange'], volume: ['volume'], tab: ['tab_recent', 'tabs_manage', 'bulk_off']
};

const OK_LABELS = new Set(Object.values(FRAME_OK).flat());

// 규칙과 함께 쓰기.
//  text: 사용자의 말, first: 규칙이 먼저 낸 답(null 가능), run(글) → 규칙의 답, labelOf: 답 → 종류
//  돌려주는 값: 고친 답(+ slotFix: 다시 쓴 말) 또는 null(규칙의 답을 그대로)
export async function slotAssist({ text, first, run, labelOf, classify = null, m = null }) {
  if (first?.parts) return null;
  // 규칙이 칸 모델이 모르는 종류(제한·예약 열기·반복 알람·즐겨찾기…)로 읽었으면 손대지 않는다
  if (first && !OK_LABELS.has(labelOf(first))) return null;
  // 여러 개를 한 번에 넣은 답("3시랑 5시에 회의")도 규칙을 믿는다
  if (first && (first.todos?.length || 0) + (first.schedules?.length || 0) >= 2) return null;
  const t = String(text || '').trim();
  if (!t || t.length > 80 || t.startsWith('/')) return null;
  try { m = m || (await loadSlotModel()); } catch { return null; }
  const tg = tagWith(m, t);
  if (tg.frame === 'other' || tg.fp < 0.6 || !FRAME_OK[tg.frame]) return null;
  if (first && labelOf(first) === 'page_tools' && tg.frame !== 'mindmap') return null; // 펜·형광펜·타로 같은 페이지 도구
  const spans = spansOf(tg);
  if (!spans.length) return null;
  // 규칙이 못 읽은 말: 분류 모델도 같은 쪽으로 볼 때만 (모르면 칸 모델이 아주 확실할 때만)
  if (!first) {
    let pred = null;
    try { pred = classify ? await classify(t) : null; } catch { pred = null; }
    const agree = pred?.slice(0, 3).some((p) => FRAME_OK[tg.frame].includes(p.label) && p.p >= 0.08);
    if (pred ? !agree : tg.fp < 0.95) return null;
  }
  const norm = new Map(spans.map((s) => [s, normalizeSpan(s.tag, s.text, m.sites || [])]));
  // 모르는 사이트 이름이거나 한 글자짜리 검색어면 칸을 잘못 본 것 → 규칙대로
  const known = new Set((m.sites || []).map((x) => x.toLowerCase().replace(/\s+/g, '')));
  if (spans.some((s) => s.tag === 'SITE' && !known.has(norm.get(s).toLowerCase().replace(/\s+/g, '')))) return null;
  if (spans.some((s) => s.tag === 'QUERY' && [...norm.get(s).trim()].length < 2)) return null;
  // 검색어가 통째로 사이트 이름이면 ("웹툰 볼래") 그 사이트를 연다
  let frame = tg.frame;
  if (frame === 'search' && !spans.some((s) => s.tag === 'SITE') && spans.filter((s) => s.tag === 'QUERY').length === 1) {
    const q = spans.find((s) => s.tag === 'QUERY');
    if (known.has(norm.get(q).toLowerCase().replace(/\s+/g, ''))) { q.tag = 'SITE'; frame = 'open'; }
  }
  const want = expectedFeats(frame, spans, norm);
  const have = answerFeats(first);
  const missing = [...want].filter((k) => !have.has(k));
  // 날짜·시간·기간·길이·사이트·통화·볼륨 칸에서 오타를 고쳤는지 (고쳤으면 규칙이 엉뚱한 값을 읽었을 수 있다)
  const flat = (x) => x.replace(/\s+/g, '').toLowerCase();
  const typo = spans.some((x) => FIXABLE.has(x.tag) && flat(norm.get(x)) !== flat(x.text) && !(x.tag === 'LEN' && norm.get(x).startsWith('끝이라고')));
  // 검색어처럼 보여도 규칙이 사이트를 열기로 했으면 그대로 ("클로드 틀어줘")
  if (frame === 'search' && have.has('site') && !have.has('search') && !spans.some((x) => x.tag === 'SITE')) return null;
  if (first && !missing.length && (!typo || first.sure)) return null; // 규칙이 칸을 다 썼고 고칠 오타도 없다 → 그대로 (확실하다고 한 답은 빠진 칸이 있을 때만)
  const cands = [...new Set([substituteText(tg.chars, spans, norm), templateText(frame, spans, norm, restText(tg.chars, spans))])].filter((x) => x && x !== t);
  let best = null;
  for (const c of cands) {
    let r = null;
    try { r = await run(c); } catch { r = null; }
    if (!r || r.parts) continue;
    if (!FRAME_OK[frame].includes(labelOf(r))) continue;
    const got = answerFeats(r);
    // 규칙이 이미 읽은 칸은 잃으면 안 된다 (반복은 기간으로 바뀔 때만 놓아도 된다)
    const keep = [...have].every((k) => got.has(k) || (k === 'rep' && got.has('dur') && !have.has('dur')) || (k === 'site' && got.has('search')));
    const gain = [...want].filter((k) => got.has(k)).length - [...want].filter((k) => have.has(k)).length;
    if (!keep) continue;
    if (first && gain <= 0 && !(typo && labelOf(r) === labelOf(first))) continue;
    if (!first && want.size && ![...want].some((k) => got.has(k))) continue;
    const score = [...want].filter((k) => got.has(k)).length;
    if (!best || score > best.score) best = { score, r: { ...r, slotFix: c } };
  }
  return best?.r || null;
}
