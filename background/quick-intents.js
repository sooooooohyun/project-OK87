// 자주 틀리던 말을 코드로 바로 처리 (AI 안 씀). 2026-12-12 학습 기록을 보고 추가.
// fixTypos: 오타·붙여 쓴 말 바로잡기 → 그다음 평소 규칙이 읽는다.
// quickIntent: 검색·마인드맵·긴 글·약 알림처럼 한 문장이 통째로 한 가지 부탁일 때만. 답에는 sure: true (작은 모델이 뒤집지 않게).

const enc = encodeURIComponent;
const make = (intent, reply, extra = {}) => ({ intent, reply, todos: [], schedules: [], limits: [], actions: [], sure: true, ...extra });
const open = (url, label, isNew = false) => make('chat', '', { actions: [`web:open:${url}|${label}${isNew ? '|new' : ''}`] });
const search = (url, site, q) => open(url, `${site}에서 "${q.slice(0, 40).replace(/\|/g, ' ')}" 검색`, true);

// 영문 자판으로 친 돈 단위
const KEY_MONEY = { ekffj: '달러', dps: '엔', dbfh: '유로', dnldks: '위안', vkdnsem: '파운드' };

export function fixTypos(text) {
  let t = String(text || '').trim();
  // 낱말 사이에 잘못 낀 낱자 ("일주일ㄹ동안"). ㅋㅎㅠㅜ는 둔다
  t = t.replace(/(?<=[가-힣])[ㄱ-ㅊㅌㅍㅏ-ㅓ](?=[가-힣])/g, '');
  t = t.replace(/(?<![가-힣])(냉일|내잉)/g, '내일');
  t = t.replace(/(?<![가-힣])오느(?![가-힣])/g, '오늘');
  t = t.replace(/운동\s*가려고/g, '운동하려고');
  t = t.replace(/(?<![a-zA-Z가-힣])(x|X|엑스)\s*-?\s*(마스|mas)(?![a-z])|(?<![a-zA-Z])x-?\s*day(?![a-z])/gi, '크리스마스 ');
  // 통째로 붙여 쓴 일정: "오늘부터일주일동안2시에병원가려고"
  if (!/\s/.test(t) && t.length >= 10 && /(부터|동안)/.test(t)) {
    t = t.replace(/(부터|동안|시에|\d시(?!에|간|부터))(?=[가-힣\d])/g, '$1 ');
  }
  // "2시에 가려고", "산책시키려고" → 제목이 "가기", "산책시키기"가 되게
  if (/\d\s*시(?!간)/.test(t)) t = t.replace(/(가|시키|하|보|만나|사|타)(려고|려구)\s*[.!~]*$/, '$1기').replace(/(?<=\S)(?=가기$)(?<![\s가-힣]*\s)/, ' ');
  // "1달러", "1ekffj" → 환율 묻기
  const k = /^([\d,.]+)\s*(ekffj|dps|dbfh|dnldks|vkdnsem)$/i.exec(t);
  if (k) t = `${k[1]}${KEY_MONEY[k[2].toLowerCase()]}`;
  if (/^[\d,.]+\s*만?\s*(달러|불|엔|유로|위안|파운드)\s*(는|은)?\s*\??$/.test(t)) t = `${t.replace(/(는|은)?\s*\??$/, '')} 환율`;
  return t.replace(/\s+/g, ' ').trim();
}

