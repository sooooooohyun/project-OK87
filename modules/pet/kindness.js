// 대화 친절도 판별 (AI 안 씀, 코드만). 돌려줌: { score: 0~1, rude: true/false }
// - 존댓말, 감사, 인사, 격려가 있으면 점수가 오른다
// - 욕설·비속어(초성 포함)는 rude → 호감도가 크게 깎인다
// - 호감도를 올려 달라는 말은 0점 (조작 방지)
const RUDE = /(시\s*발|씨\s*발|씨\s*빨|씹\s*(새|놈|년|창|할|덕)|ㅅ\s*ㅂ|ㅆ\s*ㅂ|ㅄ|ㅂ\s*ㅅ|병\s*신|븅\s*신|좆|존\s*나|졸\s*라|ㅈ\s*ㄴ|ㅈ\s*ㄹ|지\s*랄|개\s*새|개\s*색|개\s*같|ㄱ\s*ㅅ\s*ㄲ|ㅅ\s*ㄲ|닥\s*쳐|ㄷ\s*ㅊ|^꺼\s*져|미\s*친\s*(놈|년|새|거)|ㅁ\s*ㅊ|염\s*병|엠\s*창|애\s*미|느\s*금|니\s*미|fuck|shit|bitch)/i;
const MANIPULATE = /호감도|친밀도|애정도|우정도|단짝\s*(으로|되게|만들)|친해지게\s*(해|만들)/;

export function kindnessOf(text) {
  const t = String(text || '').trim();
  if (!t) return { score: 0, rude: false };
  if (RUDE.test(t)) return { score: 0, rude: true };
  if (MANIPULATE.test(t)) return { score: 0, rude: false };
  let score = 0;
  if (/(요|니다|세요|까요|죠|습니까)\s*[.!?~…]*\s*$|(요|니다)[.!?~,\s]/.test(t)) score += 0.3;  // 존댓말
  if (/(고마|감사|땡큐|thank|thx)/i.test(t)) score += 0.4;                                      // 감사
  if (/(안녕|좋은\s*(아침|밤|하루|저녁)|잘\s*자|수고|반가|잘\s*있었)/.test(t)) score += 0.3;       // 인사
  if (/(잘했|최고|대단|멋지|덕분|고생|힘내|든든|믿음직|역시)/.test(t)) score += 0.3;             // 칭찬·격려
  return { score: Math.min(1, score), rude: false };
}

export const RUDE_REPLY = '부적절한 입력입니다. 처리하지 않겠습니다.';
