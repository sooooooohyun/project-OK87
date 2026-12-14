// 이미지 파일명 매핑은 이 파일 한 곳에서만 관리한다.
// 파일이 없으면 코드가 이모지/색 블록으로 대체해서 보여 준다.
// 모든 그림은 오른쪽을 보는 방향. 왼쪽은 CSS scaleX(-1)로 뒤집는다.

// 사이드패널 초상화 (같은 크기 캔버스로 겹쳐 그림)
export const PORTRAIT = {
  body: { default: 'body_default.webp' },
  face: { normal: 'face_normal.webp', talk: 'face_talk.webp', happy: 'face_happy.webp', eat: 'face_eat.webp' },
  prop: {},
  // 머리핀: 항상 꽂혀 있는 장식 (표정과 따로 겹침)
  pin: 'pin_hair.webp',
  // 기본 표정의 눈 단계: 뜸 → 반쯤 → 다 감음. Left는 눈동자가 왼쪽을 볼 때. (깜빡임·곁눈질에 쓴다)
  eyes: {
    open: 'face_normal.webp', openLeft: 'face_normal_left.webp',
    half: 'face_blink.webp', halfLeft: 'face_blink_left.webp',
    closed: 'face_closed.webp'
  },
  // 입은 표정과 따로 겹쳐 그린다 (말할 때만 여닫는다)
  mouth: { closed: 'mouth_closed.webp', open: 'mouth_open.webp' }
};

// 시메지 상태별 프레임. 그림은 512x512 (화면에는 설정 크기 96~192px로 줄여 보여 줘서 선명하다).
// 프레임마다 [파일명, 보여 주는 시간(ms)] 을 적는다. 위에서부터 순서대로 반복된다.
// (가로 한 줄 시트를 쓰고 싶으면: sheet: 'idle.webp', frameCount: 4, frameMs: 250)
export const SHIMEJI = {
  size: 128,
  // 그림 속 캐릭터가 바라보는 방향 ('left' 또는 'right').
  // 걷는 방향과 반대로 보이면 이 값만 바꾸면 된다.
  facing: 'left',
  // 잡힌 지점: 매달린 그림(drag·dizzy)에서 손에 잡히는 곳(코트 등 윗부분)을 그림 크기 비율로 적는다.
  // 왼쪽을 보는 원래 그림 기준. 오른쪽으로 뒤집히면 코드가 x를 알아서 반대로 바꾼다.
  grab: { x: 0.615, y: 0.345 },
  // footY: 그림마다 땅을 딛는 발 높이가 달라서(서 있기 506px, 걷기 495px, 중간 동작 490px / 512px 기준)
  // 걷는 동안 발이 붕 뜨거나 위아래로 튀어 보인다 → 그 그림을 크기의 몇 %만큼 아래로 내려 발바닥을 맞춘다
  footY: {
    'walk.1.webp': 11 / 512, 'walk.2.webp': 11 / 512,
    'walkmid.1.webp': 16 / 512, 'walkmid.2.webp': 16 / 512
  },
  // sinkY: 그 상태일 때 그림을 크기의 몇 %만큼 아래로 내릴지 (앉은 그림이 떠 보이지 않게. 0.08 = 8%)
  states: {
    // 서 있기: 눈 뜨고 3초 → 눈 감고 0.15초 (눈 깜빡임)
    idle: {
      frames: [
        ['idle.1.webp', 3000],
        ['idle.2.webp', 150]
      ]
    },
    // 걷기: 한 발 내딛음(walk) ↔ 중간 동작(walkmid)을 번갈아 보여 준다. 옆모습 두 장이라 번갈아 보이면 양발이 교대로 나가는 것처럼 보인다.
    // (정면 그림 idle을 끼우면 다리가 정면↔옆으로 튀어서 뺐다.) 마지막 한 바퀴는 눈 감은 그림(.2)이라 걷다가 가끔 눈을 깜빡인다.
    walk: {
      frames: [
        ['walk.1.webp', 220], ['walkmid.1.webp', 220], ['walk.1.webp', 220], ['walkmid.1.webp', 220],
        ['walk.1.webp', 220], ['walkmid.1.webp', 220], ['walk.1.webp', 220], ['walkmid.1.webp', 220],
        ['walk.2.webp', 220], ['walkmid.2.webp', 220]
      ]
    },
    // 마우스로 잡혀 들렸을 때: 매달린 채 눈 뜨고 3초 → 눈 감고 0.15초 (drag.1 눈뜸, drag.2 눈감음)
    drag: { frames: [['drag.1.webp', 3000], ['drag.2.webp', 150]] },
    // 놓아서 떨어지는 중: 잡힌 그림 그대로
    fall: { frames: [['drag.1.webp', 1000]] },
    // 잡고 마구 흔들었을 때: 눈이 빙글빙글 (흔들기 기준은 config/defaults.js의 SHIMEJI_SHAKE_*)
    dizzy: { frames: [['dizzy.1.webp', 1000]] },
    // 포모도로 집중 중: 앉아서 책 읽기. 책 보는 그림이 생기기 전까지 앉은 그림(sit)을 대신 쓴다.
    // 책 그림을 넣으면 이 줄만 ['study.1.webp', 800], ['study.2.webp', 800] 처럼 바꾸면 된다.
    study: { frames: [['sit.1.webp', 3000], ['sit.2.webp', 150]], sinkY: 0.08, emoji: '📖' },
    // 읽어 주기 듣는 중: 앉아서 눈 뜨고 3초 → 눈 감고 0.15초 (sit.1 눈뜸, sit.2 눈감음)
    listen: { frames: [['sit.1.webp', 3000], ['sit.2.webp', 150]], sinkY: 0.08 },
    // 돌아다니다 가끔 앉아 쉬기 (확률·시간은 config/defaults.js의 SHIMEJI_SIT_*)
    sit: { frames: [['sit.1.webp', 3000], ['sit.2.webp', 150]], sinkY: 0.08 },
    // 밥 먹기 (그림이 없으면 서 있는 그림 + 😋)
    eat: { frames: [['eat.1.webp', 250], ['eat.2.webp', 250]], emoji: '😋' }
  }
};

// 날씨 → 옷(body)·소품(prop) 매핑. 위에서부터 처음 맞는 줄을 쓴다.
// 그림 파일이 없으면 body는 body_default, 소품은 이모지 배지로 대신 보여 준다.
// w = { current: { temp, code }, today: { max, min, rain } }
export const WEATHER_OUTFIT = [
  { when: (w) => w.today.rain !== null && w.today.rain >= 50, body: 'body_rain.webp', prop: 'prop_umbrella.webp', emoji: '☂️' },
  { when: (w) => w.current.temp <= 5, body: 'body_cold.webp', prop: 'prop_scarf.webp', emoji: '🧣' },
  { when: (w) => w.current.temp >= 28, body: 'body_hot.webp', prop: 'prop_sunglasses.webp', emoji: '🕶️' }
];

// 그림이 없을 때 대신 보여 줄 이모지
export const FALLBACK_EMOJI = '🤖';
