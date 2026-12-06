// 계산기 (eval 없이 직접 읽는다 — MV3에서는 eval도 못 쓴다)
// 되는 것: + - * / ^ % ( ), ×÷, 3x4, 2^10, √16, 1,000 같은 쉼표, "3 곱하기 4", "2만 5천"은 안 됨
const WORDS = [
  [/더하기|플러스/g, '+'], [/빼기|마이너스/g, '-'], [/곱하기|곱/g, '*'], [/나누기/g, '/'],
  [/×|✕|⨯/g, '*'], [/÷/g, '/'], [/−/g, '-'], [/\*\*/g, '^'], [/루트|sqrt/gi, '√']
];

// 사람이 쓴 식 → 계산 가능한 식 (못 읽으면 '')
export function normalizeExpr(text) {
  let s = String(text || '').trim();
  for (const [re, to] of WORDS) s = s.replace(re, to);
  s = s.replace(/(\d)\s*[xX]\s*(?=[\d(√])/g, '$1*'); // 3x4, 3 x 4
  s = s.replace(/(\d),(?=\d{3}\b)/g, '$1'); // 1,000 → 1000
  s = s.replace(/\s+/g, '');
  return /^[\d.+\-*/^%()√]+$/.test(s) ? s : '';
}

// 계산. 잘못된 식이면 null
export function evaluate(expr) {
  const s = normalizeExpr(expr);
  if (!s) return null;
  let i = 0;
  const peek = () => s[i];
  const eat = (c) => (s[i] === c ? (i++, true) : false);
  function number() {
    const m = /^\d*\.?\d+(e[+-]?\d+)?/i.exec(s.slice(i));
    if (!m) throw new Error('num');
    i += m[0].length;
    return Number(m[0]);
  }
  function atom() {
    if (eat('(')) { const v = add(); if (!eat(')')) throw new Error(')'); return v; }
    if (eat('√')) return Math.sqrt(unary());
    return number();
  }
  function postfix() {
    let v = atom();
    while (peek() === '%') { i++; v /= 100; }
    return v;
  }
  function power() {
    const b = postfix();
    return eat('^') ? b ** unary() : b; // 2^3^2 = 2^(3^2)
  }
  function unary() {
    if (eat('-')) return -unary();
    if (eat('+')) return unary();
    return power();
  }
  function mul() {
    let v = unary();
    for (;;) {
      if (eat('*')) v *= unary();
      else if (eat('/')) v /= unary();
      else if (peek() === '(' || peek() === '√') v *= unary(); // 2(3+4)
      else return v;
    }
  }
  function add() {
    let v = mul();
    for (;;) {
      if (eat('+')) v += mul();
      else if (eat('-')) v -= mul();
      else return v;
    }
  }
  try {
    const v = add();
    if (i !== s.length || !Number.isFinite(v)) return null;
    return v;
  } catch {
    return null;
  }
}

// 결과를 보기 좋게 (1234567.5 → 1,234,567.5, 0.1+0.2 → 0.3)
export function formatNumber(v) {
  if (v == null) return '';
  const r = Number(v.toPrecision(12));
  if (Math.abs(r) >= 1e15 || (r !== 0 && Math.abs(r) < 1e-9)) return r.toExponential(6);
  return r.toLocaleString('ko-KR', { maximumFractionDigits: 10 });
}

// 채팅 말이 계산식인지: "3*12+5", "1234 곱하기 5는?", "20000의 15%", "계산 3+4"
// 맞으면 { expr, value } 아니면 null
export function calcFromChat(text) {
  const raw = String(text || '').trim();
  const asked = /(^(계산|calc))|=|\?|얼마|계산/i.test(raw); // 묻는 말이 있으면 12/5도 계산
  let t = raw
    .replace(/^(계산(해\s*줘|해\s*봐|기)?|calc)\s*[:：]?\s*/i, '')
    .replace(/\s*(=|은|는|이|가)?\s*(\?|얼마(야|예요|에요|지|임)?\??|뭐(야|예요)?\??|몇(이야)?\??|계산(해\s*줘)?|좀)*\s*[?!.~]*$/g, '')
    .trim();
  // "A의 B%" → A*B%
  t = t.replace(/^([\d,.]+)\s*의\s*([\d.]+)\s*(%|퍼센트|프로)$/, '$1*$2%').replace(/(퍼센트|프로)/g, '%');
  const s = normalizeExpr(t);
  if (!s) return null;
  if (!/[+\-*/^%√]/.test(s.replace(/^-/, ''))) return null; // 숫자 하나만은 계산 아님
  if (!asked && /^\d{1,4}[/-]\d{1,2}([/-]\d{1,2})?$/.test(s)) return null; // 날짜 (12/25, 2026-12-16)
  if (/^\d{2,4}-\d{3,4}-\d{4}$/.test(s)) return null; // 전화번호
  const value = evaluate(s);
  return value == null ? null : { expr: s, value };
}
