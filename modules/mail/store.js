// 메일 묶음 + Gmail 정리 설정 저장소 (패널·서비스 워커·콘텐츠 스크립트가 같이 읽는다)
// 'mailGroups' = [{ id, name, to: [주소], cc: [주소], subject, greeting, signature }]
// 'mailSort'   = { clientId, email, rules: [{ id, by: 'from'|'word', match, label }], promo, ai, auto, last, pending }
//   last    = { at, counts: { label: n }, total, undo: [{ ids, add, remove }] }  ← 마지막 정리 (되돌리기용)
//   pending = [{ id, from, subject, label }]  ← 자동 정리 때 AI가 제안만 하고 확인을 기다리는 것
export const MAIL_LIMITS = { groups: 20, addrs: 30, rules: 30, text: 600, name: 20 };

const EMAIL = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/;
// "a@x.com, 이름 <b@y.com>; c@z.com" → ['a@x.com', 'b@y.com', 'c@z.com']
export function parseAddrs(text) {
  const out = [];
  for (const raw of String(text || '').split(/[,;\n]+/)) {
    const m = /<([^>]+)>/.exec(raw);
    const a = (m ? m[1] : raw).trim().toLowerCase();
    if (EMAIL.test(a) && !out.includes(a)) out.push(a);
  }
  return out.slice(0, MAIL_LIMITS.addrs);
}

const clip = (s, n = MAIL_LIMITS.text) => String(s ?? '').replace(/\r/g, '').slice(0, n);

export async function loadGroups() {
  const { mailGroups } = await chrome.storage.local.get('mailGroups');
  return Array.isArray(mailGroups) ? mailGroups : [];
}
async function saveGroups(list) {
  await chrome.storage.local.set({ mailGroups: list.slice(0, MAIL_LIMITS.groups) });
}
export async function addGroup({ name, to = '', cc = '', subject = '', greeting = '', signature = '' }) {
  const n = String(name || '').trim().slice(0, MAIL_LIMITS.name);
  if (!n) return null;
  const list = await loadGroups();
  if (list.length >= MAIL_LIMITS.groups) return null;
  const g = { id: crypto.randomUUID(), name: n, to: parseAddrs(to), cc: parseAddrs(cc), subject: clip(subject, 120), greeting: clip(greeting), signature: clip(signature) };
  list.push(g);
  await saveGroups(list);
  return g;
}
export async function updateGroup(id, patch) {
  const list = await loadGroups();
  const g = list.find((x) => x.id === id);
  if (!g) return;
  if ('name' in patch) g.name = String(patch.name || '').trim().slice(0, MAIL_LIMITS.name) || g.name;
  if ('to' in patch) g.to = parseAddrs(patch.to);
  if ('cc' in patch) g.cc = parseAddrs(patch.cc);
  for (const k of ['greeting', 'signature']) if (k in patch) g[k] = clip(patch[k]);
  if ('subject' in patch) g.subject = clip(patch.subject, 120);
  await saveGroups(list);
}
export async function deleteGroup(id) {
  await saveGroups((await loadGroups()).filter((x) => x.id !== id));
}
// 묶음 → Gmail 새 메일 창 주소 (로그인 연결 없이 바로 열린다)
export function gmailComposeUrl(g) {
  const p = new URLSearchParams({ view: 'cm', fs: '1', tf: '1' });
  if (g.to?.length) p.set('to', g.to.join(','));
  if (g.cc?.length) p.set('cc', g.cc.join(','));
  if (g.subject) p.set('su', g.subject);
  const body = [g.greeting, g.signature].filter(Boolean).join('\n\n\n');
  if (body) p.set('body', body);
  return `https://mail.google.com/mail/?${p}`;
}

// ── Gmail 정리 설정 ──
export const SORT_DEFAULT = { clientId: '', email: '', rules: [], promo: true, ai: false, auto: false, last: null, pending: [] };
export async function loadSort() {
  const { mailSort } = await chrome.storage.local.get('mailSort');
  return { ...SORT_DEFAULT, ...mailSort, rules: Array.isArray(mailSort?.rules) ? mailSort.rules : [], pending: Array.isArray(mailSort?.pending) ? mailSort.pending : [] };
}
export async function saveSort(patch) {
  const next = { ...(await loadSort()), ...patch };
  await chrome.storage.local.set({ mailSort: next });
  return next;
}
// 라벨 이름: Gmail이 막는 글자를 빼고 짧게
export const cleanLabel = (s) => String(s || '').replace(/[\\"<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 30);
export async function addRule(by, match, label) {
  // 보낸 사람 규칙은 쉼표로 여러 개를 한 번에 (예: 묶음의 주소 전부)
  const m = String(match || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean).join(', ').slice(0, by === 'from' ? 400 : 60);
  const l = cleanLabel(label);
  if (!m || !l || !['from', 'word'].includes(by)) return false;
  const s = await loadSort();
  if (s.rules.length >= MAIL_LIMITS.rules) return false;
  const rules = s.rules.filter((r) => !(r.by === by && r.match === m));
  rules.push({ id: crypto.randomUUID(), by, match: m, label: l });
  await saveSort({ rules });
  return true;
}
export async function deleteRule(id) {
  const s = await loadSort();
  await saveSort({ rules: s.rules.filter((r) => r.id !== id) });
}
