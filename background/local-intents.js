// AI를 부르지 않고 코드로 바로 답하는 기본 대화 (AI 사용량 줄이기)
// 여기서 못 알아들으면 null을 돌려주고, 그때만 Gemini를 부른다.
// 답의 모양은 AI 응답과 같다: { intent, reply, todos, schedules, limits, actions }
import { todayStr, addDays, formatKo, validTime } from '../modules/date-utils.js';
import { schedulesOn } from '../modules/schedule/store.js';
import { describeWeather } from '../modules/weather/codes.js';
import { normalizeSite } from '../modules/limiter/store.js';
import { convert, CURRENCY_NAMES } from '../modules/exchange/service.js';
import { lookupWord, translate } from '../modules/dictionary/service.js';

// 숨은 기능을 부르는 말 → 모듈
const OPEN_WORDS = [
  [/탭\s*(정리|묶|닫)/, 'tabs', '네, 탭 정리할 수 있어요! 아래에서 어떻게 정리할지 골라 주세요.'],
  [/북마크|즐겨\s*찾기/, 'bookmarks', '네, 할 수 있어요! 중복 찾기, 폴더 정리, 이름 정리 중에 골라 주세요.'],
  [/세션|탭.*저장/, 'sessions', '지금 열린 탭을 이름 붙여 저장할 수 있어요.'],
  [/나중에\s*읽/, 'readlater', '나중에 읽기 목록이에요. "지금 페이지 추가"를 눌러 주세요.'],
  [/다운로드/, 'downloads', '"살펴보기"를 누르면 정리할 만한 파일을 찾아 드려요.'],
  [/환율/, 'exchange', '환율 계산기를 열었어요.'],
  [/사전|단어\s*뜻/, 'dictionary', '찾을 단어를 넣어 주세요.']
];

// 사이트 별명 → 주소
const SITE_NAMES = {
  유튜브: 'youtube.com', youtube: 'youtube.com', 인스타그램: 'instagram.com', 인스타: 'instagram.com',
  틱톡: 'tiktok.com', 넷플릭스: 'netflix.com', 트위터: 'x.com', 페이스북: 'facebook.com',
  트위치: 'twitch.tv', 치지직: 'chzzk.naver.com', 웹툰: 'comic.naver.com', 디시: 'dcinside.com'
};

// AI가 필요한 복잡한 말이 섞여 있으면 코드로 처리하지 않는다
const COMPLEX = /주마다|매주|마다|요일|일주일|주일|다음\s?주|후에|뒤에|전날|까지|그리고|랑|하고\s|이랑|여행|준비/;

// 받침에 맞는 조사 고르기: josa('서울', '은', '는') → '서울은'
function josa(word, withFinal, withoutFinal) {
  const code = String(word).charCodeAt(String(word).length - 1) - 0xac00;
  const hasFinal = code >= 0 && code <= 11171 ? code % 28 !== 0 : false;
  return word + (hasFinal ? withFinal : withoutFinal);
}

function dayLabel(date) {
  if (date === todayStr()) return '오늘';
  if (date === addDays(todayStr(), 1)) return '내일';
  if (date === addDays(todayStr(), 2)) return '모레';
  return formatKo(date);
}

function answer(intent, reply, extra = {}) {
  return { intent, reply, todos: [], schedules: [], limits: [], actions: [], ...extra };
}

// "오후 4시", "4시 반", "16:30" → "HH:MM". 오전/오후가 없으면 1~7시는 오후로 본다.
function findTime(text) {
  const m = /(오전|오후|아침|저녁|밤)?\s*(\d{1,2})\s*(?:시(?!간)\s*(?:(\d{1,2})\s*분|반)?|:(\d{2}))/.exec(text);
  if (!m) return { time: '', rest: text };
  let h = Number(m[2]);
  const min = m[3] ? Number(m[3]) : m[4] ? Number(m[4]) : /반/.test(m[0]) ? 30 : 0;
  const pm = ['오후', '저녁', '밤'].includes(m[1]) || (!m[1] && h >= 1 && h <= 7);
  if (pm && h < 12) h += 12;
  if (['오전', '아침'].includes(m[1]) && h === 12) h = 0;
  const time = validTime(`${h}:${String(min).padStart(2, '0')}`);
  return { time, rest: text.replace(m[0], ' ') };
}

function findDate(text) {
  if (/모레/.test(text)) return { date: addDays(todayStr(), 2), rest: text.replace(/모레/, ' ') };
  if (/내일/.test(text)) return { date: addDays(todayStr(), 1), rest: text.replace(/내일/, ' ') };
  return { date: todayStr(), rest: text.replace(/오늘/, ' ') };
}

