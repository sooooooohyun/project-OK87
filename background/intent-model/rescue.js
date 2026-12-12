// Gemini를 부르기 전에, 분류 모델이 "이런 종류다"라고 알려 준 말을 규칙이 읽을 수 있는 모양으로 고쳐서 다시 시도한다.
// 규칙이 낸 답이 모델이 본 종류와 같을 때만 받아들인다 (다르면 버리고 Gemini로 넘어감).
// run(글) → 규칙의 답 | null 은 서비스 워커가 localAnswer를 감싸서 넘겨 준다.
import { nativeNums } from '../local-intents.js';
import { parseDuration, formatDuration } from '../../modules/timer/duration.js';
import { labelOfAnswer } from './intent-model.js';

// 한자어 숫자 ("삼분", "이십오분", "십분", "일 시간")를 아라비아 숫자로 (분·초·시간 앞에 올 때만)
const SINO = { 일: 1, 이: 2, 삼: 3, 사: 4, 오: 5, 육: 6, 칠: 7, 팔: 8, 구: 9 };
function sinoNum(w) {
  let n = 0, cur = 0;
  for (const ch of w) {
    if (ch === '십') { n += (cur || 1) * 10; cur = 0; } else if (SINO[ch]) cur = SINO[ch]; else return null;
  }
  return n + cur || null;
}
export function sinoDur(t) {
  return String(t).replace(/(?<![가-힣])([일이삼사오육칠팔구십]{1,4})\s*(분|초|시간)(?![가-힣]*[이]\s*$)/g, (m, w, u) => { const n = sinoNum(w); return n ? `${n}${u}` : m; });
}

// 막 쓴 글자를 바르게 (규칙이 정확한 글자를 기다리는 곳이 많다)
export function tidy(text) {
  let t = String(text || '').trim();
  t = t.replace(/[ㅠㅜㅋㅎ]+$/g, '').replace(/[.!~]+$/g, '').trim();
  t = t.replace(/(?<=[가-힣])(죠|줭|쥬|주셈|줘잉|줘요|줄래|줘라)(?=\s*[?!]?$)/g, '줘');
  t = t.replace(/(?<![가-힣])머(?=\s|$|야|임|엿|였|더라|있|잇)/g, '뭐').replace(/뭐엿/g, '뭐였').replace(/머엿/g, '뭐였').replace(/머였/g, '뭐였');
  t = t.replace(/켯|킷/g, '켰').replace(/열엇/g, '열었').replace(/닫엇/g, '닫았').replace(/했당|햇/g, '했').replace(/잇(?=음|어|다)/g, '있').replace(/엇(?=지|다|어)/g, '었');
  t = t.replace(/스케쥴/g, '스케줄').replace(/유튭|유툽|유투브/g, '유튜브').replace(/담주/g, '다음주').replace(/(?<=[월화수목금토일])욜/g, '요일');
  t = sinoDur(t);
  t = t.replace(/키로(미터)?/g, 'km').replace(/얼마\s*씀/g, '얼마 썼어');
  t = t.replace(/^(낼|내일|모레|오늘)(?!모레)(?=[가-힣\d])/, '$1 ');
  t = t.replace(/((?:\d{1,2}|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열한|열두|열)\s*시(?:\s*(?:반|\d{1,2}\s*분))?(?:에)?)(?=[가-힣])(?!간)/g, '$1 ');
  t = t.replace(/켜셈|켜라/g, '켜줘').replace(/끄셈/g, '꺼줘').replace(/\s+/g, ' ');
  return t.trim();
}

const DAY = /(오늘|내일|낼|모레|글피|이번\s*주말?|다음\s*주말?|다음주\s*[월화수목금토일]요일|이번주\s*[월화수목금토일]요일|[월화수목금토일]요일|주말|\d{1,2}\s*월\s*\d{1,2}\s*일)/;
const SITES = '유튜브|인스타|틱톡|넷플|넷플릭스|트위터|페이스북|트위치|웹툰|디시|치지직';

function dur(t) { const s = parseDuration(nativeNums(t)); return s ? s : 0; }
const durText = (s) => (s % 60 === 0 ? `${s / 60}분` : `${s}초`);

