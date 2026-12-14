// 가계부. AI 없이 코드로만 계산한다.
// 'ledger' = [{ id, date: 'YYYY-MM-DD', text, amount, cat }]
// 'ledgerSettings' = { budget: 이번 달 예산(0이면 없음), direct: 가계부 바로 기록 스위치 }
// 'ledgerLearn' = { 내용: 카테고리 } — 사용자가 카테고리를 고치면 다음부터 그대로 쓴다
import { todayStr } from '../date-utils.js';

export const LEDGER_MAX = 3000;
export const CATS = ['식비', '카페', '교통', '쇼핑', '생활', '문화', '공부', '의료', '기타'];
// 카테고리 자동 분류 키워드 (앞에 있는 카테고리가 먼저)
export const CAT_WORDS = {
  카페: ['커피', '카페', '스벅', '스타벅스', '아메리카노', '라떼', '이디야', '메가커피', '빽다방', '컴포즈', '투썸', '디저트', '케이크', '빵', '베이커리', '음료', '버블티', '공차', '빙수', '아이스크림', '배라', '와플', '주스', '쥬스', '스무디', '에이드', '마카롱', '도넛', '도너츠', '던킨', '크로플', '탕후루', '쿠키', '커피빈', '할리스', '폴바셋', '블루보틀', '매머드', '더벤티', '파리바게뜨', '파바', '뚜레쥬르', '설빙', '녹차', '홍차', '밀크티', '유자차', '허브티', '아이스티', '아아', '뜨아', '아이스아메리카노', '아샷추', '아메'],
  식비: ['점심', '저녁', '아침', '밥', '식사', '야식', '간식', '배달', '배민', '요기요', '쿠팡이츠', '치킨', '피자', '햄버거', '버거', '맥도날드', '롯데리아', '맘스터치', '떡볶이', '분식', '라면', '김밥', '편의점', 'cu', 'gs25', '세븐일레븐', '이마트24', '마트', '장보기', '식당', '고기', '삼겹살', '국밥', '마라탕', '초밥', '돈까스', '학식', '급식', '도시락', '과자', '술', '맥주', '회식', '버거킹', 'kfc', '서브웨이', '샌드위치', '토스트', '핫도그', '쌀국수', '짜장', '짬뽕', '탕수육', '중국집', '마라', '훠궈', '양꼬치', '파스타', '스파게티', '우동', '라멘', '냉면', '칼국수', '수제비', '국수', '만두', '순대', '오뎅', '어묵', '튀김', '라볶이', '닭강정', '족발', '보쌈', '곱창', '막창', '닭갈비', '찜닭', '갈비', '불고기', '제육', '비빔밥', '덮밥', '카레', '돈가스', '찌개', '감자탕', '해장국', '설렁탕', '순두부', '스시', '연어', '샐러드', '포케', '브런치', '뷔페', '샤브샤브', '고깃집', '오마카세', '쭈꾸미', '낙지', '해물', '도미노', '파파존스', 'bbq', 'bhc', '교촌', '굽네', '노브랜드', '홈플러스', '롯데마트', '코스트코', '이마트', '컵라면', '삼각김밥', '주먹밥', '과일', '우유', '계란', '식료품', '반찬', '소주', '와인', '막걸리', '하이볼', '음식', '먹었', '붕어빵', '호떡', '타코야끼', '핫바', '군고구마', '뻥튀기', '젤리', '초콜릿', '아이스크림콘', '닭발', '닭꼬치', '오리', '순대국', '쌈밥', '백반', '김치볶음밥', '볶음밥', '오므라이스', '함박', '스테이크', '규동', '텐동', '카츠'],
  교통: ['버스', '지하철', '택시', '카카오t', '기차', 'ktx', 'srt', '교통', '교통비', '주유', '기름', '톨게이트', '주차', '따릉이', '킥보드', '비행기', '항공', '티머니', '고속버스', '고속도로', '하이패스', '렌트', '쏘카', '그린카', '우버', '시외', '교통카드'],
  쇼핑: ['옷', '신발', '가방', '쇼핑', '쿠팡', '무신사', '올리브영', '다이소', '화장품', '악세사리', '지그재그', '에이블리', '네이버페이', '선물', '모자', '양말', '바지', '티셔츠', '셔츠', '코트', '패딩', '니트', '후드', '자라', '유니클로', '탑텐', '11번가', '지마켓', 'g마켓', '옥션', '알리', '테무', '안경', '시계', '향수', '액세서리', '이어폰', '충전기', '케이스', '키보드', '마우스', '노트북', '운동화', '구두', '슬리퍼', '부츠', '후드티', '잠옷', '속옷', '케이블', '이어폰', '보조배터리', '문구', '인형'],
  생활: ['월세', '관리비', '전기', '가스', '수도', '통신', '휴대폰', '핸드폰', '요금', '인터넷', '세탁', '미용실', '헤어', '생활용품', '휴지', '세제', '구독', '넷플릭스', '유튜브', '유튜브프리미엄', '보험', '네일', '이발', '바버', '택배', '우편', '수수료', '세금', '정수기', '샴푸', '치약', '칫솔', '물티슈', '쓰레기봉투', '종량제', '빨래방', '넷플', '왓챠', '티빙', '디즈니'],
  문화: ['영화', 'cgv', '메가박스', '롯데시네마', '공연', '콘서트', '전시', '노래방', '코노', 'pc방', '피시방', '게임', '웹툰', '책', '여행', '숙소', '호텔', '놀이공원', '볼링', '스포츠', '야구', '축구', '방탈출', '보드게임', '당구', '헬스', '필라테스', '요가', '수영', '클라이밍', '뮤지컬', '연극', '팝업', '굿즈', '앨범', '티켓', '캠핑', '펜션', '에어비앤비', '스키', '찜질방', '사우나', '오락실', '인형뽑기'],
  공부: ['교재', '문제집', '학원', '인강', '강의', '수강', '학원비', '등록금', '필기구', '노트', '펜', '프린트', '인쇄', '시험', '토익', '자격증', '스터디', '독서실', '스터디카페', '학습지', '과외', '응시료', '볼펜', '샤프', '공책'],
  의료: ['병원', '약국', '약', '진료', '치과', '안과', '피부과', '한의원', '검진', '마스크', '의원', '정형외과', '내과', '이비인후과', '치료', '처방', '영양제', '비타민', '파스']
};

