// 웹페이지 다크 모드 (맨 위 프레임만). 색을 뒤집고 색상을 180° 돌려 어둡게, 사진·영상은 다시 뒤집어 그대로.
// 원래 어두운 사이트(배경이 어두움)는 건드리지 않는다.
// 'pageDark' = { all, sites: [호스트], except: [호스트] }
(() => {
  if (window.top !== window || window.__ok87Dark) return;
  window.__ok87Dark = true;
  const host = location.hostname.replace(/^www\./, '');
  const CSS = `
    html { filter: invert(.88) hue-rotate(180deg) contrast(.95) !important; background: #fff !important; }
    img, video, picture, canvas, iframe, embed, object, svg image,
    [style*="background-image"], [id^="ok87-"] { filter: invert(1) hue-rotate(180deg) !important; }
    picture img, [style*="background-image"] img { filter: none !important; }`;
  let el = null;
  let want = false;

  // 페이지 배경이 이미 어두운지 (필터는 계산된 색을 바꾸지 않으니 그대로 읽힌다)
  function alreadyDark() {
    const lum = (c) => {
      const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/.exec(c || '');
      if (!m || (m[4] !== undefined && Number(m[4]) < 0.5)) return null; // 투명
      return (0.2126 * m[1] + 0.7152 * m[2] + 0.0722 * m[3]) / 255;
    };
    for (const node of [document.body, document.documentElement]) {
      if (!node) continue;
      const l = lum(getComputedStyle(node).backgroundColor);
      if (l !== null) return l < 0.4;
    }
    return false; // 배경색이 없으면 흰 바탕
  }
  function paint() {
    let dark = false;
    if (want && document.body) {
      if (el) el.disabled = true; // 우리 스타일을 잠깐 끄고 원래 색을 본다
      dark = alreadyDark();
      if (el) el.disabled = Boolean(document.querySelector('#ok87-focus-host, #ok87-overlay-host')); // 집중·제한 덮개가 떠 있으면 꺼 둔 채로 (overlay.js)
    }
    const on = want && !dark;
    if (on && !el) {
      el = document.createElement('style');
      el.id = 'ok87-dark-style';
      el.textContent = CSS;
      (document.head || document.documentElement).appendChild(el);
    } else if (!on && el) { el.remove(); el = null; }
  }
  function apply(pd) {
    want = Boolean(pd && ((pd.all && !(pd.except || []).includes(host)) || (pd.sites || []).includes(host)));
    paint();
  }
  chrome.storage.local.get('pageDark').then(({ pageDark }) => apply(pageDark)).catch(() => {});
  chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.pageDark) apply(c.pageDark.newValue); });
  // 글이 다 그려진 뒤 한 번 더 확인 (원래 어두운 사이트면 풀기)
  document.addEventListener('DOMContentLoaded', paint);
  window.addEventListener('load', paint);
})();