// ── 검색해서 열기 ──
const dcEnc = (q) => enc(q).replace(/%/g, '.');
const SEARCH = [
  [/유(튜브|튭|투브)\s*뮤직|youtube\s*music/i, '유튜브 뮤직', (q) => `https://music.youtube.com/search?q=${enc(q)}`],
  [/유튜브|유튭|유투브|youtube/i, '유튜브', (q) => `https://www.youtube.com/results?search_query=${enc(q)}`],
  [/(네이버\s*)?뉴스(\s*탭)?(\s*쪽)?/, '네이버 뉴스', (q) => `https://search.naver.com/search.naver?where=news&query=${enc(q)}`],
  [/구글|구굴|google/i, '구글', (q) => `https://www.google.com/search?q=${enc(q)}`],
  [/네이버|naver/i, '네이버', (q) => `https://search.naver.com/search.naver?query=${enc(q)}`],
  [/치지직|chzzk/i, '치지직', (q) => `https://chzzk.naver.com/search?query=${enc(q)}`],
  [/디시(\s*인사이드)?|dcinside/i, '디시', (q) => `https://search.dcinside.com/gallery/q/${dcEnc(q)}`],
  [/핀터레스트|pinterest/i, '핀터레스트', (q) => `https://www.pinterest.com/search/pins/?q=${enc(q)}`],
  [/트위터|엑스|twitter|x/i, 'X', (q) => `https://x.com/search?q=${enc(q)}`],
  [/넷플릭스|넷플/, '넷플릭스', (q) => `https://www.netflix.com/search?q=${enc(q)}`],
  [/스포티파이|spotify/i, '스포티파이', (q) => `https://open.spotify.com/search/${enc(q)}`]
];
const GOOGLE = SEARCH[3][2];
const YOUTUBE = SEARCH[1][2];
const NEWS = SEARCH[2][2];
// 이 말이 들어 있으면 우리 안의 것을 찾는 말이라 검색 사이트를 열지 않는다
const INSIDE = /(메모|북마크|탭|다운로드|일정|할\s*일|파일|기록|클립보드|단어장|형광펜|이\s*(페이지|글|화면)|여기|가사|노래\s*제목)/;
const MULTI = /(그리고|하고\s|주고\s|[,，])/;
const VERB = '(?:검색|서치|찾아|찾기|쳐)\\s*(?:해\\s*)?(?:줘|주라|줄래|주세요|봐|바)?';

function searchIntent(t) {
  if (MULTI.test(t) || t.length > 60) return null;
  const tail = t.replace(/[.!~?\s]+$/, '');
  // "구글에 X 쳐줘", "치지직에서 X 검색해 줘" / "X 구글에 검색해줘"
  for (const [re, label, url] of SEARCH) {
    const a = new RegExp(`^(?:${re.source})\\s*(?:에서|에다가|에다|에|으로|로)\\s+(.+?)\\s*(?:을|를)?\\s*${VERB}$`, 'i').exec(tail);
    const b = a ? null : new RegExp(`^(.+?)\\s+(?:${re.source})\\s*(?:에서|에다가|에다|에|으로|로)\\s*${VERB}$`, 'i').exec(tail);
    const q = (a?.[a.length - 1] || b?.[1] || '').replace(/\s*(을|를)$/, '').trim();
    if (q) {
      if (label === '디시') return search(url(q.replace(/\s*(갤러리|갤)$/, '')), label, q);
      return search(url(q), label, q);
    }
  }
  // "디시에서 삼성라이온즈 갤러리 열어줘"
  const g = /^(?:디시(?:\s*인사이드)?)\s*(?:에서|에)?\s+(.+?)\s*(?:갤러리|갤)\s*(?:을|를)?\s*(?:열어|켜|들어가|가)\s*(?:줘|주라)?$/.exec(tail);
  if (g) return search(`https://search.dcinside.com/gallery/q/${dcEnc(g[1])}`, '디시', `${g[1]} 갤러리`);
  // "비트코인 뉴스 보고싶어", "비트코인 뉴스 검색해줘"
  const n = /^(.+?)\s*(?:관련\s*)?뉴스\s*(?:(?:좀\s*)?(?:보고\s*싶어|볼래|보여\s*줘|찾아\s*줘|검색(?:해\s*줘|해)?))$/.exec(tail);
  if (n && !/^(오늘|최신|주요|스포츠|연예|경제|속보|내|나)$/.test(n[1])) return search(NEWS(n[1]), '네이버 뉴스', n[1]);
  if (INSIDE.test(tail)) return null;
  // "X 검색해줘" → 구글
  const s = /^(.+?)\s*(?:을|를)?\s*(?:좀\s*)?(?:검색|서치)\s*(?:좀\s*)?(?:해\s*)?(?:줘|주라|줄래|주세요|봐)?$/.exec(tail);
  if (s && /(줘|주라|줄래|주세요|해|봐|검색|서치)$/.test(tail) && s[1].length <= 40 && !/(어떻게|왜|방법|기능)$/.test(s[1])) return search(GOOGLE(s[1]), '구글', s[1]);
  // "로파이 들을래", "Lions TV 보고싶어"
  const hear = /^(.{1,30}?)\s*(?:을|를)?\s*(?:좀\s*)?(?:들을래|듣고\s*싶어|들을\s*거야|듣자)$/.exec(tail);
  if (hear && !/^(이거|그거|저거|이\s*노래|뭐|뭘|말|내\s*말|얘기|이야기|소리)$/.test(hear[1])) return search(YOUTUBE(hear[1]), '유튜브', hear[1]);
  const see = /^(.{1,30}?)\s*(?:을|를)?\s*(?:보고\s*싶어|볼래)$/.exec(tail);
  if (see && /(TV|티비|채널|영상|방송|뮤비|직캠|하이라이트|브이로그)/i.test(see[1])) return search(YOUTUBE(see[1]), '유튜브', see[1]);
  return null;
}

