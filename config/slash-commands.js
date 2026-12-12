// 슬래시 명령어 목록 (AI 없이 바로 처리). 패널 입력창에서 / 를 치면 이 목록이 뜬다.
// 처리는 background/local-intents.js 의 slashCommand()가 한다. names[0]이 대표 이름 (한국어 + 영어 둘 다 됨).
// ※ 새 기능을 만들면 AI 없이 되는 동작은 꼭 여기에 / 명령어로도 넣는다 (AGENTS.md 디자인 원칙).
// 묶음(g): 계획 · 공부 · 도구 · 화면 · 정리 · 캐릭터 · 기타

export const SLASH_COMMANDS = [
  // 계획
  { g: '계획', icon: '✅', ic: 'todo', names: ['투두', '할일', '투두리스트', 'todo'], hint: '/투두 강아지랑 산책', desc: '오늘 할 일에 추가 (쉼표로 여러 개, 그냥 /투두 는 카드 열기)' },
  { g: '계획', icon: '📋', ic: 'list', names: ['오늘', '할일목록', 'today'], hint: '/오늘', desc: '오늘 남은 할 일 보기 (/오늘 내일)' },
  { g: '계획', icon: '📌', ic: 'schedule', names: ['일정', 'schedule'], hint: '/일정 내일 오후 4시 치과', desc: '시간을 읽어서 일정으로 추가' },
  { g: '계획', icon: '📆', ic: 'dday', names: ['디데이', 'dday'], hint: '/디데이 기말고사 12월 16일', desc: 'D-day 추가 (날짜 없이 쓰면 목록)' },
  { g: '계획', icon: '🔥', ic: 'habits', names: ['습관', 'habit'], hint: '/습관 물 마시기', desc: '습관 체크에 추가 (그냥 /습관 은 카드 열기)' },
  { g: '계획', icon: '📈', ic: 'report', names: ['리포트', '오늘리포트', '오늘의리포트', 'report'], hint: '/리포트', desc: '오늘 집중 시간 · 끝낸 할 일 · 많이 간 사이트' },
  { g: '계획', icon: '🕘', ic: 'report', names: ['패턴', '내패턴', '사용패턴', 'pattern'], hint: '/패턴', desc: '요즘 주로 쓰는 시간 · 공부 시간 · 자주 쓰는 기능' },
  { g: '계획', icon: '💰', ic: 'ledger', names: ['가계부', '지출', 'ledger', 'money'], hint: '/가계부 점심 9000', desc: '가계부에 바로 기록 (그냥 /가계부 는 이번 달 합계)' },
  { g: '계획', icon: '🎒', ic: 'packing', names: ['준비물', 'pack'], hint: '/준비물', desc: '준비물 체크 열기' },
  // 공부
  { g: '공부', icon: '🍅', ic: 'pomodoro', names: ['포모', '포모도로', '뽀모', '뽀모도로', 'pomodoro'], hint: '/포모 영어 숙제', desc: '25분 집중 시작' },
  { g: '공부', icon: '⏹️', ic: 'close', names: ['그만', '포모끝', 'stop'], hint: '/그만', desc: '포모도로 그만하기' },
  { g: '공부', icon: '📖', ic: 'vocab', names: ['단어장', 'voca'], hint: '/단어장 apple 사과', desc: '단어장에 저장 (그냥 /단어장 은 오늘의 단어)' },
  { g: '공부', icon: '🌟', ic: 'star', names: ['오늘의단어', '오늘단어', 'word'], hint: '/오늘의단어', desc: '오늘 추천 단어 5개' },
  { g: '공부', icon: '🔁', ic: 'refresh', names: ['복습', 'review'], hint: '/복습', desc: '오늘 복습할 단어 카드' },
  { g: '공부', icon: '❓', ic: 'help', names: ['퀴즈', 'quiz'], hint: '/퀴즈 단어', desc: '퀴즈 (단어 · 페이지 · 메모 · 오답)' },
  { g: '공부', icon: '❌', ic: 'wrongnote', names: ['오답노트', '오답', 'wrong'], hint: '/오답노트', desc: '오답노트 열기' },
  { g: '공부', icon: '📊', ic: 'studylog', names: ['공부기록', '공부시간', 'study'], hint: '/공부기록', desc: '이번 주 공부 시간 보기' },
  { g: '공부', icon: '🧮', ic: 'calc', names: ['계산', 'calc'], hint: '/계산 (3+4)*12', desc: '계산기 (그냥 "3*12+5"라고 써도 돼요)' },
  { g: '공부', icon: '📏', ic: 'units', names: ['단위', 'unit'], hint: '/단위 5마일 km', desc: '단위 변환' },
  { g: '공부', icon: '✍️', ic: 'charcount', names: ['글자수', '글자', 'count'], hint: '/글자수 세고 싶은 글', desc: '글자 수 세기 (공백 포함·제외)' },
  { g: '공부', icon: '🔗', ic: 'cite', names: ['출처', 'cite'], hint: '/출처', desc: '지금 페이지로 출처 만들기 (APA·MLA·한국식)' },
  { g: '공부', icon: '🔤', ic: 'dictionary', names: ['사전', '뜻', 'dict'], hint: '/사전 serendipity', desc: '영어 단어 뜻' },
  { g: '공부', icon: '🌐', ic: 'globe', names: ['번역', 'translate'], hint: '/번역 오늘 날씨 좋다', desc: '한국어 ↔ 영어 번역' },
  { g: '공부', icon: '🧠', ic: 'mindmap', names: ['마인드맵', '마맵', 'mindmap', 'map'], hint: '/마인드맵 기말고사 정리', desc: '새 마인드맵 만들어 열기 (그냥 /마인드맵 은 목록)' },
  { g: '공부', icon: '📄', ic: 'summary', names: ['요약', 'summary'], hint: '/요약', desc: '지금 보는 페이지 요약 (위에 요약 카드로)' },
  // 도구
  { g: '도구', icon: '✒️', ic: 'pen', names: ['펜툴', '펜', '벡터', 'pen'], hint: '/펜툴', desc: '지금 페이지 위에 펜툴 (흰 배경 투명도 조절 · 이미지 따라 그려 SVG로 저장)' },
  { g: '도구', icon: '🎵', ic: 'song', names: ['노래찾기', '가사', 'song'], hint: '/노래찾기 다시 런런런', desc: '기억나는 가사로 노래 제목 찾기 (한글로 적은 영어도 돼요)' },
  { g: '도구', icon: '⏱️', ic: 'timer', names: ['타이머', 'timer'], hint: '/타이머 라면 3분', desc: '타이머 시작 (/타이머 끝 으로 멈추기)' },
  { g: '도구', icon: '🎚️', ic: 'volume', names: ['볼륨', '소리', 'volume', 'vol'], hint: '/볼륨 30', desc: '이 탭 볼륨 0~600% (/볼륨 200, /볼륨 +10, /볼륨 원래대로)' },
  { g: '도구', icon: '🔇', ic: 'mute', names: ['음소거', 'mute'], hint: '/음소거', desc: '이 탭 음소거 (/음소거 풀기)' },
  { g: '도구', icon: '🎨', ic: 'color', names: ['색', '색추출', '스포이드', 'hex', 'color'], hint: '/색', desc: '화면에서 색을 찍으면 HEX가 바로 복사돼요' },
  { g: '도구', icon: '📋', ic: 'clipboard', names: ['클립보드', '복사기록', 'clip'], hint: '/클립보드', desc: '최근에 복사한 글 다시 꺼내기' },
  { g: '도구', icon: '📝', ic: 'memo', names: ['메모', 'memo'], hint: '/메모 우유 사기', desc: '메모에 저장 (그냥 /메모 는 카드 열기)' },
  { g: '도구', icon: '📄', ic: 'writing', names: ['긴글', '긴글쓰기', '글쓰기', '문서', 'write', 'doc'], hint: '/긴글 독서 감상문', desc: '넓은 새 탭에서 긴 글 쓰기 (Word·PDF로 내보내기, 그냥 /긴글 은 목록)' },
  { g: '도구', icon: '🖼️', ic: 'image', names: ['그림', '이미지', '그림저장', 'image', 'img'], hint: '/그림', desc: '그림 저장 · JPG·PNG 변환 (메모 카드에 끌어다 놓기)' },
  { g: '도구', icon: '▦', ic: 'table', names: ['표', '표가져오기', 'table'], hint: '/표', desc: '웹페이지 표를 눌러 메모로 (그림 표는 AI가 읽기)' },
  { g: '도구', icon: '📸', ic: 'camera', names: ['스크린샷', '스샷', '캡처', '캡쳐', 'screenshot', 'shot'], hint: '/스크린샷', desc: '화면 일부를 잘라 메모에 저장 (한 줄 메모도 같이)' },
  { g: '도구', icon: '🌤️', ic: 'weather', names: ['날씨', 'weather'], hint: '/날씨', desc: '지금 날씨' },
  { g: '도구', icon: '💱', ic: 'exchange', names: ['환율', 'exchange'], hint: '/환율 100달러', desc: '환율 계산 (/환율 5만원 엔화로)' },
  { g: '도구', icon: '⏳', ic: 'limiter', names: ['시간제한', '제한', 'limit'], hint: '/시간제한 유튜브 30분', desc: '사이트 하루 사용 시간 제한' },
  // 화면
  { g: '화면', icon: '🌙', ic: 'moon', names: ['다크', '다크모드', 'dark'], hint: '/다크', desc: '다크 모드 (패널 + 웹페이지 전부)' },
  { g: '화면', icon: '☀️', ic: 'sun', names: ['라이트', '밝게', '일반모드', 'light'], hint: '/라이트', desc: '밝은 모드로 돌아가기' },
  { g: '화면', icon: '🌗', ic: 'contrast', names: ['자동테마', '테마자동', 'auto'], hint: '/자동테마', desc: '컴퓨터 설정 따라 밝기 바꾸기' },
  { g: '화면', icon: '🌚', ic: 'moon', names: ['페이지다크', 'pagedark'], hint: '/페이지다크 끄기', desc: '이 사이트만 어둡게 / 원래대로' },
  { g: '화면', icon: '🌅', ic: 'sun', names: ['블루라이트', '블루라이트차단', '눈보호', '야간조명', 'bluelight', 'nightlight'], hint: '/블루라이트 40', desc: '블루라이트 차단: 화면을 따뜻한 색으로 (/블루라이트 60, /블루라이트 예약 21:00-07:00, /블루라이트 끄기)' },
  { g: '화면', icon: '🔓', ic: 'dragfree', names: ['드래그프리', '드래그', '복사풀기', '우클릭', 'dragfree', 'free'], hint: '/드래그프리', desc: '이 사이트의 드래그·복사·우클릭 막힘 풀기 (기억, /드래그프리 끄기)' },
  { g: '화면', icon: '🔊', ic: 'readaloud', names: ['읽어줘', '읽어주기', '낭독', '듣기', 'tts', 'speak'], hint: '/읽어줘', desc: '지금 페이지(고른 글)를 소리 내어 읽기 (/읽어줘 그만)' },
  { g: '화면', icon: '📰', ic: 'reader', names: ['읽기모드', '읽기', '본문', 'reader'], hint: '/읽기모드', desc: '지금 페이지를 본문만 깨끗하게 (한 번 더 쓰면 끄기)' },
  // 정리
  { g: '정리', icon: '🗂️', ic: 'tabs', names: ['탭정리', '탭', 'tabs'], hint: '/탭정리', desc: '탭 정리 열기' },
  { g: '정리', icon: '⭐', ic: 'bookmarks', names: ['북마크', 'bookmark'], hint: '/북마크', desc: '북마크 정리 열기' },
  { g: '정리', icon: '💾', ic: 'sessions', names: ['세션', 'session'], hint: '/세션', desc: '열린 탭 묶음 저장' },
  { g: '정리', icon: '📥', ic: 'downloads', names: ['다운로드', 'downloads'], hint: '/다운로드', desc: '다운로드 정리 열기' },
  { g: '정리', icon: '🖍️', ic: 'highlights', names: ['형광펜', '하이라이트', 'highlight'], hint: '/형광펜 모으기', desc: '칠한 문장 보기 (/형광펜 모으기 = 이 페이지 것을 메모로)' },
  { g: '정리', icon: '✉️', ic: 'mail', names: ['메일', '메일묶음', 'mail'], hint: '/메일', desc: '자주 보내는 메일 묶음 (학교·교수님·회사)' },
  { g: '정리', icon: '📨', ic: 'mail', names: ['메일정리', '메일함정리', 'inbox'], hint: '/메일정리', desc: 'Gmail 받은편지함 정리 미리 보기 (라벨·광고 보관)' },
  { g: '정리', icon: '🔖', ic: 'readlater', names: ['나중에', '나중에읽기', 'later'], hint: '/나중에', desc: '지금 페이지를 나중에 읽기에 저장' },
  // 캐릭터
  { g: '캐릭터', icon: '🍪', ic: 'feed', names: ['밥', '밥주기', 'feed'], hint: '/밥', desc: '화면에 간식 놓아 주기' },
  { g: '캐릭터', icon: '🃏', ic: 'tarot', names: ['타로', '타로카드', '오늘의카드', 'tarot'], hint: '/타로 이번 시험 어때', desc: '타로 카드 열기 (질문을 붙이면 세 장, 몇 번이든 다시 뽑기)' },
  { g: '캐릭터', icon: '🐾', ic: 'bot', names: ['시메지', '캐릭터', 'shimeji'], hint: '/시메지 숨기기', desc: '페이지 위 캐릭터 숨기기 / 보이기' },
  // 기타
  { g: '기타', icon: '📂', ic: 'folder', names: ['열기', 'open'], hint: '/열기 단어장', desc: '기능 카드 열기' },
  { g: '기타', icon: '📍', ic: 'pin', names: ['켜기', '고정', 'pin'], hint: '/켜기 단어장', desc: '기능 카드를 패널에 늘 띄워 두기' },
  { g: '기타', icon: '⭐', ic: 'star', names: ['즐찾', '즐겨찾기', '별표', 'fav'], hint: '/즐찾 메모', desc: '기능 판 별 탭에 넣기 (/즐찾 빼기 메모, 그냥 /즐찾 은 목록)' },
  { g: '기타', icon: '🧹', ic: 'pinOff', names: ['끄기', '고정해제', 'unpin'], hint: '/끄기 단어장', desc: '늘 띄워 둔 카드 내리기' },
  { g: '기타', icon: '💡', ic: 'help', names: ['도움', '명령어', 'help'], hint: '/도움', desc: '명령어 목록 보기' }
];

