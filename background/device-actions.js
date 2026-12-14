// 탭 볼륨 · 화면 테마 동작 (채팅·선택 버튼 둘 다 여기로). 돌려줌: { reply, choices? } 또는 null
import { getSettings, saveSettings } from '../config/settings.js';
import { FEATURE_WORDS } from '../config/slash-commands.js';
import { pickTab, setVolume, getVolume, setMuted, resetVolume, loadVolumes, MAX_VOLUME } from '../modules/volume/service.js';
import { activeTab, hostOf } from '../modules/ui.js';
import { getBlue, setBlue, blueActive, BLUE_LEVELS } from '../config/bluelight.js';

const short = (t) => { const s = String(t?.title || t?.url || '이 탭'); return s.length > 24 ? `${s.slice(0, 24)}…` : s; };
const quick = (id, v = 100) => [
  { label: v > 100 ? '−50%' : '−10%', action: `vol:delta:${v > 100 ? -50 : -10}|#${id}` },
  { label: v >= 100 ? '+50%' : '+10%', action: `vol:delta:${v >= 100 ? 50 : 10}|#${id}` },
  { label: '원래대로', action: `vol:reset:0|#${id}` }
];

async function tabFor(hint) {
  if (hint.startsWith('#')) return chrome.tabs.get(Number(hint.slice(1))).catch(() => null);
  return pickTab(hint);
}