export async function loadLedger() {
  const { ledger } = await chrome.storage.local.get('ledger');
  return Array.isArray(ledger) ? ledger : [];
}
export async function loadLedgerSettings() {
  const { ledgerSettings } = await chrome.storage.local.get('ledgerSettings');
  return { budget: 0, direct: false, ...(ledgerSettings || {}) };
}
export async function saveLedgerSettings(patch) {
  const s = { ...(await loadLedgerSettings()), ...patch };
  s.budget = Math.max(0, Math.min(1e9, Math.round(Number(s.budget) || 0)));
  s.direct = Boolean(s.direct);
  await chrome.storage.local.set({ ledgerSettings: s });
  return s;
}

const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, '');
// 내용 → 카테고리 (고친 기록 → 키워드 → 기타)
export async function guessCat(text) {
  const key = norm(text);
  const { ledgerLearn } = await chrome.storage.local.get('ledgerLearn');
  const learned = ledgerLearn?.[key] && CATS.includes(ledgerLearn[key]) ? ledgerLearn[key] : '';
  if (learned && learned !== '기타') return learned;
  // 예전에 '기타'로 고쳐 둔 기록이 있어도 사전에 있는 말이면 사전을 따른다 ("햄버거"가 계속 기타로 가던 문제)
  // 가장 긴 낱말이 이긴다 ("스터디카페" → 공부, "돈가스" → 식비, "충전기" → 쇼핑). 길이가 같으면 앞 카테고리
  let best = '', bestLen = 0;
  for (const [cat, words] of Object.entries(CAT_WORDS)) for (const w of words) if (w.length > bestLen && key.includes(w)) { best = cat; bestLen = w.length; }
  return best || '기타';
}

