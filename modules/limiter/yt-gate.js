// 집중 중 유튜브 분류 거르기 ("강의 영상만 볼래", "유튜브는 노래만", "게임 영상만 막아 줘")
// 콘텐츠 스크립트(content/ytgate.js)·서비스 워커·말 읽기(local-intents.js)·테스트가 같이 쓰는 순수 함수만 둔다. chrome API 없음.
// 저장: 'ytGate' = { mode: 'only' | 'except', kinds: ['music', ...], channels: [{ id, name }] }
//   only  : 고른 분류만 볼 수 있다 (기본: 음악)
//   except: 고른 분류만 막고 나머지는 볼 수 있다 ("게임 빼고 다 봐도 돼")
//   channels: "이 채널은 허용"으로 늘 열어 두는 채널 (분류와 상관없이)

// 유튜브 분류 이름은 영어로 온다 (microformat.category / meta[itemprop=genre]). 한국어로 올 때를 대비해 같이 적는다.
export const YT_KINDS = {
  music: {
    label: '음악', verb: '들을',
    cats: ['Music', '음악'],
    // 분류가 엉뚱하게 붙은 영상: 제목·채널 말로 잡는다
    words: /(official\s*(audio|video|m\/?v|lyric)|\bm\/?v\b|\blyrics?\b|\bplaylist\b|\blo-?fi\b|\bost\b|instrumental|piano\s*cover|뮤직\s*비디오|뮤비|플레이\s*리스트|플리|가사|노래\s*모음|피아노\s*모음|노동요|\bbgm\b|브금|음원|라이브\s*클립)/i,
    channel: /(\s-\s*topic$|vevo$|official\s*music|music$|뮤직$|레코즈|records?$|엔터테인먼트$)/i
  },
  lecture: {
    label: '강의', verb: '볼',
    cats: ['Education', 'Science & Technology', 'Howto & Style', '교육', '과학기술', '노하우/스타일'],
    words: /(강의|강좌|인강|수업|\blecture\b|\bcourse\b|tutorial|튜토리얼|개념\s*정리|기출\s*(풀이|해설)|해설\s*강의|문제\s*풀이|특강|강연|\bted\b|세미나|공부법)/i,
    channel: /(대학교?|university|academy|아카데미|에듀|edu|스쿨|school|인강|강의|ebs|메가스터디|이투스|대성마이맥|khan|mit\s*opencourseware|ted$|tedx)/i
  },
  news: {
    label: '뉴스', verb: '볼',
    cats: ['News & Politics', '뉴스/정치'],
    words: /(뉴스|속보|\bnews\b|브리핑|시사|앵커|보도)/i,
    // 언론사 채널이면 분류가 달라도 연다
    channel: /(뉴스|news|\bytn\b|\bmbc\b|\bkbs\b|\bsbs\b|jtbc|채널\s*a|\bmbn\b|tv\s*조선|연합뉴스|연합뉴스tv|한겨레|경향|조선일보|중앙일보|동아일보|매일경제|한국경제|머니투데이|\bbbc\b|\bcnn\b|reuters|로이터|\bnhk\b|al\s*jazeera|\bap\b|bloomberg|블룸버그|cnbc|sky\s*news|abc\s*news|nbc\s*news|cbs\s*news)/i
  },
  sports: {
    label: '스포츠', verb: '볼',
    cats: ['Sports', '스포츠'],
    words: /(하이라이트|highlights?|\bvs\.?\b|경기\s*(영상|요약)|골\s*모음|kbo|epl|k리그|nba|mlb|프리미어\s*리그|챔피언스\s*리그)/i,
    channel: /(spotv|스포티비|tving\s*sports|쿠팡플레이\s*스포츠|kbs\s*n\s*sports|sbs\s*sports|mbc\s*sports|nba$|mlb$|premier\s*league|uefa|fifa|kbo$)/i
  },
  game: {
    label: '게임', verb: '볼',
    cats: ['Gaming', '게임'],
    words: /(게임\s*(실황|플레이|공략)|공략|실황|gameplay|let'?s\s*play|walkthrough|롤\s|리그\s*오브\s*레전드|배그|발로란트|마인크래프트|minecraft|스팀|steam)/i,
    channel: /(게임|gaming|games?$|\blck\b|t1$|gen\.?g)/i
  },
  fun: {
    label: '예능', verb: '볼',
    cats: ['Entertainment', 'Comedy', 'People & Blogs', '엔터테인먼트', '코미디', '인물/블로그'],
    words: /(예능|코미디|개그|몰래\s*카메라|웃긴|짤|모음집|브이로그|vlog|먹방|리액션|reaction|드라마\s*(요약|리뷰))/i,
    channel: /(예능|코미디|드라마|오리지널|studio|스튜디오)/i
  },
  movie: {
    label: '영화·애니', verb: '볼',
    cats: ['Film & Animation', '영화/애니메이션'],
    words: /(영화\s*(리뷰|요약|결말)|결말\s*포함|애니|\btrailer\b|예고편|movie|anime)/i,
    channel: /(영화|무비|movie|film|pictures$|애니)/i
  }
};
export const KIND_ORDER = ['music', 'lecture', 'news', 'sports', 'game', 'fun', 'movie'];
export const DEFAULT_GATE = { mode: 'only', kinds: ['music'], channels: [] };

// 저장값 정리 (모양이 틀리면 기본값)
export function normalizeGate(g) {
  const mode = g?.mode === 'except' ? 'except' : 'only';
  const kinds = [...new Set((Array.isArray(g?.kinds) ? g.kinds : []).filter((k) => YT_KINDS[k]))];
  const channels = (Array.isArray(g?.channels) ? g.channels : [])
    .filter((c) => c && typeof c.id === 'string' && c.id).map((c) => ({ id: c.id.slice(0, 64), name: String(c.name || '').slice(0, 60) })).slice(0, 100);
  if (!kinds.length) return { mode: 'only', kinds: ['music'], channels };
  return { mode, kinds, channels };
}

// "음악", "음악·강의", "강의·뉴스"
export function kindsLabel(kinds) {
  return KIND_ORDER.filter((k) => kinds.includes(k)).map((k) => YT_KINDS[k].label).join('·');
}

// 막힌 화면 제목: "음악만 들을 수 있습니다." / "음악과 강의 영상만 볼 수 있습니다." / "게임 영상은 볼 수 없습니다."
export function gateLine(gate) {
  const g = normalizeGate(gate);
  const ks = KIND_ORDER.filter((k) => g.kinds.includes(k));
  const names = ks.map((k) => YT_KINDS[k].label);
  const joined = names.length > 1 ? `${names.slice(0, -1).join(', ')}${/[가-힣]$/.test(names.at(-2)) && hasBatchim(names.at(-2)) ? '과' : '와'} ${names.at(-1)}` : names[0];
  if (g.mode === 'except') return `${joined} 영상은 볼 수 없습니다.`;
  if (ks.length === 1 && ks[0] === 'music') return '음악만 들을 수 있습니다.';
  return `${joined} 영상만 볼 수 있습니다.`;
}
function hasBatchim(word) {
  const c = word.charCodeAt(word.length - 1);
  return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 !== 0;
}

// 영상 하나가 지금 허용되는지.
// meta = { category, title, channel, channelId, keywords }  (모르는 칸은 비워 둔다)
// 돌려줌: { ok, kind, why }  why: 'channel' | 'category' | 'words' | 'channelName' | 'none' | 'unknown'
export function judgeVideo(meta, gate) {
  const g = normalizeGate(gate);
  const m = meta || {};
  if (m.channelId && g.channels.some((c) => c.id === m.channelId)) return { ok: true, kind: '', why: 'channel' };
  const kind = videoKind(m);
  if (!kind.kind && !m.category && !m.title) return { ok: false, kind: '', why: 'unknown' };
  if (g.mode === 'except') {
    // 막는 분류에 들면 막는다. 분류는 정확한 카테고리로만 본다 (말로 잡으면 공부 영상이 "게임"에 잘못 걸리기 쉽다)
    const hit = g.kinds.find((k) => YT_KINDS[k].cats.includes(m.category));
    return hit ? { ok: false, kind: hit, why: 'category' } : { ok: true, kind: kind.kind, why: kind.why || 'none' };
  }
  // only: 분류가 맞거나, 제목·채널 말이 허용 분류에 맞으면 연다
  for (const k of g.kinds) {
    const d = YT_KINDS[k];
    if (d.cats.includes(m.category)) return { ok: true, kind: k, why: 'category' };
  }
  for (const k of g.kinds) {
    const d = YT_KINDS[k];
    if (d.words.test(m.title || '') || d.words.test(m.keywords || '')) return { ok: true, kind: k, why: 'words' };
    if (d.channel.test((m.channel || '').trim())) return { ok: true, kind: k, why: 'channelName' };
  }
  return { ok: false, kind: kind.kind, why: kind.why || 'none' };
}

// 이 영상이 어느 분류인지 (막힌 화면에 "이 영상은 게임 영상입니다" 같은 설명용)
export function videoKind(m) {
  for (const k of KIND_ORDER) if (YT_KINDS[k].cats.includes(m?.category)) return { kind: k, why: 'category' };
  return { kind: '', why: '' };
}

// 유튜브 주소가 어떤 화면인지.
//   watch: 영상(판정) · search: 검색 결과(그대로) · playlist: 재생목록(그대로, 영상은 판정)
//   cover: 홈·추천·쇼츠·채널 등 통째로 가림 · music: 유튜브 뮤직(그대로) · other: 판정 안 함(설정·로그인 등)
export function ytPage(url) {
  let u;
  try { u = new URL(url); } catch { return 'other'; }
  const host = u.hostname.replace(/^www\./, '');
  if (host === 'music.youtube.com') return 'music';
  if (!/(^|\.)youtube\.com$/.test(host)) return 'other';
  const p = u.pathname;
  if (p === '/watch' && u.searchParams.get('v')) return 'watch';
  if (/^\/(live|embed)\/[\w-]+/.test(p)) return 'watch';
  if (p === '/results') return 'search';
  if (p === '/playlist') return 'playlist';
  if (/^\/(account|signin|logout|premium|paid_memberships|t\/|about|howyoutubeworks|creators|upload)/.test(p)) return 'other';
  return 'cover'; // '/', '/feed/*', '/shorts/*', '/@채널', '/channel/*', '/gaming' ...
}
export function videoIdOf(url) {
  try {
    const u = new URL(url);
    return u.searchParams.get('v') || (/^\/(live|embed|shorts)\/([\w-]{6,})/.exec(u.pathname) || [])[2] || '';
  } catch { return ''; }
}

// 유튜브 watch 페이지 HTML에서 영상 정보 꺼내기 (MAIN 세계에서 못 받았을 때 대신 쓰는 길)
export function metaFromHtml(html) {
  const s = String(html || '');
  const pick = (re) => { const m = re.exec(s); if (!m) return ''; try { return JSON.parse(`"${m[1]}"`); } catch { return m[1]; } };
  return {
    videoId: pick(/"videoDetails":\{"videoId":"([\w-]+)"/),
    category: pick(/"category":"((?:[^"\\]|\\.)*)"/) || (/<meta itemprop="genre" content="([^"]*)"/.exec(s) || [])[1] || '',
    title: pick(/"videoDetails":\{[^}]*?"title":"((?:[^"\\]|\\.)*)"/),
    channel: pick(/"ownerChannelName":"((?:[^"\\]|\\.)*)"/) || pick(/"author":"((?:[^"\\]|\\.)*)"/),
    channelId: pick(/"channelId":"(UC[\w-]+)"/),
    keywords: ''
  };
}

