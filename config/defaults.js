// 기본 설정값을 모으는 곳. 값은 여기서만 바꾼다.

// Gemini 모델명 (이 한 줄만 바꾸면 된다)
// 비용 절약: 기본은 가장 싼 Flash-Lite. (대부분의 말은 AI 없이 코드가 처리하고,
// AI에게 가는 건 할 일 나누기·요약·분류처럼 Lite로 충분한 일이다)
// "-latest"는 구글이 최신 모델로 알아서 연결해 주는 이름이다.
export const GEMINI_MODEL = 'gemini-flash-lite-latest';
// 위 모델이 바쁘거나 한도에 걸렸을 때(429·503 등) 대신 쓰는 모델 (한도가 따로라서 이어서 쓸 수 있다)
export const GEMINI_FALLBACK_MODEL = 'gemini-flash-latest';

// 답 길이 상한 (토큰). 생각 단계 토큰도 여기 들어간다. 너무 길게 새는 답을 막아 비용을 묶는다.
export const AI_MAX_OUTPUT = { chat: 2048, summary: 1536, quiz: 3072, group: 2048 };

// 같은 요청 다시 쓰기(캐시): 같은 페이지 요약, 같은 탭·북마크 분류는 이 시간(분) 동안 AI를 다시 부르지 않는다
export const AI_CACHE_MINUTES = { summary: 360, group: 30 };

// 모든 기능 이름 (AI가 쓸 수 있는 기능 = 전부)
export const FEATURES = [
  'todo', 'schedule', 'limiter', 'weather', 'pomodoro', 'memo', 'packing', 'tabs', 'bookmarks',
  'sessions', 'readlater', 'exchange', 'dictionary', 'downloads', 'habits', 'timer',
  'vocab', 'calc', 'wrongnote', 'studylog', 'charcount', 'cite', 'units', 'dday', 'volume'
];

// 사용자 입력 최대 글자 수
export const MAX_INPUT_LENGTH = 300;

// chrome.storage.local에 처음 저장되는 설정
export const DEFAULT_SETTINGS = {
  apiKey: '',            // Gemini 키 (사용자가 입력)
  keySkipped: false,     // "키 없이 시작"을 눌렀는지
  shimejiEnabled: true,  // 페이지 위 캐릭터 표시
  // 패널에 카드를 늘 띄워 둘 기능 (기본은 전부 꺼짐 → 패널엔 대화만 보임).
  // 꺼져 있어도 기능과 AI는 모두 쓸 수 있고, 대화에서 쓰면 그때 대화 아래에 카드가 나타난다.
  pinned: {},
  focusBlock: true,      // 포모도로 집중 중에 딴짓 사이트 막기
  fabEnabled: true,      // 페이지 위 시메지 명령 버튼 표시
  triggers: null,        // null이면 아래 DEFAULT_TRIGGERS를 쓴다
  consent: {             // AI로 민감할 수 있는 정보를 보내는 데 동의했는지
    pageText: false,     // 현재 페이지 글 (페이지 요약)
    tabs: false,         // 탭 제목·주소 (탭 주제별 묶기)
    bookmarks: false     // 북마크 제목·주소 (북마크 폴더 정리)
  }
};

// AI 하루 요청 한도 추정값 (무료 등급). 구글이 429로 진짜 한도를 알려 주면 그 값('aiQuota')을 자동으로 쓴다.
export const AI_DAILY_LIMIT = 20;

// AI 호출을 기다리는 최대 시간 (ms). 넘으면 실패로 보고 고정 대사를 쓴다.
export const AI_TIMEOUT_MS = 30000;
export const KEY_TEST_TIMEOUT_MS = 10000;

// AI가 생각하는 단계를 얼마나 할지. 낮을수록 답이 빠르다. ('minimal', 'low', 'medium', 'high')
// 모델이 이 설정을 모르면 자동으로 빼고 다시 요청한다.
export const THINKING_LEVEL = 'minimal';

// 대화 기록: 최근 몇 개까지 저장할지 (AI에는 보내지 않음)
export const CHAT_LOG_MAX = 100;

// 할 일: 한 줄 최대 글자 수, AI 후보 최대 개수
export const TODO_MAX_LENGTH = 100;
export const TODO_MAX_CANDIDATES = 20;

