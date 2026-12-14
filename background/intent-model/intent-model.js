// 말투가 달라도 명령 종류를 알아보는 작은 모델 (내 컴퓨터 안에서만 돌아감, 서버 호출 없음)
// 글자 조각(1~4글자, 낱말, 앞뒤 두 글자, 낱말 쌍) → 해시 칸 → 평균 → 작은 신경망 → 30개 종류 중 확률.
// 학습은 ok87-tools/intent-model/ 에서 한다. 이 파일의 특징 뽑기는 train 쪽 feats.py 와 똑같이 움직여야 한다.
const FILE = 'background/intent-model/intents.bin';
let model = null;
let loading = null;

function norm(s) { return String(s).normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim(); }
function fnv(s) {
  let h = 2166136261;
  for (const ch of s) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return h;
}
function grams(s) {
  const t = norm(s), ns = [...('^' + t.replace(/ /g, '') + '$')], out = [];
  for (const n of [1, 2, 3, 4]) for (let i = 0; i + n <= ns.length; i++) out.push(n + ns.slice(i, i + n).join(''));
  const ws = t.split(' ');
  for (const w of ws) {
    out.push('w' + w);
    const c = [...w];
    if (c.length >= 2) { out.push('p' + c.slice(0, 2).join('')); out.push('s' + c.slice(-2).join('')); }
  }
  for (let i = 0; i + 1 < ws.length; i++) out.push('b' + ws[i] + '_' + ws[i + 1]);
  return out;
}

function parse(buf) {
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x37384b4f) throw new Error('모델 파일이 아닙니다'); // "OK87"
  const hl = dv.getUint32(4, true);
  const hdr = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, hl)));
  let o = 8 + hl;
  const { D, H, n, labels } = hdr;
  const ids = new Uint32Array(buf.slice(o, o + n * 4)); o += n * 4;
  const scale = new Float32Array(buf.slice(o, o + n * 4)); o += n * 4;
  let q;
  if (hdr.q4) { // 4비트 2개를 1바이트에 담은 형식 (용량 절반)
    const p = new Uint8Array(buf, o, n * D / 2); o += n * D / 2;
    q = new Int8Array(n * D);
    for (let i = 0; i < p.length; i++) { q[2 * i] = (p[i] & 15) - 8; q[2 * i + 1] = (p[i] >> 4) - 8; }
  } else { q = new Int8Array(buf, o, n * D); o += n * D; }
  const f32 = (len) => { const a = new Float32Array(buf.slice(o, o + len * 4)); o += len * 4; return a; };
  const w1 = f32(H * D), b1 = f32(H), w2 = f32(labels.length * H), b2 = f32(labels.length);
  const slot = new Map();
  for (let i = 0; i < n; i++) slot.set(ids[i], i);
  return { ...hdr, slot, scale, q, w1, b1, w2, b2 };
}

export async function loadIntentModel() {
  if (model) return model;
  if (!loading) {
    loading = fetch(chrome.runtime.getURL(FILE)).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); })
      .then((b) => (model = parse(b))).catch((e) => { loading = null; throw e; });
  }
  return loading;
}

// 확률이 높은 순 [{ label, p }]
export function classifyWith(m, text) {
  const gs = grams(text);
  const { D, H, B, labels, slot, scale, q, w1, b1, w2, b2 } = m;
  const e = new Float32Array(D);
  for (const g of gs) {
    const i = slot.get(fnv(g) % B);
    if (i === undefined) continue;
    const s = scale[i], base = i * D;
    for (let d = 0; d < D; d++) e[d] += q[base + d] * s;
  }
  const inv = 1 / Math.max(gs.length, 1);
  for (let d = 0; d < D; d++) e[d] *= inv;
  const h = new Float32Array(H);
  for (let j = 0; j < H; j++) {
    let a = b1[j];
    const base = j * D;
    for (let d = 0; d < D; d++) a += w1[base + d] * e[d];
    h[j] = a > 0 ? a : 0;
  }
  const z = new Float32Array(labels.length);
  let mx = -1e9;
  for (let k = 0; k < labels.length; k++) {
    let a = b2[k];
    const base = k * H;
    for (let j = 0; j < H; j++) a += w2[base + j] * h[j];
    z[k] = a; if (a > mx) mx = a;
  }
  let sum = 0;
  for (let k = 0; k < z.length; k++) { z[k] = Math.exp(z[k] - mx); sum += z[k]; }
  return labels.map((label, k) => ({ label, p: z[k] / sum })).sort((a, b) => b.p - a.p);
}

export async function classifyIntent(text) {
  try { return classifyWith(await loadIntentModel(), text); } catch { return null; }
}

