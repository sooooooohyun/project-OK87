// 기능 나누기 (한 곳에서 관리)
// ① BOARD_GROUPS: 패널 맨 위 기능 판에 아이콘으로 늘 보이는 것 = 바로바로 자주 쓰는 기능.
// ② ASSISTANT_ONLY: 판에는 안 보이고, 비서(대화·/ 명령어·페이지 동그라미 버튼)로 꺼내 쓰는 가끔 쓰는 기능.
//    기능 자체는 그대로 있고, 판 위 검색(아래로 끌기)·/열기·대화로는 언제든 열 수 있다.
//    비서(AI)는 이 목록을 알고 있다가, 필요해 보일 때만 한 번 짧게 추천한다.
// 새 기능을 만들면 둘 중 한 곳에 꼭 넣는다. (어디에도 없으면 판에도 안 뜨고 비서도 모른다)

export const BOARD_GROUPS = [
  { name: '계획', ids: ['todo', 'habits', 'schedule', 'dday', 'ledger'] },
  { name: '공부', ids: ['vocab', 'calc', 'dictionary', 'studylog', 'mindmap'] },
  { name: '도구', ids: ['color', 'summary', 'memo', 'timer', 'volume', 'weather'] }
];

// id: 기능(카드) 이름. card: false 면 카드 없이 동작만 하는 기능.
// how: 부르는 방법 (비서가 안내할 때 그대로 쓴다). when: 이럴 때 추천.
export const ASSISTANT_ONLY = [
  { id: 'report', name: '오늘의 리포트', how: '/리포트, 요즘 사용 패턴은 /패턴', when: '하루를 돌아보거나 오늘 얼마나 했는지 궁금해할 때, 저녁에 마무리할 때, 내가 보통 언제 공부하는지 궁금해할 때' },
  { id: 'reader', name: '읽기 모드', card: false, how: '/읽기모드', when: '긴 글·기사를 광고 없이 본문만 편하게 읽고 싶어할 때' },
  { id: 'dragfree', name: '드래그 프리', card: false, how: '페이지 동그라미 버튼의 자물쇠 또는 /드래그프리 (끄기는 /드래그프리 끄기)', when: '블로그·사이트에서 글이 안 긁히거나 복사·우클릭이 막혀 있다고 할 때' },
  { id: 'highlights', name: '형광펜', how: '페이지에서 글을 고르고 동그라미 버튼의 형광펜, 모으기는 /형광펜', when: '글을 공부하거나 중요한 문장을 표시해 두고 싶어할 때 (다시 와도 남고 메모로 모을 수 있음)' },
  { id: 'clipboard', name: '클립보드 기록', how: '/클립보드', when: '아까 복사한 글을 다시 찾을 때' },
  { id: 'packing', name: '준비물 체크', how: '/준비물', when: '여행·시험·면접·외출 준비를 말할 때' },
  { id: 'limiter', name: '사이트 시간 제한', how: '"유튜브 30분만"처럼 말하기 또는 /시간제한', when: '특정 사이트를 너무 오래 본다고 할 때' },
  { id: 'tabs', name: '탭 정리', how: '/탭정리', when: '탭이 너무 많다고 할 때' },
  { id: 'bookmarks', name: '북마크 정리', how: '/북마크', when: '북마크가 지저분하다고 할 때' },
  { id: 'sessions', name: '세션 저장', how: '/세션', when: '열린 탭을 묶어 두고 나중에 다시 열고 싶어할 때' },
  { id: 'readlater', name: '나중에 읽기', how: '/나중에', when: '지금 못 읽는 글을 남겨 두고 싶어할 때' },
  { id: 'downloads', name: '다운로드 정리', how: '/다운로드', when: '다운로드 폴더가 꽉 찼다고 할 때' },
  { id: 'exchange', name: '환율', how: '"100달러 얼마야" 또는 /환율', when: '외화 금액을 말할 때' },
  { id: 'wrongnote', name: '오답노트', how: '/오답노트', when: '틀린 문제를 정리하고 싶어할 때' },
  { id: 'charcount', name: '글자 수', how: '/글자수', when: '자소서·과제 글자 수를 물을 때' },
  { id: 'cite', name: '출처 만들기', how: '/출처', when: '과제에 참고문헌·출처가 필요할 때' },
  { id: 'mail', name: '메일 묶음·정리', how: '/메일 (정리는 /메일정리)', when: '학교·교수님·회사에 메일을 보내거나, Gmail 받은편지함이 지저분하다고 할 때' },
  { id: 'writing', name: '긴 글쓰기', card: false, how: '/긴글 제목 또는 메모 카드의 "긴 글" (글 화면을 연 채로 "이거 보완해 줘"라고 하면 고쳐 줌)', when: '보고서·자소서·과제·감상문처럼 긴 글을 쓰거나 Word·PDF·노션으로 내보내고 싶어할 때' },
  { id: 'readaloud', name: '읽어 주기', card: false, how: '/읽어줘, 글을 고르고 우클릭 "Ok87로 소리 내어 읽기", 페이지 동그라미 버튼의 스피커 (멈추기는 /읽어줘 그만)', when: '긴 글을 눈 대신 귀로 듣고 싶어할 때, 눈이 피곤하다고 할 때, 영어 문장 발음을 듣고 싶어할 때' },
  { id: 'tarot', name: '타로', how: '/타로 (질문을 붙이면 세 장: /타로 이번 시험 어때)', when: '심심하거나 오늘 운세·고민을 가볍게 물어볼 때 (재미용, 결정은 본인이)' },
  { id: 'siteopen', name: '정한 시각에 사이트 열기', card: false, how: '"내일 3시 티켓팅 10분 전에 티켓링크 켜 줘"처럼 말하기 (목록 "사이트 예약 뭐 있어", 취소 "티켓링크 예약 취소", 사이트 등록 "티켓베이는 ticketbay.co.kr 이야")', when: '티켓팅·예매·수강신청·한정판 판매처럼 정한 시각에 사이트에 들어가야 한다고 할 때' },
  { id: 'song', name: '가사로 노래 찾기', card: false, how: '"다시 런런런 이 노래 뭐더라"처럼 묻기 또는 /노래찾기 가사', when: '가사 일부만 기억나고 노래 제목·가수가 궁금할 때' },
  { id: 'units', name: '단위 변환', how: '"5마일 몇 km"처럼 말하기 또는 /단위', when: '단위를 바꿔야 할 때' }
];

// 비서가 알고 있는 숨은 기능 → AI 시스템 프롬프트에 넣을 짧은 안내
export function assistantGuide() {
  return ASSISTANT_ONLY.map((f) => `- ${f.name}${f.card === false ? '' : `(${f.id})`}: ${f.when}. 부르는 법: ${f.how}`).join('\n');
}