// /열기 · /켜기 · /끄기 에서 쓰는 기능 이름 (모듈 id → 부르는 말)
export const FEATURE_WORDS = {
  todo: ['할일', '할 일', '투두', 'todo'], schedule: ['일정', '고정일정', 'schedule'], limiter: ['시간제한', '제한', 'limit'],
  weather: ['날씨', 'weather'], pomodoro: ['포모도로', '포모', 'pomodoro'], memo: ['메모', 'memo'],
  packing: ['준비물', 'pack'], tabs: ['탭정리', '탭', 'tabs'], bookmarks: ['북마크', 'bookmark'],
  sessions: ['세션', 'session'], readlater: ['나중에읽기', '나중에', 'later'], exchange: ['환율', 'exchange'],
  dictionary: ['사전', '번역', 'dict'], downloads: ['다운로드', 'downloads'], habits: ['습관', 'habit'],
  timer: ['타이머', 'timer'], vocab: ['단어장', '단어', 'vocab'], calc: ['계산기', '계산', 'calc'],
  wrongnote: ['오답노트', '오답', 'wrong'], studylog: ['공부기록', 'study'], charcount: ['글자수', 'count'],
  cite: ['출처', 'cite'], units: ['단위변환', '단위', 'unit'], dday: ['디데이', 'd-day', 'dday'], volume: ['볼륨', '탭볼륨', 'volume'],
  color: ['색추출', '스포이드', '색', 'color'], highlights: ['형광펜', '하이라이트', 'highlight'],
  clipboard: ['클립보드', '복사기록', 'clipboard'], report: ['리포트', '오늘의리포트', 'report'],
  mindmap: ['마인드맵', '마맵', 'mindmap'], dragfree: ['드래그프리', '드래그', 'dragfree'], mail: ['메일', '메일묶음', '이메일', 'mail'], ledger: ['가계부', '지출', '용돈', 'ledger'], tarot: ['타로', '타로카드', 'tarot']
};
export function featureFromWord(word) {
  const w = String(word || '').replace(/\s+/g, '').toLowerCase();
  if (!w) return '';
  for (const [id, words] of Object.entries(FEATURE_WORDS)) if (words.some((x) => x.replace(/\s+/g, '') === w)) return id;
  for (const [id, words] of Object.entries(FEATURE_WORDS)) if (words.some((x) => w.includes(x.replace(/\s+/g, '')) || x.includes(w))) return id;
  return '';
}