// 사이트 사용 시간 제한: 처음 들어 있는 사이트와 하루 허용 시간(분)
export const LIMITER_DEFAULT_SITES = [
  { site: 'youtube.com', minutes: 60 },
  { site: 'instagram.com', minutes: 30 }
];
// 사용 시간을 몇 분마다 저장할지 (chrome.alarms 최소 단위가 1분)
export const LIMITER_TICK_MINUTES = 1;
// 이 시간(초) 동안 키보드·마우스 입력이 없으면 자리 비움으로 보고 시간을 안 센다
export const LIMITER_IDLE_SECONDS = 60;

// 날씨: 다시 받아 오는 간격(분), 위치 자동 감지 간격(시간), 감지 실패 시 기본 위치
export const WEATHER_CACHE_MINUTES = 30;
export const LOCATION_REFRESH_HOURS = 24;
export const DEFAULT_LOCATION = { city: '서울', latitude: 37.5665, longitude: 126.978 };

// 선제 제안 트리거 기본값 (설정 페이지에서 켜고 끄거나 시간을 바꾼다)
export const DEFAULT_TRIGGERS = {
  morning: { on: true, time: '08:00' },      // 아침 첫 사용 때 오늘 할 일 묻기
  scheduleBefore: { on: true, minutes: 30 }, // 일정·시간 있는 할 일 시작 전 알림
  limitWarn: { on: true, percent: 90 },      // 사이트 한도 90% 도달 알림
  evening: { on: true, time: '20:00' },      // 저녁에 하루 마무리 리포트 + 내일 준비 묻기
  rest: { on: true, minutes: 50 },           // 오래 쉬지 않고 쓰면 스트레칭 권유
  water: { on: true, minutes: 60 }           // 컴퓨터를 이만큼(분) 쓸 때마다 물 마시기 알림
};

// 포모도로 (분)
export const POMODORO_WORK_MINUTES = 25;
export const POMODORO_BREAK_MINUTES = 5;

// 휴식 알림: 이만큼(분) 쉬지 않고 쓰면 스트레칭 권유
export const REST_AFTER_MINUTES = 50;

// 메모 최대 개수와 한 메모 최대 글자 수
export const MEMO_MAX = 300;
export const MEMO_MAX_LENGTH = 2000;
export const MEMO_FOLDER_MAX = 20;
// 스크린샷 메모: 긴 변 최대 픽셀, webp 화질 (용량 줄이기)
export const MEMO_SHOT_MAX_SIDE = 1280;
export const MEMO_SHOT_QUALITY = 0.72;
// 페이지 전체 캡처: 최대 화면 수, 결과 최대 높이(px), 이보다 크면 화질을 더 낮춤(바이트)
export const MEMO_PAGE_MAX_SCREENS = 15;
export const MEMO_PAGE_MAX_HEIGHT = 12000;
export const MEMO_SHOT_MAX_BYTES = 1500000;

// 페이지 요약 때 AI에 보내는 최대 글자 수
export const PAGE_TEXT_MAX = 4000; // 앞부분 4000자면 요약·퀴즈에 충분하고 토큰은 약 1/3 줄어든다

// 집중 모드: 포모도로 집중 시간에 막는 사이트 (하위 주소 포함)
// 주소 끝이 같으면 하위 주소(m., gall. 등 모바일·게시판 주소)도 같이 막힌다
export const FOCUS_BLOCK_SITES = [
  // SNS
  'instagram.com', 'facebook.com', 'x.com', 'twitter.com', 'tiktok.com', 'threads.net', 'threads.com', 'reddit.com', '9gag.com',
  // 영상·방송
  'youtube.com', 'twitch.tv', 'chzzk.naver.com', 'sooplive.co.kr', 'afreecatv.com',
  // OTT
  'netflix.com', 'tving.com', 'wavve.com', 'coupangplay.com', 'watcha.com', 'disneyplus.com', 'laftel.net',
  // 웹툰·웹소설
  'comic.naver.com', 'webtoons.com', 'webtoon.kakao.com', 'page.kakao.com', 'series.naver.com',
  // 커뮤니티
  'dcinside.com', 'fmkorea.com', 'theqoo.net', 'ruliweb.com', 'clien.net', 'ppomppu.co.kr', 'instiz.net',
  'pann.nate.com', 'inven.co.kr', 'arca.live', '82cook.com', 'todayhumor.co.kr', 'bobaedream.co.kr',
  'mlbpark.donga.com', 'ygosu.com', 'humoruniv.com', 'etoland.co.kr', 'slrclub.com', 'dogdrip.net'
];

