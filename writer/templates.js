// 긴 글 형식 (빈 글에서 고르거나 / 메뉴의 "글 형식"). 칸만 잡아 주고 내용은 사용자가 채운다.
export const TEMPLATES = [
  { k: 'report', t: '보고서', s: '개요 · 본론 · 결론 · 참고 자료', title: '보고서',
    html: '<p data-callout="1">한 줄 요약: </p><h2>1. 개요</h2><p>목적과 배경을 적어 주세요.</p><h2>2. 본론</h2><h3>2-1. </h3><p><br></p><h3>2-2. </h3><p><br></p><h2>3. 결론</h2><p><br></p><h2>참고 자료</h2><ol><li><br></li></ol>' },
  { k: 'cover', t: '자기소개서', s: '지원 동기 · 경험 · 포부', title: '자기소개서',
    html: '<h2>1. 지원 동기</h2><p><br></p><h2>2. 성장 과정과 강점</h2><p><br></p><h2>3. 가장 큰 도전과 배운 점</h2><p><br></p><h2>4. 입사 후 포부</h2><p><br></p><p data-callout="1">문항마다 글자 수 제한을 확인하세요. 아래 오른쪽에 글자 수가 보여요.</p>' },
  { k: 'review', t: '독서 감상문', s: '책 정보 · 줄거리 · 느낀 점', title: '독서 감상문',
    html: '<table><tbody><tr><th>책 제목</th><td><br></td></tr><tr><th>지은이</th><td><br></td></tr><tr><th>읽은 날</th><td><br></td></tr></tbody></table><h2>줄거리</h2><p><br></p><h2>인상 깊은 장면</h2><blockquote><br></blockquote><h2>느낀 점</h2><p><br></p>' },
  { k: 'minutes', t: '회의록', s: '참석자 · 안건 · 결정 · 할 일', title: '회의록',
    html: '<table><tbody><tr><th>날짜</th><td><br></td></tr><tr><th>참석자</th><td><br></td></tr></tbody></table><h2>안건</h2><ol><li><br></li></ol><h2>논의 내용</h2><p><br></p><h2>결정 사항</h2><ul><li><br></li></ul><h2>할 일</h2><ul data-check="1"><li><br></li></ul>' },
  { k: 'blog', t: '블로그 글', s: '도입 · 소제목 · 마무리', title: '',
    html: '<p>첫 문장으로 궁금하게 만들어 보세요.</p><h2>소제목 1</h2><p><br></p><h2>소제목 2</h2><p><br></p><h2>마치며</h2><p><br></p>' },
  { k: 'study', t: '공부 정리', s: '핵심 개념 · 예시 · 헷갈린 것', title: '공부 정리',
    html: '<p data-callout="1">오늘 배운 것 한 줄: </p><h2>핵심 개념</h2><ul><li><br></li></ul><h2>예시</h2><p><br></p><details open><summary>헷갈린 것</summary><p><br></p></details><h2>다음에 볼 것</h2><ul data-check="1"><li><br></li></ul>' }
];