export async function addEntry({ text, amount, date = todayStr(), cat = '', src = '' }) {
  const t = String(text || '').trim().slice(0, 40) || '지출';
  const a = Math.round(Number(amount));
  if (!Number.isFinite(a) || a <= 0 || a > 1e9) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) date = todayStr();
  const entry = { id: crypto.randomUUID(), createdAt: Date.now(), date, text: t, amount: a, cat: CATS.includes(cat) ? cat : await guessCat(t) };
  if (src) entry.src = String(src).slice(0, 60); // 어디서 왔는지 (일정 id 등) → 같은 걸 두 번 추천하지 않게
  const list = await loadLedger();
  list.push(entry);
  list.sort((x, y) => y.date.localeCompare(x.date));
  await chrome.storage.local.set({ ledger: list.slice(0, LEDGER_MAX) });
  return entry;
}
export async function deleteEntry(id) {
  await chrome.storage.local.set({ ledger: (await loadLedger()).filter((x) => x.id !== id) });
}
// 카테고리 고치기 → 같은 내용은 다음부터 이 카테고리로
export async function setEntryCat(id, cat) {
  if (!CATS.includes(cat)) return;
  const list = await loadLedger();
  const e = list.find((x) => x.id === id);
  if (!e) return;
  e.cat = cat;
  const { ledgerLearn = {} } = await chrome.storage.local.get('ledgerLearn');
  ledgerLearn[norm(e.text)] = cat;
  const keys = Object.keys(ledgerLearn);
  if (keys.length > 300) delete ledgerLearn[keys[0]];
  await chrome.storage.local.set({ ledger: list, ledgerLearn });
}

// 한 달 합계: { total, byCat: [[cat, sum]...] 큰 순, entries }
export function monthSummary(list, ym) {
  const entries = list.filter((x) => x.date.startsWith(ym));
  const sums = {};
  let total = 0;
  for (const e of entries) { total += e.amount; sums[e.cat] = (sums[e.cat] || 0) + e.amount; }
  return { total, byCat: Object.entries(sums).sort((a, b) => b[1] - a[1]), entries };
}
export const won = (n) => `${Math.round(n).toLocaleString('ko-KR')}원`;
export const thisMonth = () => todayStr().slice(0, 7);

// ── 대화 글에서 지출 읽기: "점심 9000", "커피 4,500원", "택시비 1만2천원", "만원 영화" ──
const AMT = '(\\d[\\d,]*(?:\\.\\d+)?\\s*만\\s*(?:\\d+\\s*천)?|\\d[\\d,]*(?:\\.\\d+)?\\s*천(?:\\s*\\d\\s*백)?|\\d[\\d,]*|만|천)\\s*(원)?';
const TAIL = '(?:썼어요?|썼다|씀|결제(?:했어요?)?|냈어요?|지출|나감|나갔어|(?:사\\s*)?먹었어요?|먹음|마셨어요?|마심|샀어요?|삼|탔어요?|줬어요?)?\\s*[.!~ㅠㅜ]*';
const RE_END = new RegExp(`^(.{1,24}?)\\s*${AMT}\\s*${TAIL}$`);
const RE_START = new RegExp(`^${AMT}\\s+(.{1,24}?)\\s*${TAIL}$`);
// 이런 말로 시작하면 지출이 아니다 (다른 기능)
const NOT_SPEND = /^(계산|단위|타이머|포모|뽀모|투두|할\s*일|일정|디데이|습관|볼륨|소리|블루라이트|환율|몇|오늘|내일|모레|레벨|페이지)|(시간|분|초|(?<!택)시|(?<![네메])일|월|년|개|번|명|(?<!겹)살|층|(?<![의식매화구서약본빵꽃물육])점|퍼센트|%|kg|km|cm|달러|불|엔|유로|위안|파운드)\s*$/i;

export function parseAmount(s) {
  const t = String(s || '').replace(/[,\s원]/g, '');
  let m = /^(\d+(?:\.\d+)?)?만(?:(\d+)천)?$/.exec(t);
  if (m) return Math.round((m[1] ? Number(m[1]) : 1) * 10000 + (m[2] ? Number(m[2]) * 1000 : 0));
  m = /^(\d+(?:\.\d+)?)?천(?:(\d)백)?$/.exec(t);
  if (m) return Math.round((m[1] ? Number(m[1]) : 1) * 1000 + (m[2] ? Number(m[2]) * 100 : 0));
  return /^\d+$/.test(t) ? Number(t) : NaN;
}
export function parseExpense(text) {
  const t = String(text || '').trim();
  if (!t || t.length > 40 || /[?？]|얼마/.test(t)) return null;
  let desc; let amtRaw; let wonMark;
  let m = RE_END.exec(t);
  if (m) { [, desc, amtRaw, wonMark] = m; } else {
    m = RE_START.exec(t);
    if (!m) return null;
    [, amtRaw, wonMark, desc] = m;
  }
  desc = desc.trim().replace(/(에|으로|로|값|비용)?\s*$/, '').trim() || desc.trim();
  if (!/[가-힣a-zA-Z]/.test(desc) || /\d/.test(desc) || NOT_SPEND.test(desc)) return null;
  const amount = parseAmount(amtRaw);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e9) return null;
  const bare = /^[\d,]+$/.test(amtRaw.trim());
  if (bare && !wonMark && amount < 100) return null; // "아이폰 15" 같은 말은 빼기
  if (/^(만|천)$/.test(amtRaw.trim()) && !wonMark) return null;
  return { text: desc.slice(0, 40), amount };
}

