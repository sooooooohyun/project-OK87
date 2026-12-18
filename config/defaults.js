// 기본 설정값을 모으는 곳. 값은 여기서만 바꾼다.

// Gemini 모델명 (이 한 줄만 바꾸면 된다)
// 비용 절약: 기본은 가장 싼 Flash-Lite. (대부분의 말은 AI 없이 코드가 처리하고,
// AI에게 가는 건 할 일 나누기·요약·분류처럼 Lite로 충분한 일이다)
// "-latest"는 구글이 최신 모델로 알아서 연결해 주는 이름이다.
export const GEMINI_MODEL = 'gemini-flash-lite-latest';
// 위 모델이 바쁘거나 한도에 걸렸을 때(429·503 등) 대신 쓰는 모델 (한도가 따로라서 이어서 쓸 수 있다)
export const GEMINI_FALLBACK_MODEL = 'gemini-flash-latest';

// 답 길이 상한 (토큰). 생각 단계 토큰도 여기 들어간다. 너무 길게 새는 답을 막아 비용을 묶는다.
export const AI_MAX_OUTPUT = { chat: 2048, talk: 3072, summary: 1536, quiz: 3072, group: 2048, table: 4096, tarot: 600, song: 300 };

// 같은 요청 다시 쓰기(캐시): 같은 페이지 요약, 같은 탭·북마크 분류는 이 시간(분) 동안 AI를 다시 부르지 않는다
export const AI_CACHE_MINUTES = { summary: 360, group: 30, table: 1440, tarot: 1440 };

// 모든 기능 이름 (AI가 쓸 수 있는 기능 = 전부)
export const FEATURES = [
  'todo', 'schedule', 'limiter', 'weather', 'pomodoro', 'memo', 'packing', 'tabs', 'bookmarks',
  'sessions', 'readlater', 'exchange', 'dictionary', 'downloads', 'habits', 'timer',
  'vocab', 'calc', 'wrongnote', 'studylog', 'charcount', 'cite', 'units', 'dday', 'volume',
  'color', 'highlights', 'clipboard', 'report', 'mindmap', 'mail', 'ledger', 'tarot'
];

// Gmail 정리: 최근 며칠 받은편지함을 몇 통까지 볼지, AI에 넘길 최대 개수, 자동 정리 간격(분), 광고 라벨 이름
export const MAIL_SORT = { days: 14, max: 60, aiMax: 25, everyMinutes: 60, promoLabel: '광고' };

// 사용자 입력 최대 글자 수
export const MAX_INPUT_LENGTH = 300;
// 대화 모드(AI 자유 대화)에 같이 보내는 지난 대화 줄 수와 한 줄 길이 (토큰 절약)
export const TALK_HISTORY_LINES = 8;
export const TALK_HISTORY_CHARS = 400;

