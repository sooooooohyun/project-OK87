// 탭 볼륨 (모든 프레임). 이 페이지의 동영상·소리 요소 볼륨을 0~100%로 낮춘다.
// 사이트가 자기 볼륨을 바꾸면 그 값을 새 기준으로 삼고, 거기에 비율을 다시 곱한다.
(() => {
  if (window.__ok87Volume) return;
  window.__ok87Volume = true;
  let factor = 1;
  const base = new WeakMap(); // 요소 → 사이트가 정한 원래 볼륨
  const mine = new WeakMap(); // 요소 → 우리가 마지막으로 넣은 값

  function apply(el) {
    if (!(el instanceof HTMLMediaElement)) return;
    if (!base.has(el)) {
      if (factor === 1) return; // 건드릴 필요 없음
      base.set(el, el.volume);
      el.addEventListener('volumechange', () => {
        const v = el.volume;
        if (Math.abs(v - (mine.get(el) ?? -1)) < 0.001) return; // 우리가 바꾼 것
        base.set(el, v); // 사이트(또는 사용자)가 바꿈 → 새 기준
        set(el);
      });
    }
    set(el);
  }
  function set(el) {
    const v = Math.max(0, Math.min(1, (base.get(el) ?? 1) * factor));
    mine.set(el, v);
    try { el.volume = v; } catch { /* 일부 요소는 거부 */ }
  }
  const all = () => document.querySelectorAll('video, audio').forEach(apply);

  // 새로 재생되는 소리도 바로 맞춘다 (play는 위로 안 올라가서 capture로 듣는다)
  document.addEventListener('play', (e) => apply(e.target), true);
  document.addEventListener('loadedmetadata', (e) => apply(e.target), true);

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type !== 'OK87_VOLUME') return;
    factor = Math.max(0, Math.min(1, Number(msg.pct) / 100));
    all();
  });
  // 페이지를 새로 열었을 때 이 탭에 정해 둔 볼륨이 있으면 적용
  // 볼륨을 바꾼 탭이 하나도 없으면 묻지 않는다 (서비스 워커를 깨우지 않음)
  chrome.storage.local.get('volumeActive').then(({ volumeActive }) => {
    if (!volumeActive) return;
    return chrome.runtime.sendMessage({ type: 'VOLUME_HELLO' }).then((r) => {
      if (r?.pct != null && r.pct !== 100) { factor = r.pct / 100; all(); }
    });
  }).catch(() => {});
})();