// ── 다른 기능과 연동 ──
// 글 속 금액 찾기 (일정·할 일 제목용). 시각·개수와 헷갈리지 않게 원/만/천이 붙은 것만: "회식 3만", "MT 회비 25,000원"
const AMT_IN = /(\d[\d,]*(?:\.\d+)?\s*만\s*(?:\d+\s*천)?|\d[\d,]*(?:\.\d+)?\s*천|\d[\d,]*)\s*(원)|(\d[\d,]*(?:\.\d+)?\s*만(?:\s*\d+\s*천)?|\d[\d,]*(?:\.\d+)?\s*천)(?![가-힣])/;
export function amountIn(text) {
  const t = String(text || '');
  const m = AMT_IN.exec(t);
  if (!m) return null;
  const amount = parseAmount(m[1] || m[3]);
  if (!(amount >= 100) || amount > 1e9) return null;
  const rest = (t.slice(0, m.index) + ' ' + t.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim();
  return { text: rest.slice(0, 40) || '지출', amount };
}

// 여행: 여러 날 일정(endDate)이거나 이름에 여행·출장·MT 등이 있는 날짜 일정 → { id, title, from, to }
const TRIP_WORD = /여행|출장|엠티|mt|캠프|캠핑|수학\s*여행|수련회|해외|투어|휴가|trip/i;
export function tripsFrom(schedules) {
  return (Array.isArray(schedules) ? schedules : [])
    .filter((s) => s.type === 'date' && (s.endDate || TRIP_WORD.test(s.title)))
    .map((s) => ({ id: s.id, title: s.title, from: s.date, to: s.endDate || s.date }))
    .sort((a, b) => a.from.localeCompare(b.from));
}
export const tripSpent = (list, trip) => list.filter((e) => e.date >= trip.from && e.date <= trip.to).reduce((n, e) => n + e.amount, 0);
// 그 날짜가 들어 있는 여행
export async function tripOn(date) {
  const { schedules } = await chrome.storage.local.get('schedules');
  return tripsFrom(schedules).find((t) => date >= t.from && date <= t.to) || null;
}
export async function setTripBudget(id, budget) {
  const s = await loadLedgerSettings();
  const trips = { ...(s.trips || {}) };
  const v = Math.max(0, Math.min(1e9, Math.round(Number(budget) || 0)));
  if (v) trips[id] = v; else delete trips[id];
  await chrome.storage.local.set({ ledgerSettings: { ...s, trips } });
}

// 일정·할 일 중 금액이 있고 아직 가계부에 없는 것 (오늘까지, 그 달) → 추천 칩
export async function linkedSuggestions(ym) {
  const { schedules = [], todos = [] } = await chrome.storage.local.get(['schedules', 'todos']);
  const list = await loadLedger();
  const used = new Set(list.map((e) => e.src).filter(Boolean));
  const today = todayStr();
  const out = [];
  for (const s of Array.isArray(schedules) ? schedules : []) {
    if (s.type !== 'date' || !s.date.startsWith(ym) || s.date > today || used.has(`sch:${s.id}`)) continue;
    const a = amountIn(s.title);
    if (a) out.push({ ...a, date: s.date, src: `sch:${s.id}`, from: '일정' });
  }
  for (const t of Array.isArray(todos) ? todos : []) {
    if (!t.date || !t.date.startsWith(ym) || t.date > today || used.has(`todo:${t.id || t.date + t.text}`)) continue;
    const a = amountIn(t.text);
    if (a) out.push({ ...a, date: t.date, src: `todo:${t.id || t.date + t.text}`, from: '할 일' });
  }
  return out.slice(0, 4);
}