// "상담 가야 해" → "상담 가기", "숙제 해야 돼" → "숙제 하기"
function toTodoText(text) {
  return text
    .replace(/(가야|해야|봐야|사야|만나야|먹어야|챙겨야)\s*(해|돼|됨|함|겠다|지|한다|된다)?[.!~ ]*$/,
      (_, verb) => ({ 가야: ' 가기', 해야: ' 하기', 봐야: ' 보기', 사야: ' 사기', 만나야: ' 만나기', 먹어야: ' 먹기', 챙겨야: ' 챙기기' }[verb]))
    .replace(/\s+/g, ' ')
    .replace(/^\s*(나|저|난|전)\s+/, '')
    .trim();
}

export async function localAnswer(text, { todos = [], schedules = [], limits = [], weather = null, activeModules = [] }) {
  const t = text.trim();
  const has = (id) => activeModules.includes(id);

  // 환율 ("100달러 얼마야", "5만원 엔화로") — 계산은 코드가
  if (has('exchange')) {
    const m = /([\d,.]+)\s*(만)?\s*(달러|불|엔화?|유로|위안|파운드|원|usd|jpy|eur|cny|gbp|krw)/i.exec(t);
    if (m && /(얼마|환율|바꾸|환산|로|으로)/.test(t)) {
      const amount = Number(m[1].replace(/,/g, '')) * (m[2] ? 10000 : 1);
      const from = CURRENCY_NAMES[m[3].toLowerCase()];
      const toName = Object.keys(CURRENCY_NAMES).find((k) => k !== m[3] && new RegExp(k + '(로|으로|화로)').test(t));
      const to = toName ? CURRENCY_NAMES[toName] : (from === 'KRW' ? 'USD' : 'KRW');
      const r = await convert(amount, from, to);
      if (r.ok) {
        return answer('exchange', `${r.amount.toLocaleString('ko-KR')} ${r.from}는 약 ${r.value.toLocaleString('ko-KR', { maximumFractionDigits: 2 })} ${r.to}예요. (${r.date} 환율${r.stale ? ', 오프라인이라 옛 값' : ''})`);
      }
      return answer('exchange', `환율을 못 가져왔어요. ${r.reason}`);
    }
  }

  // 영어 단어 뜻 ("serendipity 뜻", "apple이 뭐야")
  if (has('dictionary')) {
    const m = /^([a-zA-Z][a-zA-Z' -]{0,40}?)\s*(이|가)?\s*(뜻|무슨\s*뜻|뭐야|의미)/.exec(t);
    if (m) {
      const r = await lookupWord(m[1]);
      if (!r.ok) return answer('dictionary', r.reason);
      const lines = r.meanings.map((x) => `· (${x.part}) ${x.def}`);
      return answer('dictionary', `${r.word} ${r.phonetic}\n${lines.join('\n')}${r.ko ? `\n→ ${r.ko}` : ''}`);
    }
    const tr = /^(.+?)\s*(번역해?\s*줘?|번역)$|^번역\s*[:：]?\s*(.+)$/.exec(t);
    if (tr) {
      const r = await translate(tr[1] || tr[3]);
      return answer('dictionary', r.ok ? `번역: ${r.text}` : r.reason);
    }
  }


  // 숨은 기능 열기
  for (const [re, id, reply] of OPEN_WORDS) {
    if (has(id) && re.test(t) && t.length <= 30) return answer(id, reply);
  }

  // 인사·감사
  if (t.length <= 12 && /^(안녕|하이|hi|hello|ㅎㅇ|반가)/i.test(t)) {
    return answer('chat', '안녕하세요! 오늘 할 일을 같이 챙겨 볼까요?');
  }
  if (t.length <= 15 && /(고마워|고맙|감사|ㄱㅅ|땡큐)/.test(t)) return answer('chat', '천만에요! 또 불러 주세요.');

  // 도움말
  if (/(뭐\s*할\s*수\s*있|도움말|기능\s*(알려|뭐))/.test(t)) {
    return answer('chat', '할 일, 고정 일정, 사이트 시간 제한, 날씨를 도와드려요. "오늘 4시 상담 가야 해"처럼 말해 보세요.');
  }

  // 포모도로 시작 (데이터를 바꾸지 않는 동작이라 바로 시작)
  if (has('pomodoro') && /(포모도로|뽀모도로|집중\s*(시작|모드)|타이머\s*(시작|켜))/.test(t)) {
    return answer('pomodoro', '좋아요, 집중 시작! 끝나면 알려 줄게요.', { actions: ['pomodoro:start'] });
  }

  // 페이지 요약은 동의가 필요해서 버튼으로 안내
  if (/요약/.test(t) && /(페이지|이\s*글|이거|사이트|기사)/.test(t)) {
    return answer('chat', '패널의 "📄 이 페이지 요약" 버튼을 눌러 주세요. 처음 한 번은 동의를 물어봐요.');
  }

  // 날씨 묻기
  if (has('weather') && /(날씨|기온|몇\s*도|추워|더워|우산|비\s*(와|오|올))/.test(t) && t.length <= 25 && !COMPLEX.test(t)) {
    if (!weather) return answer('weather', '아직 날씨 정보를 못 받았어요. 잠시 후에 다시 물어봐 주세요.');
    const w = describeWeather(weather.current.code);
    let tip = '';
    if (weather.today.rain >= 50) tip = ' 비 올 수 있으니 우산 챙기세요!';
    else if (weather.today.min <= 0) tip = ' 많이 추우니 따뜻하게 입으세요!';
    return answer('weather', `지금 ${josa(weather.city, '은', '는')} ${weather.current.temp}°C, ${w.text}이에요. 최고 ${weather.today.max}°, 최저 ${weather.today.min}°예요.${tip}`);
  }

  // 할 일 묻기 ("오늘 할 일 뭐야", "내일 뭐 해야 돼?")
  if (has('todo') && /(할\s*일|투두|todo|뭐\s*해야)/i.test(t) && /(뭐|알려|보여|있어|목록|\?)/.test(t) && !/(추가|넣어)/.test(t)) {
    const { date } = findDate(t);
    const list = todos.filter((x) => x.date === date && !x.done)
      .sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));
    const day = dayLabel(date);
    if (!list.length) return answer('todo', `${josa(day, '은', '는')} 남은 할 일이 없어요!`);
    return answer('todo', `${day} 남은 할 일은 ${list.length}개예요.\n` + list.map((x) => `· ${x.time ? x.time + ' ' : ''}${x.text}`).join('\n'));
  }

  // 일정 묻기
  if (has('schedule') && /(일정|스케줄|약속)/.test(t) && /(뭐|알려|보여|있어|\?)/.test(t) && !/(고정|추가|넣어)/.test(t)) {
    const { date } = findDate(t);
    const list = schedulesOn(schedules, date);
    const day = dayLabel(date);
    if (!list.length) return answer('schedule', `${josa(day, '은', '는')} 고정 일정이 없어요.`);
    return answer('schedule', `${day} 일정이에요.\n` + list.map((s) => `· ${s.start ? s.start + (s.end ? '~' + s.end : '') : '종일'} ${s.title}`).join('\n'));
  }

  // 사이트 시간 제한 ("오늘 유튜브 1시간만", "인스타 30분")
  if (has('limiter') && !COMPLEX.test(t.replace(/까지/, ''))) {
    const name = Object.keys(SITE_NAMES).find((k) => t.toLowerCase().includes(k));
    const dur = /(\d+)\s*(시간|분)(\s*(\d+)\s*분)?/.exec(t);
    if (name && dur) {
      const minutes = dur[2] === '시간' ? Number(dur[1]) * 60 + Number(dur[4] || 0) : Number(dur[1]);
      const site = normalizeSite(SITE_NAMES[name]);
      if (site && minutes >= 1 && minutes <= 1440) {
        return answer('limiter', `${site}을 ${/오늘/.test(t) ? '오늘은 ' : '하루 '}${minutes}분으로 제한했어요. 바꾸려면 아래 목록에서 고쳐 주세요.`, {
          limits: [{ site, minutes, todayOnly: /오늘/.test(t) }]
        });
      }
    }
  }

  // 간단한 할 일 추가 ("오늘 4시 상담 가야 해", "내일 숙제 해야 돼")
  if (has('todo') && !COMPLEX.test(t) && /(해야|가야|봐야|사야|만나야|먹어야|챙겨야|추가해|넣어)/.test(t) && t.length <= 40) {
    const d = findDate(t);
    const tm = findTime(d.rest);
    const body = toTodoText(tm.rest.replace(/(할\s*일에?\s*)?(추가해\s*줘?|넣어\s*줘?)/, ''));
    if (body && body.length >= 2) {
      return answer('todo', `할 일에 넣었어요! 틀렸으면 ✕로 지워 주세요.`, {
        todos: [{ date: d.date, time: tm.time, text: body }]
      });
    }
  }

  return null; // 코드로 처리 못 함 → AI에게
}
