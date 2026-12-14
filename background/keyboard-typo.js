// 한/영 키를 안 바꾸고 친 말 되돌리기: "dkssud" → "안녕" (두벌식). AI 안 씀.
// 영어 낱말을 잘못 바꾸지 않게: 모두 온전한 글자가 되고, 흔한 한국어 말이 있거나 영어에 없는 자음 겹침으로 시작할 때만 바꾼다.
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
const JONG = ['', ...'ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ'];
const KEYS = { r: 'ㄱ', R: 'ㄲ', s: 'ㄴ', e: 'ㄷ', E: 'ㄸ', f: 'ㄹ', a: 'ㅁ', q: 'ㅂ', Q: 'ㅃ', t: 'ㅅ', T: 'ㅆ', d: 'ㅇ', w: 'ㅈ', W: 'ㅉ', c: 'ㅊ', z: 'ㅋ', x: 'ㅌ', v: 'ㅍ', g: 'ㅎ',
  k: 'ㅏ', o: 'ㅐ', i: 'ㅑ', O: 'ㅒ', j: 'ㅓ', p: 'ㅔ', u: 'ㅕ', P: 'ㅖ', h: 'ㅗ', y: 'ㅛ', n: 'ㅜ', b: 'ㅠ', m: 'ㅡ', l: 'ㅣ' };
const TWO_V = { ㅗㅏ: 'ㅘ', ㅗㅐ: 'ㅙ', ㅗㅣ: 'ㅚ', ㅜㅓ: 'ㅝ', ㅜㅔ: 'ㅞ', ㅜㅣ: 'ㅟ', ㅡㅣ: 'ㅢ' };
const TWO_C = { ㄱㅅ: 'ㄳ', ㄴㅈ: 'ㄵ', ㄴㅎ: 'ㄶ', ㄹㄱ: 'ㄺ', ㄹㅁ: 'ㄻ', ㄹㅂ: 'ㄼ', ㄹㅅ: 'ㄽ', ㄹㅌ: 'ㄾ', ㄹㅍ: 'ㄿ', ㄹㅎ: 'ㅀ', ㅂㅅ: 'ㅄ' };

// 영문 글쇠 → 한글. 글자가 안 되는 낱자가 하나라도 남으면 '' (영어로 친 말)
export function toHangul(word) {
  const j = [...word].map((c) => KEYS[c] || KEYS[c.toLowerCase()] || '');
  if (j.some((x) => !x)) return '';
  const isV = (x) => Boolean(x) && JUNG.includes(x);
  let out = '';
  for (let i = 0; i < j.length;) {
    if (isV(j[i]) || !isV(j[i + 1] || '')) return '';
    const cho = CHO.indexOf(j[i]);
    let v = j[i + 1]; i += 2;
    if (TWO_V[v + j[i]]) { v = TWO_V[v + j[i]]; i++; }
    let jong = '';
    if (j[i] && !isV(j[i]) && !isV(j[i + 1] || '')) {
      jong = j[i]; i++;
      if (j[i] && !isV(j[i]) && !isV(j[i + 1] || '') && TWO_C[jong + j[i]]) { jong = TWO_C[jong + j[i]]; i++; }
    }
    if (cho < 0 || JONG.indexOf(jong) < 0) return '';
    out += String.fromCharCode(0xac00 + cho * 588 + JUNG.indexOf(v) * 28 + JONG.indexOf(jong));
  }
  return out;
}

const COMMON = /안녕|감사|고마|미안|해줘|해\s*줘|알려|보여|켜줘|꺼줘|켜\s*줘|꺼\s*줘|뭐야|뭐해|날씨|일정|할일|메모|타이머|알람|오늘|내일|사랑|배고|심심|졸려|피곤/;
const NOT_ENGLISH = /^(dk|dl|dh|dj|gk|gd|gh(?!ost)|wk|rk|rj|tk|tj|qh|qk|ek|ej|sk(?![iy])|fj|zj)/i;

export function fixKeyboard(text) {
  const t = String(text || '').trim();
  if (t.length < 4 || t.length > 60 || !/^[a-zA-Z0-9\s?!.,~]+$/.test(t)) return text;
  const words = t.match(/[a-zA-Z]+/g) || [];
  const done = words.map(toHangul);
  if (!words.length || done.some((x) => !x)) return text;
  const joined = done.join(' ');
  if (!COMMON.test(joined) && !words.every((w) => NOT_ENGLISH.test(w))) return text;
  let i = 0;
  return t.replace(/[a-zA-Z]+/g, () => done[i++]);
}