// 규칙이 낸 답 → 같은 30개 종류로 (규칙 쪽과 모델 쪽이 같은 말을 쓰는지 비교하려고)
const ACT = [
  [/^tablog:/, 'tab_recent'], [/^(active|recent):/, 'bulk_off'], [/^siteopen:/, 'site_open_later'], [/^web:open/, 'site_open'],
  [/^(ndate|dday|holiday):/, 'dates'], [/^(ytgate|focusplan|focus:allow)/, 'focus_block'], [/^limit:/, 'limiter'],
  [/^watch:/, 'watch'], [/^repalarm:/, 'repeat_alarm'], [/^(todo:done|todo:del)/, 'todo_edit'], [/^(memo|writing):/, 'memo'],
  [/^(timer|ask:timer)/, 'timer'], [/^(pomodoro|ask:pomo)/, 'focus'], [/^dl:/, 'download'], [/^ledger/, 'ledger'],
  [/^vol:/, 'volume'], [/^(theme|reader|dragfree|set:shimeji|blue|pagedark)/, 'display'],
  [/^(tts|pen|hl|color|tarot|report|pattern|table|pet|readlater|mindmap|mail)/, 'page_tools'],
  [/^set:fav/, 'fav'], [/^(vocab|quiz|study)/, 'study'], [/^ask:set/, 'timer']
];
const INTENT = { todo: 'plan_add', schedule: 'plan_add', memo: 'memo', timer: 'timer', pomodoro: 'focus', weather: 'weather', limiter: 'limiter',
  tabs: 'tabs_manage', bookmarks: 'tabs_manage', sessions: 'tabs_manage', downloads: 'download', exchange: 'exchange', dictionary: 'dictionary',
  calc: 'calc', units: 'units', dday: 'dates', vocab: 'study', quiz: 'study', wrongnote: 'study', studylog: 'study', charcount: 'study', cite: 'study',
  habits: 'plan_add', packing: 'page_tools', ledger: 'ledger', highlights: 'page_tools', clipboard: 'page_tools', report: 'page_tools',
  mindmap: 'page_tools', mail: 'page_tools', tarot: 'page_tools', readlater: 'page_tools', color: 'page_tools', volume: 'volume' };
export function labelOfAnswer(r) {
  if (!r) return null;
  if (r.parts) return null; // 한 문장에 여러 부탁은 합쳐서 처리한 것이라 비교하지 않는다
  if (r.panel === 'summarize') return 'summary';
  if (r.limits?.length) return 'limiter';
  if (r.intent === 'schedule' && /남았습니다|연휴|공휴일|휴일/.test(r.reply || '')) return 'dates';
  if (r.intent === 'chat' && /퀴즈/.test(r.reply || '')) return 'study';
  for (const a of r.actions || []) { if (a === 'ask:clear') continue; for (const [re, l] of ACT) if (re.test(a)) return l; }
  if (r.todos?.length || r.schedules?.length) return 'plan_add';
  if ((r.intent === 'todo' || r.intent === 'schedule') && /(남은 할 일|일정입니다|일정과 할 일|없습니다)/.test(r.reply || '')) return 'plan_query';
  return INTENT[r.intent] || 'chat';
}

// 규칙의 답과 모델의 판단을 맞춰 본다.
//  - 규칙이 답했고 모델도 같은 종류라고 보면 → 'rules' (그대로)
//  - 규칙이 답했는데 모델이 "아니다, 다른 종류다"라고 아주 확신하면 → 'ai' (규칙이 잘못 읽었을 수 있어 AI에게 넘김)
//  - 규칙이 못 알아들었으면 → 'ai' (모델의 판단은 힌트로 함께 보냄)
export const VETO_P = 0.8;
export function decide({ local, pred }) {
  const top = pred?.[0];
  if (!local) return { route: 'ai', hint: top && top.label !== 'chat' && top.p >= 0.6 ? top : null };
  const mine = labelOfAnswer(local);
  if (!top || !mine) return { route: 'rules' };
  if (mine === top.label || top.p < (globalThis.__VETO || VETO_P)) return { route: 'rules' };
  // 규칙이 'chat'(인사·맞장구)이라고 답한 건 그대로 둔다
  if (mine === 'chat') return { route: 'rules' };
  return { route: 'ai', hint: top.label === 'chat' ? null : top, vetoed: mine };
}

// Gemini 에게 알려 줄 때 쓰는 말
export const LABEL_KO = {
  plan_add: '일정·할 일 추가', plan_query: '일정·할 일 묻기', todo_edit: '할 일 끝내기·지우기', memo: '메모', timer: '타이머·알람', focus: '집중(포모도로)',
  focus_block: '집중 중 사이트 막기', limiter: '사이트 시간 제한', site_open: '사이트 열기', site_open_later: '정한 시각에 사이트 열기', tab_recent: '방금 연·닫은 탭',
  tabs_manage: '탭·북마크 정리', bulk_off: '켜 둔 기능 한꺼번에 끄기', download: '다운로드 정리', weather: '날씨', watch: '조건 알림', repeat_alarm: '반복 알람',
  ledger: '가계부', exchange: '환율', calc: '계산', units: '단위 변환', dictionary: '사전·번역', study: '공부(단어·퀴즈·기록)', dates: '디데이·기념일·공휴일',
  volume: '볼륨', display: '화면(다크·블루라이트·읽기)', page_tools: '페이지 도구', summary: '페이지 요약', fav: '즐겨찾기', chat: '그냥 대화'
};
