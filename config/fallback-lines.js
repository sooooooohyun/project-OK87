// OK87 고정 대사 (AI 없이 나오는 말). 말투 규칙은 ai-docs/PERSONA.md를 따른다.
// - 딱딱한 존댓말, 짧고 건조하게, 이모지·ㅋ·^^ 금지, 웃음 없음
// - stage: 호감도 단계 0~3 (0=처음 만난 사이, 1=친해지는 중, 2=친한 친구, 3=단짝)
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const st = (stage) => Math.max(0, Math.min(3, Number(stage) || 0));

export const FALLBACK_LINES = {
  greeting: '기동 확인. OK87입니다. 용건을 말씀하십시오.',
  noKey: '[알림] API 키 미등록. 간단 모드로 동작합니다. 키를 등록하시면 대화가 가능합니다.',
  error: '응답 처리 실패. 잠시 후 다시 입력하십시오.',
  thinking: '처리 중…'
};

// 캐릭터가 먼저 말 거는 대사 (트리거). AI 없이 동작한다.
export const TRIGGER_LINES = {
  // 아침 인사. info = { schedules, todos, time: 'HH:MM', diff: 어제보다 늦은 분(음수면 빠름, null이면 모름), name }
  morning(stage, info = {}) {
    const { schedules = 0, todos = 0, time = '', diff = null, name = '' } = info;
    const status = `금일 일정 ${schedules}건, 할 일 ${todos}건입니다.`;
    const late = (past) => (diff == null || diff === 0 ? ''
      : diff > 0 ? ` 어제보다 ${diff}분 ${past ? '늦었습니다' : '늦습니다'}.`
        : ` 어제보다 ${-diff}분 빠릅니다.`);
    switch (st(stage)) {
      case 0: return `기동 확인. ${status}`;
      case 1: return `접속 시각 ${time}.${late(false)} ${status}`;
      case 2: return `…오셨습니까. ${time}입니다.${late(true)} ${status}`;
      default: return `…오셨습니까${name ? `, ${name}` : ''}.${diff > 0 ? ` ${diff}분 늦으셨습니다. …기다린 건 아닙니다.` : ' …기다린 건 아닙니다.'} ${status}`;
    }
  },
  condition: '금일 컨디션을 입력하십시오.',
  moodReply: (mood, count) => ({
    good: `확인. 금일 할 일 ${count}건. 처리를 시작하십시오.`,
    ok: `확인. 금일 할 일 ${count}건입니다. 순서대로 처리하십시오.`,
    tired: count > 3
      ? `…무리하지 않으셔도 됩니다. 할 일 ${count}건 중 필수 2~3건이면 충분합니다. 여기 있겠습니다.`
      : '…무리하지 않으셔도 됩니다. 여기 있겠습니다. 필요하시면 부르십시오.'
  }[mood]),
  evening: '업무 종료. …귀찮았습니다. 내일 준비할 항목이 있으면 말씀하십시오.',
  rest: (min) => `[알림] ${min}분째 휴식 없음. 일어나서 스트레칭하십시오.`,
  water: '[알림] 수분 보충 시각입니다.',
  waterDone: ['수분 보충 확인. 기록되었습니다.', '기록되었습니다.'],
  restDone: ['휴식 확인. 업무로 복귀하십시오.', '기록되었습니다.'],
  before: (title, start, left) => `[알림] ${start} ${title}. ${left}분 남았습니다.`,
  limitWarn: (site, left, usedMin) => `[경고] 금일 ${site} 누적 ${fmtMin(usedMin)}. 허용 시간 ${left}분 남았습니다.`
};

// 분 → "2시간 13분"
export function fmtMin(min) {
  const m = Math.max(0, Math.round(Number(min) || 0));
  const h = Math.floor(m / 60);
  return h ? `${h}시간${m % 60 ? ` ${m % 60}분` : ''}` : `${m}분`;
}

export const TIMER_LINES = {
  started: (label, len) => `${len} 타이머 개시.${label ? ` 대상: "${label}".` : ''} 종료 시 알리겠습니다.`,
  done: (label) => `[알림] ${label ? `"${label}" ` : ''}타이머 종료.`,
  stopped: '타이머 정지.',
  none: '작동 중인 타이머가 없습니다.',
  ask: (len) => `${len}, 용도를 지정하십시오. 집중이면 할 일 이름을, 시간만 잴 거면 타이머를 고르십시오.`,
  askTime: (time) => `${time} 일정 내용을 입력하십시오. "${time} 치과"처럼 말씀하시면 할 일로 기록합니다.`
};

export const POMODORO_LINES = {
  // min: 이번 집중 길이(분), stage: 호감도 단계
  workDone: (task, breakMin, stage = 0, min = 0) =>
    `${min ? `${Math.round(min)}분` : '집중'} 완료.${task ? ` "${task}"` : ''} 기록되었습니다.${st(stage) >= 2 ? ' …수고하셨습니다.' : ''} 휴식 ${breakMin}분.`,
  breakDone: '휴식 종료. 다음 집중을 개시하시겠습니까?',
  started: (task, min) => `집중 모드 개시. ${min}분.${task ? ` 대상: "${task}".` : ''} 저는 데이터 정리를 하겠습니다.`
};

