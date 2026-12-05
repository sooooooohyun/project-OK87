// 이미지 파일명 매핑은 이 파일 한 곳에서만 관리한다.
// 파일이 없으면 코드가 이모지/색 블록으로 대체해서 보여 준다.
// 모든 그림은 오른쪽을 보는 방향. 왼쪽은 CSS scaleX(-1)로 뒤집는다.

// 사이드패널 초상화 (같은 크기 캔버스로 겹쳐 그림)
export const PORTRAIT = {
  body: { default: 'body_default.png' },
  face: { normal: 'face_normal.png', talk: 'face_talk.png', happy: 'face_happy.png', eat: 'face_eat.png' },
  prop: {}
};

// 시메지 상태별 프레임. 한 칸 128x128.
// 프레임마다 [파일명, 보여 주는 시간(ms)] 을 적는다. 위에서부터 순서대로 반복된다.
// (가로 한 줄 시트를 쓰고 싶으면: sheet: 'idle.png', frameCount: 4, frameMs: 250)
export const SHIMEJI = {
  size: 128,
  // 그림 속 캐릭터가 바라보는 방향 ('left' 또는 'right').
  // 걷는 방향과 반대로 보이면 이 값만 바꾸면 된다.
  facing: 'left',
  states: {
    // 서 있기: 눈 뜨고 3초 → 눈 감고 0.15초 (눈 깜빡임)
    idle: {
      frames: [
        ['idle.1.png', 3000],
        ['idle.2.png', 150]
      ]
    },
    // 걷기: 서 있는 그림(idle)과 걷는 그림(walk)을 번갈아 보여 준다.
    // 마지막 두 칸은 눈 감은 그림이라 걷다가 가끔 눈을 깜빡인다.
    walk: {
      frames: [
        ['idle.1.png', 300], ['walk.1.png', 300],
        ['idle.1.png', 300], ['walk.1.png', 300],
        ['idle.1.png', 300], ['walk.1.png', 300],
        ['idle.2.png', 300], ['walk.2.png', 300]
      ]
    },
    // 마우스로 들었을 때 / 떨어질 때 (전용 그림이 생기기 전까지 idle 그림 사용)
    drag: { frames: [['idle.1.png', 1000]] },
    fall: { frames: [['idle.1.png', 1000]] },
    // 포모도로 집중 중: 자리에 앉아 같이 공부 (그림이 없으면 서 있는 그림 + 📖)
    study: { frames: [['study.1.png', 800], ['study.2.png', 800]], emoji: '📖' },
    // 밥 먹기 (그림이 없으면 서 있는 그림 + 😋)
    eat: { frames: [['eat.1.png', 250], ['eat.2.png', 250]], emoji: '😋' }
  }
};

// 날씨 → 옷(body)·소품(prop) 매핑. 위에서부터 처음 맞는 줄을 쓴다.
// 그림 파일이 없으면 body는 body_default, 소품은 이모지 배지로 대신 보여 준다.
// w = { current: { temp, code }, today: { max, min, rain } }
export const WEATHER_OUTFIT = [
  { when: (w) => w.today.rain !== null && w.today.rain >= 50, body: 'body_rain.png', prop: 'prop_umbrella.png', emoji: '☂️' },
  { when: (w) => w.current.temp <= 5, body: 'body_cold.png', prop: 'prop_scarf.png', emoji: '🧣' },
  { when: (w) => w.current.temp >= 28, body: 'body_hot.png', prop: 'prop_sunglasses.png', emoji: '🕶️' }
];

// 그림이 없을 때 대신 보여 줄 이모지
export const FALLBACK_EMOJI = '🤖';