// 한 글자·특별한 이름의 사이트
const SHORT_OPEN = '\\s*(?:을|를)?\\s*(?:켜|열어|열|들어가|접속해|가)\\s*(?:줘|주라|줄래|주세요|자|봐)?[.!~]*$';
const SHORT_SITES = [
  [/x|X|엑스/, 'https://x.com/', 'X(트위터)'],
  [/숲|soop|SOOP|에스오오피/, 'https://www.sooplive.co.kr/', 'SOOP'],
  [/핀터레스트|pinterest/, 'https://www.pinterest.com/', '핀터레스트'],
  [/(?:네이버\s*)?스포츠\s*뉴스/, 'https://sports.news.naver.com/', '네이버 스포츠'],
  [/롤\s*20|roll\s*20/, 'https://app.roll20.net/', 'Roll20']
];

const WD_ALL = [0, 1, 2, 3, 4, 5, 6];
function medicine(t) {
  if (!/약/.test(t) || !/(먹어야|챙겨|먹기|복용|알려|알림)/.test(t) || /[?？]|뭐|언제/.test(t)) return null;
  if (!/(아침\s*(저녁|점심)|아침\s*(과|이랑|랑|,)\s*(점심|저녁)|점심\s*저녁|하루\s*(두|세|2|3)\s*번)/.test(t)) return null;
  const three = /하루\s*(세|3)\s*번|점심/.test(t);
  const times = three ? (/저녁|세|3/.test(t) ? ['08:00', '13:00', '20:00'] : ['08:00', '13:00']) : ['08:00', '20:00'];
  if (/점심\s*저녁/.test(t) && !/아침/.test(t)) times.splice(0, times.length, '13:00', '20:00');
  return make('schedule', `약 먹기를 매일 ${times.join(', ')}에 넣었습니다. 시작 전에 알림이 갑니다. 시간을 바꾸려면 일정에서 지우고 다시 말씀하십시오.`, {
    schedules: times.map((start) => ({ type: 'weekly', title: '약 먹기', days: WD_ALL, start, end: '' }))
  });
}

// 부활절: 해마다 달라서 계산 (그레고리력)
function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  return new Date(y, Math.floor((h + l - 7 * m + 114) / 31) - 1, ((h + l - 7 * m + 114) % 31) + 1);
}
function easterAnswer(t) {
  if (!/부활절/.test(t) || !/(언제|며칠|몇\s*일|남았|날짜)/.test(t)) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const asked = /내년/.test(t) ? now.getFullYear() + 1 : /올해/.test(t) ? now.getFullYear() : 0;
  let d = easter(asked || now.getFullYear());
  if (!asked && d < today) d = easter(now.getFullYear() + 1);
  const left = Math.round((d - today) / 86400000);
  return make('dday', `${d.getFullYear()}년 부활절은 ${d.getMonth() + 1}월 ${d.getDate()}일(일)입니다.${left > 0 ? ` ${left}일 남았습니다.` : left === 0 ? ' 오늘입니다.' : ''}`);
}