// chrome.storage.local에 처음 저장되는 설정
export const DEFAULT_SETTINGS = {
  apiKey: '',            // Gemini 키 (사용자가 입력)
  songAI: false,         // 노래 찾기: 무료 검색이 아무것도 못 찾았을 때만 Gemini로 한 번 더 (꺼 두면 카드의 "AI로 더 찾기" 버튼을 눌렀을 때만)
  geniusKey: '',         // Genius API 키 (설정 → 노래 찾기. 비우면 키 없는 Genius 가사 검색 + LRCLIB만)
  kmaKey: '',            // 기상청 단기예보 서비스키 (설정 → 위치에서 입력. 비우면 config/keys.local.json → 그것도 없으면 Open-Meteo)
  keySkipped: false,     // "키 없이 시작"을 눌렀는지
  userName: '',          // OK87이 부를 이름 (비우면 크롬 계정 이름, 그것도 없으면 "사용자님")
  shimejiEnabled: true,  // 페이지 위 캐릭터 표시
  shimejiSize: 128,      // 시메지 크기(px): 96 | 128 | 160 | 192 (그림은 512px라 크게 해도 선명)
  // 패널에 카드를 늘 띄워 둘 기능 (기본은 전부 꺼짐 → 패널엔 대화만 보임).
  // 꺼져 있어도 기능과 AI는 모두 쓸 수 있고, 대화에서 쓰면 그때 대화 아래에 카드가 나타난다.
  pinned: {},
  focusBlock: true,      // 포모도로 집중 중에 딴짓 사이트 막기
  fabEnabled: true,      // 페이지 위 시메지 명령 버튼 표시
  intentModel: true,     // 작은 분류 모델로 말뜻 알아보기 (끄면 예전 규칙만 쓴다. background/intent-model/)
  patternLearn: true,    // 사용 패턴 기억하기 (내 컴퓨터에만 저장)
  patternTips: true,     // 패턴에 맞춰 가끔 먼저 제안하기
  triggers: null,        // null이면 아래 DEFAULT_TRIGGERS를 쓴다
  // OK87 창 알림 (패널/페이지 오른쪽 아래). on을 끄면 전부 꺼진다.
  notify: { on: true, schedule: true, timer: true, pomodoro: true, rest: true, water: true },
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

// 사용 패턴: 며칠치를 남길지, 며칠 모여야 비서가 쓰는지, 몇 분마다 모은 걸 저장할지
export const PATTERN_KEEP_DAYS = 28;
export const PATTERN_MIN_DAYS = 3;
export const PATTERN_FLUSH_MIN = 10;

// AI 대화의 "사용자 기억" (background/user-memory.js). 매 AI 요청에 같이 가므로 짧게 유지한다.
export const MEMORY_MAX = 24;           // 최대 개수 (넘으면 오래된 것부터 빠짐)
export const MEMORY_TEXT_MAX = 24;      // 한 줄 글자 수
export const MEMORY_PROMPT_CHARS = 320; // AI에게 보내는 기억 글자 예산 (한국어 약 150~200토큰)

// 포모도로 (분)
export const POMODORO_WORK_MINUTES = 25;
export const POMODORO_BREAK_MINUTES = 5;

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
// 끌어다 놓아 저장하는 그림: 이 크기까지는 원본 그대로, 넘으면 WebP로 줄여서 저장
export const IMG_SAVE_MAX_BYTES = 8000000;
export const IMG_SAVE_MAX_SIDE = 4096;
// 웹페이지 표 가져오기: 최대 줄·칸 수, 한 칸 글자 수
export const TABLE_MAX_ROWS = 80;
export const TABLE_MAX_COLS = 20;
export const TABLE_CELL_MAX = 300;
// 마인드맵: 개수 · 가지 수 · 가지 글자 수 · 가지에 붙이는 그림 수
export const MINDMAP_MAX = 50;
export const MINDMAP_NODE_MAX = 400;
export const MINDMAP_TEXT_MAX = 120;
export const MINDMAP_NOTE_MAX = 4000;
export const MINDMAP_NODE_IMG_MAX = 8;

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

// 정한 시각에 사이트 탭 열기 (background/site-open.js)
// "미리 열어 줘"처럼 몇 분 전인지 안 말하면 이만큼 먼저 연다(분). 예약은 최대 몇 개, 늦게 울린 알람은 몇 분까지 연다(그 뒤는 놓친 걸로 보고 안 연다)
export const SITE_OPEN_LEAD_MIN = 10;
export const SITE_OPEN_MAX = 20;
export const SITE_OPEN_LATE_MIN = 2;
// 사용자가 채팅으로 등록하는 사이트 ("티켓베이는 ticketbay.co.kr 이야") 최대 개수
export const USER_SITES_MAX = 50;

// 시메지 명령 버튼의 "잠깐 숨기기" 시간(분)
export const SHIMEJI_HIDE_MINUTES = 30;
// 시메지가 돌아다니다 가끔 앉아 쉬기: 다음 동작을 고를 때 앉을 확률, 앉아 있는 시간(ms)
export const SHIMEJI_SIT_CHANCE = 0.12;
export const SHIMEJI_SIT_MS = [5000, 20000];
// 시메지를 잡고 마구 흔들면 어지러운 얼굴: 이 시간(ms) 안에 좌우로 이만큼 방향을 바꾸면 흔든 것으로 본다
export const SHIMEJI_SHAKE_TURNS = 4;
export const SHIMEJI_SHAKE_WINDOW_MS = 900;
export const SHIMEJI_SHAKE_MIN_PX = 20;     // 한 번 흔들 때 최소 이동(px)
export const SHIMEJI_DIZZY_MS = 1500;       // 마지막으로 흔든 뒤 어지러운 얼굴을 유지하는 시간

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
export const PET_DAILY_PET_MAX = 1;    // 쓰다듬기로 오르는 호감도: 하루 최대 횟수
// 호감도: 상호작용의 질로 아주 천천히 오른다 (OK87은 딱딱한 캐릭터라)
// 행동별 기본값. 같은 날 같은 행동을 반복하면 매번 AFFECTION_REPEAT배로 줄어든다 (몰아서 올리기 불가, 대화를 많이 해도 크게 안 오름)
export const AFFECTION = {
  visit: 1,     // 하루 첫 접속
  streak: 0.02, // 연속 접속 하루당 보너스 (최대 30일 = 0.6)
  todo: 0.5,    // 할 일 끝냄
  habit: 0.5,   // 습관 체크
  pet: 0.3,     // 쓰다듬기
  feed: 0.4,    // 밥(간식) 먹음
  chat: 0.4     // 친절한 대화 (친절도 0~1을 곱함)
};
export const AFFECTION_REPEAT = 0.6;
export const AFFECTION_RUDE = -20;  // 욕설·비속어: 한 번에 크게 깎임 (꾸준히 써도 약 1주일 치)
// 호감도 단계 (min 이상이면 그 단계). tier = 말투 단계 0~3 (ai-docs/PERSONA.md의 4단계)
// 꾸준히 쓰는 사람(하루 약 3)이면: 2주 / 4주 / 7주 / 3달 / 5달 / 7달 / 11달쯤
export const AFFECTION_LEVELS = [
  { min: 0,   tier: 0, name: '처음 만난 사이' },
  { min: 40,  tier: 0, name: '낯가림 해제' },
  { min: 90,  tier: 1, name: '친해지는 중' },
  { min: 150, tier: 1, name: '익숙한 사이' },
  { min: 260, tier: 2, name: '친한 친구' },
  { min: 400, tier: 2, name: '믿는 친구' },
  { min: 600, tier: 3, name: '단짝' },
  { min: 1000, tier: 3, name: '둘도 없는 단짝' }
];

// 습관: 최대 개수, 한 줄 최대 글자 수
export const HABIT_MAX = 20;
export const HABIT_MAX_LENGTH = 50;

// 긴 글쓰기 (메모 카드의 "긴 글" → 넓은 새 탭)
export const WRITING_MAX = 200;              // 글 개수
export const WRITING_HTML_MAX = 4000000;     // 글 하나 크기 (붙인 그림 포함, 약 4MB)
export const WRITING_AI_CHARS = 12000;       // AI 보완·맞춤법에 한 번에 보내는 글자 수 (넘으면 앞부분 또는 고른 부분만)
export const WRITING_AI_MAX_OUTPUT = 6144;   // AI 답 길이 상한 (바뀐 문단만 돌려받아 짧게)
export const WRITING_AI_CACHE_MINUTES = 120; // 같은 글·같은 요청은 다시 부르지 않음

// 안 쓰는 데이터 자동 정리 (background/cleanup.js). 사용자가 만든 것(메모·마인드맵·글·가계부·할 일·일정·설정·즐겨찾기)은 지우지 않는다
export const CLEANUP_SWEEP_MINUTES = 60;      // 이 간격(분)마다 한 번 훑는다
export const AI_CACHE_MAX_ENTRIES = 30;       // AI 결과 캐시: 개수 상한
export const AI_CACHE_MAX_CHARS = 600000;     // AI 결과 캐시: 전체 크기 상한 (글자 수, 약 1MB). 넘으면 곧 끝나는 것부터 뺀다
export const WEATHER_KEEP_HOURS = 3;          // 날씨: 받은 지 이 시간이 지났거나 날짜가 바뀌면 지운다 (필요하면 다시 받음)
export const RATES_KEEP_HOURS = 24;           // 환율: 오프라인 대비로 하루만 남긴다
export const TEMP_KEEP_HOURS = 24;            // 다운로드 후보·펜 복사본·타이머 끝 알림·캐릭터가 남긴 말 같은 임시 기록
export const DRAFT_KEEP_MINUTES = 60;         // 확인 안 누른 초안(집중 예약·조건 알림·질문 대기·타로 질문)
export const BOOKMARK_UNDO_DAYS = 7;          // 북마크 정리 되돌리기 백업
export const ORPHAN_GRACE_HOURS = 24;         // 어디에도 안 붙은 그림: 처음 본 뒤 이만큼 지나도 그대로면 지운다

// 가사로 노래 찾기 (background/song-find.js)
export const SONG_FETCH_TIMEOUT_MS = 3000; // 가사·음악 검색 한 번의 시간 제한
export const SONG_CACHE_MINUTES = 1440;    // 같은 가사로 다시 물으면 검색·AI를 다시 하지 않는다
export const SONG_EARLY_MATCH = 0.9;       // 가사가 이만큼 맞는 곡이 나오면 먼저 보여 주고, 나머지는 계속 찾아 갱신한다
export const SONG_HARD_MS = 12000;           // 노래 찾기는 이 시간(ms) 안에 반드시 끝낸다 (그림 붙이기 최대 2.5초 별도): 늦은 검색은 버리고 지금까지 나온 가장 좋은 후보로 답한다
export const SONG_EARLY_MIN_WORDS = 5;     // 먼저 보여 주는 후보는 서로 다른 낱말이 이만큼(5개 이상) 되는 줄에서만 (짧은 줄은 끝까지 찾고 보여 준다)
export const SONG_SKIP_SCORE = -0.4;       // 다른 언어 변환 점수가 이보다 높으면(네 낱말 이상) 영어 변환 검색은 생략
export const SONG_MEMORY_MAX = 200;        // 기억해 두는 "검색한 말 → 곡" 개수
export const SONG_DEBUG = true; // 노래 찾기 카드에 어디서 찾았는지(Genius·LRCLIB·AI) 표시. 시험 중에만 true → 배포 전에 false로
