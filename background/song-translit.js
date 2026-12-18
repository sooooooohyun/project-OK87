// 한글로 소리 나는 대로 적은 영어 가사 → 영어 ("다시 런런런" → "다시 run run run", "아워너비유어슬레이브" → "i wanna be your slave")
// 노래 가사에 자주 나오는 영어 단어만 작은 표로 둔다. 띄어 쓰지 않은 말은 표의 단어로 쪼개 본다(전부 쪼개질 때만 바꾼다).
// 표로 안 되는 말은 song-find.js가 Gemini에게 한 번 바꿔 달라고 한다 (키가 있을 때만).
// 긴 영어 줄(20단어 안팎)은 song-translit-en.js(규칙 기반 변환기)가 먼저 바꾼다.
import { convertEnglish } from './song-translit-en.js';

// 영어 → 한글 적기 (여러 가지로 적는 말은 다 넣는다). 같은 한글이 두 번 나오면 앞의 것을 쓴다.
const WORDS = {
  i: '아이 아', you: '유 츄', your: '유어 유얼 유아', "you're": '유알', me: '미', my: '마이', we: '위', us: '어스', he: '히', she: '쉬',
  it: '잇 이트', the: '더 디', a: '어', and: '앤 앤드 엔', or: '오어', to: '투 터', of: '오브 어브', in: '인', on: '온', at: '앳', for: '포 포어',
  with: '위드 윗', be: '비', is: '이즈', am: '앰 엠', was: '워즈', can: '캔', "can't": '캔트 캔', "don't": '돈트 돈', do: '두', know: '노우 노',
  yeah: '예 예아 예에', oh: '오 오우', baby: '베이비', babe: '베이브', love: '러브 럽', like: '라이크 라익', wanna: '워너 워나 원나', gonna: '거너 고나 가나 가너',
  gotta: '가타 가러 갓타', want: '원트 원', need: '니드', go: '고', get: '겟', got: '갓', let: '렛', "let's": '렛츠 렛스', run: '런', up: '업', under: '언더', down: '다운', all: '올',
  night: '나잇 나이트', day: '데이', tonight: '투나잇 투나이트', time: '타임', feel: '필', heart: '하트', dance: '댄스', party: '파티', girl: '걸', boy: '보이',
  dream: '드림', fire: '파이어', light: '라이트', shine: '샤인', star: '스타', sky: '스카이', fly: '플라이', high: '하이', hold: '홀드', hand: '핸드',
  kiss: '키스', cry: '크라이', die: '다이', live: '리브', life: '라이프', world: '월드', everything: '에브리띵 에브리씽', every: '에브리', body: '바디',
  everybody: '에브리바디', somebody: '썸바디 섬바디', nobody: '노바디', crazy: '크레이지', stop: '스탑 스톱', come: '컴', back: '백', again: '어게인',
  forever: '포에버 포레버', never: '네버', ever: '에버', just: '저스트', so: '쏘 소', good: '굿', bad: '배드 뱃', hot: '핫', cool: '쿨', sweet: '스윗 스위트', skin: '스킨',
  honey: '허니', sugar: '슈가', right: '라잇', now: '나우', how: '하우', what: '왓', why: '와이', who: '후', when: '웬', where: '웨어', this: '디스', that: '댓',
  here: '히어', there: '데어', say: '세이', tell: '텔', talk: '토크', call: '콜', look: '룩', see: '씨 시', watch: '와치', make: '메이크', take: '테이크',
  give: '기브 깁', keep: '킵', break: '브레이크', fall: '폴', free: '프리', slave: '슬레이브', master: '마스터', boss: '보스', money: '머니', bang: '뱅',
  boom: '붐', shake: '쉐이크 셰이크', move: '무브', rock: '락', roll: '롤', beat: '비트', music: '뮤직', song: '쏭 송', sing: '씽 싱', way: '웨이', home: '홈',
  alone: '얼론', lonely: '론리', sorry: '쏘리', please: '플리즈', tears: '티어스', rain: '레인', summer: '썸머 서머', cold: '콜드', blue: '블루', red: '레드',
  black: '블랙', pink: '핑크', gold: '골드', diamond: '다이아몬드', queen: '퀸', king: '킹', lady: '레이디', man: '맨', mind: '마인드', eyes: '아이즈',
  face: '페이스', smile: '스마일', happy: '해피', hello: '헬로 헬로우', bye: '바이', goodbye: '굿바이', one: '원', three: '쓰리', more: '모어', better: '베러 베터',
  nothing: '낫띵 나띵 낫씽', something: '썸띵 섬띵 썸씽', anything: '애니띵', feeling: '필링', falling: '폴링', running: '러닝', waiting: '웨이팅',
  forget: '포겟', remember: '리멤버', believe: '빌리브', hey: '헤이', yo: '요', shut: '셧', sexy: '섹시', style: '스타일', bubble: '버블', jump: '점프',
  rise: '라이즈', fight: '파이트', kill: '킬', dead: '데드', wild: '와일드', young: '영', old: '올드', new: '뉴', big: '빅', little: '리틀', only: '온리',
  maybe: '메이비', coming: '커밍', going: '고잉', loving: '러빙', miss: '미스', lie: '라이', truth: '트루스', real: '리얼', fake: '페이크', show: '쇼',
  dynamite: '다이너마이트', butter: '버터', attention: '어텐션', hype: '하입', next: '넥스트 넥슽 넥쓰트', level: '레벨', bounce: '바운스', touch: '터치', ready: '레디',
  heaven: '헤븐', angel: '엔젤', devil: '데빌', moon: '문', sun: '썬 선', fantasy: '판타지', magic: '매직', crush: '크러쉬 크러시', wish: '위시', dope: '도프',
  savage: '새비지', energy: '에너지', power: '파워', fine: '파인', mine: '마인', sign: '사인', talking: '토킹', walking: '워킹',
  thinking: '띵킹 씽킹', dancing: '댄싱', shining: '샤이닝', boyfriend: '보이프렌드', girlfriend: '걸프렌드', friend: '프렌드', yes: '예스', ok: '오케이',
  blood: '블러드', sweat: '스웻', tear: '티어', wings: '윙스', spring: '스프링', winter: '윈터', snow: '스노우', together: '투게더', bring: '브링', thing: '띵 씽',
  think: '띵크 씽크', will: '윌', jude: '쥬드 주드', 'make it': '메이킷 메잌잇', 'thank you': '땡큐 쌩큐', 'you ': '큐', 'rock you': '락큐', 'take it': '테이킷', 'make you': '메이큐',
  lovely: '러블리', beautiful: '뷰티풀', wonderful: '원더풀', "isn't": '이즌', help: '헬프', save: '세이브', from: '프롬',
  tiger: '타이거', "it's": '잇츠', 'eye of the': '아이오브더'
};

