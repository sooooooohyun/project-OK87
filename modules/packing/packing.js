// 준비물 체크 (상황 템플릿). 고른 상황의 준비물을 그 날 할 일로 넣는다(🎒 표시).
// 그 날 아침에 Ok87이 "오늘 챙길 준비물이 있어요"라고 알려 준다.
import { PACKING_TEMPLATES, weatherItems } from '../../config/templates.js';
import { todayStr, addDays, validDate, formatKo } from '../date-utils.js';
import { describeWeather } from '../weather/codes.js';

let box = null;
let open = false;
let prefill = { template: 'travel', date: '', place: '' };

function render() {
  if (!box?.isConnected) return; // 카드가 닫혀 있으면 다시 그리지 않음
  box.innerHTML = '';
  const details = document.createElement('details');
  details.open = open;
  details.ontoggle = () => { open = details.open; };
  details.innerHTML = `
    <summary><b>준비물 체크</b></summary>
    <div class="sch-editor">
      <div class="sch-line">
        <select class="pk-template">
          ${Object.entries(PACKING_TEMPLATES).map(([id, t]) => `<option value="${id}">${t.name}</option>`).join('')}
        </select>
        <input type="date" class="pk-date" title="그 일이 있는 날">
      </div>
      <input type="text" class="pk-place" placeholder="목적지">
      <button class="pk-make">준비물 목록 만들기</button>
      <p class="small pk-msg"></p>
    </div>`;
  const $ = (sel) => details.querySelector(sel);
  $('.pk-template').value = prefill.template;
  $('.pk-date').value = prefill.date || addDays(todayStr(), 1);
  $('.pk-place').value = prefill.place;
  const sync = () => { $('.pk-place').hidden = !PACKING_TEMPLATES[$('.pk-template').value].askPlace; };
  $('.pk-template').onchange = sync;
  sync();

  $('.pk-make').onclick = async () => {
    const tpl = PACKING_TEMPLATES[$('.pk-template').value];
    const date = validDate($('.pk-date').value, { minDays: 0, maxDays: 366 });
    if (!date) { $('.pk-msg').textContent = '날짜를 확인해 주세요.'; return; }
    let items = [...tpl.items];
    let note = '';
    // 여행이면 목적지 날씨를 보고 준비물을 더한다
    if (tpl.askPlace && $('.pk-place').value.trim()) {
      $('.pk-msg').textContent = '여행지 날씨 확인 중...';
      const res = await chrome.runtime.sendMessage({ type: 'FORECAST_FOR', place: $('.pk-place').value.trim(), date }).catch(() => null);
      const w = res?.forecast;
      if (w) {
        items = items.concat(weatherItems(w));
        note = `${w.city} ${formatKo(date)}: ${describeWeather(w.code).text}, ${w.min}°~${w.max}°`;
      } else {
        note = '여행지 날씨는 못 찾았어요 (16일 이후거나 이름을 못 찾음).';
      }
    }
    $('.pk-msg').textContent = note;
    // 할 일 후보로 보내서 사용자가 고치고 추가하게 한다
    window.dispatchEvent(new CustomEvent('ok87:todo-candidates', {
      detail: items.map((text) => ({ date, time: '', text: `🎒 ${text}` }))
    }));
  };
  box.appendChild(details);
}

export default {
  id: 'packing',
  name: '준비물 체크',
  enabled: true,
  alwaysVisible: true,

  panelView(container) {
    box = container;
    render();
  },

  handlers: {
    // AI가 준비 상황을 알아들으면 actions에 "template:travel", "place:부산", "date:2026-12-11"을 넣는다
    onAIResponse(data) {
      if (data?.intent !== 'packing') return;
      const get = (key) => (data.actions || []).map(String).find((a) => a.startsWith(key + ':'))?.slice(key.length + 1);
      const template = get('template');
      prefill = {
        template: PACKING_TEMPLATES[template] ? template : prefill.template,
        date: validDate(get('date') || '', { minDays: 0, maxDays: 366 }) || '',
        place: (get('place') || '').slice(0, 50)
      };
      open = true;
      render();
    }
  }
};
