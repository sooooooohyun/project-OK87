// 대화 퀴즈 (서비스 워커). 카드나 버튼 없이, 채팅으로 "퀴즈 내줘"라고 했을 때만 시작한다.
// 'quiz' = { title, items: [{ q, choices: [4개], answer: 번호, why }], idx, score }
import { loadVocab } from '../vocab/store.js';
import { WORD_BANK } from '../vocab/words.js';

const shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

function ask(quiz) {
  const it = quiz.items[quiz.idx];
  return {
    reply: `${quiz.title} ${quiz.idx + 1}/${quiz.items.length}\n${it.q}`,
    choices: [...it.choices.map((c, i) => ({ label: `${'①②③④'[i]} ${c}`, action: `quiz:ans:${i}` })), { label: '그만', action: 'quiz:stop' }]
  };
}

export async function startQuiz(title, items) {
  const clean = (items || []).filter((x) => x?.q && Array.isArray(x.choices) && x.choices.length >= 2).slice(0, 10);
  if (!clean.length) return { reply: '문제를 만들지 못했어요. 다시 해 볼까요?' };
  const quiz = { title, items: clean, idx: 0, score: 0 };
  await chrome.storage.local.set({ quiz });
  return ask(quiz);
}

// 단어 퀴즈: 내 단어장(없으면 추천 단어)에서 뜻 고르기 5문제 (AI 안 씀)
export async function vocabQuiz() {
  const mine = (await loadVocab()).filter((x) => x.ko);
  const pool = mine.length >= 4 ? mine : WORD_BANK;
  const picks = shuffle(pool).slice(0, 5);
  const items = picks.map((x) => {
    const wrong = shuffle(WORD_BANK.filter((y) => y.w !== x.w.toLowerCase() && y.ko !== x.ko)).slice(0, 3).map((y) => y.ko);
    const choices = shuffle([x.ko, ...wrong]);
    return { q: `"${x.w}"의 뜻은?`, choices, answer: choices.indexOf(x.ko), why: x.ex ? `${x.ex}\n(${x.exKo || ''})` : '' };
  });
  return startQuiz(mine.length >= 4 ? '내 단어 퀴즈' : '단어 퀴즈', items);
}

export async function answerQuiz(i) {
  const { quiz } = await chrome.storage.local.get('quiz');
  if (!quiz) return { reply: '진행 중인 퀴즈가 없어요. "퀴즈 내줘"라고 말해 보세요.' };
  const it = quiz.items[quiz.idx];
  const ok = Number(i) === it.answer;
  if (ok) quiz.score++;
  const mark = ok ? '정답!' : `땡! 정답은 ${'①②③④'[it.answer]} ${it.choices[it.answer]}`;
  const why = it.why ? `\n${it.why}` : '';
  quiz.idx++;
  if (quiz.idx >= quiz.items.length) {
    await chrome.storage.local.set({ quiz: null });
    const n = quiz.items.length;
    const cheer = quiz.score === n ? '만점이에요!' : quiz.score >= n / 2 ? '잘했어요!' : '틀린 건 오답노트에 적어 둘까요?';
    return { reply: `${mark}${why}\n\n끝! ${n}문제 중 ${quiz.score}개 맞혔어요. ${cheer}` };
  }
  await chrome.storage.local.set({ quiz });
  const next = ask(quiz);
  return { reply: `${mark}${why}\n\n${next.reply}`, choices: next.choices };
}

export async function stopQuiz() {
  const { quiz } = await chrome.storage.local.get('quiz');
  await chrome.storage.local.set({ quiz: null });
  return { reply: quiz ? `퀴즈 그만! ${quiz.idx}문제 중 ${quiz.score}개 맞혔어요.` : '진행 중인 퀴즈가 없어요.' };
}
