// 출처 만들기 (과제 참고문헌용). 지금 보고 있는 페이지의 제목·주소를 가져와 APA / MLA / 한국식으로 만들어 준다.
import { saveMemo, flashDone } from '../link.js';

let box = null;
let editing = false;
const state = { title: '', url: '', site: '', author: '', date: '' };

const pad = (n) => String(n).padStart(2, '0');
const EN_MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MLA_MONTH = ['Jan.', 'Feb.', 'Mar.', 'Apr.', 'May', 'June', 'July', 'Aug.', 'Sept.', 'Oct.', 'Nov.', 'Dec.'];

function siteName(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

function build() {
  const now = new Date();
  const { title, url, author } = state;
  const site = state.site || siteName(url);
  const d = state.date ? new Date(state.date) : null;
  const who = author || site;
  const apaDate = d ? `${d.getFullYear()}, ${EN_MONTH[d.getMonth()]} ${d.getDate()}` : 'n.d.';
  const apa = `${who}. (${apaDate}). ${title}${author ? `. ${site}` : ''}. ${d ? '' : `Retrieved ${EN_MONTH[now.getMonth()]} ${now.getDate()}, ${now.getFullYear()}, from `}${url}`;
  const mla = `${author ? `${author}. ` : ''}"${title}." ${site}${d ? `, ${d.getDate()} ${MLA_MONTH[d.getMonth()]} ${d.getFullYear()}` : ''}, ${url.replace(/^https?:\/\//, '')}. Accessed ${now.getDate()} ${MLA_MONTH[now.getMonth()]} ${now.getFullYear()}.`;
  const ko = `${author ? `${author}, ` : ''}「${title}」, ${site}${d ? `, ${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}` : ''}, ${url} (검색일: ${now.getFullYear()}.${pad(now.getMonth() + 1)}.${pad(now.getDate())})`;
  return [['APA', apa], ['MLA', mla], ['한국식', ko]];
}

async function grab() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }).catch(() => []);
  if (!tab?.url || !/^https?:/.test(tab.url)) return false;
  Object.assign(state, { title: tab.title || '', url: tab.url, site: '', author: '', date: '' });
  return true;
}

function render() {
  if (!box?.isConnected) return;
  box.innerHTML = `
    <div class="ct">
      <div class="ct-head"><h2>출처 만들기</h2><button class="ok-ghost ct-grab">지금 페이지</button></div>
      <div class="ct-page">
        <div class="ct-page-txt"><b class="ct-page-title"></b><span class="ct-page-host"></span></div>
        <button class="ok-ghost ct-edit">${editing ? '접기' : '고치기'}</button>
      </div>
      <div class="ct-form"${editing ? '' : ' hidden'}>
        <label class="ct-f"><span>제목</span><input data-k="title"></label>
        <label class="ct-f"><span>주소</span><input data-k="url"></label>
        <div class="ct-row"><label class="ct-f"><span>글쓴이</span><input data-k="author" placeholder="선택"></label>
          <label class="ct-f"><span>사이트</span><input data-k="site"></label></div>
        <label class="ct-f"><span>쓴 날짜</span><input data-k="date" type="date"></label>
      </div>
      <div class="ct-out"></div>
    </div>`;
  const out = box.querySelector('.ct-out');
  const head = () => {
    box.querySelector('.ct-page-title').textContent = state.title || '페이지를 골라 주세요';
    box.querySelector('.ct-page-host').textContent = state.site || siteName(state.url) || '"지금 페이지"를 누르거나 고치기로 직접 적어요';
  };
  box.querySelector('.ct-edit').onclick = () => { editing = !editing; render(); };
  const draw = () => {
    head();
    if (!state.title || !state.url) { out.innerHTML = ''; return; }
    out.innerHTML = '';
    for (const [name, text] of build()) {
      const row = document.createElement('div');
      row.className = 'ct-item';
      row.innerHTML = '<span class="ct-tag"></span><p></p><span class="ct-btns"><button class="ok-ghost ct-copy" title="복사">복사</button><button class="ok-ghost ct-memo" title="메모에 저장">메모</button></span>';
      row.querySelector('.ct-tag').textContent = name;
      row.querySelector('p').textContent = text;
      row.querySelector('.ct-memo').onclick = async (e) => { const b = e.currentTarget; if (await saveMemo(text, { url: state.url, title: state.title })) flashDone(b, '저장됨'); };
      row.querySelector('.ct-copy').onclick = async (e) => {
        await navigator.clipboard.writeText(text).catch(() => {});
        const b = e.currentTarget;
        b.textContent = '복사됨';
        b.classList.add('done');
        setTimeout(() => { b.textContent = '복사'; b.classList.remove('done'); }, 1300);
      };
      out.appendChild(row);
    }
  };
  for (const inp of box.querySelectorAll('[data-k]')) {
    inp.value = state[inp.dataset.k];
    if (inp.dataset.k === 'site') inp.placeholder = siteName(state.url) || '사이트 이름';
    inp.oninput = () => { state[inp.dataset.k] = inp.value.trim(); draw(); };
  }
  box.querySelector('.ct-grab').onclick = async () => { if (await grab()) render(); else out.innerHTML = '<p class="small">일반 웹페이지에서 눌러 주세요.</p>'; };
  draw();
}

export default {
  id: 'cite', name: '출처 만들기', icon: '🔗', enabled: true, alwaysVisible: false,
  async panelView(container) { box = container; if (!state.url) await grab(); render(); },
  handlers: {}
};