function coldHot(t, weather) {
  const m = /^(?:아+\s*|와+\s*|으+\s*)?(?:오늘\s*)?(?:너무|진짜|완전|개|왜\s*이렇게)?\s*(춥다|추워|추운데|덥다|더워|더운데)[.!~ㅠㅜ]*$/.exec(t);
  if (!m) return null;
  if (!weather) return make('weather', '아직 날씨 정보를 받지 못했습니다. 잠시 후에 다시 말씀해 주십시오.');
  const { temp } = weather.current, { max, min, rain } = weather.today;
  const tip = /^(춥|추)/.test(m[1])
    ? (temp <= 0 ? '영하권입니다. 두꺼운 패딩에 목도리까지 챙기십시오.' : temp <= 8 ? '외투를 꼭 챙기십시오.' : temp <= 16 ? '겉옷 하나 걸치시면 좋겠습니다.' : '기온은 낮지 않습니다. 몸 상태를 살피십시오.')
    : (temp >= 30 ? '많이 덥습니다. 물을 자주 드시고 한낮 외출은 줄이십시오.' : temp >= 24 ? '얇게 입고 물을 챙기십시오.' : '기온은 높지 않습니다. 실내를 환기해 보십시오.');
  const later = /^(춥|추)/.test(m[1]) && temp - min >= 4 ? ` 늦은 시간에는 ${min}°까지 내려갑니다.` : '';
  return make('weather', `지금 ${temp}°C, 최고 ${max}° 최저 ${min}°입니다. ${tip}${later}${rain >= 50 ? ' 비 올 수 있으니 우산도 챙기십시오.' : ''}`);
}