// 대화에서 "유튜브도 과제에 필요해"처럼 말할 때 사이트 이름 → 주소
export const FOCUS_SITE_ALIASES = {
  '유튜브': 'youtube.com', '유툽': 'youtube.com', '인스타': 'instagram.com', '페북': 'facebook.com', '페이스북': 'facebook.com',
  '트위터': 'x.com', '틱톡': 'tiktok.com', '스레드': 'threads.net', '레딧': 'reddit.com',
  '트위치': 'twitch.tv', '치지직': 'chzzk.naver.com', '아프리카': 'sooplive.co.kr', '숲': 'sooplive.co.kr',
  '넷플릭스': 'netflix.com', '넷플': 'netflix.com', '티빙': 'tving.com', '웨이브': 'wavve.com', '쿠팡플레이': 'coupangplay.com',
  '왓챠': 'watcha.com', '디즈니': 'disneyplus.com', '라프텔': 'laftel.net',
  '네이버 웹툰': 'comic.naver.com', '네이버웹툰': 'comic.naver.com', '카카오웹툰': 'webtoon.kakao.com', '카카오페이지': 'page.kakao.com', '시리즈': 'series.naver.com',
  '디시': 'dcinside.com', '디씨': 'dcinside.com', '에펨': 'fmkorea.com', '펨코': 'fmkorea.com', '더쿠': 'theqoo.net', '루리웹': 'ruliweb.com',
  '클리앙': 'clien.net', '뽐뿌': 'ppomppu.co.kr', '인스티즈': 'instiz.net', '네이트판': 'pann.nate.com', '인벤': 'inven.co.kr',
  '아카라이브': 'arca.live', '82쿡': '82cook.com', '오유': 'todayhumor.co.kr', '보배드림': 'bobaedream.co.kr', '엠팍': 'mlbpark.donga.com'
};

// 시메지 명령 버튼의 "잠깐 숨기기" 시간(분)
export const SHIMEJI_HIDE_MINUTES = 30;

// 집중 차단 화면의 "잠깐 풀기" 시간(분)
export const FOCUS_PAUSE_MINUTES = 5;

// 캐릭터 호감도와 밥
export const PET_HUNGRY_HOURS = 8;     // 밥을 먹고 이 시간이 지나면 배고픔 100
export const PET_HUNGRY_ALERT = 80;    // 배고픔이 이 이상이면 "배고파요"
export const PET_EAT_HUNGER = 30;      // 배고픔이 이 이상일 때만 놓인 간식을 먹으러 간다 (배부르면 그냥 둠)
// 간식 사기 (어항 밥 주기처럼 화면에 던져 놓는 방식). 수치는 사용자에게 보여 주지 않는다.
export const PET_START_COINS = 6;      // 처음 주는 간식 돈
export const PET_MAX_COINS = 60;       // 간식 돈 최대치
export const COIN = { todo: 2, habit: 1 };  // 행동별 모이는 간식 돈
export const SNACK_PRICE = 2;          // 간식 하나 값
export const SNACK_MAX_ON_SCREEN = 5;  // 화면에 한꺼번에 놓을 수 있는 간식 수
export const SNACK_EMOJIS = ['🍙', '🍪', '🍩', '🍓', '🍰'];  // 놓을 때마다 이 중 하나
export const PET_DAILY_PET_MAX = 5;    // 쓰다듬기로 오르는 호감도: 하루 최대 횟수
export const AFFECTION = { todo: 2, habit: 1, pet: 1, feed: 3 };  // 행동별 오르는 호감도
// 호감도 단계 (min 이상이면 그 단계)
export const AFFECTION_LEVELS = [
  { min: 0, name: '처음 만난 사이' },
  { min: 30, name: '친해지는 중' },
  { min: 80, name: '친한 친구' },
  { min: 150, name: '단짝' }
];

// 습관: 최대 개수, 한 줄 최대 글자 수
export const HABIT_MAX = 20;
export const HABIT_MAX_LENGTH = 50;
