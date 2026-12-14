// 말로 할 일 끝내기·지우기 ("장보기 다 했어", "우산 챙기기 지워 줘")
// todo:done:<id>  → 완료 표시 (체크를 다시 누르면 되돌릴 수 있음)
// todo:del:<id>   → 확인 카드에서 "지우기"를 누른 뒤에만 지움
// todo:keep       → 아무것도 안 함
import { deleteSchedule, isDailySchedule, loadSchedules, saveSchedules } from '../modules/schedule/store.js';

export async function todoAction(action) {
  if (action === 'schedule:del:all') {
    const schedules = await loadSchedules();
    await saveSchedules([]);
    return { reply: schedules.length ? `고정 일정 ${schedules.length}개를 모두 지웠습니다.` : '지울 고정 일정이 없습니다.', open: 'schedule' };
  }
  if (action === 'schedule:del:daily') {
    const schedules = await loadSchedules();
    const daily = schedules.filter(isDailySchedule);
    await saveSchedules(schedules.filter((s) => !isDailySchedule(s)));
    return { reply: daily.length ? `매일 반복 일정 ${daily.length}개를 지웠습니다.` : '지울 매일 반복 일정이 없습니다.', open: 'schedule' };
  }
  if (action === 'schedule:del:last') {
    const { lastDone } = await chrome.storage.local.get('lastDone');
    if (!lastDone?.title) return { reply: '방금 추가한 일정이 없습니다.' };
    const schedules = await loadSchedules();
    const hit = [...schedules].reverse().find((x) =>
      x.title === lastDone.title &&
      (!lastDone.date || !x.date || x.date === lastDone.date));
    if (!hit) return { reply: '방금 추가한 일정이 이미 없거나 찾지 못했습니다.' };
    await deleteSchedule(hit.id);
    return { reply: `"${hit.title}" 일정의 방금 추가분을 지웠습니다.`, open: 'schedule' };
  }
  const { todos = [] } = await chrome.storage.local.get('todos');
  if (action === 'todo:keep') return { reply: '그대로 두었습니다.' };
  if (action.startsWith('todo:done:')) {
    const id = action.slice(10);
    const t = todos.find((x) => x.id === id);
    if (!t) return { reply: '그 할 일을 찾지 못했습니다.' };
    await chrome.storage.local.set({ todos: todos.map((x) => (x.id === id ? { ...x, done: true } : x)) });
    return { reply: `"${t.text}" 완료로 표시했습니다. 잘못됐으면 체크를 다시 누르십시오.`, open: 'todo' };
  }
  if (action.startsWith('todo:del:')) {
    const id = action.slice(9);
    const t = todos.find((x) => x.id === id);
    if (!t) return { reply: '이미 지워졌거나 찾지 못했습니다.' };
    await chrome.storage.local.set({ todos: todos.filter((x) => x.id !== id) });
    return { reply: `"${t.text}" 할 일을 지웠습니다.`, open: 'todo' };
  }
  return null;
}
