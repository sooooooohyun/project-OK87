// 탭 볼륨 · 화면 테마 동작 (채팅·선택 버튼 둘 다 여기로). 돌려줌: { reply, choices? } 또는 null
import { getSettings, saveSettings } from '../config/settings.js';
import { FEATURE_WORDS } from '../config/slash-commands.js';
import { pickTab, setVolume, getVolume, setMuted, resetVolume, loadVolumes } from '../modules/volume/service.js';

const short = (t) => { const s = String(t?.title || t?.url || '이 탭'); return s.length > 24 ? `${s.slice(0, 24)}…` : s; };
const quick = (id) => [
  { label: '−10%', action: `vol:delta:-10|#${id}` },
  { label: '+10%', action: `vol:delta:10|#${id}` },
  { label: '원래대로', action: `vol:reset:0|#${id}` }
];

async function tabFor(hint) {
  if (hint.startsWith('#')) return chrome.tabs.get(Number(hint.slice(1))).catch(() => null);
  return pickTab(hint);
}
const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };

export async function deviceAction(action) {
  // vol:종류:값|대상   종류 = set | delta | mute | unmute | reset | restore
  if (action.startsWith('vol:')) {
    const [head, hint = ''] = action.slice(4).split('|');
    const [kind, raw] = head.split(':');
    if (kind === 'restore') {
      // "원래대로 해줘": 바꿔 둔 탭이 있으면 전부 되돌린다
      const vols = await loadVolumes();
      const muted = (await chrome.tabs.query({ muted: true })).filter((t) => t.mutedInfo?.reason === 'extension' && t.mutedInfo?.extensionId === chrome.runtime.id);
      const ids = new Set([...Object.keys(vols).map(Number), ...muted.map((t) => t.id)]);
      if (!ids.size) return { reply: '되돌릴 볼륨이 없어요. 지금 모두 원래 소리예요.' };
      for (const id of ids) await resetVolume(id);
      return { reply: `탭 ${ids.size}개 소리를 원래대로 돌렸어요.` };
    }
    const tab = await tabFor(hint);
    if (!tab?.id || !/^https?:/.test(tab.url || '')) return { reply: '소리를 바꿀 탭을 못 찾았어요. 소리 나는 웹페이지에서 다시 말해 주세요.' };
    const name = `"${short(tab)}"`;
    if (kind === 'mute') { await setMuted(tab.id, true); return { reply: `${name} 음소거했어요.`, choices: [{ label: '음소거 풀기', action: `vol:unmute:0|#${tab.id}` }] }; }
    if (kind === 'unmute') { await setMuted(tab.id, false); return { reply: `${name} 음소거를 풀었어요.` }; }
    if (kind === 'reset') { await resetVolume(tab.id); return { reply: `${name} 소리를 원래대로 돌렸어요.` }; }
    const now = await getVolume(tab.id);
    const n = Number(raw) || 0;
    const want = kind === 'set' ? n : now + n;
    const v = await setVolume(tab.id, want);
    if (tab.mutedInfo?.muted && v > 0) await setMuted(tab.id, false);
    let note = '';
    if (want > 100) note = '\n원래 소리(100%)보다 크게는 못 해요. 컴퓨터나 사이트 볼륨을 올려 주세요.';
    else if (!tab.audible) note = '\n(지금은 소리가 안 나는 탭이라, 재생하면 그 크기로 나와요)';
    return { reply: `${name} 볼륨 ${v}%${note}`, choices: quick(tab.id), open: 'volume' };
  }

  // theme:dark | theme:light | theme:auto  (Ok87 패널·설정)
  if (action.startsWith('theme:')) {
    const t = action.slice(6);
    await chrome.storage.local.set({ theme: t });
    // 다크 모드면 웹페이지도 전부 어둡게, 밝은 모드면 전부 원래대로 (원래 어두운 사이트는 건드리지 않음)
    if (t === 'dark') await chrome.storage.local.set({ pageDark: { all: true, sites: [], except: [] } });
    if (t === 'light') await chrome.storage.local.set({ pageDark: { all: false, sites: [], except: [] } });
    if (t === 'dark') return { reply: '다크 모드! 패널이랑 웹페이지 전부 어둡게 바꿨어요. (원래 어두운 사이트·사진·영상은 그대로)' };
    if (t === 'light') return { reply: '밝은 모드로 돌아왔어요. 웹페이지도 원래대로예요.' };
    return { reply: '컴퓨터 설정에 맞춰 패널 밝기가 바뀌어요.' };
  }

  // pagedark:site:on|off  pagedark:all:on|off  (웹페이지 어둡게)
  if (action.startsWith('pagedark:')) {
    const [scope, onOff] = action.slice(9).split(':');
    const on = onOff === 'on';
    const { pageDark = {} } = await chrome.storage.local.get('pageDark');
    const sites = new Set(pageDark.sites || []);
    const except = new Set(pageDark.except || []); // "모든 사이트" 중 빼 둔 곳
    if (scope === 'all') {
      const next = { all: on, sites: on ? [...sites] : [], except: [] };
      await chrome.storage.local.set({ pageDark: next });
      return { reply: on ? '모든 웹페이지를 어둡게 보여 줘요. (사진·동영상은 그대로)' : '웹페이지 다크 모드를 모두 껐어요.' };
    }
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    const host = hostOf(tab?.url || '');
    if (!host) return { reply: '일반 웹페이지에서 말해 주세요.' };
    if (on) { sites.add(host); except.delete(host); } else { sites.delete(host); if (pageDark.all) except.add(host); }
    await chrome.storage.local.set({ pageDark: { all: Boolean(pageDark.all), sites: [...sites], except: [...except] } });
    return { reply: on ? `${host}를 어둡게 보여 줘요.` : `${host}를 원래대로 돌렸어요.` };
  }
  // set:shimeji:on|off (페이지 위 캐릭터)   set:pin:모듈:on|off (카드 늘 띄워 두기)
  if (action.startsWith('set:')) {
    const [what, a, b] = action.slice(4).split(':');
    const settings = await getSettings();
    if (what === 'shimeji') {
      const on = a === 'on';
      await saveSettings({ shimejiEnabled: on });
      return { reply: on ? '짠! 다시 나왔어요.' : '잠깐 숨어 있을게요. "/시메지 보이기"로 불러 주세요.' };
    }
    if (what === 'pin' && FEATURE_WORDS[a]) {
      const on = b === 'on';
      const pinned = { ...settings.pinned };
      if (on) pinned[a] = true; else delete pinned[a];
      await saveSettings({ pinned });
      const name = FEATURE_WORDS[a][0];
      return { reply: on ? `${name} 카드를 패널에 늘 띄워 둘게요.` : `${name} 카드를 내렸어요. 필요하면 "/열기 ${name}"로 불러요.`, open: on ? a : undefined };
    }
    return null;
  }
  return null;
}