export function quickIntent(text, ctx = {}) {
  const t = String(text || '').trim();
  if (!t || t.startsWith('/') || t.length > 70) return null;
  const has = (id) => (ctx.activeModules || []).includes(id);

  for (const [re, url, label] of SHORT_SITES) if (new RegExp(`^(?:${re.source})${SHORT_OPEN}`).test(t)) return open(url, label);
  // 아래 메뉴(패널에 펼친 카드) 닫기
  if (/^(?:(?:저|이)?\s*(?:밑|아래|하단)(?:에|의|에\s*있는)?\s*)?(?:켜진\s*|열린\s*|켜\s*둔\s*)?(?:메뉴|카드)\s*(?:들)?\s*(?:켜진\s*(?:거|것)\s*)?(?:다|전부|모두|싹)?\s*(?:닫아|꺼|치워|접어)\s*(?:줘|주라|버려)?[.!~]*$/.test(t)) {
    return make('chat', '아래에 펼친 카드를 모두 닫았습니다.', { closeCards: true });
  }
  // 지금 보고 있는 탭 닫기 ("지금 켜져 있는 탭 꺼줘") — 기능 끄기(bulk_off)로 가지 않게. 확인 버튼 뒤에 닫는다
  if (/^(?:(?:지금|현재)\s*(?:(?:켜져\s*있는|켜\s*놓은|켜\s*둔|켜진|켠|열려\s*있는|열린|열어\s*둔|보고\s*있는|보는)\s*)?|이\s*)(?:탭|창|페이지|사이트)\s*(?:좀\s*)?(?:꺼|닫아)\s*(?:줘|주라|줄래|버려)?[.!~]*$/.test(t)) {
    return make('chat', '', { actions: ['tablog:close:current'] });
  }
  // 음력 날짜 ("오늘 음력으로 뭐지")
  const lu = /^(?:(오늘|내일|모레|어제)(?:은|는)?\s*)?(?:날짜\s*)?음력(?:으로|은|이|\s*날짜(?:는|로)?)?\s*(?:(?:며칠|몇\s*일|몇\s*월\s*(?:며칠|몇\s*일)|뭐|언제|날짜)\S*(?:\s*(?:야|지|이야|일까))?|알려\s*(?:줘|주라))?\s*[?？.!~]*$/.exec(t);
  if (lu) {
    const d = new Date();
    d.setDate(d.getDate() + ({ 내일: 1, 모레: 2, 어제: -1 }[lu[1]] || 0));
    try {
      const parts = new Intl.DateTimeFormat('ko-KR-u-ca-dangi', { month: 'numeric', day: 'numeric' }).formatToParts(d);
      const mon = parts.find((x) => x.type === 'month').value, day = parts.find((x) => x.type === 'day').value;
      return make('chat', `${lu[1] || '오늘'}(양력 ${d.getMonth() + 1}월 ${d.getDate()}일)은 음력 ${/\D/.test(mon) ? '윤' : ''}${parseInt(mon, 10)}월 ${parseInt(day, 10)}일입니다.`);
    } catch { return make('chat', '이 브라우저에서는 음력을 계산하지 못합니다.'); }
  }
  // 자동 스크롤
  if (/^(?:자동\s*)?(?:스크롤|휠)\s*(?:좀\s*)?(?:멈춰|그만|꺼|중지|멈춤)\s*(?:줘)?[.!~]*$/.test(t)) return make('chat', '', { actions: ['scroll:stop'] });
  if (/^(?:(?:이\s*)?(?:사이트|페이지|화면)\s*)?(?:(?:자동\s*)?(?:휠|스크롤)\s*(?:좀\s*)?(?:자동으로\s*)?(?:내려|해|돌려|켜)|자동\s*스크롤)\s*(?:줘|주라|줄래)?[.!~]*$/.test(t)) return make('chat', '', { actions: ['scroll:start'] });
  // 소리가 크다 → 지금의 절반
  if (/^(?:아\s*)?(?:이\s*탭\s*|지금\s*)?(?:소리|볼륨|음량)(?:가|이)?\s*(?:좀\s*)?(?:너무\s*)?(?:커|크다|큰\s*(?:거|것)\s*같\S*|시끄러\S*)[.!~ㅠㅜ]*$/.test(t)) return make('volume', '', { actions: ['vol:half:0|'] });
  // 끄라고 할 때까지 집중
  if (/집중/.test(t) && /(끝(이라고?|이라|났다고)?\s*(할|말할|하기)|끄라고\s*할|끄라\s*할|내가\s*(끌|끄기)|끌\s*때\s*까지|끄기\s*전|그만\s*(이라고?\s*)?할\s*때|무기한|시간\s*제한\s*없이)/.test(t)) {
    return make('pomodoro', '', { actions: ['pomodoro:start', 'open:1', 'task:'] });
  }
  // 긴 글 새로 만들기 + 제목
  const lw = /^긴\s*글(?:\s*(?:메모|쓰기))?\s*(?:좀\s*)?(?:하나\s*)?(?:(?:켜|열어|만들어|써|새로)\s*(?:줘|주라|줄래)?[,.\s]*)?제목(?:은|을|이)?\s*(.+?)\s*(?:으로|로|이야|야)?(?:\s*(?:해\s*줘|해서|해|지어\s*줘|하고))?(?:\s*(?:하나\s*)?(?:만들어|만들|켜|열어|써|생성해)\s*(?:줘|주라|줄래)?)?[.!~]*$/.exec(t)
    || /^(?:긴\s*글(?:\s*(?:메모|쓰기))?)\s*(.+?)\s*(?:이라는|라는)\s*제목(?:으로)?\s*(?:하나\s*)?(?:만들|켜|열어|써)\S*(?:\s*줘)?[.!~]*$/.exec(t);
  if (lw) return make('memo', '', { actions: [`writing:new:${lw[1].slice(0, 80)}`] });
  // 마인드맵 새로 만들기 + 제목
  const mm = /^마인드\s*맵\s*(?:에\s*)?(.*?)\s*(?:(?:이라는|라는)\s*)?(?:제목(?:으로|의)?\s*)?(?:하나|새로|한\s*개)?\s*(?:만들|생성)(?:어\s*줘|어|래|자|어줄래|해\s*줘|해)?[.!~]*$/.exec(t);
  if (mm) return make('mindmap', '', { actions: [`mindmap:new:${mm[1].replace(/\s*(하나|새로)$/, '').replace(/^(하나|새로|새)$/, '').slice(0, 60)}`] });

  if (has('schedule')) { const m = medicine(t); if (m) return m; }
  const e = easterAnswer(t);
  if (e) return e;
  const w = coldHot(t, ctx.weather);
  if (w) return w;
  // 시세·뉴스
  const coin = /^(비트\s*코인|이더리움|리플|도지\s*코인)\s*(?:은|는)?\s*(?:지금\s*)?(?:얼마|시세|가격)\S*(?:\s*(?:야|지|알려\s*줘))?[?？.!~]*$/.exec(t);
  if (coin) return search(GOOGLE(`${coin[1]} 시세`), '구글', `${coin[1]} 시세`);
  if (/^(?:오늘\s*)?(?:의\s*)?(?:주요\s*|최신\s*)?뉴스\s*(?:(?:가\s*)?(?:뭐(?:지|야)?|알려\s*줘|보여\s*줘))[?？.!~]*$/.test(t)) return open('https://news.naver.com/', '네이버 뉴스');
  return searchIntent(t);
}