// 한글 → 영어
const TABLE = new Map();
for (const [en0, ko] of Object.entries(WORDS)) {
  const en = en0.trim();
  for (const k of ko.split(/\s+/)) if (k && !TABLE.has(k)) TABLE.set(k, en);
}
const MAX_LEN = Math.max(...[...TABLE.keys()].map((k) => k.length));
const HANGUL = /^[가-힣]+$/;
// 흔한 한국어 낱말·토씨: 이런 말은 영어로 바꾸지 않는다 ("다시"가 "da see"가 되지 않게)
const KOREAN_WORDS = /^(다시|너|나|내|네|난|넌|널|날|우리|그대|사랑|오늘|내일|지금|이제|모두|하나|둘|셋|마음|눈물|하늘|바람|별|꿈|노래|시간|세상|사람|이렇게|그렇게|정말|진짜|계속|아직|자꾸|그냥|함께|같이|멈출|수가|없어|있어|해|줘|봐|가|와|돼|좋아|싫어|미안|고마워|안녕|보고|싶어|싶다|몰라|알아|말해|하고|그리고|근데|또|더|다|좀|막|왜|어디|언제|누구)$/;

// 진짜 한국어 가사인가: 흔한 한국어 낱말·토씨가 붙은 덩어리가 절반을 넘으면 영어 등으로 바꾸지 않는다
const KOREAN_STEM = /^(사랑|바다|당신|나는|너는|우리|그대|해변|여자|남자|왕자|공주|마음|눈물|하늘|노래|아무|대답|바보|지우|힘들|정신|맨정신|오빠|언니|누나|어디|오늘|내일|사람|시간|세상|생각|기억|이제|다시|정말|모든|함께|영원|하루|그냥|자꾸|아직|좋|없|있|싶|몰라|알아|보고|흔들|신이)|(은|는|을|를|에게|에서|처럼|까지|부터|하면|해서|했어|해요|니까|지만|어요|아요|던|못해|할까|일까|인데|는데|걸)$|^(너|나|내|네|난|넌|널|날|왜|수|할|눈|코|입|손|길|밤|꿈|별|봄|말|그|이|저|더|다|또|좀|꼭|잘|못|안)(가|의|도|만)?$/;
export function isKoreanLyric(lyric) {
  const toks = String(lyric || '').split(/[\s~!?.,]+/).filter((t) => /[가-힣]/.test(t) && !/^(오+|아+|음+|우+|워+|예|야)$/.test(t));
  return toks.length >= 2 && toks.filter((t) => KOREAN_STEM.test(t)).length > toks.length / 2;
}