// OK87 창 알림 (패널/페이지 오른쪽 아래). 짧고 건조하게. 이모지 금지.
export const NOTIFY_LINES = {
  before: (title, start, left) => ({ title: `[알림] ${left}분 후 일정`, message: `${start} ${title}. 준비하십시오.` }),
  timerDone: (label, len) => ({
    title: '[알림] 타이머 종료',
    message: label ? `"${label}" ${len} 경과. 확인하십시오.` : `${len} 경과. 확인하십시오.`
  }),
  workDone: (task, min, breakMin) => ({
    title: '[알림] 집중 종료',
    message: `${min ? `${Math.round(min)}분 ` : ''}집중 완료.${task ? ` "${task}"` : ''} 기록되었습니다. 휴식 ${breakMin}분 개시.`
  }),
  breakDone: { title: '[알림] 휴식 종료', message: '휴식 종료. 다음 집중을 개시하시겠습니까?' },
  rest: (min) => ({ title: '[알림] 휴식 필요', message: `${min}분째 쉬지 않았습니다. 일어나서 스트레칭하십시오.` }),
  water: { title: '[알림] 물 마시기', message: '수분 보충 시각입니다.' },
  test: { title: '[알림] 테스트', message: '알림 수신 확인. 이 위치로 보고합니다.' }
};

// 쓰다듬기 (머리 위에서 마우스를 좌우로 문지르면). 호감도 단계별. AI 안 씀.
export const PET_LINES = [
  ['…음?', '…음?', '접촉 감지.'],
  ['접촉 감지. 용건이 없으시면 업무로 복귀하겠습니다.', '접촉 감지. …용건을 말씀하십시오.'],
  ['……. 방금 처리 지연은 시스템 오류입니다.', '……. 오류입니다. 신경 쓰지 마십시오.'],
  ['……. …계속하셔도 됩니다. 아니, 방금 건 오류입니다.', '……. 처리 지연 발생. …오류입니다. 아마도.']
];

export const FEED_LINES = {
  // 밥(전기) 먹을 때: 단계가 오를수록 만족한 티가 커진다
  fed: [
    ['충전 확인.'],
    ['충전 확인. 감사합니다.'],
    ['충전 확인. …효율이 양호합니다.'],
    ['…맛있, 아니. 충전 효율이 매우 양호합니다.']
  ],
  fedLine(stage) { return pick(this.fed[st(stage)]); },
  dropped: ['전력원 감지. 회수하러 가겠습니다.', '충전원 확인. 이동합니다.'],
  droppedFull: '현재 충전 불필요. 그 자리에 보관해 두었다가 처리하겠습니다.',
  poor: '잔액 부족. 할 일 완료나 습관 체크로 적립됩니다.',
  tooMany: '화면에 충전원이 이미 충분합니다. 그것부터 처리하겠습니다.',
  // 배고플 때: 말이 끊긴다. 3단계 이상은 삐진다 (hours: 마지막 충전 후 시간)
  hungry(stage, hours = 0) {
    if (st(stage) < 2 || !hours) return '배터리 잔량… 15퍼센트. 충전을… 요청합니다.';
    return `충전… ${Math.round(hours)}시간째 없습니다. …기록해 두겠습니다.`;
  },
  // 단계가 올랐을 때: 어느 단계인지는 밝히지 않는다 (호감도는 말투로만 느끼게)
  levelUp: () => pick(['……. 내부 데이터가 갱신되었습니다. 내용은 비공개입니다.', '……. 설정값에 변동이 있었습니다. 신경 쓰지 마십시오.']),
  // dropSnack() 결과 → 대사
  dropReply(r) {
    if (r.result === 'poor') return this.poor;
    if (r.result === 'tooMany') return this.tooMany;
    if (!r.hungry) return this.droppedFull;
    return pick(this.dropped);
  }
};

export const FOCUS_LINES = {
  block: '……',
  start: '집중 모드 개시. 저는 데이터 정리를 하겠습니다.'
};

// 가계부 (AI 없이). 예산 넘으면 잔소리 — 걱정하는 티는 끝까지 안 낸다
export const LEDGER_LINES = {
  ask: (text, amt) => `${text} ${amt}. 가계부에 기억할까요, 아니면 메모로 기억할까요?`,
  saved: (text, amt, cat, total) => `${text} ${amt}, ${cat}${((cat.charCodeAt(cat.length - 1) - 0xac00) % 28 || 0) > 0 && (cat.charCodeAt(cat.length - 1) - 0xac00) % 28 !== 8 ? '으로' : '로'} 기록했습니다. 이번 달 지출은 ${total}입니다.`,
  left: (amt) => `예산까지 ${amt} 남았습니다.`,
  warn: (pct, amt) => `예산의 ${pct}%를 썼습니다. 남은 돈은 ${amt}. …지갑 상태를 점검하시기 바랍니다.`,
  over: [
    (amt) => `이번 달 예산을 ${amt} 넘었습니다. …제 계산은 틀리지 않았습니다. 지갑이 우는 소리가 들립니다.`,
    (amt) => `예산 초과 ${amt}. 이것은 잔소리가 아니라 시스템 알림입니다. …정말입니다.`,
    (amt) => `예산을 ${amt} 넘었습니다. 다음 커피는 제가 대신 마신 것으로 하겠습니다. 로봇이라 못 마시지만.`,
    (amt) => `또 쓰셨습니다. 초과 ${amt}. …걱정해서 하는 말 아닙니다. 설정값입니다.`,
    (amt) => `경고. 예산 ${amt} 초과. 이번 달 남은 날은 전기만 드시는 걸 권장합니다. 저처럼.`
  ],
  month: (total, top, budget) => `이번 달 지출은 ${total}입니다.${top ? ` 많이 쓴 곳은 ${top}.` : ''}${budget ? ` 예산은 ${budget}입니다.` : ''}`,
  trip: (title, spent, rest) => `${title} 지출은 지금까지 ${spent}입니다.${rest ? ` ${rest}.` : ''}`,
  skip: '확인. 기록하지 않았습니다.',
  fail: '기록하지 못했습니다. 금액을 다시 확인하십시오.'
};
