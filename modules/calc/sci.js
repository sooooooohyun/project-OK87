// 공학용 계산 (eval 없이 직접 읽는다). 삼각함수·로그·거듭제곱·팩토리얼·변수 x(그래프용).
// compile(식, env) → { fn(x), usesX }  — 한 번 읽어 두고 x만 바꿔 가며 빠르게 계산한다 (그래프가 한 화면에 수백 번 부름)
// env = { deg: true|false }  삼각함수가 도(°)인지 라디안인지. 계산 때마다 읽으니 바꿔도 된다.
// 못 읽는 식이면 Error 를 던진다 (message = 사람이 읽을 이유).

const TAU_DEG = Math.PI / 180;
const clean = (v) => (Math.abs(v) < 1e-14 ? 0 : v); // sin(180°) = 1.2e-16 같은 찌꺼기 지우기

function fact(n) {
  if (!Number.isInteger(n) || n < 0 || n > 170) return NaN;
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
}
const nPr = (n, r) => (Number.isInteger(n) && Number.isInteger(r) && r >= 0 && r <= n ? fact(n) / fact(n - r) : NaN);
const nCr = (n, r) => (Number.isInteger(n) && Number.isInteger(r) && r >= 0 && r <= n ? Math.round(fact(n) / (fact(r) * fact(n - r))) : NaN);

// 함수 이름 → (env) => (…인자) => 값
const FUNCS = {
  sin: (env) => (a) => clean(Math.sin(env.deg ? a * TAU_DEG : a)),
  cos: (env) => (a) => clean(Math.cos(env.deg ? a * TAU_DEG : a)),
  tan: (env) => (a) => {
    if (env.deg && Math.abs(((a % 180) + 180) % 180 - 90) < 1e-9) return NaN; // tan 90° 는 없다
    return clean(Math.tan(env.deg ? a * TAU_DEG : a));
  },
  asin: (env) => (a) => (env.deg ? Math.asin(a) / TAU_DEG : Math.asin(a)),
  acos: (env) => (a) => (env.deg ? Math.acos(a) / TAU_DEG : Math.acos(a)),
  atan: (env) => (a) => (env.deg ? Math.atan(a) / TAU_DEG : Math.atan(a)),
  sinh: () => Math.sinh, cosh: () => Math.cosh, tanh: () => Math.tanh,
  ln: () => Math.log, log: () => (a, b) => (b === undefined ? Math.log10(a) : Math.log(a) / Math.log(b)),
  log2: () => Math.log2, exp: () => Math.exp,
  sqrt: () => Math.sqrt, cbrt: () => Math.cbrt, abs: () => Math.abs,
  floor: () => Math.floor, ceil: () => Math.ceil, round: () => Math.round, sign: () => Math.sign,
  fact: () => fact, pow: () => Math.pow, npr: () => nPr, ncr: () => nCr
};
const ALIAS = { arcsin: 'asin', arccos: 'acos', arctan: 'atan', 루트: 'sqrt', 절댓값: 'abs', 절대값: 'abs', 로그: 'log', 사인: 'sin', 코사인: 'cos', 탄젠트: 'tan' };
const CONSTS = { pi: Math.PI, e: Math.E, 파이: Math.PI };

function lex(src) {
  const s = String(src || '')
    .replace(/[×✕⨯·∙]/g, '*').replace(/÷/g, '/').replace(/[−–]/g, '-').replace(/\*\*/g, '^')
    .replace(/²/g, '^2').replace(/³/g, '^3').replace(/π/g, ' pi ').replace(/√/g, ' sqrt ')
    .replace(/(\d),(?=\d{3}\b)/g, '$1'); // 1,000
  const out = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    let m = /^(\d+\.?\d*|\.\d+)/.exec(s.slice(i));
    if (m) { out.push({ t: 'n', v: Number(m[1]) }); i += m[1].length; continue; }
    m = /^[A-Za-z가-힣][A-Za-z0-9가-힣]*/.exec(s.slice(i));
    if (m) {
      let w = m[0].toLowerCase();
      // "sin30", "2x", "xsin" 처럼 붙여 쓴 것을 풀어 읽기: 알려진 이름이 앞에 있으면 거기서 자른다
      const names = [...Object.keys(FUNCS), ...Object.keys(ALIAS), ...Object.keys(CONSTS), 'x'].sort((a, b) => b.length - a.length);
      const head = names.find((n) => w.startsWith(n));
      if (!head) throw new Error(`"${m[0]}"을(를) 못 읽었어요`);
      out.push({ t: 'i', v: head });
      i += head.length;
      continue;
    }
    if ('+-*/^()%!,'.includes(c)) { out.push({ t: 'o', v: c }); i++; continue; }
    throw new Error(`"${c}"을(를) 못 읽었어요`);
  }
  return out;
}