// 한 덩어리(띄어쓰기 없는 한글)를 표 단어로 전부 쪼갤 수 있으면 영어 단어 배열, 아니면 null
// 조각 수가 적을수록, 한 글자 조각이 적을수록 좋다 (DP)
export const splitHangul = (chunk) => splitWith(chunk, TABLE, MAX_LEN);
export const isKoreanWord = (w) => KOREAN_WORDS.test(w);
// 한국어 낱말·토씨로 보이는 덩어리 (섞인 줄에서 이런 말은 그대로 둔다)
export const isKoreanTok = (w) => KOREAN_WORDS.test(w) || KOREAN_STEM.test(w) || /(는|은|을|를|이야|에서|하고|했어|해요|니까|지만|어요|아요|네요|군요|거야|잖아|습니다|해라|하자|한다|할래)$/.test(w);
// 다른 언어 표(song-lang.js)도 같은 방법으로 쪼갠다
export function splitWith(chunk, table, maxLen) {
  const s = String(chunk || '');
  if (!s || !HANGUL.test(s)) return null;
  const n = s.length;
  const best = new Array(n + 1).fill(null);
  best[0] = { cost: 0, words: [] };
  for (let i = 0; i < n; i++) {
    if (!best[i]) continue;
    for (let L = 1; L <= maxLen && i + L <= n; L++) {
      const en = table.get(s.slice(i, i + L));
      if (!en) continue;
      const cost = best[i].cost + 1 + (L === 1 ? 0.6 : 0);
      if (!best[i + L] || cost < best[i + L].cost) best[i + L] = { cost, words: [...best[i].words, en] };
    }
  }
  return best[n]?.words || null;
}

