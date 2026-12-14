// 한글로 소리 나는 대로 적은 외국어 가사 → 영어(·일본어 로마자·이탈리아어) 글자
// Ok87 이 직접 학습시킨 작은 모델(translit.bin, 자모 앞뒤 6칸을 보고 글자 조각을 고른다) + 낱말 사전(translit-lex.json)
// 인터넷·키 없이 확장 안에서 돈다.
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
const JONG = ['', ...'ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ'];

function decompose(text) {
  const out = [];
  for (const ch of String(text)) {
    const n = ch.charCodeAt(0) - 0xac00;
    if (n < 0 || n > 11171) { if (out.length && out.at(-1) !== ' ') out.push(' '); continue; }
    out.push(CHO[Math.floor(n / 588)], JUNG[Math.floor(n / 28) % 21]);
    if (n % 28) out.push(JONG[n % 28]);
  }
  while (out.at(-1) === ' ') out.pop();
  return out;
}

function trie(groups) {
  const root = { next: new Map() };
  for (const [words, share] of groups) {
    let total = 0;
    words.forEach((_, i) => { total += 1 / (i + 12); });
    words.forEach((word, i) => {
      let node = root;
      for (const c of word.toLowerCase().normalize('NFD').replace(/[^a-z]/g, '')) {
        if (!node.next.has(c)) node.next.set(c, { next: new Map() });
        node = node.next.get(c);
      }
      if (node === root) return;
      const lp = Math.log(share / (i + 12) / total);
      if (node.lp === undefined || lp > node.lp) { node.lp = lp; node.word = word; }
    });
  }
  return root;
}

export function loadModel(buf, lex) {
  const dv = new DataView(buf);
  const len = dv.getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, len)));
  let at = 4 + len;
  const t = {};
  for (const [name, rows, cols] of head.metas) {
    const scale = new Float32Array(buf.slice(at, at + rows * 4)); at += rows * 4;
    const q = new Int8Array(buf, at, rows * cols); at += rows * cols;
    const w = new Float32Array(rows * cols);
    for (let r = 0; r < rows; r++) for (let j = 0; j < cols; j++) w[r * cols + j] = q[r * cols + j] * scale[r];
    t[name] = w;
  }
  // 낱말 사전 나무 (자주 쓰는 말일수록 점수가 높다). 다른 언어 모델은 언어마다 따로 만든다
  const root = lex.en ? trie([[lex.en, 1], [lex.ja, 0.25], [lex.it, 0.12]]) : null;
  const langs = lex.en ? null : Object.entries(lex).map(([lang, words]) => [lang, trie([[words, 1]])]);
  return { head, t, root, langs, id: new Map(head.syms.map((s, i) => [s, i])) };
}

// 자리마다 글자 조각 확률 (log), 높은 것 몇 개만
function predict(m, seq, keep = 14) {
  const { L, R, E, H, classes } = m.head;
  const { emb, W1, b1, W2, b2, W3, b3 } = m.t;
  const C = classes.length;
  const layer = (inp, w, bias, no) => {
    const out = Float32Array.from(bias);
    for (let i = 0; i < inp.length; i++) {
      const a = inp[i];
      if (a === 0) continue;
      const o = i * no;
      for (let j = 0; j < no; j++) out[j] += a * w[o + j];
    }
    return out;
  };
  const relu = (v) => { for (let i = 0; i < v.length; i++) if (v[i] < 0) v[i] = 0; return v; };
  const ids = seq.map((s) => m.id.get(s) ?? 0);
  return ids.map((_, i) => {
    const x = new Float32Array((L + R + 1) * E);
    for (let d = -L, p = 0; d <= R; d++, p++) {
      const s = i + d < 0 || i + d >= ids.length ? 0 : ids[i + d];
      x.set(emb.subarray(s * E, s * E + E), p * E);
    }
    const o = layer(relu(layer(relu(layer(x, W1, b1, H)), W2, b2, H)), W3, b3, C);
    let mx = -Infinity;
    for (const v of o) if (v > mx) mx = v;
    let z = 0;
    for (const v of o) z += Math.exp(v - mx);
    const lz = mx + Math.log(z);
    return Array.from(o, (v, k) => [classes[k], v - lz]).sort((a, b) => b[1] - a[1]).slice(0, keep);
  });
}