export function compile(src, env = { deg: false }) {
  const tk = lex(src);
  if (!tk.length) throw new Error('식을 적어 주세요');
  let p = 0;
  let usesX = false;
  const peek = () => tk[p];
  const isOp = (v) => tk[p]?.t === 'o' && tk[p].v === v;
  const eatOp = (v) => (isOp(v) ? (p++, true) : false);

  function atom() {
    const k = tk[p];
    if (!k) throw new Error('식이 끝나지 않았어요');
    if (k.t === 'n') { p++; const v = k.v; return () => v; }
    if (eatOp('(')) {
      const f = add();
      if (!eatOp(')')) throw new Error('괄호를 닫아 주세요');
      return f;
    }
    if (k.t === 'i') {
      p++;
      const name = ALIAS[k.v] || k.v;
      if (name === 'x') { usesX = true; return (x) => x; }
      if (name in CONSTS && !(name in FUNCS)) { const v = CONSTS[name]; return () => v; }
      const make = FUNCS[name];
      if (!make) throw new Error(`"${k.v}"을(를) 못 읽었어요`);
      const f = make(env);
      const args = [];
      if (eatOp('(')) {
        args.push(add());
        while (eatOp(',')) args.push(add());
        if (!eatOp(')')) throw new Error('괄호를 닫아 주세요');
      } else args.push(unary()); // sin30, sin x
      return (x) => f(...args.map((a) => a(x)));
    }
    throw new Error(`"${k.v}" 자리가 이상해요`);
  }
  function postfix() {
    let f = atom();
    for (;;) {
      if (eatOp('!')) { const g = f; f = (x) => fact(g(x)); }
      else if (eatOp('%')) { const g = f; f = (x) => g(x) / 100; }
      else return f;
    }
  }
  function power() {
    const b = postfix();
    if (!eatOp('^')) return b;
    const e = unary(); // 2^3^2 = 2^(3^2), 2^-1 도 된다
    return (x) => Math.pow(b(x), e(x));
  }
  function unary() {
    if (eatOp('-')) { const f = unary(); return (x) => -f(x); }
    if (eatOp('+')) return unary();
    return power();
  }
  const startsOperand = () => {
    const k = peek();
    return k && (k.t === 'n' || k.t === 'i' || (k.t === 'o' && k.v === '('));
  };
  function mul() {
    let f = unary();
    for (;;) {
      if (eatOp('*')) { const a = f, b = unary(); f = (x) => a(x) * b(x); }
      else if (eatOp('/')) { const a = f, b = unary(); f = (x) => a(x) / b(x); }
      else if (startsOperand()) { const a = f, b = unary(); f = (x) => a(x) * b(x); } // 2x, 3(x+1), 2sin(x)
      else return f;
    }
  }
  function add() {
    let f = mul();
    for (;;) {
      if (eatOp('+')) { const a = f, b = mul(); f = (x) => a(x) + b(x); }
      else if (eatOp('-')) { const a = f, b = mul(); f = (x) => a(x) - b(x); }
      else return f;
    }
  }
  const fn = add();
  if (p !== tk.length) throw new Error(tk[p].v === ')' ? '닫는 괄호가 더 많아요' : `"${tk[p].v}" 자리가 이상해요`);
  return { fn, usesX };
}

// 숫자만 있는 식 계산. 못 읽거나 답이 없으면 null (x가 들어 있어도 null)
export function evaluateSci(expr, env = { deg: false }) {
  try {
    const { fn, usesX } = compile(expr, env);
    if (usesX) return null;
    const v = fn(0);
    return Number.isFinite(v) ? v : null;
  } catch { return null; }
}

// 식에 x 가 들어 있는지 (그래프로 보낼 식인지). 못 읽는 식이면 false
export function hasX(expr) {
  try { return compile(expr).usesX; } catch { return false; }
}
