// 사이트 시간 제한 지우기·오늘만 풀기 ("유튜브 120분 제한 없애줘", "제한 풀어줘", "유튜브 오늘만 제한 풀어 줘")
//   limit:off:<사이트>  그 사이트 제한을 지운다
//   limit:off:all       모든 제한을 지운다
//   limit:off:          사이트를 말 안 함 → 제한이 하나면 그걸 지우고, 여럿이면 고르는 카드
//   limit:release:<사이트|> 오늘 하루만 푼다 (덮개의 "오늘만 해제"와 같다)
import { loadLimits, saveLimits, loadReleased, matchSite } from '../modules/limiter/store.js';
import { todayStr } from '../modules/date-utils.js';

const desc = (l) => `${l.site} 하루 ${l.todayMinutes ?? l.minutes}분`;
const same = (l, site) => l.site === site || matchSite(l.site, site) || matchSite(site, l.site);

export async function limitAction(action) {
  const a = String(action || '');
  const limits = await loadLimits();
  let m = /^limit:off:(.*)$/.exec(a);
  if (m) {
    const want = m[1];
    if (!limits.length) return { reply: '걸려 있는 사이트 시간 제한이 없습니다.', open: 'limiter' };
    if (want === 'all') {
      await saveLimits([]);
      return { reply: `사이트 시간 제한 ${limits.length}개를 모두 지웠습니다. (${limits.map(desc).join(', ')})`, open: 'limiter' };
    }
    const hit = want ? limits.filter((l) => same(l, want)) : limits.length === 1 ? limits : [];
    if (!hit.length && want) return { reply: `${want}에는 걸린 시간 제한이 없습니다. 지금 걸린 제한: ${limits.map(desc).join(', ')}`, open: 'limiter' };
    if (!hit.length) {
      return { reply: '어느 사이트 제한을 지울지 고르십시오.', choices: [...limits.slice(0, 5).map((l) => ({ label: l.site, action: `limit:off:${l.site}` })), { label: '전부', action: 'limit:off:all' }] };
    }
    await saveLimits(limits.filter((l) => !hit.includes(l)));
    return { reply: `${hit.map(desc).join(', ')} 제한을 지웠습니다. 이제 시간 상관없이 열립니다.`, open: 'limiter' };
  }
  m = /^limit:release:(.*)$/.exec(a);
  if (m) {
    const hit = m[1] ? limits.filter((l) => same(l, m[1])) : limits;
    if (!hit.length) return { reply: m[1] ? `${m[1]}에는 걸린 시간 제한이 없습니다.` : '걸려 있는 사이트 시간 제한이 없습니다.' };
    const released = await loadReleased();
    for (const l of hit) released[l.site] = todayStr();
    await chrome.storage.local.set({ released });
    return { reply: `오늘만 ${hit.map((l) => l.site).join(', ')} 제한을 풉니다. 내일부터 다시 적용됩니다.` };
  }
  return null;
}