// ---- 말 읽기 ----
// "강의만 볼래", "음악이랑 강의만", "유튜브는 뉴스만", "게임 영상만 막아 줘", "게임 빼고 다 봐도 돼"
const KIND_WORDS = {
  music: /노래|음악|뮤직|music|플리|플레이\s*리스트|브금|bgm|노동요|음방|lofi|로파이/i,
  lecture: /강의|강좌|인강|수업|교육|lecture|강연|튜토리얼|tutorial|공부\s*(영상|용|하는\s*거)|공부(?!\s*(해|하|할|중|했))/i,
  news: /뉴스|시사|news|보도/i,
  sports: /스포츠|축구|야구|농구|배구|하이라이트/i,
  game: /게임|겜(?!\S*\s*(하|할))|game/i,
  fun: /예능|코미디|개그|웃긴\s*(거|영상)/i,
  movie: /영화|애니/i
};
const KIND_RE = new RegExp(Object.values(KIND_WORDS).map((r) => r.source).join('|'), 'gi');
export const YT_WORD = /유튜브|유튭|유투브|유트브|youtube|you\s*tube|와이티|영상|동영상/i;

// 말에 나온 분류를 나온 순서대로
export function kindsIn(text) {
  const t = String(text || '');
  const found = [];
  for (const m of t.matchAll(KIND_RE)) {
    const k = KIND_ORDER.find((x) => new RegExp(`^(?:${KIND_WORDS[x].source})$`, 'i').test(m[0]));
    if (k && !found.includes(k)) found.push(k);
  }
  return found;
}

// 말 → { mode, kinds } 또는 null
export function parseGate(text) {
  const t = String(text || '').trim();
  const kinds = kindsIn(t);
  if (!kinds.length) return null;
  // "게임 영상만 막아 줘", "게임은 막아", "게임 빼고 다 봐도 돼", "예능 말고는 다 허용"
  const blockVerb = /(막아|막기|막을|막자|차단|금지|안\s*나오게|못\s*보게|보지\s*말|안\s*보이게|가려|숨겨|꺼\s*줘)/;
  const posAfterExc = /(빼고|말고|제외(하고)?)\s*(는\s*)?(다|전부|나머지|모두)?\s*(봐|볼|보|허용|열어|돼|되|괜찮|나와|나오)/;
  if (posAfterExc.test(t)) return { mode: 'except', kinds };
  if (/(빼고|말고|제외)/.test(t) && blockVerb.test(t)) return { mode: 'only', kinds }; // "음악 말고 다 막아" = 음악만
  if (blockVerb.test(t)) return { mode: 'except', kinds };
  return { mode: 'only', kinds };
}
