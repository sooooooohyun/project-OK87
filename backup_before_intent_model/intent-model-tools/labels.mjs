// 규칙 결과 → 분류 라벨 (extension의 intent-model.js 와 같은 표)
export const LABELS = ['plan_add','plan_query','todo_edit','memo','timer','focus','focus_block','limiter','site_open','site_open_later','tab_recent','tabs_manage','bulk_off','download','weather','watch','repeat_alarm','ledger','exchange','calc','units','dictionary','study','dates','volume','display','page_tools','summary','fav','chat'];
const ACT = [
  [/^tablog:/, 'tab_recent'], [/^(active|recent):/, 'bulk_off'], [/^siteopen:/, 'site_open_later'], [/^web:open/, 'site_open'],
  [/^(ndate|dday|holiday):/, 'dates'], [/^(ytgate|focusplan|focus:allow)/, 'focus_block'], [/^limit:/, 'limiter'],
  [/^(watch):/, 'watch'], [/^repalarm:/, 'repeat_alarm'], [/^(todo:done|todo:del)/, 'todo_edit'], [/^(memo|writing):/, 'memo'],
  [/^(timer|ask:timer)/, 'timer'], [/^(pomodoro|ask:pomo)/, 'focus'], [/^(dl):/, 'download'], [/^ledger/, 'ledger'],
  [/^(vol):/, 'volume'], [/^(theme|reader|dragfree|set:shimeji|blue|pagedark)/, 'display'], [/^(tts|pen|hl|color|tarot|report|pattern|table|pet|readlater|mindmap|mail)/, 'page_tools'],
  [/^set:fav/, 'fav'], [/^(vocab|quiz|study)/, 'study'], [/^ask:set/, 'timer']
];
const INT = { todo: 'plan_add', schedule: 'plan_add', memo: 'memo', timer: 'timer', pomodoro: 'focus', weather: 'weather', limiter: 'limiter',
  tabs: 'tabs_manage', bookmarks: 'tabs_manage', sessions: 'tabs_manage', downloads: 'download', exchange: 'exchange', dictionary: 'dictionary',
  calc: 'calc', units: 'units', dday: 'dates', vocab: 'study', quiz: 'study', wrongnote: 'study', studylog: 'study', charcount: 'study', cite: 'study',
  habits: 'plan_add', packing: 'page_tools', ledger: 'ledger', highlights: 'page_tools', clipboard: 'page_tools', report: 'page_tools',
  mindmap: 'page_tools', mail: 'page_tools', tarot: 'page_tools', readlater: 'page_tools', color: 'page_tools', volume: 'volume' };
export function labelOf(r) {
  if (!r) return null;
  if (r.panel === 'summarize') return 'summary';
  if (r.limits?.length) return 'limiter';
  if (r.intent === 'schedule' && /남았습니다|연휴|공휴일|휴일/.test(r.reply || '')) return 'dates';
  if (r.intent === 'chat' && /퀴즈/.test(r.reply || '')) return 'study';
  for (const a of r.actions || []) { if (a === 'ask:clear') continue; for (const [re, l] of ACT) if (re.test(a)) return l; }
  if (r.todos?.length || r.schedules?.length || r.limits?.length) return r.limits?.length ? 'limiter' : 'plan_add';
  if ((r.intent === 'todo' || r.intent === 'schedule') && /(남은 할 일|일정입니다|일정과 할 일|없습니다)/.test(r.reply || '')) return 'plan_query';
  if (r.intent === 'chat' && r.parts) return 'chat';
  return INT[r.intent] || 'chat';
}
