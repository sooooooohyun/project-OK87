// AI를 부르지 않고 코드로 바로 답하는 기본 대화 (AI 사용량 줄이기)
// 여기서 못 알아들으면 null을 돌려주고, 그때만 Gemini를 부른다.
// 답의 모양은 AI 응답과 같다: { intent, reply, todos, schedules, limits, actions }
import { todayStr, addDays, formatKo, validTime, daysBetween, timeToMin } from '../modules/date-utils.js';
import { isDailySchedule, schedulesOn } from '../modules/schedule/store.js';
import { describeWeather } from '../modules/weather/codes.js';
import { normalizeSite } from '../modules/limiter/store.js';
import { fixTypos, quickIntent } from './quick-intents.js';
import { convert, CURRENCY_NAMES } from '../modules/exchange/service.js';
import { lookupWord, translate } from '../modules/dictionary/service.js';
import { addMemo } from '../modules/memo/store.js';
import { addHabit } from '../modules/habits/store.js';
import { findDateExprs, removeSpans } from './date-parse.js';
import { normWho, normKind, nameOf, nextOccurrence } from './named-dates.js';
import { holidaysOf, upcomingHolidays, nextLongBreak } from '../modules/holidays/holidays.js';

import { SLASH_COMMANDS, featureFromWord, FEATURE_WORDS } from '../config/slash-commands.js';
import { FOCUS_BLOCK_SITES, FOCUS_SITE_ALIASES, SITE_OPEN_LEAD_MIN } from '../config/defaults.js';
import { parseDuration, stripDuration, formatDuration } from '../modules/timer/duration.js';
import { TIMER_LINES } from '../config/fallback-lines.js';
import { calcFromChat, formatNumber } from '../modules/calc/evaluate.js';
import { unitFromChat } from '../modules/units/convert.js';
import { ddayLabel } from '../modules/dday/store.js';
import { parseExpense, parseAmount, loadLedgerSettings } from '../modules/ledger/store.js';
import { parseGate, kindsIn, YT_WORD, KIND_ORDER } from '../modules/limiter/yt-gate.js';
import { slotAssist } from './slot-model/slot-model.js';
import { labelOfAnswer, classifyIntent } from './intent-model/intent-model.js';

// 아무것도 안 붙여도 되는 명령어
// 내용 없이 써도 되는 명령어 (없으면 카드를 연다)
const NO_BODY = ['포모', '그만', '오늘', '날씨', '나중에', '밥', '도움', '타이머', '단어장', '디데이', '계산', '단위', '퀴즈',
  '투두', '일정', '메모', '습관', '준비물', '오늘의단어', '복습', '오답노트', '공부기록', '글자수', '출처', '요약',
  '볼륨', '음소거', '시간제한', '다크', '라이트', '자동테마', '페이지다크', '탭정리', '북마크', '세션', '다운로드', '시메지',
  '환율', '사전', '번역', '열기', '켜기', '끄기', '스크린샷', '즐찾', '색', '읽기모드', '드래그프리', '블루라이트', '형광펜', '클립보드', '리포트', '패턴',
  '마인드맵', '펜툴', '표', '그림', '긴글', '메일', '메일정리', '가계부', '읽어줘', '타로'];
// /열기 처럼 카드만 여는 명령어 → 모듈과 안내 말
const OPEN_ONLY = {
  준비물: ['packing', '준비물 체크를 열었습니다.'], 오답노트: ['wrongnote', '오답노트입니다. 틀린 문제를 적어 두면 퀴즈로 다시 풀 수 있습니다.'],
  출처: ['cite', '출처 만들기를 열었습니다. "지금 페이지로"를 누르면 바로 만들어집니다.'], 탭정리: ['tabs', '탭 정리입니다. 어떻게 정리할지 고르십시오.'],
  북마크: ['bookmarks', '북마크 정리입니다. 중복 찾기, 폴더 정리 중에 고르십시오.'], 세션: ['sessions', '지금 열린 탭을 이름 붙여 저장할 수 있습니다.'],
  다운로드: ['downloads', '"살펴보기"를 누르면 정리할 만한 파일을 찾아 드립니다.'], 환율: ['exchange', '환율 계산기를 열었습니다.'],
  사전: ['dictionary', '찾을 단어를 넣으십시오.'], 번역: ['dictionary', '번역할 문장을 넣으십시오.'],
  투두: ['todo', '할 일 카드를 열었습니다.'], 일정: ['schedule', '일정 카드를 열었습니다.'], 메모: ['memo', '메모 카드를 열었습니다.'],
  습관: ['habits', '습관 체크를 열었습니다.'], 시간제한: ['limiter', '사이트 시간 제한입니다. "/시간제한 유튜브 30분"처럼 쓰셔도 됩니다.']
};
const featureName = (id) => FEATURE_WORDS[id]?.[0] || id;

// ---- 즐겨찾기 (기능 판의 별 탭) : AI 없이 넣고 빼기 ----
// "메모 즐찾 추가", "타이머랑 계산기 즐겨찾기에 넣어 줘", "메모 즐찾 빼", "/즐찾 메모", "/즐찾" (목록)
const FAV_WORD = /즐찾|즐겨\s*찾기|별표/;
const FAV_OFF = /(빼|삭제|지워|지우|해제|취소|제거|없애)/;
const FAV_LIST = /^(목록|리스트|보여\s*줘|보기|뭐|뭐야|뭐\s*있어)?\??$/;
const FAV_EXTRA = { summary: ['요약', '페이지요약', 'summary'] };
function favFeatures(body) {
  const words = { ...FEATURE_WORDS, ...FAV_EXTRA };
  const found = [];
  const rest = body.replace(FAV_WORD, ' ').replace(/[,，·/]|그리고|이랑|랑|하고|및/g, ' ');
  const toks = rest.split(/\s+/).filter(Boolean);
  const cands = [...toks, ...toks.slice(1).map((x, i) => toks[i] + x)]; // "할 일"처럼 띄어 쓴 이름도
  for (let tok of cands) {
    tok = tok.replace(/(을|를|은|는|이|가|도|좀|에서|에|으로|로|해줘|해\s*줘|해둬|해놔|하기|해)$/, '').replace(/(을|를|은|는|도|에)$/, '').toLowerCase();
    for (const [id, ws] of Object.entries(words)) {
      if (ws.some((w) => w.replace(/\s+/g, '').toLowerCase() === tok) && !found.includes(id)) found.push(id);
    }
  }
  return found;
}
function favIntent(body, { slash = false } = {}) {
  const b = body.trim();
  if (slash && FAV_LIST.test(b)) return answer('chat', '', { actions: ['set:fav:list'] });
  const ids = favFeatures(b);
  if (!ids.length) {
    if (!slash && !/즐찾/.test(b)) return null; // "즐겨찾기 정리" 같은 건 브라우저 북마크 쪽으로
    if (!slash && /^(즐찾|즐찾\s*(목록|보여\s*줘|뭐\s*있어)\??)$/.test(b)) return answer('chat', '', { actions: ['set:fav:list'] });
    return slash ? answer('chat', '어떤 기능인지 몰라요. 예: /즐찾 메모, /즐찾 빼기 타이머') : null;
  }
  const mode = FAV_OFF.test(b) ? 'off' : 'on';
  return answer('chat', '', { actions: [`set:fav:${ids.join(',')}:${mode}`] });
}

// 시간 범위를 나타내는 말 ("9시~4시40분", "9시부터 4시까지", "9시-11시")
const RANGE = /~|∼|-|부터|에서/;
// 끝 시간 뒤에 붙는 꼬리말 ("나옴", "끝" 등)은 제목에서 뺀다
const END_TAIL = /\s*(나옴|나와|끝남|끝나|끝|마침|하원|하교|퇴근|종료|까지)\s*$/;

// "/일정" 내용 → { items: [{ date, endDate, time, end, title }], unsure }
// "내일 9시 학원~4시40분 나옴" → 내일 09:00~16:40 학원
// "오후 5시 치과 내일 4시 상담" → 오늘 17:00 치과, 내일 16:00 상담
// "일주일 후 수요일부터 그 다음주 토요일까지 일본여행" → 여러 날 종일 일정 1개
// 날짜를 안 쓴 조각은 앞 조각의 날짜를 이어받는다. unsure: 코드가 확신하지 못함 (AI에게 넘길지 판단)
const TIME_RE = /(?:(?:오전|오후|아침|저녁|밤|새벽)\s*)?\d{1,2}\s*(?:시(?!간)\s*(?:\d{1,2}\s*분|반)?|:\d{2})/g;
const DATEISH = /요일|주말|\d+\s*(?:일|월|주)|다음\s*주|이번\s*주|후에|뒤에/;

// 시간이 나올 때마다 새 조각으로 나눈다: "1시 점심 3시 회의" → ["1시 점심", "3시 회의"]
// 앞 조각에 이미 시간이 있고, 두 시간 사이에 "~", "부터" 같은 범위 말이 없을 때만 나눈다.
// 시간 바로 앞에 날짜가 붙어 있으면("내일 4시") 날짜부터 새 조각이다.
function splitByTime(text) {
  const re = new RegExp(TIME_RE.source, 'g');
  const dates = findDateExprs(text);
  const starts = [0];
  let seenTime = false;
  let lastEnd = 0;
  let m;
  while ((m = re.exec(text))) {
    const between = text.slice(lastEnd, m.index);
    if (seenTime && !RANGE.test(between)) {
      let at = m.index;
      const d = dates.find((x) => x.index >= lastEnd && !text.slice(x.index + x.length, m.index).trim());
      if (d) at = d.index;
      if (at > starts[starts.length - 1]) starts.push(at);
    }
    seenTime = true;
    lastEnd = m.index + m[0].length;
  }
  return starts.map((st, i) => text.slice(st, starts[i + 1] ?? text.length));
}

function titleOf(text) {
  return text.replace(/~|∼|부터|에서|(?<=\s)-(?=\s)/g, ' ').replace(END_TAIL, '')
    .replace(/(?<=^|\s)(에는|에|쯤|까지|그|그리고)(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
}
function stripAll(piece) {
  return titleOf(removeSpans(piece, findDateExprs(piece)).replace(TIME_RE, ' '));
}

// 한 줄을 일정 조각으로 나눈다
function splitPieces(text) {
  // 1) 날짜와 날짜 사이에 내용이 있고 "부터/~" 같은 범위 말이 없으면 나눈다 ("내일 치과 모레 상담")
  const cut = [0];
  const ds = findDateExprs(text);
  for (let i = 1; i < ds.length; i++) {
    const between = text.slice(ds[i - 1].index + ds[i - 1].length, ds[i].index);
    if (!RANGE.test(between) && titleOf(between.replace(TIME_RE, ' '))) cut.push(ds[i].index);
  }
  let pieces = cut.map((c, i) => text.slice(c, cut[i + 1] ?? text.length));
  // 2) 시간마다 나눈다 ("1시 점심 3시 회의")
  pieces = pieces.flatMap(splitByTime);
  // 3) 날짜만 덩그러니 남은 조각은 다음 조각 앞에 붙인다 ("…회의 토요일" + "2시 운동")
  const out = [];
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i].trim();
    if (!p) continue;
    if (!stripAll(p) && i + 1 < pieces.length && !new RegExp(TIME_RE.source).test(p)) { pieces[i + 1] = p + ' ' + pieces[i + 1]; continue; }
    out.push(p);
  }
  return out;
}

function parseDatedItems(body) {
  const items = [];
  let unsure = false;
  let lastDate = todayStr();
  let first = true;
  for (const piece of body.split(/[,\n]/).flatMap(splitPieces)) {
    const ds = findDateExprs(piece, todayStr(), first ? null : lastDate);
    first = false;
    let date = lastDate;
    let endDate = '';
    let used = [];
    if (ds.length >= 2 && RANGE.test(piece.slice(ds[0].index + ds[0].length, ds[1].index))) {
      date = ds[0].date; endDate = ds[1].date; used = ds.slice(0, 2);
      if (endDate <= date) { endDate = ''; unsure = true; }
      if (ds.length > 2) unsure = true;
    } else if (ds.length) {
      date = ds[0].date; used = [ds[0]];
      if (ds.length > 1) unsure = true;
    }
    lastDate = date;
    const rest0 = removeSpans(piece, used);
    const t1 = findTime(rest0);
    let end = '';
    let rest = t1.rest;
    if (t1.time && RANGE.test(rest)) {
      const t2 = findTime(rest);
      if (t2.time) {
        end = t2.time;
        // 끝이 시작보다 이르면 오후로 본다 ("9시~4시40분" → 16:40)
        if (timeToMin(end) <= timeToMin(t1.time) && timeToMin(end) < 12 * 60) {
          end = `${String(Number(end.slice(0, 2)) + 12).padStart(2, '0')}${end.slice(2)}`;
        }
        if (timeToMin(end) <= timeToMin(t1.time)) end = '';
        rest = t2.rest;
      }
    }
    let title = titleOf(rest);
    if (DATEISH.test(title)) unsure = true; // 못 읽은 날짜 표현이 남음
    if (!title) title = piece.trim(); // 제목을 못 찾으면 쓴 그대로
    items.push({ date, endDate, time: t1.time, end, title });
  }
  return { items, unsure };
}

// 여행·시험·면접 같은 말이 있으면 준비물 목록을 만들어 줄지 묻는다
const PACK_WORDS = [
  [/여행|캠핑|출장|휴가|엠티|MT|수학여행|여름\s*캠프|해외/i, 'travel'],
  [/시험|수능|토익|토플|모의고사|자격증/, 'exam'],
  [/면접/, 'interview']
];
function packingChoice(item) {
  const hit = PACK_WORDS.find(([re]) => re.test(item.title));
  if (!hit) return null;
  const tpl = hit[1];
  const place = tpl === 'travel' ? item.title.replace(/\s*(여행|캠핑|출장|휴가|엠티|MT).*$/i, '').trim().slice(0, 30) : '';
  return { tpl, place };
}

// 모르는 명령어일 때 비슷한 명령어 3개까지 (포함 관계 → 글자 거리 순)
function nearCommands(word) {
  const w = String(word || '').toLowerCase();
  const dist = (a, b) => {
    const d = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      let prev = d[0]; d[0] = i;
      for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; }
    }
    return d[b.length];
  };
  return SLASH_COMMANDS.map((c) => {
    const score = Math.min(...c.names.map((n) => (n.includes(w) || w.includes(n) ? 0 : dist(w, n.toLowerCase()))));
    return { name: c.names[0], score };
  }).filter((x) => x.score <= Math.max(1, Math.floor(w.length / 2))).sort((a, b) => a.score - b.score).slice(0, 3).map((x) => x.name);
}

async function slashCommand(t, ctx) {
  const m = /^\/(\S+)\s*([\s\S]*)$/.exec(t);
  if (!m) return null;
  const cmd = SLASH_COMMANDS.find((c) => c.names.includes(m[1].toLowerCase()));
  const body = m[2].trim();
  if (!cmd) {
    // 짧게 한마디 + 비슷한 명령어 칩 + "명령어 참조 ›" (누르면 패널에서 명령어 목록이 옆으로 밀려 들어옴)
    const near = nearCommands(m[1]).slice(0, 2);
    return answer('chat', '모르는 명령어입니다.', {
      choices: [...near.map((n) => ({ label: '/' + n, action: `panel:fill:${n}` })), { label: '명령어 참조 ›', action: 'panel:cmdref' }]
    });
  }
  const id = cmd.names[0];
  if (!NO_BODY.includes(id) && !body) return answer('chat', `이렇게 쓰십시오: ${cmd.hint}`);
  if (!body && OPEN_ONLY[id]) return answer(OPEN_ONLY[id][0], OPEN_ONLY[id][1]);
  if (id === '다크') return answer('chat', '', { actions: ['theme:dark'] });
  if (id === '라이트') return answer('chat', '', { actions: ['theme:light'] });
  if (id === '자동테마') return answer('chat', '', { actions: ['theme:auto'] });
  if (id === '페이지다크') {
    const off = /(끄|꺼|해제|원래|풀)/.test(body);
    return answer('chat', '', { actions: [/(전부|모든|전체|다)/.test(body) ? `pagedark:all:${off ? 'off' : 'on'}` : `pagedark:site:${off ? 'off' : 'on'}`] });
  }
  if (id === '볼륨') {
    if (!body) return answer('volume', '탭 볼륨 카드를 열었습니다. 막대를 밀어서 세세하게 맞추십시오.');
    const d = /^([+-])\s*(\d{1,3})\s*%?$/.exec(body);
    if (d) return answer('volume', '', { actions: [`vol:delta:${d[1] === '-' ? -Number(d[2]) : Number(d[2])}|`] });
    if (/^\d{1,3}\s*%?$/.test(body)) return answer('volume', '', { actions: [`vol:set:${parseInt(body, 10)}|`] });
    return volumeIntent(`볼륨 ${body}`) || answer('volume', '이렇게 쓰십시오: /볼륨 30, /볼륨 +10, /볼륨 원래대로');
  }
  if (id === '음소거') return answer('volume', '', { actions: [/(풀|해제|끄|꺼|취소)/.test(body) ? 'vol:unmute:0|' : 'vol:mute:0|'] });
  if (id === '요약') return answer('chat', '', { panel: 'summarize' });
  if (id === '오늘의단어') return answer('vocab', '', { actions: ['vocab:today'] });
  if (id === '복습') return answer('vocab', '', { actions: ['vocab:review'] });
  if (id === '공부기록') return answer('studylog', '', { actions: ['study:report'] });
  if (id === '글자수') {
    if (!body) return answer('charcount', '글자 수 세기를 열었습니다. 글을 붙여 넣거나 "/글자수 내용"처럼 쓰십시오.');
    const all = [...body].length;
    const noSpace = [...body.replace(/\s/g, '')].length;
    const words = body.trim().split(/\s+/).filter(Boolean).length;
    const bytes = new TextEncoder().encode(body).length;
    return answer('charcount', `공백 포함 ${all}자 · 공백 빼고 ${noSpace}자 · 단어 ${words}개 · ${bytes}바이트`);
  }
  if (id === '시간제한') {
    const r = await localAnswer(`${body} 제한`, { ...ctx, activeModules: ['limiter'] });
    return r || answer('limiter', '이렇게 쓰십시오: /시간제한 유튜브 30분');
  }
  if (id === '다운로드' && body) {
    const r = downloadIntent(body, { slash: true });
    if (r) return r;
  }
  if (id === '탭정리' || id === '북마크' || id === '세션' || id === '다운로드' || id === '준비물' || id === '오답노트' || id === '출처') {
    return answer(OPEN_ONLY[id][0], OPEN_ONLY[id][1]);
  }
  if (id === '시메지') {
    const show = /(켜|보이|나와|불러|다시)/.test(body);
    const hide = /(숨|끄|꺼|치워|없애|가)/.test(body);
    if (!show && !hide) return answer('chat', '이렇게 쓰십시오: /시메지 숨기기, /시메지 보이기');
    return answer('chat', '', { actions: [`set:shimeji:${show && !hide ? 'on' : 'off'}`] });
  }
  if (id === '메일') return answer('mail', '메일 카드를 열었습니다.');
  if (id === '메일정리') return answer('mail', '받은편지함을 확인하겠습니다.', { actions: ['mail:sort'] });
  if (id === '즐찾') return favIntent(body, { slash: true });
  if (id === '색') return colorAnswer();
  if (id === '읽기모드') return answer('chat', '', { actions: ['reader:toggle'] });
  if (id === '읽어줘') return answer('chat', '', { actions: [/(그만|멈|끄|꺼|stop)/i.test(body) ? 'tts:stop' : 'tts:start'] });
  if (id === '타로') {
    if (!body) return answer('tarot', '타로입니다. 카드를 섞어 뽑으십시오.');
    return answer('tarot', '카드를 섞었습니다. 세 장을 차례로 뒤집으십시오.', { actions: [`tarot:ask:${body.slice(0, 80)}`] });
  }
  if (id === '블루라이트') return answer('chat', '', { actions: [blueFromText(body, { slash: true })] });
  if (id === '드래그프리') return answer('chat', '', { actions: [`dragfree:site:${/(끄|꺼|해제|원래|되돌|그만)/.test(body) ? 'off' : body ? 'on' : 'toggle'}`] });
  if (id === '형광펜') return /(모아|모으|메모|합쳐)/.test(body) ? answer('highlights', '', { actions: ['hl:memo'] }) : answer('highlights', '칠한 문장 모음입니다.');
  if (id === '클립보드') return answer('clipboard', '최근에 복사한 글입니다. 누르면 다시 복사됩니다.');
  if (id === '리포트') return answer('report', '', { actions: ['report:today'] });
  if (id === '패턴') return answer('report', '', { actions: ['pattern:line'] });
  if (id === '열기' || id === '켜기' || id === '끄기') {
    const f = featureFromWord(body);
    if (!f) return answer('chat', `어떤 기능인지 몰라요. 예: ${cmd.hint}\n기능: ${Object.values(FEATURE_WORDS).map((w) => w[0]).join(', ')}`);
    if (id === '열기') return answer(f, `${featureName(f)} 카드를 열었습니다.`);
    return answer('chat', '', { actions: [`set:pin:${f}:${id === '켜기' ? 'on' : 'off'}`] });
  }
  if (id === '도움') {
    const groups = [...new Set(SLASH_COMMANDS.map((c) => c.g))];
    return answer('chat', '명령어 목록입니다. (영어 이름도 됩니다)\n' + groups.map((g) => `[${g}] ` + SLASH_COMMANDS.filter((c) => c.g === g).map((c) => '/' + c.names[0]).join(' ')).join('\n'));
  }
  if (id === '투두') {
    const items = body.split(/[,\n]/).map((x) => x.trim()).filter(Boolean).slice(0, 10);
    return answer('todo', `할 일 ${items.length}개 기록했습니다. 잘못 들어갔으면 ✕로 지우십시오.`, {
      todos: items.map((text) => ({ date: todayStr(), time: '', text }))
    });
  }
  if (id === '일정') {
    // 반복 일정(매주, 2주마다 등)은 AI가 고정 일정으로 넣는다. 키가 없으면 직접 추가를 안내
    if (/매주|마다|격주|매일|평일마다/.test(body)) {
      if (ctx.hasKey) return null;
      return answer('schedule', '반복 일정은 일정 카드의 "직접 추가"에서 요일을 골라 넣으십시오. (키를 넣으면 대화로도 됩니다)');
    }
    const { items, unsure } = parseDatedItems(body);
    if (!items.length) return answer('chat', `이렇게 쓰십시오: ${cmd.hint}`);
    // 코드가 확신하지 못하면 키가 있을 때 AI에게 넘긴다 (키가 없으면 읽은 대로 넣는다)
    if (unsure && ctx.hasKey) return null;
    const multi = items.filter((s) => s.endDate);
    const single = items.filter((s) => !s.endDate);
    const lines = items.map((s) => s.endDate
      ? `· ${dayLabel(s.date)} ~ ${dayLabel(s.endDate)} ${s.time ? s.time + ' ' : '종일 '}${s.title}`
      : `· ${dayLabel(s.date)} ${s.time || '시간 없음'}${s.end ? '~' + s.end : ''} ${s.title}`).join('\n');
    // 준비물 물어보기 (첫 번째로 해당하는 일정 하나만)
    const choices = [];
    let ask = '';
    for (const s of items) {
      const p = packingChoice(s);
      if (!p) continue;
      ask = `\n\n"${s.title}" 준비물 목록을 만드시겠습니까?`;
      choices.push({ label: '응, 만들어 줘', action: `pack:${p.tpl}|${s.date}|${p.place}` }, { label: '괜찮아', action: 'none' });
      break;
    }
    return answer(multi.length ? 'schedule' : 'todo', `일정 ${items.length}개 기록했습니다. 잘못 들어갔으면 ✕로 지우십시오.\n${lines}${ask}`, {
      // 하루짜리는 그날 할 일(시간 포함)로, 여러 날짜는 일정(기간)으로
      todos: single.slice(0, 10).map((s) => ({ date: s.date, time: s.time, text: s.end ? `${s.title} (~${s.end})` : s.title })),
      schedules: multi.slice(0, 10).map((s) => ({ title: s.title, type: 'date', date: s.date, endDate: s.endDate, start: s.time, end: s.end })),
      choices
    });
  }
  if (id === '펜툴') return answer('chat', '', { actions: ['pen:open'] });
  if (id === '스크린샷') return answer('memo', '', { actions: ['memo:shot'] });
  if (id === '표') return answer('memo', '', { actions: ['table:pick'] });
  if (id === '그림') return answer('memo', '그림을 메모 카드에 끌어다 놓거나, 웹페이지 그림을 우클릭 → "Ok87 그림 저장"을 누르십시오. 받을 때 JPG·PNG로 바꿀 수 있습니다.');
  if (id === '긴글') return body ? answer('memo', '', { actions: [`writing:new:${body.slice(0, 120)}`] }) : answer('memo', '긴 글 목록입니다. 새 글을 만들면 넓은 새 탭에서 열립니다.', { actions: ['writing:list'] });
  if (id === '마인드맵') return body ? answer('mindmap', '', { actions: [`mindmap:new:${body.slice(0, 60)}`] }) : answer('mindmap', '마인드맵 목록입니다. 주제를 적으면 넓은 새 탭에서 열립니다.');
  if (id === '메모') {
    await addMemo({ text: body });
    return answer('memo', '메모에 기록했습니다.');
  }
  if (id === '습관') {
    const h = await addHabit(body);
    return answer('habits', h ? `습관에 "${h.text}" 기록했습니다.` : '이미 있는 습관이거나 더 넣을 수 없습니다.');
  }
  if (id === '포모') return pomodoroAnswer(body);
  if (id === '타이머') return timerAnswer(body, true);
  if (id === '계산') {
    if (!body) return answer('calc', '계산기를 열었습니다. "/계산 3*12+5"처럼 쓰셔도 됩니다.');
    const c = calcFromChat(body);
    return c ? calcReply(c) : answer('calc', '식을 못 읽었어요. 예: /계산 (3+4)*2');
  }
  if (id === '단위') {
    if (!body) return answer('units', '단위 변환을 열었습니다. "5마일 몇 km"처럼 말씀하셔도 됩니다.');
    const u = unitFromChat(body);
    return u ? unitReply(u) : answer('units', '못 읽었어요. 예: /단위 5마일 km');
  }
  if (id === '단어장') {
    if (!body) return answer('vocab', '', { actions: ['vocab:today'] });
    const [w, ...ko] = body.split(/\s+/);
    return answer('vocab', '', { actions: [`vocab:add:${w}|${ko.join(' ')}`] });
  }
  if (id === '디데이') return ddayAnswer(body);
  if (id === '가계부') {
    // /가계부 → 이번 달 합계, /가계부 점심 9000 → 바로 기록 (물어보지 않음)
    if (!body) return answer('ledger', '', { actions: ['ledger:month'] });
    const ex = parseExpense(body) || (() => { const m = /^(.*?)\s*([\d,.]+\s*[만천]?\s*(?:\d+\s*천)?)\s*원?$/.exec(body); const a = m && parseAmount(m[2]); return a > 0 ? { text: m[1].trim() || '지출', amount: a } : null; })();
    return ex ? answer('ledger', '', { actions: [`ledger:add:${ex.amount}|${ex.text}`] }) : answer('ledger', '금액을 못 읽었습니다. 예: /가계부 점심 9000');
  }
  if (id === '퀴즈') return quizAnswer(body);
  if (id === '그만') return answer('pomodoro', '포모도로를 정지했습니다. …수고하셨습니다.', { actions: ['pomodoro:stop'] });
  if (id === '나중에') return answer('readlater', '', { actions: ['readlater:current'] });
  if (id === '밥') return answer('chat', '', { actions: ['pet:feed'] });
  if (id === '오늘') {
    const date = /내일/.test(body) ? addDays(todayStr(), 1) : /모레/.test(body) ? addDays(todayStr(), 2) : todayStr();
    const list = (ctx.todos || []).filter((x) => x.date === date && !x.done)
      .sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));
    const day = dayLabel(date);
    if (!list.length) return answer('todo', `${josa(day, '은', '는')} 남은 할 일이 없습니다.`);
    return answer('todo', `${day} 남은 할 일 ${list.length}개입니다.\n` + list.map((x) => `· ${x.time ? x.time + ' ' : ''}${x.text}`).join('\n'));
  }
  if (id === '날씨') {
    const w = ctx.weather;
    if (!w) return answer('weather', '아직 날씨 정보를 수신하지 못했습니다. 잠시 후에 다시 하십시오.');
    const d = describeWeather(w.current.code);
    return answer('weather', `지금 ${josa(w.city, '은', '는')} ${w.current.temp}°C, ${d.text}입니다. 최고 ${w.today.max}°, 최저 ${w.today.min}°${w.today.rain !== null ? `, 비 올 확률 ${w.today.rain}%` : ''}.`);
  }
  if (id === '환율') {
    const r = await localAnswer(`${body} 환율`, { ...ctx, activeModules: ['exchange'] });
    return r || answer('exchange', '이렇게 쓰십시오: /환율 100달러, /환율 5만원 엔화로');
  }
  if (id === '사전') {
    const r = await lookupWord(body);
    if (!r.ok) return answer('dictionary', r.reason);
    return answer('dictionary', `${r.word} ${r.phonetic}\n${r.meanings.map((x) => `· (${x.part}) ${x.def}`).join('\n')}${r.ko ? `\n→ ${r.ko}` : ''}`);
  }
  if (id === '번역') {
    const r = await translate(body);
    return answer('dictionary', r.ok ? `번역: ${r.text}` : r.reason);
  }
  return answer('chat', '알 수 없는 명령어입니다.');
}

// 색 추출: 패널 쪽에서 스포이드를 연다 (안 열리면 카드의 스포이드 버튼)
const colorAnswer = () => answer('color', '화면에서 색을 찍으면 HEX가 바로 복사됩니다.', { actions: ['color:pick'] });

// 판에 없는 기능(비서가 꺼내 주는 것)을 부르는 말. config/features.js 의 ASSISTANT_ONLY 와 짝
function pageToolIntent(t) {
  if (t.length > 30) return null;
  if (/(색|컬러)\s*(추출|뽑|따|찍|코드)|스포이드|hex\s*(값|코드)/i.test(t)) return colorAnswer();
  if (/읽기\s*모드|본문만|광고\s*없이\s*읽/.test(t)) return answer('chat', '', { actions: ['reader:toggle'] });
  // 읽어 주기 끄기: "읽어주는 거 그만", "읽어주기 꺼"
  if (/읽어\s*주(는|기)\s*(거|것)?\s*(좀\s*)?(그만|꺼|끄|멈|중지|stop)/i.test(t)) return answer('chat', '', { actions: ['tts:stop'] });
  // 펜툴: "펜툴 열어 줘", "따라 그리기 할래", "그림 그릴래"
  if (/펜\s*툴|pen\s*tool|따라\s*그리|그림\s*(좀\s*)?(그릴래|그리자|그릴게|그려\s*볼래)/i.test(t)) return answer('chat', '', { actions: ['pen:open'] });
  // 페이지 위 캐릭터(시메지): "캐릭터 숨겨 줘", "시메지 다시 나와", "돌아다니는 애 치워"
  if (/시메지|캐릭터|돌아다니는\s*(애|거|로봇|캐릭터)|ok87/i.test(t) && !/(호감|레벨|이름|말투|성격|귀엽|예뻐|이뻐)/.test(t)) {
    const hide = /(숨|꺼(?!내)|끄|치워|없애|안\s*보이|사라|들어가|저리)/.test(t);
    const show = /(켜|보이게|보여|나와|불러|다시|꺼내|돌아와)/.test(t);
    if (hide || show) return answer('chat', '', { actions: [`set:shimeji:${hide ? 'off' : 'on'}`] });
  }
  // 읽어 주기: "이 페이지 읽어 줘", "소리 내서 읽어", "읽어 주는 거 그만"
  if (/(소리\s*(내|나게)[가-힣]*\s*읽|(페이지|글|이거|기사|본문)\s*(좀\s*)?읽어\s*(줘|주|봐)|낭독)/.test(t)) {
    return answer('chat', '', { actions: [/(그만|멈춰|멈추|꺼|끄)/.test(t) ? 'tts:stop' : 'tts:start'] });
  }
  if (/^(그만\s*읽|읽기\s*그만|읽는\s*거\s*(그만|멈))/.test(t)) return answer('chat', '', { actions: ['tts:stop'] });
  if (/타로|오늘의\s*카드/.test(t)) return answer('tarot', '타로입니다. 카드를 섞어 뽑으십시오.');
  // 드래그 프리: "드래그 풀어 줘", "복사 막힌 거 풀어", "우클릭 되게 해 줘", "드래그 프리 꺼"
  if (/드래그\s*프리|(드래그|복사|우클릭|오른쪽\s*클릭|긁기)\s*(이|가|도|좀)?\s*(막|안\s*돼|안\s*되|안돼|안되|풀|되게|허용|금지)/.test(t)) {
    const off = /(끄|꺼|해제|원래|되돌|그만)/.test(t) && !/막/.test(t);
    return answer('chat', '', { actions: [`dragfree:site:${off ? 'off' : 'on'}`] });
  }
  if (/형광펜|하이라이트/.test(t)) {
    if (/(모아|모으|메모|합쳐|정리)/.test(t)) return answer('highlights', '', { actions: ['hl:memo'] });
    return answer('highlights', '칠한 문장 모음입니다. 페이지에서 글을 고르고 동그라미 버튼의 형광펜으로 칠합니다.');
  }
  if (/^긴\s*글(\s*쓰기)?\s*(열어|보여|쓸래|쓰자|목록|할래)?\s*(줘|줄래)?\s*$|긴\s*글\s*(쓰기\s*)?(열어|목록)/.test(t)) return answer('memo', '긴 글 목록입니다. 새 글을 만들면 넓은 새 탭에서 열립니다.', { actions: ['writing:list'] });
  if (/클립보드|복사\s*(기록|한\s*(거|것|글))|(아까|방금|최근에?)\s*복사/.test(t)) return answer('clipboard', '최근에 복사한 글입니다. 누르면 다시 복사됩니다.');
  if (/(내|나의?)\s*(사용\s*)?패턴|사용\s*패턴|(나|내가)\s*(보통|주로)\s*언제/.test(t)) return answer('report', '', { actions: ['pattern:line'] });
  if (/오늘의?\s*리포트|오늘\s*(하루\s*)?(어땠|어떻게\s*보냈|뭐\s*했|정리해)|하루\s*(리포트|돌아보|정리)/.test(t)) return answer('report', '', { actions: ['report:today'] });
  return null;
}

