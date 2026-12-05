// 단어 뜻 · 번역. 웹페이지에서 글자를 드래그하고 우클릭 → "Ok87로 뜻 찾기/번역"도 된다.
import { section, button, note } from '../ui.js';

const state = { open: false };
let box = null;

function render() {
  if (!box) return;
  const details = section(box, '📖 단어 뜻 · 번역', state);
  const input = document.createElement('textarea');
  input.rows = 2;
  input.placeholder = '영어 단어, 또는 번역할 문장';
  input.style.width = '100%';
  const out = document.createElement('div');
  out.className = 'dict-out';
  const show = (text) => { out.textContent = text; };
  details.append(input,
    button('뜻 찾기', async () => {
      show('찾는 중...');
      const r = await chrome.runtime.sendMessage({ type: 'DICTIONARY', word: input.value }).catch(() => null);
      show(r?.ok ? r.text : `❌ ${r?.reason || '실패했어요.'}`);
    }),
    button('번역', async () => {
      show('번역 중...');
      const r = await chrome.runtime.sendMessage({ type: 'TRANSLATE', text: input.value }).catch(() => null);
      show(r?.ok ? r.text : `❌ ${r?.reason || '실패했어요.'}`);
    }),
    out,
    note('영어 단어 뜻: Free Dictionary · 번역: MyMemory (무료, 하루 사용량 제한 있음)'));
}

export default {
  id: 'dictionary',
  name: '단어 뜻·번역',
  icon: '📖',
  enabled: true,
  alwaysVisible: false,
  panelView(container) { box = container; state.open = true; render(); },
  handlers: {}
};
