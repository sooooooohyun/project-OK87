// 키가 없거나 AI 호출이 실패했을 때 쓰는 고정 대사
export const FALLBACK_LINES = {
  greeting: '안녕하세요! 저는 Ok87이에요.',
  noKey: '키를 넣으면 대화할 수 있어요. 지금은 간단 모드예요.',
  error: '지금은 대답하기 어려워요. 잠시 후에 다시 말해 주세요.',
  thinking: '음... 생각 중이에요.'
};

// 캐릭터가 먼저 말 거는 대사 (트리거). AI 없이 동작한다.
export const TRIGGER_LINES = {
  morning: '좋은 아침이에요! 오늘 할 일을 알려 주세요.',
  condition: '오늘 컨디션은 어때요?',
  moodReply: (mood, count) => ({
    good: `좋아요! 오늘 할 일 ${count}개, 같이 힘내 봐요!`,
    ok: `알겠어요. 오늘 할 일 ${count}개, 하나씩 해 봐요.`,
    tired: count > 3
      ? `무리하지 마요. 할 일 ${count}개 중 꼭 필요한 2~3개만 해도 충분해요.`
      : `무리하지 마요. 오늘은 천천히 해도 괜찮아요.`
  }[mood]),
  evening: '오늘 하루 수고했어요. 내일 준비할 건 없어요?',
  rest: (min) => `${min}분 동안 쉬지 않았어요. 일어나서 스트레칭해요!`,
  water: '물 마실 시간이에요! 한 잔 마셔요.',
  waterDone: ['잘했어요!', '좋아요, 촉촉해졌어요!', '물 마시기 성공!'],
  restDone: ['좋아요! 개운하죠?', '잘했어요! 다시 힘내요.'],
  before: (title, start, left) => `${left}분 뒤(${start})에 "${title}" 있어요!`,
  limitWarn: (site, left) => `${site} 시간이 ${left}분 남았어요. 슬슬 마무리해요.`
};

export const TIMER_LINES = {
  started: (label, len) => `${len} 타이머 시작! ${label ? `"${label}" ` : ''}끝나면 알려 줄게요.`,
  done: (label) => `띵동! ${label ? `"${label}" ` : ''}타이머 끝났어요!`,
  stopped: '타이머를 멈췄어요.',
  none: '지금 돌고 있는 타이머가 없어요.',
  ask: (len) => `${len} 동안 뭐 할 거예요? 집중할 거면 할 일 이름을, 그냥 시간만 재려면 타이머를 골라 주세요!`,
  askTime: (time) => `${time}에 뭐 있어요? "${time} 치과"처럼 말해 주면 할 일로 넣을게요.`
};

export const POMODORO_LINES = {
  workDone: (task, breakMin) => `${task ? `"${task}" ` : ''}집중 시간 끝! ${breakMin}분 쉬어요.`,
  breakDone: '휴식 끝! 한 번 더 해 볼까요?',
  started: (task, min) => `${task ? `"${task}" ` : ''}${min}분 집중 시작! 응원할게요.`
};

// 쓰다듬기 (머리 위에서 마우스를 좌우로 문지르면). 호감도 단계별. AI 안 씀.
export const PET_LINES = [
  ['어... 고마워요.', '갑자기요? 헤헤.', '좋네요.'],
  ['헤헤, 좋아요!', '기분 좋아졌어요~', '힘이 나요!'],
  ['더 해 주세요~', '오늘도 같이 힘내요!', '쓰다듬어 줘서 고마워요!'],
  ['제일 좋아요!', '항상 옆에 있을게요!', '우리 단짝이죠? 헤헤.']
];

export const FEED_LINES = {
  fed: ['냠냠! 맛있어요!', '고마워요, 배불러요!', '힘이 솟아요!'],
  dropped: ['앗, 간식이다! 먹으러 갈게요~', '와, 제 거예요? 금방 갈게요!', '냄새 좋다~ 지금 가요!'],
  droppedFull: '지금은 배불러요. 거기 두면 이따 배고플 때 먹을게요!',
  poor: '간식 살 돈이 모자라요. 할 일 하나 끝내거나 습관을 체크하면 모여요!',
  tooMany: '간식이 벌써 잔뜩 놓여 있어요! 그것부터 먹을게요.',
  hungry: '배고파요... 간식 하나 놓아 주실래요?',
  levelUp: (name) => `우리 이제 "${name}"이에요!`,
  // dropSnack() 결과 → 대사
  dropReply(r) {
    if (r.result === 'poor') return this.poor;
    if (r.result === 'tooMany') return this.tooMany;
    if (!r.hungry) return this.droppedFull;
    return this.dropped[Math.floor(Math.random() * this.dropped.length)];
  }
};

export const FOCUS_LINES = {
  block: '지금은 집중 시간이에요! 같이 공부해요.',
  start: '저도 옆에서 같이 공부할게요!'
};
