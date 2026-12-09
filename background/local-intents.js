// AI를 부르지 않고 코드로 바로 답하는 기본 대화 (AI 사용량 줄이기)
// 여기서 못 알아들으면 null을 돌려주고, 그때만 Gemini를 부른다.
// 답의 모양은 AI 응답과 같다: { intent, reply, todos, schedules, limits, actions }
import { todayStr, addDays, formatKo, validTime, daysBetween, timeToMin } from '../modules/date-utils.js';
import { schedulesOn } from '../modules/schedule/store.js';
import { describeWeather } from '../modules/weather/codes.js';
import { normalizeSite } from '../modules/limiter/store.js';
import { convert, CURRENCY_NAMES } from '../modules/exchange/service.js';
import { lookupWord, translate } from '../modules/dictionary/service.js';
import { addMemo } from '../modules/memo/store.js';
import { addHabit } from '../modules/habits/store.js';
import { findDateExprs, removeSpans } from './date-parse.js';

import { SLASH_COMMANDS, featureFromWord, FEATURE_WORDS } from '../config/slash-commands.js';
import { FOCUS_BLOCK_SITES, FOCUS_SITE_ALIASES } from '../config/defaults.js';
import { parseDuration, stripDuration, formatDuration } from '../modules/timer/duration.js';
import { TIMER_LINES } from '../config/fallback-lines.js';
import { calcFromChat, formatNumber } from '../modules/calc/evaluate.js';
import { unitFromChat } from '../modules/units/convert.js';
import { ddayLabel } from '../modules/dday/store.js';
import { parseExpense, parseAmount, loadLedgerSettings } from '../modules/ledger/store.js';

// 아무것도 안 붙여도 되는 명령어
// 내용 없이 써도 되는 명령어 (없으면 카드를 연다)
const NO_BODY = ['포모', '그만', '오늘', '날씨', '나중에', '밥', '도움', '타이머', '단어장', '디데이', '계산', '단위', '퀴즈',
  '투두', '일정', '메모', '습관', '준비물', '오늘의단어', '복습', '오답노트', '공부기록', '글자수', '출처', '요약',
  '볼륨', '음소거', '시간제한', '다크', '라이트', '자동테마', '페이지다크', '탭정리', '북마크', '세션', '다운로드', '시메지',
  '환율', '사전', '번역', '열기', '켜기', '끄기', '스크린샷', '즐찾', '색', '읽기모드', '드래그프리', '블루라이트', '형광펜', '클립보드', '리포트', '패턴',
  '마인드맵', '표', '그림', '긴글', '메일', '메일정리', '가계부'];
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

