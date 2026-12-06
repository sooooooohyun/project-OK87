// 환율 환산 (Frankfurter). 계산은 서비스 워커의 코드가 한다.
import { section, button, note } from '../ui.js';

const state = { open: false };
let box = null;
const CODES = ['USD', 'JPY', 'EUR', 'CNY', 'GBP', 'KRW'];

function render() {
  if (!box?.isConnected) return; // 카드가 닫혀 있으면 다시 그리지 않음
  const details = section(box, '환율', state);
  const row = document.createElement('div');
  row.className = 'sch-line';
  const amount = Object.assign(document.createElement('input'), { type: 'number', value: '1', className: 'lim-min', min: '0' });
  const from = document.createElement('select');
  const to = document.createElement('select');
  for (const c of CODES) { from.append(new Option(c, c)); to.append(new Option(c, c)); }
  from.value = 'USD';
  to.value = 'KRW';
  const out = note();
  const run = async () => {
    out.textContent = '계산 중...';
    const r = await chrome.runtime.sendMessage({ type: 'EXCHANGE', amount: Number(amount.value), from: from.value, to: to.value }).catch(() => null);
    out.textContent = r?.ok
      ? `${r.amount.toLocaleString('ko-KR')} ${r.from} = ${r.value.toLocaleString('ko-KR', { maximumFractionDigits: 2 })} ${r.to} (${r.date} 기준${r.stale ? ', 오프라인이라 옛 값' : ''})`
      : `${r?.reason || '실패했어요.'}`;
  };
  row.append(amount, from, document.createTextNode('→'), to, button('환산', run));
  details.append(row, out);
}

export default {
  id: 'exchange',
  name: '환율',
  icon: '💱',
  enabled: true,
  alwaysVisible: false,
  panelView(container) { box = container; state.open = true; render(); },
  handlers: {}
};
