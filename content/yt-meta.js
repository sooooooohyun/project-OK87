// 유튜브 페이지 안(MAIN 세계)에서 지금 영상의 분류·제목·채널을 읽어 content/ytgate.js 로 보낸다.
// 확장 쪽(격리 세계)에서는 ytInitialPlayerResponse 나 플레이어 객체를 못 읽어서 이 작은 스크립트만 페이지 쪽에서 돈다.
// 하는 일은 읽기와 postMessage 뿐이다. chrome API 없음.
(() => {
  if (window.top !== window || window.__ok87YtMeta) return;
  window.__ok87YtMeta = true;
  const vidOf = () => { try { const u = new URL(location.href); return u.searchParams.get('v') || (/^\/(live|shorts)\/([\w-]{6,})/.exec(u.pathname) || [])[2] || ''; } catch { return ''; } };
  const pack = (pr) => {
    const vd = pr?.videoDetails; const mf = pr?.microformat?.playerMicroformatRenderer;
    if (!vd?.videoId) return null;
    return { videoId: vd.videoId, category: mf?.category || '', title: vd.title || mf?.title?.simpleText || '', channel: vd.author || mf?.ownerChannelName || '',
      channelId: vd.channelId || mf?.externalChannelId || '', keywords: (vd.keywords || []).slice(0, 20).join(' ') };
  };
  let lastNav = null; // yt-navigate-finish 가 준 응답 (SPA 이동)
  function send() {
    const want = vidOf();
    if (!want) return;
    const cands = [lastNav, (() => { try { return document.getElementById('movie_player')?.getPlayerResponse?.(); } catch { return null; } })(), window.ytInitialPlayerResponse];
    for (const pr of cands) {
      const m = pack(pr);
      if (m && m.videoId === want) { window.postMessage({ __ok87yt: 'meta', meta: m }, location.origin); return; }
    }
  }
  document.addEventListener('yt-navigate-finish', (e) => { lastNav = e?.detail?.response?.playerResponse || null; setTimeout(send, 0); });
  document.addEventListener('yt-page-data-updated', () => setTimeout(send, 0));
  document.addEventListener('yt-player-updated', () => setTimeout(send, 0));
  window.addEventListener('message', (e) => { if (e.source === window && e.data?.__ok87yt === 'ask') send(); });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', send, { once: true }); else send();
})();