// ── 다운로드 지우기: "아까 다운로드한 거 지워 줘", "방금 받은 pdf 삭제", "어제 다운받은 사진 다 지워" ──
// 말만 읽어서 { time, types, name, all, dup, big, mode } 조건을 만든다. 실제로 찾는 건 background/download-actions.js,
// 지우는 건 다운로드 카드에서 사용자가 확인한 뒤에만 한다.
const DL_WORD = /다운\s*로드|다운\s*(?:받|한|했|된|해)|다운(?=\s|$|거|건|것|파일)|내려\s*받|download/i;
const DL_GOT = /받(?:은|았던|아\s*(?:둔|놓은|논|놨던)|았|던)|(?:^|\s)깐|깔았던/; // "받은 거" (다운이라는 말 없이)
const DL_DEL = /지워|지우|지운|삭제|없애|날려|날리|버려|버리|치워|제거|휴지통|del/i;
const DL_OTHER = /메일|편지|문자|메시지|메세지|카톡|톡|선물|전화|택배|돈|용돈|월급|상장|복사|캡처|캡쳐|스크린\s*샷|메모|할\s*일|일정|숙제|댓글|알림/;
const DL_ASK = /(받는|지우는|하는)\s*(법|방법)|어떻게|왜|속도|느려|언제|끝나|다\s*됐|얼마나|안\s*(돼|되|됨)|오류|에러|가능해|되나\?/;
const DL_TYPES = [
  ['pdf', /pdf|피디에프/i, 'PDF'],
  ['image', /사진|이미지|그림|짤|png|jpe?g|gif|webp|heic/i, '사진'],
  ['video', /동영상|영상|비디오|mp4|mov|mkv|avi/i, '영상'],
  ['audio', /음악|노래|음원|mp3|wav|m4a|flac/i, '음악'],
  ['zip', /압축|zip|rar|7z|알집/i, '압축 파일'],
  ['installer', /설치\s*파일|설치\s*프로그램|인스톨|exe|msi|dmg|pkg|setup/i, '설치 파일'],
  ['hwp', /한글\s*파일|한글\s*문서|hwpx?/i, '한글 파일'],
  ['word', /워드|docx?\b/i, '워드 파일'],
  ['excel', /엑셀|xlsx?|csv/i, '엑셀 파일'],
  ['ppt', /pptx?|피피티|파워\s*포인트|발표\s*자료/i, 'PPT'],
  ['doc', /문서/, '문서']
];
// [말, 조건 값, 카드 제목에 쓰는 말]
const DL_TIMES = [
  [/(\d{1,3})\s*분\s*(전|안에|동안)/, (m) => `min:${m[1]}`, (m) => `${m[1]}분 전에`],
  [/(\d{1,2})\s*시간\s*(전|안에|동안)/, (m) => `min:${Number(m[1]) * 60}`, (m) => `${m[1]}시간 전에`],
  [/마지막|제일\s*최근|가장\s*최근|젤\s*최근|최신|맨\s*(마지막|나중)/, () => 'last', () => '마지막으로'],
  [/방금|금방|지금\s*막|막\s*(받|다운)|바로\s*전|아까\s*막/, () => 'now', () => '방금'],
  [/아까|좀\s*전|조금\s*전|쫌\s*전|얼마\s*전/, () => 'earlier', () => '아까'],
  [/그제|그저께/, () => 'day2', () => '그저께'],
  [/어제|어저께/, () => 'yesterday', () => '어제'],
  [/오늘|금일/, () => 'today', () => '오늘'],
  [/이번\s*주|일주일|요\s*며칠|며칠\s*(새|사이|동안)/, () => 'week', () => '이번 주에'],
  [/최근|요즘|요새/, () => 'recent', () => '최근에']
];
// 이름 찾기에서 빼는 말 (남는 말이 파일 이름 조각)
const DL_STOP = new Set(['거', '것', '건', '걸', '파일', '폴더', '좀', '줘', '주라', '줄래', '해', '해줘', '하기', '그', '이', '저', '그거', '이거', '저거',
  '나', '내', '내가', '제가', '전에', '전', '에', '에서', '안에', '있는', '있던', '된', '한', '했던', '하던', '다', '전부', '모두', '싹', '싹다', '몽땅', '전체', '죄다',
  '목록', '기록', '파일은', '두고', '남기고', '그냥', '빨리', '얼른', '제발', '부탁해', '주세요', '줘요', '요', '것들', '애들', '중복', '중복된', '똑같은', '같은',
  '큰', '용량', '무거운', '받은', '받았던', '받아둔', '받아놓은', '받던', '저번에', '컴퓨터', '컴', 'pc', '크롬', '여기', '거기', '그대로']);
