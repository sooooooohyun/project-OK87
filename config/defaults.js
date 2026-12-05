// 기본 설정값을 모으는 곳. 값은 여기서만 바꾼다.

// Gemini 모델명 (이 한 줄만 바꾸면 된다)
// "gemini-flash-latest"는 구글이 최신 Flash 모델로 알아서 연결해 주는 이름이다.
export const GEMINI_MODEL = 'gemini-flash-latest';
// 위 모델이 바쁠 때(503 등) 대신 쓰는 가벼운 모델
export const GEMINI_FALLBACK_MODEL = 'gemini-flash-lite-latest';

// 사용자 입력 최대 글자 수
export const MAX_INPUT_LENGTH = 300;

// chrome.storage.local에 처음 저장되는 설정
export const DEFAULT_SETTINGS = {
  apiKey: '',            // Gemini 키 (사용자가 입력)
  keySkipped: false,     // "키 없이 시작"을 눌렀는지
  shimejiEnabled: true,  // 페이지 위 캐릭터 표시
  modules: {             // 모듈 on/off
    todo: true,
    schedule: true,
    limiter: true,
    weather: true,
    pomodoro: true,
    memo: true,
    packing: true,
    tabs: true,
    bookmarks: true,
    sessions: true,
    readlater: true,
    exchange: true,
    dictionary: true,
    downloads: true,
    habits: true
  },
  focusBlock: true,      // 포모도로 집중 중에 딴짓 사이트 막기
  triggers: null,        // null이면 아래 DEFAULT_TRIGGERS를 쓴다
  consent: {             // AI로 민감할 수 있는 정보를 보내는 데 동의했는지
    pageText: false,     // 현재 페이지 글 (페이지 요약)
    tabs: false,         // 탭 제목·주소 (탭 주제별 묶기)
    bookmarks: false     // 북마크 제목·주소 (북마크 폴더 정리)
  }
};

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
  rest: { on: true, minutes: 50 }            // 오래 쉬지 않고 쓰면 휴식 권유
};

// 포모도로 (분)
export const POMODORO_WORK_MINUTES = 25;
export const POMODORO_BREAK_MINUTES = 5;

// 휴식 알림: 이만큼(분) 쉬지 않고 쓰면 스트레칭 권유
export const REST_AFTER_MINUTES = 50;

// 메모 최대 개수와 한 메모 최대 글자 수
export const MEMO_MAX = 200;
export const MEMO_MAX_LENGTH = 2000;

// 페이지 요약 때 AI에 보내는 최대 글자 수
export const PAGE_TEXT_MAX = 6000;

// 집중 모드: 포모도로 집중 시간에 막는 사이트 (하위 주소 포함)
export const FOCUS_BLOCK_SITES = [
  'youtube.com', 'instagram.com', 'tiktok.com', 'x.com', 'twitter.com', 'facebook.com',
  'netflix.com', 'twitch.tv', 'chzzk.naver.com', 'dcinside.com', 'comic.naver.com'
];

// 집중 차단 화면의 "잠깐 풀기" 시간(분)
export const FOCUS_PAUSE_MINUTES = 5;

// 캐릭터 호감도와 밥
export const PET_HUNGRY_HOURS = 8;     // 밥을 먹고 이 시간이 지나면 배고픔 100
export const PET_HUNGRY_ALERT = 80;    // 배고픔이 이 이상이면 "배고파요"
export const PET_START_SNACKS = 3;     // 처음 주는 간식 수
export const PET_MAX_SNACKS = 20;      // 간식 최대 보유 수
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
