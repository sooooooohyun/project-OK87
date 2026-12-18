// 가사로 노래 찾기 결과 카드 (위쪽 #song-card). 캐릭터는 한마디만 하고 자세한 건 여기에.
// 상태는 세션 저장소 'songFind'에 둔다 (패널을 다시 열어도 남고, 브라우저를 끄면 사라짐)
import { icon } from '../ui/icons.js';
import { addMemo } from '../modules/memo/store.js';
import { SONG_DEBUG } from '../config/defaults.js';

const area = chrome.storage.session || chrome.storage.local;
const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SRC = { genius: 'Genius', lrclib: 'LRCLIB', ai: 'AI' };
const VIA = { 'ai-english': '한글로 적은 가사를 AI가 원래 말로 바꿔 찾음', 'ai-guess': 'AI가 떠올린 제목', search: '' };
let audio = null;
let live = null; // 지금 그려진 카드 (뒤늦게 온 결과로 갱신할 때 쓴다)

// 가사 줄에서 찾은 말을 표시 (글은 먼저 이스케이프)
function markLine(line, query) {
  const words = [...new Set(String(query || '').toLowerCase().split(/[^\p{L}\p{N}']+/u).filter((w) => w.length >= 2))]
    .sort((a, b) => b.length - a.length).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!words.length) return esc(line);
  return String(line).split(new RegExp(`(${words.join('|')})`, 'giu')).map((part, i) => (i % 2 ? `<mark>${esc(part)}</mark>` : esc(part))).join('');
}
const ytUrl = (s) => `https://www.youtube.com/results?search_query=${encodeURIComponent(`${s.title} ${s.artist || ''}`.trim())}`;
const lyricUrl = (s) => s.url || `https://genius.com/search?q=${encodeURIComponent(`${s.title} ${s.artist || ''}`.trim())}`;

function stopAudio() {
  if (audio) { audio.pause(); audio = null; }
}

// "AI로 더 찾기": 키가 있고, 아직 AI를 안 썼고, 못 찾았거나 후보로 끝났을 때만 (누르는 것이 Gemini를 부르는 허락)
const aiRow = (st) => st.canAI && !st.usedAI && !st.partial && !st.loading && (!st.found || !st.sure)
  ? `<div class="sg-ai-row"><button class="ok-ghost sg-act sg-ai" type="button">${icon('sparkle', 13, 2)}AI로 더 찾기</button></div>` : '';

// "제목이나 가수 알아요": 제목이나 가수를 조금이라도 알 때 (누르면 입력칸이 펼쳐진다). 무료 검색만 쓰고 Gemini는 안 부른다
const hintRow = (st, o) => st.loading || st.partial ? '' : `
  <div class="sg-hint-row">
    <button class="ok-ghost sg-act sg-hintbtn" type="button" aria-expanded="${o.hintOpen ? 'true' : 'false'}">${icon('search', 13, 2)}제목이나 가수 알아요</button>
    <form class="sg-hint-form" ${o.hintOpen ? '' : 'hidden'}>
      <label class="sg-hint-lab" for="sg-hint-in">제목이나 가수 중 아는 것</label>
      <div class="sg-hint-ctl">
        <input id="sg-hint-in" class="sg-hint-in" type="text" maxlength="60" autocomplete="off" spellcheck="false" placeholder="예: 가수 이름, 제목 일부" value="${esc(o.hintValue || '')}">
        <button class="sg-hint-go" type="submit">찾기</button>
      </div>
      ${o.hintNote ? `<p class="sg-hint-note" role="status">${esc(o.hintNote)}</p>` : ''}
    </form>
  </div>`;

export function renderSongCard(card, st, opts = {}) {
  const { onClose } = opts;
  stopAudio();
  live = st ? { card, st, onClose } : null;
  if (!st) { card.hidden = true; card.innerHTML = ''; return; }
  card.hidden = false;
  card.classList.add('song-card');
  const head = (tag = '') => `
    <div class="sg-head">
      <span class="sg-badge">${icon('song', 14, 2)}노래 찾기</span>
      ${tag}
      <button class="sg-x" type="button" title="닫기" aria-label="노래 찾기 닫기">${icon('close', 14, 2)}</button>
    </div>`;
  if (st.loading) {
    card.innerHTML = head() + `<div class="sg-main"><div class="sg-art sg-skel"></div><div class="sg-meta"><i class="sg-bar"></i><i class="sg-bar short"></i></div></div>
      <p class="sg-note">"${esc(st.lyric)}" 찾는 중…</p>`;
  } else if (!st.found) {
    card.innerHTML = head(SONG_DEBUG && st.usedAI ? '<span class="sg-by ai">AI</span>' : '') + `<div class="sg-empty"><b>찾지 못했어요</b><span>"${esc(st.lyric)}"</span><span class="sg-hint">기억나는 부분을 한 줄 더 적어 보세요</span></div>${aiRow(st)}${hintRow(st, opts)}`;
  } else {
    const s = st.best;
    const meta = [s.album, s.year].filter(Boolean).join(' · ');
    const srcs = (s.srcs || []).map((x) => SRC[x]).filter(Boolean);
    const note = SONG_DEBUG ? [srcs.length ? srcs.join(' · ') : '', VIA[st.via] || ''].filter(Boolean).join(' · ') : '';
    const by = !SONG_DEBUG ? '' : st.via === 'search' ? (s.srcs || []).map((x) => SRC[x]).filter(Boolean).slice(0, 1).join('') : 'AI'; // 여러 곳에서 찾았으면 아래 줄에 전부
    // 결과엔 안 쓰였어도 Gemini를 불렀으면 AI 표시를 따로 하나 더 (이미 AI 표시면 하나만)
    const aiToo = SONG_DEBUG && st.usedAI && by !== 'AI' ? '<span class="sg-by ai">AI</span>' : '';
    const lang = SONG_DEBUG && st.lang && st.lang !== 'unknown' ? `<span class="sg-lang">${esc(st.lang.toUpperCase())}</span>` : ''; // 어느 말로 알아들었나
    card.innerHTML = head(`<span class="sg-tag${st.sure ? ' sure' : ''}">${st.sure ? '가사 일치' : '후보'}</span>${by ? `<span class="sg-by${st.via === 'search' ? '' : ' ai'}">${esc(by)}</span>` : ''}${aiToo}${lang}`) + `
      <div class="sg-main">
        <div class="sg-art${s.art ? '' : ' blank'}">
          ${s.art ? `<img alt="" src="${esc(s.art)}">` : icon('song', 22, 1.8)}
          ${s.preview ? `<button class="sg-play" type="button" title="30초 미리듣기" aria-label="미리듣기">${icon('play', 14, 2.2)}</button><i class="sg-prog"><i></i></i>` : ''}
        </div>
        <div class="sg-meta">
          <b class="sg-title" title="${esc(s.title)}">${esc(s.title)}</b>
          <span class="sg-artist">${esc(s.artist || '가수 정보 없음')}</span>
          ${meta ? `<span class="sg-album">${esc(meta)}</span>` : ''}
        </div>
      </div>
      ${s.snippet ? `<p class="sg-lyric">${markLine(s.snippet, st.used || st.lyric)}</p>` : ''}
      <div class="sg-actions">
        <a class="ok-ghost sg-act" href="${esc(ytUrl(s))}" target="_blank" rel="noopener">${icon('play', 13, 2.2)}유튜브</a>
        <a class="ok-ghost sg-act" href="${esc(lyricUrl(s))}" target="_blank" rel="noopener">${icon('external', 13, 2)}가사</a>
        <button class="ok-ghost sg-act sg-memo" type="button">${icon('memo', 13, 2)}메모</button>
      </div>
      ${aiRow(st)}
      ${st.sure ? '' : hintRow(st, opts)}
      ${st.others?.length ? `<div class="sg-others"><span class="sg-oh">다른 후보</span>${st.others.map((o, i) => `
        <button class="sg-other" type="button" data-i="${i}"><b>${esc(o.title)}</b><span>${esc(o.artist || '가수 정보 없음')}</span>${icon('right', 13, 2.2)}</button>`).join('')}</div>` : ''}
      ${st.partial ? '<p class="sg-more" role="status">더 찾는 중…</p>' : ''}
      ${note ? `<p class="sg-src">${esc(note)}</p>` : ''}`;
  }
  card.querySelector('.sg-x').onclick = () => { stopAudio(); area.remove('songFind'); renderSongCard(card, null); onClose?.(); };
  const aiBtn = card.querySelector('.sg-ai');
  if (aiBtn) aiBtn.onclick = async () => {
    aiBtn.disabled = true; aiBtn.classList.add('busy'); aiBtn.innerHTML = `${icon('sparkle', 13, 2)}AI로 찾는 중…`;
    const res = await chrome.runtime.sendMessage({ type: 'SONG_AI', lyric: st.lyric }).catch(() => null);
    if (live?.st !== st) return; // 그사이 닫았거나 다른 노래를 찾았으면 그대로 둔다
    if (!res?.ok || !res.song) { renderSongCard(card, st, { onClose }); return; }
    const next = { ...res.song, id: st.id };
    await area.set({ songFind: next }).catch(() => {});
    renderSongCard(card, next, { onClose });
    if (res.reply) { try { await finalHandler?.(res.reply, next, true); } catch { /* 말풍선 갱신 실패는 카드에 영향 없음 */ } }
  };
  const hintBtn = card.querySelector(".sg-hintbtn");
  if (hintBtn) {
    const form = card.querySelector('.sg-hint-form'), input = card.querySelector('.sg-hint-in'), go = card.querySelector('.sg-hint-go');
    hintBtn.onclick = () => { const open = form.hidden; form.hidden = !open; hintBtn.setAttribute('aria-expanded', String(open)); if (open) input.focus(); };
    form.onsubmit = async (e) => {
      e.preventDefault();
      const hint = input.value.trim();
      if (!hint) { input.focus(); return; }
      go.disabled = true; input.disabled = true; go.textContent = '찾는 중…'; go.classList.add('busy');
      const res = await chrome.runtime.sendMessage({ type: 'SONG_HINT', lyric: st.lyric, hint }).catch(() => null);
      if (live?.st !== st) return; // 그사이 닫았거나 다른 노래를 찾았으면 그대로 둔다
      if (!res?.ok || !res.song?.found) { renderSongCard(card, st, { onClose, hintOpen: true, hintValue: hint, hintNote: '그 제목이나 가수로는 못 찾았어요. 조금 다르게 적어 보세요.' }); return; }
      const next = { ...res.song, id: st.id };
      await area.set({ songFind: next }).catch(() => {});
      renderSongCard(card, next, { onClose });
      if (res.reply) { try { await finalHandler?.(res.reply, next, true); } catch { /* 말풍선 갱신 실패는 카드에 영향 없음 */ } }
    };
  }
  if (!st.found || st.loading) return;
  const s = st.best;
  const img = card.querySelector('.sg-art img');
  if (img) img.onerror = () => { img.remove(); card.querySelector('.sg-art').classList.add('blank'); };
  const play = card.querySelector('.sg-play');
  if (play) {
    const bar = card.querySelector('.sg-prog > i');
    play.onclick = () => {
      if (audio && !audio.paused) { audio.pause(); return; }
      if (!audio) {
        audio = new Audio(s.preview);
        audio.volume = 0.8;
        audio.ontimeupdate = () => { bar.style.transform = `scaleX(${audio.duration ? audio.currentTime / audio.duration : 0})`; };
        audio.onpause = audio.onended = () => { play.innerHTML = icon('play', 14, 2.2); play.classList.remove('on'); };
        audio.onplay = () => { play.innerHTML = icon('pause', 14, 2.2); play.classList.add('on'); };
      }
      audio.play().catch(() => {});
    };
  }
  const memo = card.querySelector('.sg-memo');
  memo.onclick = async () => {
    await addMemo({ text: `${s.title}${s.artist ? ' - ' + s.artist : ''}${s.snippet ? `\n"${s.snippet}"` : ''}`, url: lyricUrl(s), title: s.title });
    memo.innerHTML = `${icon('todo', 13, 2)}저장됨`; memo.disabled = true;
  };
  card.querySelectorAll('.sg-other').forEach((b) => {
    b.onclick = async () => {
      const i = Number(b.dataset.i);
      const pick = st.others[i];
      const others = [st.best, ...st.others.filter((_, k) => k !== i)];
      let next = { ...st, best: pick, others, sure: false, via: st.via === 'ai-guess' ? 'search' : st.via };
      renderSongCard(card, next, { onClose });
      chrome.runtime.sendMessage({ type: 'SONG_PICK', lyric: st.lyric, song: { title: pick.title, artist: pick.artist } }).catch(() => {});
      const res = await chrome.runtime.sendMessage({ type: 'SONG_ENRICH', song: pick }).catch(() => null);
      if (res?.song) { next = { ...next, best: { ...pick, ...res.song } }; await area.set({ songFind: next }); renderSongCard(card, next, { onClose }); }
    };
  });
}

// 먼저 띄운 카드를 다 찾은 결과로 바꾼다 (그사이 닫았거나 다른 노래를 찾았으면 그대로 둔다)
let finalHandler = null;
// 패널이 등록: 다 찾았을 때 캐릭터 말풍선·대화 기록의 "더 확인하고 있습니다"를 최종 문구로 바꾼다 (reply는 서비스 워커가 만든 최종 한마디)
export const onSongFinal = (fn) => { finalHandler = fn; };
async function applyUpdate(u) {
  if (!u?.song || !live?.st.partial || live.st.id !== u.id) return;
  const { card, onClose } = live;
  await area.set({ songFind: u.song }).catch(() => {});
  renderSongCard(card, u.song, { onClose });
  if (u.reply) { try { await finalHandler?.(u.reply, u.song); } catch { /* 말풍선 갱신 실패는 카드에 영향 없음 */ } }
}
chrome.storage.onChanged?.addListener((changes) => { if (changes.songUpdate) applyUpdate(changes.songUpdate.newValue); });
const catchUp = async () => applyUpdate((await area.get('songUpdate').catch(() => ({}))).songUpdate); // 카드를 그리기 전에 이미 끝난 경우

// 패널에서 부르는 곳
export async function showSong(card, st, opts) {
  await area.set({ songFind: st }).catch(() => {});
  renderSongCard(card, st, opts);
  if (st.partial) await catchUp();
}
export async function restoreSong(card, opts) {
  const { songFind } = await area.get('songFind').catch(() => ({}));
  if (songFind?.at && Date.now() - songFind.at < 6 * 3600000) renderSongCard(card, songFind, opts);
  await catchUp();
}
