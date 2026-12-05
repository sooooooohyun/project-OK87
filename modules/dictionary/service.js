// 단어 뜻 (영어: Free Dictionary API) · 번역 (MyMemory). 둘 다 키 불필요.
export async function lookupWord(word) {
  const w = String(word).trim().toLowerCase();
  if (!/^[a-z][a-z' -]{0,40}$/.test(w)) return { ok: false, reason: '영어 단어만 찾을 수 있어요. 다른 말은 "번역"을 써 주세요.' };
  try {
    const res = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(w)}`);
    if (res.status === 404) return { ok: false, reason: `"${w}"를 사전에서 못 찾았어요.` };
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const [entry] = await res.json();
    const meanings = (entry?.meanings || []).slice(0, 3).map((m) => ({
      part: m.partOfSpeech,
      def: m.definitions?.[0]?.definition || '',
      example: m.definitions?.[0]?.example || ''
    }));
    // 뜻풀이(영어)를 한국어로도 보여 주기
    const ko = await translate(meanings.map((m) => m.def).join(' / '), 'en', 'ko').catch(() => null);
    return { ok: true, word: entry.word, phonetic: entry.phonetic || '', meanings, ko: ko?.ok ? ko.text : '' };
  } catch (err) {
    return { ok: false, reason: `사전 연결 실패 (${err.message})` };
  }
}

// 한글이 있으면 한→영, 없으면 영→한
export async function translate(text, from, to) {
  const t = String(text).trim().slice(0, 450);
  if (!t) return { ok: false, reason: '번역할 글이 없어요.' };
  if (!from || !to) {
    const hasKo = /[가-힣]/.test(t);
    from = hasKo ? 'ko' : 'en';
    to = hasKo ? 'en' : 'ko';
  }
  try {
    const res = await fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(t)}&langpair=${from}|${to}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const d = await res.json();
    const out = d?.responseData?.translatedText;
    if (!out) throw new Error('번역 없음');
    return { ok: true, text: out, from, to };
  } catch (err) {
    return { ok: false, reason: `번역 연결 실패 (${err.message})` };
  }
}