// 숨은 기능을 부르는 말 → 모듈
const OPEN_WORDS = [
  [/탭\s*(정리|묶|닫)/, 'tabs', '탭 정리할 수 있습니다. 아래에서 어떻게 정리할지 고르십시오.'],
  [/북마크|즐겨\s*찾기/, 'bookmarks', '할 수 있습니다. 중복 찾기, 폴더 정리, 이름 정리 중에 고르십시오.'],
  [/세션|탭.*저장/, 'sessions', '지금 열린 탭을 이름 붙여 저장할 수 있습니다.'],
  [/나중에\s*읽/, 'readlater', '나중에 읽기 목록입니다. "지금 페이지 추가"를 누르십시오.'],
  [/다운로드/, 'downloads', '"살펴보기"를 누르면 정리할 만한 파일을 찾아 드립니다.'],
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
  const volWord = /(볼륨|소리|음량|사운드|volume|음소거|뮤트|mute)/i.test(t);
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
  if (/(줄|낮|작게|내려|낮춰|조용)/.test(t)) return act('delta', -by);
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
function blueIntent(t) {
  if (t.length > 40) return null;
  const m = /(블루\s*라이트(\s*차단)?|눈\s*보호\s*(모드)?|야간\s*조명|나이트\s*(라이트|쉬프트|시프트)|night\s*(light|shift)|blue\s*light)/i.exec(t);
  if (!m) return null;
  return answer('chat', '', { actions: [blueFromText(t.replace(m[0], ' '))] });
}

// ── 다크 모드: "다크모드로 바꿔줘", "밝게", "이 페이지도 어둡게", "일반 모드" ──
function themeIntent(t) {
  const page = /(페이지|사이트|웹|이\s*창|화면\s*전체)/.test(t);
  const all = /(모든|전부|다\s|전체)/.test(t);
  if (/(다크\s*모드|어둡게|다크|야간\s*모드|검은\s*화면|dark)/i.test(t) && !/(끄|꺼|해제|풀어)/.test(t)) {
    if (page) return answer('chat', '', { actions: [all ? 'pagedark:all:on' : 'pagedark:site:on'] });
    return answer('chat', '', { actions: ['theme:dark'] });
  }
  if (/(라이트\s*모드|일반\s*모드|밝게|밝은\s*모드|화이트\s*모드|기본\s*모드|light)/i.test(t) || /(다크\s*모드|다크)\s*(끄|꺼|해제|풀어)/i.test(t)) {
    if (page) return answer('chat', '', { actions: [all ? 'pagedark:all:off' : 'pagedark:site:off'] });
    return answer('chat', '', { actions: ['theme:light'] });
  }
  if (/(시스템|자동)\s*(테마|모드)|테마\s*자동/.test(t)) return answer('chat', '', { actions: ['theme:auto'] });
  return null;
}

// ── 공부 도우미 ──
const prettyExpr = (e) => e.replace(/\*/g, ' × ').replace(/\//g, ' ÷ ').replace(/(\d)([+-])/g, '$1 $2 ').replace(/\^/g, '^');
function calcReply(c) {
  return answer('calc', `${prettyExpr(c.expr)} = ${formatNumber(c.value)}`);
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
    .replace(/타이머|알람|맞춰\s*줘|맞춰|설정|켜\s*줘|해\s*줘|알려\s*줘|알려|불러\s*줘|깨워\s*줘|말해\s*줘|좀|줘/g, ' ')
    .replace(/\s+/g, ' ').trim().slice(0, 60);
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
function pomodoroAnswer(text) {
  const m = String(text).match(/(\d{1,3})\s*분/);
  const minutes = m ? Math.min(180, Math.max(1, Number(m[1]))) : 0;
  const task = String(text)
    .replace(/(\d{1,3})\s*분\s*(동안)?/g, ' ')
    .replace(/포모도로|뽀모도로|포모|뽀모|타이머|집중\s*(시작|모드)?|공부\s*시작|시작(해\s*줘|해줘|하자|할게)?|켜\s*줘|켜줘|해\s*줘|해줘/g, ' ')
    .replace(/\s+/g, ' ').trim().slice(0, 100);
  const actions = ['pomodoro:start', `task:${task}`];
  if (minutes) actions.push(`min:${minutes}`);
  return answer('pomodoro', '집중 시작.', { actions });
}

export async function localAnswer(text, { todos = [], schedules = [], limits = [], weather = null, activeModules = [], hasKey = false, focusing = false, pendingAsk = null }) {
  const t = text.trim();
  const has = (id) => activeModules.includes(id);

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

  // 타이머: "라면 3분 타이머", "10분 뒤에 알려 줘", "타이머 꺼"
  if (!t.startsWith('/')) {
    if (/(타이머|알람)\s*(꺼|끄|멈춰|그만|취소|중지)/.test(t)) return answer('timer', TIMER_LINES.stopped, { actions: ['timer:stop'] });
    if (parseDuration(t) && /(타이머|알람|(뒤|후|있다가)\S*\s*(알려|불러|깨워|말해))/.test(t)) return timerAnswer(t);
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
    const ex = parseExpense(t);
    if (ex) {
      const { direct } = await loadLedgerSettings();
      return answer('ledger', '', { actions: [`ledger:${direct ? 'add' : 'ask'}:${ex.amount}|${ex.text}`] });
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


  // 판에 없는 웹페이지 도구 · 리포트
  const pt = pageToolIntent(t);
  if (pt) return pt;

  // 숨은 기능 열기
  for (const [re, id, reply] of OPEN_WORDS) {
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

  // 포모도로 시작 (데이터를 바꾸지 않는 동작이라 바로 시작)
  if (has('pomodoro') && (/(포모도로|뽀모도로|집중\s*(시작|모드))/.test(t)
      || /^\s*\d{1,3}\s*분\s*(동안\s*)?(집중|공부)/.test(t)
      || /\d{1,3}\s*분.{0,30}(집중|공부)\s*(시작|할게|할래|하자|해야지|해야겠다)?\s*[!.~]*$/.test(t))) {
    return pomodoroAnswer(t);
  }

  // 페이지 요약은 동의가 필요해서 버튼으로 안내
  if (/요약/.test(t) && /(페이지|이\s*글|이거|사이트|기사)/.test(t)) {
    return answer('chat', '', { panel: 'summarize' });
  }

  // 날씨 묻기
  if (has('weather') && /(날씨|기온|몇\s*도|추워|더워|우산|비\s*(와|오|올))/.test(t) && t.length <= 25 && !COMPLEX.test(t)) {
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

  // 일정 묻기
  if (has('schedule') && /(일정|스케줄|약속)/.test(t) && /(뭐|알려|보여|있어|\?)/.test(t) && !/(고정|추가|넣어)/.test(t)) {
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
    // "스크린샷 메모", "화면 캡처해 줘"
    if (/^(화면\s*)?(스크린\s*샷|캡[처쳐])(\s*메모)?\s*(해\s*줘|찍어\s*줘|해|좀|할래)?[.!~ ]*$/.test(t)) return answer('memo', '', { actions: ['memo:shot'] });
    const m = /^메모\s*[:：]?\s*(.+)$|^(.+?)\s*(?:라고\s*)?메모\s*(?:해\s*(?:줘|둬|놔)?|해|좀)?[.!~ ]*$/.exec(t);
    const body = m && (m[1] || m[2] || '').trim();
    if (body && body.length >= 2) {
      await addMemo({ text: body });
      return answer('memo', `메모에 기록했습니다. 잘못 들어갔으면 ✕로 지우십시오.`);
    }
  }

  // 시간 + 할 일 ("5시에 강아지랑 산책", "내일 3시 치과", "저녁 7시 반 운동")
  // 묻는 말이나 반복·여러 날 같은 복잡한 말이 아니면 AI 없이 바로 넣는다
  if (has('todo') && t.length <= 40 && !/[?？]|뭐|언제|어때|알려|있어|있나/.test(t) &&
      !/주마다|매주|마다|요일|일주일|다음\s?주|후에|뒤에|전날|까지|그리고|여행|준비/.test(t)) {
    const d = findDate(t);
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
  }

  // 간단한 할 일 추가 ("오늘 4시 상담 가야 해", "내일 숙제 해야 돼")
  if (has('todo') && !COMPLEX.test(t) && /(해야|가야|봐야|사야|만나야|먹어야|챙겨야|추가해|넣어)/.test(t) && t.length <= 40) {
    const d = findDate(t);
    const tm = findTime(d.rest);
    const body = toTodoText(tm.rest.replace(/(할\s*일에?\s*)?(추가해\s*줘?|넣어\s*줘?)/, ''));
    if (body && body.length >= 2) {
      return answer('todo', `할 일에 기록했습니다. 잘못 들어갔으면 ✕로 지우십시오.`, {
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