export async function deviceAction(action) {
  // vol:종류:값|대상   종류 = set | delta | max | boost | mute | unmute | reset | restore
  //   max: 100% 아래면 100%로, 이미 100% 이상이면 100%씩 더 (부스트)   boost: 100%씩 더 키우기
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
    const want = kind === 'set' ? n
      : kind === 'half' ? Math.round(now / 2)
      : kind === 'boost' ? Math.max(now, 100) + 100
      : kind === 'max' ? (now < 100 ? 100 : now + 100)
      : now + n;
    const v = await setVolume(tab.id, want);
    if (tab.mutedInfo?.muted && v > 0) await setMuted(tab.id, false);
    let note = '';
    if (want > MAX_VOLUME) note = `\n${MAX_VOLUME}%가 최대예요. 더 키우면 소리가 많이 뭉개져요.`;
    else if (v > 100) note = '\n찢어짐 방지를 켜 뒀어요. 넷플릭스 같은 보호 영상이나 일부 사이트는 100%까지만 돼요. 안 커지면 영상을 한 번 눌러 주세요.';
    if (!tab.audible) note += '\n(지금은 소리가 안 나는 탭이라, 재생하면 그 크기로 나와요)';
    return { reply: `${name} 볼륨 ${v}%${v > 100 ? ' (부스트)' : ''}${note}`, choices: quick(tab.id, v), open: 'volume' };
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

  // bluelight:on | off | toggle | level:N | auto:on|off | sched:HH:MM-HH:MM  (블루라이트 차단, content/bluelight.js 가 적용)
  if (action.startsWith('bluelight:')) return blueAction(action.slice(10));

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
    const tab = await activeTab();
    const host = hostOf(tab?.url || '');
    if (!host) return { reply: '일반 웹페이지에서 말해 주세요.' };
    if (on) { sites.add(host); except.delete(host); } else { sites.delete(host); if (pageDark.all) except.add(host); }
    await chrome.storage.local.set({ pageDark: { all: Boolean(pageDark.all), sites: [...sites], except: [...except] } });
    return { reply: on ? `${host}를 어둡게 보여 줘요.` : `${host}를 원래대로 돌렸어요.` };
  }
  // dragfree:site:on|off|toggle  (이 사이트의 드래그·복사·우클릭 막힘 풀기, content/dragfree.js 가 적용)
  if (action.startsWith('dragfree:')) {
    const mode = action.split(':')[2];
    const tab = await activeTab();
    const host = /^https?:/.test(tab?.url || '') ? hostOf(tab.url) : '';
    if (!host) return { reply: '여기서는 못 풀어요. 일반 웹페이지에서 말해 주세요.' };
    const { dragFree = {} } = await chrome.storage.local.get('dragFree');
    const sites = new Set(dragFree.sites || []);
    const on = mode === 'toggle' ? !sites.has(host) : mode === 'on';
    if (on) sites.add(host); else sites.delete(host);
    await chrome.storage.local.set({ dragFree: { ...dragFree, sites: [...sites] } });
    return on
      ? { reply: `${host}의 드래그·복사·우클릭을 풀었어요. 다음에 와도 풀려 있어요.`, choices: [{ label: '원래대로', action: 'dragfree:site:off' }] }
      : { reply: `${host}를 원래대로 돌렸어요.` };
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
    // set:fav:메모,타이머:on|off|toggle   set:fav:list   (기능 판 '즐겨찾기' 별 탭)
    if (what === 'fav') {
      const nameOf = (id) => (id === 'summary' ? '페이지 요약' : FEATURE_WORDS[id]?.[0] || id);
      const favs = [...(settings.favorites || [])];
      if (a === 'list') {
        if (!favs.length) return { reply: '즐겨찾기가 비어 있어요. "/즐찾 메모"처럼 넣거나, 기능 판 아이콘을 길게 눌러 보세요.' };
        return { reply: `즐겨찾기 ${favs.length}개: ${favs.map(nameOf).join(', ')}`, choices: favs.slice(0, 4).map((id) => ({ label: `/즐찾 빼기 ${nameOf(id).replace(/\s+/g, '')}`, action: `set:fav:${id}:off` })) };
      }
      const ids = String(a || '').split(',').filter((id) => id && id !== 'pomodoro');
      if (!ids.length) return { reply: '포모도로는 늘 맨 위에 떠서 즐겨찾기에 넣지 않아도 돼요.' };
      const added = []; const removed = []; const same = [];
      for (const id of ids) {
        const on = favs.includes(id);
        const want = b === 'on' ? true : b === 'off' ? false : !on;
        if (want === on) { same.push(id); continue; }
        if (want) { favs.push(id); added.push(id); } else { favs.splice(favs.indexOf(id), 1); removed.push(id); }
      }
      if (added.length || removed.length) await saveSettings({ favorites: favs, favBump: { add: added, at: Date.now() } });
      const list = (xs) => xs.map(nameOf).join(', ');
      const jo = (xs, a2, b2) => { const w = nameOf(xs[xs.length - 1]); const c = w.charCodeAt(w.length - 1); return `${list(xs)}${c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 ? a2 : b2}`; };
      const parts = [];
      if (added.length) parts.push(`${jo(added, '을', '를')} 즐겨찾기에 넣었어요.`);
      if (removed.length) parts.push(`${jo(removed, '을', '를')} 즐겨찾기에서 뺐어요.`);
      if (same.length) parts.push(b === 'off' ? `${jo(same, '은', '는')} 원래 즐겨찾기에 없어요.` : `${jo(same, '은', '는')} 이미 즐겨찾기에 있어요.`);
      const undo = added.length ? [{ label: '되돌리기', action: `set:fav:${added.join(',')}:off` }] : removed.length ? [{ label: '되돌리기', action: `set:fav:${removed.join(',')}:on` }] : undefined;
      return { reply: parts.join(' '), choices: undo };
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

// ── 블루라이트 차단 ──
const blueChoices = (bl) => [
  ...BLUE_LEVELS.map((l) => ({ label: `${l.label}${Math.abs(bl.level - l.v) < 3 ? ' ✓' : ''}`, action: `bluelight:level:${l.v}` })),
  bl.auto ? { label: '예약 끄기', action: 'bluelight:auto:off' } : { label: `밤 ${bl.from}~${bl.to} 자동`, action: 'bluelight:auto:on' },
  { label: '끄기', action: 'bluelight:off' }
];
async function blueAction(cmd) {
  const cur = await getBlue();
  const [kind, val = ''] = cmd.split(/:(.*)/s);
  let bl;
  if (kind === 'on' || kind === 'off' || kind === 'toggle') {
    const on = kind === 'toggle' ? !blueActive(cur) : kind === 'on';
    bl = await setBlue({ on });
    if (!on) {
      const note = bl.auto ? (bl.skipUntil ? ` 예약은 그대로라 다음 ${bl.from}에 다시 켜져요.` : ` 예약(${bl.from}~${bl.to})은 그대로예요.`) : '';
      return { reply: `블루라이트 차단을 껐어요.${note}`, choices: [{ label: '다시 켜기', action: 'bluelight:on' }] };
    }
    return { reply: `블루라이트 차단을 켰어요. 세기 ${bl.level}%예요. 웹페이지랑 Ok87 화면 전부 따뜻한 색으로 보여요.`, choices: blueChoices(bl) };
  }
  if (kind === 'level') {
    bl = await setBlue({ level: Number(val), ...(blueActive(cur) ? {} : { on: true }) });
    return { reply: `블루라이트 차단 세기를 ${bl.level}%로 맞췄어요.`, choices: blueChoices(bl) };
  }
  if (kind === 'auto' || kind === 'sched') {
    const m = kind === 'sched' ? /^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/.exec(val) : null;
    if (kind === 'sched' && !m) return { reply: '이렇게 쓰십시오: /블루라이트 예약 21:00-07:00' };
    const pad = (h, mm) => `${String(Number(h) % 24).padStart(2, '0')}:${mm}`;
    const patch = m ? { auto: true, from: pad(m[1], m[2]), to: pad(m[3], m[4]) } : { auto: val !== 'off' };
    // 예약을 켜면 예약이 켜고 끄는 걸 맡는다 (늘 켜 둔 것은 풀고, 예약 시간 중에 꺼 둔 것도 풀기)
    if (patch.auto) { patch.on = false; patch.skipUntil = 0; }
    bl = await setBlue(patch);
    if (patch.auto) bl = await setBlue({ skipUntil: 0 }); // on:false 처리로 생긴 쉬는 시간 지우기
    if (!bl.auto) return { reply: blueActive(bl) ? '블루라이트 차단 예약을 껐어요. 지금 켜 둔 건 그대로예요.' : '블루라이트 차단 예약을 껐어요.' };
    const now = blueActive(bl) ? '지금이 그 시간이라 바로 켰어요.' : `지금은 꺼 두고 ${bl.from}에 켤게요.`;
    return { reply: `매일 ${bl.from}부터 ${bl.to}까지 블루라이트 차단이 저절로 켜져요. ${now}`, choices: blueChoices(bl) };
  }
  return null;
}