// 가사 한 줄 → 영어로 바꾼 줄들 (원래 줄은 빼고). 바뀐 게 없으면 []
// mixed: 한국어 낱말은 그대로 두고 바꿀 수 있는 덩어리만 영어로 ("다시 run run run")
// english: 영어로 바뀐 부분만 이어 붙인 줄 ("run run run")
// joined: 띄어쓰기를 다 빼고 통째로 쪼갠 줄 ("아워너비 유어 슬레이브" → "i wanna be your slave")
// 긴 영어 줄 계획: 한글로 적은 영어가 충분히 바뀌면 { variants, strong, coverage, converted } , 아니면 null
export function englishPlan(lyric) {
  const r = convertEnglish(lyric, (t) => KOREAN_WORDS.test(t) || KOREAN_STEM.test(t), (t) => splitHangul(t));
  // 짧은 줄(7낱말 미만)은 옛 방식(표 + 약한 줄 규칙)이 이미 잘 맞아서 그대로 둔다
  // 줄임말(아임·돈트 …)이 들어 있으면 짧은 줄도 규칙 변환기로 (줄임말은 옛 표에 없다) — 단, 거의 다 바뀌어야 한다
  const ctShort = r && (r.ctN > 0 || r.inN > 0) && r.converted >= 2 && r.coverage >= (r.total < 4 ? 1 : 0.75);
  // 4낱말 이상이 전부 영어로 바뀐 짧은 줄도 규칙 변환기로 (옛 표에 없는 말: 라이트·낫띵·레프트 …)
  const fullShort = r && r.total >= 4 && r.coverage >= 1 && r.converted >= 4;
  if (!r || (!ctShort && !fullShort && (r.coverage < 0.6 || r.converted < 4 || r.total < 7))) return null;
  const strong = r.coverage >= 0.8;
  const variants = [...r.lines];
  // 짧게 줄인 줄(긴 낱말 6~10개)은 검색 엔진이 더 잘 찾는다: 줄이 길거나 덜 바뀌었을 때 두 번째로
  if (r.sub && (r.coverage < 1 || r.total >= 12) && !variants.includes(r.sub)) variants.splice(1, 0, r.sub);
  const old = englishVariants(lyric);
  // 짧은 줄은 옛 표가 확실히 다 바꿨으면 그 줄을 맨 앞에 (조심스럽고 정확)
  // (규칙 변환기가 줄 전체를 바꿨으면 변환기 줄이 먼저: 옛 표는 붙은 말을 잘못 쪼갤 때가 있다 — yesterday → yes to day)
  if (r.total < 8 && old[0] && !/[가-힣]/.test(old[0])) { if (r.coverage < 1) variants.unshift(old[0]); else variants.splice(Math.min(variants.length, 2), 0, old[0]); }
  for (const v of old) if ((r.coverage < 1 || !/[가-힣]/.test(v) && variants.length < 2) && !variants.some((x) => x.toLowerCase() === v.toLowerCase())) variants.push(v);
  const uniq = variants.filter((v, i) => variants.findIndex((x) => x.toLowerCase() === v.toLowerCase()) === i);
  return { variants: uniq.slice(0, 4), strong, coverage: r.coverage, converted: r.converted, total: r.total };
}

export function englishVariants(lyric) {
  const toks = String(lyric || '').trim().split(/\s+/).filter(Boolean);
  if (!toks.length) return [];
  let changed = 0;
  const mixed = [];
  const english = [];
  for (const tok of toks) {
    const w = HANGUL.test(tok) && !KOREAN_WORDS.test(tok) && (tok.length >= 2 || TABLE.has(tok)) ? splitHangul(tok) : null;
    if (w) { changed++; mixed.push(w.join(' ')); english.push(w.join(' ')); }
    else { mixed.push(tok); if (/^[a-z'’-]+$/i.test(tok)) english.push(tok); }
  }
  const out = [];
  if (changed) {
    out.push(mixed.join(' '));
    if (english.join(' ').split(' ').length >= 2 && english.length < toks.length) out.push(english.join(' '));
  }
  const all = toks.join('');
  if (toks.length > 1 && HANGUL.test(all)) {
    const w = splitHangul(all);
    if (w && w.length >= 2) out.push(w.join(' '));
  }
  return [...new Set(out)].filter((x) => x.toLowerCase() !== String(lyric).trim().toLowerCase());
}

// 이 줄이 한글로 적은 영어처럼 보이나 (한글뿐이고 흔한 한국어 낱말·토씨가 거의 없음) → Gemini에게 영어로 바꿔 달라고 할 만한지
export function looksTransliterated(lyric) {
  const t = String(lyric || '').trim();
  if (!/[가-힣]/.test(t)) return false;
  const toks = t.split(/\s+/).filter(Boolean);
  const kor = toks.filter((x) => KOREAN_WORDS.test(x) || /(는|은|을|를|이야|에서|하고|했어|해요|니까|지만|어요|아요)$/.test(x)).length;
  const covered = toks.filter((x) => splitHangul(x)).length;
  // 띄어쓰기 없는 긴 덩어리(아워너비유어슬레이브), 또는 표에 있는 말이 섞여 있고 한국어 낱말은 적다
  return kor === 0 || covered > 0 && kor < toks.length / 2 || toks.some((x) => x.length >= 6 && HANGUL.test(x) && !KOREAN_WORDS.test(x));
}
