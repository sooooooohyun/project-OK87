// 색 추출 (스포이드): 화면 아무 데서나 색을 찍으면 HEX가 바로 복사된다.
// 기능 판 아이콘을 누르면 곧바로 스포이드가 켜진다 (카드도 같이 열림). 페이지 동그라미 버튼에도 있다.
// 저장: 'colors' = [{ hex, at }] (최근 것이 앞, 12개)
import { emptyHTML } from '../ui.js';
import { icon } from '../../ui/icons.js';
import { addColor, removeColor, restoreColor, hexToRgb, rgbToHsl } from './store.js';

let box = null;
let listening = false;
let undo = null;  // 방금 지운 색 { item, idx } (잠깐 되돌리기 줄을 보여 줌)
let undoTimer = 0;
let flash = ''; // 방금 복사한 값 (잠깐 "복사됨" 표시)

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {}
  const ta = Object.assign(document.createElement('textarea'), { value: text });
  ta.style.cssText = 'position:fixed;opacity:0;';
  document.body.appendChild(ta); ta.select();
  const ok = document.execCommand('copy');
  ta.remove();
  return ok;
}

// 스포이드 열기. 버튼을 누른 그 순간(사용자 동작 안)에 불러야 열린다.
export async function pickColor() {
  if (!window.EyeDropper) return { ok: false, reason: '이 크롬 버전에서는 스포이드를 쓸 수 없어요.' };
  try {
    const { sRGBHex } = await new window.EyeDropper().open();
    const hex = sRGBHex.toLowerCase();
    await addColor(hex);
    await copyText(hex);
    flash = hex;
    setTimeout(() => { flash = ''; render(); }, 1400);
    return { ok: true, hex };
  } catch {
    return { ok: false, reason: '' }; // Esc로 취소
  }
}

const HOLD_MS = 550;
// 꾹 누르면 그 색 삭제 (짧게 누르면 기존처럼 복사)
function holdToDelete(el, hex) {
  let timer = 0; let fired = false;
  const cancel = () => { clearTimeout(timer); el.classList.remove('pressing'); };
  el.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    fired = false;
    el.classList.add('pressing');
    timer = setTimeout(async () => {
      fired = true; el.classList.remove('pressing');
      const gone = await removeColor(hex);
      if (!gone) return;
      undo = gone;
      clearTimeout(undoTimer);
      undoTimer = setTimeout(() => { undo = null; render(); }, 5000);
      render();
    }, HOLD_MS);
  });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) el.addEventListener(ev, cancel);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  // 꾹 누른 뒤 손을 떼면 click이 따라오니 막는다
  el.addEventListener('click', (e) => { if (fired) { e.stopImmediatePropagation(); e.preventDefault(); fired = false; } }, true);
}

const formats = (hex) => {
  const [r, g, b] = hexToRgb(hex);
  const [h, s, l] = rgbToHsl(r, g, b);
  return [['HEX', hex], ['RGB', `rgb(${r}, ${g}, ${b})`], ['HSL', `hsl(${h}, ${s}%, ${l}%)`]];
};

async function render() {
  if (!box?.isConnected) return;
  const { colors = [] } = await chrome.storage.local.get('colors');
  const cur = colors[0]?.hex;
  box.innerHTML = `
    <div class="cp">
      <div class="cp-head"><h2>색 추출</h2>
        <button class="ok-primary cp-pick" type="button">${icon('color', 15, 2)}<span>스포이드</span></button></div>
      ${cur ? `
      <div class="cp-now">
        <span class="cp-big" style="--c:${cur}"></span>
        <div class="cp-fmts">${formats(cur).map(([k, v]) => `
          <button class="cp-fmt${flash === v ? ' done' : ''}" data-copy="${v}" title="눌러서 복사"><i>${k}</i><b>${v}</b>
            <span class="cp-ic">${icon(flash === v ? 'check' : 'copy', 13, 2)}</span></button>`).join('')}
        </div>
      </div>
      ${colors.length > 1 ? `<div class="cp-recent">${colors.slice(1).map((c) => `
        <button class="cp-sw" style="--c:${c.hex}" data-copy="${c.hex}" data-hold="${c.hex}" title="${c.hex} · 누르면 복사, 꾹 누르면 삭제"></button>`).join('')}</div>` : ''}
      <p class="cp-hint">색을 꾹 누르면 지워져요</p>`
      : emptyHTML('', '찍은 색이 없어요', '스포이드로 화면의 아무 색이나 찍어 보세요.')}
      ${undo ? `<div class="cp-undo"><span>${undo.item.hex} 삭제됨</span><button type="button" class="cp-undo-btn">되돌리기</button></div>` : ''}
    </div>`;
  const big = box.querySelector('.cp-big');
  if (big) { big.dataset.hold = cur; big.title = '꾹 누르면 삭제'; }
  box.querySelectorAll('[data-hold]').forEach((el) => holdToDelete(el, el.dataset.hold));
  const ub = box.querySelector('.cp-undo-btn');
  if (ub) ub.onclick = async () => { const u = undo; undo = null; clearTimeout(undoTimer); if (u) await restoreColor(u.item, u.idx); render(); };
  box.querySelector('.cp-pick').onclick = () => pickColor();
  box.querySelectorAll('[data-copy]').forEach((b) => {
    b.onclick = async () => {
      const v = b.dataset.copy;
      await copyText(v);
      if (b.classList.contains('cp-sw')) await addColor(v); // 예전 색을 누르면 맨 앞으로
      flash = v; render();
      setTimeout(() => { if (flash === v) { flash = ''; render(); } }, 1400);
    };
  });
}

export default {
  id: 'color', name: '색 추출', enabled: true, alwaysVisible: false,
  // 기능 판에서 누르면 카드를 열기 전에 바로 스포이드부터
  launch: () => { pickColor(); },
  panelView(container) {
    box = container;
    if (!listening) { listening = true; chrome.storage.onChanged.addListener((c) => { if (c.colors) render(); }); }
    render();
  },
  handlers: {
    // "/색", "색 뽑아 줘" → 스포이드 바로 열기 (엔터를 친 직후라 대부분 열린다. 안 열리면 카드 버튼으로)
    onAIResponse(data) { if (data?.actions?.includes('color:pick')) pickColor(); }
  }
};
