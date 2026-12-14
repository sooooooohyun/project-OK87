// 긴 글 화면 ↔ 서비스 워커 ↔ 패널 비서 잇기.
//  - 글 화면의 AI 보완·맞춤법 요청(WRITER_AI / WRITER_BAREUN)을 처리한다.
//  - 패널 대화에서 "이거 보완해 줘"라고 하면, 지금 보고 있는 탭이 긴 글 화면일 때 그 탭에 고치기를 맡긴다.
//    (글 화면이 글을 모아 AI에 보내고, 바뀐 곳을 오른쪽에 띄운다. 적용은 사용자가 고른다)
import { getSettings } from '../config/settings.js';
import { reviseWriting, bareunCheck } from './writing-ai.js';
import { writingIdFromUrl, createWriting, openWriting } from '../modules/writing/store.js';
import { startPomodoro, stopPomodoro } from '../modules/pomodoro/service.js';
import { startTimer, stopTimer } from '../modules/timer/service.js';
import { activeTab, esc } from '../modules/ui.js';

const ASK = /(보완|고쳐|고치|다듬|수정|첨삭|교정|퇴고|매끄럽|자연스럽|어색|맞춤법|띄어쓰기|오타|문법|줄여|늘려|간결|격식|바꿔|바꾸|피드백|검토|봐\s*줘|살펴|개선|polish|revise|proofread)/i;
const SPELL = /(맞춤법|띄어쓰기|오타|문법\s*(만|검사)|proofread)/i;

export async function writerAction(msg) {
  if (msg.type === 'WRITER_BAREUN') {
    const { bareunKey = '' } = await chrome.storage.local.get('bareunKey');
    return bareunCheck(bareunKey, msg.blocks);
  }
  const settings = await getSettings();
  return reviseWriting(settings.apiKey, { blocks: msg.blocks, instruction: msg.instruction, mode: msg.mode === 'spell' ? 'spell' : 'revise' });
}

const said = (reply) => ({ ok: true, local: true, data: { intent: 'chat', reply, todos: [], schedules: [], limits: [], actions: [] } });

// 긴 글 탭을 보고 있고 고쳐 달라는 말이면 처리, 아니면 null (평소 대화로)
export async function writerChat(text) {
  const t = String(text || '').trim();
  if (!t || t.startsWith('/') || !ASK.test(t)) return null;
  const tab = await activeTab();
  if (!tab?.id || writingIdFromUrl(tab.url) == null) return null;
  const settings = await getSettings();
  if (!settings.apiKey) return said('글 보완은 Gemini 키를 넣으면 쓸 수 있어요. 맞춤법은 글 화면의 맞춤법 메뉴에서 크롬 기본 검사를 켜 보세요.');
  const mode = SPELL.test(t) && !/보완|다듬|자연스럽|매끄럽/.test(t) ? 'spell' : 'revise';
  let res = null;
  try {
    res = await chrome.runtime.sendMessage({ type: 'WRITER_REVISE_REQ', tabId: tab.id, instruction: t.slice(0, 300), mode });
  } catch { res = null; }
  if (!res) return said('글 화면이 대답하지 않아요. 그 탭을 새로고침(F5)한 뒤 다시 말해 주세요.');
  if (!res.ok) return said(res.reason || '글을 고치지 못했어요.');
  if (!res.count) return said(mode === 'spell' ? '틀린 곳을 찾지 못했어요. 깔끔해요!' : '고칠 곳을 찾지 못했어요. "더 짧게"처럼 원하는 방향을 말해 주세요.');
  const lead = res.summary ? `${res.summary} ` : '';
  return said(`${lead}글 화면 오른쪽에 바뀐 곳 ${res.count}곳을 띄웠어요. 하나씩 적용하거나 전부 적용할 수 있어요.${res.cut ? ' 글이 길어서 앞부분만 봤어요.' : ''}`);
}

// /긴글 명령어의 동작 (local-intents 는 말만 정하고 여기서 실행)
export async function writerLocal(local) {
  const act = local.actions.find((a) => a.startsWith('writing:'));
  if (!act) return;
  if (act === 'writing:list') { await chrome.storage.local.set({ memoTab: 'long' }); return; }
  if (act.startsWith('writing:table:')) {
    let data;
    try { data = JSON.parse(decodeURIComponent(act.slice('writing:table:'.length))); }
    catch (err) {
      console.warn('[Ok87] 긴 글 표 요청을 읽지 못했습니다:', err);
      local.reply = '표를 넣은 긴 글을 만들지 못했습니다.';
      return;
    }
    const rows = Number(data?.rows), cols = Number(data?.cols);
    const values = Array.isArray(data?.values) ? data.values : [];
    if (!Number.isInteger(rows) || !Number.isInteger(cols) || rows < 1 || cols < 1 || rows > 16 || cols > 16
      || values.length > 16 || values.some((x) => typeof x !== 'string' || x.length > 80)) {
      console.warn('[Ok87] 긴 글 표 요청의 크기나 셀 값이 범위를 벗어났습니다.');
      local.reply = '표 크기나 내용이 너무 큽니다. 1~16칸씩 말씀해 주세요.';
      return;
    }
    const html = `<table><tbody>${Array.from({ length: rows }, (_, r) => `<tr>${Array.from({ length: cols }, (_, c) => {
      const value = values[r * cols + c] || '';
      const heading = data.orientation === 'vertical' ? c === 0 : r === 0;
      const tag = heading ? 'th' : 'td';
      return `<${tag}>${value ? esc(value) : '<br>'}</${tag}>`;
    }).join('')}</tr>`).join('')}</tbody></table><p><br></p>`;
    const doc = await createWriting(String(data.title || '').slice(0, 120), html);
    if (doc) {
      await openWriting(doc.id);
      local.reply = `표를 넣은 긴 글 "${doc.title || '제목 없음'}"을 새 탭에 열었습니다.`;
    } else local.reply = '긴 글을 더 만들 수 없습니다. 안 쓰는 글을 지워 주세요.';
    return;
  }
  if (act.startsWith('writing:new:')) {
    const d = await createWriting(act.slice(12));
    if (d) { await openWriting(d.id); local.reply = `"${d.title || '새 글'}"을(를) 새 탭에 열었어요.`; } else local.reply = '긴 글을 더 만들 수 없어요. 안 쓰는 글을 지워 주세요.';
  }
}

// 긴 글 화면의 집중 모드: 포모도로 또는 타이머로 시간을 재고, 고르면 다른 웹페이지도 막는다.
// 'strictFocus' = { kind: 'pomodoro' | 'timer', until, task, allow: [사이트] }  → content/overlay.js 가 보고 덮는다.
// (포모도로·타이머를 다른 곳에서 멈추면 overlay 가 같이 풀어 준다)
export async function writerFocus(msg) {
  const kind = msg.kind === 'timer' ? 'timer' : 'pomodoro';
  if (msg.action === 'stop') {
    if (kind === 'timer') await stopTimer(); else await stopPomodoro();
    await chrome.storage.local.set({ strictFocus: null });
    return { ok: true };
  }
  const minutes = Math.min(180, Math.max(1, Math.round(Number(msg.minutes) || 25)));
  const task = String(msg.task || '긴 글 쓰기').slice(0, 60);
  let until;
  if (kind === 'timer') { const sec = await startTimer(minutes * 60, task); until = Date.now() + sec * 1000; }
  else { await startPomodoro(task, minutes); until = Date.now() + minutes * 60000; }
  await chrome.storage.local.set({ strictFocus: msg.block ? { kind, until, task, allow: [] } : null, focusPause: null });
  return { ok: true };
}