// 종류별 고쳐 쓰기 (여러 개를 순서대로 시도)
const REWRITE = {
  plan_add: (t) => {
    const base = t.replace(/\s*(적어\s*(둬|줘|놔)|기록해\s*줘|넣어\s*줘|추가해\s*줘)$/, '').replace(/\s*(있어요?|있음|있다|잡혀\s*있음|잡혔어|잡혀있어|예약함|있는데)$/, '').trim();
    return [base, `${base} 해야 해`, `${base} 적어줘`];
  },
  plan_query: (t) => {
    const d = DAY.exec(t)?.[1];
    return d ? [`${d} 일정 뭐야`, `${d} 할 일 뭐야`, `${d} 뭐 있어`] : ['오늘 할 일 뭐야'];
  },
  todo_edit: (t) => {
    const x = t.replace(/\s*(다녀왔어|갔다왔어|갔다\s*옴|하고\s*왔어|끝냄|끝났어|끝|다했어|다\s*끝냄|제출\s*다\s*끝냄|완료|마쳤어|했음|했어)$/, '').trim();
    const y = t.replace(/\s*(할\s*일에서|투두에서)?\s*(빼줘|빼|지워줘|삭제해?|없애줘?|취소해)$/, '').trim();
    return [`${x} 다 했어`, `${y} 지워줘`, `${x} 완료`];
  },
  memo: (t) => {
    if (/(스크린|캡[처쳐]|보여|열어|목록|띄워|확인|뭐\s*있)/.test(t)) return [];
    const b = t.replace(/^(메모해?\s*줘?|메모\s*ㄱ|메모)\s*[:：]?\s*/, '').replace(/\s*(라고\s*)?(기억해\s*(놔|줘|둬)?|적어\s*(놔|줘|둬)?|메모해\s*(줘|둬)?|메모)$/, '').trim();
    return b.length >= 2 ? [`메모: ${b}`] : [];
  },
  timer: (t) => {
    if (/(꺼|끄|그만|취소|멈춰|중지)/.test(t) && /(알람|타이머)/.test(t)) return ['타이머 꺼'];
    const s = dur(t); return s ? [`${durText(s)} 타이머`] : [];
  },
  focus: (t) => {
    if (/(그만|끝|멈춰|중지|종료|꺼|끄|취소)/.test(t)) return ['집중 그만'];
    const s = dur(t); return s ? [`${Math.max(1, Math.round(s / 60))}분 집중`] : ['포모도로 시작'];
  },
  focus_block: (t) => (/(해제|풀어|취소|꺼|끄|그만)/.test(t) ? ['집중 예약 꺼줘'] : []),
  limiter: (t) => {
    let site = new RegExp(`(${SITES})`).exec(t)?.[1];
    if (!site) return [];
    if (site === '넷플') site = '넷플릭스';
    if (/(없애|풀어|해제|지워|삭제|꺼)/.test(t)) return [`${site} 제한 풀어줘`];
    const s = dur(t); return s ? [`${site} ${Math.max(1, Math.round(s / 60))}분만`] : [];
  },
  site_open: (t) => {
    const w = t.split(' ')[0]; return w ? [`${w} 켜줘`] : [];
  },
  tab_recent: (t) => (/(꺼|닫|없애)/.test(t) ? ['방금 켠 탭 꺼줘'] : ['방금 켠 탭 뭐였지']),
  tabs_manage: (t) => (/(북마크|즐겨)/.test(t) ? ['북마크 정리'] : /(세션|저장)/.test(t) ? ['탭 세션 저장'] : ['탭 정리해줘']),
  bulk_off: () => ['켜진 거 전부 꺼줘'],
  weather: () => ['날씨 어때'],
  calc: (t) => {
    let x = nativeNums(t).replace(/(\d+)\s*의\s*(\d+)\s*제곱/g, '$1^$2').replace(/곱하기/g, '*').replace(/나누기/g, '/').replace(/더하기/g, '+').replace(/빼기/g, '-');
    x = x.replace(/(\d+)만\s*(\d+)천/g, (_, a, b) => String(Number(a) * 10000 + Number(b) * 1000)).replace(/(\d+)만(?!\s*원)/g, (_, a) => String(Number(a) * 10000));
    return [x];
  },
  dictionary: (t) => {
    const m = /^(.+?)(?:를|을)?\s*(?:영어|일본어|중국어)로/.exec(t); return m ? [`번역: ${m[1]}`] : [];
  },
  study: (t) => (/퀴즈|문제/.test(t) ? ['퀴즈 내줘'] : /(복습|단어)/.test(t) ? ['단어장 복습'] : []),
  dates: (t) => {
    const m = /^(.+?(?:생일|생신|기념일))\s*(\d{1,2}\s*월\s*\d{1,2}\s*일)\s*(?:저장|적어|기억|등록).*$/.exec(t);
    return m ? [`${m[1]} ${m[2]}이야 기억해줘`] : [];
  },
  display: (t) => (/(블루|눈\s*아)/.test(t) ? ['블루라이트 켜줘'] : /(읽기)/.test(t) ? ['읽기 모드'] : /(밝|눈부|어둡|어두|다크)/.test(t) ? ['다크모드 켜줘'] : []),
  page_tools: (t) => (/읽어/.test(t) ? ['이 페이지 읽어줘'] : /(타로|카드)/.test(t) ? ['타로 봐줘'] : []),
  download: (t) => (/(지워|삭제|없애|치워)/.test(t) ? [] : ['다운로드 정리해줘'])
};

// 규칙이 겨우 읽어 낸 답이 엉터리(시각이 글자에 남음 등)면 받지 않는다
function sane(label, r) {
  if (label !== 'plan_add') return true;
  const items = [...(r.todos || []), ...(r.schedules || [])];
  if (!items.length) return false;
  return items.every((x) => { const w = String(x.text || x.title || ''); return w.length >= 2 && !/(\d\s*시|[한두세네]\s*시|적어|있어|있음|해줘|부터|까지)/.test(w); });
}

// 반환: 규칙의 답 | null.  label 은 모델이 본 종류, p 는 확신.
export async function rescue({ text, label, run }) {
  if (label === 'summary') return { intent: 'chat', reply: '', todos: [], schedules: [], limits: [], actions: [], panel: 'summarize' };
  const t0 = tidy(text);
  const tries = [];
  if (t0 && t0 !== text.trim()) tries.push(t0); // 글자만 바로잡은 것
  const f = REWRITE[label];
  if (f) for (const x of f(t0 || text.trim())) if (x && !tries.includes(x)) tries.push(x);
  for (const x of tries) {
    let r = null;
    try { r = await run(x); } catch { r = null; }
    if (r && !r.parts && labelOfAnswer(r) === label && sane(label, r)) return r;
  }
  return null;
}
