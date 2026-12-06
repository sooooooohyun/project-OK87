// 다운로드 정리 제안: 최근 다운로드를 살펴보고 정리할 만한 것을 알려 준다.
// 파일을 지우지는 않는다. "목록에서 지우기"는 Chrome 다운로드 기록만 지우고 파일은 그대로 둔다.
import { section, button, note } from '../ui.js';

const state = { open: false };
let box = null;
const DAYS = 30;
const BIG = 100 * 1024 * 1024;

const mb = (n) => `${(n / 1024 / 1024).toFixed(1)}MB`;

async function analyze(out) {
  const since = new Date(Date.now() - DAYS * 86400000).toISOString();
  const items = (await chrome.downloads.search({ startedAfter: since, state: 'complete', limit: 500 }))
    .filter((d) => d.exists !== false);
  if (!items.length) { out.replaceChildren(note(`최근 ${DAYS}일 동안 다운로드한 파일이 없어요.`)); return; }
  const name = (d) => d.filename.split(/[\\/]/).pop();
  const installers = items.filter((d) => /\.(exe|msi|dmg|pkg)$/i.test(name(d)) && Date.now() - new Date(d.startTime) > 7 * 86400000);
  const copies = items.filter((d) => /\(\d+\)\.[^.]+$/.test(name(d)));
  const big = items.filter((d) => d.fileSize >= BIG);
  const total = items.reduce((s, d) => s + (d.fileSize || 0), 0);

  out.replaceChildren(note(`최근 ${DAYS}일: 파일 ${items.length}개, ${mb(total)}`));
  const groups = [
    ['설치 끝난 지 오래된 설치 파일', installers],
    ['같은 파일을 또 받은 것 (1), (2)…', copies],
    [`100MB 넘는 큰 파일`, big]
  ];
  for (const [title, list] of groups) {
    if (!list.length) continue;
    const h = note(`• ${title} ${list.length}개`);
    const ul = document.createElement('ul');
    ul.className = 'todo-list';
    for (const d of list.slice(0, 10)) {
      const li = document.createElement('li');
      li.className = 'todo-row';
      const span = Object.assign(document.createElement('span'), { className: 'todo-text', textContent: `${name(d)} (${mb(d.fileSize || 0)})` });
      li.append(span,
        button('폴더', () => chrome.downloads.show(d.id), '파일이 있는 폴더 열기'),
        button('목록에서 지우기', async () => { await chrome.downloads.erase({ id: d.id }); li.remove(); }, '파일은 그대로, 기록만 지워요'));
      ul.appendChild(li);
    }
    out.append(h, ul);
  }
  if (!installers.length && !copies.length && !big.length) out.append(note('정리할 만한 파일이 없어요.'));
  else out.append(note('파일을 지우려면 "폴더"를 눌러 직접 지워 주세요. Ok87은 파일을 지우지 않아요.'));
}

function render() {
  if (!box?.isConnected) return; // 카드가 닫혀 있으면 다시 그리지 않음
  const details = section(box, '다운로드 정리', state);
  const out = document.createElement('div');
  details.append(button('살펴보기', () => analyze(out)), out);
}

export default {
  id: 'downloads',
  name: '다운로드 정리',
  icon: '📥',
  enabled: true,
  alwaysVisible: false,
  panelView(container) { box = container; state.open = true; render(); },
  handlers: {}
};
