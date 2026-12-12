// 가사로 노래 찾기 결과 카드 (위쪽 #song-card). 캐릭터는 한마디만 하고 자세한 건 여기에.
// 상태는 세션 저장소 'songFind'에 둔다 (패널을 다시 열어도 남고, 브라우저를 끄면 사라짐)
import { icon } from '../ui/icons.js';
import { addMemo } from '../modules/memo/store.js';
import { SONG_DEBUG } from '../config/defaults.js';

const area = chrome.storage.session || chrome.storage.local;
const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SRC = { genius: 'Genius', lrclib: 'LRCLIB', ai: 'AI' };
const VIA = { 'ai-english': '한글로 적은 영어를 AI가 영어로 바꿔 찾음', 'ai-guess': 'AI가 떠올린 제목', search: '' };
let audio = null;

// 가사 줄에서 찾은 말을 표시 (글은 먼저 이스케이프)
function markLine(line, query) {
  const words = [...new Set(String(query || '').toLowerCase().split(/[^\p{L}\p{N}']+/u).filter((w) => w.length >= 2))]
    .sort((a, b) => b.length - a.length).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const safe = esc(line);
  if (!words.length) return safe;
  return safe.replace(new RegExp(`(${words.join('|')})`, 'giu'), '<mark>$1</mark>');
}
const ytUrl = (s) => `https://www.youtube.com/results?search_query=${encodeURIComponent(`${s.title} ${s.artist || ''}`.trim())}`;
const lyricUrl = (s) => s.url || `https://genius.com/search?q=${encodeURIComponent(`${s.title} ${s.artist || ''}`.trim())}`;

function stopAudio() {
  if (audio) { audio.pause(); audio = null; }
}

export function renderSongCard(card, st, { onClose } = {}) {
  stopAudio();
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
    card.innerHTML = head(SONG_DEBUG && st.usedAI ? '<span class="sg-by ai">AI</span>' : '') + `<div class="sg-empty"><b>찾지 못했어요</b><span>"${esc(st.lyric)}"</span><span class="sg-hint">기억나는 부분을 한 줄 더 적어 보세요</span></div>`;
  } else {
    const s = st.best;
    const meta = [s.album, s.year].filter(Boolean).join(' · ');
    const srcs = (s.srcs || []).map((x) => SRC[x]).filter(Boolean);
    const note = SONG_DEBUG ? [srcs.length ? srcs.join(' · ') : '', VIA[st.via] || ''].filter(Boolean).join(' · ') : '';
    const by = !SONG_DEBUG ? '' : st.via === 'search' ? (s.srcs || []).map((x) => SRC[x]).filter(Boolean).slice(0, 1).join('') : 'AI'; // 여러 곳에서 찾았으면 아래 줄에 전부
    // 결과엔 안 쓰였어도 Gemini를 불렀으면 AI 표시를 따로 하나 더 (이미 AI 표시면 하나만)
    const aiToo = SONG_DEBUG && st.usedAI && by !== 'AI' ? '<span class="sg-by ai">AI</span>' : '';
    card.innerHTML = head(`<span class="sg-tag${st.sure ? ' sure' : ''}">${st.sure ? '가사 일치' : '후보'}</span>${by ? `<span class="sg-by${st.via === 'search' ? '' : ' ai'}">${esc(by)}</span>` : ''}${aiToo}`) + `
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
      ${st.others?.length ? `<div class="sg-others"><span class="sg-oh">다른 후보</span>${st.others.map((o, i) => `
        <button class="sg-other" type="button" data-i="${i}"><b>${esc(o.title)}</b><span>${esc(o.artist)}</span>${icon('right', 13, 2.2)}</button>`).join('')}</div>` : ''}
      ${note ? `<p class="sg-src">${esc(note)}</p>` : ''}`;
  }
  card.querySelector('.sg-x').onclick = () => { stopAudio(); area.remove('songFind'); renderSongCard(card, null); onClose?.(); };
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
      const res = await chrome.runtime.sendMessage({ type: 'SONG_ENRICH', song: pick }).catch(() => null);
      if (res?.song) { next = { ...next, best: { ...pick, ...res.song } }; await area.set({ songFind: next }); renderSongCard(card, next, { onClose }); }
    };
  });
}

// 패널에서 부르는 곳
export async function showSong(card, st, opts) {
  await area.set({ songFind: st }).catch(() => {});
  renderSongCard(card, st, opts);
}
export async function restoreSong(card, opts) {
  const { songFind } = await area.get('songFind').catch(() => ({}));
  if (songFind?.at && Date.now() - songFind.at < 6 * 3600000) renderSongCard(card, songFind, opts);
}