export function downloadIntent(text, { slash = false } = {}) {
  const t = String(text || '').trim();
  if (!t || t.length > 60) return null;
  if (!DL_DEL.test(t) || DL_ASK.test(t)) return null;
  const typeHits = DL_TYPES.filter(([, re]) => re.test(t));
  const timeHit = DL_TIMES.find(([re]) => re.test(t));
  // "다운로드/다운받은"이 있거나, "받은 거" + (시간·종류·파일 말)이 있고 메일·문자 같은 다른 대상이 없을 때만
  const dlSaid = slash || DL_WORD.test(t);
  if (!dlSaid && !(DL_GOT.test(t) && (timeHit || typeHits.length || /파일/.test(t)) && !DL_OTHER.test(t))) return null;
  if (dlSaid && DL_OTHER.test(t.replace(DL_WORD, ' ')) && !typeHits.length && !/파일/.test(t)) return null;
  const q = { time: '', types: typeHits.map((x) => x[0]), name: '', all: false, dup: false, big: false, mode: 'file' };
  let rest = t;
  const tm = timeHit && timeHit[0].exec(t);
  if (tm) { q.time = timeHit[1](tm); rest = rest.replace(tm[0], ' '); }
  for (const [, re] of typeHits) rest = rest.replace(new RegExp(re.source, 'gi'), ' ');
  if (/중복|또\s*받|두\s*번\s*받|똑같은|같은\s*(거|파일)|\(\d\)/.test(t)) q.dup = true;
  if (/큰\s*(파일|거|것)|용량\s*(큰|많이|차지)|무거운/.test(t)) q.big = true;
  if (/기록\s*만|목록\s*(에서\s*)?만|기록에서만|파일은\s*(두고|남기|놔|그대로)/.test(t)) q.mode = 'record';
  rest = rest.replace(/다운\s*로드|다운|내려\s*받\S*|download/gi, ' ').replace(new RegExp(`\\S*(${DL_DEL.source})\\S*`, 'gi'), ' ');
  // "다 지워", "전부", "사진들", "파일들"
  q.all = /(^|\s)(다|전부|모두|싹|싹다|몽땅|전체|죄다)(\s|$)/.test(rest) || /[가-힣a-z]들(\s|$|을|도|은|좀)/i.test(t);
  const toks = rest.replace(/[.,!?~'"“”()[\]]/g, ' ').split(/\s+/).filter(Boolean)
    .map((w) => w.replace(/(받|한|했|된|하던|했던|받았던|받아\s*둔|받아\s*놓은)(은|던)?(거|건|것|걸)?$/, '').replace(/(들)?(을|를|은|는|이|가|도|만|에서|에|으로|로|좀|거|건|걸)$/, '').replace(/들$/, ''))
    .filter((w) => w.length >= 2 && !DL_STOP.has(w.toLowerCase()) && !/^(중복|용량|기록|목록|받)/.test(w));
  q.name = toks.slice(0, 2).join(' ').slice(0, 40);
  const timeLabel = tm ? timeHit[2](tm) : '';
  const kind = q.dup ? '중복된 ' : q.big ? '큰 ' : '';
  const what = q.name ? `"${q.name}" ` : '';
  q.label = [timeLabel, `받은 ${kind}${what}${typeHits.length ? typeHits.map((x) => x[2]).join('·') : '파일'}`].filter(Boolean).join(' ');
  return answer('downloads', '', { actions: [`dl:find:${JSON.stringify(q)}`] });
}

// ── 사이트 열기 (기능 아님, 비서만 알아듣는 말): "네이버 켜 줘", "구글 시트 열어", "유튭 들어가" ──
// 이미 열린 탭이 있으면 그 탭으로 간다 (service-worker 의 web:open). "구글에서 ○○ 검색해 줘"는 검색 결과를 연다.
// [이름들, 주소, 부를 이름]. 긴 이름이 먼저 맞게 순서대로 본다.
const SITES = [
  // 예매 (티켓·기차·영화) — "내일 3시 티켓팅 10분 전에 티켓링크 켜 줘" 같은 예약에 자주 쓰인다
  [['예스24 티켓', '예스24티켓', 'yes24 티켓', '예스 티켓', '예스티켓'], 'https://ticket.yes24.com/', '예스24 티켓'],
  [['멜론 티켓', '멜론티켓', 'melon ticket'], 'https://ticket.melon.com/', '멜론티켓'],
  [['인터파크 티켓', '인터파크티켓', '놀 티켓', '놀티켓', 'nol 티켓', 'nol티켓', '인팍 티켓', '인터파크', '인팍', 'interpark'], 'https://tickets.interpark.com/', '인터파크(NOL) 티켓'],
  [['티켓링크', '티켓 링크', '티링', 'ticketlink'], 'https://www.ticketlink.co.kr/', '티켓링크'],
  [['티켓베이', 'ticketbay'], 'https://www.ticketbay.co.kr/', '티켓베이'],
  [['위버스 샵', '위버스샵', 'weverse shop'], 'https://shop.weverse.io/', '위버스샵'],
  [['위버스', 'weverse'], 'https://weverse.io/', '위버스'],
  [['레츠코레일', '코레일톡', '코레일', 'korail', 'ktx'], 'https://www.letskorail.com/', '코레일'],
  [['srt', '에스알티', '수서 ?고속철'], 'https://etk.srail.kr/', 'SRT'],
  [['고속버스', '코버스', 'kobus'], 'https://www.kobus.co.kr/', '고속버스'],
  [['cgv', '씨지비', 'CGV'], 'https://www.cgv.co.kr/', 'CGV'],
  [['메가박스', '메박', 'megabox'], 'https://www.megabox.co.kr/', '메가박스'],
  [['롯데시네마', '롯데 시네마', '롯시'], 'https://www.lottecinema.co.kr/', '롯데시네마'],
  [['캐치테이블', '캐치 테이블'], 'https://app.catchtable.co.kr/', '캐치테이블'],
  // 여행
  [['대한항공', 'korean ?air'], 'https://www.koreanair.com/', '대한항공'],
  [['아시아나'], 'https://flyasiana.com/', '아시아나항공'],
  [['제주항공'], 'https://www.jejuair.net/', '제주항공'],
  [['진에어'], 'https://www.jinair.com/', '진에어'],
  [['티웨이'], 'https://www.twayair.com/', '티웨이항공'],
  [['스카이스캐너', '스카이 스캐너', 'skyscanner'], 'https://www.skyscanner.co.kr/', '스카이스캐너'],
  [['야놀자'], 'https://www.yanolja.com/', '야놀자'],
  [['여기어때'], 'https://www.yeogi.com/', '여기어때'],
  [['에어비앤비', 'airbnb'], 'https://www.airbnb.co.kr/', '에어비앤비'],
  [['아고다', 'agoda'], 'https://www.agoda.com/ko-kr/', '아고다'],
  // 쇼핑·한정판
  [['올리브영', '올영'], 'https://www.oliveyoung.co.kr/', '올리브영'],
  [['29cm', '이구씨엠'], 'https://www.29cm.co.kr/', '29CM'],
  [['마켓컬리', '마켓 컬리', '컬리', 'kurly'], 'https://www.kurly.com/', '컬리'],
  [['ssg', '쓱닷컴', '쓱'], 'https://www.ssg.com/', 'SSG닷컴'],
  [['옥션', 'auction'], 'https://www.auction.co.kr/', '옥션'],
  [['크림', 'kream'], 'https://kream.co.kr/', 'KREAM'],
  [['번개장터', '번장'], 'https://m.bunjang.co.kr/', '번개장터'],
  [['나이키', 'snkrs', 'nike'], 'https://www.nike.com/kr/', '나이키'],
  [['교보문고', '교보'], 'https://www.kyobobook.co.kr/', '교보문고'],
  [['알라딘', 'aladin'], 'https://www.aladin.co.kr/', '알라딘'],
  [['예스24', 'yes24', '예스이십사'], 'https://www.yes24.com/', '예스24'],
  // 행정
  [['정부24', '정부 24'], 'https://www.gov.kr/', '정부24'],
  [['홈택스'], 'https://www.hometax.go.kr/', '홈택스'],
  [['구글 시트', '구글 스프레드시트', '스프레드시트', '구글시트', 'google sheets?'], 'https://docs.google.com/spreadsheets/', '구글 시트'],
  [['구글 문서', '구글 독스', '구글 닥스', '구글 docs', 'google docs?'], 'https://docs.google.com/document/', '구글 문서'],
  [['구글 슬라이드', '구글 프레젠테이션', 'google slides?'], 'https://docs.google.com/presentation/', '구글 슬라이드'],
  [['구글 폼', '구글 설문', 'google forms?'], 'https://docs.google.com/forms/', '구글 폼'],
  [['구글 드라이브', '드라이브', 'google drive'], 'https://drive.google.com/', '구글 드라이브'],
  [['구글 캘린더', '구글 달력', 'google calendar'], 'https://calendar.google.com/', '구글 캘린더'],
  [['지메일', '구글 메일', 'gmail', '쥐메일'], 'https://mail.google.com/', 'Gmail'],
  [['구글 지도', '구글 맵', 'google maps?'], 'https://www.google.com/maps', '구글 지도'],
  [['구글 번역', '구글 번역기'], 'https://translate.google.com/', '구글 번역'],
  [['구글 클래스룸', '클래스룸', 'classroom'], 'https://classroom.google.com/', '구글 클래스룸'],
  [['구글 포토', '구글 사진'], 'https://photos.google.com/', '구글 포토'],
  [['유튜브 뮤직', '유튭 뮤직', 'youtube music'], 'https://music.youtube.com/', '유튜브 뮤직'],
  [['네이버 지도', '네이버 맵', '네이버지도'], 'https://map.naver.com/', '네이버 지도'],
  [['네이버 메일', '네이버메일'], 'https://mail.naver.com/', '네이버 메일'],
  [['네이버 웹툰', '네이버웹툰', '웹툰'], 'https://comic.naver.com/', '네이버 웹툰'],
  [['네이버 블로그', '네이버블로그', '블로그'], 'https://blog.naver.com/', '네이버 블로그'],
  [['네이버 카페', '네이버카페'], 'https://section.cafe.naver.com/', '네이버 카페'],
  [['네이버 뉴스', '네이버뉴스'], 'https://news.naver.com/', '네이버 뉴스'],
  [['네이버 쇼핑', '네이버쇼핑'], 'https://shopping.naver.com/', '네이버 쇼핑'],
  [['파파고', 'papago'], 'https://papago.naver.com/', '파파고'],
  [['네이버', '네버', 'naver'], 'https://www.naver.com/', '네이버'],
  [['구글', '구굴', 'google'], 'https://www.google.com/', '구글'],
  [['유튜브', '유튭', '유투브', '유트브', 'youtube'], 'https://www.youtube.com/', '유튜브'],
  [['다음 사이트', '다음 포털', 'daum'], 'https://www.daum.net/', '다음'],
  [['카카오맵', '카카오 지도', '카카오 맵'], 'https://map.kakao.com/', '카카오맵'],
  [['노션', 'notion'], 'https://www.notion.so/', '노션'],
  [['쿠팡', 'coupang'], 'https://www.coupang.com/', '쿠팡'],
  [['11번가', '십일번가'], 'https://www.11st.co.kr/', '11번가'],
  [['지마켓', 'g마켓', 'gmarket'], 'https://www.gmarket.co.kr/', 'G마켓'],
  [['무신사', 'musinsa'], 'https://www.musinsa.com/', '무신사'],
  [['당근마켓', '당근'], 'https://www.daangn.com/', '당근'],
  [['인스타그램', '인스타', 'instagram'], 'https://www.instagram.com/', '인스타그램'],
  [['페이스북', '페북', 'facebook'], 'https://www.facebook.com/', '페이스북'],
  [['트위터', 'twitter'], 'https://x.com/', 'X(트위터)'],
  [['넷플릭스', '넷플', 'netflix'], 'https://www.netflix.com/', '넷플릭스'],
  [['티빙', 'tving'], 'https://www.tving.com/', '티빙'],
  [['디즈니 플러스', '디즈니플러스', '디플', 'disney\\+?'], 'https://www.disneyplus.com/', '디즈니+'],
  [['왓챠', 'watcha'], 'https://watcha.com/', '왓챠'],
  [['치지직', 'chzzk'], 'https://chzzk.naver.com/', '치지직'],
  [['트위치', 'twitch'], 'https://www.twitch.tv/', '트위치'],
  [['멜론', 'melon'], 'https://www.melon.com/', '멜론'],
  [['스포티파이', 'spotify'], 'https://open.spotify.com/', '스포티파이'],
  [['깃허브', '깃헙', 'github'], 'https://github.com/', 'GitHub'],
  [['챗 ?gpt', '챗지피티', '챗 지피티', '지피티', 'chat ?gpt'], 'https://chatgpt.com/', 'ChatGPT'],
  [['제미나이', '제미니', 'gemini'], 'https://gemini.google.com/', 'Gemini'],
  [['클로드', 'claude'], 'https://claude.ai/', 'Claude'],
  [['나무위키', '나무 위키', 'namu ?wiki'], 'https://namu.wiki/', '나무위키'],
  [['위키백과', '위키피디아', 'wikipedia'], 'https://ko.wikipedia.org/', '위키백과'],
  [['에브리타임', '에타'], 'https://everytime.kr/', '에브리타임'],
  [['디시인사이드', '디시', 'dcinside'], 'https://www.dcinside.com/', '디시인사이드'],
  [['카카오톡 웹', '카톡 웹'], 'https://accounts.kakao.com/', '카카오']
].map(([names, url, label]) => [new RegExp(`(?<![가-힣a-z])(${names.map((n) => n.replace(/ /g, '\\s*')).join('|')})(?![a-z])`, 'i'), url, label]);
// 사용자가 채팅으로 등록한 사이트 ("티켓베이는 ticketbay.co.kr 이야" → background/site-open.js). localAnswer가 ctx.userSites로 채운다.
let USER_SITES = [];
const reEsc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function allSites() {
  const mine = USER_SITES.filter((x) => x?.name && /^https?:\/\//.test(x.url || ''))
    .sort((a, b) => b.name.length - a.name.length)
    .map((x) => [new RegExp(`(?<![가-힣a-z])(${reEsc(x.name).replace(/\s+/g, '\\s*')})(?![a-z])`, 'i'), x.url, x.name]);
  return [...mine, ...SITES];
}
// 말 안의 사이트 하나: { m, url, label }
function findSite(t) {
  for (const [re, url, label] of allSites()) { const m = re.exec(t); if (m) return { m, url, label }; }
  return null;
}
const SITE_OPEN = /(켜|켰|열어|열기|열자|열래|들어가|들가|띄워|접속|오픈|open|이동|틀어|보여\s*줘|켜기)/i;
// 사이트 이름 + 여는 말 말고 남아도 되는 말
const SITE_FILLER = /^(좀|도|또|창|탭|새|새로|새\s*탭에?|새\s*창에?|사이트|홈페이지|홈|메인|페이지|에|로|으로|를|을|이|가|하나|다시|빨리|얼른|당장|나|저|ㄱ+|요|주라|줘|줄래|주세요|해|해줘|해\s*줘|봐|지금|화면)$/i;
const SEARCHABLE = {
  구글: (q) => `https://www.google.com/search?q=${encodeURIComponent(q)}`,
  네이버: (q) => `https://search.naver.com/search.naver?query=${encodeURIComponent(q)}`,
  유튜브: (q) => `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`,
  나무위키: (q) => `https://namu.wiki/w/${encodeURIComponent(q)}`,
  쿠팡: (q) => `https://www.coupang.com/np/search?q=${encodeURIComponent(q)}`,
  '네이버 쇼핑': (q) => `https://search.shopping.naver.com/search/all?query=${encodeURIComponent(q)}`,
  '네이버 지도': (q) => `https://map.naver.com/p/search/${encodeURIComponent(q)}`,
  '11번가': (q) => `https://search.11st.co.kr/Search.tmall?kwd=${encodeURIComponent(q)}`,
  'G마켓': (q) => `https://browse.gmarket.co.kr/search?keyword=${encodeURIComponent(q)}`
};
const searchAct = (make, label, q) => answer('chat', '', { actions: [`web:open:${make(q)}|${label}에서 "${q.slice(0, 40)}" 검색|new`] });
export function siteIntent(text, { verbless = false } = {}) {
  const t = String(text || '').trim();
  if (!t || t.length > 50) return null;
  // 여러 곳을 한 번에: "지메일이랑 구글 캘린더 열어 줘", "노션, 깃허브 켜 줘"
  if (!/검색|찾아|찾기|서치/.test(t)) {
    let rem = t;
    const hits = [];
    for (const [re, url, label] of allSites()) {
      const m = re.exec(rem);
      if (m) { hits.push({ url, label }); rem = `${rem.slice(0, m.index)} ${rem.slice(m.index + m[0].length)}`; }
    }
    if (hits.length >= 2 && (verbless || SITE_OPEN.test(t))) {
      const left = rem.replace(new RegExp(`\\S*(${SITE_OPEN.source})\\S*`, 'gi'), ' ').replace(/[.!?~,]/g, ' ').split(/\s+/).filter(Boolean)
        .map((w) => w.replace(/^(이랑|랑|하고|와|과|도|에|를|을|그리고)$/, '').replace(/(?<=..*)(이랑|랑|하고|도|를|을)$/, ''))
        .filter((w) => w && !SITE_FILLER.test(w));
      if (!left.length) return answer('chat', '', { actions: hits.slice(0, 4).map((h) => `web:open:${h.url}|${h.label}`) });
    }
  }
  const hit = findSite(t);
  if (!hit) return null;
  // "구글에서 고양이 검색해 줘", "유튜브에 lofi 찾아 줘", "날씨 네이버에 검색"
  if (/검색|찾아|찾기|서치/.test(t)) {
    const make = SEARCHABLE[hit.label];
    if (!make) return null;
    const q = t.replace(hit.m[0], ' ').replace(/(검색|찾아|찾기|서치)\S*/g, ' ').replace(new RegExp(`\\S*(${SITE_OPEN.source})\\S*`, 'gi'), ' ')
      .replace(/(?<=^|\s)(에서|에|으로|로|좀|해|줘|봐|한번|한\s*번)(?=\s|$)/g, ' ').replace(/^(에서|에|으로|로)\s+/, '')
      .replace(/\s*(을|를)\s*$/, '').replace(/\s+/g, ' ').trim();
    if (!q) return answer('chat', '', { actions: [`web:open:${hit.url}|${hit.label}`] });
    return searchAct(make, hit.label, q);
  }
  const verb = SITE_OPEN.exec(t);
  if (!verb && !verbless) return null;
  // "넷플 켜놓고 잠들었네", "유튜브 켰더니" 같은 지난 얘기는 여는 말이 아니다
  if (verb && /(켜\s*놓|켜\s*놨|켜\s*둔|켜\s*뒀|켰|틀어\s*놓|틀어\s*놨|열어\s*놓|열어\s*놨)/.test(t)) return null; // verbless: 섞인 말에서 앞 조각이 사이트를 열었을 때 "쿠팡도"
  // 이름과 여는 말을 빼고 남는 말이 군말뿐일 때만 (그래야 "유튜브 소리 줄여", "네이버 웹툰 보다가 잤어" 같은 말을 안 잡는다)
  const rest = t.replace(hit.m[0], ' ').replace(new RegExp(`\\S*(${SITE_OPEN.source})\\S*`, 'gi'), ' ')
    .replace(/[.!?~,]/g, ' ').split(/\s+/).filter(Boolean)
    .map((w) => (w === '에서' ? w : w.replace(/^(에|로|으로|를|을)$/, '').replace(/(?<=..*)(에|으로|로|를|을|도)$/, '')))
    .filter((w) => w && !SITE_FILLER.test(w));
  if (rest.length && !(rest.length === 1 && rest[0] === '에서')) {
    // "쿠팡에서 휴지 켜 줘", "유튜브에서 lofi 틀어 줘" → 그 사이트에서 검색 (자주 쓰는 몇 곳만)
    const make = SEARCHABLE[hit.label];
    const after = t.slice(hit.m.index + hit.m[0].length);
    if (!make || !/^\s*(에서|에)\s/.test(after)) return null;
    const q = rest.join(' ').replace(/^(에서|에)\s*/, '').replace(/(을|를)$/, '').trim();
    return q ? searchAct(make, hit.label, q) : null;
  }
  return answer('chat', '', { actions: [`web:open:${hit.url}|${hit.label}`] });
}

// ── 정한 시각에 사이트 탭 열기 (background/site-open.js): "내일 3시에 티켓팅하거든 10분 전에 티켓링크 켜 줘", "내일 3시 예매니까 미리 열어 둬" ──
// 목록 "사이트 예약 뭐 있어", 취소 "티켓링크 예약 취소", 등록 "티켓베이는 ticketbay.co.kr 이야". 모르는 사이트면 주소를 되묻는다.
// 시각은 코드가 계산해 actions에 ms로 넣는다 (답에 정확한 날짜·시각을 보여 줘서 틀리면 바로 보이게).
const SO_URL = /(https?:\/\/[^\s<>"']+)|(?<![@\w.-])((?:[a-z0-9-]+\.)+(?:co\.kr|go\.kr|ac\.kr|or\.kr|ne\.kr|re\.kr|com|net|org|kr|io|me|tv|ai|so|app|dev|shop|live|xyz|info|biz|jp|us)(?:\/[^\s<>"']*)?)(?![\w.-]*@)/i;
const SO_PAST = /(켰|켜\s*놨|열어\s*놨|켜\s*놓고|열어\s*놓고|틀어\s*놓고|켜\s*둔|열어\s*둔|켜져\s*있|열려\s*있)/;
const SO_VERB = /(켜|열어|열기|열자|열래|열면|열어\s*둬|띄워|들어가|접속|오픈해|이동|틀어|준비해\s*둬|대기)/;
const SO_PLACE = /(사이트|탭|홈페이지|홈피|페이지|창|링크)/;
const SO_EVENT = /(티켓팅|예매|수강\s*신청|선착순|오픈런|오픈|판매|드롭|응모|추첨|라이브|방송|접수|발표|세일|특가|한정판|경매|발매|시작)/;
const SO_LEAD = /(\d{1,3})\s*분\s*(?:전|일찍|먼저|미리)|(\d{1,2})\s*시간\s*(반\s*)?(?:전|일찍|먼저|미리)/;
const SO_AFTER = /(?:(\d{1,2})\s*시간\s*(반)?\s*(?:(\d{1,3})\s*분\s*)?|(\d{1,3})\s*분\s*)(?:뒤|후|있다가|이따가)/;
const SO_STOP = new Set(['그', '이', '저', '좀', '미리', '새', '새로', '내', '그거', '거기', '여기', '이거', '저거', '그때', '바로', '꼭', '다시', '한번', '빨리', '자동으로', '알아서', '그냥', '시간', '시각', '때', '날', '전', '전에', '쯤', '맞춰', '하거든', '하는데', '니까', '이니까']);
const soJson = (o) => JSON.stringify(o);

function soName(before) {
  // 여는 말 바로 앞의 낱말 ("티켓베이 탭 켜 줘" → 티켓베이, "수강신청 사이트 열어" → 수강신청)
  const words = before.replace(/[.,!?~]/g, ' ').split(/\s+/).filter(Boolean);
  let placed = false; // 바로 뒤에 "사이트/탭"이 붙어 있으면 "수강신청"처럼 행사 이름도 사이트 이름으로 받는다
  while (words.length) {
    const raw = words.pop().replace(/(을|를|도|좀|에서|에|으로|로|이|가|은|는)$/, '');
    let w = raw.replace(/(사이트|탭|홈페이지|홈피|페이지|창)$/, '');
    if (w !== raw) placed = true;
    if (!w || SO_STOP.has(w) && /^(좀|미리|새|새로|바로|꼭|다시|빨리|자동으로|알아서)$/.test(w)) continue;
    if (SO_PLACE.test(w) && w.length <= 4) { placed = true; continue; }
    if (SO_STOP.has(w) || /\d/.test(w) || (SO_EVENT.test(w) && !placed) || /^(오늘|내일|낼|모레|글피|오전|오후|아침|저녁|밤|새벽|[월화수목금토일]요일)$/.test(w) || /(거든|는데|니까|해서|하고|하면|이야|이고)$/.test(w)) return '';
    return w.slice(0, 20);
  }
  return '';
}

// 말 안의 사이트들: 주소를 직접 말했으면 그것 하나, 아니면 사전에서 최대 4곳 ("티켓링크랑 인터파크 둘 다")
function soSites(t, url, first) {
  if (url) return [{ url, label: '' }];
  if (!first) return [];
  const sites = [first];
  let rem = t.replace(first.m[0], ' ');
  for (const [re, u, label] of allSites()) {
    const m = re.exec(rem);
    if (m && !sites.some((x) => x.url === u)) { sites.push({ url: u, label }); rem = rem.replace(m[0], ' '); }
  }
  return sites.slice(0, 4);
}

export function siteOpenIntent(text, ctx = {}) {
  const t = String(text || '').trim();
  if (!t || t.length > 120 || t.startsWith('/')) return null;
  const urlM = SO_URL.exec(t);
  const url = urlM ? (urlM[1] || urlM[2]) : '';

  // 되물은 주소를 받았을 때 ("티켓베이는 모르는 사이트입니다. 주소를 보내 주십시오" 다음 한 마디)
  const ask = ctx.siteOpenAsk;
  if (ask && Date.now() - (ask.ts || 0) < 5 * 60000) {
    if (url) return answer('chat', '', { actions: [`siteopen:link:${soJson({ url, ask })}`] });
    if (/^(아니|아냐|됐|괜찮|취소|ㄴㄴ|안\s*해|없어|몰라|그만)/.test(t)) return answer('chat', '', { actions: ['siteopen:askclear'] });
  }

  // 등록한 사이트 목록 / 지우기
  if (/(등록한|내가\s*(넣은|등록한)|직접\s*등록한|저장한)\s*사이트|사이트\s*등록\s*(목록|뭐|보여|확인)/.test(t) && !/(취소|지워|삭제|빼|없애)/.test(t)) return answer('chat', '', { actions: ['siteopen:sites'] });
  const unreg = /^(.+?)\s*(?:사이트\s*)?(?:등록|저장)\s*(?:한\s*거\s*)?(?:을|를)?\s*(?:좀\s*)?(?:지워|삭제|취소|빼|없애|해제)/.exec(t);
  if (unreg && !url) {
    const name = unreg[1].replace(/\s*(사이트|이름)\s*$/, '').replace(/(을|를|은|는)$/, '').trim();
    if (name && name.length <= 20) return answer('chat', '', { actions: [`siteopen:unreg:${name}`] });
  }

  // 예약 목록
  if (!/(취소|지워|삭제|꺼\s*줘|없애|빼\s*줘|해제)/.test(t) && /(사이트|탭)\s*(열기\s*|여는\s*)?예약\S*\s*(목록|뭐|뭐뭐|보여|확인|있|알려)|예약(한|된|해\s*둔|해\s*놓은|걸어\s*둔)\s*(사이트|탭)|(언제|몇\s*시에?)\s*(무슨|어느|뭐|어떤)\s*(사이트|탭)/.test(t)) return answer('chat', '', { actions: ['siteopen:list'] });

  // 예약 취소: "티켓링크 예약 취소", "사이트 예약 다 취소해 줘", "티켓링크 안 열어도 돼", "티켓링크 열지 마"
  const site0 = findSite(t);
  const offM = /^(.*?)\s*(?:(?:탭|사이트)\s*)?(?:(?:열기|여는|열어\s*주는|켜는)\s*)?예약\S*\s*(?:(?:해\s*둔|해\s*놓은|한|된)\s*(?:탭|사이트)\s*)?(?:다\s*|전부\s*|모두\s*|싹\s*)?(?:좀\s*)?(?:취소|지워|삭제|꺼|끄|없애|빼|해제)/.exec(t)
    || /^(.*?)\s*(?:안\s*(?:열어도|켜도)\s*(?:돼|되|됨)|열지\s*마|켜지\s*마)/.exec(t);
  if (offM && !/(해야|하기|할\s*거|집중|알람|알림|일정|할\s*일|투두)/.test(t) && (site0 || /(사이트|탭)/.test(t) || /(열기|여는|켜는|열어\s*주는)\s*예약/.test(t))) {
    const all = /(다|전부|모두|싹|전체)\s*(취소|지워|삭제|꺼|없애|빼)/.test(t);
    let q = site0 ? site0.label : offM[1].replace(/(사이트|탭|그|이|저|좀|을|를|은|는|열기|여는)/g, ' ').replace(/\s+/g, ' ').trim();
    if (all || !q) q = 'all';
    return answer('chat', '', { actions: [`siteopen:off:${q.slice(0, 20)}`] });
  }

  // 등록: "티켓베이는 ticketbay.co.kr 이야", "수강신청 사이트 sugang.ac.kr 로 등록해 줘"
  const timeish = /\d\s*시(?!간)|\d{1,2}:\d{2}|\d\s*분\s*(?:뒤|후|전)|시간\s*(?:뒤|후|전)|내일|모레|미리/.test(t.replace(url, ' '));
  if (url && !timeish && !/(메모|노트|할\s*일|투두|북마크|즐겨\s*찾기|나중에|읽기|마인드\s*맵|일정|클립보드|가계부)/.test(t) && /(등록|저장|기억|추가|이야|이에요|예요|이라고|라고|야$|임$|로\s*해|으로\s*해|알아\s*둬|넣어)/.test(t)) {
    const name = t.replace(url, ' ').replace(/[.,!?~"'“”]/g, ' ')
      .replace(/(사이트|주소|링크|홈페이지|이름)/g, ' ')
      .replace(/(으로|로)?\s*(등록|저장|기억|추가|넣어)\S*(\s*(해|줘|둬|놔|주라|줄래|주세요))*/g, ' ')
      .replace(/(?<=\S)(은|는|이란|란|이|가)(?=\s|$)/g, ' ')
      .replace(/(?<=^|\s)(이야|이에요|예요|이라고|라고|야|임|로|으로|좀|해|줘|알아\s*둬|이거|여기)(?=\s|$)/g, ' ')
      .replace(/\s+/g, ' ').trim();
    if (!name) return answer('chat', '무슨 이름으로 부를지 같이 말씀하십시오. 예: 티켓베이는 ticketbay.co.kr 이야');
    if (name.length > 20) return null;
    return answer('chat', '', { actions: [`siteopen:reg:${name}|${url}`] });
  }

  // ── 예약 잡기 ──
  if (SO_PAST.test(t) || T_RANGE.test(t) || FP_BLOCK.test(t)) return null;
  if (!SO_VERB.test(t)) return null;
  const leadM = SO_LEAD.exec(t);
  const early = /미리|일찍|먼저/.test(t);
  let rest = leadM ? t.replace(leadM[0], ' ') : t;
  const afterM = SO_AFTER.exec(rest);
  const relMin = afterM ? Number(afterM[1] || 0) * 60 + (afterM[2] ? 30 : 0) + Number(afterM[3] || afterM[4] || 0) : 0;
  if (relMin) rest = rest.replace(afterM[0], ' ');
  const hasTime = relMin > 0 || FIX_TIME.test(rest);
  const event = (SO_EVENT.exec(t) || [])[1]?.replace(/\s+/g, '') || '';
  // 사이트를 여는 예약인지: 시각(또는 몇 분 전·미리)이 있고, 사이트·주소·"사이트/탭"이라는 말이나 행사(티켓팅·예매)가 있을 때만
  if (!hasTime && !leadM && !early) return null;
  const site = url ? { url, label: '' } : site0;
  // 사전에 없는 이름이라도 사이트 이름처럼 생겼으면 ("티켓마켓", "○○몰", 영어 이름) 주소를 되묻는다
  const vm0 = SO_VERB.exec(t);
  const siteLike = !site && /(티켓|마켓|몰|샵|닷컴|스토어|쇼핑|북스|[a-zA-Z]{3,})$/.test(soName(t.slice(0, vm0.index)));
  if (!site && !siteLike && !SO_PLACE.test(t) && !(event && (early || leadM))) return null;
  if (!hasTime && !site && !SO_PLACE.test(t) && !event) return null;

  // 시각 계산
  let target = 0, amb = false, forced = null;
  const now = Date.now();
  if (relMin) target = now + relMin * 60000;
  else if (hasTime) {
    const d = findDate(rest);
    const tm = findTime(d.rest);
    if (!tm.time) return null;
    const explicitDay = d.date !== todayStr() || /오늘/.test(t);
    const ampm = /(오전|오후|아침|저녁|밤|새벽)\s*\d/.test(rest);
    const at = (date, time) => new Date(`${date}T${time}:00`).getTime();
    // 시각이 둘이면 ("8시 티켓팅 있으니까 저녁 7시 50분에 켜 놔") 여는 말에 가까운 뒤쪽이 여는 시각, 앞쪽이 행사 시각
    const times = [...d.rest.matchAll(new RegExp(FIX_TIME.source, 'g'))].map((x) => x[0]);
    if (times.length >= 2 && !leadM) {
      const ev = findTime(times[0]).time, op = findTime(times[times.length - 1]).time;
      if (ev && op) {
        const opMs = at(d.date, op);
        let evMs = at(d.date, ev);
        if (evMs < opMs && !/(오전|오후|아침|저녁|밤|새벽)/.test(times[0]) && evMs + 12 * 3600000 - opMs <= 3 * 3600000) evMs += 12 * 3600000;
        const gap = Math.round((evMs - opMs) / 60000);
        if (gap > 0 && gap <= 180) forced = { at: opMs, target: evMs, lead: gap };
      }
    }
    target = at(d.date, tm.time);
    // 오전/오후 없이 "8시"라고 했으면 답에 다시 말하는 법을 붙인다 (1~7시는 오후, 8~12시는 오전으로 본다)
    if (!ampm) amb = true;
    if (!explicitDay && target <= now) {
      const h = Number(tm.time.slice(0, 2));
      const pm = !ampm && h < 12 ? at(d.date, `${String(h + 12).padStart(2, '0')}${tm.time.slice(2)}`) : 0;
      target = pm && pm > now ? pm : at(addDays(d.date, 1), tm.time);
    }
  } else {
    // 시각 없이 "티켓팅 10분 전에 그 사이트 띄워 줘" → 일정·할 일에서 그 행사를 찾는다
    const word = event || '';
    const today = todayStr();
    const cands = [
      ...(ctx.schedules || []).filter((s) => s?.type === 'date' && s.start && s.date >= today).map((s) => ({ date: s.date, time: s.start, title: s.title })),
      ...(ctx.todos || []).filter((x) => x?.time && x.date >= today && !x.done).map((x) => ({ date: x.date, time: x.time, title: x.text }))
    ].filter((x) => word && x.title.includes(word)).map((x) => ({ ...x, ms: new Date(`${x.date}T${x.time}:00`).getTime() }))
      .filter((x) => x.ms > now).sort((a, b) => a.ms - b.ms);
    if (!cands.length) return answer('chat', `몇 시에 ${event ? josa(event, '이', '가') : '여는 게'} 있는지 같이 말씀하십시오. 예: 내일 3시 티켓팅 10분 전에 티켓링크 켜 줘`);
    target = cands[0].ms;
  }
  const lead = forced ? forced.lead : leadM ? (leadM[1] ? Number(leadM[1]) : Number(leadM[2]) * 60 + (leadM[3] ? 30 : 0)) : early && !relMin ? SITE_OPEN_LEAD_MIN : 0;
  if (lead > 24 * 60) return null;
  if (forced) { target = forced.target; amb = false; }
  const openAt = forced ? forced.at : target - lead * 60000;
  const p = { at: openAt, target, lead, what: event, ...(amb ? { amb: true } : {}) };
  if (site) return answer('chat', '', { actions: soSites(t, url, site0).map((x) => `siteopen:set:${soJson({ ...p, url: x.url, label: x.label || '' })}`) });
  // 모르는 사이트: 이름을 찾아 두고 주소를 되묻는다 ("그 사이트" → 이름 없이)
  const vm = SO_VERB.exec(t);
  const name = soName(t.slice(0, vm.index));
  return answer('chat', '', { actions: [`siteopen:ask:${soJson({ ...p, name })}`] });
}

// 여러 부탁이 섞인 말: 사이트 여는 조각만 떼어 본다 ("모레 2시 은행 가야 하고 … 네이버 켜 줘"의 2시는 네이버와 상관없음).
// "내일 3시에 티켓팅하거든 10분 전에 티켓링크 켜 줘"처럼 까닭을 대는 조각(거든·니까·는데·이야)은 뒤 조각에 붙인다.
const SO_REASON = /(거든요?|는데|은데|인데|니까|라서|이라서|어서|아서|해서|이야|이에요|예요|이래|래)$/;
function soGroups(t) {
  const groups = [];
  let buf = '';
  for (const c of splitClauses(t)) {
    const cur = buf ? `${buf} ${c}` : c;
    if (!SO_VERB.test(c) && (SO_REASON.test(c) || (SO_EVENT.test(c) && FIX_TIME.test(c)))) { buf = cur; continue; }
    groups.push(cur); buf = '';
  }
  if (buf) groups.push(buf);
  return groups;
}
async function siteOpenAnswer(t, ctx) {
  const groups = soGroups(t);
  if (groups.length <= 1) return siteOpenIntent(t, ctx);
  for (let i = 0; i < groups.length; i++) {
    const r = siteOpenIntent(groups[i], ctx);
    if (!r) continue;
    const rest = groups.filter((_, j) => j !== i).join(', ');
    const other = await localAnswer(rest, { ...ctx, siteOpenAsk: null });
    if (realAnswer(other)) return mergeAnswers([other, r]);
    return isChatter(rest) ? r : null; // 모르는 부탁이 섞였으면 AI에게 통째로
  }
  return null;
}

// 숨은 기능을 부르는 말 → 모듈
const OPEN_WORDS = [
  [/탭.{0,8}(정리|묶|닫)|탭\S*\s*(너무\s*|넘\s*|왜\s*이렇게\s*)?많/, 'tabs', '탭 정리할 수 있습니다. 아래에서 어떻게 정리할지 고르십시오.'],
  [/북마크|즐겨\s*찾기/, 'bookmarks', '할 수 있습니다. 중복 찾기, 폴더 정리, 이름 정리 중에 고르십시오.'],
  [/세션|탭.*저장/, 'sessions', '지금 열린 탭을 이름 붙여 저장할 수 있습니다.'],
  [/나중에\s*읽/, 'readlater', '나중에 읽기 목록입니다. "지금 페이지 추가"를 누르십시오.'],
  [/다운\s*로드(?!\s*받)|(다운\s*로드|다운|내려)\s*(받은|한)\s*(거|것|파일)\S*\s*(좀\s*)?(보여|정리|목록|열어|확인|뭐)/, 'downloads', '"살펴보기"를 누르면 정리할 만한 파일을 찾아 드립니다.'],
  [/환율/, 'exchange', '환율 계산기를 열었습니다.'],
  [/사전|단어\s*뜻/, 'dictionary', '찾을 단어를 넣으십시오.']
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

function longWritingTableIntent(text) {
  let t = String(text || '').trim().replace(/^\/(?:긴\s*글|긴글)\s*/, '긴글 ');
  if (!/긴\s*글/.test(t) || !/(?:제목|안에|본문|만들|작성|생성|표|테이블)/.test(t)) return null;
  const size = /(\d{1,2})\s*(?:x|X|×|\*)\s*(\d{1,2})/.exec(t)
    || /(\d{1,2})\s*행\s*(\d{1,2})\s*열/.exec(t)
    || /(\d{1,2})\s*줄\s*(\d{1,2})\s*(?:칸|열)/.exec(t);
  const titleMatch = /제목(?:은|이|을|를)?\s*[:：]?\s*(.+?)(?=\s*(?:(?:으로|로)\s*)?(?:안에|본문|내용|표|테이블)|[.!~]*$)/.exec(t);
  const title = titleMatch?.[1]?.trim().replace(/(?:으로|로)$/, '').slice(0, 120) || '';
  let rows = 0, cols = 0, orientation = '';
  let values = [];
  if (size) {
    rows = Number(size[1]);
    cols = Number(size[2]);
    if (rows < 1 || cols < 1 || rows > 16 || cols > 16) return null;
  } else {
    const direction = /(?:이렇게\s*)?(가로|세로)(?:로)?/.exec(t);
    if (!direction) return null;
    const marker = /(?:표|테이블)(?:를|가|는|도)?\s*/.exec(t);
    const inside = /(?:안에|본문에|내용에)\s*/.exec(t);
    const start = marker ? marker.index + marker[0].length : inside ? inside.index + inside[0].length : -1;
    if (start < 0 || direction.index < start) return null;
    values = t.slice(start, direction.index)
      .replace(/\s*이렇게\s*$/, '')
      .split(/[\s,，、|]+/)
      .filter((x) => x && !/^(?:표|테이블|이렇게|가로|세로|안에|본문|내용)$/.test(x))
      .slice(0, 17);
    if (values.length < 2 || values.length > 16) return null;
    orientation = direction[1] === '가로' ? 'horizontal' : 'vertical';
    rows = orientation === 'horizontal' ? 1 : values.length;
    cols = orientation === 'horizontal' ? values.length : 1;
  }
  if (!size && !values.length) return null;
  return answer('memo', '', {
    actions: [`writing:table:${encodeURIComponent(JSON.stringify({ title, rows, cols, orientation, values }))}`]
  });
}

function undoLastIntent(text, { lastDone, todos = [], schedules = [] } = {}) {
  const t = String(text || '').trim();
  if (!/^(?:나\s*)?(?:방금|아까|마지막으로)\s*(?:한|했던|추가한|넣은|만든)\s*(?:거|것|일|일정|스케줄|할\s*일)(?:을|를)?\s*(?:취소|취소해|지워|삭제|되돌려)/.test(t)
    || !lastDone?.at || Date.now() - lastDone.at >= 10 * 60 * 1000) return null;
  if (lastDone.kind === 'schedule') {
    const choices = [{ label: '방금 일정만 취소', action: 'schedule:del:last', tone: 'danger' }];
    if (schedules.length > 1) choices.push({ label: `고정 일정 ${schedules.length}개 모두 지우기`, action: 'schedule:del:all', tone: 'danger' });
    choices.push({ label: '그대로 두기', action: 'todo:keep' });
    const preview = schedules.length > 1 ? `\n현재 일정 ${schedules.length}개:\n${schedules.map((s) => `· ${s.title}`).join('\n')}` : '';
    return answer('schedule', `방금 추가한 "${lastDone.title}" 일정입니다. 무엇을 취소할까요?${preview}`, { choices, sure: true });
  }
  if (lastDone.kind === 'todo') {
    const hit = todos.find((x) => !x.done && String(x.text || '').includes(lastDone.title));
    if (hit) return answer('todo', `"${hit.text}" 할 일을 지우시겠습니까?`, {
      choices: [{ label: '지우기', action: `todo:del:${hit.id}`, tone: 'danger' }, { label: '그대로 두기', action: 'todo:keep' }],
      sure: true
    });
  }
  return null;
}

function dailyScheduleDeleteIntent(text, schedules = []) {
  const t = String(text || '').trim();
  if (!/(?:매일|맨날|날마다)\s*(?:하는\s*)?(?:고정\s*)?(?:일정|스케줄)/.test(t)
    || !/(꺼|끄|취소|삭제|지워|없애)/.test(t)) return null;
  const daily = schedules.filter(isDailySchedule);
  if (!daily.length) return answer('schedule', '매일 반복 일정이 없습니다.', { sure: true });
  return answer('schedule', `매일 반복 일정 ${daily.length}개를 지울까요?\n${daily.map((s) => `· ${s.title}`).join('\n')}`, {
    choices: [{ label: `매일 일정 ${daily.length}개 지우기`, action: 'schedule:del:daily', tone: 'danger' }, { label: '그대로 두기', action: 'todo:keep' }],
    sure: true
  });
}

// "오후 4시", "4시 반", "16:30" → "HH:MM". 오전/오후가 없으면 1~7시는 오후로 본다.
function findTime(text) {
  const m = /(오전|오후|아침|저녁|밤)?\s*(\d{1,2})\s*(?:시(?!간)\s*(?:(\d{1,2})\s*분|반)?|:(\d{2}))/.exec(text);
  if (!m) {
    const defaultTime = /아침|오전/.test(text) ? '07:00' : /점심|낮/.test(text) ? '12:00' : /저녁/.test(text) ? '18:00' : /밤|새벽/.test(text) ? '20:00' : '';
    return { time: defaultTime, rest: text };
  }
  let h = Number(m[2]);
  const min = m[3] ? Number(m[3]) : m[4] ? Number(m[4]) : /반/.test(m[0]) ? 30 : 0;
  // "7시 기상", "6시 출근"처럼 아침에 하는 일이면 오전으로 본다 (전에는 19:00이 됐다)
  const morning = !m[1] && h >= 4 && h <= 7 && /(기상|일어나|깨워|출근|등교|조깅|모닝|아침\s*(운동|밥|식사|산책))/.test(text);
  const pm = ['오후', '저녁', '밤'].includes(m[1]) || (!m[1] && h >= 1 && h <= 7 && !morning);
  if (pm && h < 12) h += 12;
  if (['오전', '아침'].includes(m[1]) && h === 12) h = 0;
  const time = validTime(`${h}:${String(min).padStart(2, '0')}`);
  return { time, rest: text.replace(m[0], ' ') };
}

// 시간 범위: "3시부터 4시까지", "3시~4시", "오후 3시에서 5시 반", "10시부터 12시 사이에" → { start, end, rest }
// 끝 시간에 오전/오후가 없고 시작보다 이르면 오후로 본다 ("저녁 8시부터 10시" → 20:00~22:00)
const T_ONE = '(?:(?:오전|오후|아침|저녁|밤|새벽)\\s*)?\\d{1,2}\\s*(?:시(?!간)\\s*(?:반|\\d{1,2}\\s*분)?|:\\d{2})';
const T_RANGE = new RegExp(`(${T_ONE})\\s*(?:부터|붙어|버터|에서|~|∼|-)\\s*(${T_ONE})\\s*(?:까지|꺼정|까정)?(?:\\s*(?:사이에?|동안))?`);
const T_FOR = new RegExp(`(${T_ONE})\\s*(?:부터|에서)\\s*((?:\\d{1,2}(?:\\.\\d)?\\s*시간(?:\\s*\\d{1,2}\\s*분|\\s*반)?|반\\s*시간|\\d{1,3}\\s*분))\\s*(?:동안|간)?`);
function findTimeRange(text) {
  const f = T_FOR.exec(text);
  if (f && !T_RANGE.test(text)) { // "3시부터 1시간", "2시부터 3시간 동안"
    const start = findTime(f[1]).time;
    const h = /(\d{1,2}(?:\.\d)?)\s*시간/.exec(f[2]); const mm = /(\d{1,3})\s*분/.exec(f[2]);
    const mins = (/^반\s*시간/.test(f[2]) ? 30 : 0) + (h ? Math.round(Number(h[1]) * 60) : 0) + (/시간\s*반/.test(f[2]) ? 30 : 0) + (mm ? Number(mm[1]) : 0);
    const x = start && mins > 0 ? timeToMin(start) + mins : 0;
    if (x && x < 24 * 60) return { start, end: validTime(`${Math.floor(x / 60)}:${String(x % 60).padStart(2, '0')}`), rest: text.replace(f[0], ' ') };
  }
  const m = T_RANGE.exec(text) || new RegExp(`(?<![\\d:])(${T_ONE})\\s+(${T_ONE})(?=\\s+[가-힣])(?!\\s*(?:에|랑|이랑|하고))`).exec(text); // "3시 4시 공부"
  if (!m) return null;
  const start = findTime(m[1]).time;
  let end = findTime(m[2]).time;
  if (!start || !end) return null;
  if (timeToMin(end) <= timeToMin(start) && timeToMin(end) < 12 * 60) end = validTime(`${Number(end.slice(0, 2)) + 12}:${end.slice(3)}`);
  if (end === '12:00' && timeToMin(start) >= 12 * 60 && !/오후|낮/.test(m[2])) end = '23:59'; // "밤 10시부터 12시까지" → 자정
  if (!end || timeToMin(end) <= timeToMin(start)) return null;
  return { start, end, rest: text.replace(m[0], ' ') };
}

function findDate(text) {
  // "금요일", "다음 주 화요일", "3일 뒤", "12월 20일" 같은 말은 date-parse.js 가 계산한다 (답에 날짜를 보여 줘서 틀리면 바로 보이게)
  if (/내일/.test(text)) return { date: addDays(todayStr(), 1), rest: text.replace(/내일/, ' ') };
  if (!/(^|\s)낼(?=\s|$)/.test(text)) {
    const ex = findDateExprs(text);
    if (ex.length && !/^(오늘)$/.test(ex[0].text)) {
      // "설날 전날", "시험 이틀 전", "생일 다음 날"
      const after = /^\s*(?:의\s*)?(전전날|전날|하루\s*전|이틀\s*전|사흘\s*전|일주일\s*전|(\d+)\s*일\s*전|다음\s*날|담날|이튿날)/.exec(text.slice(ex[0].index + ex[0].length));
      if (after) {
        const a = after[1];
        const off = /전전날|이틀/.test(a) ? -2 : /사흘/.test(a) ? -3 : /일주일/.test(a) ? -7 : /전날|하루/.test(a) ? -1 : after[2] ? -Number(after[2]) : 1;
        const span = { ...ex[0], length: ex[0].length + after[0].length };
        return { date: addDays(ex[0].date, off), rest: removeSpans(text, [span]).replace(/(^|\s)(에는|에|엔|까지|부터)(?=\s|$)/g, ' ') };
      }
      return { date: ex[0].date, rest: removeSpans(text, [ex[0]]).replace(/(^|\s)(에는|에|엔|까지|부터)(?=\s|$)/g, ' ') };
    }
  }
  if (/모레/.test(text)) return { date: addDays(todayStr(), 2), rest: text.replace(/모레/, ' ') };
  if (/내일/.test(text)) return { date: addDays(todayStr(), 1), rest: text.replace(/내일/, ' ') };
  if (/(^|\s)낼(?=\s|$)/.test(text)) return { date: addDays(todayStr(), 1), rest: text.replace(/(^|\s)낼(?=\s|$)/, ' ') }; // "낼" = 내일
  return { date: todayStr(), rest: text.replace(/오늘/, ' ') };
}

// 제목 끝의 말투·계획 표현 떼기: "운동할건데 할거야" → "운동", "책 읽을 거야" → "책 읽기", "헬스장 갈 예정" → "헬스장 가기", "운동 좀 하자" → "운동"
const INTENT_END = /\s*(?:할\s*(?:거|꺼)(?:야|임|예요|에요|니까|라서|든)?|할\s*(?:건데|껀데)|할\s*(?:예정|계획|생각)(?:이야|이에요|임|이다)?|할게요?|할께|할래|할려고|하려고|하려구|하러|하자|해야\s*(?:해|돼|됨|함|지|겠다)|하기로\s*(?:했어|했음|함|했다|했어요))\s*[.!~]*$/;
const VERB_END = /(\S*[가-힣])\s*(?:거(?:야|임|예요|에요|니까|라서)?|꺼야|건데|껀데|예정(?:이야|임)?|계획(?:이야|임)?|생각(?:이야|임)?|게요?|래)\s*[.!~]*$/;
function stripIntent(text) {
  let x = String(text || '').trim();
  for (let i = 0; i < 4; i++) {
    const before = x;
    x = x.replace(INTENT_END, '').replace(/\s+좀$/, '').replace(/^좀\s+/, '').replace(/(?<=[가-힣])(을|를)$/, '').trim();
    const v = VERB_END.exec(x);
    if (v) {
      const w = v[1], last = w.charCodeAt(w.length - 1) - 0xac00;
      let stem = '';
      if (w.endsWith('을')) stem = w.slice(0, -1); // 읽을 → 읽
      else if (last >= 0 && last < 11172 && last % 28 === 8) stem = w.slice(0, -1) + String.fromCharCode(0xac00 + last - 8); // 갈 → 가, 볼 → 보
      if (stem && stem.length >= 1 && w !== '할') x = (x.slice(0, v.index) + stem + '기').trim();
    }
    if (x === before) break;
  }
  return x || String(text || '').trim();
}

// "상담 가야 해" → "상담 가기", "숙제 해야 돼" → "숙제 하기"
function toTodoText(text) {
  return stripIntent(text
    .replace(/\s*기로\s*했(어|음|다|어요)?[.!~ ]*$/, '기')
    .replace(/(보내야|가야|해야|봐야|사야|만나야|먹어야|챙겨야|내야|받아야|써야|찾아야|갚아야|읽어야|들러야)\s*(해|돼|됨|함|겠다|지|한다|된다|하는데|되는데)?[.!~ ]*$/,
      (_, verb) => ({ 가야: ' 가기', 해야: ' 하기', 봐야: ' 보기', 사야: ' 사기', 만나야: ' 만나기', 먹어야: ' 먹기', 챙겨야: ' 챙기기',
        내야: ' 내기', 보내야: ' 보내기', 받아야: ' 받기', 써야: ' 쓰기', 찾아야: ' 찾기', 갚아야: ' 갚기', 읽어야: ' 읽기', 들러야: ' 들르기' }[verb]))
    .replace(/\s+/g, ' ')
    .replace(/^\s*(나|저|난|전)\s+/, '')
    .replace(/\s*(인데|이야|이에요|예요|거든|이거든|있음|잡혔어|잡힘)$/, '')
    .replace(/^\s*(에는|에|엔|까지는|까지|는|은)\s+/, '') // "4시부터 네시반까지는 씻기" → "씻기"
    .replace(/\s*(할\s*건데|할\s*껀데|하려고|할려고|할\s*예정이야|할\s*예정)\s*$/, '') // "운동할건데" → "운동"
    .replace(/(\S+기)\s하기$/, '$1')
    .trim());
}

// ── 탭 볼륨: "이 탭 볼륨 줄여줘", "유튜브 소리 30%로", "음소거", "원래대로 해줘" ──
function siteHint(t) {
  const MUSIC = { 스포티파이: 'spotify', 멜론: 'melon', 지니: 'genie', 벅스: 'bugs', 사운드클라우드: 'soundcloud' };
  for (const [k, v] of Object.entries(MUSIC)) if (t.includes(k)) return v;
  for (const [name, dom] of Object.entries(FOCUS_SITE_ALIASES)) {
    if (t.toLowerCase().includes(name.toLowerCase())) return String(dom).split('.')[0];
  }
  const m = /([a-z0-9-]+)\.(com|net|kr|tv|co)/i.exec(t);
  return m ? m[1].toLowerCase() : '';
}
function volumeIntent(t) {
  const volWord = /(볼륨|소리|음량|사운드|volume|음소거|뮤트|mute|시끄러|시끄럽)/i.test(t);
  if (!volWord) {
    // 볼륨 말 없이 "원래대로 해줘"만: 바꿔 둔 볼륨이 있으면 되돌린다 (없으면 서비스 워커가 알려 줌)
    if (/^(다\s*)?(원래대로|원상\s*복구|되돌려)\s*(해\s*줘|해줘|돌려\s*줘|줘)?\s*[!.~]*$/.test(t)) return answer('volume', '', { actions: ['vol:restore:0'] });
    return null;
  }
  const hint = siteHint(t);
  const act = (kind, v = 0) => answer('volume', '', { actions: [`vol:${kind}:${v}|${hint}`] });
  if (/(원래대로|원상|되돌|리셋|복구|초기화)/.test(t)) return hint || /이\s*탭|여기/.test(t) ? act('reset') : answer('volume', '', { actions: ['vol:restore:0'] });
  if (/(음소거|뮤트|mute)\s*(풀|해제|꺼|끄|취소)|소리\s*(다시\s*)?(켜|나오게)/i.test(t)) return act('unmute');
  if (/(음소거|뮤트|mute)|소리\s*(꺼|끄|없애|죽여)/i.test(t)) return act('mute');
  if (/(최대치?|맥스|max|100\s*(%|퍼센트|퍼|프로)?)\s*(보다|넘게|이상)/i.test(t)) return act('boost'); // 100% 넘게
  const num = /(\d{1,3})\s*(%|퍼센트|퍼|프로)?/.exec(t);
  if (num && !/(줄여|낮춰|키워|높여|올려|내려)\s*$/.test(t.replace(/\s*(줘|주세요|줄래|봐)\s*[!.~]*$/, ''))) return act('set', Number(num[1]));
  if (/(부스트|증폭|boost)/i.test(t) && !/\d/.test(t)) return act('boost');
  if (/(최대|맥스|max|끝까지)/i.test(t)) return act('max');
  const step = /(조금|살짝|약간|쪼금|좀만)/.test(t) ? 10 : /(많이|확|엄청|훨씬)/.test(t) ? 30 : 20;
  const by = num ? Number(num[1]) : step;
  if (/(줄|낮|작게|내려|낮춰|조용|시끄|(너무|넘|좀)\s*(커|크다|큼))/.test(t)) return act('delta', -by);
  if (/(키|높|크게|올려|키워)/.test(t)) return act('delta', by);
  if (/(얼마|몇)/.test(t) || /볼륨\s*(조절|창)?$/.test(t)) return answer('volume', '탭 볼륨 카드를 열었습니다. 막대를 밀어서 세세하게 맞추십시오.');
  return null;
}

// ── 블루라이트 차단: "블루라이트 켜 줘", "블루라이트 60%", "블루라이트 밤 10시부터 7시까지 예약", "눈 보호 모드 꺼" ──
// 돌려줌: device-actions.js 의 bluelight: 동작 하나
function blueFromText(b, { slash = false } = {}) {
  const off = /(끄|꺼|해제|원래|그만|없애)/.test(b);
  if (/(예약|자동|매일|밤마다|시간|부터|까지)/.test(b) || /\d\s*[:시].*\d\s*[:시]/.test(b)) {
    if (off) return 'bluelight:auto:off';
    // "21:00-07:00", "밤 10시~아침 7시", "22시부터 6시 반까지"
    const times = [...b.matchAll(/(오전|오후|아침|저녁|밤|새벽)?\s*(\d{1,2})\s*(?::\s*(\d{2})|시\s*(반|\d{1,2}\s*분)?)/g)];
    if (times.length >= 2) {
      const hm = (m, isEnd) => {
        let h = Number(m[2]) % 24;
        const mm = m[3] ? Number(m[3]) : m[4] === '반' ? 30 : parseInt(m[4] || '0', 10);
        if (/(오후|저녁|밤)/.test(m[1] || '') && h < 12) h += 12;
        if (!m[1] && !m[3] && !isEnd && h >= 6 && h <= 11) h += 12; // "10시부터 7시" → 밤 10시부터
        return `${String(h).padStart(2, '0')}:${String(Math.min(59, mm)).padStart(2, '0')}`;
      };
      return `bluelight:sched:${hm(times[0], false)}-${hm(times[1], true)}`;
    }
    return 'bluelight:auto:on';
  }
  if (off) return 'bluelight:off';
  const pct = /(\d{1,3})\s*%?/.exec(b);
  if (pct) return `bluelight:level:${pct[1]}`;
  if (/(약하게|살짝|조금|연하게)/.test(b)) return 'bluelight:level:20';
  if (/(강하게|진하게|세게|많이)/.test(b)) return 'bluelight:level:65';
  if (/(보통|중간)/.test(b)) return 'bluelight:level:40';
  if (/(켜|on|시작)/i.test(b)) return 'bluelight:on';
  return slash ? 'bluelight:toggle' : 'bluelight:on';
}
// 들은 얘기·지난 일 ("다크모드 얘기 하던 영상 봤는데", "블루라이트가 눈에 안 좋대")은 켜 달라는 말이 아니다
const NARRATIVE = /(얘기|영상|봤는데|봤어|하던|하더라|했대|좋대|나쁘대|안\s*좋대|던데|라던|라고\s*하더|[가-힣]대\s*$)/;
const ASKING = /(줘|주라|줄래|켜|꺼|끄|바꿔|해\s*$|로\s*$|으로\s*$|하자|할래)/;
const isNarrative = (t) => NARRATIVE.test(t) && !ASKING.test(t.replace(/하던|하더라/g, ''));
function blueIntent(t) {
  if (isNarrative(t)) return null;
  if (t.length > 40) return null;
  const m = /(블루\s*라이트(\s*차단)?|눈\s*보호\s*(모드)?|야간\s*조명|나이트\s*(라이트|쉬프트|시프트)|night\s*(light|shift)|blue\s*light)/i.exec(t);
  if (!m) return null;
  return answer('chat', '', { actions: [blueFromText(t.replace(m[0], ' '))] });
}

// ── 다크 모드: "다크모드로 바꿔줘", "밝게", "이 페이지도 어둡게", "일반 모드" ──
function themeIntent(t) {
  if (isNarrative(t)) return null;
  const page = /(페이지|사이트|웹|이\s*창|화면\s*전체)/.test(t);
  const all = /(모든|전부|다\s|전체)/.test(t);
  if (/(다크\s*모드|어둡게|다크|야간\s*모드|검은\s*화면|dark)/i.test(t) && !/(끄|꺼|해제|풀어)/.test(t)) {
    if (page) return answer('chat', '', { actions: [all ? 'pagedark:all:on' : 'pagedark:site:on'] });
    return answer('chat', '', { actions: ['theme:dark'] });
  }
  if (/(라이트\s*모드|일반\s*모드|밝게|밝은\s*모드|화이트\s*모드|기본\s*모드|흰\s*(화면|배경)|하얗게|라이트\s*(로|으로|테마)|light)/i.test(t) || /(다크\s*모드|다크)\s*(끄|꺼|해제|풀어)/i.test(t)) {
    if (page) return answer('chat', '', { actions: [all ? 'pagedark:all:off' : 'pagedark:site:off'] });
    return answer('chat', '', { actions: ['theme:light'] });
  }
  if (/(시스템|자동)\s*(테마|모드)|테마\s*자동/.test(t)) return answer('chat', '', { actions: ['theme:auto'] });
  return null;
}

// ── 공부 도우미 ──
const prettyExpr = (e) => e.replace(/\*/g, ' × ').replace(/\//g, ' ÷ ').replace(/(\d)([+-])/g, '$1 $2 ').replace(/\^/g, '^');
function calcReply(c) {
  // calcValue: 서비스 워커가 'lastCalc' 로 적어 둔다 → 다음 말 "그거 회식비로"가 이 값을 가계부에 넣는다
  return answer('calc', `${prettyExpr(c.expr)} = ${formatNumber(c.value)}`, { calcValue: c.value });
}
// "그거 회식비로", "방금 계산한 거 모임비로 넣어 줘", (계산 직후) "회식비로" → 바로 전에 계산한 값을 그 이름으로 가계부에 기록
// 30분 안에 계산한 값만. "그거/방금 계산한 거"처럼 가리키는 말이 없으면 ~비·~값·~대 같은 지출 이름일 때만 (엉뚱한 "~로" 말에 반응하지 않게)
const CALC_REF = /^(?:(?:아+|음+)[,\s]*)?(그거|그걸|이거|이걸|저거|그\s*금액|그\s*값|방금(?:\s*(?:그거|거|것|계산한?\s*(?:거|것|값|결과)?|값|금액))?|계산한?\s*(?:거|것|값|결과)|결과|답)\s*(?:를|을|은|는|도)?\s*/;
const CALC_SPEND = /^(?:가계부에?\s*)?(.{1,14}?)\s*(?:으로|로)\s*(?:가계부에?\s*)?(?:넣어|넣자|넣을래|기록|적어|저장|입력|등록|처리)?\s*(?:해\s*줘|해줘|해|줘|주세요|봐|줄래)?\s*[.!~]*$/;
const CALC_NOT_SPEND = /메모|할\s*일|일정|투두|todo|디데이|알림|타이머|단어장|마인드맵|긴\s*글|메일|링크|파일|텍스트|문자|숫자|소수|분수|영어|한글|퍼센트|계산|결과|그거|이거/i;
const CALC_SPEND_NAME = /(비|값|대|료|세|금|회식|모임|용돈|선물|n빵|엔빵)$/i;
function calcSpendIntent(t, lastCalc) {
  if (!lastCalc || !Number.isFinite(lastCalc.v) || Date.now() - (lastCalc.at || 0) > 30 * 60000) return null;
  const ref = CALC_REF.exec(t);
  const m = CALC_SPEND.exec(ref ? t.slice(ref[0].length) : t);
  if (!m) return null;
  const label = m[1].trim().replace(/[을를은는]$/, '');
  if (!label || CALC_NOT_SPEND.test(label)) return null;
  if (!ref && !CALC_SPEND_NAME.test(label)) return null;
  const amount = Math.round(lastCalc.v);
  if (!(amount > 0 && amount <= 1e9)) return null;
  return answer('ledger', '', { actions: [`ledger:add:${amount}|${label}`] });
}
function unitReply(u) {
  return answer('units', `${formatNumber(u.value)} ${u.from} = ${formatNumber(u.result)} ${u.to}`);
}
// "/디데이 기말고사 12월 16일" → 추가, 날짜가 없으면 목록
function ddayAnswer(text) {
  const t = String(text || '').trim();
  const ds = findDateExprs(t);
  if (!ds.length) return answer('dday', '', { actions: ['dday:list'] });
  const title = removeSpans(t, ds).replace(/[?!.~]|까지|에|은|는/g, ' ').replace(/\s+/g, ' ').trim() || '디데이';
  return answer('dday', `${title} ${ddayLabel(daysBetween(todayStr(), ds[0].date))} (${formatKo(ds[0].date)}) 기록했습니다. 잘못 들어갔으면 ✕로 지우십시오.`, { actions: [`dday:add:${ds[0].date}|${title}`] });
}
// 퀴즈: 단어(AI 없음) / 이 페이지 / 메모 (AI). 무엇으로 할지 안 말하면 되묻기
function quizAnswer(text) {
  const t = String(text || '');
  if (/그만|끝|멈춰|취소/.test(t)) return answer('chat', '', { actions: ['quiz:stop'] });
  if (/단어|영어|voca/i.test(t)) return answer('chat', '', { actions: ['quiz:vocab'] });
  if (/페이지|이\s*글|이거|사이트|기사/.test(t)) return answer('chat', '', { actions: ['quiz:page'] });
  if (/메모/.test(t)) return answer('chat', '', { actions: ['quiz:memo'] });
  if (/오답/.test(t)) return answer('chat', '', { actions: ['quiz:wrong'] });
  return answer('chat', '무엇으로 퀴즈 내시겠습니까?', { choices: [
    { label: '단어 퀴즈', action: 'quiz:vocab' },
    { label: '이 페이지로', action: 'quiz:page' },
    { label: '내 메모로', action: 'quiz:memo' },
    { label: '오답노트로', action: 'quiz:wrong' }
  ] });
}

// 타이머 시작 말 → 동작. slash: /타이머 로 왔는지 (시간이 없으면 카드만 연다)
function timerAnswer(text, slash = false) {
  const t = String(text || '').trim();
  if (/^(끝|그만|멈춰|stop|취소|꺼)/i.test(t)) return answer('timer', TIMER_LINES.stopped, { actions: ['timer:stop'] });
  let sec = parseDuration(t);
  if (!sec && slash && /^\d+$/.test(t)) return timerAnswer(`${t}분`); // "/타이머 5" = 5분
  if (!sec) return answer('timer', slash && !t ? '타이머 카드를 열었습니다. 시간을 고르거나 "/타이머 3분"처럼 쓰십시오.' : '몇 분 맞추시겠습니까? "3분 타이머"처럼 말씀하십시오.');
  const label = stripDuration(t)
    .replace(/타이머|알람|맞춰\s*줘|맞춰|맞추(?=\s|$)|설정|켜\s*줘|해\s*줘|알려\s*줘|알려|불러\s*줘|깨워\s*줘|말해\s*줘|좀|줘/g, ' ')
    .replace(/^(뒤에|후에|뒤|후|있다가)\s*/, '')
    .replace(/\s+/g, ' ').trim().replace(/(으라|라)고$/, '기').slice(0, 60);
  return answer('timer', '', { actions: ['timer:start', `sec:${sec}`, `label:${label}`] });
}

// "이 사이트도 과제하는데 필요해", "유튜브 공부에 써야 돼", "에펨 좀 열어 줘" 같은 말에서 사이트를 찾는다.
// 돌려줌: 차단 목록 주소, 'current'(지금 보는 탭), 또는 '' (해당 없음)
function focusAllowSite(t) {
  // 열어 달라는 말
  const need = /(필요|써야|봐야|찾아야|해야|들어가야|접속해야|열어|풀어|허용|해제|막지\s*마|차단\s*(좀\s*)?(풀|해제|빼)|빼\s*줘|써도\s*(돼|되)|봐도\s*(돼|되)|들어가도\s*(돼|되)|쓸게|볼게|잠깐\s*(만|쓸|볼))/.test(t);
  // 무엇 때문에 (공부·일 관련)
  const purpose = /(과제|공부|숙제|일|업무|작업|자료|수업|강의|인강|회의|검색|참고|조사|레포트|리포트|보고서|발표|시험|논문|코딩|개발|프로젝트|문제\s*풀|예제|튜토리얼|정리)/.test(t);
  // 노래 듣기: "노래 들을래", "음악 틀래", "브금 들을게", "플리 켤게"
  const music = /(노래|음악|브금|bgm|플리|플레이리스트|로파이|lofi|lo-fi|팟캐스트|asmr)/i.test(t)
    && /(들을|듣고|듣자|들어|듣는|틀|켤|켜|재생|틀어)/.test(t);
  if (!need && !purpose && !music) return '';
  const lower = t.toLowerCase();
  const byDomain = FOCUS_BLOCK_SITES.find((s) => lower.includes(s));
  const alias = Object.keys(FOCUS_SITE_ALIASES).sort((a, b) => b.length - a.length).find((k) => t.includes(k));
  const site = byDomain || (alias ? FOCUS_SITE_ALIASES[alias] : '');
  // 사이트 이름이 있으면: 열어 달라는 말이나 공부 이유 중 하나만 있어도 됨
  if (site) return site;
  // 사이트를 안 말한 노래 듣기 → 노래가 나오던(또는 막힌) 영상 탭
  if (music) return 'music';
  // "이 사이트", "여기"처럼 가리키면 지금 보는 탭 (열어 달라는 말이 있어야 함)
  if (need && /(이|그|저|요)\s*(사이트|페이지|탭|창|거)|여기|이거|얘/.test(t)) return 'current';
  return '';
}

// 포모도로: "10분 집중", "수학 30분", "집중 시작" → 분과 할 일 이름을 나눈다
// "10분 집중"처럼 시간·집중 말만 있으면 이름은 비운다.
// ── 집중 끄기/켜기 가리기 ──
// 따옴표나 "~라는 제목으로" 안의 말은 제목이다 (그 안의 "그만", "꺼"는 끄라는 말이 아님).
// 끄는 말이 집중 낱말 "뒤"에 오면 끄기 ("집중 모드도 지워야지", "포모도로 그만"),
// "앞"에만 있고 뒤에 켜는 말이 있으면 켜기 ("노는시간 그만 집중모드 켜 줘" → 제목 "노는시간 그만"),
// 앞에만 있고 켜는 말도 없으면 되묻는다 ("노는시간 그만 집중모드").
const FO_WORD = /(포모도로|뽀모도로|포모|뽀모|집중\s*모드|집중\s*타이머|집중)/;
const FO_OFF = /(그만|끝|멈춰|멈추|멈춤|중지|꺼|끄|취소|종료|지워|지우|없애|해제|중단|스톱|stop)/i;
const FO_ON = /(시작|켜\s*줘|켜줘|켜(?=\s|$|고)|켜\s*봐|해\s*줘|해줘|하자|할래|할게|돌려|ㄱㄱ|고고|start)/i;
function focusTitle(t) {
  let m = /["“”'‘’「『]([^"“”'‘’「」『』]{1,40})["“”'‘’」』]/.exec(t);
  if (m) return { title: m[1].trim(), rest: t.replace(m[0], ' ').replace(/^\s*(?:이?라는|이란|라고)\s*(?:제목|이름)?\s*(?:으로|로|의)?\s*/, ' ').replace(/\s(?:이?라는|이란|라고)\s*(?:제목|이름)?\s*(?:으로|로|의)?(?=\s)/, ' ') };
  m = /^(.{1,30}?)\s*(?:이?라는|이란)\s*(?:제목|이름)\s*(?:으로|로|의)?\s+/.exec(t) || /(?:제목|이름)\s*(?:은|는|을|를)?\s*(.{1,30}?)\s*(?:으로|로)\s+(?=.*(?:집중|포모))/.exec(t);
  if (m) return { title: m[1].trim(), rest: t.replace(m[0], ' ') };
  return null;
}
function focusOnOff(t, { focusing = false } = {}) {
  if (!FO_WORD.test(t) || /예약|하루\s*종일|\d\s*시\s*(부터|에|까지)|내일|모레/.test(t)) return null; // 예약 말은 집중 예약 쪽에서
  const ttl = focusTitle(t);
  const body = ttl ? ttl.rest : t;
  const fw = FO_WORD.exec(body);
  if (!fw) return null;
  const before = body.slice(0, fw.index).trim();
  const after = body.slice(fw.index + fw[0].length);
  // 끄는 말이 뒤에 있으면 끄기. 단 켜는 말이 그보다 먼저 나오면 아님 ("집중 켜고 …")
  const offAt = after.search(FO_OFF);
  const onAt = after.search(FO_ON);
  const offAfter = offAt >= 0 && !/^\s*(시작|켜)/.test(after) && !(onAt >= 0 && onAt < offAt);
  if (offAfter) {
    return answer('pomodoro', '', { actions: ['pomodoro:stop'] });
  }
  const mins = /(\d{1,3})\s*분/.exec(t);
  if (ttl) return pomodoroAnswer(`${mins ? mins[0] + ' ' : ''}${ttl.title.replace(/\d{1,3}\s*분/g, ' ')} 집중 시작`, ttl.title);
  if (FO_OFF.test(before) && mins && !FO_OFF.test(after)) return pomodoroAnswer(t, before.replace(/\d{1,3}\s*분/g, ' ').replace(/\s+/g, ' ').trim()); // "게임 그만하기 30분 집중"
  if (FO_OFF.test(before)) {
    const task = before.replace(/^(나|이제|자|아|그럼)\s+/, '').trim();
    if (FO_ON.test(after) && !/^(그만|끝|이제\s*그만)/.test(task) && !/(고|하고|구)$/.test(task)) return pomodoroAnswer(t, task); // "노는시간 그만 집중모드 켜 줘"
    if (FO_ON.test(after)) return pomodoroAnswer(`${(/(\d{1,3})\s*분/.exec(t) || [''])[0]} 집중 시작`); // "그만 놀고 집중하자", "유튜브 끄고 집중모드 켜 줘"
    return answer('chat', `"${task}"${josa(task, '이라는', '라는').slice(task.length)} 제목으로 집중을 시작할까요, 아니면 집중을 끌까요?`, {
      choices: [{ label: `"${task.slice(0, 14)}" 집중 시작`, action: `pomo:start:${task.slice(0, 60)}` }, { label: focusing ? '지금 집중 끄기' : '집중 끄기', action: 'pomo:stop' }, { label: '취소', action: 'none' }]
    });
  }
  return null;
}

function pomodoroAnswer(text, fixedTask = null) {
  const m = String(text).match(/(\d{1,3})\s*분/);
  const h = String(text).match(/(\d{1,2}(?:\.\d)?)\s*시간(?:\s*(\d{1,2})\s*분)?|(?<![가-힣])(반)\s*시간/);
  const hm = h ? (h[3] ? 30 : Math.round(Number(h[1]) * 60) + (h[2] ? Number(h[2]) : 0)) : 0;
  const minutes = hm ? Math.min(180, hm) : m ? Math.min(180, Math.max(1, Number(m[1]))) : 0;
  const task = String(text)
    .replace(/(\d{1,2}(?:\.\d)?\s*시간|반\s*시간)(\s*\d{1,2}\s*분)?\s*(동안)?/g, ' ')
    .replace(/(\d{1,3})\s*분\s*(동안)?/g, ' ')
    .replace(/(^|\s)지금\s*부터(?=\s|$)/g, ' ')
    .replace(/포모도로|뽀모도로|포모|뽀모|타이머|집중\s*(시작|모드)?|공부\s*시작|시작(해\s*줘|해줘|하자|할게)?|켜\s*줘|켜줘|해\s*줘|해줘/g, ' ')
    .replace(/(^|\s)(하자|할래|할게|해야지|해야겠다|ㄱㄱ|고고|다시|좀)(?=\s|$)/g, ' ')
    .replace(/(^|\s)(지금|이제|바로|당장|좀)(?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ').trim().replace(/^(해|하기|할게|할래)$/, '').slice(0, 100);
  const actions = ['pomodoro:start', `task:${fixedTask != null ? fixedTask.slice(0, 100) : task}`];
  if (minutes) actions.push(`min:${minutes}`);
  return answer('pomodoro', '집중 시작.', { actions });
}

async function localAnswerOne(text, { todos = [], schedules = [], limits = [], weather = null, activeModules = [], hasKey = false, focusing = false, pendingAsk = null, lastDone = null }) {
  const t = text.trim();
  const has = (id) => activeModules.includes(id);
  const undo = undoLastIntent(t, { lastDone, todos, schedules });
  if (undo) return undo;
  if (has('schedule')) {
    const removeDaily = dailyScheduleDeleteIntent(t, schedules);
    if (removeDaily) return removeDaily;
  }
  if (has('memo')) {
    const writingTable = longWritingTableIntent(t);
    if (writingTable) return writingTable;
  }

  // 집중 예약 끄기: "집중 예약 꺼 줘", "막은 거 풀어 줘", "차단 해제"
  if (t.length <= 25 && /(집중\s*예약|차단|막은\s*(거|것|사이트)|덮는\s*(거|것))\s*(좀\s*)?(취소|꺼|끄|풀어|풀기|해제|그만|없애)\s*(줘|주라|줄래|주세요)?\s*[.!~]*$/.test(t)) return answer('chat', '', { actions: ['focusplan:off'] });

  // 조건 알림: "비 오면 알려 줘", "영하로 떨어지면 말해 줘", "비 알림 꺼 줘"
  if (!t.startsWith('/')) {
    const ra = repeatAlarmIntent(t);
    if (ra) return ra;
    const w = watchIntent(t);
    if (w) return w;
  }

  // 할 일 끝내기·지우기 ("장보기 다 했어", "우산 챙기기 지워 줘"): 실제 할 일 목록에 있는 것만
  if (!t.startsWith('/') && has('todo')) {
    const e = todoEditIntent(t, todos);
    if (e) return e;
  }
  // 체크 부탁 ("내일 아침에 일어나서 물 마시는지 체크해 줘")
  if (!t.startsWith('/') && has('todo')) {
    const c = checkIntent(t);
    if (c) return c;
  }
  // 공휴일·연휴 ("다음 연휴 언제야", "추석 언제야")
  if (!t.startsWith('/')) {
    const h = holidayIntent(t);
    if (h) return h;
  }
  // 기간 일정 ("내일부터 일주일 동안 3시~4시 운동", "이번 주 내내 8시 헬스") → 그 기간 매일 같은 시간
  if (!t.startsWith('/') && has('schedule')) {
    const p = periodIntent(t);
    if (p) return p;
  }
  // 반복 고정 일정 ("매주 월요일 9시 회의", "평일 9시~6시 알바")
  if (!t.startsWith('/') && has('schedule')) {
    const r = recurringIntent(t);
    if (r) return r;
  }

  // 방금 "15분 동안 뭐 할 거예요?"라고 물어봤다면 → 이 답으로 이어서 시작
  if (pendingAsk?.seconds && Date.now() - (pendingAsk.at || 0) < 3 * 60000 && !t.startsWith('/') && !parseDuration(t) && t.length <= 30) {
    if (/^(아니|아냐|됐|괜찮|취소|ㄴㄴ|안\s*해|없어)/.test(t)) return answer('chat', '확인. 필요하시면 부르십시오.', { actions: ['ask:clear'] });
    const len = formatDuration(pendingAsk.seconds);
    if (/(타이머|알람|알림|시간만|그냥|라면|요리|빨래|낮잠|휴식|쉬)/.test(t)) {
      const label = t.replace(/타이머|알람|알림|시간만|그냥|맞춰\s*줘|해\s*줘|요|으로|로/g, ' ').replace(/\s+/g, ' ').trim();
      return answer('timer', '', { actions: ['ask:clear', 'timer:start', `sec:${pendingAsk.seconds}`, `label:${label}`] });
    }
    const task = t.replace(/(할\s*거|할게|할래|하려고|해야\s*해|해야\s*돼|공부|집중|요)$/g, '').trim() || t;
    return answer('pomodoro', '', { actions: ['ask:clear', 'pomodoro:start', `task:${task.slice(0, 100)}`, `min:${Math.max(1, Math.round(pendingAsk.seconds / 60))}`], note: len });
  }

  // 집중 중에 "이 사이트 과제에 필요해", "유튜브도 공부에 써야 돼" → 이번 집중 동안만 열기
  if (focusing && !t.startsWith('/')) {
    const site = focusAllowSite(t);
    if (site) return answer('pomodoro', '', { actions: [`focus:allow:${site}`] });
  }

  // 즐겨찾기: "메모 즐찾 추가", "타이머 즐겨찾기에서 빼 줘" (기능 이름이 같이 있을 때만. "즐겨찾기 정리"는 북마크 쪽)
  if (!t.startsWith('/') && FAV_WORD.test(t) && t.length <= 40) {
    const r = favIntent(t);
    if (r) return r;
  }

  // 다운로드 지우기: "아까 다운받은 거 지워 줘" → 찾아서 카드에 보여 주고, 지우기는 사용자가 확인한 뒤에만
  if (!t.startsWith('/')) {
    const dl = downloadIntent(t);
    if (dl) return dl;
    const pageSearch = /^(지금\s*열려\s*있는\s*창에?|현재\s*열린\s*창에?|열려\s*있는\s*창에)\s*(.+?)\s*(?:쳐\s*줘|입력해\s*줘|검색해\s*줘|찾아\s*줘|쳐|입력|검색)[.!~ ]*$/.exec(t);
    if (pageSearch?.[2]?.trim()) return answer('chat', '열린 창의 검색칸에 입력했습니다.', { actions: [`page:search:${pageSearch[2].trim().slice(0, 80)}`] });
    const site = siteIntent(t); // "네이버 켜 줘", "쿠팡에서 휴지 찾아 줘"
    if (site) return site;
  }

  // 메모 (메모라는 말 없이): "적어 둬 우산 반납", "택배함 비번 0423 기억해 줘"
  if (has('memo') && !t.startsWith('/') && t.length <= 80) {
    const m = /^(?:적어\s*(?:둬|놔|줘)|기억해\s*(?:둬|줘))\s*[:：]?\s*(.+)$/.exec(t) || /^(.+?)\s*(?:라고\s*|이라고\s*)?(?:적어\s*(?:둬|놔|줘)|기억해\s*(?:둬|줘)|까먹지\s*않게\s*(?:해\s*줘|적어))[.!~ ]*$/.exec(t);
    const body = m && m[1].trim().replace(/^메모(에|로)?\s+/, '');
    // "내일 3시 치과 적어 줘", "금요일 2시부터 4시까지 회의 적어줘" → 시간이 있으면 메모가 아니라 할 일·일정으로 (전에는 메모로 갔다)
    if (body && !/^메모/.test(m[1].trim()) && (findTimeRange(body) || findTime(body).time) && !/비번|비밀번호|번호|코드|주소|계좌/.test(body)) {
      const r = await localAnswerOne(body, { todos, schedules, limits, weather, activeModules, hasKey, focusing, pendingAsk });
      if (r && (r.todos?.length || r.schedules?.length)) return r;
    }
    if (body && body.length >= 3 && !/^(나|날|저|이거|그거|그것|이것)$/.test(body)) {
      return answer('memo', '메모에 기록했습니다. 잘못 들어갔으면 ✕로 지우십시오.', { actions: [`memo:add:${body.slice(0, 2000)}`] });
    }
  }

  // 타이머: "라면 3분 타이머", "10분 뒤에 알려 줘", "타이머 꺼"
  if (!t.startsWith('/')) {
    if (/(타이머|알람)\s*(꺼|끄|멈춰|그만|취소|중지)/.test(t)) return answer('timer', TIMER_LINES.stopped, { actions: ['timer:stop'] });
    if (parseDuration(t) && /(타이머|알람|(뒤|후|있다가)\S*\s.{0,20}?(알려|불러|깨워|말해)|재\s*줘|재\s*봐|재\s*줄래|맞춰\s*줘)/.test(t)) return timerAnswer(t);
    // 시간만 덜렁 ("15분", "1시간 반") → 뭐 할지 되묻기
    if (/^\s*((\d+(\.\d+)?)\s*(시간|분|초)\s*(반)?\s*)+(동안|만|정도)?\s*[?!.~]*$/.test(t)) {
      const sec = parseDuration(t);
      const len = formatDuration(sec);
      return answer('chat', TIMER_LINES.ask(len), {
        actions: [`ask:set:${sec}`],
        choices: [
          { label: `${len} 집중`, action: `ask:pomo:${sec}` },
          { label: `${len} 타이머`, action: `ask:timer:${sec}` },
          { label: '괜찮아', action: 'ask:none' }
        ]
      });
    }
    // 시각만 덜렁 ("3시", "오후 5시 반") → 뭐 있는지 되묻기
    const tm = /^\s*((오전|오후|아침|저녁|밤|낮)\s*)?\d{1,2}\s*시(\s*\d{1,2}\s*분|\s*반)?\s*[?!.~]*$/.exec(t);
    if (tm) return answer('chat', TIMER_LINES.askTime(t.replace(/[?!.~]/g, '').trim()));
  }

  // ── 탭 볼륨 · 다크 모드 ──
  if (!t.startsWith('/')) {
    const vol = volumeIntent(t);
    if (vol) return vol;
    const bl = blueIntent(t);
    if (bl) return bl;
    const th = themeIntent(t);
    if (th) return th;
  }
  // ── 공부 ──
  if (!t.startsWith('/')) {
    const c = calcFromChat(t);
    if (c) return calcReply(c);
    const u = unitFromChat(t);
    if (u) return unitReply(u);
    if (/퀴즈|문제\s*(내|풀)/.test(t) && /(내\s*줘|내줘|내\s*봐|낼래|풀래|하자|해\s*줘|해줘|시작|줘|그만|끝)/.test(t)) return quizAnswer(t);
    if (/^(오늘의?\s*(영\s*)?단어|(영\s*)?단어\s*추천)/.test(t)) return answer('vocab', '', { actions: ['vocab:today'] });
    const vw = /^([a-zA-Z][a-zA-Z' -]{0,40}?)\s*(?:\(([^)]*)\))?\s*(?:을|를)?\s*단어장에?\s*(저장|넣어|추가|담아)/.exec(t);
    if (vw) return answer('vocab', '', { actions: [`vocab:add:${vw[1].trim()}|${vw[2] || ''}`] });
    if (/^(단어장|단어\s*복습)/.test(t)) return answer('vocab', '', { actions: ['vocab:today'] });
    if (/디데이|d-?day/i.test(t)) return ddayAnswer(t.replace(/디데이|d-?day/ig, ' ').replace(/(로|으로)?\s*(만들어|추가|등록|저장|넣어|설정|해)\s*(줘|주라)?/g, ' '));
    if (/글자\s*수|글자수|몇\s*자/.test(t) && t.length < 25) return answer('charcount', '글자 수 세기를 열었습니다. 글을 붙여 넣으면 바로 셉니다.');
    if (/(출처|참고\s*문헌|인용)\s*(만들|써|달|정리)/.test(t)) return answer('cite', '출처 만들기를 열었습니다. 지금 보고 있는 페이지로 APA·MLA·한국식을 만들어 두었습니다.');
    if (/^오답\s*노트/.test(t)) return answer('wrongnote', '오답노트를 열었습니다. "＋ 오답 적기"로 틀린 문제를 적어 두십시오.');
    if (/단위\s*(변환|바꾸)/.test(t)) return answer('units', '단위 변환을 열었습니다. "5마일 몇 km"처럼 말씀하셔도 됩니다.');
    if (/(오늘|이번\s*주)?\s*(공부|집중)\s*(얼마나|몇\s*(분|시간))|공부\s*기록/.test(t)) return answer('studylog', '', { actions: ['study:report'] });
  }

  // 슬래시 명령어가 가장 먼저
  if (t.startsWith('/')) return slashCommand(t, { todos, schedules, limits, weather, activeModules, hasKey });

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
        return answer('exchange', `${r.amount.toLocaleString('ko-KR')} ${r.from}는 약 ${r.value.toLocaleString('ko-KR', { maximumFractionDigits: 2 })} ${r.to}입니다. (${r.date} 환율${r.stale ? ', 오프라인이라 옛 값' : ''})`);
      }
      return answer('exchange', `환율을 못 가져왔어요. ${r.reason}`);
    }
  }

  // 가계부: "점심 9000", "커피 4,500원" → 가계부 스위치가 켜져 있으면 바로 기록, 아니면 가계부/메모 중 물어보기
  if (/^(이번\s*달|이달|요번\s*달)?\s*(얼마\s*썼|지출|가계부)/.test(t) && t.length <= 20) return answer('ledger', '', { actions: ['ledger:month'] });
  {
    const lm = /^(.*?)\s*(에|에는|엔|때)?\s*(얼마\s*(썼|씀|나갔|들었|들었지|썼지|썼더라)|지출\s*(얼마|알려|보여))/.exec(t);
    if (lm && t.length <= 30 && !/이번\s*달|이달|요번\s*달|한\s*달/.test(lm[1])) {
      let from = '', to = '', rest = lm[1];
      const wk = /(지난|저번|이번|요번)\s*주/.exec(rest);
      if (/어제/.test(rest)) { from = to = addDays(todayStr(), -1); rest = rest.replace(/어제/, ''); }
      else if (/그제|그저께/.test(rest)) { from = to = addDays(todayStr(), -2); rest = rest.replace(/그제|그저께/, ''); }
      else if (/오늘/.test(rest)) { from = to = todayStr(); rest = rest.replace(/오늘/, ''); }
      else if (/지난\s*달|저번\s*달/.test(rest)) { const d = new Date(todayStr() + 'T00:00:00'); d.setDate(0); to = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; from = to.slice(0, 8) + '01'; rest = rest.replace(/지난\s*달|저번\s*달/, ''); }
      else if (wk) {
        const wd = new Date(todayStr() + 'T00:00:00').getDay();
        from = addDays(todayStr(), -((wd + 6) % 7) - (/지난|저번/.test(wk[1]) ? 7 : 0)); to = /지난|저번/.test(wk[1]) ? addDays(from, 6) : todayStr();
        rest = rest.replace(wk[0], '');
      }
      const kw = rest.replace(/(에|에서|으로|로|는|은|때|에는)$/g, '').replace(/\s+/g, ' ').trim();
      if (from && kw.length <= 10) return answer('ledger', '', { actions: [`ledger:range:${from}|${to}|${kw}`] });
    }
  }
  {
    const ex = !/^메모/.test(t) && parseExpense(t); // "메모 정류장 번호 3412"는 메모
    if (ex) {
      const { direct } = await loadLedgerSettings();
      return answer('ledger', '', { actions: [`ledger:${direct ? 'add' : 'ask'}:${ex.amount}|${ex.text}`] });
    }
  }

  // 영어 단어 뜻 ("serendipity 뜻", "hi가 뭔뜻이지?")
  if (has('dictionary')) {
    // "사전에서 hello 찾아줘" → 카드만 열지 말고 바로 찾는다
    const look = /^(?:영어\s*)?(?:단어\s*)?사전\s*(?:에서|에|으로)?\s*([a-zA-Z][a-zA-Z' -]{0,40}?)\s*(?:이라는\s*단어\s*|을|를)?\s*(?:좀\s*)?(?:찾아|검색|쳐|알려)\S*(?:\s*줘)?[.!~]*$/.exec(t)
      || /^([a-zA-Z][a-zA-Z' -]{0,40}?)\s*(?:을|를)?\s*(?:영어\s*)?사전\s*(?:에서|에)\s*(?:좀\s*)?(?:찾아|검색|쳐|알려)\S*(?:\s*줘)?[.!~]*$/.exec(t);
    if (look) {
      const r = await lookupWord(look[1]);
      if (!r.ok) return answer('dictionary', r.reason);
      return answer('dictionary', `${r.word} ${r.phonetic}\n${r.meanings.map((x) => `· (${x.part}) ${x.def}`).join('\n')}${r.ko ? `\n→ ${r.ko}` : ''}`);
    }
    const m = /^([a-zA-Z][a-zA-Z' -]{0,40}?)\s*(?:(?:이|가|은|는)\s*)?(?:(?:무슨|뭔)\s*)?뜻(?:이|은|는)?(?:야|이지|인가요?|인지|이야|일까)?[?？.!~]*$/.exec(t)
      || /^([a-zA-Z][a-zA-Z' -]{0,40}?)\s*(이|가)?\s*(뜻|무슨\s*뜻|뭐야|의미)/.exec(t);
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


  // 판에 없는 웹페이지 도구 · 리포트
  const pt = pageToolIntent(t);
  if (pt) return pt;

  // 숨은 기능 열기
  for (const [re, id, reply] of OPEN_WORDS) {
    if (id === 'downloads' && DL_ASK.test(t)) continue; // "다운로드 받는 법", "다운로드 왜 느려" 는 AI에게
    if (has(id) && re.test(t) && t.length <= 30) return answer(id, reply);
  }

  // 호감도: 수치는 비공개, 올려 달라는 요청은 무시 (AI에도 보내지 않는다)
  if (/호감도|친밀도|애정도|우정도|단짝\s*(으로|되게|만들)|친해지게\s*(해|만들)/.test(t)) {
    return answer('chat', /(올려|높여|올리|높이|채워|최대|맥스|max|만들|해\s*줘|되게)/i.test(t)
      ? '해당 요청은 처리하지 않습니다.'
      : '해당 정보는 비공개입니다.');
  }

  // 인사·감사
  if (t.length <= 12 && /^(안녕|하이|hi|hello|ㅎㅇ|반가)/i.test(t)) {
    return answer('chat', '기동 확인. 용건을 말씀하십시오. 할 일이나 일정은 바로 기록합니다.');
  }
  if (t.length <= 15 && /(고마워|고맙|감사|ㄱㅅ|땡큐)/.test(t)) return answer('chat', '평가 수신. …업무입니다. 필요하시면 부르십시오.');

  // 도움말
  if (/(뭐\s*할\s*수\s*있|도움말|기능\s*(알려|뭐))/.test(t)) {
    return answer('chat', '할 일, 일정, 집중, 메모, 단어장, 색 추출은 위 기능 판에 있습니다. 읽기 모드, 형광펜, 클립보드 기록, 오늘의 리포트처럼 가끔 쓰는 건 말만 하면 꺼내 드려요. 전체는 /도움 으로 볼 수 있습니다.');
  }

  // 포모도로 멈추기: "집중 모드 그만", "포모도로 꺼 줘" (예전에는 "그만"을 할 일 이름으로 보고 새로 시작했음)
  // 끄기·켜기 가리기: "집중 모드도 지워야지"는 끄기, "'노는시간 그만'이라는 제목으로 집중 모드 켜 줘"는 켜기, 애매하면 되묻는다
  if (has('pomodoro')) { const fo = focusOnOff(t, { focusing }); if (fo) return fo; }
  // 포모도로 시작 (데이터를 바꾸지 않는 동작이라 바로 시작)
  if (has('pomodoro') && !FP_DAY.test(t) && !findTimeRange(t) && !/\d\s*시\s*(부터|에)/.test(t) && (/(포모도로|뽀모도로|집중\s*(시작|모드))/.test(t)
      || /^\s*\d{1,3}\s*분\s*(동안\s*)?(집중|공부)/.test(t)
      || /^\s*(\d{1,2}\s*시간(\s*\d{1,2}\s*분|\s*반)?|반\s*시간)\s*(동안\s*)?집중/.test(t)
      || /^\s*집중\s*\d{1,3}\s*분\s*(만|동안)?\s*[!.~]*$/.test(t)
      || /^(나\s*)?(이제\s*)?(집중|공부)\s*(할래|할게|하자|시작|모드|ㄱ+)\s*(\d{1,3}\s*분)?\s*[!.~]*$/.test(t)
      || /\d{1,3}\s*분.{0,30}(집중|공부)\s*(시작|할게|할래|하자|해야지|해야겠다)?\s*[!.~]*$/.test(t))) {
    return pomodoroAnswer(t);
  }

  // 페이지 요약은 동의가 필요해서 버튼으로 안내
  if (/요약/.test(t) && /(페이지|이\s*글|이거|사이트|기사)/.test(t)) {
    return answer('chat', '', { panel: 'summarize' });
  }

  // 날씨 묻기
  if (has('weather') && /(날씨|기온|몇\s*도|추워|더워|춥|덥|우산|패딩|외투|겉옷|뭐\s*입|비\s*(와|오|올))/.test(t) && t.length <= 25 && !COMPLEX.test(t) && !/(메모|적어|기억해)/.test(t)) {
    if (!weather) return answer('weather', '아직 날씨 정보를 수신하지 못했습니다. 잠시 후에 다시 물어보십시오.');
    const w = describeWeather(weather.current.code);
    let tip = '';
    if (weather.today.rain >= 50) tip = ' 비 올 수 있으니 우산 챙기십시오.';
    else if (weather.today.min <= 0) tip = ' 많이 추우니 따뜻하게 입으십시오.';
    return answer('weather', `지금 ${josa(weather.city, '은', '는')} ${weather.current.temp}°C, ${w.text}입니다. 최고 ${weather.today.max}°, 최저 ${weather.today.min}°입니다.${tip}`);
  }

  // 할 일 묻기 ("오늘 할 일 뭐야", "내일 뭐 해야 돼?")
  if (has('todo') && /(할\s*일|투두|todo|뭐\s*해야)/i.test(t) && /(뭐|알려|보여|있어|목록|\?)/.test(t) && !/(추가|넣어)/.test(t)) {
    const { date } = findDate(t);
    const list = todos.filter((x) => x.date === date && !x.done)
      .sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));
    const day = dayLabel(date);
    if (!list.length) return answer('todo', `${josa(day, '은', '는')} 남은 할 일이 없습니다.`);
    return answer('todo', `${day} 남은 할 일은 ${list.length}개입니다.\n` + list.map((x) => `· ${x.time ? x.time + ' ' : ''}${x.text}`).join('\n'));
  }

  // 날짜로 묻기 ("금요일에 뭐 있어", "다음 주 월요일 일정", "이번 주 일정 알려 줘"): 할 일 + 고정 일정 함께
  if ((has('schedule') || has('todo')) && /(뭐\s*(있|해야|하지|해)|일정|스케줄|약속|할\s*일)/.test(t) && /(뭐|알려|보여|있어|있나|있냐|있음|\?|어때)/.test(t) && !/(고정|추가|넣어|잡아|기록)/.test(t)) {
    const week = /(이번|다음|담|요번)\s*주(?!\s*[일월화수목금토]요일)/.exec(t);
    const ex = findDateExprs(t);
    if (week || (ex.length && !/^(오늘|내일|모레)$/.test(ex[0].text))) {
      const line = (date) => {
        const td = todos.filter((x) => x.date === date && !x.done).map((x) => `${x.time ? x.time + ' ' : ''}${x.text}`);
        const sc = schedulesOn(schedules, date).map((s) => `${s.start ? s.start + (s.end ? '~' + s.end : '') : '종일'} ${s.title}`);
        return [...sc, ...td];
      };
      if (week) {
        let mon = todayStr();
        const wd = new Date(mon + 'T00:00:00').getDay();
        mon = addDays(mon, -((wd + 6) % 7) + (/다음|담/.test(week[1]) ? 7 : 0));
        const rows = [];
        for (let i = 0; i < 7; i++) {
          const d = addDays(mon, i);
          if (d < todayStr()) continue;
          const l = line(d);
          if (l.length) rows.push(`${formatKo(d)}\n` + l.map((x) => `· ${x}`).join('\n'));
        }
        const name = /다음|담/.test(week[1]) ? '다음 주' : '이번 주';
        return answer('schedule', rows.length ? `${name} 일정과 할 일입니다.\n` + rows.join('\n') : `${josa(name, '은', '는')} 잡힌 일정이나 할 일이 없습니다.`);
      }
      const d = ex[0].date, l = line(d);
      return answer('schedule', l.length ? `${formatKo(d)} 일정과 할 일입니다.\n` + l.map((x) => `· ${x}`).join('\n') : `${formatKo(d)}에는 잡힌 일정이나 할 일이 없습니다.`);
    }
  }

  // 일정 묻기
  if (has('schedule') && /(달력|캘린더)/.test(t) && /(보여|열어|띄워|확인|봐)/.test(t)) {
    return answer('schedule', '고정 일정 카드를 열었습니다.', { sure: true });
  }
  if (has('schedule') && /(일정|스케줄|약속)/.test(t) && /(뭐|알려|보여|있어|있나|있냐|있음|\?)/.test(t) && !/(고정|추가|넣어)/.test(t)) {
    const { date } = findDate(t);
    const list = schedulesOn(schedules, date);
    const day = dayLabel(date);
    if (!list.length) return answer('schedule', `${josa(day, '은', '는')} 고정 일정이 없습니다.`);
    return answer('schedule', `${day} 일정입니다.\n` + list.map((s) => `· ${s.start ? s.start + (s.end ? '~' + s.end : '') : '종일'} ${s.title}`).join('\n'));
  }

  // 사이트 시간 제한 ("오늘 유튜브 1시간만", "인스타 30분")
  if (has('limiter') && !COMPLEX.test(t.replace(/까지/, ''))) {
    const name = Object.keys(SITE_NAMES).find((k) => t.toLowerCase().includes(k));
    const dur = /(\d+)\s*(시간|분)(\s*(\d+)\s*분)?/.exec(t);
    if (name && dur) {
      const minutes = dur[2] === '시간' ? Number(dur[1]) * 60 + Number(dur[4] || 0) : Number(dur[1]);
      const site = normalizeSite(SITE_NAMES[name]);
      if (site && minutes >= 1 && minutes <= 1440) {
        return answer('limiter', `${site}을 ${/오늘/.test(t) ? '오늘은 ' : '하루 '}${minutes}분으로 제한했습니다. 변경은 아래 목록에서 하십시오.`, {
          limits: [{ site, minutes, todayOnly: /오늘/.test(t) }]
        });
      }
    }
  }

  // 메모 ("메모: 우유 사기", "비밀번호 힌트는 고양이 메모해 줘")
  if (has('memo')) {
    // "메모 긴글 제목 강아지", "메모에서 긴글 제목 강아지로 열어 줘"
    const writingTitle = /^메모(?:에|에서)?\s*(?:긴\s*글\s*)?제목\s*[:：]?\s*(.+?)\s*(?:로|으로)?\s*(?:열어|켜|만들어|생성)?\s*(?:줘|줄래|주세요)?[.!~ ]*$/.exec(t);
    if (writingTitle?.[1]?.trim()) {
      return answer('memo', '', { actions: [`writing:new:${writingTitle[1].trim().slice(0, 80)}`] });
    }
    // 표 생성 요청은 할 일이 아니라 메모로 보낸다. 기존 표 가져오기 기능도 그대로 연동한다.
    if (/긴\s*글|메모|글/.test(t) && /표|테이블/.test(t)) {
      const vertical = /세로\s*(?:로)?\s*(.+?)(?:\s+(?:이렇게|이름대로|제목대로)\s*)?(?:표\s*(?:만들|생성|넣|추가)|표(?:를|도)?\s*(?:만들|생성|넣|추가))/.exec(t);
      if (vertical?.[1]) {
        const headers = vertical[1]
          .replace(/(?:만들어\s*줘|만들어줘|생성해\s*줘|넣어\s*줘|만들어|생성해|넣어)\s*$/, '')
          .replace(/\s*(?:이렇게|이름대로|제목대로)\s*$/, '')
          .split(/[\s,，、]+/)
          .filter(Boolean);
        if (headers.length) return answer('memo', `${headers.join(', ')} 항목을 세로로 만든 표입니다.`, { actions: [`table:vertical:${headers.join('|')}`] });
      }
      const horizontal = /가로\s*(?:로)?\s*(.+?)(?:\s+(?:이렇게|이름대로|제목대로)\s*)?(?:표\s*(?:만들|생성|넣|추가)|표(?:를|도)?\s*(?:만들|생성|넣|추가))/.exec(t);
      if (horizontal?.[1]) {
        const headers = horizontal[1]
          .replace(/(?:만들어\s*줘|만들어줘|생성해\s*줘|넣어\s*줘|만들어|생성해|넣어)\s*$/, '')
          .replace(/\s*(?:이렇게|이름대로|제목대로)\s*$/, '')
          .split(/[\s,，、]+/)
          .filter(Boolean);
        if (headers.length) return answer('memo', `${headers.join(', ')} 열을 가로로 만든 표입니다.`, { actions: [`table:headers:${headers.join('|')}`] });
      }
      const size = /(\d{1,2})\s*(?:x|X|×|\*|~|\/|:|,|곱하기|대|by)\s*(\d{1,2})/.exec(t)
        || /(\d{1,2})\s*행\s*(\d{1,2})\s*열/.exec(t)
        || /(\d{1,2})\s*줄\s*(\d{1,2})\s*(?:칸|열)/.exec(t);
      if (size) return answer('memo', '메모에 표를 만들었습니다.', { actions: [`table:create:${size[1]}x${size[2]}`] });
      return answer('memo', '', { actions: ['table:pick'] });
    }
    // "스크린샷 메모", "화면 캡처해 줘"
    if (/^(화면\s*)?(스크린\s*샷|캡[처쳐])(\s*메모)?\s*(해\s*줘|찍어\s*줘|해|좀|할래)?[.!~ ]*$/.test(t)) return answer('memo', '', { actions: ['memo:shot'] });
    if (/^메모\s*(좀\s*)?(보여|열어|목록|뭐|봐|볼래|확인|띄워|꺼내)/.test(t) || /^(내\s*)?메모\s*(뭐\s*)?있(어|나|냐)/.test(t)) return answer('memo', '메모 카드를 열었습니다.');
    const m = /^메모\s*[:：]?\s*(.+)$|^(.+?)\s*(?:라고\s*)?메모\s*(?:해\s*(?:줘|둬|놔)?|해|좀)?[.!~ ]*$/.exec(t);
    const body = m && (m[1] || m[2] || '').trim();
    if (body && body.length >= 2) {
      return answer('memo', '메모에 기록했습니다. 잘못 들어갔으면 ✕로 지우십시오.', { actions: [`memo:add:${body.slice(0, 2000)}`] });
    }
  }

  // 시간 범위 + 할 일 ("내일 3시부터 4시 공부", "금요일 2시~4시 반 그림 그리기") → 그날 일정 (시작~끝)
  // 예전에는 앞 시간만 읽어서 "4시 공부"가 제목이 됐다
  if (has('todo') && t.length <= 50 && !/[?？]|뭐|언제|어때|있어|있나|알려/.test(t) && !/주마다|매주|마다|격주|매일|그리고|여행/.test(t)) {
    const rg0 = findTimeRange(t);
    const d = rg0 ? findDate(rg0.rest) : null;
    const rg = rg0 && { ...rg0, rest: d.rest };
    if (rg) {
      const body = toTodoText(rg.rest
        .replace(/(고정\s*)?(일정|스케줄)\s*(으로|에|로)?\s*(추가|넣어|등록|잡아)\S*(\s*줘)?|(할\s*일에?\s*)?(추가해\s*줘?|넣어\s*줘?)|(잡아|넣어|적어|등록해)\s*(줘|주라|줄래|주세요|둬)\s*[.!~]*$/g, ' ')
        .replace(/(^|\s)(에는|에|엔|쯤|부터|까지|사이에?|동안)(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim())
        .replace(/\s*(볼|갈|할)\s*(거야|꺼야|거임|끼다|기다|란다|래|게)$/, (m0, v) => ({ 볼: ' 보기', 갈: ' 가기', 할: '' }[v]))
        .replace(/\s*(하그라|해라|하자|할게|할래|해\s*줘|해|하기)$/, '').trim(); // "공부 하기" → "공부"
      if (body && body.length >= 2 && !/^\d/.test(body)) {
        return answer('schedule', `${formatKo(d.date)} ${rg.start}~${rg.end} "${body}" 넣었습니다. 잘못 들어갔으면 ✕로 지우십시오.`, {
          schedules: [{ type: 'date', title: body.slice(0, 60), date: d.date, start: rg.start, end: rg.end }]
        });
      }
    }
  }

  // 시간 + 할 일 ("5시에 강아지랑 산책", "내일 3시 치과", "저녁 7시 반 운동")
  // 묻는 말이나 반복·여러 날 같은 복잡한 말이 아니면 AI 없이 바로 넣는다
  if (has('todo') && t.length <= 40 && !/[?？]|뭐|언제|어때|알려|있어|있나/.test(t) &&
      !/주마다|매주|마다|전날|까지|그리고|여행|준비/.test(t)) { // 요일·다음 주·N일 뒤는 date-parse.js 가 계산
    const d = findDate(t);
    if (d.date !== todayStr() && d.rest.trim().length >= 2 && !findTime(d.rest).time && !/^(나|저|내가|제가)\s*고\s*$/.test(d.rest)) {
      const body = toTodoText(d.rest.replace(/^(나|저|내가|제가)\s+/, '').replace(/(에|에는)\s*$/g, '').trim());
      if (body && body.length >= 2) return answer('todo', `${formatKo(d.date)}에 "${body}" 기록했습니다. 잘못 들어갔으면 ✕로 지우십시오.`, {
        todos: [{ date: d.date, time: '', text: body }]
      });
    }
    // "3시랑 5시에 회의" → 같은 제목 두 개
    const two = new RegExp(`^\\s*(${T_ONE})\\s*(?:이랑|랑|하고|,|와|과|이나|나)\\s*(${T_ONE})\\s*(?:에는|에)?\\s+(.+)$`).exec(d.rest);
    if (two) {
      const a = findTime(two[1]).time, b = findTime(two[2]).time, text = toTodoText(two[3].trim());
      if (a && b && text.length >= 2) return answer('todo', `${dayLabel(d.date)} ${a}, ${b}에 "${text}" 기록했습니다. 잘못 들어갔으면 ✕로 지우십시오.`, { todos: [{ date: d.date, time: a, text }, { date: d.date, time: b, text }] });
    }
    // 시간이 여러 개면 시간마다 따로 ("내일 9시 회의 11시 팀플" → 09:00 회의, 11:00 팀플)
    const many = splitByTime(d.rest).map((p) => { const x = findTime(p); return { time: x.time, text: toTodoText(x.rest.replace(/(^|\s)(에는|에|쯤)(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim()) }; });
    if (many.length >= 2 && many.every((x) => x.time && x.text.length >= 2 && !/^\d/.test(x.text))) {
      return answer('todo', `${dayLabel(d.date)} ${many.map((x) => `${x.time} "${x.text}"`).join(', ')} 기록했습니다. 잘못 들어갔으면 ✕로 지우십시오.`, {
        todos: many.map((x) => ({ date: d.date, time: x.time, text: x.text }))
      });
    }
    const tm = findTime(d.rest);
    if (tm.time) {
      const body = toTodoText(tm.rest.replace(/^\s*(에는|에|쯤|부터)\s*/, '').replace(/\s+(에는|에)\s+/, ' ')
        .replace(/(할\s*일에?\s*)?(추가해\s*줘?|넣어\s*줘?)/, ''));
      if (body && body.length >= 2) {
        return answer('todo', `${dayLabel(d.date)} ${tm.time}에 "${body}" 기록했습니다. 잘못 들어갔으면 ✕로 지우십시오.`, {
          todos: [{ date: d.date, time: tm.time, text: body }]
        });
      }
    }
    if (!tm.time && /하려고|할\s*거야|할래|예정/.test(d.rest)) {
      const body = toTodoText(d.rest.replace(/(에|에는)\s*/g, ' ').replace(/(하려고|할\s*거야|할래|예정).*$/, '').trim());
      if (body && body.length >= 2) {
        return answer('todo', `${dayLabel(d.date)}에 "${body}" 기록했습니다. 잘못 들어갔으면 ✕로 지우십시오.`, {
          todos: [{ date: d.date, time: '', text: body }]
        });
      }
    }
  }

  // 간단한 할 일 추가 ("오늘 4시 상담 가야 해", "내일 숙제 해야 돼")
  if (has('todo') && !/주마다|매주|마다|그리고|하고\s|[?？]|뭐|보니|겠다|겠네|ㄹ까/.test(t) && /(해야|가야|봐야|사야|만나야|먹어야|챙겨야|내야|보내야|받아야|써야|찾아야|갚아야|읽어야|들러야|기로\s*했|추가해|넣어|(할\s*일|투두)에?\s*추가)/.test(t) && t.length <= 40) {
    const d = findDate(t);
    const tm = findTime(d.rest);
    const body = toTodoText(tm.rest.replace(/((할\s*일|투두)\s*(에|으로|로)?\s*)?(추가\s*(해\s*줘?|해|좀|ㄱ)?|넣어\s*줘?)\s*$/, ''));
    if (body && body.length >= 2) {
      const when = d.date === todayStr() && !tm.time ? "" : `${formatKo(d.date)}${tm.time ? ' ' + tm.time : ''}에 `;
      return answer('todo', when ? `${when}"${body}" 기록했습니다. 잘못 들어갔으면 ✕로 지우십시오.` : `할 일에 기록했습니다. 잘못 들어갔으면 ✕로 지우십시오.`, {
        todos: [{ date: d.date, time: tm.time, text: body }]
      });
    }
  }

  // 맞장구·웃음·짧은 감탄 ("ㅋㅋ", "ㅇㅇ", "오", "?", 이모지만)은 AI에게 보내지 않는다 (요청 낭비)
  const bare = t.replace(/[\s.,!?~^;:'"…ㅡ\-()]/g, '');
  if (!bare || /^[ㄱ-ㅎㅏ-ㅣ]+$/.test(bare) || /^\p{Extended_Pictographic}+$/u.test(bare)
      || /^(응|웅|어|오|와|헐|대박|좋아|좋네|그래|알겠어|알았어|오키|오케이|ok|okay|넵|네|예|아하|음|흠|굿|nice|good)$/i.test(bare)) {
    const lines = ['확인. 용건이 있으면 말씀하십시오.', '수신했습니다.', '대기 중입니다. 할 일이나 일정을 말씀하시면 기록하겠습니다.'];
    return answer('chat', lines[bare.length % lines.length]);
  }

  return null; // 코드로 처리 못 함 → AI에게
}


// ── 집중 예약: "내일 하루종일 그림 그려야 하는데 노래 말고 다른 탭 켜면 다 꺼 줘" ──
// 정해진 시간 동안 허용한 사이트 말고 모든 웹페이지를 덮는다 (content/overlay.js 의 strictFocus, kind 'window').
// 여기서는 말만 읽어 계획을 만든다. 확인 카드 → 사용자가 누르면 background/focus-plan.js 가 예약한다.
export const MUSIC_SITES = ['youtube.com', 'music.youtube.com', 'spotify.com', 'melon.com', 'genie.co.kr', 'bugs.co.kr', 'music-flo.com',
  'vibe.naver.com', 'soundcloud.com', 'music.apple.com'];
const FP_BLOCK = /(꺼\s*줘|꺼줘|꺼\s*버려|끄|막아|막기|차단|닫아|닫기|덮어|못\s*(하게|들어가게|켜게|보게|키게))/;
const FP_SCOPE = /(다른|나머지|딴|모든|전부|다)\s*(탭|사이트|창|페이지|웹|거|것)|(탭|사이트|창|페이지|웹)\S*\s*(켜면|열면|키면|들어가면|열리면)|딴\s*짓/;
const FP_EXC = /(\S+(?:\s+\S+)?)\s*(말고|빼고|제외하고|제외|만\s*(빼고|허용|열어|되게|켜고|켜게|열리게|보게|쓰게|남기고))/;
const FP_TASK = /([가-힣a-zA-Z]{1,10})\s*(?:을|를)?\s*(그려야|해야|써야|봐야|읽어야|만들어야|공부해야|할\s*거|하려고|할\s*건데|할\s*꺼|그릴\s*거|쓸\s*거)/;
const FP_LATER = /집중\s*(모드|시간|예약)|집중\s*(할래|할게|하자|해야)|집중(?=\s*$|\s*(좀\s*)?(해|켜|잡아|걸어))/;
const FP_DAY = /내일|(^|\s)낼(?=\s)|모레|[월화수목금토일]요일|다음\s*주|\d{1,2}\s*월\s*\d{1,2}\s*일|\d+\s*일\s*(뒤|후)/;
const addMinutes = (hhmm, m) => { const x = Math.min(timeToMin(hhmm) + m, 23 * 60 + 59); return validTime(`${Math.floor(x / 60)}:${String(x % 60).padStart(2, '0')}`); };
const FP_VERB = { 그려야: '그리기', 그릴: '그리기', 써야: '쓰기', 쓸: '쓰기', 읽어야: '읽기', 만들어야: '만들기', 봐야: '보기' };
// "나 그림그릴테니" → "그림 그리기", "책 읽으려고" → "책 읽기", "공부할테니까" → "공부". 못 읽으면 ''
const FP_TASK_VERB = { 그릴: '그리기', 그리: '그리기', 쓸: '쓰기', 쓰: '쓰기', 읽을: '읽기', 읽으: '읽기', 읽: '읽기', 만들: '만들기', 볼: '보기', 보: '보기' };
function taskFromEnding(raw) {
  const r = String(raw || '').replace(/^(나|저|난|전|내가|제가|우린|우리)\s+/, '').trim();
  const m = /^(.*?)\s*(그릴|그리|쓸|쓰|읽을|읽으|읽|만들|볼|보|할|해)\s*(테니까|테니|꺼니까|거니까|려고|ㄹ려고|건데|껀데|니까|게|래)\s*[.!~]*$/.exec(r);
  if (!m) return '';
  const noun = m[1].replace(/(을|를)$/, '').trim();
  const verb = m[2];
  if (verb === '할' || verb === '해') return /^[가-힣a-zA-Z]{2,10}$/.test(noun) ? noun : '';
  const v = FP_TASK_VERB[verb];
  if (!v) return '';
  if (!noun) return v;
  if (/^[가-힣a-zA-Z ]{1,8}$/.test(noun)) return `${noun} ${v}`;
  return '';
}

export function focusPlanIntent(text) {
  const t = String(text || '').trim();
  if (!t || t.length > 90) return null;
  const exc = FP_EXC.exec(t);
  const condSites = !exc && (/(들어가면|켜면|키면|열면|보면|하면)/.test(t) || (/까지|부터|동안/.test(t) && /\d\s*시|시간|자정|오늘|내일/.test(t))) ? SITES.filter(([re]) => re.test(t)) : [];
  // "2시간 동안 유튜브만 허용해 줘", "유튜브만 켜게 해 줘" → 나머지를 다 막는 말 (예전에는 유튜브 사용 제한 120분으로 잘못 감)
  const onlyAllow = exc && /만\s*(허용|되게|켜게|열리게|보게|쓰게|남기고)/.test(exc[0]) && /\d\s*(시간|분)|까지|부터|동안|집중|공부/.test(t);
  const scope = onlyAllow || FP_SCOPE.test(t) || (exc && /(^|\s)(다|전부|모두|싹|싹다|죄다)\s*(막|꺼|끄|차단|닫|덮)/.test(t));
  // "내일 3시부터 4시까지 그림 그려야 하니까 집중모드" → 지금 25분 포모도로가 아니라 그 시간에 집중 예약
  const later = FP_LATER.test(t) && (findTimeRange(t) || FP_DAY.test(t) || /\d\s*시\s*(?:부터|에)/.test(t));
  if (!later && !onlyAllow && (!FP_BLOCK.test(t) || (!scope && !condSites.length))) return null;
  const hasTime = /하루\s*종일|종일|하루\s*내내|온\s*종일|까지|동안|부터|시간|\d\s*시|오늘|내일|낼|모레/.test(t);
  if (!exc && !hasTime && !/집중|공부|작업/.test(t)) return null; // "다른 탭 다 닫아 줘"(탭 정리)는 여기서 안 잡는다
  // 허용 사이트
  const allow = new Set();
  const labels = [];
  const excText = exc ? exc[1] : '';
  if (/노래|음악|뮤직|music|플리|플레이\s*리스트|브금|bgm/i.test(excText)) { MUSIC_SITES.forEach((h) => allow.add(h)); labels.push('음악 사이트'); }
  for (const [re, url, label] of SITES) {
    if (re.test(excText)) { allow.add(new URL(url).hostname.replace(/^www\./, '')); if (!labels.includes(label)) labels.push(label); }
  }
  // "유튜브 강의 말고 다 꺼 줘", "강의 영상 말고 다 막아" → 유튜브를 열고 그 분류만 (content/ytgate.js)
  const ytKinds = kindsIn(excText).filter((k) => k !== 'music' || /유튜브|유튭|유투브|youtube|영상/i.test(excText) || allow.has('youtube.com'));
  if (ytKinds.length && !(ytKinds.length === 1 && ytKinds[0] === 'music' && !/유튜브|유튭|유투브|youtube|영상/i.test(excText))) {
    allow.add('youtube.com');
    if (!labels.some((l) => /유튜브|음악/.test(l))) labels.push('유튜브');
  }
  // 날짜·시간
  const d = findDate(t);
  const plan = { date: d.date, allDay: false, start: '', end: '', mins: 0, allow: [...allow], allowLabel: labels.join('·'), task: '' };
  if (allow.has('youtube.com')) { // 유튜브를 열어 두면 분류를 거른다. 말한 분류가 있으면 그걸로, 없으면 저장된 분류(기본 음악)
    const ks = kindsIn(excText);
    if (ks.length && (ks.length > 1 || ks[0] !== 'music' || /유튜브|유튭|유투브|youtube|영상/i.test(excText))) plan.ytKinds = ks;
    else if (ks.includes('music')) plan.ytKinds = ['music'];
  }
  if (!scope && condSites.length) { // 말한 사이트만 막기
    plan.block = [...new Set(condSites.map(([, url]) => new URL(url).hostname.replace(/^www\./, '')))];
    plan.blockLabel = condSites.map(([, , label]) => label).join('·');
    plan.allow = []; plan.allowLabel = '';
  }
  if (/하루\s*종일|종일|하루\s*내내|온\s*종일|하루\s*동안/.test(t)) plan.allDay = true;
  else {
    const range = findTimeRange(t);
    const until = /(.{0,6}?\d{1,2}\s*(?:시(?!간)\s*(?:반|\d{1,2}\s*분)?|:\d{2}))\s*까지/.exec(t);
    const from = /(.{0,6}?\d{1,2}\s*(?:시(?!간)\s*(?:반|\d{1,2}\s*분)?|:\d{2}))\s*(?:부터|에)/.exec(t);
    if (range) { plan.start = range.start; plan.end = range.end; } else if (until) plan.end = /밤|새벽|자정/.test(until[1]) && findTime(until[1]).time === '12:00' ? '23:59' : findTime(until[1]).time;
    else if (/자정\s*까지/.test(t)) plan.end = '23:59';
    else if (/동안|간\s/.test(t) && parseDuration(t)) {
      const mins = Math.round(parseDuration(t) / 60);
      if (later && from) { plan.start = findTime(from[1]).time; plan.end = addMinutes(plan.start, mins); } else plan.mins = mins;
    } else if (later && from) { plan.start = findTime(from[1]).time; plan.end = addMinutes(plan.start, 60); } // 끝을 안 말하면 1시간
  }
  const tk = FP_TASK.exec(t);
  if (tk) tk[1] = tk[1].replace(/(을|를)$/, '');
  if (tk && tk[1] && !/^(나|저|난|전|내일|오늘|낼|모레|하루|종일|하루종일|집중)$/.test(tk[1])) {
    const v = tk[2].replace(/\s*(거|꺼|건데).*$/, '').replace(/\s.*$/, '');
    plan.task = /공부해야/.test(tk[2]) ? `${tk[1]} 공부` : FP_VERB[v] ? `${tk[1]} ${FP_VERB[v]}` : `${tk[1].replace(/할$/, '')}하기`;
  }
  if (later && !plan.task) { // "내일 3시부터 4시까지 공부 집중모드 해 줘" → 남은 말 "공부"가 할 일
    const base0 = (findTimeRange(d.rest)?.rest ?? d.rest).replace(new RegExp(T_ONE, 'g'), ' ');
    const rest = base0
      .replace(/하루\s*종일|종일|하루\s*내내|집중\s*(모드|시간|예약)?|모드|예약|(해|켜|잡아|걸어)\s*줘|해야\s*하니까|하니까|니까|할래|할게|하자|좀|부터|까지|동안|으로|(^|\s)(로|에)(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
    // "나 그림그릴테니", "책 읽으려고" → 주어 "나"와 -ㄹ테니·-려고 꼬리를 떼고 "그림 그리기", "책 읽기"로
    const rest0 = base0
      .replace(/하루\s*종일|종일|하루\s*내내|집중\s*(모드|시간|예약)?|모드|예약|(해|켜|잡아|걸어)\s*줘|좀|부터|까지|동안|으로|(^|\s)(로|에)(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
    const cleaned = taskFromEnding(rest0);
    if (cleaned) plan.task = cleaned;
    else if (/^[가-힣a-zA-Z ]{2,12}$/.test(rest) && !FP_BLOCK.test(rest) && !SITES.some(([re]) => re.test(rest)) && !/(말고|빼고|다른|탭|사이트|해야|하니까)/.test(rest)) plan.task = rest.replace(/^(나|저|난|전|내가|제가)\s+/, '').trim();
  }
  if (later && plan.mins && plan.date !== todayStr()) { // "내일 오후에 2시간 집중모드" → 지금부터가 아니라 그날 그 때부터
    const st = /오후|낮/.test(t) ? '13:00' : /저녁/.test(t) ? '18:00' : /밤/.test(t) ? '20:00' : /아침|오전/.test(t) ? '09:00' : '';
    if (!st) return null; // 언제 시작할지 모르면 AI에게
    plan.start = st; plan.end = addMinutes(st, plan.mins); plan.mins = 0;
  }
  if (later) plan.later = true; // 확인 카드에 "일정만"도 보이게
  return answer('chat', '', { actions: [`focusplan:draft:${JSON.stringify(plan)}`] });
}

// ── 한 문장에 여러 가지: "다크 모드 켜고 소리 줄여 줘", "아 오늘 바빴는데 점심 김밥 4500원 먹었고 내일 3시 치과 가야 되고 3분 타이머 좀" ──
// 조각으로 나눠서 조각마다 알아듣는다. 군말 조각("아 오늘 진짜 바빴는데")은 건너뛰고,
// 부탁하는 조각을 하나라도 못 알아들으면 원래대로 한 문장으로 본다 (모르는 건 AI에게).
const SPLIT_WORDS = /\s*(?:그리고\s*나서|그리고|그\s*다음에?|그담에?|그\s*후에?|[,，;\u0001]|[.?？](?=\s)|(?<=\s|^)또(?=\s))\s*/;
const NOT_SPLIT_AFTER_GO = /^(싶|있|나서|난\s*뒤|난\s*후|말|해서)/;
// "켜고" → "켜 줘" 처럼 조각 끝을 부탁하는 말로
const GO_FIX = [[/켜\s*주?고$/, '켜줘'], [/꺼\s*주?고$/, '꺼줘'], [/열고$/, '열어줘'], [/틀고$/, '틀어줘'], [/지우고$/, '지워줘'], [/바꾸고$/, '바꿔줘'],
  [/줄이고$/, '줄여줘'], [/키우고$/, '키워줘'], [/숨기고$/, '숨겨줘'], [/띄우고$/, '띄워줘'], [/(찾아|불러|읽어|막아|풀어|적어|넣어|맞춰|알려|틀어|열어)\s*주고$/, '$1줘'],
  [/재\s*주고$/, '재줘'], [/(?<=\s)가고$/, ' 가기'], [/해\s*주고$/, '해줘'], [/찾고$/, '찾아줘'], [/검색하고$/, '검색해줘'], [/주고$/, '줘'], [/두고$/, '둬'], [/되고$/, '돼'], [/쓰고$/, '썼어'], [/하고$/, '해'], [/([았었였])고$/, '$1어'], [/(?<=[가-힣])고$/, '']];
const NOSPACE_GO = /(켜|꺼|열|틀|지우|바꾸|줄이|키우|숨기|띄우|찾아주|불러주|읽어주|막아주|풀어주|꺼주|켜주|재주|해주|정리하|음소거하)고(?=[가-힣a-zA-Z0-9])/g;
function splitClauses(t) {
  const src = t.replace(NOSPACE_GO, '$1고 ').replace(/(는데|은데|니까|거든요?)\s+/g, '$1\u0001')
    .replace(/(할래|할게|하자|해\s*줘|해줘|줄래)\s+(?=\S)/g, '$1\u0001'); // 40분 집중할래 / 유튜브 음소거해 줘
  const out = [];
  for (const part of src.split(SPLIT_WORDS)) {
    // 동사 + "고" 뒤에서 자른다: "켜고 ", "가야 하고 ", "정리하고 " (단, "하고 싶어", "보고 있어"는 안 자름)
    const re = /([가-힣]{1,6})(고|구)\s+/g;
    let m; let last = 0;
    while ((m = re.exec(part))) {
      const after = part.slice(m.index + m[0].length);
      if (NOT_SPLIT_AFTER_GO.test(after) || /^(최|광|창|사|신|참|잔|원|경|보|포|학|장)$/.test(m[1]) || /(최고|광고|창고|사고|신고|참고|원고|경고|재고|친구|가구|야구|농구|축구|배구|탁구|족구|연구|도구|입구|출구|요구|지구|기구|문구|식구|동창구|창구)$/.test(m[1] + m[2])) continue;
      if (/^(그리|그러|이|저)$/.test(m[1]) || /(라|다|자|냐)$/.test(m[1])) continue; // "챙기라고 알려 줘"(전하는 말)는 안 자른다
      if (m[1] === '하' && !/(야|게|해야)\s*$/.test(part.slice(0, m.index))) continue; // "타이머하고 블루라이트"(=랑)는 안 자르고, "가야 하고"는 자른다
      out.push(part.slice(last, m.index + m[1].length) + m[2]);
      last = m.index + m[0].length;
    }
    out.push(part.slice(last));
  }
  const fix = (c) => {
    let x = c.trim().replace(/^(아\s*맞다|아\s*그리고|아|음|그럼|그러면|근데|참|아무튼)\s+/, '').replace(/\s+(아|음)$/, '')
      .replace(/^(끝나면|다\s*되면|그러고\s*나서|그다음에?|다음에)\s*/, '');
    for (const [re, to] of GO_FIX) if (re.test(x)) { x = x.replace(re, to); break; }
    return x.trim();
  };
  const clauses = out.map(fix).filter((c) => c.length >= 2);
  // 날짜를 안 쓴 조각은 앞 조각의 날짜를 이어받는다 ("내일 3시 치과 가고 5시 학원")
  let lastDate = '';
  return clauses.map((c) => {
    const dm = /(오늘|내일|모레|(?:^|\s)낼(?=\s))/.exec(c);
    if (dm) { lastDate = dm[1].trim(); return c; }
    return lastDate && (/\d{1,2}\s*시/.test(c) || /^(아침|점심|저녁|밤|오전|오후)/.test(c)) ? `${lastDate} ${c}` : c;
  });
}

// 고쳐 말하기: "내일 3시 치과 아 아니 4시로" → "내일 4시 치과", "월요일 미팅 아니다 화요일" → "화요일 미팅"
const FIX_TIME = /(?:(?:오전|오후|아침|저녁|밤)\s*)?\d{1,2}\s*(?:시(?!간)\s*(?:반|\d{1,2}\s*분)?|:\d{2})/;
const FIX_DAY = /[월화수목금토일]요일|오늘|내일|모레/;
function applyCorrection(t) {
  const m = /^(.*\S)\s*[,.]?\s*(?:아\s*)?(?<=^|\s)(?:아니|아니다|아니지|아냐|정정)(?=[\s,.]|$)\s*[,.]?\s*(.+?)\s*(?:로|으로)?\s*(?:해\s*줘|바꿔\s*줘?|해|요)?\s*[.!~]*$/.exec(t);
  if (!m) return t;
  const before = m[1].replace(/\s*아$/, '');
  const fixText = m[2];
  if (FIX_TIME.test(fixText) && FIX_TIME.test(before)) {
    const all = [...before.matchAll(new RegExp(FIX_TIME.source, 'g'))];
    const last = all[all.length - 1];
    return before.slice(0, last.index) + fixText.match(FIX_TIME)[0] + before.slice(last.index + last[0].length);
  }
  if (FIX_DAY.test(fixText) && FIX_DAY.test(before)) return before.replace(FIX_DAY, fixText.match(FIX_DAY)[0]);
  // "점심 8000원 아니다 9000원" → "점심 9000원" (금액만 고침)
  const FIX_AMT = /\d[\d,]*(?:\.\d+)?\s*(?:만\s*(?:\d+\s*천)?|천)?\s*원|\d[\d,]*\s*(?:만|천)(?![가-힣])/;
  if (FIX_AMT.test(before) && (new RegExp(`^(?:${FIX_AMT.source})$`).test(fixText.trim()) || /^(만|천)\s*원$/.test(fixText.trim()))) {
    const all = [...before.matchAll(new RegExp(FIX_AMT.source, 'g'))];
    const last = all[all.length - 1];
    return before.slice(0, last.index) + fixText.trim() + before.slice(last.index + last[0].length);
  }
  // "아침에 아니다 저녁에 알려 줘" → 앞의 때 낱말을 바꾸고, 고친 말 뒤에 붙은 부탁("알려 줘")은 살린다
  const pm = /^(아침|점심|저녁|밤|새벽|오전|오후)(에|에는)?\s*(.*)$/.exec(fixText);
  if (pm && PART_DAY.test(before)) {
    const all = [...before.matchAll(new RegExp(PART_DAY.source, 'g'))];
    const last = all[all.length - 1];
    return (before.slice(0, last.index) + pm[1] + before.slice(last.index + last[0].length) + (pm[3] ? ' ' + pm[3] : '')).replace(/\s+/g, ' ').trim();
  }
  // "내일 3시 수학 아니 영어" → 시간 뒤 제목만 바꾼다
  if (!/\d/.test(fixText) && !FIX_DAY.test(fixText) && !PART_DAY.test(fixText) && fixText.trim().split(/\s+/).length <= 3 && /[가-힣]{2}/.test(fixText)) {
    const all = [...before.matchAll(new RegExp(FIX_TIME.source, 'g'))];
    const last = all[all.length - 1];
    if (last && /[가-힣]{2}/.test(before.slice(last.index + last[0].length))) return `${before.slice(0, last.index + last[0].length)} ${fixText.trim()}`;
  }
  return t;
}

// 군말 조각: 숫자도 없고 부탁하는 말도 없다 ("아 오늘 진짜 바빴는데", "라면 끓일 거")
const ASK_WORDS = /(줘|주라|줄래|주세요|켜|꺼|끄|열어|막아|지워|삭제|알려|틀어|넣어|적어|찾아|바꿔|해\s*$|하자|할래|해야|가야|돼$|시작|\?|메모|타이머)/;
const isChatter = (c) => (!/\d/.test(c) || /(니까|는데|은데|거든요?|라서|어서)$/.test(c)) && !ASK_WORDS.test(c); // "빨래 40분 걸리니까"는 이유일 뿐

// 섞인 말에서만 쓰는 보조: 지출 여러 개 ("점심 8천원 커피 4500 택시 12000"), 지출 말투 ("3만원 나갔어", "김밥 4500원 먹었어"),
// 날짜 + 할 일 ("내일 장보기")
const SPEND_RE = /([가-힣a-zA-Z]{1,12})\s*(\d[\d,]*(?:\.\d+)?\s*만\s*(?:\d+\s*천)?\s*원?|\d[\d,]*(?:\.\d+)?\s*천\s*원?|\d{3,}[\d,]*\s*원?)(?:\s*(?:썼|씀|나갔|냈|먹었|샀|결제|썼어|나감)\S*)?/g;
function spendItems(c) {
  const clean = c.replace(/^(어제|오늘|아까|방금)\s+/, '').replace(/\s*(쓴\s*거|쓴\s*것|산\s*거)?\s*(가계부에?|가계부로)\s*(넣어|적어|기록)?\S*\s*$/, '')
    .replace(/([가-힣]+(?:서|고))\s+(?=\d)/g, ' '); // "술 마셔서 3만원" → "술 3만원"
  const items = [];
  let rest = clean;
  for (const m of clean.matchAll(SPEND_RE)) {
    const e = parseExpense(`${m[1]} ${m[2].replace(/\s+/g, '')}`);
    if (!e) return [];
    items.push(e);
    rest = rest.replace(m[0], ' ');
  }
  const left = rest.replace(/그리고|하고|이랑|랑|또|[,.]/g, ' ').split(/\s+/).filter(Boolean)
    .filter((w) => !/^(친구|친구랑|같이|혼자|어제|오늘|아까|좀|거|것|돈|으로|에|해서|마셔서|먹고|사고)$/.test(w));
  return left.length <= 1 ? items : [];
}
async function compoundExtra(c, ctx, prev) {
  const has = (id) => (ctx.activeModules || []).includes(id);
  if (has('ledger') || !ctx.activeModules) {
    const items = spendItems(c);
    if (items.length) {
      const { direct } = await loadLedgerSettings();
      return items.map((e) => answer('ledger', '', { actions: [`ledger:${direct ? 'add' : 'ask'}:${e.amount}|${e.text}`] }));
    }
  }
  if (prev?.actions?.some((a) => a.startsWith('web:open:'))) {
    const s = siteIntent(c, { verbless: true });
    if (s) return [s];
  }
  const td = /^(오늘|내일|모레|낼)\s+([가-힣a-zA-Z][가-힣a-zA-Z ]{1,20})$/.exec(c);
  if (td && has('todo') && !ASK_WORDS.test(td[2]) && !/(는데|은데|니까|었|았|였|다|네|어|요|지|게|진짜|너무|완전)/.test(td[2])) {
    const d = findDate(c);
    return [answer('todo', `${dayLabel(d.date)} "${td[2].trim()}" 기록했습니다. 잘못 들어갔으면 ✕로 지우십시오.`, { todos: [{ date: d.date, time: '', text: td[2].trim() }] })];
  }
  return null;
}

const FILLER_REPLY = /^(확인\. 용건|수신했습니다|대기 중입니다|기동 확인|평가 수신|알 수 없는|모르는 명령어|이렇게 쓰십시오)/;
const realAnswer = (r) => r && !(r.intent === 'chat' && !r.actions?.length && !r.panel && (!r.reply || FILLER_REPLY.test(r.reply)));
function mergeAnswers(parts) {
  // 지출을 여러 개 물어보면 한 번에 묻는다 (선택 버튼이 섞이지 않게)
  const asks = parts.flatMap((p) => (p.actions || []).filter((a) => a.startsWith('ledger:ask:')).map((a) => a.slice(11)));
  if (asks.length >= 2) {
    parts = parts.map((p) => ({ ...p, actions: (p.actions || []).filter((a) => !a.startsWith('ledger:ask:')) }))
      .filter((p) => p.actions.length || p.todos?.length || p.schedules?.length || p.limits?.length || p.panel || (p.reply && p.intent !== 'ledger'));
    parts.push(answer('ledger', '', { actions: [`ledger:askmany:${asks.join(';;')}`] }));
  }
  const main = parts.find((p) => p.intent !== 'chat') || parts[0];
  return {
    intent: main.intent,
    reply: parts.map((p) => p.reply).filter(Boolean).join('\n'),
    todos: parts.flatMap((p) => p.todos || []), schedules: parts.flatMap((p) => p.schedules || []),
    limits: parts.flatMap((p) => p.limits || []), actions: parts.flatMap((p) => p.actions || []),
    ...(parts.some((p) => p.choices?.length) ? { choices: parts.flatMap((p) => p.choices || []).slice(0, 4) } : {}),
    parts
  };
}

async function scheduleMemoIntent(text, ctx) {
  if (!(ctx.activeModules || []).includes('schedule') || !(ctx.activeModules || []).includes('memo')) return null;
  const memo = /(?:메모|메모장)(?:에는|에)\s*(.+?)\s*(?:적어\s*(?:줘|둬|놔)|기록해\s*줘|써\s*줘)\s*[.!~]*$/.exec(text);
  if (!memo) return null;
  const before = text.slice(0, memo.index).replace(/[,\s.!~]+$/, '').replace(/(?:하고|그리고)\s*$/, '').trim();
  if (!before || !findDateExprs(before).length) return null;
  const plan = await localAnswerRules(before, { ...ctx, activeModules: [...new Set([...(ctx.activeModules || []), 'todo'])] });
  let schedule;
  if (plan?.schedules?.length) schedule = plan;
  else {
    const todo = plan?.todos?.[0];
    if (!todo?.date) return null;
    const title = String(todo.text || '').replace(/보려고$/, '보기').replace(/하려고$/, '하기').replace(/가려고$/, '가기').trim();
    if (!title) return null;
    schedule = answer('schedule', `${formatKo(todo.date)} "${title}" 일정에 넣었습니다. 잘못 들어갔으면 ✕로 지우십시오.`, {
      schedules: [{ type: 'date', title, date: todo.date, start: todo.time || '', end: '' }]
    });
  }
  const body = memo[1].trim().replace(/\s*(?:이라고|라고)$/, '').slice(0, 2000);
  if (!body) return null;
  return mergeAnswers([schedule, answer('memo', '메모에 기록했습니다.', { actions: [`memo:add:${body}`] })]);
}

async function compound(t, ctx, { fp = null } = {}) {
  let clauses = splitClauses(t);
  if (fp) clauses = clauses.filter((c) => !FP_BLOCK.test(c) && !/말고|빼고|하루\s*종일|집중/.test(c) && !T_RANGE.test(c)); // 집중 예약 조각은 이미 fp 로
  if (clauses.length < (fp ? 1 : 2) || clauses.length > 6) return fp;
  const parts = fp ? [fp] : [];
  const from = new Map(); // 조각 → 그 조각이 나온 말
  let skipped = 0;
  for (const c of clauses) {
    let r = await localAnswerOne(c, ctx);
    let list = realAnswer(r) ? [r] : null;
    if (!list) list = await compoundExtra(c, ctx, parts[parts.length - 1]);
    if (list) { list.forEach((x) => from.set(x, c)); parts.push(...list); continue; }
    if (isChatter(c)) { skipped++; continue; }
    if (fp) continue; // 집중 예약은 그대로 두고 모르는 조각만 뺀다
    return null; // 부탁하는 조각을 모름 → 한 문장으로
  }
  if (!parts.length || (parts.length === 1 && !skipped && !fp)) return null;
  // 앞에서 말한 기간이 뒤 조각에도 걸린다: "일주일 동안 3~4시 운동하고 4시~4시 반 씻기" → 씻기도 일주일 동안 매일
  const per = parts.flatMap((p) => p.schedules || []).find((x) => x.type === 'date' && x.endDate && x.start);
  if (per) {
    for (let k = 0; k < parts.length; k++) {
      const p = parts[k], c = from.get(p) || '';
      if ((p.schedules || []).includes(per)) continue;
      // 조각에 날짜가 있으면: 앞 조각에서 이어받은 날짜(원래 문장에 한 번만 나옴)일 때만 기간을 잇는다 ("내일 … 운동하고 모레 5시 치과"는 그대로)
      const dw = findDateExprs(c)[0]?.text || c.match(/(?<![가-힣])(오늘|내일|낼|모레)(?![가-힣])/)?.[1];
      if (dw && t.split(dw).length - 1 >= 2) continue;
      const items = [
        ...(p.schedules || []).filter((x) => x.type === 'date' && !x.endDate && x.date === per.date && x.start),
        ...(p.todos || []).filter((x) => x.date === per.date && x.time).map((x) => ({ type: 'date', title: x.text, date: x.date, start: x.time, end: '' }))
      ];
      if (!items.length || items.length !== (p.schedules || []).length + (p.todos || []).length) continue;
      const out = items.map((x) => ({ ...x, endDate: per.endDate }));
      parts[k] = answer('schedule', out.map((x) => `${formatKo(x.date)}부터 ${formatKo(x.endDate)}까지 매일 ${x.start}${x.end ? '~' + x.end : ''} "${x.title}" 넣었습니다.`).join('\n'), { schedules: out });
    }
  }
  return parts.length === 1 ? parts[0] : mergeAnswers(parts);
}

// 규칙으로 먼저 읽고, 칸 뽑기 모델이 "규칙이 못 읽었거나 칸(기간·끝 시간·검색어 등)을 빠뜨렸다"고 볼 때만
// 칸을 바로잡아 다시 써서 규칙에 한 번 더 넣는다 (background/slot-model/). 설정 > 작은 AI 모델을 끄면 규칙만.
let slotDepth = 0;
export async function localAnswer(text, ctx = {}) {
  if (slotDepth) return localAnswerRules(text, ctx); // 규칙 안에서 다시 부를 때는 규칙만
  slotDepth++;
  try {
    const first = await localAnswerRules(text, ctx);
    if (ctx.pendingAsk || ctx.noSlotModel) return first;
    const on = await chrome.storage.local.get('settings').then((x) => x?.settings?.intentModel !== false).catch(() => true);
    if (!on) return first;
    const fixed = await slotAssist({ text, first, run: (x) => localAnswerRules(x, ctx), labelOf: labelOfAnswer, classify: classifyIntent }).catch(() => null);
    return fixed || first;
  } finally {
    slotDepth--;
  }
}

async function localAnswerRules(text, ctx = {}) {
  let t = String(text || '').trim();
  if (t.startsWith('/') || (ctx.pendingAsk?.seconds && Date.now() - (ctx.pendingAsk.at || 0) < 3 * 60000)) return localAnswerOne(t, ctx);
  t = t.replace(/내이/g, '내일');
  t = normalizeDialect(nativeNums(t));
  const undo = undoLastIntent(t, ctx);
  if (undo) return undo;
  if ((ctx.activeModules || []).includes('schedule')) {
    const removeDaily = dailyScheduleDeleteIntent(t, ctx.schedules || []);
    if (removeDaily) return removeDaily;
  }
  const combined = await scheduleMemoIntent(t, ctx);
  if (combined) return combined;
  if ((ctx.activeModules || []).includes('memo')) {
    const writingTable = longWritingTableIntent(t);
    if (writingTable) return writingTable;
  }
  const reversedTomorrow = /내일$/.test(t) && /(?:아침|점심|저녁|밤|오전|오후|낮)/.test(t);
  if (reversedTomorrow && (ctx.activeModules || []).includes('todo')) {
    const time = /아침|오전/.test(t) ? '07:00' : /점심|낮/.test(t) ? '12:00' : /저녁/.test(t) ? '18:00' : /밤/.test(t) ? '20:00' : '';
    const title = toTodoText(t
      .replace(/^나\s+/, '')
      .replace(/내일\s*$/, '')
      .replace(/^(아침|점심|저녁|밤|오전|오후|낮)\s*(?:에|에는)?\s*/, '')
      .replace(/(?:하려고|하려구|할래|할거야|할거임|하러|가려고|가려구)\s*[.!~]*$/, '')
      .trim());
    if (title && time) {
      const date = addDays(todayStr(), 1);
      return answer('todo', `내일 ${time}에 "${title}" 기록했습니다. 잘못 들어갔으면 ✕로 지우십시오.`, {
        todos: [{ date, time, text: title }]
      });
    }
  }
  if ((ctx.activeModules || []).includes('memo') && /표|테이블|표로|표를/.test(t)) {
    const vertical = /세로\s*(?:로)?\s*(.+?)(?:\s+(?:이렇게|이름대로|제목대로)\s*)?(?:표\s*(?:만들|생성|넣|추가)|표(?:를|도)?\s*(?:만들|생성|넣|추가))/ .exec(t);
    if (vertical?.[1]) {
      const headers = vertical[1]
        .replace(/(?:만들어\s*줘|만들어줘|생성해\s*줘|넣어\s*줘|만들어|생성해|넣어)\s*$/, '')
        .replace(/\s*(?:이렇게|이름대로|제목대로)\s*$/, '')
        .split(/[\s,，、]+/)
        .filter(Boolean);
      if (headers.length) return answer('memo', `${headers.join(', ')} 항목을 세로로 만든 표입니다.`, { actions: [`table:vertical:${headers.join('|')}`] });
    }
    const horizontal = /가로\s*(?:로)?\s*(.+?)(?:\s+(?:이렇게|이름대로|제목대로)\s*)?(?:표\s*(?:만들|생성|넣|추가)|표(?:를|도)?\s*(?:만들|생성|넣|추가))/.exec(t);
    if (horizontal?.[1]) {
      const headers = horizontal[1]
        .replace(/(?:만들어\s*줘|만들어줘|생성해\s*줘|넣어\s*줘|만들어|생성해|넣어)\s*$/, '')
        .replace(/\s*(?:이렇게|이름대로|제목대로)\s*$/, '')
        .split(/[\s,，、]+/)
        .map((x) => x.replace(/^(?:아이디|이메일|나이)$/i, (v) => v))
        .filter(Boolean);
      if (headers.length) return answer('memo', `${headers.join(', ')} 열을 가로로 만든 표입니다.`, { actions: [`table:headers:${headers.join('|')}`] });
    }
    const size = /(\d{1,2})\s*(?:x|X|×|\*|~|\/|:|,|곱하기|대|by)\s*(\d{1,2})/.exec(t)
      || /(\d{1,2})\s*행\s*(?:의\s*)?(\d{1,2})\s*열/.exec(t)
      || /(\d{1,2})\s*줄\s*(\d{1,2})\s*(?:칸|열)/.exec(t);
    if (size) return answer('memo', '메모에 표를 만들었습니다.', { actions: [`table:create:${size[1]}x${size[2]}`] });
    return answer('memo', '', { actions: ['table:pick'] });
  }
  // "3~4시", "3-4시" → "3시~4시" (앞 숫자에 '시'가 없으면 시간 범위로 못 읽었다)
  t = t.replace(/(?<![\d:.\/-])(\d{1,2})\s*(?:~|∼|-)\s*(\d{1,2})\s*시(?!간)/g, '$1시~$2시');
  if (Array.isArray(ctx.userSites)) USER_SITES = ctx.userSites;
  t = fixTypos(t); // 오타·붙여 쓴 말, "1달러"
  const quick = quickIntent(t, ctx); // 검색 열기·마인드맵·약 알림처럼 통째로 한 가지인 말
  if (quick) return quick;
  // "아 방금 넣은 거 할 일에도 넣어 줘" → 바로 전에 한 일(집중 예약·일정·할 일)을 가리킨다. 글자 그대로 넣지 않는다
  // "그거 회식비로" → 방금 계산한 값을 가계부에
  const spendCalc = calcSpendIntent(t, ctx.lastCalc);
  if (spendCalc) return spendCalc;
  const ref = refIntent(t, ctx.lastDone);
  if (ref) return ref;
  // "켜진 거 전부 꺼 줘", "아까 했던 것들 지워 줘" → 모아서 보여 주고 확인 뒤에 (background/active-off.js)
  // "나 방금 무슨 탭 켰었지" → 최근에 연 탭 (전에는 AI로 넘어가 답을 못 했다)
  const rt = recentTabIntent(t);
  if (rt) return rt;
  const bulk = bulkOffIntent(t);
  if (bulk) return bulk;
  // 정한 시각에 사이트 탭 열기 · 사이트 등록 ("내일 3시 티켓팅 10분 전에 티켓링크 켜 줘")
  const so = await siteOpenAnswer(t, ctx);
  if (so) return so;
  // 기억해 둘 날 (생일·기념일): 저장·목록·되묻기는 여기서 끝내고, "엄마 생신 전날 선물"은 날짜로 바꿔서 계속
  const nd = await namedDateAnswer(t, ctx);
  if (nd?.replaced) t = nd.replaced;
  else if (nd) return nd;
  // 집중 중 유튜브 분류 ("강의만 볼래", "유튜브는 노래만", "게임 영상만 막아 줘", "이 채널은 허용")
  const yg = ytGateIntent(t);
  if (yg) return yg;
  // 사이트 시간 제한 지우기 ("유튜브 120분 제한 없애줘", "제한 풀어줘", "시간 제한 지워") — 전에는 숫자를 보고 제한을 다시 걸었다
  const lo = limitOffIntent(t);
  if (lo) return lo;
  // 기간 일정 ("나 내일부터 3시부터 4시까지 일주일동안 운동할건데 적어줘"): 메모·할 일 규칙보다 먼저 (전에는 메모로 가거나 첫날 하루만 들어갔다)
  if ((ctx.activeModules || []).includes('schedule')) {
    const pd = periodIntent(t);
    if (pd) return pd;
  }
  // 쉼표·"그리고"로 나눈 큰 조각 단위로: 취소한 조각은 버리고, 정정은 조각 안에서만 고친다
  const segs = t.split(/\s*(?:[,，]|(?<=\s|^)그리고(?=\s))\s*/).map((x) => x.trim()).filter(Boolean);
  if (segs.length >= 2 || CANCEL_CLAUSE.test(t)) {
    // 취소 말만 있는 조각("아 아니다 그건 취소")은 바로 앞 조각을 취소한다
    const drop = new Set();
    // 취소 말 뒤에 새 내용이 오면 ("내일 3시에 밥먹고 아니다 취소 내일 3시에 카페가기") 앞만 버리고 뒤는 살린다
    const fixed = new Map();
    segs.forEach((x, i) => {
      const cm = CANCEL_CLAUSE.exec(x);
      if (!cm) return;
      const head = x.slice(0, cm.index).replace(/^(아|어|앗|음|아참|잠깐)\s*/, '').trim();
      if (!head && i > 0) drop.add(i - 1);
      const tail = x.slice(cm.index + cm[0].length)
        .replace(/^(고|구|하고|해)(?=\s)/, '')
        .replace(/^[\s,.!~]*((해|하고|하구|하고요|요|줘|지워|빼|그냥|대신|말고|그거|그건|이건|하지\s*말고)(?=\s|$|[,.!~])[\s,.!~]*)*/, '').trim();
      // 뒤에 날짜·시간이 없으면 앞에서 말한 날짜·시간을 이어받는다 ("내일 3시에 밥먹고 아니다 취소 카페가기")
      // 날짜와 시간은 따로 이어받는다 ("내일 2시 미용실 ㄴㄴ 취소 3시에 네일" → 내일 3시 네일)
      const money = /\d\s*(원|만|천)/.test(head + tail);
      const hd = findDateExprs(head)[0]?.text || head.match(/(?<![가-힣])(오늘|내일|낼|모레)(?![가-힣])/)?.[1] || '';
      const keepDay = !money && hd && !findDateExprs(tail).length && !/(?<![가-힣])(오늘|내일|낼|모레)(?![가-힣])/.test(tail) ? hd : '';
      const keepTime = !money && !/\d|[한두세네]\s*시/.test(tail) ? head.match(T_RANGE)?.[0] || head.match(FIX_TIME)?.[0] || '' : '';
      const keepWhen = [keepDay, keepTime].filter(Boolean).join(' ');
      if (tail.length >= 3 && /[가-힣]{2}/.test(tail.replace(FIX_TIME, ''))) fixed.set(i, keepWhen ? `${keepWhen} ${tail}` : tail);
      else if (head && (FIX_TIME.test(tail) || FIX_DAY.test(tail))) fixed.set(i, `${head} 아니 ${tail}`); // "치과 그게 아니라 4시" → 고쳐 말하기
      else drop.add(i);
    });
    const kept = segs.map((x, i) => fixed.get(i) ?? x).filter((_, i) => !drop.has(i)).map(applyCorrection);
    const dropped = segs.filter((x, i) => CANCEL_CLAUSE.test(x) && !fixed.has(i)).length;
    // 반복 알람·조건 알림은 조각 하나를 통째로 쓴다 ("세시간마다 알람 설정해 줘 운동해야 해"의 "운동"은 알람 이름)
    const atomic = kept.map((x) => repeatAlarmIntent(x) || (!x.startsWith('/') ? watchIntent(x) : null));
    if (dropped || atomic.some(Boolean)) {
      if (!kept.length) return answer('chat', '알겠습니다. 적지 않겠습니다.');
      const parts = [];
      for (let i = 0; i < kept.length; i++) {
        if (atomic[i]) { parts.push(atomic[i]); continue; }
        const r = (kept[i].length >= 6 && await compound(kept[i], ctx)) || await localAnswerOne(kept[i], ctx);
        if (realAnswer(r)) { parts.push(r); continue; }
        if (isChatter(kept[i])) continue;
        return null; // 모르는 부탁이 섞였으면 AI에게 통째로
      }
      if (dropped) parts.push(answer('chat', dropped === 1 ? '취소하신 부분은 적지 않았습니다.' : `취소하신 ${dropped}개는 적지 않았습니다.`));
      return parts.length === 1 ? parts[0] : mergeAnswers(parts);
    }
    t = kept.join(', ');
  }
  t = applyCorrection(t);
  // 집중 예약 (한 문장에 시간 + 예외 사이트 + 할 일이 같이 들어 있음) + 같이 말한 다른 부탁
  const fp = focusPlanIntent(t);
  if (fp) return (await compound(t, ctx, { fp })) || fp;
  if (t.length >= 6) {
    // 지출 여러 개를 한 줄에: "점심 8천원 커피 4500 택시 12000"
    const items = spendItems(t);
    if (items.length >= 2 && (ctx.activeModules || []).includes('ledger')) return mergeAnswers(items.map((e) => answer('ledger', '', { actions: [`ledger:ask:${e.amount}|${e.text}`] })));
    const r = await compound(t, ctx);
    if (r) return r;
  }
  return localAnswerOne(t, ctx);
}


// ── 최근 탭: "나 방금 무슨 탭 켰었지", "아까 열었던 탭 뭐였지", "최근 탭 보여 줘", "방금 닫은 탭 뭐였지" (background/tab-log.js) ──
const RT_TAB = /(탭|창|사이트|페이지|홈페이지|유튜브|영상)/;
const RT_WHEN = /(방금|아까|금방|좀\s*전|조금\s*전|최근|마지막|전에|아까전|오늘)/;
const RT_DID = /(켰|킨|켠|열었|연\s|연$|열어\s*본|들어갔|들어간|봤|본\s|본$|보던|띄웠|띄운|닫|껐|끈\s|끈$|꺼\s*버린|꺼버린|접속)/;
const RT_ASK = /(뭐|무슨|어떤|어디|알려|보여|목록|였지|였더라|더라|이었|였어|\?|기억|기록)/;
// "방금 켰던 탭 꺼 줘", "아까 연 탭 닫아", "방금 연 거 꺼", "마지막 탭 닫아줘", "방금 연 탭 2개 닫아" → 확인 버튼 뒤에 닫기
const RT_CLOSE = /(닫아|꺼|없애)\s*(줘|주라|줄래|주세요|버려|라|봐)?\s*[.!~]*$|(닫기|닫자|닫을래|끄기|끄자|끌래)\s*[.!~]*$/;
const RT_NUM = { 한: 1, 두: 2, 세: 3, 네: 4, 다섯: 5 };
function recentTabCloseIntent(t) {
  if (t.length > 30 || !RT_CLOSE.test(t)) return null;
  const tab = /(탭|창|사이트|페이지)/.test(t);
  const ok = (/(방금|아까|금방|좀\s*전|조금\s*전|최근|마지막)/.test(t) && (tab ? /(켰|킨|켠|열었|연|띄운|띄웠|들어간|마지막|최근)/.test(t) : /(열었던|연\s*(거|것|걸))/.test(t)))
    || /^(마지막|맨\s*뒤|맨\s*끝)\s*(탭|창)/.test(t);
  if (!ok || /(집중|타이머|알람|블루|다크|소리|음소거|모드|기능|예약|제한|알림)/.test(t)) return null;
  const n = /(\d)\s*개/.exec(t)?.[1] || RT_NUM[/(한|두|세|네|다섯)\s*개/.exec(t)?.[1]] || 1;
  return answer('chat', '', { actions: [`tablog:close:${Math.min(Number(n), 5)}`] });
}

export function recentTabIntent(text) {
  const t = String(text || '').trim();
  const cl = recentTabCloseIntent(t);
  if (cl) return cl;
  if (t.length > 40 || !RT_TAB.test(t) || !RT_WHEN.test(t)) return null;
  const list = /^(최근|방금|아까)\s*(에\s*)?(연|열었던|켠|켰던|본|봤던|닫은|들어간)?\s*(탭|사이트|창|페이지)\s*(목록|기록)?\s*(좀\s*)?(보여|알려|뭐)/.test(t);
  if (!list && !(RT_DID.test(t + ' ') && RT_ASK.test(t))) return null;
  if (/(요약|번역|읽어|저장|북마크|메모|닫아|꺼\s*줘|켜\s*줘|열어\s*줘|다시\s*열어)/.test(t)) return null; // 그 탭에 뭘 해 달라는 말은 다른 규칙으로
  const closed = /(닫|껐|끈|꺼\s*버린|꺼버린)/.test(t);
  return answer('chat', '', { actions: [`tablog:${closed ? 'closed' : 'opened'}`] });
}

// ── 한꺼번에 끄기·지우기 ──
const BULK_GO = /(꺼|끄|지워|지우|삭제|없애|해제|취소|멈춰|중지|정리|되돌려|원래대로)/;
const BULK_ACTIVE = /(켜진|켜져\s*있는|켜\s*놓은|켜놓은|켜\s*둔|켜둔|돌아가는|돌고\s*있는|작동\s*중인|실행\s*중인|걸려\s*있는|걸어\s*둔|활성화된)\s*(거|것|기능|것들|거\s*다|기능들?)?|(?:모든|전부|다)\s*기능/;
const BULK_RECENT = /(아까|방금|좀\s*전에?|금방|오늘|여태|지금까지)\s*(?:내가\s*)?(했던|한|넣은|만든|추가한|등록한|설정한|켠|걸어\s*둔|시킨|부탁한)\s*(것들|거|것|거\s*다|것\s*다|작업\S*|일\S*)|(?:모든|전부|다)\s*작업\S*|(?:한|했던)\s*거\s*(?:전부|다)\s*(?:취소|되돌)/;
export function bulkOffIntent(text) {
  const t = String(text || '').trim();
  if (t.length > 40) return null;
  if (/["“'‘]/.test(t)) return null; // 따옴표가 있으면 제목 얘기
  if (BULK_ACTIVE.test(t) && /뭐|무엇|목록|보여|있어|있나|확인/.test(t)) return answer('chat', '', { actions: ['active:list'] }); // "켜진 거 뭐 있어"
  if (/[?？]/.test(t) && !BULK_GO.test(t)) return null;
  if ((BULK_ACTIVE.test(t) || /^(다|전부|모두|싹\s*다?)\s*(꺼|끄)\s*(줘|주라|줄래|주세요|버려)?\s*[.!~]*$/.test(t)) && BULK_GO.test(t)) return answer('chat', '', { actions: ['active:list'] });
  if (BULK_RECENT.test(t) && (BULK_GO.test(t) || /^(?:모든|전부|다)\s*작업\S*\s*[.!~]*$/.test(t))) return answer('chat', '', { actions: ['recent:list'] });
  return null;
}

// ── 앞에서 한 일 가리키기: "방금 넣은 거 할 일에도 넣어 줘", "그거 일정에도 추가해", "아까 그거 메모해 줘" ──
// lastDone = { kind: 'focus'|'todo'|'schedule', title, date, start, end, at } (service-worker 가 동작할 때마다 적어 둔다)
const REF_WORD = /(?:방금|아까|금방|좀\s*전에?|위에|앞에)\s*(?:거|것|꺼|그거|그것|(?:넣은|만든|한|잡은|예약한|적은|등록한|말한|추가한|기록한|정한)\s*(?:거|것|꺼|걸|그거)?)|(?:^|\s)(?:그거|그것|그걸|이거|이걸|저거)(?=\s|도|를|을|$)/;
const REF_TARGET = /(할\s*일|투두|todo|일정|캘린더|스케줄|메모)/i;
const REF_GO = /(넣어|넣|추가|적어|적|등록|옮겨|복사|기록|해\s*줘|해줘|저장)/;
export function refIntent(text, last) {
  const t = String(text || '').trim();
  if (t.length > 40 || !REF_WORD.test(t) || !REF_TARGET.test(t) || !REF_GO.test(t) || /[?？]|뭐|언제|지워|삭제|빼|취소/.test(t)) return null;
  const target = /메모/.test(t) ? 'memo' : /일정|캘린더|스케줄/.test(t) ? 'schedule' : 'todo';
  const fresh = last && last.title && Date.now() - (last.at || 0) < 60 * 60000;
  if (!fresh) return answer('chat', '어떤 걸 넣을지 모르겠습니다. 제목과 시간을 같이 말씀해 주십시오. 예: "내일 3시 공부 할 일에 넣어 줘"');
  const { title, date, start = '', end = '' } = last;
  const when = `${formatKo(date)}${start ? ` ${start}${end ? '~' + end : ''}` : ''}`;
  if (target === last.kind) return answer('chat', `${when} "${title}"${josa(title, "은", "는").slice(-1)} 이미 ${target === 'todo' ? '할 일' : '일정'}에 있습니다.`);
  if (target === 'memo') return answer('memo', `"${title}" (${when}) 메모에 적었습니다.`, { actions: [`memo:add:${title} (${when})`] });
  if (target === 'schedule') return answer('schedule', `${when} "${title}" 일정에 넣었습니다. 잘못 들어갔으면 ✕로 지우십시오.`, { schedules: [{ type: 'date', title, date, start, end }] });
  return answer('todo', `${when} "${title}" 할 일에 넣었습니다. 잘못 들어갔으면 ✕로 지우십시오.`, { todos: [{ date, time: start, text: end ? `${title} (~${end})` : title }] });
}

// ── 조건 알림 (background/watch.js): "비 오면 알려 줘", "내일 비 오면 아침에 알려 줘", "영하로 떨어지면", "미세먼지 나쁘면", "예산 넘으면" ──
const W_ASK = /(면|때)\s*(좀\s*)?(나한테\s*)?(알려|말해|불러|깨워|알림|경고|얘기해)|라고\s*(알려|말해)|(면|때(마다)?)\s+.{0,14}?(알려|말해|알림)/;
const W_OFF = /(비|눈|우산|영하|추위|더위|미세\s*먼지|먼지|예산|지출|조건|날씨)\s*(알림|알려\s*주는\s*거|예약)\s*(좀\s*)?(꺼|끄|취소|지워|삭제|없애|그만|해제)/;
const W_LIST = /(조건\s*알림|날씨\s*알림|알림\s*(예약|조건))\s*(목록|뭐|보여|있)/;
const W_COND_WORD = { 비: 'rain', 눈: 'rain', 우산: 'rain', 영하: 'cold', 추위: 'cold', 더위: 'hot', 미세먼지: 'dust', 먼지: 'dust', 예산: 'budget', 지출: 'spend', 조건: 'all', 날씨: 'all' };
export function watchIntent(text) {
  const t = String(text || '').trim();
  if (!t || t.length > 60) return null;
  const off = W_OFF.exec(t);
  if (off) return answer('chat', '', { actions: [`watch:off:${W_COND_WORD[off[1].replace(/\s+/g, '')] || 'all'}`] });
  if (W_LIST.test(t)) return answer('chat', '', { actions: ['watch:list'] });
  if (!W_ASK.test(t)) return null;
  const r = { cond: '', th: null, date: '', notBefore: '', repeat: /(마다|매번|매일|항상|늘)/.test(t), note: '' };
  let m;
  if (/(비|소나기|눈|강수|장마)\s*(가|이)?\s*(오|올|와|내리|예보|소식)/.test(t) || /우산\s*(필요|챙겨야|써야)/.test(t)) r.cond = 'rain';
  else if (/미세\s*먼지|초미세|황사|공기\s*(가\s*)?(안\s*좋|나쁘|나빠)/.test(t)) r.cond = 'dust';
  else if ((m = /영하\s*(\d{1,2})\s*도/.exec(t))) { r.cond = 'cold'; r.th = -Number(m[1]); }
  else if ((m = /(-?\d{1,2})\s*도\s*(이하|아래|밑|보다\s*낮)/.exec(t))) { r.cond = 'cold'; r.th = Number(m[1]); }
  else if (/영하|추워지|추우면|추워\s*지면|기온\s*(이\s*)?(떨어|내려)|얼면|얼음/.test(t)) { r.cond = 'cold'; r.th = 0; }
  else if ((m = /(\d{1,2})\s*도\s*(이상|넘|보다\s*높)/.exec(t))) { r.cond = 'hot'; r.th = Number(m[1]); }
  else if (/더워지|더우면|폭염|더워\s*지면/.test(t)) { r.cond = 'hot'; r.th = 30; }
  else if (/예산/.test(t) && /(넘|초과|다\s*쓰|오버)/.test(t)) r.cond = 'budget';
  else if ((m = /((?:\d[\d,]*(?:\.\d+)?\s*만\s*(?:\d+\s*천)?|\d[\d,]*\s*천|\d[\d,]{3,})\s*원?)\s*(넘게|이상|넘으면|넘어가면|넘)/.exec(t)) && /(쓰|썼|지출|돈|나가|가계부)/.test(t)) { r.cond = 'spend'; r.th = parseAmount(m[1].replace(/\s+/g, '').replace(/원$/, '')); }
  if (!r.cond) return null;
  const d = /모레/.test(t) ? addDays(todayStr(), 2) : /내일|(^|\s)낼(\s|$)/.test(t) ? addDays(todayStr(), 1) : /오늘/.test(t) ? todayStr() : '';
  r.date = d;
  if (/아침|오전|일어나/.test(t)) r.notBefore = '07:00';
  else if (/점심|낮/.test(t)) r.notBefore = '12:00';
  else if (/저녁|퇴근/.test(t)) r.notBefore = '18:00';
  else { const tm = findTime(t); if (tm.time && /\d\s*시/.test(t)) r.notBefore = tm.time; }
  const note = /(?:면|때(?:마다)?)\s*(.{2,30}?)\s*(?:라고|하라고|하라구)\s*(?:알려|말해)/.exec(t);
  if (note) {
    r.note = note[1].replace(/^(나한테|좀|아침에|저녁에|점심에)\s*/, '').trim();
    if (/[기하]$/.test(r.note)) r.note += '십시오'; // "우산 챙기" → "우산 챙기십시오"
  }
  r.label = { rain: '비', cold: '추위', hot: '더위', dust: '미세먼지', budget: '예산', spend: '지출' }[r.cond];
  return answer('chat', '', { actions: [`watch:draft:${JSON.stringify(r)}`] });
}

// ── 기간 일정: "내일부터 3시부터 4시까지 일주일동안 운동", "오늘부터 5일간 7시 영어 공부", "이번 주 내내 저녁 8시 헬스",
//    "내일부터 금요일까지 매일 3시 운동" → 시작 날짜 ~ 끝 날짜 동안 매일 같은 시간 일정 하나 (type 'date' + endDate)
// 예전에는 "일주일동안 운동"이 제목이 되고 첫날 하루만 들어갔다. 기간 말은 제목에서 뺀다.
const PD_NUM = { 이틀: 2, 사흘: 3, 나흘: 4, 닷새: 5, 엿새: 6, 이레: 7, 열흘: 10, 보름: 15 };
const PD_LEN = /(?<![가-힣\d])(?:한\s*)?(일주일|한\s*주|(\d{1,2})\s*주일?|(\d{1,2})\s*일|이틀|사흘|나흘|닷새|엿새|이레|열흘|보름|한\s*달|(\d)\s*(?:개월|달)|한\s*개월)\s*(?:간|동안|내내|연속|내리|연달아)(?:\s*(?:매일|날마다|맨날|계속|꾸준히))?/;
// "내일부터 일주일 3시 운동"처럼 '동안' 없이 쓴 기간 (앞에 "~부터"가 있을 때만)
const PD_LEN_BARE = /(?<=부터\s*(?:\S+\s+)?)(?<![가-힣\d])(?:한\s*)?(일주일|한\s*주|(\d{1,2})\s*주일|(\d{1,2})\s*일|이틀|사흘|나흘|열흘|보름|한\s*달|(\d)\s*(?:개월|달)|한\s*개월)(?=\s|$)(?!\s*(?:뒤|후|전|에|날))/;
const PD_WEEK = /(?<![가-힣])(이번|요번|다음|담)?\s*(주말|주)\s*(?:내내|동안|간|매일|날마다)(?:\s*(?:매일|날마다|계속))?/;
const PD_DAILY = /(?<![가-힣])(매일|날마다|맨날|매일매일)(?![가-힣])/;
const PD_SKIP = /(\d\s*원|만\s*원|얼마|제한|차단|막아|집중|타이머|알람|마다|매주|격주|[일월화수목금토]{2,7}\s*(마다|에)|\d+\s*(시간|분)\s*(만|씩)|[?？]|뭐|있어|있나|있냐|언제|보여)/;
export function periodIntent(text) {
  const t = String(text || '').trim();
  if (!t || t.length > 70 || PD_SKIP.test(t)) return null;
  if (/(일주일|이\s*주|삼\s*주|\d+\s*주|\d+\s*달|한\s*달|두\s*달|세\s*달)\s*(뒤|후)/.test(t)) return null;
  let from = '', to = '', rest = t, label = '';
  const len = PD_LEN.exec(t) || (/부터/.test(t) ? PD_LEN_BARE.exec(t) : null);
  const wk = !len && PD_WEEK.exec(t);
  const today = todayStr();
  // 시작 날짜: "내일부터", "다음 주 월요일부터", "12월 14일부터" (없으면 날짜 하나, 그것도 없으면 오늘)
  const startOf = (src) => {
    const ds = findDateExprs(src);
    const s = ds.find((d) => /^\s*(부터|에서|붙어)/.test(src.slice(d.index + d.length))) || (ds.length === 1 ? ds[0] : null);
    if (s) return { date: s.date, rest: removeSpans(src, [s]).replace(/(^|\s)(부터|에서)(?=\s|$)/g, ' ') };
    // "다음 주부터", "이번 주부터" → 그 주 월요일 (오늘보다 앞이면 오늘)
    const w = /(?<![가-힣])(이번|요번|다음|담)\s*주\s*부터/.exec(src);
    if (w) {
      const wd = new Date(today + 'T00:00:00').getDay();
      const mon = addDays(today, -((wd + 6) % 7) + (/다음|담/.test(w[1]) ? 7 : 0));
      return { date: mon < today ? today : mon, rest: src.replace(w[0], ' ') };
    }
    return { date: today, rest: src.replace(/(?<![가-힣])(앞으로|지금부터|이제부터)(?![가-힣])/, ' ') };
  };
  if (len) {
    const n = len[2] ? Number(len[2]) * 7 : len[3] ? Number(len[3]) : len[4] ? Number(len[4]) * 30
      : /일주일|한\s*주/.test(len[1]) ? 7 : /달|개월/.test(len[1]) ? 30 : PD_NUM[len[1]] || 0;
    if (!n || n < 2) return null;
    const s = startOf(t.replace(len[0], ' '));
    from = s.date; rest = s.rest; to = addDays(from, Math.min(n, 60) - 1);
    label = `${Math.min(n, 60)}일 동안`;
  } else if (wk) {
    const next = /다음|담/.test(wk[1] || '');
    const wd = new Date(today + 'T00:00:00').getDay();
    const mon = addDays(today, -((wd + 6) % 7) + (next ? 7 : 0));
    if (wk[2] === '주말') { from = addDays(mon, 5); to = addDays(mon, 6); } else { from = mon; to = addDays(mon, 6); }
    if (from < today) from = today;
    if (to <= from) return null;
    rest = t.replace(wk[0], ' ');
    label = `${next ? '다음' : '이번'} ${wk[2] === '주말' ? '주말' : '주'} 동안`;
  } else {
    // "내일부터 금요일까지 (매일) 3시 운동": 날짜 두 개 사이에 부터~까지 + (매일 또는 시간)
    const ds = findDateExprs(t);
    if (ds.length !== 2) return null;
    const between = t.slice(ds[0].index + ds[0].length, ds[1].index);
    const after = t.slice(ds[1].index + ds[1].length);
    if (!/^\s*(부터|에서|~|∼|-)\s*$/.test(between) || !/^\s*(까지|꺼정)/.test(after)) return null;
    if (!PD_DAILY.test(t) && !findTimeRange(removeSpans(t, ds)) && !findTime(removeSpans(t, ds)).time) return null;
    from = ds[0].date; to = ds[1].date;
    if (to <= from || daysBetween(from, to) > 59) return null;
    rest = removeSpans(t, ds).replace(/(^|\s)(부터|에서|까지|꺼정)(?=\s|$)/g, ' ').replace(/^\s*[~∼-]\s*/, ' ');
    label = `${daysBetween(from, to) + 1}일 동안`;
  }
  rest = rest.replace(new RegExp(PD_DAILY.source, 'g'), ' ').replace(/(?<![가-힣])(계속|꾸준히)(?![가-힣])/g, ' ');
  // 시간: "3시부터 4시까지", "3시~4시", "저녁 8시" (오전·오후가 없으면 1~7시는 오후)
  let start = '', end = '';
  const rg = findTimeRange(rest);
  if (rg) { start = rg.start; end = rg.end; rest = rg.rest; } else { const tm = findTime(rest); start = tm.time; rest = tm.rest; }
  // 시간도 "부터" 날짜도 매일도 없으면 기간 말이 아닐 수 있다 ("일주일 동안 고민 중") → 다른 규칙이나 AI
  if (!start && !/부터|에서/.test(t) && !PD_DAILY.test(t) && !wk) return null;
  // 다른 날짜·시간이 또 있으면 여러 가지를 한 번에 말한 것 ("…운동하고 모레 5시에 치과") → 조각마다 따로
  if (findDateExprs(rest).length || findTime(rest).time || /(?<=[가-힣])(하고|그리고)\s/.test(rest)) return null;
  let title = rest
    .replace(/(고정\s*)?(일정|스케줄|달력|캘린더)\s*(으로|에|로)?\s*(추가|넣어|등록|잡아|적어)\S*(\s*줘)?/g, ' ')
    .replace(/(할\s*일에?\s*)?(추가해\s*줘?|넣어\s*줘?)|(잡아|넣어|적어|등록해|기록해)\s*(줘|주라|줄래|주세요|둬|놔)\s*[.!~]*$/g, ' ')
    .replace(/(^|\s)(에는|에|엔|쯤|부터|까지|사이에?|동안|간|씩|시작해서|시작하여|그리고)(?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ').trim();
  title = toTodoText(title)
    .replace(/\s*(하려고|할려고|하려구|할\s*거니까|할\s*거라서|할\s*건데|할\s*껀데|할건데|할껀데|할\s*거야|할\s*꺼야|할\s*거임|할\s*예정이야|할\s*예정|할\s*계획이야|할\s*계획|할\s*거|할게|할래|하기로\s*했어|해야\s*해|해야\s*돼)\s*[.!~]*$/, '')
    .replace(/\s*(갈|볼)\s*(거야|꺼야|거임|건데|껀데|거니까|래|게)\s*[.!~]*$/, (m0) => (/갈/.test(m0) ? ' 가기' : ' 보기'))
    .replace(/\s*(하자|해|하기)$/, '')
    .replace(/^(나|난|저|전|우리)\s+/, '')
    .replace(/(을|를)$/, '')
    .trim();
  if (!title || title.length < 2 || /^\d/.test(title) || DATEISH.test(title)) return null;
  const item = { type: 'date', title: title.slice(0, 60), date: from, endDate: to, start, end };
  const time = start ? ` ${start}${end ? '~' + end : ''}` : ' 종일';
  return answer('schedule', `${formatKo(from)}부터 ${formatKo(to)}까지 ${label} 매일${time} "${item.title}" 넣었습니다.${start ? ' 매일 시작 전에 알림이 갑니다.' : ''} 잘못 들어갔으면 ✕로 지우십시오.`, { schedules: [item] });
}

// ── 반복 고정 일정: "매주 월요일 9시 회의", "매일 아침 8시에 물 마시라고 알려 줘", "월수금마다 7시 운동", "평일 9시~6시 알바" ──
const WD = { 일: 0, 월: 1, 화: 2, 수: 3, 목: 4, 금: 5, 토: 6 };
const WD_NAME = ['일', '월', '화', '수', '목', '금', '토'];
export function recurringIntent(text) {
  const t = text.trim();
  if (t.length > 50 || !/(매주|매일|맨날|날마다|평일|주중|주말|격주|[일월화수목금토]요일\s*마다|[일월화수목금토]{1,7}\s*마다|[일월화수목금토]{2,7}\s+(아침|저녁|오전|오후|밤)?\s*\d)/.test(t)) return null;
  if (/(\d\s*원|만\s*원|\d+\s*(시간|분)\s*만|얼마|뭐|있나|있냐|\?|목록|보여)/.test(t)) return null; // 지출·사이트 제한·질문은 다른 데서
  let days = null;
  let rest = t;
  let interval = 1;
  if (/매일|맨날|날마다/.test(t)) { days = [0, 1, 2, 3, 4, 5, 6]; rest = rest.replace(/매일|맨날|날마다/, ' '); }
  else if (/평일|주중/.test(t)) { days = [1, 2, 3, 4, 5]; rest = rest.replace(/(?:평일|주중)\s*(마다|에는|에|엔)?/, ' '); }
  else if (/주말/.test(t)) { days = [0, 6]; rest = rest.replace(/주말\s*(마다|에는|에|엔)?/, ' '); }
  else {
    if (/격주/.test(t)) interval = 2;
    // "월요일이랑 수요일", "월수금", "화·목"
    const seg = /(?:매주|격주)?\s*((?:[일월화수목금토](?:요일)?\s*(?:이랑|랑|하고|,|·|\/|와|과|및)?\s*)+)\s*(?:마다|에는|에|엔)?/.exec(rest.replace(/매주|격주/, ' '));
    if (seg) {
      const ds = [...new Set([...seg[1].replace(/요일/g, '').matchAll(/[일월화수목금토]/g)].map((m) => WD[m[0]]))];
      // "월" 한 글자는 "월급" 같은 말일 수 있으니 요일이나 마다가 붙어야만
      if (ds.length && (/요일|마다/.test(seg[0]) || ds.length >= 2)) { days = ds.sort(); rest = rest.replace(/매주|격주/, ' ').replace(seg[0], ' '); }
    }
  }
  if (!days) return null;
  // 시작 날짜: "내일부터 매일 3시 운동", "다음 주 월요일부터 평일 9시 알바" → 그날부터 (전에는 "내일부터"가 제목에 들어갔다)
  let from = '';
  const fd = findDateExprs(rest).find((d) => /^\s*(부터|에서)/.test(rest.slice(d.index + d.length)));
  if (fd) { if (fd.date > todayStr()) from = fd.date; rest = removeSpans(rest, [fd]).replace(/(^|\s)(부터|에서)(?=\s|$)/, ' '); }
  // 시간: "9시", "9시부터 11시까지", "9시~6시", "아침 8시"
  let start = '', end = '';
  const range = /((?:오전|오후|아침|저녁|밤)?\s*\d{1,2}\s*시(?:\s*반|\s*\d{1,2}\s*분)?)\s*(?:부터|~|-|에서)\s*((?:오전|오후|저녁|밤)?\s*\d{1,2}\s*시(?:\s*반|\s*\d{1,2}\s*분)?)\s*(?:까지)?/.exec(rest);
  if (range) {
    start = findTime(range[1]).time; end = findTime(range[2]).time;
    if (start && end && timeToMin(end) <= timeToMin(start) && Number(end.slice(0, 2)) < 12) end = validTime(`${Number(end.slice(0, 2)) + 12}:${end.slice(3)}`);
    rest = rest.replace(range[0], ' ');
  } else {
    const tm = findTime(rest); start = tm.time; rest = tm.rest;
  }
  let title = rest
    .replace(/(고정\s*)?(일정|스케줄)\s*(으로|에|로)?\s*(추가|넣어|등록|잡아)\S*\s*(줘)?/g, ' ')
    .replace(/(라고|하라고|으라고)?\s*(알려|말해|불러|깨워)\s*(줘|줄래|주라|주세요)?[.!~ ]*$/, (m0) => m0.replace(/\s*(알려|말해|불러|깨워).*/, ''))
    .replace(/^\s*(아침|저녁|점심|밤|오전|오후)\s+/, ' ')
    .replace(/(에|엔|에는)\s+/g, ' ')
    .replace(/\s+/g, ' ').trim();
  // "물 마시라고" → "물 마시기", "약 먹으라고" → "약 먹기", "운동하라고" → "운동하기"
  title = title.replace(/(으라|라)고$/, '기').replace(/(있어|있음|있다|해|함|가|가요|해요)$/, '').trim();
  title = toTodoText(title).replace(/^(에|은|는)\s+/, '').trim();
  if (!title || title.length < 2 || /^\d/.test(title)) return null;
  const item = { type: 'weekly', title: title.slice(0, 60), days, interval, anchor: from || todayStr(), start, end, ...(from ? { from } : {}) };
  const dayTxt = days.length === 7 ? '매일' : days.join() === '1,2,3,4,5' ? '평일' : days.join() === '0,6' ? '주말' : `${interval === 2 ? '격주' : '매주'} ${days.map((d) => WD_NAME[d]).join('·')}`;
  const timeTxt = start ? ` ${start}${end ? '~' + end : ''}` : '';
  return answer('schedule', `${from ? formatKo(from) + '부터 ' : ''}${dayTxt}${timeTxt} "${item.title}" 고정 일정으로 기록했습니다.${start ? ' 시작 전에 알림이 갑니다.' : ''} 잘못 들어갔으면 ✕로 지우십시오.`, { schedules: [item] });
}

// ── 할 일 끝내기·지우기: "장보기 다 했어", "우산 챙기기 지워 줘" (지우기는 확인 카드) ──
const TD_DONE = /\s*(다\s*)?(했어|했음|했다|했당|끝냈어|끝났어|끝|완료|마쳤어|해치웠어|처리했어)\s*(요)?[.!~ ]*$/;
const TD_DEL = /\s*(좀\s*)?(지워|삭제해|빼|없애|취소해)\s*(줘|줄래|주라|라)?[.!~ ]*$/;
const tdKey = (s) => String(s || '').replace(/\s+/g, '').replace(/(하)?기$/, '');
export function todoEditIntent(text, todos = []) {
  const t = text.trim();
  const done = TD_DONE.test(t), del = !done && TD_DEL.test(t);
  if ((!done && !del) || t.length > 40) return null;
  const q = t.replace(done ? TD_DONE : TD_DEL, '').replace(/(할\s*일|투두)(에서|에)?\s*/, '').replace(/(을|를|은|는|도)$/, '').trim();
  const k = tdKey(q);
  if (k.length < 2) return null;
  const open = todos.filter((x) => !x.done || del);
  const hits = open.filter((x) => { const xk = tdKey(x.text); return xk && (xk === k || xk.includes(k) || k.includes(xk)); });
  if (!hits.length) return null; // 할 일에 없는 말이면 다른 규칙(메모·가계부 등)이나 AI로
  const today = todayStr();
  hits.sort((a, b) => Math.abs(daysBetween(today, a.date || today)) - Math.abs(daysBetween(today, b.date || today)));
  const h = hits[0];
  const when = h.date && h.date !== today ? ` (${formatKo(h.date)})` : '';
  if (done) return answer('todo', `"${h.text}"${when} 완료로 표시했습니다. 잘못됐으면 체크를 다시 누르십시오.`, { actions: [`todo:done:${h.id}`] });
  return answer('todo', `"${h.text}"${when} 할 일을 지우시겠습니까?`, { choices: [{ label: '지우기', action: `todo:del:${h.id}`, tone: 'danger' }, { label: '그대로 두기', action: 'todo:keep' }] });
}

// ── 반복 알람: "세 시간마다 알람 맞춰 줘 운동해야 해", "30분마다 물 마시라고 알려 줘", "운동 알람 꺼 줘" ──
const RA_EVERY = /(\d+(?:\.\d+)?)\s*(시간|분)\s*(반\s*)?(?:마다|간격으로|에\s*한\s*번씩?)/;
export function repeatAlarmIntent(text) {
  const t = text.trim();
  if (/반복\s*(알람|알림)\s*(목록|뭐|보여|있)/.test(t)) return answer('timer', '', { actions: ['repalarm:list'] });
  const off = /^(.*?)\s*(반복\s*)?(알람|알림)\s*(을|를|은|는|도)?\s*(다\s*)?(좀\s*)?(꺼|끄|취소|지워|그만|해제|없애)/.exec(t);
  if (off && (/반복|마다/.test(t) || (off[1].trim() && !/타이머|조건|날씨|비|눈|영하|예산|지출|먼지|집중|크롬|모든|전부/.test(off[1])))) {
    const q = off[1].replace(/(마다\s*(울리는|오는)?|반복|울리는|그|이|저)\s*/g, ' ').replace(/\s+/g, ' ').trim();
    if (!q && !/반복|마다/.test(t)) return null;
    return answer('timer', '', { actions: [`repalarm:off:${q || 'all'}`] });
  }
  const m = RA_EVERY.exec(t);
  if (!m || !/(알람|알려|알림|깨워|불러|울려|말해|해야|하라고|챙겨|으라고|라고)/.test(t)) return null;
  const min = Math.round(Number(m[1]) * (m[2] === '시간' ? 60 : 1) + (m[3] ? (m[2] === '시간' ? 30 : 0.5) : 0));
  if (min < 5 || min > 24 * 60) return null;
  let label = t.replace(m[0], ' ')
    .replace(/(반복\s*)?(알람|알림|타이머)\s*(좀\s*)?(설정|맞춰|켜|해|걸어|울려)?\s*(해\s*)?(줘|줄래|주라|주세요)?/g, ' ')
    .replace(/(알려|말해|불러|깨워|울려)\s*(줘|줄래|주라|주세요|주고|주면|줘서)?/g, ' ')
    .replace(/[,.!~，]+/g, ' ')
    .replace(/^(나|저|난|좀)\s+/, ' ')
    .replace(/\s+/g, ' ').trim();
  label = label.replace(/\s*(해야\s*(해|돼|됨|함|하니까|하거든)?|하라고|해라고)[.!~ ]*$/, '').replace(/(으라|라)고$/, '기').replace(/(을|를)$/, '').trim();
  if (label.length > 20 || /^\d/.test(label)) label = label.slice(0, 20);
  return answer('timer', '', { actions: [`repalarm:set:${min}|${label || '알람'}`] });
}

// ── 고유어 숫자: "세 시간" → "3시간", "두 시 반" → "2시 반", "삼십 분" → "30분" ──
const NATIVE = { 한: 1, 두: 2, 세: 3, 석: 3, 네: 4, 넉: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10, 열한: 11, 열두: 12 };
const SINO = { 일: 1, 이: 2, 삼: 3, 사: 4, 오: 5, 육: 6, 칠: 7, 팔: 8, 구: 9 };
// "오천원", "만오천원", "이만 삼천원", "삼천오백원" → 숫자 (가계부가 "오"를 품목으로 읽던 문제)
function korMoney(w) {
  let total = 0, sec = 0;
  for (const m of w.matchAll(/([일이삼사오육칠팔구])?\s*(만|천|백|십)/g)) {
    const d = m[1] ? SINO[m[1]] : 1;
    if (m[2] === '만') { total += (sec + (m[1] ? d : sec ? 0 : 1)) * 10000; sec = 0; } else sec += d * { 천: 1000, 백: 100, 십: 10 }[m[2]];
  }
  return total + sec;
}
export function nativeNums(t) {
  return t
    .replace(/(?<![가-힣\d])((?:[일이삼사오육칠팔구]?\s*(?:만|천|백|십)\s*)+)원/g, (m0, w) => (/[일이삼사오육칠팔구백십]/.test(w) ? `${korMoney(w)}원` : m0))
    .replace(/(?<![가-힣])(열한|열두|다섯|여섯|일곱|여덟|아홉|한|두|세|석|네|넉|열)\s*(시간|시(?![작키])|번)/g, (_, n, u) => `${NATIVE[n]}${u}`)
    .replace(/(?<![가-힣])([이삼사오]?)십\s*([일이삼사오육칠팔구]?)\s*(분|초)/g, (_, a, b, u) => `${(a ? SINO[a] : 1) * 10 + (b ? SINO[b] : 0)}${u}`)
    .replace(/이\s*주\s*(뒤|후)/g, '2주 $1')
    .replace(/삼\s*주\s*(뒤|후)/g, '3주 $1')
    .replace(/한\s*달\s*(뒤|후)/g, '1달 $1')
    .replace(/두\s*달\s*(뒤|후)/g, '2달 $1')
    .replace(/세\s*달\s*(뒤|후)/g, '3달 $1');
}

// ── 조각 취소: "밥 사먹을 건데 아니다 이건 적지 마", "아니 그건 빼" → 그 조각은 버린다 ──
const CANCEL_CLAUSE = /(아니다|아니야|아니|아냐|아님|ㄴㄴ)\s*,?\s*(이건|그건|이거|그거|이것|그것|그\s*건)?\s*(적지\s*마|쓰지\s*마|넣지\s*마|기록\s*하지\s*마|하지\s*마|빼|지워|취소|없던\s*걸로|됐어|안\s*적어도)|(?:(?:아니|아니다|아냐)\s*,?\s*)?(?:그게|그건|그거|이게)\s*아니(?:라|고)(?=\s|$)/;
const PART_DAY = /(아침|점심|저녁|밤|새벽|오전|오후)/;

// ── 기억해 둘 날: "3월 22일은 동생 생일이야", "엄마 생신은 음력 8월 15일", "엄마 생신 전날 선물 사야 해" (background/named-dates.js) ──
const ND_KIND = '(생일|생신|결혼\\s*기념일|기념일|기일|제사)';
const ND_END = '\\s*(?:이야|이에요|예요|이다|임|야|이거든|이니까|입니다|이고|이래|래)?\\s*(?:(?:으)?로\\s*(?:바꿔|수정|변경|고쳐)\\S*\\s*(?:줘)?)?\\s*(?:기억해\\s*(?:줘|둬|놔)?|저장해\\s*(?:줘|둬)?|등록해\\s*(?:줘)?|적어\\s*(?:둬|줘|놔)?|알아\\s*둬)?\\s*[.~ ]*$';
const ND_DATE = '(?:(음력|양력)\\s*)?(?:(\\d{4})\\s*년\\s*)?(\\d{1,2})\\s*월\\s*(\\d{1,2})\\s*일';
const ND_SAVE1 = new RegExp(`^${ND_DATE}\\s*(?:은|는|이|이요|가)?\\s*(.+?)\\s*(?:의\\s*)?${ND_KIND}${ND_END}`);
const ND_SAVE2 = new RegExp(`^(.+?)\\s*(?:의\\s*)?${ND_KIND}\\s*(?:은|는|이|가)?\\s*${ND_DATE}${ND_END}`);
// "사귄 날", "만난 날" 같은 시작일 (기념일 세기용)
const AN_KIND = '(사귄|사귀기\\s*시작한|연애\\s*시작한|만난|처음\\s*만난|결혼한|입사한|입대한|전역한)';
const AN_SAVE1 = new RegExp(`^${ND_DATE}\\s*(?:에|부터)?\\s*(?:우리\\s*)?(사귀기\\s*시작했|사귀었|사겼|사귀기로\\s*했|연애\\s*시작했|만났|처음\\s*만났|결혼했|입사했|입대했|전역했)\\S*\\s*[.~ ]*$`);
const AN_SAVE2 = new RegExp(`^(?:우리\\s*)?${AN_KIND}\\s*날\\s*(?:은|는|이)?\\s*${ND_DATE}${ND_END}`);
const anKind = (v) => (/사귀|사귄|사겼|연애/.test(v) ? '사귄 날' : /처음\s*만|만났|만난/.test(v) ? '만난 날' : /결혼/.test(v) ? '결혼한 날' : /입사/.test(v) ? '입사한 날' : /입대/.test(v) ? '입대한 날' : /전역/.test(v) ? '전역한 날' : '');
const ND_REF = new RegExp(`(?<![가-힣])((?:우리\\s*|울\\s*)?[가-힣A-Za-z]{1,6})\\s*(?:의\\s*)?${ND_KIND}\\s*(전전날|전날|하루\\s*전|이틀\\s*전|사흘\\s*전|일주일\\s*전|(\\d+)\\s*일\\s*전|당일|날)?(?:에|엔|에는|까지)?`);

function ndWho(raw) {
  const w = String(raw || '').replace(/^(우리|울)\s*/, '').trim();
  return normWho(w || '나');
}
const NOT_WHO = /^(내일|오늘|모레|다음|이번|저번|지난|무슨|어떤|그|이|저|올해|내년|매년|해마다|선물|케이크)$/;
function lunarSolarYear(m, d, y) { return { month: Number(m), day: Number(d), ...(y ? { year: Number(y) } : {}) }; }

// 저장 말이면 저장 action, 아니면 null
function namedSaveIntent(t) {
  let m = ND_SAVE1.exec(t);
  if (m && !NOT_WHO.test(m[5].trim())) {
    const q = { who: ndWho(m[5]), kind: normKind(m[6]), lunar: m[1] === '음력', ...lunarSolarYear(m[3], m[4], m[2]) };
    return answer('chat', '', { actions: [`ndate:save:${JSON.stringify(q)}`] });
  }
  m = ND_SAVE2.exec(t);
  if (m && !NOT_WHO.test(m[1].trim())) {
    const q = { who: ndWho(m[1]), kind: normKind(m[2]), lunar: m[3] === '음력', ...lunarSolarYear(m[5], m[6], m[4]) };
    return answer('chat', '', { actions: [`ndate:save:${JSON.stringify(q)}`] });
  }
  m = AN_SAVE1.exec(t);
  if (m) return answer('chat', '', { actions: [`ndate:save:${JSON.stringify({ who: '나', kind: anKind(m[5]), lunar: false, ...anYear(m[3], m[4], m[2]) })}`] });
  m = AN_SAVE2.exec(t);
  if (m) return answer('chat', '', { actions: [`ndate:save:${JSON.stringify({ who: '나', kind: anKind(m[1]), lunar: false, ...anYear(m[4], m[5], m[3]) })}`] });
  return null;
}
// 시작일은 연도가 없으면 가장 최근에 지난 그 날짜로
function anYear(mo, d, y) {
  if (y) return { month: Number(mo), day: Number(d), year: Number(y) };
  const ty = Number(todayStr().slice(0, 4));
  const s = `${ty}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return { month: Number(mo), day: Number(d), year: s > todayStr() ? ty - 1 : ty };
}

// 기념일 세기: "사귄 지 며칠 됐어", "사귄 지 100일 언제야", "우리 1주년 언제야", "만난 지 1000일"
const AN_COUNT = /(사귄\s*지|사귀고|연애한\s*지|만난\s*지|결혼한\s*지|입사한\s*지|입대한\s*지|전역한\s*지|우리)\s*(?:(\d+)\s*(일|주년|년|달|개월)\s*(?:은|는|이)?\s*(?:언제|며칠|몇\s*일)|며칠|몇\s*일|얼마나|몇\s*년|몇\s*달)/;
function anniversaryIntent(t, list) {
  const m = AN_COUNT.exec(t);
  if (!m) return null;
  let kind = anKind(m[1]);
  if (!kind) { if (m[1] !== '우리' || !m[2]) return null; kind = '사귄 날'; }
  const e = list.find((x) => x.who === '나' && x.kind === kind) || (m[1] === '우리' ? list.find((x) => x.who === '나' && /날$/.test(x.kind)) : null);
  if (!e || !e.year) {
    return answer('chat', `${kind}이 언제입니까. "2025년 3월 1일"처럼 말씀하시면 기억해 두고 바로 세어 드리겠습니다.`, { actions: [`ndate:ask:${JSON.stringify({ who: '나', kind, orig: t })}`] });
  }
  const start = `${e.year}-${String(e.month).padStart(2, '0')}-${String(e.day).padStart(2, '0')}`;
  const today = todayStr();
  if (m[2]) {
    const n = Number(m[2]);
    let target;
    if (m[3] === '일') target = addDays(start, n - 1); // 한국식: 시작한 날이 1일
    else {
      const months = m[3] === '주년' || m[3] === '년' ? n * 12 : n;
      const d = new Date(e.year, e.month - 1 + months, e.day);
      target = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
    const left = daysBetween(today, target);
    const label = `${n}${m[3] === '년' ? '주년' : m[3]}`;
    return answer('dday', `${label}은 ${formatKo(target)}입니다. ${left > 0 ? `${left}일 남았습니다.` : left === 0 ? '오늘입니다.' : `${-left}일 지났습니다.`}`,
      left > 0 ? { choices: [{ label: '디데이로 등록', action: `ndate:dday:${target}|${label}` }] } : {});
  }
  const days = daysBetween(start, today) + 1;
  const next100 = Math.ceil(days / 100) * 100 === days ? days + 100 : Math.ceil(days / 100) * 100;
  return answer('dday', `오늘이 ${days}일째입니다 (${formatKo(start)}부터). ${next100}일은 ${formatKo(addDays(start, next100 - 1))}입니다.`);
}

export async function namedDateAnswer(t, ctx) {
  const list = Array.isArray(ctx.namedDates) ? ctx.namedDates : [];
  // 되묻기에 대한 답: "3월 22일", "음력 8월 15일이야" → 저장하고 원래 부탁을 이어서
  const ask = ctx.ndateAsk;
  if (ask && Date.now() - (ask.at || 0) < 10 * 60000) {
    const dm = new RegExp(`^(?:${['그건', '그날은', '생일은', '생신은'].join('|')})?\\s*${ND_DATE}${ND_END}`).exec(t);
    if (dm) {
      const q = { who: ask.who, kind: ask.kind, lunar: dm[1] === '음력', ...(/날$/.test(ask.kind) ? anYear(dm[3], dm[4], dm[2]) : lunarSolarYear(dm[3], dm[4], dm[2])) };
      const saved = { ...q, id: 'new', remind: 0 };
      const save = answer('chat', '', { actions: [`ndate:save:${JSON.stringify(q)}`] });
      const rest = ask.orig ? await localAnswer(ask.orig, { ...ctx, ndateAsk: null, namedDates: [...list.filter((x) => !(x.who === q.who && x.kind === q.kind)), saved] }) : null;
      return rest && realAnswer(rest) ? mergeAnswers([save, rest]) : save;
    }
    if (/^(몰라|모르겠|됐어|취소|아니|그만|나중에)/.test(t)) return answer('chat', '알겠습니다. 필요하시면 다시 말씀하십시오.', { actions: ['ndate:askclear'] });
  }
  // 목록
  if (/(기념일|생일|생신|기억해\s*둔\s*날|저장한\s*날|기억한\s*날|기억해\s*둔\s*거)\s*(들\s*)?(목록|뭐|뭐뭐|보여|알려\s*줘|다\s*보여|있어|있나|저장된)/.test(t) && !ND_REF.test(t.replace(/^(저장한|기억한|기억해\s*둔)\s*/, '')) || /^(저장한|기억한|기억해\s*둔)\s*(기념일|날|생일)/.test(t)) {
    return answer('chat', '', { actions: ['ndate:list'] });
  }
  const save = namedSaveIntent(t);
  if (save) return save;
  const an = anniversaryIntent(t, list);
  if (an) return an;
  const r = ND_REF.exec(t);
  if (!r || NOT_WHO.test(r[1].trim())) return null;
  const who = ndWho(r[1]), kind = normKind(r[2]);
  const e = list.find((x) => x.who === who && x.kind === kind);
  // 지우기
  if (/(지워|삭제|빼|잊어|없애)/.test(t)) return answer('chat', '', { actions: [`ndate:delask:${who}|${kind}`] });
  // 부탁이 없는 말("동생 생일 파티 재밌었다")은 건드리지 않는다
  const asking = /(언제|며칠|몇\s*일|남았|디데이|D-?day|해야|가야|사야|챙겨|알려|기록|넣어|추가|준비|예약|뭐|\?)/i.test(t);
  if (!asking) return null;
  const name = nameOf({ who, kind });
  if (!e) {
    return answer('chat', `${name}이 언제입니까. "3월 22일"처럼 말씀하시면 기억해 두고 이어서 처리하겠습니다. 음력이면 "음력 8월 15일"이라고 하십시오.`,
      { actions: [`ndate:ask:${JSON.stringify({ who, kind, orig: t })}`] });
  }
  const next = nextOccurrence(e);
  if (!next) return null;
  const offTxt = r[3] || '';
  const off = /전전날|이틀/.test(offTxt) ? 2 : /사흘/.test(offTxt) ? 3 : /일주일/.test(offTxt) ? 7 : /전날|하루/.test(offTxt) ? 1 : r[4] ? Number(r[4]) : 0;
  // 묻는 말: "엄마 생신 언제야", "동생 생일 며칠 남았어"
  if (/(언제|며칠|몇\s*일|남았|디데이|D-?day)/i.test(t) && !/(해야|가야|사야|챙겨|기록|넣어|추가|예약)/.test(t)) {
    const left = daysBetween(todayStr(), next);
    return answer('dday', `${name}은 ${e.lunar ? `음력 ${e.month}월 ${e.day}일, 다음은 양력 ` : ''}${formatKo(next)}입니다. ${left === 0 ? '오늘입니다.' : `${left}일 남았습니다.`}`);
  }
  // 할 일·알림: 그 날짜로 바꿔 넣고 보통 규칙으로 처리 ("어머니 생신 선물 사기")
  let date = addDays(next, -off);
  if (date < todayStr()) date = addDays(nextOccurrence(e, addDays(next, 1)), -off);
  const replaced = t.slice(0, r.index) + ` ${date} ${name} ` + t.slice(r.index + r[0].length);
  return { replaced: replaced.replace(/\s+/g, ' ').trim(), note: off ? `${name} ${off === 1 ? '하루' : off + '일'} 전` : name };
}

// ── 공휴일: "다음 연휴 언제야", "공휴일 언제야", "추석 언제야", "이번 달 공휴일", "설날 며칠 남았어" ──
const HOLI_NAMES = { 설날: '설날', 설: '설날', 구정: '설날', 추석: '추석', 한가위: '추석', 어린이날: '어린이날', 크리스마스: '성탄절', 성탄절: '성탄절', 광복절: '광복절',
  한글날: '한글날', 개천절: '개천절', 삼일절: '삼일절', 현충일: '현충일', 신정: '신정', 석가탄신일: '부처님오신날', 부처님오신날: '부처님오신날', 초파일: '부처님오신날' };
export function holidayIntent(t) {
  const today = todayStr();
  if (!/(언제|며칠|몇\s*일|남았|알려|뭐\s*있|무슨|있어|있나|보여|목록|\?)/.test(t) && !/^(이번|이|다음|담|올해|내년)?\s*(달|해)?\s*(공휴일|연휴|빨간\s*날)\s*(은|는)?\s*$/.test(t)) return null;
  const key = Object.keys(HOLI_NAMES).sort((a, b) => b.length - a.length).find((k) => new RegExp(`(?<![가-힣])${k}(?=은|는|이|가|까지|에|날|\\s|$|연휴|\\?)`).test(t));
  if (/연휴/.test(t) && !key && /(다음|언제|남았|이번|가까운)/.test(t)) {
    const b = nextLongBreak(today);
    if (!b) return null;
    const left = daysBetween(today, b.from);
    return answer('schedule', `다음 연휴는 ${formatKo(b.from)}~${formatKo(b.to)}, ${b.len}일입니다 (${b.names.join('·')}). ${left > 0 ? `${left}일 남았습니다.` : '지금 연휴 중입니다.'}`);
  }
  if (key) {
    const name = HOLI_NAMES[key];
    const hit = upcomingHolidays(today).filter((h) => h.name.split('·').includes(name));
    if (!hit.length) return null;
    const first = hit[0].date, last = hit.filter((h) => daysBetween(first, h.date) <= 2).pop().date;
    const left = daysBetween(today, first);
    const span = first === last ? formatKo(first) : `${formatKo(first)}~${formatKo(last)}`;
    const sub = upcomingHolidays(first, 6).find((h) => h.name === '대체공휴일' && daysBetween(last, h.date) <= 3);
    return answer('schedule', `${name}은 ${span}입니다.${sub ? ` 대체공휴일 ${formatKo(sub.date)}까지 쉽니다.` : ''} ${left === 0 ? '오늘입니다.' : `${left}일 남았습니다.`}`);
  }
  if (/(공휴일|빨간\s*날|쉬는\s*날|노는\s*날)/.test(t)) {
    const month = /(이번|이)\s*달|이달/.test(t) ? today.slice(0, 7) : /(다음|담)\s*달/.test(t) ? addDays(today.slice(0, 8) + '28', 7).slice(0, 7) : '';
    const year = /올해|올\s*해|금년/.test(t) ? today.slice(0, 4) : /내년/.test(t) ? String(Number(today.slice(0, 4)) + 1) : '';
    if (month || year) {
      const list = [...holidaysOf(Number((month || year).slice(0, 4)))].filter(([d]) => d.startsWith(month || year) && (year || d >= today.slice(0, 8) + '01'));
      const label = month ? `${Number(month.slice(5))}월` : `${year}년`;
      return answer('schedule', list.length ? `${label} 공휴일입니다.\n` + list.map(([d, n]) => `· ${formatKo(d)} ${n}`).join('\n') : `${label}에는 공휴일이 없습니다.`);
    }
    const next = upcomingHolidays(addDays(today, 1))[0];
    return next ? answer('schedule', `다음 공휴일은 ${formatKo(next.date)} ${next.name}입니다. ${daysBetween(today, next.date)}일 남았습니다.`) : null;
  }
  return null;
}

// ── 사투리 끝말 → 표준말 (뜻은 그대로, 맞추기 전에만 씀): "켜주이소", "맞춰도", "해주쇼", "켜불어", "해줘유", "맞춰줍서", "비 오믄" ──
const DIALECT = [
  [/(?<![가-힣])(낼\s*모레|내일\s*모레)(?![가-힣])/g, '모레'],                        // 낼모레 = 모레
  [/(주|줘)\s*(이소|이소예|이소마|소)(?=[\s.~]*$)/, '줘'],          // 경상: 해주이소, 켜주소
  [/(줘|주)(쇼|씨요|시오잉|랑께|부러|잉|유|라이|요잉)(?=[\s.~]*$)/, '줘'], // 전라·충청: 해주쇼, 알려주랑께, 켜줘유
  [/주셔유(?=[\s.~]*$)/, '주세요'], [/(줍서|줍써|줍써양|줍서예)(?=[\s.~]*$)/, '줘'], // 충청·제주
  [/(켜|꺼|맞춰|알려|틀어|열어|해|찾아|적어|지워|보여)\s*도(?=[\s.~]*$)/, '$1 줘'], // 경상: 켜도, 알려도 (문장 끝에서만)
  [/(켜|꺼|틀어|열어|해|지워)\s*(불어|부러|뿌라|뿌려|삐라|버려)(?=[\s.~]*$)/, '$1 줘'],
  [/(꺼|끄)라(?=[\s.~]*$)/, '꺼 줘'],
  [/(해|돼|가)유(?=[\s.~]*$)/, '$1'], [/(해|켜)\s*주드래요(?=[\s.~]*$)/, '$1 줘'], [/드래요(?=[\s.~]*$)/, '요'],
  [/([가-힣])믄(?=\s)/g, '$1면'],
  [/(?!메)([가-힣])모(?=\s+[가-힣]*(알려|말해|불러|깨워|해|켜|꺼))/g, '$1면'],          // 경상: 비 오모 알려 줘
  [/(?<=\d\s*시(?:\s*반)?)\s*(꺼정|까정|까장)(?=\s|$)/g, '까지'],                // 경상·전라: 3시꺼정
  [/(?<![가-힣])쫌(?=\s)/g, '좀'], [/(?<![가-힣])고마(?=\s)/g, ''],              // 쫌 = 좀, 고마 = 그만/그냥
  [/([었았였썼했갔샀])데이(?=[\s.~]*$)/, '$1다'], [/([었았였썼했갔샀])당께(?=[\s.~]*$)/, '$1다'],                                    // 오믄, 하믄
  [/\s+(아이가\s*그쟈|아이가|데이|예)(?=[\s.~]*$)/, ''], [/(?<=다)카이(?=[\s.~]*$)/, ''], // 끝에 붙는 말
  [/된다카이(?=[\s.~]*$)/, '된다'], [/한다카이(?=[\s.~]*$)/, '한다']
];
export function normalizeDialect(t) {
  let x = t;
  for (const [re, to] of DIALECT) x = x.replace(re, to);
  return x.replace(/\s+/g, ' ').trim();
}

// ── 체크 부탁: "내일 아침에 일어나서 물 마시는지 체크해 줘", "자기 전에 약 먹었는지 확인해 줘" → 시간 있는 할 일 ──
const CHECK_RE = /^(.+?)(했는지|하는지|었는지|았는지|였는지|는지|ㄴ지)\s*(?:좀\s*)?(?:꼭\s*)?(체크|확인|점검|물어봐|물어|챙겨|봐)\s*(?:해\s*줘|해\s*주라|해\s*줄래|해\s*주세요|해|줘|좀|해\s*봐)?[.~ ]*$/;
const CHECK_WHEN = [
  [/(아침에\s*)?(일어나서|일어나면|일어나자마자|기상\s*(하면|해서|후)?|눈\s*뜨면)/, '08:00'], [/(출근|등교)\s*(전에?|하기\s*전에?)/, '08:00'],
  [/(자기|잠들기|자러\s*가기)\s*전에?|잘\s*때/, '22:30'], [/(퇴근|하교)\s*(하고|하면|후에?)/, '18:30'],
  [/점심\s*(먹고|먹은\s*뒤|후에?|때|에)?/, '12:30'], [/저녁\s*(먹고|먹은\s*뒤|후에?|때|에)?/, '19:00'], [/아침\s*(먹고|에|때)?/, '08:00'], [/밤\s*(에|때)?/, '21:00']
];
export function checkIntent(t) {
  const m = CHECK_RE.exec(t);
  if (!m || t.length > 50) return null;
  const d = findDate(m[1]);
  const tm = findTime(d.rest);
  let rest = tm.rest, time = tm.time, whenWord = '';
  for (const [re, hm] of CHECK_WHEN) {
    const w = re.exec(rest);
    if (w) { if (!time) time = hm; whenWord = w[0].trim(); rest = rest.replace(w[0], ' '); break; }
  }
  let stem = rest.replace(/^\s*(나|저|난|좀|꼭)\s+/, ' ').replace(/^\s*(에|엔|에는)\s+/, ' ').replace(/(에|엔)\s*$/, '').replace(/\s+/g, ' ').trim();
  if (!stem || /^(이거|그거|저거|이게|그게|저게|이것|그것|여기|거기|내가|제가|뭐)(\s|$)|(맞|괜찮|있|없|좋|싫|많|적|크|작)$/.test(stem)) return null; // "이거 맞는지 확인해 줘"는 할 일이 아님
  // "보냈" → "보내", "갔" → "가" (지난 일로 물어도 할 일은 기본형)
  const last = stem.charCodeAt(stem.length - 1);
  if (last >= 0xac00 && last <= 0xd7a3 && (last - 0xac00) % 28 === 20) stem = stem.slice(0, -1) + String.fromCharCode(last - 20);
  stem = stem.replace(/(잠가|담가|꺼|써|떠|꿔|켜)$/, (x) => ({ 잠가: '잠그', 담가: '담그', 꺼: '끄', 써: '쓰', 떠: '뜨', 꿔: '꾸', 켜: '켜' }[x]));
  const title = (/했|하/.test(m[2]) ? `${stem}${/하$/.test(stem) ? '기' : '하기'}` : `${stem}기`).replace(/\s+기$/, '기').replace(/(\S)하하기$/, '$1하기');
  if (title.length < 2 || title.length > 30) return null;
  const when = `${formatKo(d.date)}${time ? ' ' + time : ''}`;
  return answer('todo', `${when}에 "${title}" 체크 항목으로 넣었습니다.${time ? ' 시간이 되기 전에 알리겠습니다. 하셨으면 체크하십시오.' : ' 하셨으면 체크하십시오.'}`,
    { todos: [{ date: d.date, time, text: title }] });
}


// ── 집중 중 유튜브 분류 (modules/limiter/yt-gate.js · content/ytgate.js · background/yt-gate.js) ──
// "강의만 볼래", "음악이랑 강의만", "유튜브는 뉴스만", "유튜브 노래만 틀게 해줘", "게임 영상만 막아 줘", "유튜브 게임 빼고 다 봐도 돼"
// "이 채널은 허용", "이 채널 허용 취소". 실제 저장·적용은 서비스 워커(ytgate: 동작)에서 한다.
const YG_KIND_SRC = '노래|음악|뮤직|music|플리|플레이\\s*리스트|브금|bgm|노동요|lofi|로파이|강의|강좌|인강|수업|교육|lecture|강연|튜토리얼|공부|뉴스|시사|news|스포츠|축구|야구|농구|배구|하이라이트|게임|겜|game|예능|코미디|개그|영화|애니';
const YG_ONLY = new RegExp(`(${YG_KIND_SRC})(\\s*(영상|동영상|채널|들|쪽|관련|용|방송|위주로|위주))*\\s*(만|위주로|위주)(?![가-힣])|(${YG_KIND_SRC})(\\s*(영상|동영상|채널|들|쪽|관련|용|방송|위주로|위주))*\\s*만\\s*(볼|보|봐|들|틀|나|허용|열|되|돼|가능|남|켜|키|재생)`, 'i');
const YG_VIEW = /(볼|보게|봐|보여|보자|보이게|나오|나와|허용|되게|돼|재생|틀|들을|듣게|열어|남겨)/;
const YG_EXC = /(빼고|말고|제외)/;
const YG_BLOCK = /(막아|막기|막을|막자|막고|차단|금지|안\s*나오게|못\s*보게|안\s*보이게|가려|숨겨)/;
const YG_OTHERS = /(다른|나머지|딴|모든|전부|다)\s*(사이트|탭|웹|페이지|창|인터넷)|(사이트|탭|인터넷)\s*(도|들도|는)?\s*(전부|다|모두|싹)/;
const YG_TASK = /(그리려고|그리려구|그릴\s*거|그려야|그림|하려고|하려구|할\s*거라서|해야\s*(해|돼|되|하니까|해서|하거든)|하니까|공부|작업|과제|집중|써야|쓰려고|읽어야|코딩|일\s*하|시험)/;
const YG_SCOPE = /(유튜브|유튭|유투브|유트브|youtube)\s*(는|은|에서|에선|에서는|선|에)\s/i;
export function ytGateIntent(text) {
  const t = String(text || '').trim();
  if (!t || t.length > 50 || t.startsWith('/')) return null;
  // 채널: "이 채널은 항상 허용해 줘", "지금 보는 채널 허용", "이 채널 허용 취소"
  if (/(이|지금|요|이거|지금\s*보는|이\s*영상)\s*(유튜브\s*)?(채널|유튜버)/.test(t)) {
    if (/(허용\s*(취소|빼|해제|지워|없애)|빼\s*줘|빼줘|막아|차단|지워|삭제|해제|취소)/.test(t)) return answer('chat', '', { actions: ['ytgate:chan:del'] });
    if (/(허용|열어|풀어|봐도|볼\s*수|괜찮|예외|화이트)/.test(t)) return answer('chat', '', { actions: ['ytgate:chan:add'] });
    return null;
  }
  if (/(유튜브|유튭|유투브)\s*(분류|거르기|필터)\s*(뭐|어떻게|확인|알려)/.test(t)) return answer('chat', '', { actions: ['ytgate:status'] });
  const g = parseGate(t);
  if (!g) return null;
  const hasYT = YT_WORD.test(t);
  // "유튜브 음악 말고 다른 사이트도 전부 집중할래" → 유튜브(그 분류)만 두고 나머지 사이트를 다 덮는다.
  // 이미 "유튜브 노래만"으로 유튜브만 거르고 있으면 그 집중을 넓힌다. 시간을 같이 말하면 집중 예약(focusPlanIntent)이 받는다
  if (YG_OTHERS.test(t) && /(집중|막|꺼|끄|덮|차단|닫|못\s*(하게|들어가게|보게))/.test(t) && !/(동안|까지|부터|\d\s*시|내일|모레|하루\s*종일|종일)/.test(t)) {
    return answer('chat', '', { actions: [`ytgate:widen:${KIND_ORDER.filter((k) => g.kinds.includes(k)).join(',')}`] });
  }
  const onlyForm = YG_ONLY.test(t);
  const excForm = YG_EXC.test(t) || YG_BLOCK.test(t);
  // "유튜브는 음악 말고 다 막아" → 유튜브 안에서만 (다른 사이트는 그대로). 범위 말이 없으면 집중 예약(focusPlanIntent)이 받는다
  if (YG_EXC.test(t) && /(막|차단|꺼|끄|닫|덮)/.test(t) && !YG_SCOPE.test(t)) return null;
  if (!onlyForm && !excForm) return null;
  if (!hasYT) {
    if (g.mode === 'except' || !onlyForm) return null;
    const bare = /^[가-힣a-z\s,·]{1,20}만\s*[.!~]*$/i.test(t) && t.length <= 14;
    if (!YG_VIEW.test(t) && !bare) return null;
    // "공부만 해야지", "음악만 들을래"(그냥 혼잣말)는 영상 얘기가 아니다
    if (g.kinds.every((k) => k === 'lecture') && !/(강의|강좌|인강|수업|교육|lecture|강연|튜토리얼)/i.test(t)) return null;
    if (g.kinds.every((k) => k === 'music') && !/(나오게|나오도록|허용|되게|볼래|보게|재생|틀|열어)/.test(t) && !bare) return null;
  }
  if (/(추천|찾아|검색|알려|뭐\s*있|있어\?)/.test(t) && !/(만|빼고|말고|막)/.test(t)) return null;
  // 시간: "2시간 동안 강의만 볼래", "자정까지 유튜브 노래만"
  let when = '';
  if (/자정\s*까지|오늘\s*(하루|까지)|오늘은|하루\s*종일|종일/.test(t)) when = 'mid';
  else if (/(동안|간|만큼)/.test(t) || /\d\s*(시간|분)\s*(만|$)/.test(t)) { const s = parseDuration(t); if (s >= 60) when = String(Math.min(24 * 60, Math.round(s / 60))); }
  const kinds = KIND_ORDER.filter((k) => g.kinds.includes(k));
  // "두 시간 동안 그림 그리려고", "공부해야 해서" 처럼 집중할 일이 있으면 다른 사이트도 같이 덮는다 (full)
  const full = YG_TASK.test(t.replace(/공부\s*(영상|용|하는\s*거)/g, '')) || YG_OTHERS.test(t);
  return answer('chat', '', { actions: [`ytgate:set:${g.mode}:${kinds.join(',')}:${when}${full ? ':full' : ''}`] });
}


// ── 사이트 시간 제한 지우기·오늘만 풀기 (background/limit-off.js) ──
// "유튜브 120분 제한 없애줘", "유튜브 제한 풀어줘", "제한 꺼", "시간 제한 지워", "사이트 제한 다 지워 줘", "유튜브 오늘만 제한 풀어 줘"
const LO_WORD = /(시간\s*제한|사용\s*제한|사이트\s*제한|제한|리밋|limit)/i;
const LO_OFF = /(없애|없에|지워|지우|지어|삭제|풀어|풀기|풀래|해제|꺼|끄|취소|빼|그만|없이|안\s*걸|치워|날려)/;
export function limitOffIntent(text) {
  const t = String(text || '').trim();
  if (!t || t.length > 40 || t.startsWith('/')) return null;
  if (!LO_WORD.test(t) || !LO_OFF.test(t)) return null;
  if (/(집중|예약|포모|타이머|알람|볼륨|소리)/.test(t)) return null; // 다른 기능 끄기
  if (/제한\s*(시간|을|를)?\s*(\d+|늘|줄|바꿔|변경)/.test(t) && !/(없애|지워|삭제|해제|취소)/.test(t)) return null; // "제한 시간 늘려 줘"는 바꾸기
  const tn = t.replace(/유튭|유투브|유트브|윹브/g, '유튜브').replace(/인별/g, '인스타');
  const name = Object.keys(SITE_NAMES).find((k) => tn.toLowerCase().includes(k));
  const site = name ? normalizeSite(SITE_NAMES[name]) : (/([a-z0-9-]+\.)+[a-z]{2,}/i.exec(t) || [])[0] || '';
  if (/오늘(만|은|\s*하루)/.test(t) && /(풀어|풀기|해제|꺼|끄|없이)/.test(t)) return answer('limiter', '', { actions: [`limit:release:${site}`] });
  const all = !site && /(다|전부|모두|싹|모든)/.test(t);
  return answer('limiter', '', { actions: [`limit:off:${site || (all ? 'all' : '')}`] });
}
