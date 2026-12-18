// 가사가 어느 나라 말인지 알아보고(detectLang), 한글로 소리 나는 대로 적은 외국어를 원래 철자로 바꾼다(foreignVariants)
// 전부 작은 규칙과 표. 영어 표는 song-translit.js에 있다.
import { splitWith, splitHangul, isKoreanWord, isKoreanTok } from './song-translit.js';

// ── 로마자 글: 언어별 아주 흔한 낱말 (악센트 뺀 모양) ──
const STOP = {
  en: 'the and you i to of in is it my me your that with for on be we dont im its love oh yeah all just like know what when can so no a are was do got make',
  es: 'que de la el en y los se del las por un para con no una su al lo como mas pero mi tu yo te esta quiero eres porque cuando muy sin sobre tambien hasta donde quien desde todo nada vida corazon noche a ella le gusta mucho como si fuera esta',
  it: 'che di il la le e un una per non sono mi ti si con come piu ma io tu nel della del dei gli questo quella perche quando tutto cosa amore vita notte cuore sempre mai ancora su son mattina e in parla gente mano cantare sole mare amo lasciatemi sono sei voglio vorrei amore notte cuore ciao bella bello grazie casa tempo ora adesso insieme senza sempre niente nessuno questo questa dentro fuori tutto tutti hai ho hanno fai vado vieni resta torna dimmi dammi lasciami guardami baciami mio mia miei tuoi suoi nostro solo sola fuoco sogno sogni occhi mani bocca pelle',
  fr: 'oh:오,je tu il elle nous vous les des une et est pas que qui dans pour avec sur mon ma mes ton ta moi toi ne ce cest jai suis plus mais comme tout bien amour alors quand la vie en quoi',
  pt: 'que de e o a os as um uma para com nao voce eu meu minha seu sua mais mas quando porque muito tudo nada vida coracao saudade gente vou sou esta do da no na passa garota',
  de: 'ich du er sie es wir ihr und oder der die das ein eine nicht mit fur auf ist bin bist mein dein mich dich mir dir wenn aber auch nur noch immer liebe'
};
const STOPS = Object.fromEntries(Object.entries(STOP).map(([k, v]) => [k, new Set(v.split(' '))]));
// 그 언어에서 주로 쓰는 글자
const MARKS = [[/[ñ¿¡]/g, { es: 3 }], [/[áíóú]/g, { es: 1, pt: 0.5 }], [/é/g, { es: 0.5, fr: 0.5, pt: 0.5 }], [/[èìòù]/g, { it: 2, fr: 1 }],
  [/[âêîôûëïœç]/g, { fr: 1.5, pt: 0.5 }], [/[ãõ]/g, { pt: 3 }], [/[äöüß]/g, { de: 3 }], [/gli(?=[aeiou])|gn(?=[aeiou])|zz|cch|cci|ghi|ghe|sci(?=[aou])/g, { it: 0.8 }]];
// 로마자로 적은 일본어에 흔한 말
const ROMAJI = new Set('kimi boku watashi anata no wa wo ga ni mo kara made sora yume kokoro namida hana koi ai suki daisuki sayonara arigatou naka sekai mirai hikari kaze yoru asa egao ima itsumo zutto mou nai desu shite iru'.split(' '));

const strip = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC');

