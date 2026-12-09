// 가계부 동작 (대화·선택 버튼 둘 다 여기로). 돌려줌: { reply, choices?, open? }
// ledger:ask:금액|내용  → "가계부에 기억할까요, 메모로 기억할까요?"
// ledger:add:금액|내용  → 가계부에 기록 (+ 예산 잔소리)
// ledger:memo:내용      → 메모로 기억
// ledger:no             → 아무것도 안 함
import { addEntry, loadLedger, loadLedgerSettings, monthSummary, thisMonth, won, tripOn, tripSpent } from '../modules/ledger/store.js';
import { addMemo } from '../modules/memo/store.js';
import { formatKo } from '../modules/date-utils.js';
import { LEDGER_LINES } from '../config/fallback-lines.js';

const pick = (a) => a[Math.floor(Math.random() * a.length)];

function splitArg(s) {
  const i = s.indexOf('|');
  return { amount: Number(s.slice(0, i)), text: s.slice(i + 1) };
}

// 기록한 뒤 한마디 (합계 + 예산 상태)
async function afterAdd(entry) {
  const { budget, trips = {} } = await loadLedgerSettings();
  const list = await loadLedger();
  const { total } = monthSummary(list, thisMonth());
  let reply = LEDGER_LINES.saved(entry.text, won(entry.amount), entry.cat, won(total));
  if (budget > 0) {
    const over = total - budget;
    const before = total - entry.amount;
    if (over > 0) reply += '\n' + pick(LEDGER_LINES.over)(won(over));
    else if (total >= budget * 0.8 && before < budget * 0.8) reply += '\n' + LEDGER_LINES.warn(Math.round((total / budget) * 100), won(budget - total));
    else reply += '\n' + LEDGER_LINES.left(won(budget - total));
  }
  // 여행 중이면 여행 지출도 (일정 연동)
  const trip = await tripOn(entry.date);
  if (trip) {
    const spent = tripSpent(list, trip);
    const tb = trips[trip.id] || 0;
    reply += '\n' + LEDGER_LINES.trip(trip.title, won(spent), tb ? (spent > tb ? `예산 ${won(spent - tb)} 초과` : `예산까지 ${won(tb - spent)}`) : '');
  }
  return reply;
}

export async function ledgerAction(action) {
  if (action === 'ledger:no') return { reply: LEDGER_LINES.skip };
  if (action.startsWith('ledger:ask:')) {
    const { amount, text } = splitArg(action.slice(11));
    return {
      reply: LEDGER_LINES.ask(text, won(amount)),
      choices: [
        { label: '가계부', action: `ledger:add:${amount}|${text}` },
        { label: '메모', action: `ledger:memo:${text} ${won(amount)}` },
        { label: '괜찮아', action: 'ledger:no' }
      ]
    };
  }
  // 섞인 말에서 지출이 여러 개: "점심 8천원 커피 4500 택시 12000" → 한 번에 묻기
  if (action.startsWith('ledger:askmany:')) {
    const items = action.slice(15).split(';;').map(splitArg).filter((x) => x.amount > 0 && x.text).slice(0, 8);
    if (!items.length) return { reply: '' };
    const list = items.map((x) => `${x.text} ${won(x.amount)}`).join(', ');
    return {
      reply: `${list}. 가계부에 모두 기록하시겠습니까?`,
      choices: [
        { label: `가계부에 ${items.length}개 기록`, action: `ledger:addmany:${items.map((x) => `${x.amount}|${x.text}`).join(';;')}` },
        { label: '메모', action: `ledger:memo:${list}` },
        { label: '괜찮아', action: 'ledger:no' }
      ]
    };
  }
  if (action.startsWith('ledger:addmany:')) {
    const items = action.slice(15).split(';;').map(splitArg).filter((x) => x.amount > 0 && x.text).slice(0, 8);
    let last = null;
    for (const x of items) last = (await addEntry({ text: x.text, amount: x.amount })) || last;
    if (!last) return { reply: LEDGER_LINES.fail };
    const { total } = monthSummary(await loadLedger(), thisMonth());
    return { reply: `${items.length}개 기록했습니다. 이번 달 합계 ${won(total)}.`, open: 'ledger' };
  }
  if (action.startsWith('ledger:add:')) {
    const { amount, text } = splitArg(action.slice(11));
    const e = await addEntry({ text, amount });
    if (!e) return { reply: LEDGER_LINES.fail };
    return { reply: await afterAdd(e), open: 'ledger' };
  }
  if (action.startsWith('ledger:memo:')) {
    const m = await addMemo({ text: action.slice(12) });
    return { reply: m ? '메모에 기록했습니다.' : LEDGER_LINES.fail };
  }
  // ledger:range:시작|끝|낱말  → "어제 얼마 썼지", "지난주 카페 얼마 썼어"
  if (action.startsWith('ledger:range:')) {
    const [from, to, kw = ''] = action.slice(13).split('|');
    const k = kw.replace(/\s+/g, '');
    const list = (await loadLedger()).filter((e) => e.date >= from && e.date <= to &&
      (!k || String(e.text || '').replace(/\s+/g, '').includes(k) || e.cat === k || (k === '밥' && e.cat === '식비') || (k === '커피' && e.cat === '카페')));
    const total = list.reduce((n, e) => n + e.amount, 0);
    const span = from === to ? formatKo(from) : `${formatKo(from)}~${formatKo(to)}`;
    const what = kw ? ` ${kw}` : '';
    if (!list.length) return { reply: `${span}${what} 기록된 지출이 없습니다.`, open: 'ledger' };
    const top = list.slice(-5).map((e) => `· ${e.text} ${won(e.amount)}`).join('\n');
    return { reply: `${span}${what} 지출은 ${won(total)}입니다 (${list.length}건).\n${top}`, open: 'ledger' };
  }
  if (action === 'ledger:month') {
    const { budget } = await loadLedgerSettings();
    const { total, byCat } = monthSummary(await loadLedger(), thisMonth());
    return { reply: LEDGER_LINES.month(won(total), byCat.slice(0, 3).map(([c, v]) => `${c} ${won(v)}`).join(', '), budget ? won(budget) : ''), open: 'ledger' };
  }
  return { reply: '' };
}
