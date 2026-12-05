// 상황별 준비물 템플릿. 목록은 여기서만 고친다. (AI가 목록을 지어내지 않게 코드에 미리 정해 둠)
export const PACKING_TEMPLATES = {
  travel: {
    name: '여행',
    askPlace: true, // 목적지를 물어서 그곳 날씨로 항목을 더한다
    items: ['신분증', '지갑·카드', '휴대폰 충전기', '보조배터리', '갈아입을 옷', '세면도구', '상비약', '숙소·교통 예약 확인']
  },
  exam: {
    name: '시험',
    items: ['수험표', '신분증', '필기구 (검은 펜, 연필, 지우개)', '시계', '물', '시험 범위 요약 노트']
  },
  interview: {
    name: '면접',
    items: ['면접 장소·시간 확인', '이력서 사본', '단정한 옷', '신분증', '예상 질문 다시 보기', '교통편 확인 (30분 일찍)']
  },
  outing: {
    name: '외출',
    items: ['지갑', '휴대폰', '열쇠', '이어폰']
  }
};

// 날씨에 따라 더하는 준비물 (계산은 코드가 함)
export function weatherItems(w) {
  if (!w) return [];
  const items = [];
  if (w.rain !== null && w.rain >= 50) items.push('우산 (강수 확률 ' + w.rain + '%)');
  if (w.min <= 5) items.push('두꺼운 겉옷 (최저 ' + w.min + '°)');
  if (w.max >= 28) items.push('선크림·모자 (최고 ' + w.max + '°)');
  return items;
}