function latinLang(text) {
  const low = text.toLowerCase();
  const words = strip(low).replace(/[’']/g, '').split(/[^a-z]+/).filter(Boolean);
  const score = {};
  const add = (k, n) => { score[k] = (score[k] || 0) + n; };
  for (const w of words) {
    const hit = Object.keys(STOPS).filter((k) => STOPS[k].has(w));
    for (const k of hit) add(k, 1 / Math.sqrt(hit.length)); // 여러 언어에 있는 낱말은 조금만
    if (ROMAJI.has(w)) add('ja', 0.6);
  }
  for (const [re, pts] of MARKS) {
    const n = (low.match(re) || []).length;
    if (n) for (const [k, p] of Object.entries(pts)) add(k, p * Math.min(n, 2));
  }
  const top = Object.entries(score).sort((a, b) => b[1] - a[1]);
  if (!top.length) return { lang: 'unknown', confidence: 0 };
  const sum = top.reduce((a, [, v]) => a + v, 0);
  return { lang: top[0][0], confidence: Math.round((top[0][1] / sum) * Math.min(1, top[0][1] / 1.5) * 100) / 100 };
}

// ── 한글로 적은 외국어: 노래 가사에 흔한 말만. "원래 철자:한글 적기 …" 를 쉼표로 ──
const HANGUL_WORDS = {
  es: 'a:아,oh:오,le:레,ella:에야 에쟈 엘라,besame:베사메,mucho:무초 뮤초,te:떼 테,amo:아모,quiero:끼에로 키에로,corazon:꼬라손 코라손 코라존,amor:아모르,mi:미,tu:뚜 투,yo:요,no:노,si:씨 시,y:이,que:께 케,con:꼰 콘,por:뽀르 포르,para:빠라 파라,' +
    'la:라,el:엘,de:데,en:엔,un:운,una:우나,vida:비다,baila:바일라,bailar:바일라르,bailando:바일란도,despacito:데스파시토 데스빠시토,vamos:바모스,oye:오예,ven:벤,dame:다메,' +
    'noche:노체,mama:마마,mamacita:마마시타,cuando:꽌도 콴도,siempre:씨엠쁘레 시엠프레,nunca:눈까 눈카,mundo:문도,cielo:씨엘로 시엘로,hermosa:에르모사,gusta:구스타,gasolina:가솔리나,' +
    'bonita:보니타,fuego:푸에고,loco:로코,loca:로카,solo:솔로,todo:토도,nada:나다,quien:키엔,donde:돈데,como:꼬모 코모,mas:마스,pero:뻬로 페로,porque:뽀르께 포르케,' +
    'eres:에레스,soy:소이,estoy:에스토이,esta:에스타,beso:베소,besos:베소스,sol:솔,luna:루나,mar:마르,ojos:오호스,alma:알마,fiesta:피에스타,ritmo:리트모,dolor:돌로르,adios:아디오스,hola:올라,' +
    'gracias:그라시아스,quisiera:키시에라,contigo:콘티고,conmigo:콘미고,sabes:사베스,llevo:예보 예고,rato:라토,mirandote:미란도테,bamba:밤바,bamboleo:밤볼레오',
  it: 'oh:오,ciao:챠오 차오 치아오,bella:벨라,bello:벨로,amore:아모레,mio:미오,mia:미아,ti:띠 티,amo:아모,notte:노떼 노테,sole:솔레,cuore:꾸오레 쿠오레,vita:비타,per:뻬르 페르,sempre:셈프레 쎔쁘레,' +
    'con:꼰 콘,te:떼 테,partiro:파르티로,vorrei:보레이,grazie:그라찌에 그라치에,volare:볼라레,cantare:칸타레,parla:파를라,piano:피아노,piu:피우,zitti:지티 찌티,buoni:부오니,' +
    'una:우나,mattina:마티나,son:손,svegliato:즈벨리아토,nel:넬,blu:블루,dipinto:디핀토,di:디,il:일,la:라,che:께 케,non:논,sono:소노,io:이오,tu:투,cosa:코사,tutto:투토,' +
    'mai:마이,ancora:앙코라 안코라,baciami:바치아미,bacio:바초,mare:마레,cielo:첼로 치엘로,stelle:스텔레,luna:루나,occhi:오키,sogno:소뇨,felice:펠리체,dolce:돌체,vai:바이,via:비아,' +
    'quando:콴도 꽌도,dove:도베,senza:센자 센차,voglio:볼리오,ragazza:라가짜,bambino:밤비노,mamma:맘마,italiano:이탈리아노,lasciatemi:라샤테미,su:수,navi:나비,mari:마리',
  fr: 'alors on:알롱,je:즈 쥬,taime:뗌므 템므 템,mon:몽,ma:마,amour:아무르 아무흐,alors:알로 알로르,on:옹,danse:당스 단스,tu:뛰 튀,moi:무아 모아,toi:뚜아 토아,et:에,est:에,' +
    'pas:빠 파,que:끄,qui:끼 키,dans:당,pour:뿌르 푸르,avec:아벡,sur:쉬르,la:라,le:르,les:레,un:앙,une:윈,de:드,des:데,non:농,oui:위,' +
    'vie:비,coeur:쾨르 꾀르,nuit:뉘,jour:주르,soir:수아르,ciel:씨엘,rose:로즈,merci:메르시 멕시,bonjour:봉주르,bonsoir:봉수아르,salut:살뤼,cherie:셰리,belle:벨,' +
    'veux:브,donnez:도네,suite:스위트,ritz:리츠,jai:제,suis:쉬,cest:세,comme:꼼 콤,tout:뚜,rien:리앙,plus:플뤼,jamais:자메,toujours:뚜주르 투주르,encore:앙코르,' +
    'paris:파리,monde:몽드,soleil:솔레유,lune:륀,mer:메르,reve:레브,chanson:샹송,liberte:리베르테,papa:파파,maman:마망,petit:쁘띠 프티,beaucoup:보꾸 보쿠',
  ja: 'ai:아이,kimi:키미,boku:보쿠,watashi:와타시,anata:아나타,sora:소라,yume:유메,kokoro:코코로,arigatou:아리가토 아리가또,sayonara:사요나라,daisuki:다이스키,suki:스키,koi:코이,hana:하나,' +
    'no:노,wa:와,wo:오,ga:가,ni:니,mo:모,de:데,to:토 또,kara:카라,made:마데,namida:나미다,sekai:세카이,mirai:미라이,hikari:히카리,kaze:카제,yoru:요루,asa:아사,egao:에가오,' +
    'ima:이마,itsumo:이츠모,zutto:즛토 즈토,mou:모우,nai:나이,na:나,desu:데스,shite:시테,iru:이루,itai:이타이,aitai:아이타이,shiteru:시테루,aishiteru:아이시테루,' +
    'zankoku:잔코쿠,tenshi:텐시,shounen:쇼넨,shinwa:신와,unmei:운메이,kiseki:키세키,tsuki:츠키,hoshi:호시,umi:우미,ame:아메,haru:하루,natsu:나츠,aki:아키,fuyu:후유,' +
    'tsuyoku:츠요쿠,nareru:나레루,riyuu:리유,shitta:싯타,yumenaraba:유메나라바,dore:도레,hodo:호도,yokatta:요캇타,deshou:데쇼,' +
    'omoide:오모이데,kioku:키오쿠,jikan:지칸,kimochi:키모치,ikiru:이키루,shinjiru:신지루,wasurenai:와스레나이,' +
    'aishiteru:아이시떼루,daisuki:다이스키 다이스끼,gomen:고멘,onegai:오네가이,kirei:키레이,matane:마타네,genki:겐키,hajimemashite:하지메마시테,tadaima:타다이마,okaeri:오카에리,' +
    'daijoubu:다이조부 다이죠부,hontou:혼토 혼토우,futari:후타리,eien:에이엔 에이앤,kanashii:카나시이,ureshii:우레시이,sabishii:사비시이,tomodachi:토모다치,mae:마에,ato:아토,saki:사키,mune:무네,' +
    'nante:난테,dakara:다카라,demo:데모,mada:마다,sorede:소레데,kono:코노,sono:소노,ano:아노,nani:나니,doko:도코,itsu:이츠,dare:다레,naze:나제,kitto:킷토,motto:못토,zutto:즛토,' +
    'tsunagu:츠나구,kokoro:코코로,furueru:후루에루,mitsumeru:미츠메루,tomaranai:토마라나이,owaranai:오와라나이,aitakute:아이타쿠테,dakishimete:다키시메테,kimiga:키미가,boku:보쿠,' +
    'saigo:사이고,hajimari:하지마리,owari:오와리,mirai:미라이,kyou:쿄우 쿄,ashita:아시타,kinou:키노우,konya:콘야,yoake:요아케,sakura:사쿠라,tsubasa:츠바사,kakaeru:카카에루'
};
const TABLES = {};
for (const [lang, packed] of Object.entries(HANGUL_WORDS)) {
  const table = new Map();
  for (const entry of packed.split(',')) {
    const [word, ko] = entry.split(':');
    for (const k of ko.split(' ')) if (!table.has(k)) table.set(k, word);
  }
  TABLES[lang] = { table, max: Math.max(...[...table.keys()].map((k) => k.length)) };
}

const HANGUL = /^[가-힣]+$/;
const KO_END = /(는|은|을|를|이야|에서|하고|했어|해요|니까|지만|어요|아요|네요|군요|거야|잖아|습니다)$/;

// 그 언어 표로 읽으면 얼마나 맞나. { cover: 맞은 글자 비율, cost: 글자당 조각 수, line } 또는 null
function readAs(toks, split, table) {
  const part = toks.map((t) => {
    const exact = Boolean(table?.has(t));
    const ko = !exact && (isKoreanWord(t) || KO_END.test(t));
    return { t, ko: isKoreanWord(t) || ko, words: HANGUL.test(t) ? (ko ? null : split(t)) : [t] };
  });
  const hangul = part.filter((p) => HANGUL.test(p.t));
  const total = hangul.reduce((a, p) => a + p.t.length, 0);
  if (!total) return null;
  // 한국어 낱말이 아닌 덩어리가 두 글자 이상 맞아야 하고, 한국어 낱말이 절반을 넘으면 한국어 가사
  if (!hangul.some((p) => !p.ko && p.words && p.t.length >= 2)) return null;
  if (hangul.filter((p) => p.ko).length > hangul.length / 2) return null;
  const hit = hangul.filter((p) => p.words);
  const chars = hit.reduce((a, p) => a + p.t.length, 0);
  const pieces = hit.reduce((a, p) => a + p.words.length, 0);
  // 한 글자짜리로만 잘게 쪼개지는 건 우연
  if (!pieces || pieces === chars || chars / pieces < 1.25) return null;
  return { cover: chars / total, cost: pieces / chars, line: part.filter((p) => p.words).map((p) => p.words.join(' ')).join(' ') };
}
function hangulReadings(text) {
  const toks = String(text || '').trim().split(/\s+/).map((t) => t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')).filter(Boolean);
  const found = [];
  const en = readAs(toks, splitHangul);
  if (en) found.push({ lang: 'en', ...en });
  for (const [lang, { table, max }] of Object.entries(TABLES)) {
    const r = readAs(toks, (t) => splitWith(t, table, max), table);
    if (r) found.push({ lang, ...r });
  }
  // 많이 맞는 순, 그다음 조각이 적은 순. 똑같으면 영어가 먼저
  return found.filter((r) => r.cover >= 0.75).sort((a, b) => b.cover - a.cover || a.cost - b.cost);
}

// → { lang: 'ko'|'ja'|'zh'|'es'|'it'|'fr'|'pt'|'de'|'en'|'hangul-foreign'|'unknown', confidence: 0~1, base: 'es' 같은 실제 언어 }
export function detectLang(text) {
  const t = String(text || '').trim();
  const res = (lang, confidence, base = lang) => ({ lang, confidence, base });
  const count = (re) => (t.match(re) || []).length;
  const kana = count(/[぀-ヿｦ-ﾝ]/g), han = count(/[一-鿿]/g), hangul = count(/[가-힣]/g), latin = count(/[a-zÀ-ɏ]/gi);
  if (kana && kana + han >= hangul) return res('ja', 1);
  if (han && han > hangul && han >= latin) return res('zh', 0.6);
  if (hangul) {
    const [best] = hangulReadings(t);
    if (best && best.lang !== 'en') return res('hangul-foreign', Math.round(best.cover * 80) / 100, best.lang);
    if (best && best.cover === 1) return res('hangul-foreign', 0.8, 'en');
    return res('ko', hangul >= latin ? 0.9 : 0.5);
  }
  if (!latin) return res('unknown', 0);
  const r = latinLang(t);
  return res(r.lang, r.confidence);
}
// 규칙으로 잘 모르겠으면 크롬 내장 언어 감지(있고, 이미 받아져 있을 때만)에게 한 번 물어본다
export async function detectLangSmart(text) {
  const rule = detectLang(text);
  if (rule.confidence >= 0.5 || rule.lang === 'ko' || rule.lang === 'hangul-foreign') return rule;
  try {
    const api = globalThis.LanguageDetector;
    if (!api || (await api.availability()) !== 'available') return rule;
    const detector = await api.create();
    const [top] = await detector.detect(String(text));
    detector.destroy?.();
    const lang = String(top?.detectedLanguage || '').slice(0, 2);
    if (top?.confidence >= 0.6 && ['ko', 'ja', 'zh', 'es', 'it', 'fr', 'pt', 'de', 'en'].includes(lang)) return { lang, confidence: top.confidence, base: lang };
  } catch { /* 내장 감지가 없거나 실패하면 규칙 결과 그대로 */ }
  return rule;
}

// 한글로 적은 외국어(영어 말고) → 원래 철자 줄. 제일 잘 맞는 것 하나, 비슷하게 맞는 게 있으면 둘
export function foreignVariants(text) {
  const t = String(text || '').trim();
  const all = hangulReadings(t);
  const [best] = all;
  if (!best || best.lang === 'en') return [];
  const near = all.filter((r) => r.lang !== 'en' && r.cover === best.cover && r.cost - best.cost < 0.01);
  return [...new Set(near.map((r) => r.line))].slice(0, 2);
}

// ── 한국어 + 한글로 적은 영어·일본어가 섞인 줄 ──
// 아주 흔한 일본어 말만 가나·한자로 (Genius·LRCLIB 가사 글과 맞춰 보려고). 표는 작게 둔다
const KANA = { aishiteru: '愛してる', daisuki: '大好き', suki: '好き', arigatou: 'ありがとう', sayonara: 'さよなら', kimi: '君', boku: '僕', gomen: 'ごめん', onegai: 'お願い', itsumo: 'いつも', kirei: '綺麗', koi: '恋', yume: '夢', sora: '空', hana: '花', kokoro: '心', matane: 'またね', genki: '元気' };
// 한글 한 덩어리 → { en: 'i love you' } | { ja: 'aishiteru' } | null (한국어 낱말이면 null)
function convertToken(t) {
  if (!HANGUL.test(t) || isKoreanTok(t)) return null;
  const ok = (w) => w && w.length && (w.length === 1 || t.length / w.length >= 1.25) ? w : null;
  const ja = TABLES.ja.table.get(t); // 통째로 일본어 표에 있으면 그것
  if (ja) return { ja };
  const en = ok(splitHangul(t));
  if (en && (t.length >= 2 || en.length === 1)) return { en: en.join(' ') };
  const jw = ok(splitWith(t, TABLES.ja.table, TABLES.ja.max));
  if (jw && jw.length >= 1 && t.length >= 3) return { ja: jw.join(' ') };
  return null;
}
// 섞인 줄이면 { mixed: 영어만 제자리 변환(일본어·한국어는 그대로), ja: 일본어는 가나로, romaji: 일본어는 로마자로, english: 영어로 바뀐 부분만, heads: 앞 토막(제목일 수 있는) } 아니면 null
// 한국어 낱말이 하나라도 남고, 영어·일본어로 바뀐 덩어리도 하나 이상 있을 때만
export function mixedVariants(text) {
  const toks = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (toks.length < 2) return null;
  const conv = toks.map((t) => convertToken(t));
  const kept = toks.filter((t, i) => !conv[i] && /[가-힣]/.test(t)).length;
  const changed = conv.filter(Boolean).length;
  if (!kept || !changed) return null;
  const build = (f) => toks.map((t, i) => (conv[i] ? f(conv[i], t) : t));
  const mixed = build((c, t) => (c.en ? c.en : t)).join(' ');
  const romaji = build((c, t) => (c.en || c.ja)).join(' ');
  const kanaOf = (c) => (c.ja ? KANA[c.ja] || '' : '');
  const hasKana = conv.some((c) => c && kanaOf(c));
  const ja = hasKana ? build((c, t) => (c.en ? c.en : kanaOf(c) || c.ja)).join(' ') : '';
  const english = conv.filter((c) => c?.en).map((c) => c.en).join(' ');
  const heads = [];
  for (const n of [2, 3, 4]) if (toks.length > n - 1) { const h = build((c) => (c.en || c.ja)).slice(0, n); if (h.some((x, i) => !conv[i]) && h.some((x, i) => conv[i]) && h.join(' ').length >= 5) heads.push(h.join(' ')); }
  return { mixed, ja, romaji, english, heads: [...new Set(heads)].slice(0, 2), jaTokens: conv.filter((c) => c?.ja).length };
}

// ── 힌트(제목·가수)와 곡 이름을 견줄 때 쓰는 열쇠: 띄어쓰기·기호·악센트를 없애고, 받침·모음 표기 차이(맛/맏/맞, 애/에 …)를 뭉갠다 ──
const CHO_L = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const JUNG_L = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
const JUNG_MERGE = { ㅐ: 'ㅔ', ㅒ: 'ㅖ', ㅙ: 'ㅞ', ㅚ: 'ㅞ' };
const JONG_MERGE = { ㄱ: 'ㄱ', ㄲ: 'ㄱ', ㅋ: 'ㄱ', ㅅ: 'ㄷ', ㅆ: 'ㄷ', ㄷ: 'ㄷ', ㅌ: 'ㄷ', ㅈ: 'ㄷ', ㅊ: 'ㄷ', ㅎ: 'ㄷ', ㅂ: 'ㅂ', ㅍ: 'ㅂ' };
const JONG_L = ['', 'ㄱ', 'ㄲ', 'ㄱ', 'ㄴ', 'ㄴ', 'ㄴ', 'ㄷ', 'ㄹ', 'ㄹ', 'ㄹ', 'ㄹ', 'ㄹ', 'ㄹ', 'ㄹ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅂ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
export function fuzzyKey(s) {
  const t = String(s || '').normalize('NFC').toLowerCase().replace(/[’']/g, '');
  let out = '';
  for (const ch of t) {
    const c = ch.charCodeAt(0);
    if (c >= 0xac00 && c <= 0xd7a3) {
      const n = c - 0xac00;
      const jong = JONG_L[n % 28];
      const jung = JUNG_L[Math.floor(n / 28) % 21];
      out += CHO_L[Math.floor(n / 588)] + (JUNG_MERGE[jung] || jung) + (JONG_MERGE[jong] || jong);
    } else if (/[\p{L}\p{N}]/u.test(ch)) out += ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
  }
  return out;
}

// ── 이탈리아어: 철자 → 한글 표기를 규칙으로 만들어 표를 키운다 (ch/gh/gli/gn/sc/zz 같은 철자 규칙) ──
// 한글 표기는 사람마다 다르게 적어서(꾸오레/쿠오레, 벨라/벨 라, 치/찌) 비교할 때는 소리가 같은 글자끼리 뭉친 열쇠(foldKo)로 맞춘다.
const FOLD_CHO = { ㄲ: 'ㅋ', ㄸ: 'ㅌ', ㅃ: 'ㅍ', ㅆ: 'ㅅ', ㅉ: 'ㅊ' }; // 된소리는 거센소리로 (꼬메=코메), 디/티는 따로 둔다
const CHO_C = [...CHO_L], JUNG_C = [...JUNG_L];
const J_COMPOSE = ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
const hangulSyl = (cho, jung, jong = '') => String.fromCharCode(0xac00 + (CHO_C.indexOf(cho) * 21 + JUNG_C.indexOf(jung)) * 28 + J_COMPOSE.indexOf(jong));
// 한글 → 소리 열쇠 (글자 수는 그대로): 된소리·거센소리·ㅐ/ㅔ·받침 표기 차이를 뭉갠다
export function foldKo(s) {
  let out = '';
  for (const ch of String(s || '')) {
    const c = ch.charCodeAt(0);
    if (c < 0xac00 || c > 0xd7a3) { out += ch; continue; }
    const n = c - 0xac00;
    const cho = CHO_C[Math.floor(n / 588)], jung = JUNG_C[Math.floor(n / 28) % 21], jong = JONG_L[n % 28];
    out += hangulSyl(FOLD_CHO[cho] || cho, JUNG_MERGE[jung] || jung, JONG_MERGE[jong] || jong);
  }
  return out;
}
const IT_ONSET = { b: 'ㅂ', d: 'ㄷ', f: 'ㅍ', g: 'ㄱ', k: 'ㅋ', l: 'ㄹ', m: 'ㅁ', n: 'ㄴ', p: 'ㅍ', r: 'ㄹ', s: 'ㅅ', t: 'ㅌ', v: 'ㅂ', č: 'ㅊ', ǰ: 'ㅈ', š: 'ㅅ', ñ: 'ㄴ', q: 'ㅋ' };
const IT_CODA = { b: 'ㅂ', d: 'ㅅ', f: 'ㅂ', g: 'ㄱ', k: 'ㄱ', l: 'ㄹ', m: 'ㅁ', n: 'ㄴ', p: 'ㅂ', r: 'ㄹ', s: 'ㅅ', t: 'ㅅ', v: 'ㅂ', č: 'ㅅ', ǰ: 'ㅅ' };
const IT_VOW = { a: 'ㅏ', e: 'ㅔ', i: 'ㅣ', o: 'ㅗ', u: 'ㅜ' };
const YGL = { ㅏ: 'ㅑ', ㅔ: 'ㅖ', ㅣ: 'ㅣ', ㅗ: 'ㅛ', ㅜ: 'ㅠ' };
// 철자 → 소리 글자 (č=ch, ǰ=j, š=sh, ñ=ny)
function itPhon(w, keepGl = false) {
  return w.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z]/g, '')
    .replace(/(?<=[aeiou])gli/g, keepGl ? 'gli' : 'lli').replace(/gli/g, keepGl ? 'gli' : 'li').replace(/gn(?=[aeiou])/g, 'ñ').replace(/sci(?=[aou])/g, 'š').replace(/sc(?=[ei])/g, 'š').replace(/sch/g, 'sk')
    .replace(/cch/g, 'kk').replace(/ch/g, 'k').replace(/gh/g, 'g').replace(/cci(?=[aou])/g, 'kč').replace(/cc(?=[ei])/g, 'kč').replace(/ci(?=[aou])/g, 'č').replace(/c(?=[ei])/g, 'č')
    .replace(/ggi(?=[aou])/g, 'gǰ').replace(/gg(?=[ei])/g, 'gǰ').replace(/gi(?=[aou])/g, 'ǰ').replace(/g(?=[ei])/g, 'ǰ').replace(/zz/g, 'tč').replace(/z/g, 'č')
    .replace(/qu/g, 'kw').replace(/c/g, 'k').replace(/h/g, '').replace(/x/g, 'ks').replace(/j/g, 'ǰ').replace(/y/g, 'i').replace(/w/g, 'u');
}
// 철자 → 한글 후보 (많아야 4개: 기본, 마지막 자음을 ㅡ로 적은 것, 모음 앞 자음 묶음을 달리 나눈 것)
export function itHangul(word) {
  let p0 = itPhon(word).replace(/kw(?=[aeio])/g, 'kū');
  const out = new Set();
  const build = (finalOpen, sCoda, single, open) => {
    const p = single ? p0.replace(/([^aeiouū])\1/g, '$1') : p0;
    const syl = []; // { on, v, coda }
    let on = '', i = 0, pendingU = false;
    const flushOnset = (v) => { syl.push({ on, v, coda: '' }); on = ''; };
    while (i < p.length) {
      const ch = p[i];
      if (ch === 'ū') { // qu: ㅋ + ㅜ + 모음
        const nx = p[i + 1];
        if (on && IT_ONSET[on[on.length - 1]] === undefined) on = '';
        flushOnset('ㅜ'); // 쿠
        if (nx && IT_VOW[nx]) { syl.push({ on: '', v: IT_VOW[nx], coda: '' }); i += 2; continue; }
        i++; continue;
      }
      if (IT_VOW[ch]) {
        let v = IT_VOW[ch];
        if ((on === 'š' || on === 'ñ') ) v = YGL[v] || v; // 샤·냐 처럼
        flushOnset(v); i++; continue;
      }
      // 자음: 다음 글자를 보고 coda/onset 정한다
      const nx = p[i + 1];
      if (nx && !IT_VOW[nx] && nx !== 'ū') {
        // 자음 두 개 이상 이어짐
        if (ch === nx || ('lrmn'.includes(ch) && !(open && 'lr'.includes(ch))) || (ch === 's' && sCoda) || 'kptbdgčǰ'.includes(ch) && ch !== 'p' && !'lr'.includes(nx)) {
          const last = syl[syl.length - 1];
          if (last && !last.coda && IT_CODA[ch]) { last.coda = IT_CODA[ch]; i++; continue; }
        }
        // 묶음 자음(tr, pr, st …)은 ㅡ를 붙여 따로 적는다: 트·프·스
        if (on || !syl.length || true) { syl.push({ on: ch, v: 'ㅡ', coda: '' }); i++; on = ''; continue; }
      }
      on = ch; i++;
      if (!p[i]) { // 낱말 끝 자음
        const last = syl[syl.length - 1];
        if (!finalOpen && last && !last.coda && IT_CODA[ch]) last.coda = IT_CODA[ch];
        else syl.push({ on: ch, v: 'ㅡ', coda: '' });
        on = '';
      }
    }
    return syl.map((s) => hangulSyl(s.on ? (IT_ONSET[s.on] || 'ㅇ') : 'ㅇ', s.v, s.coda)).join('');
  };
  for (const [a, b, c, d] of [[false, false, false, false], [true, false, false, false], [false, true, false, false], [false, false, true, false], [true, false, true, false], [true, true, false, false], [false, false, false, true], [true, false, false, true]]) { try { const h = build(a, b, c, d); if (h) out.add(h); } catch { /* 이 철자는 건너뜀 */ } }
  if (/gli/.test(word.toLowerCase())) { p0 = itPhon(word, true).replace(/kw(?=[aeio])/g, 'kū'); for (const [a, b, c, d] of [[false, false, false, false], [false, false, true, false]]) { try { const h = build(a, b, c, d); if (h) out.add(h); } catch { /* 건너뜀 */ } } }
  return [...out].slice(0, 9);
}
// 가사에 흔한 이탈리아어 낱말 (대명사·관사·전치사·자주 쓰는 동사와 활용형·감탄사). 철자만 적으면 한글 표기는 위 규칙이 만든다
const IT_WORDS = `qui te me insieme stasera lontano matto modo verita dimmi dammi tornerai vorrei io tu lui lei noi voi loro mi ti ci vi si lo la le li gli un uno una il i l' di a da in con su per tra fra e ed o ma se che chi cui come quando dove perche quanto quale cosa questo questa questi queste quello quella quei non no si mai sempre ancora gia solo anche pure mica piu meno molto troppo tanto poco tutto tutti tutta tutte niente nulla nessuno qualcuno ogni altro altra altri stesso proprio cosi
sono sei e siamo siete era ero eri erano sara saro fui stato stata essere ho hai ha abbiamo hanno avere aveva avevo avuto ho fatto fai fa faccio fare vado vai va andare vengo vieni viene venire voglio vuoi vuole volere vorrei vorresti posso puoi puo potere devo devi deve dovere so sai sa sappiamo sapere dico dici dice dire dare do dai da dato vedo vedi vede vedere vedi guardo guardi guarda guardare sento senti sente sentire penso pensi pensa pensare credo credi crede capire capisco capisci lasciami lascia lasciare prendi prendo prendere porta portare tieni tengo tenere sto stai sta stare resta resto restare torna torno tornare vivere vivo vivi vive amo ami ama amare amavo canto canti canta cantare ballo balli balla ballare corro corri corre correre piango piangi piange ridere rido ridi parlo parli parla parlare chiamo chiami chiama chiamare trovo trovi trova trovare cerco cerchi cerca cercare sogno sogni sogna sognare muoio muori muore morire nasco nasce nascere
amore amori cuore cuori vita notte giorno giorni sole luna stelle stella cielo mare terra mondo gente uomo donna ragazza ragazzo bambino bambina madre padre mamma papa fratello sorella amico amica amici casa strada tempo volta volte parola parole voce occhi occhio mani mano bocca pelle corpo anima testa piedi sangue fuoco acqua vento pioggia luce buio ombra sorriso lacrime bacio baci notti sera mattina oggi ieri domani adesso ora subito presto tardi qui qua li la dentro fuori sopra sotto davanti dietro vicino lontano insieme senza prima dopo mentre perche fino
bello bella belli belle brutto buono buona cattivo cattiva grande piccolo piccola nuovo nuova vecchio giovane vero vera falso libero libera felice triste solo sola pazzo pazza pazzi stanco stanca forte debole dolce amaro caldo freddo vivo morto nero nera bianco rosso blu verde
uno due tre quattro cinque sei sette otto nove dieci cento mille primo ultimo
ciao grazie prego scusa scusami perdono basta dai forza andiamo vieni via fermo ecco mio mia miei mie tuo tua tuoi tue suo sua nostro nostra vostro
voglio vivere viva libertà libertà dio signore diavolo paradiso inferno guerra pace dolore paura speranza sogno ricordo ricordi silenzio rumore musica canzone ballo festa gioco fuoco ferro oro argento
sbagliato sbagliare sbaglio perso persa persi perdere vinto vincere fatto fatta fatti cosa cose niente mai nessuno nessuna`.split(/\s+/).map((w) => w.replace(/'/g, '').replace(/à/g, 'a')).filter((w, i, a) => w && a.indexOf(w) === i);
{
  const it = TABLES.it;
  const m = new Map();
  for (const [k, w] of it.table) if (!m.has(foldKo(k))) m.set(foldKo(k), w);
  for (const w of IT_WORDS) for (const h of itHangul(w)) if (!m.has(foldKo(h))) m.set(foldKo(h), w);
  const fm = { get: (k) => m.get(foldKo(k)), has: (k) => m.has(foldKo(k)) };
  TABLES.it = { table: fm, max: Math.max(it.max, ...[...m.keys()].map((k) => k.length)) };
}
