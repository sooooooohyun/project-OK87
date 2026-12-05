// 환율 (Frankfurter, 키 불필요). 1시간 캐시. 환산 계산은 코드가 한다.
const CACHE_MS = 60 * 60 * 1000;

export async function getRate(from, to) {
  from = String(from).toUpperCase();
  to = String(to).toUpperCase();
  if (!/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to)) return { ok: false, reason: '통화 코드가 이상해요.' };
  if (from === to) return { ok: true, rate: 1, date: '' };
  const key = `${from}_${to}`;
  const { rates = {} } = await chrome.storage.local.get('rates');
  if (rates[key] && Date.now() - rates[key].at < CACHE_MS) return { ok: true, ...rates[key] };
  try {
    const res = await fetch(`https://api.frankfurter.dev/v1/latest?base=${from}&symbols=${to}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const d = await res.json();
    const rate = d?.rates?.[to];
    if (!Number.isFinite(rate)) throw new Error('환율 없음');
    rates[key] = { rate, date: d.date, at: Date.now() };
    await chrome.storage.local.set({ rates });
    return { ok: true, ...rates[key] };
  } catch (err) {
    // 오프라인이면 옛 값이라도
    if (rates[key]) return { ok: true, ...rates[key], stale: true };
    return { ok: false, reason: `환율을 못 가져왔어요 (${err.message})` };
  }
}

export async function convert(amount, from, to) {
  const r = await getRate(from, to);
  if (!r.ok) return r;
  const value = Number(amount) * r.rate;
  return { ok: true, amount: Number(amount), from: from.toUpperCase(), to: to.toUpperCase(), rate: r.rate, value, date: r.date, stale: r.stale };
}

// 말 속의 통화 이름 → 코드
export const CURRENCY_NAMES = {
  달러: 'USD', 불: 'USD', 엔: 'JPY', 엔화: 'JPY', 유로: 'EUR', 위안: 'CNY', 파운드: 'GBP', 원: 'KRW',
  usd: 'USD', jpy: 'JPY', eur: 'EUR', cny: 'CNY', gbp: 'GBP', krw: 'KRW'
};
