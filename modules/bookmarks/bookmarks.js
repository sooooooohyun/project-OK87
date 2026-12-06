// 북마크 정리: 중복 찾기, 주제별 폴더 분류(AI), 이름 정리, 되돌리기
// 바꾸기 전에 원래 위치·이름을 'bookmarkBackup'에 저장해 두고, "되돌리기"로 원래대로 돌린다.
import { section, button, note, preview, ensureConsent, hostOf } from '../ui.js';

const state = { open: false };
let box = null;
const BATCH = 150;              // AI에 한 번에 보내는 북마크 수
const ROOT_FOLDER = 'Ok87 정리'; // 새 폴더들을 넣을 상위 폴더 이름

async function allBookmarks() {
  const tree = await chrome.bookmarks.getTree();
  const list = [];
  const walk = (node, path) => {
    for (const c of node.children || []) {
      if (c.url) list.push({ ...c, path });
      else walk(c, [...path, c.title]);
    }
  };
  walk(tree[0], []);
  return list;
}

// 되돌리기 기록: [{ op: 'move'|'rename'|'remove', ... }]
async function saveBackup(ops) {
  await chrome.storage.local.set({ bookmarkBackup: { at: Date.now(), ops } });
}

async function undo() {
  const { bookmarkBackup } = await chrome.storage.local.get('bookmarkBackup');
  if (!bookmarkBackup?.ops?.length) return '되돌릴 작업이 없어요.';
  // 나중에 한 일부터 거꾸로
  for (const op of [...bookmarkBackup.ops].reverse()) {
    try {
      if (op.op === 'move') await chrome.bookmarks.move(op.id, { parentId: op.parentId, index: op.index });
      if (op.op === 'rename') await chrome.bookmarks.update(op.id, { title: op.title });
      if (op.op === 'remove') await chrome.bookmarks.create({ parentId: op.parentId, index: op.index, title: op.title, url: op.url });
      if (op.op === 'createFolder') await chrome.bookmarks.removeTree(op.id).catch(() => {});
    } catch (err) {
      console.warn('[Ok87] 되돌리기 일부 실패:', err);
    }
  }
  await chrome.storage.local.set({ bookmarkBackup: null });
  return '원래대로 되돌렸어요.';
}

// 제목 정리 규칙 (코드): 앞뒤 공백, " - YouTube" 같은 사이트 이름 꼬리 떼기, 너무 긴 제목 자르기
function cleanTitle(title) {
  let t = String(title || '').replace(/\s+/g, ' ').trim();
  t = t.replace(/\s*[-|–:·]\s*(YouTube|네이버 블로그|NAVER|Naver|티스토리|Tistory|velog|위키백과|Wikipedia|GitHub)\s*$/i, '');
  if (t.length > 60) t = t.slice(0, 57) + '…';
  return t;
}

function render() {
  if (!box?.isConnected) return; // 카드가 닫혀 있으면 다시 그리지 않음
  const details = section(box, '북마크 정리', state);
  const out = document.createElement('div');

  const duplicates = async () => {
    const list = await allBookmarks();
    const seen = new Set();
    const dups = list.filter((b) => (seen.has(b.url) ? true : (seen.add(b.url), false)));
    if (!dups.length) { out.replaceChildren(note('중복 북마크가 없어요.')); return; }
    preview(out, `같은 주소 북마크 ${dups.length}개를 지울까요? (먼저 저장된 하나는 남겨요, 되돌리기 가능)`,
      dups.map((b) => `${b.title} (${b.path.join(' / ')})`), '지우기', async () => {
        const ops = dups.map((b) => ({ op: 'remove', parentId: b.parentId, index: b.index, title: b.title, url: b.url }));
        await saveBackup(ops);
        for (const b of dups) await chrome.bookmarks.remove(b.id);
        return `${dups.length}개를 지웠어요.`;
      });
  };

  const rename = async () => {
    const list = await allBookmarks();
    const changes = list.map((b) => ({ b, title: cleanTitle(b.title) })).filter((x) => x.title && x.title !== x.b.title);
    if (!changes.length) { out.replaceChildren(note('정리할 이름이 없어요.')); return; }
    preview(out, `이름 ${changes.length}개를 이렇게 바꿀까요? (되돌리기 가능)`,
      changes.map((x) => `${x.b.title} → ${x.title}`), '바꾸기', async () => {
        await saveBackup(changes.map((x) => ({ op: 'rename', id: x.b.id, title: x.b.title })));
        for (const x of changes) await chrome.bookmarks.update(x.b.id, { title: x.title });
        return `${changes.length}개 이름을 바꿨어요.`;
      });
  };

  const classify = async () => {
    if (!(await ensureConsent('bookmarks', '북마크 제목과 사이트 주소'))) return;
    const list = (await allBookmarks()).filter((b) => !b.path.includes(ROOT_FOLDER)).slice(0, BATCH);
    if (list.length < 3) { out.replaceChildren(note('정리할 북마크가 너무 적어요.')); return; }
    out.replaceChildren(note(`AI가 북마크 ${list.length}개를 분류하는 중... (한 번에 ${BATCH}개씩)`));
    const items = list.map((b, i) => ({ n: i + 1, title: b.title, host: hostOf(b.url) }));
    const res = await chrome.runtime.sendMessage({ type: 'AI_TASK', task: 'bookmarkFolders', payload: { items } }).catch(() => null);
    if (!res?.ok) { out.replaceChildren(note(`${res?.reason || '실패했어요.'}`)); return; }
    const groups = res.groups.map((g) => ({ name: g.name, items: g.ids.map((n) => list[n - 1]).filter(Boolean) }));
    const lines = groups.flatMap((g) => [`${g.name} (${g.items.length})`, ...g.items.slice(0, 5).map((b) => '   ' + b.title), ...(g.items.length > 5 ? ['   …'] : [])]);
    preview(out, `AI 제안이에요. "기타 북마크 / ${ROOT_FOLDER}" 아래 폴더로 옮길까요? (되돌리기 가능)`, lines, '옮기기', async () => {
      const ops = [];
      // "기타 북마크"(id '2')가 없으면 첫 최상위 폴더 사용
      const roots = (await chrome.bookmarks.getTree())[0].children;
      const other = roots.find((r) => r.id === '2') || roots[roots.length - 1];
      const rootFolder = await chrome.bookmarks.create({ parentId: other.id, title: ROOT_FOLDER });
      ops.push({ op: 'createFolder', id: rootFolder.id });
      for (const g of groups) {
        const folder = await chrome.bookmarks.create({ parentId: rootFolder.id, title: g.name });
        for (const b of g.items) {
          ops.push({ op: 'move', id: b.id, parentId: b.parentId, index: b.index });
          await chrome.bookmarks.move(b.id, { parentId: folder.id });
        }
      }
      // 되돌릴 때는 옮긴 것을 먼저 제자리로, 마지막에 만든 폴더를 지운다
      await saveBackup(ops);
      return `${groups.length}개 폴더로 옮겼어요. 마음에 안 들면 "되돌리기"를 누르세요.`;
    });
  };

  const row = document.createElement('div');
  row.className = 'tool-row';
  row.append(
    button('중복 찾기', duplicates),
    button('폴더 정리 (AI)', classify),
    button('이름 정리', rename),
    button('↩️ 되돌리기', async () => { out.replaceChildren(note(await undo())); })
  );
  details.append(row, out);
}

export default {
  id: 'bookmarks',
  name: '북마크 정리',
  icon: '🔖',
  enabled: true,
  alwaysVisible: false,
  panelView(container) { box = container; state.open = true; render(); },
  handlers: {}
};
