// 공부 기능의 동작 (채팅·선택 버튼 둘 다 여기로). 돌려줌: { reply, choices? }
import { getSettings } from '../config/settings.js';
import { makeQuiz } from './ai.js';
import { vocabQuiz, startQuiz, answerQuiz, stopQuiz } from '../modules/quiz/service.js';
import { addWord, dailyWords, findInBank, dueWords } from '../modules/vocab/store.js';
import { translate } from '../modules/dictionary/service.js';
import { loadMemos } from '../modules/memo/store.js';
import { addDday, loadDdays, ddayLabel } from '../modules/dday/store.js';
import { todayStr, daysBetween, formatKo } from '../modules/date-utils.js';

const fmtMin = (m) => (m >= 60 ? `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''}` : `${m}분`);

// 뜻이 비어 있으면 내장 목록 → 번역으로 채워서 저장
export async function saveVocab(w, ko = '') {
  const word = String(w || '').trim();
  if (!/^[a-zA-Z][a-zA-Z' -]{0,40}$/.test(word)) return { reply: '영어 단어만 단어장에 넣을 수 있어요.' };
  let meaning = String(ko || '').trim() || findInBank(word)?.ko || '';
  if (!meaning) {
    const r = await translate(word, 'en', 'ko').catch(() => null);
    if (r?.ok && r.text.toLowerCase() !== word.toLowerCase()) meaning = r.text;
  }
  const res = await addWord({ w: word, ko: meaning });
  if (res === 'exists') return { reply: `"${word}"는 이미 단어장에 있어요.` };
  if (res !== 'added') return { reply: '단어장에 넣지 못했어요.' };
  return { reply: `"${word}"${meaning ? ` (${meaning})` : ''} 단어장에 넣었어요! 내일 복습에 나와요.` };
}

async function quizFrom(kind) {
  if (kind === 'vocab') return vocabQuiz();
  const settings = await getSettings();
  let title = '';
  let text = '';
  if (kind === 'page') {
    if (!settings.consent?.pageText) return { reply: '페이지 퀴즈는 페이지 글을 AI로 보내야 해서, 먼저 요약 버튼에서 한 번 동의해 주세요.' };
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tab?.id || !/^https?:/.test(tab.url || '')) return { reply: '이 페이지는 읽을 수 없어요. 일반 웹페이지에서 해 주세요.' };
    try {
      text = (await chrome.tabs.sendMessage(tab.id, { type: 'GET_PAGE_TEXT' }))?.text || '';
    } catch {
      return { reply: '페이지를 새로고침(F5)한 뒤 다시 해 주세요.' };
    }
    title = tab.title || '';
  } else if (kind === 'memo') {
    const memos = await loadMemos();
    if (!memos.length) return { reply: '메모가 아직 없어요. 공부한 내용을 메모해 두면 퀴즈로 내 줄게요!' };
    title = '내 메모';
    text = memos.filter((m) => m.text).slice(0, 30).map((m) => `- ${m.text}`).join('\n');
  } else if (kind === 'wrong') {
    const { wrongNotes = [] } = await chrome.storage.local.get('wrongNotes');
    if (!wrongNotes.length) return { reply: '오답노트가 비어 있어요.' };
    title = '오답노트 (비슷한 문제로)';
    text = wrongNotes.slice(0, 20).map((x) => `[${x.subject || '과목'}] 문제: ${x.q} / 정답: ${x.a} / 틀린 이유: ${x.why}`).join('\n');
  }
  if (text.trim().length < 50) return { reply: '퀴즈를 낼 만큼 내용이 많지 않아요.' };
  const area = chrome.storage.session || chrome.storage.local;
  await area.set({ aiThinking: Date.now() }).catch(() => {});
  const r = await makeQuiz(settings.apiKey, { title, text }).finally(() => area.remove('aiThinking').catch(() => {}));
  if (!r.ok) return { reply: r.reason };
  return startQuiz(kind === 'page' ? '페이지 퀴즈' : kind === 'memo' ? '메모 퀴즈' : '오답 퀴즈', r.items);
}

// action 하나 처리. 모르는 action이면 null
export async function studyAction(action) {
  if (action.startsWith('quiz:ans:')) return answerQuiz(action.slice(9));
  if (action === 'quiz:stop') return stopQuiz();
  if (action.startsWith('quiz:')) return quizFrom(action.slice(5));
  if (action === 'vocab:today') {
    const words = await dailyWords();
    const due = (await dueWords()).length;
    return {
      reply: `오늘의 단어예요!\n${words.map((x) => `· ${x.w} — ${x.ko}`).join('\n')}\n카드에서를 누르면 단어장에 저장돼요.${due ? `\n복습할 단어도 ${due}개 있어요.` : ''}`,
      open: 'vocab'
    };
  }
  if (action === 'vocab:review') {
    await chrome.storage.local.set({ vocabTab: 'review' });
    return { reply: '복습 탭을 열었어요. 뜻을 떠올려 보고 눌러 확인해요!', open: 'vocab' };
  }
  if (action.startsWith('vocab:add:')) {
    const [w, ko] = action.slice(10).split('|');
    return saveVocab(w, ko);
  }
  if (action.startsWith('dday:add:')) {
    const [date, title] = action.slice(9).split('|');
    await addDday(title, date);
    return { reply: null };
  }
  if (action === 'dday:list') {
    const today = todayStr();
    const list = (await loadDdays()).filter((x) => x.date >= today);
    return { reply: list.length ? `D-day\n${list.map((x) => `· ${ddayLabel(daysBetween(today, x.date))} ${x.title} (${formatKo(x.date)})`).join('\n')}` : 'D-day가 없어요. "기말고사 12월 16일 디데이"처럼 말해 주세요.' };
  }
  if (action === 'study:report') {
    const { studyLog = {} } = await chrome.storage.local.get('studyLog');
    const today = todayStr();
    const t = studyLog[today];
    const week = Object.entries(studyLog).filter(([d]) => daysBetween(d, today) < 7).reduce((n, [, v]) => n + (v.min || 0), 0);
    return { reply: t?.min ? `오늘 ${fmtMin(t.min)} 집중했어요 (${t.count}번). 이번 7일은 ${fmtMin(week)}!` : `오늘은 아직 집중 기록이 없어요.${week ? ` 이번 7일은 ${fmtMin(week)} 했어요.` : ''} "25분 수학 집중"으로 시작해 볼까요?` };
  }
  return null;
}
