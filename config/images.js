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
  mouth: { closed: 'mouth_closed.webp', open: 'mouth_open.webp' },
  // 팔 포즈: 몸 + 목걸이(+ 팔) 한 벌. up은 기본(손을 볼에 댐)이라 위의 body·eyes를 그대로 쓴다.
  // 팔 없는 포즈(lowering·down·study)는 팔 없는 표정(_noarms)으로 눈을 바꿔야 손이 겹치지 않는다.
  // 완전히 감은 눈(face_closed)에는 손이 없어서 팔 있는 포즈·없는 포즈가 같이 쓴다.
  poses: {
    up: { necklace: 'prop_necklace_arms_up.webp' },
    lowering: { body: 'body_arms_lowering.webp', necklace: 'prop_necklace_arms_lowering.webp', braid: 'prop_braid_left.webp', noArms: true },
    down: { body: 'body_arms_down.webp', necklace: 'prop_necklace_arms_down.webp', noArms: true },
    // 포모도로 집중 중: 팔을 내리고 공부하는 팔을 얹는다
    study: { body: 'body_arms_down.webp', necklace: 'prop_necklace_study.webp', arms: 'prop_study_arms.webp', noArms: true }
  },
  eyesNoArms: {
    open: 'face_normal_noarms.webp', openLeft: 'face_normal_left_noarms.webp',
    half: 'face_blink_noarms.webp', halfLeft: 'face_blink_left_noarms.webp',
    closed: 'face_closed.webp', closedLeft: 'face_closed.webp'
  },
  // 쓰다듬는 중 표정 (팔 있음 / 없음)
  petted: 'face_petted.webp', pettedNoArms: 'face_petted_noarms.webp',
  // 땋은 머리: 평소 / 움직임 있을 때(쓰다듬기·말하기 등) 오른쪽 / 팔 내리는 중 왼쪽
  braid: { default: 'prop_braid.webp', right: 'prop_braid_right.webp', left: 'prop_braid_left.webp' },
  // 호감도 일정 이상일 때 홍조, 당황할 때 땀
  fx: { blush: 'prop_blush.webp', sweat: 'prop_sweat.webp' },
  // 볼 잡아당기기 (볼을 누르고 있는 동안): 살짝 → 세게 → 놓아서 돌아오는 중. 시선 방향별
  cheek: {
    default: { light: 'face_cheek_pull_default_light.webp', strong: 'face_cheek_pull_default_strong.webp', returning: 'face_cheek_pull_default_returning.webp' },
    left: { light: 'face_cheek_pull_left_light.webp', strong: 'face_cheek_pull_left_strong.webp', returning: 'face_cheek_pull_left_returning.webp' },
    right: { light: 'face_cheek_pull_right_light.webp', strong: 'face_cheek_pull_right_strong.webp', returning: 'face_cheek_pull_right_returning.webp' }
  }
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
    'walkmid.1.webp': 16 / 512, 'walkmid.2.webp': 16 / 512,
    // 새 걷기(다리가 뒤로 가는 동작). 발바닥을 기존 걷기와 같은 높이(509px)에 맞춘다
    'walk_center_open.webp': 16 / 512, 'walk_center_closed.webp': 16 / 512,
    'walk_back_mid_open.webp': 3 / 512, 'walk_back_mid_closed.webp': 3 / 512,
    'walk_back_last_open.webp': 16 / 512, 'walk_back_last_closed.webp': 16 / 512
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
    // 걷기: 새 걷기(center·back_mid·back_last)와 예전 걷기(walkmid·walk.1)를 번갈아 이은 사이클.
    // 새 걷기는 발을 벌렸다가 같은 길로 되돌아오고(차렷 → 작게 → 크게 → 작게 → 차렷), 예전 걷기도 마찬가지(발 모음 → 큰 걸음 → 발 모음)라서
    // 어느 쪽에서도 크게 벌린 채 갑자기 모이는 끊김이 없다. 두 걷기는 발을 모은 차렷 자세(center ↔ walkmid)에서 이어진다.
    // 벌림 쪽은 길게(130·140ms), 지나가는 쪽은 짧게(90~100ms) 보여 걸음에 박자가 생긴다. 한 사이클 약 1.45초 = 두 걸음, 이동 속도(35px/초)와 맞춘다.
    // 마지막 한 사이클은 눈 감은 그림이라 걷다가 가끔 눈을 깜빡인다.
    walk: {
      frames: [
        ['walk_center_open.webp', 170], ['walk_back_mid_open.webp', 150], ['walk_back_last_open.webp', 220], ['walk_back_mid_open.webp', 150], ['walk_center_open.webp', 170], ['walkmid.1.webp', 170], ['walk.1.webp', 240], ['walkmid.1.webp', 170],
        ['walk_center_open.webp', 170], ['walk_back_mid_open.webp', 150], ['walk_back_last_open.webp', 220], ['walk_back_mid_open.webp', 150], ['walk_center_open.webp', 170], ['walkmid.1.webp', 170], ['walk.1.webp', 240], ['walkmid.1.webp', 170],
        ['walk_center_open.webp', 170], ['walk_back_mid_open.webp', 150], ['walk_back_last_open.webp', 220], ['walk_back_mid_open.webp', 150], ['walk_center_open.webp', 170], ['walkmid.1.webp', 170], ['walk.1.webp', 240], ['walkmid.1.webp', 170],
        ['walk_center_closed.webp', 170], ['walk_back_mid_closed.webp', 150], ['walk_back_last_closed.webp', 220], ['walk_back_mid_closed.webp', 150], ['walk_center_closed.webp', 170], ['walkmid.2.webp', 170], ['walk.2.webp', 240], ['walkmid.2.webp', 170]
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