const OOV = { next: null };
// 조각들을 이어 붙여 사전에 있는 낱말이 되는 길을 찾는다 (beam search)
function decode(m, preds, { beam = 120, alpha = 0.35, bonus = 0.5, useLex = true, split = 3, join = 2.5, oov = 10, oovc = 1.5 } = {}) {
  let states = [{ s: 0, words: [], node: null, raw: '' }];
  const close = (st) => {
    if (st.node === null) return { words: st.words, s: st.s };
    if (st.node === OOV) return st.raw ? { words: [...st.words, st.raw], s: st.s - oov - oovc * st.raw.length, oov: true } : null;
    if (st.node.lp === undefined) return null;
    return { words: [...st.words, st.node.word], s: st.s + alpha * st.node.lp + bonus };
  };
  const walk = (node, letters) => {
    for (const c of letters) { node = node.next.get(c); if (!node) return null; }
    return node;
  };
  for (const cand of preds) {
    const next = new Map();
    const add = (st) => {
      const key = `${st.words.join(' ')}|${st.raw}|${st.node === OOV ? 'o' : st.node === null ? '-' : 'w'}`;
      const old = next.get(key);
      if (!old || st.s > old.s) next.set(key, st);
    };
    for (const st of states) {
      for (const [chunk, lp] of cand) {
        if (!chunk) { add({ ...st, s: st.s + lp }); continue; }
        const starts = chunk[0] === '_';
        const letters = starts ? chunk.slice(1) : chunk;
        if (starts) {
          const done = close(st);
          if (!done) continue;
          const node = useLex ? walk(m.root, letters) : null;
          if (node) add({ s: done.s + lp, words: done.words, oov: done.oov || st.oov, node, raw: letters });
          add({ s: done.s + lp, words: done.words, oov: done.oov || st.oov, node: OOV, raw: letters });
          // 모델은 띄라고 했지만 붙여야 낱말이 되는 경우
          if (st.node && st.node !== OOV) { const n2 = walk(st.node, letters); if (n2) add({ ...st, s: st.s + lp - join, node: n2, raw: st.raw + letters }); }
        } else if (st.node === OOV) add({ ...st, s: st.s + lp, raw: st.raw + letters });
        else if (st.node) {
          const node = walk(st.node, letters);
          if (node) add({ ...st, s: st.s + lp, node, raw: st.raw + letters });
          else add({ ...st, s: st.s + lp, node: OOV, raw: st.raw + letters });
          // 모델이 띄어 쓸 자리를 놓친 경우: 지금까지가 낱말이면 여기서 끊는다
          const done = close(st);
          const n3 = done && walk(m.root, letters);
          if (n3) add({ s: done.s + lp - split, words: done.words, oov: done.oov || st.oov, node: n3, raw: letters });
        }
      }
    }
    // 낱말 중간은 아직 사전 점수를 안 받았으니 그대로 견준다
    states = [...next.values()].sort((a, b) => b.s - a.s).slice(0, beam);
  }
  const out = [];
  const seen = new Set();
  for (const st of states) {
    const done = close(st);
    if (!done || !done.words.length) continue;
    const text = done.words.join(' ');
    if (!seen.has(text)) { seen.add(text); out.push({ text, score: done.s, oov: Boolean(st.oov || done.oov) }); }
  }
  return out.sort((a, b) => b.score - a.score);
}

// 한글 가사 → 바꾼 글 후보 (좋은 것부터 최대 n개)
export function transliterate(m, lyric, n = 3, opts = {}) {
  // 뚜렷한 한국어 낱말(다시, 사랑 …)은 그대로 두고 나머지만 바꾼다
  if (opts.keep) {
    const parts = [];
    for (const tok of String(lyric).trim().split(/\s+/)) {
      const kor = opts.keep(tok);
      if (parts.length && parts.at(-1).kor === kor) parts.at(-1).toks.push(tok); else parts.push({ kor, toks: [tok] });
    }
    if (parts.length > 1 || parts[0]?.kor) {
      if (parts.every((p) => p.kor)) return [];
      const made = parts.map((p) => (p.kor ? [p.toks.join(' ')] : transliterate(m, p.toks.join(' '), n, { ...opts, keep: null })));
      const out = Array.from({ length: n }, (_, i) => made.map((list) => list[i] || list[0] || '').join(' ').trim());
      return [...new Set(out)];
    }
  }
  const seq = decompose(lyric);
  if (seq.length < 2 || seq.length > 160) return [];
  return decode(m, predict(m, seq), opts).slice(0, n).map((x) => x.text);
}

// 영어가 아닌 말(일본어 로마자·스페인어·이탈리아어·포르투갈어·프랑스어): 언어마다 사전을 따로 대 보고
// 모든 낱말이 그 언어 사전에 있는 것 가운데 제일 그럴듯한 하나만
export function foreignLine(m, lyric) {
  const seq = decompose(lyric);
  if (seq.length < 4 || seq.length > 160) return null;
  const preds = predict(m, seq);
  let best = null;
  for (const [lang, root] of m.langs) {
    const top = decode({ ...m, root }, preds, {}).find((x) => !x.oov);
    if (!top) continue;
    const score = top.score / seq.length; // 길이에 상관없이 견주게
    if (!best || score > best.score) best = { lang, text: top.text, score };
  }
  return best && best.score > -1.2 ? best : null;
}

const files = {};
async function load(name) {
  files[name] ||= Promise.all([
    fetch(chrome.runtime.getURL(`background/translit/${name}.bin`)).then((r) => r.arrayBuffer()),
    fetch(chrome.runtime.getURL(`background/translit/${name}-lex.json`)).then((r) => r.json())
  ]).then(([buf, lex]) => loadModel(buf, lex));
  return files[name].catch((err) => { delete files[name]; throw err; });
}
export async function foreignVariant(lyric) {
  try {
    return foreignLine(await load('foreign'), lyric);
  } catch (err) {
    console.warn('[Ok87] 가사 발음 변환(다른 언어) 실패:', err);
    return null;
  }
}


// 확장 안에서 부르는 곳: 처음 한 번만 읽는다. 파일이 없거나 깨졌으면 []
export async function translitVariants(lyric, n = 2, opts) {
  try {
    return transliterate(await load('translit'), lyric, n, opts);
  } catch (err) {
    console.warn('[Ok87] 가사 발음 변환 실패:', err);
    return [];
  }
}
