// 한글로 소리 나는 대로 적은 영어 → 영어 (가사 한 줄, 20단어 안팎)
// 1) 흔한 영어 낱말 목록(WORDS)마다 한글 표기 후보를 규칙으로 만든다 (g2p) + 안 맞는 말은 손으로 적은 표(OV)
// 2) 한글 표기를 비슷한 소리끼리 뭉뚱그려(받침·으·ㅔ/ㅐ·ㅋ/ㄲ …) 같은 열쇠로 만들어 찾는다
// 3) 띄어쓴 말은 한 칸씩, 붙인 말은 낱말 표로 쪼개 영어 줄을 만든다
// 만들어 둔 표는 처음 쓸 때 한 번만 계산한다 (service worker가 깨어날 때마다 계산하지 않게).

// ── 영어 낱말 (많이 쓰는 순서대로 · 노래 가사/일상 말) ──
const WORDS = `i you the a to and me my it in of is that be we your do not on for with but so all this are just have they what he she was know like can will no up out if now go get love one see there when how come make want take back give tell feel think need keep try let again never ever always away day night heart life world time baby girl boy home man good bad new little long big old great last first one two
  them time say her him his us our their a to and me my it in of is that be we your do not on for with but so all this are just have they what he she was know like can will no up out if now go get love one see there when how come make want them time say her him his us our their
don't i'm i've i'll i'd you're you've you'll you'd it's that's what's there's here's let's he's she's we're we've we'll they're they've they'll who's can't won't isn't aren't wasn't weren't doesn't didn't haven't hasn't hadn't wouldn't couldn't shouldn't ain't
wanna gonna gotta gimme lemme kinda cause til till outta bout cuz
am were been being has had having does did done doing goes going went gone comes coming came gets getting got gotten makes making made takes taking took taken gives giving gave given says saying said tells telling told knows knowing knew known thinks thinking thought sees seeing saw seen looks looking looked wants wanting wanted
need needs needed feel feels feeling felt find finds finding found keep keeps keeping kept let lets letting put leave leaves leaving left bring brought call called calling try tried ask asked use used work works working play played playing move moved live lived living loved loves loving liked likes
hold held holding stay stayed stand stood walk walked walking run runs running ran fall falls falling fell break broke broken breaking turn turned start started stop stopped open close closed wait waiting waited watch watched hear heard listen listened speak spoke talk talked talking sing sang sung singing
dance danced dancing cry cried crying laugh laughed smile smiled kiss kissed touch touched hurt hurting die died dying kill killed lose lost losing win won fight fought rise rose shine shone shining burn burning fly flew flying drive drove driving ride rode drink drank eat ate sleep slept dream dreamed dreaming
wake woke pray prayed hide hid hiding show showed shown change changed believe believed remember remembered forget forgot forgotten wish wished hope hoped trust trusted lie lied lying send sent meet met follow followed pull push pass spend spent save saved help helped bleed sink drown shake shaking carry carried chase chased fix hate hated care cared mean meant beg begged
can could would should shall may might must
more most less least much many few some any every each both either neither other another such same own
about above across after against along among around before behind below beneath beside between beyond during except inside near outside past since through toward until upon within without into onto off over under down
then than though although because while as at by from
not no yes yeah yea ok okay oh ooh ah hey hi hello bye goodbye very too also only even still again ever never always often sometimes maybe perhaps really almost already away back forward together alone apart tonight today tomorrow yesterday soon late early once twice well better best worse worst far here
day night life world way man woman girl boy baby babe child kids people friend friends family mother father mom dad brother sister home house room door window street road city town country water fire rain sun moon star stars sky light dark darkness shadow morning evening year years week month hour minute second moment
mind soul body eyes eye face hand hands arms arm head hair lips skin blood bone tears tear voice sound song music words word name thing things something nothing everything anything someone somebody everybody everyone anyone nobody anybody place side end line story game money gold diamond diamonds dreams memory memories truth lies pain fear heaven hell angel devil god king queen lady princess prince fool party club car train plane ship river ocean sea sand beach mountain wind snow ice storm flower flowers rose tree heart
good bad big small little long short high low old young new great real true false free wild sweet sexy beautiful pretty hot cold warm cool fine happy sad lonely sorry strong weak hard soft slow fast deep bright blue red green yellow black white pink silver golden brown purple orange crazy dirty clean empty full alive dead sure ready right wrong whole perfect special different easy heavy lucky afraid scared tired
who whom whose what which where why these those myself yourself himself herself itself ourselves themselves mine yours
two three four five six seven eight nine ten hundred thousand million first third zero twenty
please thank thanks honey sugar darling sweetheart mama papa yo uh huh whoa woah la na da boom bang
tonight store fuck damn shit hell bitch ya y'all beat beats rhythm fever burning flame flames fame famous glory gravity paradise fantasy magic miracle secret secrets silence silent loud noise scream crash crush drunk drugs high lights city lonely loneliest lovely madness mistake mistakes promise promises prayer reason season summer winter spring autumn sunshine sunset sunrise midnight daylight moonlight starlight thunder lightning wave waves tide rocket space planet universe galaxy
bad boys bored boring brave breath breathe bridge burn cage chain chains circle color colors crown cut dawn deal desire destiny devil drop dust echo edge escape fade fake fantasy feather feeling fever final forever freedom ghost gift glass grace ground guilty gun guitar hang happen heal heaven hero history hollow honest horse hunger hungry hunt idea island jealous joy jungle kingdom ladder land laugh lead leader legend letter liar lightning lock lonely lover lucky machine mad mask master mercy mirror mouth nation naughty nerves news number ocean paper paradise pardon peace picture pill pity poison power pride prison proud queen question quiet radio rain rainbow reach red remind rescue ring rock roll rule rush sacred safe sail scar school search seed shame shape shot shout sight sign silver sin sister skin slave smoke sorrow spirit step stranger street stupid suddenly summer sure surrender sweat swear sword talk tattoo teach tell temptation thirst throw thunder tight tongue top torn town trap trouble turn twice twist unknown valley village violet vision war warm wave wear weather wedding weight welcome whisper wicked wife wing wings wire wise witch wonder wonderful wood worry wound write wrong young youth zone
  begging begin beginning putting sitting cutting stopping shopping dropping hitting letting setting betting slipping tripping flipping dipping chilling killing thrilling cheating hating missing kissing waking aching shaking breaking faking dreaming screaming bleeding feeding needing leading reading speeding praying staying playing saying paying laying swaying`
  .split(/\s+/).filter((w, i, a) => w && a.indexOf(w) === i);

// ── 손으로 적은 한글 표기 (규칙으로 안 되는 말) ──
const OV = {
  store: '스토어 스토', it: '잇 이트 있', up: '업 어프 얖', river: '리버 리벌 리버ㄹ', home: '홈 호움 홈ㅁ', did: '디드 디ㄷ 딛', died: '다이드 다이ㄷ', this: '디스 디ㅅ', back: '백 배크 뱈', gift: '기프트 기프ㅌ', give: '기브 깁 기ㅂ',  was: '워즈 워스 와즈 워ㅈ', were: '워 월 웨어', goodbye: '굿바이 굿바', said: '세드 세이드 쎄드 쎄이드', saw: '쏘 소',  the: '더 디 드', a: '어 에이 아', an: '언 앤', and: '앤드 앤 엔 앤ㄷ', of: '오브 어브 오', to: '투 터', i: '아이 아 아이이', you: '유 유우 츄 쥬', your: '유어 유얼 요어 유아 유얼',
  "you're": '유어 유알 유얼', "i've": '아이브 아입 아이ㅂ', "i'll": '아일 아이을', "i'm": '아임 아이엠', "i'd": '아이드', "don't": '돈트 돈 도운 던트 돈ㅌ', "doesn't": '더즌트 더즌 더즌ㅌ', "didn't": '디든트 디든',
  "won't": '우온트 워운트 원ㅌ트', "can't": '캔트 칸트 캐ㄴ트', "ain't": '에인트 에인', "isn't": '이즌트 이즌', "aren't": '아른트 알은트', "wasn't": '워즌트 워즌', "weren't": '워른트', "haven't": '해븐트 해븐', "hasn't": '해즌트', "hadn't": '해든트',
  "wouldn't": '우든트 우던트', "couldn't": '쿠든트 쿠던트', "shouldn't": '슈든트 슈던트', "it's": '잇츠 잇스 잇', "that's": '댓츠 댓스 뎃츠', "what's": '왓츠 왓스', "there's": '데어즈 데얼즈', "here's": '히어즈', "let's": '렛츠 렛스', "he's": '히즈 히스', "she's": '쉬즈 쉬스',
  "we're": '위어 위얼 위아', "we've": '위브', "we'll": '위일 윌', "they're": '데어 데이어', "they've": '데이브', "they'll": '데일', "who's": '후즈', "you've": '유브', "you'll": '유일 율', "you'd": '유드',
  wanna: '워너 워나 원나 와나 원너', gonna: '거너 고나 가나 거나 고너 가너', gotta: '가타 가러 갓타 가따 가라', gimme: '기미', lemme: '레미', kinda: '카인다 카인더', cause: '커즈 코즈 커스 코오즈 컬즈 커우즈', til: '틸', till: '틸', outta: '아웃타 아우타', bout: '바웃', cuz: '커즈 커스',
  about: '어바웃 어바우트 어바우ㅌ', even: '이븐 이본 이벤 이브앤', only: '온리 오운리 오울리', thing: '띵 씽 싱 딩 쓰잉', things: '띵스 씽스 싱스 띵즈', know: '노 노우 너우', now: '나우 나', want: '원트 완트 원 원ㅌ 완', spend: '스펜드 스펜 스펜ㅌ',
  left: '레프트 레프 렢트 레푸트', here: '히어 히얼 히아', got: '갓 가 가트 갇', there: '데어 데얼 더어', their: '데어 데얼', care: '케어 케얼 캐어 캐얼', time: '타임 타이므 타임ㅁ', is: '이즈 이스 이ㅈ', that: '댓 뎃 대트 댇 뎃ㅌ', this: '디스 디ㅅ', these: '디즈', those: '도우즈 도즈', with: '위드 윗 위ㄷ 위쓰',
  what: '왓 와트 와ㅅ 웟', who: '후 흐', why: '와이 와이이', how: '하우 하', when: '웬 웨엔', where: '웨어 웨얼 웨아', which: '위치 위취', one: '원 완 와안', two: '투 투우', too: '투 투우', four: '포 포어', eight: '에잇 에이트', through: '쓰루 스루 뜨루 쓰로 쓰루우', though: '도 도우 더우',
  thought: '쏘트 소트 쏫 썻', night: '나잇 나이트 나이ㅌ', light: '라이트 라잇', right: '라이트 라잇 롸잇', love: '러브 럽 러ㅂ 로브', come: '컴 커므', some: '썸 섬 써므', people: '피플 피이플 피프', every: '에브리 에브리이 에버리', everything: '에브리띵 에브리씽 에브리싱 에브리띵ㅇ',
  everybody: '에브리바디', somebody: '썸바디 섬바디', someone: '썸원 섬원', anyone: '애니원 에니원', everyone: '에브리원', nothing: '낫띵 나띵 낫씽 낫싱 나씽', something: '썸띵 섬씽 썸씽 섬띵 썸싱 섬싱', anything: '애니띵 애니씽 에니띵 애니싱', heart: '하트 하르트 할트', hear: '히어 히얼', heard: '허드 헐드 하드', earth: '어스 얼스 어쓰',
  girl: '걸 거얼 거ㄹ', world: '월드 워ㄹ드 워얼드 월ㄷ', work: '워크 웍', word: '워드 월드', would: '우드 우ㄷ 울드', could: '쿠드 쿠ㄷ 쿨드', should: '슈드 슈ㄷ 슐드', baby: '베이비 베비 베이삐', yeah: '예 예아 예에 얘 예이', oh: '오 오우 어', ooh: '우 우우 오오', hey: '헤이 헤', hi: '하이', hello: '헬로 헬로우 헬러우', okay: '오케이 오캐이 오케', ok: '오케이 오케',
  please: '플리즈 플리스', because: '비커즈 비코즈 비커스 비카즈', beautiful: '뷰티풀 뷰티풀ㄹ 뷰리풀', again: '어게인 어겐 어게ㄴ 어겐ㅅ', against: '어게인스트 어겐스트', another: '어나더 어너더 어나덜', other: '아더 어더 어덜', mother: '마더 머더 마덜', father: '파더 파덜', brother: '브라더 브러더', together: '투게더 투게덜', never: '네버 네벌', ever: '에버 에벌', forever: '포에버 포레버 포에벌',
  over: '오버 오우버 오벌', under: '언더 언덜', after: '애프터 에프터 앱터', before: '비포 비포어', away: '어웨이 어웨', alone: '얼론 어론 어로운 얼로운', along: '얼롱 어롱', around: '어라운드 어라운 어라운ㄷ', always: '올웨이즈 올웨이스 얼웨이즈', all: '올 얼 오올', call: '콜 커얼', fall: '폴 퍼얼', walk: '워크 웍', talk: '토크 톡 터크', watch: '와치 워치 왓취',
  have: '해브 햅 하브 해ㅂ', has: '해즈 해스', had: '해드 해ㄷ', do: '두 드', does: '더즈 더스', done: '던', go: '고 고우', goes: '고우즈 고즈', going: '고잉 고우잉', gone: '곤 건', been: '빈 비인 빈ㅅ', be: '비 비이', see: '씨 시 쓰이', me: '미 미이', we: '위 우이', he: '히 흐이', she: '쉬 시 슈이', my: '마이 마', by: '바이 봐이', bye: '바이 바이이', eye: '아이', eyes: '아이즈 아이스', die: '다이', lie: '라이', life: '라이프 라잎 라이ㅍ', live: '리브 라이브 리ㅂ', give: '기브 깁 기ㅂ', gave: '게이브', tell: '텔 테얼', well: '웰 위얼', feel: '필 피일 피얼', feeling: '필링 피일링', kill: '킬 키얼',
  will: '윌 위ㄹ', still: '스틸 스티ㄹ', until: '언틸 언티ㄹ', nobody: '노바디 노우바디', body: '바디 보디', money: '머니 마니', honey: '허니 하니', mind: '마인드 마인 마인ㄷ', find: '파인드 파인 파인ㄷ', kind: '카인드 카인', behind: '비하인드 비하인', blind: '블라인드 블라인', friend: '프렌드 프렌 프렌ㄷ', friends: '프렌즈 프렌드즈 프렌스', end: '엔드 엔 엔ㄷ', send: '센드 센', kiss: '키스 키ㅅ', miss: '미스 미ㅅ',
  guess: '게스 게ㅅ', yes: '예스 예ㅅ 예에스', less: '레스', most: '모스트 모우스트 모스', just: '저스트 저스 져스트 저ㅅ트', must: '머스트 머스', trust: '트러스트 트러스', first: '퍼스트 퍼스', last: '라스트 래스트 라스', past: '패스트 파스트', fast: '패스트 파스트', best: '베스트 베스', rest: '레스트', take: '테이크 테잌', make: '메이크 메잌', break: '브레이크 브레잌', great: '그레이트 그레잇',
  wait: '웨이트 웨잇', late: '레이트 레잇', day: '데이 대이', say: '세이 쎄이', way: '웨이 웨', stay: '스테이', play: '플레이 풀레이', pray: '프레이', today: '투데이 투대이', tomorrow: '투모로우 투마로우 투모로 투머로우', tonight: '투나잇 투나이트 터나잇', yesterday: '예스터데이 예스터대이', very: '베리 배리 붸리', many: '매니 메니', any: '애니 에니', lonely: '론리 로운리 론ㄹ리', sorry: '쏘리 소리 쏘ㄹ리',
  happy: '해피 햅피 해삐', pretty: '프리티 프리디 프리띠', city: '시티 씨티 시디', party: '파티 파리 파알티', story: '스토리 스토어리', dream: '드림 쥬림 드리임', sleep: '슬립 슬리프 슬리ㅂ', deep: '딥 디프', keep: '킵 키프', need: '니드 니ㄷ 니이드', read: '리드', down: '다운 다우ㄴ', town: '타운 타우ㄴ', out: '아웃 아우트 아우ㅌ', house: '하우스 하우ㅅ', sound: '사운드 사운 싸운드', round: '라운드 라운', found: '파운드 파운', ground: '그라운드 그라운', young: '영 영ㅇ',
  fire: '파이어 파이얼 파야 퐈이어', desire: '디자이어 디자이얼', tired: '타이어드 타이얼드 타이얼ㄷ', hour: '아워 아우어 아우얼', our: '아워 아우어 아우얼', power: '파워 파우어 파우얼', flower: '플라워 플라우어 플라우얼', door: '도어 도얼 도', floor: '플로어 플로얼', more: '모어 모얼 모', for: '포 포어 풔', or: '오어 올 오', start: '스타트 스탓 스탈트', star: '스타 스탈', car: '카 칼', far: '파 팔', are: '아 알 아ㄹ', heaven: '헤븐 헤븐ㄴ 헤분', seven: '세븐 세분', open: '오픈 오프ㄴ 오우픈',
  broken: '브로큰 브로컨 브로우큰 브로큰ㄴ', woman: '우먼 워먼 우맨', women: '위민 위멘', man: '맨 매ㄴ', child: '차일드 차일 챠일드', children: '칠드런 췰드런 칠드런ㄴ', mean: '민 미인', clean: '클린 클리인', dance: '댄스 댄ㅅ 대ㄴ스', chance: '챈스 첸스 챈ㅅ', romance: '로맨스 로멘스', hand: '핸드 핸 핸ㄷ', stand: '스탠드 스탠 스탠ㄷ', understand: '언더스탠드 언덜스탠드 언더스탠', dark: '다크 닼 다ㄹ크', half: '해프 하프 해ㅍ', laugh: '래프 라프 래ㅍ',
  enough: '이너프 이너ㅍ 이넙', cry: '크라이 크롸이 쿠라이', try: '트라이 츄라이 트롸이', fly: '플라이 풀라이', sky: '스카이 스까이', high: '하이 하이이', shy: '샤이 쉬이', love: '러브 럽 러ㅂ', bad: '배드 뱃 배ㄷ 밷', big: '빅 비ㄱ 빅ㄱ', blue: '블루 블뤼 불루', true: '트루 트뤼', new: '뉴 누', news: '뉴스 뉴ㅅ', few: '퓨', do: '두 드', two: '투', who: '후',
  baby: '베이비 베비', hot: '핫 하트', cool: '쿨 쿠ㄹ', sweet: '스윗 스위트 스위ㅌ 슈윗', sweat: '스웻 스웨트 스웻ㅌ', skin: '스킨 스키ㄴ', wild: '와일드 와일 와일ㄷ', shine: '샤인 샤이ㄴ', shining: '샤이닝', rise: '라이즈 롸이즈', fight: '파이트 파잇 파이ㅌ', ride: '라이드 롸이드', hide: '하이드 하이ㄷ', side: '사이드 사이ㄷ', inside: '인사이드 인싸이드', outside: '아웃사이드', beat: '비트 비ㅌ 빗', heat: '히트', feet: '피트', street: '스트리트 스트릿',
  nothing: '낫띵 나띵', ya: '야 여', "y'all": '욜 야알 이얼', fuck: '퍽 펄ㅋ', damn: '댐 대ㅁ', shit: '쉿 싯', bitch: '비치 빗치', rhythm: '리듬 리듬ㅁ', flame: '플레임', flames: '플레임스', fame: '페임', famous: '페이머스', glory: '글로리', gravity: '그래비티', paradise: '파라다이스', miracle: '미라클 미러클', secret: '시크릿 씨크릿', silence: '사일런스', silent: '사일런트', scream: '스크림 스크리임',
  crash: '크래시 크래쉬 크래ㅅ', crush: '크러시 크러쉬 크러ㅅ', drunk: '드렁크 드렁ㅋ', drugs: '드럭스 드러그스', reason: '리즌 리슨 리이즌', season: '시즌 씨즌', summer: '썸머 서머 써머', winter: '윈터 윈털', spring: '스프링', sunshine: '선샤인 썬샤인', sunset: '선셋 썬셋', midnight: '미드나잇 미드나이트', moonlight: '문라이트 문라잇', thunder: '썬더 선더', lightning: '라이트닝 라잇닝', wave: '웨이브', waves: '웨이브스 웨이브즈', rocket: '로켓 라켓', space: '스페이스', planet: '플래닛', universe: '유니버스', galaxy: '갤럭시',
  stranger: '스트레인저 스트렝저', strangers: '스트레인저스', ghost: '고스트 고ㅅ트', gift: '기프트 기프', freedom: '프리덤', hero: '히어로 히로', legend: '레전드 레젠드', liar: '라이어 라이얼', lover: '러버', master: '마스터 매스터', mercy: '머시 머씨', mirror: '미러 미럴', peace: '피스 피ㅅ', poison: '포이즌', pride: '프라이드', prison: '프리즌', proud: '프라우드', radio: '라디오 레이디오', rainbow: '레인보우 레인보', surrender: '서렌더', swear: '스웨어 스웨얼', tattoo: '타투 태투', teach: '티치', temptation: '템테이션', trouble: '트러블', whisper: '위스퍼 휘스퍼', wicked: '위키드 위킷', wonder: '원더 완더', wonderful: '원더풀', worry: '워리', wound: '운드 우운드', write: '라이트 라잇', youth: '유스 유쓰',
  knew: '뉴 누', known: '노운 노온 노운ㄴ', thanks: '땡스 쌩스 땡ㅅ', thank: '땡크 쌩크 땡ㅋ', twenty: '트웬티 투웬티', hundred: '헌드레드 헌드렛', thousand: '싸우전드 따우전드', million: '밀리언 밀리온', second: '세컨드 세컨', third: '써드 서드', first: '퍼스트 퍼스', zero: '제로 지로 지어로', ten: '텐 테ㄴ', five: '파이브 파이ㅂ', six: '식스 씩스', nine: '나인 나이ㄴ', three: '쓰리 뜨리 스리 트리',
  tear: '티어 티얼 테어', tears: '티어스 티어즈 티얼스', wings: '윙스 윙ㅅ', wing: '윙', wish: '위시 위쉬 윗', wished: '위시트 위쉬트', gold: '골드 고ㄹ드 골ㄷ', golden: '골든 고울든', silver: '실버 실벌', diamond: '다이아몬드 다이어몬드 다이몬드', diamonds: '다이아몬드 다이아몬즈', angel: '엔젤 에인젤', devil: '데빌 데블', queen: '퀸 쿠인 퀴인', king: '킹', lady: '레이디 레디', hell: '헬 헤ㄹ', pain: '페인 페이ㄴ', fear: '피어 피얼', lie: '라이', lies: '라이즈 라이스',
  morning: '모닝 모르닝 모어닝', evening: '이브닝', hair: '헤어 헤얼', lips: '립스 립ㅅ', blood: '블러드 블럿 블러ㄷ', voice: '보이스 보이ㅅ', music: '뮤직 뮤지ㄱ', song: '쏭 송 쏭ㅇ', name: '네임 네이ㅁ', place: '플레이스 플레이ㅅ', money: '머니 마니', game: '게임 게이ㅁ', line: '라인 라이ㄴ', story: '스토리', truth: '트루스 트루쓰 트루', nobody: '노바디', anybody: '애니바디 에니바디', anyone: '애니원', baby: '베이비',
  much: '머치 머취 머ㅊ', songs: '쏭스 송스 송즈 쏭즈', at: '앳 엣 앳ㅌ', breathe: '브리드 브리쓰 브리스 브리ㅈ', breath: '브레스 브레쓰', beats: '비츠 빗츠 비ㅊ', eat: '이트 잇', eats: '이츠 잇츠', 'bad boys': '배드보이즈', loneliest: '론리스트 로운리스트', lonely: '론리 로운리'
};

// ── 한글 → 소리 기호 ──
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
const JONG = ['', 'ㄱ', 'ㄲ', 'ㄱ', 'ㄴ', 'ㄴ', 'ㄴ', 'ㄷ', 'ㄹ', 'ㄹㄱ', 'ㄹㅁ', 'ㄹㅂ', 'ㄹ', 'ㄹㅌ', 'ㄹㅍ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅂ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
const VEXP = { ㅐ: 'ㅔ', ㅒ: 'ㅣㅔ', ㅖ: 'ㅣㅔ', ㅑ: 'ㅣㅏ', ㅕ: 'ㅣㅓ', ㅛ: 'ㅣㅗ', ㅠ: 'ㅣㅜ', ㅘ: 'ㅜㅏ', ㅙ: 'ㅜㅔ', ㅚ: 'ㅜㅔ', ㅝ: 'ㅜㅓ', ㅞ: 'ㅜㅔ', ㅟ: 'ㅜㅣ', ㅢ: 'ㅣ', ㅡ: '' };
const VOW = new Set('ㅏㅓㅗㅜㅣㅔ');
function toJamo(s) {
  let out = '';
  for (const ch of String(s)) {
    const c = ch.charCodeAt(0);
    if (c >= 0xac00 && c <= 0xd7a3) {
      const n = c - 0xac00;
      const cho = CHO[Math.floor(n / 588)], jung = JUNG[Math.floor((n % 588) / 28)], jong = JONG[n % 28];
      out += (cho === 'ㅇ' ? '' : cho) + (VEXP[jung] ?? jung) + jong;
    } else if (/[ㄱ-ㅣ]/.test(ch)) out += ch; // 낱자 ("스펜ㄷ")
  }
  return out;
}
const TENSE = { ㄲ: 'ㅋ', ㄸ: 'ㅌ', ㅃ: 'ㅍ', ㅆ: 'ㅅ', ㅉ: 'ㅈ', ㅊ: 'ㅈ', ㅐ: 'ㅔ', ㅡ: '', ㅢ: 'ㅣ' };
const CODA = { ㅅ: 'ㅌ', ㄷ: 'ㅌ', ㅌ: 'ㅌ', ㅈ: 'ㅌ', ㅎ: 'ㅌ', ㅂ: 'ㅍ', ㅍ: 'ㅍ', ㄱ: 'ㅋ', ㅋ: 'ㅋ' };
const T2 = { ㅋ: 'ㄱ', ㅌ: 'ㄷ', ㅍ: 'ㅂ', ㅓ: 'ㅗ' };
// tier 1: 비슷한 소리 · tier 2: 거센/된소리·ㅓ/ㅗ까지 · tier 3: 끝 받침도 없는 셈
function norm(j, tier) { // tier 1: 으 붙은 글자(드·스·트)는 그대로 구별, 2: 받침 소리끼리 뭉침, 3: 거센소리·ㅓ/ㅗ, 4: 끝 받침 없는 셈
  const a = [...j].map((c) => TENSE[c] ?? c).filter((c, i, r) => c && c !== r[i - 1]);
  let o = [];
  for (let i = 0; i < a.length; i++) {
    const c = a[i];
    const m = tier >= 2 && !VOW.has(c) && !VOW.has(a[i + 1]) ? (CODA[c] || c) : c;
    if (!(tier >= 2 && m === o[o.length - 1] && !VOW.has(m))) o.push(m); // 받침과 뒤 자음이 같아지면 하나로 (겟틴 = 겟+틴 → gettin)
  }
  if (tier >= 3) {
    o = o.map((c) => T2[c] || c);
    o = o.filter((c, i) => !(c === 'ㅣ' && VOW.has(o[i + 1]) && o[i + 1] !== 'ㅣ') && !(c === 'ㅜ' && o[i - 1] === 'ㅗ'));
  }
  if (tier >= 4) while (o.length > 2 && /[ㄱㄷㅂ]/.test(o[o.length - 1])) o.pop();
  return o.join('');
}

// ── 영어 철자 → 소리 기호 (대충) ──
const K = '[bcdfghjklmnpqrstvwxz]';
const magic = (v) => new RegExp(`^${v}(?=${K}(?:e|ed|es)$)`);
const RULES = [
  [/^tion/, ['ㅅㅓㄴ']], [/^sion/, ['ㅈㅓㄴ', 'ㅅㅓㄴ']], [/^[tc]ial/, ['ㅅㅓㄹ']], [/^ture/, ['ㅊㅓ']], [/^tch/, ['ㅊ']], [/^dge/, ['ㅈ']],
  [/^ight/, ['ㅏㅣㅌ']], [/^eigh/, ['ㅔㅣ']], [/^igh/, ['ㅏㅣ']], [/^ough/, ['ㅗ', 'ㅓ', 'ㅜ']], [/^augh/, ['ㅗ', 'ㅔ']], [/^gh/, ['']],
  [/^ph/, ['ㅍ']], [/^wh(?=o)/, ['ㅎ']], [/^wh/, ['ㅜ']], [/^wr/, ['ㄹ']], [/^kn/, ['ㄴ']], [/^ck/, ['ㅋ']], [/^ch/, ['ㅊ', 'ㅋ']], [/^sh/, ['ㅅㅣ', 'ㅅ']], [/^th/, ['ㅅ', 'ㄷ', 'ㅌ']],
  [/^ng(?=[aeiouy])/, ['ㅇㄱ']], [/^ng/, ['ㅇ']], [/^nk/, ['ㅇㅋ']], [/^qu/, ['ㅋㅜ']], [/^x/, ['ㅋㅅ']], [/^mb$/, ['ㅁ']],
  [/^ire$|^ire(?=[sd]$)/, ['ㅏㅣㅓ']], [/^ear(?![aeiouy])/, ['ㅣㅓ']], [/^eer/, ['ㅣㅓ']], [/^ere$/, ['ㅣㅓ']], [/^are$/, ['ㅔㅓ', 'ㅏ']], [/^air/, ['ㅔㅓ']], [/^ure$/, ['ㅓ', 'ㅜㅓ']],
  [/^our(?![aeiouy])|^ower/, ['ㅏㅜㅓ', 'ㅗ']], [/^ar(?![aeiouy])/, ['ㅏ']], [/^er(?![aeiouy])/, ['ㅓ']], [/^ir(?![aeiouy])/, ['ㅓ']], [/^or(?![aeiouy])/, ['ㅗ']], [/^ur(?![aeiouy])/, ['ㅓ']], [/^ore$/, ['ㅗ']],
  [/^oo/, ['ㅜ']], [/^ee/, ['ㅣ']], [/^ea/, ['ㅣ', 'ㅔ']], [/^ai|^ay/, ['ㅔㅣ']], [/^ey$/, ['ㅣ', 'ㅔㅣ']], [/^ei|^ey/, ['ㅔㅣ']], [/^oa/, ['ㅗㅜ', 'ㅗ']], [/^ou/, ['ㅏㅜ', 'ㅜ', 'ㅓ']], [/^ow/, ['ㅏㅜ', 'ㅗㅜ']],
  [/^oi|^oy/, ['ㅗㅣ']], [/^au|^aw/, ['ㅗ']], [/^ew/, ['ㅣㅜ', 'ㅜ']], [/^ue/, ['ㅜ']], [/^ui/, ['ㅜ', 'ㅣ']], [/^ie/, ['ㅣ', 'ㅏㅣ']], [/^i(?=nd|ld)/, ['ㅏㅣ', 'ㅣ']],
  [magic('a'), ['ㅔㅣ']], [magic('i'), ['ㅏㅣ']], [magic('o'), ['ㅗㅜ', 'ㅗ']], [magic('u'), ['ㅜ', 'ㅣㅜ']], [magic('e'), ['ㅣ']],
  [/^le$/, ['ㄹ'], (p) => !/[aeiou]/.test(p)], [/^ed$/, ['ㄷ', 'ㅌ'], (p, s, syl) => syl > 1 && !/[aeiou]/.test(p)], [/^es$/, ['ㅈ', 'ㅅ'], (p) => p && !/[aeiou]/.test(p)],
  [/^e$/, [''], (p, s, syl, w) => w.length > 2 && !/[aeiou]/.test(p)],
  [/^y(?=[aeiou])/, ['ㅣ']], [/^y$/, ['ㅏㅣ'], (p, s, syl) => syl <= 1], [/^y/, ['ㅣ']],
  [/^a/, ['ㅓ', 'ㅏ'], (p, s, syl, w, i) => i === 0 && syl >= 2], [/^a/, ['ㅏ', 'ㅔ']], [/^e/, ['ㅔ']], [/^i/, ['ㅣ']], [/^o/, ['ㅏ', 'ㅗ']], [/^u/, ['ㅓ', 'ㅜ']],
  [/^c(?=[eiy])/, ['ㅅ']], [/^c/, ['ㅋ']], [/^g(?=[eiy])/, ['ㅈ', 'ㄱ']], [/^g/, ['ㄱ']], [/^j/, ['ㅈ']], [/^s(?=[aeiouy])/, ['ㅅ', 'ㅈ'], (p) => /[aeiouy]/.test(p)],
  [/^s$/, ['ㅅ', 'ㅈ']], [/^s/, ['ㅅ']], [/^z/, ['ㅈ']], [/^h$/, [''], (p) => /[aeiou]/.test(p)], [/^h/, ['ㅎ']], [/^w/, ['ㅜ']], [/^r(?=[aeiouy])/, ['ㄹ']], [/^r/, ['']],
  [/^l/, ['ㄹ']], [/^v/, ['ㅂ']], [/^f/, ['ㅍ']], [/^p/, ['ㅍ']], [/^b/, ['ㅂ']], [/^d/, ['ㄷ']], [/^t/, ['ㅌ']], [/^k/, ['ㅋ']], [/^m/, ['ㅁ']], [/^n/, ['ㄴ']]
];
// 영어 낱말 → 소리 기호 문자열 여러 개 (첫 번째가 가장 그럴듯)
function g2p(word) {
  const w = word.toLowerCase().replace(/[^a-z]/g, '').replace(/([bcdfghjklmnpqrstvwxz])\1+/g, '$1');
  const syl = (w.match(/[aeiouy]+/g) || []).length;
  const segs = [];
  for (let i = 0; i < w.length;) {
    const s = w.slice(i), p = w[i - 1] || '';
    const r = RULES.find(([re, , pred]) => { const m = re.exec(s); return m && m[0].length && (!pred || pred(p, s, syl, w, i)); });
    if (!r) { i++; continue; }
    i += r[0].exec(s)[0].length;
    segs.push(r[1]);
  }
  const base = segs.map((a) => a[0]);
  const out = new Set([base.join('')]);
  const amb = segs.map((a, i) => (a.length > 1 ? i : -1)).filter((i) => i >= 0);
  for (const i of amb) for (const alt of segs[i].slice(1)) out.add(base.map((b, k) => (k === i ? alt : b)).join(''));
  const first = amb.slice(0, 4);
  for (let x = 0; x < first.length; x++) for (let y = x + 1; y < first.length; y++) {
    for (const ax of segs[first[x]].slice(1)) for (const ay of segs[first[y]].slice(1)) out.add(base.map((b, k) => (k === first[x] ? ax : k === first[y] ? ay : b)).join(''));
  }
  return [...out].slice(0, 24);
}

// -in' 꼴: -ing로 끝나는 낱말(진행형)에서 g를 뗀 말. thing·king·ring 같이 -ing가 그냥 낱말인 것은 뺀다 (nothing·something은 들어간다)
const NOT_PARTICIPLE = /^(thing|king|ring|sing|bring|wing|spring|string|sting|swing|ceiling|being|during|bling|cling|fling|sling|ping|zing)s?$/;
const inForm = (w) => (/^[a-z]+ing$/.test(w) && w.length > 4 && !NOT_PARTICIPLE.test(w) ? w.slice(0, -1) : '');
const INSET = new Set(); // 만들어 둔 -in' 꼴 낱말 (build() 뒤에 채워진다)

// ── 표 만들기 (처음 쓸 때 한 번) ──
let MAPS = null;
let MAXLEN = 1;
function build() {
  MAPS = [null, new Map(), new Map(), new Map(), new Map()];
  const add = (jamo, word, rank, over) => {
    for (let t = 1; t <= 4; t++) {
      const k = norm(jamo, t);
      if (!k || !/[ㅏㅓㅗㅜㅣㅔ]/.test(k) || (t === 3 && k.length < 2) || (t === 4 && k.length < 3)) continue;
      const m = MAPS[t];
      const e = m.get(k) || m.set(k, []).get(k);
      if (!e.some((x) => x.w === word)) e.push({ w: word, r: rank + (over ? 0 : 300) });
    }
  };
  const all = [...WORDS, ...Object.keys(OV).filter((w) => !WORDS.includes(w))];
  const have = new Set(all);
  const jamosOf = (word) => [...(OV[word] || '').split(/\s+/).filter(Boolean).map(toJamo), ...g2p(word)];
  all.forEach((word, rank) => {
    for (const ko of (OV[word] || '').split(/\s+/)) if (ko) add(toJamo(ko), word, rank, true);
    for (const j of g2p(word)) add(j, word, rank, false);
  });
  // g를 떼고 부르는 -in' 꼴 (begging → beggin, running → runnin, nothing → nothin): 한글 표기는 …인/…닌/…빈 (으·이 흡수는 소리 기호에서 같아진다)
  all.forEach((word, rank) => {
    const inf = inForm(word);
    if (!inf) return;
    INSET.add(inf);
    const r = rank + 0.5;
    for (const j of jamosOf(word)) if (/ㅣㅇ$/.test(j)) add(j.slice(0, -1) + 'ㄴ', inf, r, false); // 러닝 → 러닌 (받침 ㅇ → ㄴ)
    // 밑동 + 인: cry+in → 크라이인, love+in → 러빈, run+in → 러닌
    const stem = word.slice(0, -3);
    const bases = new Set([stem, stem + 'e', /([bcdfghjklmnpqrstvwxz])\1$/.test(stem) ? stem.slice(0, -1) : '']);
    for (const b of bases) if (b && b.length >= 2 && (have.has(b) || OV[b])) for (const j of jamosOf(b)) add(j + 'ㅣㄴ', inf, r + 0.2, false);
  });
  for (let t = 1; t <= 4; t++) for (const e of MAPS[t].values()) e.sort((a, b) => a.r - b.r);
}
const ready = () => { if (!MAPS) build(); };

// 한글 한 덩어리 → 영어 후보들 [{w, tier, i}] (없으면 [])
function lookup(tok) {
  ready();
  const j = toJamo(tok);
  if (!j) return [];
  const out = [];
  for (let t = 1; t <= 4; t++) {
    if (t >= 3 && out.length) break;
    const k = norm(j, t);
    if (!k || !/[ㅏㅓㅗㅜㅣㅔ]/.test(k) || (t === 3 && k.length < 2) || (t === 4 && k.length < 3)) continue;
    const e = MAPS[t].get(k);
    if (e) for (const x of e) if (!out.some((y) => y.w === x.w)) out.push({ w: x.w, tier: t, i: out.length });
  }
  return out.slice(0, 5);
}

// 붙여 쓴 덩어리를 낱말 2~4개로 쪼개기: 조각이 적고 소리가 정확할수록 좋다
function splitChunk(s, maxParts = 9) {
  const n = s.length;
  const best = Array.from({ length: n + 1 }, () => null);
  best[0] = { cost: 0, parts: [] };
  for (let i = 0; i < n; i++) {
    if (!best[i] || best[i].parts.length >= maxParts) continue;
    for (let L = 1; L <= Math.min(7, n - i); L++) {
      const c = lookup(s.slice(i, i + L)).filter((x) => x.tier <= 2);
      if (!c.length) continue;
      const cost = best[i].cost + 1 + (L === 1 ? 0.8 : 0) + (c[0].tier - 1) * 0.4;
      if (!best[i + L] || cost < best[i + L].cost) best[i + L] = { cost, parts: [...best[i].parts, c] };
    }
  }
  return best[n] && best[n].parts.length > 1 ? best[n].parts : null;
}

// ── 같은 소리 낱말 가리기: 자주 같이 나오는 짝에 점수 ──
const PAIRS = new Set(`i'm so|you're so|it's so|he's so|she's so|that's so|we're so|they're so|i'm not|you're not|it's not|don't you|i've been|you've been|we've been|i'd say|it's time|that's why|let's go|let's dance|it up|light it|light up|make it|take it|give it|get it|in it|is it|of it|let it|do it|love it|take it|turn it|on it|hey jude|to the|in the|on the|of the|for the|all the|at the|with the|i want|i know|i love|i need|i feel|i think|i just|at night|at home|at last|at all|at first|at the|at least|at once|at times|at me|at you|look at|looking at|stare at|laugh at|smile at|good at|stay at|i can't|i don't|i wanna|i gotta|i got|i have|i am|i'm|i will|i said|i see|i get|i was|i could|i never|i still|i miss|i hate|i like|you know|you are|you're|you can|you want|you got|you and|and i|and you|and the|want to|going to|have to|need to|trying to|like a|like you|like the|love you|love me|tell me|let me|give me|take me|show me|hold me|call me|make me|help me|kiss me|save me|leave me|me too|you too|me and|me now|not me|don't care|don't know|don't wanna|don't you|don't want|don't need|don't let|can't stop|can't help|can't get|can't be|can't live|never gonna|gonna be|gonna get|gonna make|gonna know|wanna be|wanna know|wanna go|wanna see|wanna spend|wanna dance|about the|about you|about me|about it|care about|think about|talk about|know about|only one|the only|the one|no one|one more|one thing|every time|every day|every night|all night|all day|all my|all your|all i|right now|right here|right there|here we|here i|here with|there is|there was|there are|over there|in there|out there|is that|that i|that you|that is|that was|is it|is the|it is|it was|what i|what you|what is|when i|when you|if you|if i|so much|too much|too late|too long|too far|too many|my heart|my love|my life|my mind|my eyes|my own|your love|your heart|your eyes|your name|our love|their own|the time|the night|the day|the way|the world|the same|the end|the sky|the sun|the moon|the dark|the light|the rain|the fire|the best|the last|the first|a little|a lot|a long|a new|a day|a man|a girl|a boy|an eye|the eye|my eye|your eye|one by one|two of|the two|for two|got to|got the|got you|got me|got a|gotta get|left behind|left here|left me|has left|have left|time to|time i|time you|spend it|spend the|spend my|spend your|spend time|even if|even though|even when|even now|even the|even know|and now|now i|now you|now that|now we|know that|know what|know how|know why|know it|know you|know me|know i|know the|know there|thing i|thing is|thing about|only thing|one thing|that i|that is`.split('|'));

// ── 같은 소리 낱말 고르기: 앞뒤 낱말을 보고 점수를 준다 (라이트 → write / right / light 처럼) ──
const WS = (x) => new Set(x.split(/\s+/));
const STRONG_V = WS("can't can won't will would could should don't doesn't didn't couldn't wouldn't shouldn't to never gonna wanna gotta must may might cannot please ain't");
const SUBJ = WS('i you we they and');
const WRITE_NEXT = WS('a an one my your me you this that it songs song letter letters down about the them poems words his her our their these those another some something anything nothing each every');
const RIGHT_PREV = WS("all that's it's you're he's she's is was be not so just get got make do did am are exactly quite");
const RIGHT_NEXT = WS('now here there away back next time thing by beside where about');
const FAST_PREV = WS('beats beat move moving moves run running runs too so go going goes drive driving live living think thinking falling fall grow growing ride riding how as way time');
const PAST_PREV = WS('the a my your our their his her in of from into over');
const LET_PREV = WS("never don't can't to will won't gonna wanna gotta i you we they please just didn't couldn't and me");
const LET_NEXT = WS('go me you him her us them it this that my your the there be down out in off');
const LETS_NEXT = WS('go get dance stay run make start take try do see forget fall leave fly talk say pretend not stop keep rock party celebrate just never find hold play sing have end');
const ARE_NEXT = WS('right so the my your not a an all just still never gonna going only here there ready sure wrong beautiful too very no one mine alone free gone always coming looking making');
const AT_NEXT = WS('night home last all first the least once times me you');
const AT_PREV = WS('look looking stare staring laugh laughing smile smiling good stay wait waiting arrive here');
const TOO_NEXT = WS('much late long far many little young bad good hard fast soon deep high low slow tired proud early busy scared afraid real');
const AUX_NEXT = WS("can't can don't will would could am i'm gonna wanna never won't you we they it's");
function pairBonus(a, b) {
  let v = PAIRS.has(`${a} ${b}`) ? -0.9 : 0;
  const sv = STRONG_V.has(a), sj = SUBJ.has(a);
  if (b === 'write') v -= sv ? 1.6 : sj ? 0.9 : 0;
  if (a === 'write' && WRITE_NEXT.has(b)) v -= 1.4;
  if (b === 'right' && RIGHT_PREV.has(a)) v -= 1.3;
  if (a === 'right' && RIGHT_NEXT.has(b)) v -= 1.3;
  if (b === 'see') v -= sv ? 1.2 : sj ? 1 : 0;
  if ((b === 'she' || b === 'he') && (sv || sj) && a !== 'and') v += 1;
  if (b === 'eat' || b === 'breathe') v -= sv ? 1.4 : 0;
  if (b === 'fast' && FAST_PREV.has(a)) v -= 1.4;
  if (b === 'past' && PAST_PREV.has(a)) v -= 1.2;
  if (a === 'too' && TOO_NEXT.has(b)) v -= 1.4;
  if (a === 'to' && TOO_NEXT.has(b) && b !== 'much') v += 0; 
  if (a === 'at' && AT_NEXT.has(b)) v -= 1.6;
  if (b === 'at' && AT_PREV.has(a)) v -= 1.4;
  if (b === 'let') v -= LET_PREV.has(a) ? 1.4 : 0;
  if (a === 'let' && LET_NEXT.has(b)) v -= 1.2;
  if (b === "let's" && LET_PREV.has(a)) v += 2;
  if (a === "let's" && LETS_NEXT.has(b)) v -= 1.4;
  if (b === 'are' && (a === 'you' || a === 'we' || a === 'they')) v -= 0.6;
  if (a === 'are' && ARE_NEXT.has(b)) v -= 0.9;
  if ((a === 'a' || a === 'are') && AUX_NEXT.has(b)) v += 2;
  return v;
}

// 소리 → 영어 줄 (가장 좋은 길 + 한 곳만 바꾼 길)
function chooseWords(slots) {
  const run = (ban) => {
    // slots[i] = [{w, cost}] / ban: {i: 후보 번호}
    const dp = slots.map(() => []);
    slots.forEach((opts, i) => {
      dp[i] = opts.map((o, k) => {
        if (ban && ban.i === i && ban.k === k) return { cost: Infinity, from: -1 };
        const own = o.cost;
        if (i === 0) return { cost: own, from: -1 };
        let bestC = Infinity, from = -1;
        dp[i - 1].forEach((p, pk) => {
          const pair = pairBonus(slots[i - 1][pk].w, o.w);
          const c = p.cost + own + pair;
          if (c < bestC) { bestC = c; from = pk; }
        });
        return { cost: bestC, from };
      });
    });
    const last = dp.length - 1;
    let k = dp[last].reduce((b, x, i) => (x.cost < dp[last][b].cost ? i : b), 0);
    const picks = [];
    for (let i = last; i >= 0; i--) { picks[i] = k; k = dp[i][k].from; }
    return picks;
  };
  const a = run(null);
  const best = a.map((k, i) => slots[i][k].w);
  const alts = [];
  // 가장 헷갈리는 자리(다른 후보가 가장 가까운 자리) 하나를 바꾼 길
  let pick = null;
  slots.forEach((opts, i) => { if (opts.length > 1 && !opts[0].fixed) { const gap = opts.filter((_, k) => k !== a[i]).reduce((m, o) => Math.min(m, o.cost), Infinity) - opts[a[i]].cost; if (!pick || gap < pick.gap) pick = { i, gap }; } });
  if (pick && pick.gap < 1.6) { const b = run({ i: pick.i, k: a[pick.i] }); const w = b.map((k, i) => slots[i][k].w); if (w.join(' ') !== best.join(' ')) alts.push(w); }
  return { best, alts };
}

const HANGUL = /^[가-힣]+$/;
const LATIN = /^[a-z][a-z'’-]*$/i;
const KO_PART = /(?:[가은는을를의에도만]|으로|에서|에게|처럼|까지|부터|(?<!아|에|오|바|데|테|웨|레|메|세|케|헤|페|게|네|베|스|라|마|사|타|하|와|파|차|리|디|티|니|미|키|피|시|비)이)$/;
const KO_END = /(하[는든길게고며면지]|하$|[았었했][어다던고]|[는은]데|니까|[을를]$|[요죠다]$)/;
const SHORT_OK = new Set(['더', '아', '투', '유', '미', '노', '위', '히', '쉬', '이', '두', '고', '비', '씨', '디', '어', '앤', '온', '인', '업', '올', '오', '예', '헤이', '하이', '바이', '마이', '앰', '잇', '웃', '이즈']);


// ── 줄임말 (I'm · don't · gonna …) ──
// [영어, 다른 뜻(헷갈리는 말), 갈래, 또렷한 표기들, 한국어/다른 영어 낱말과 헷갈리는 표기들]
// 헷갈리는 표기는 같은 줄에 또렷한 영어가 2개 이상 있을 때만 바꾼다. 갈래가 있는 말은 다음/앞 낱말을 보고 뜻을 고른다.
const CT_DEF = [
  ["i'm", '', '', '아임 아이엠 아이므 아이ㅁ', ''], ["i'm", 'arm', 'am', '', '암 암므'],
  ["i've", '', '', '아입 아이ㅂ', '아이브'], ["i'll", '', '', '아일 아이을 아이르 아이ㄹ', ''], ["i'd", '', '', '아이드 아이ㄷ', '아잇'],
  ["you're", 'your', 'poss-c', '유어 유얼 유아 유알 유어르 유어ㄹ', ''], ["you've", '', '', '유브 유입', ''], ["you'll", '', '', '유을 유ㄹ', '유일'], ["you'd", '', '', '유드 유ㄷ', ''],
  ["he's", 'his', 'poss-c', '히즈', '히스'], ["she's", '', '', '쉬즈', '쉬스'], ["it's", 'its', 'poss-c', '이츠 잇츠 잇스 잇ㅅ', ''],
  ["that's", '', '', '댓츠 뎃츠 대츠 댓스 뎃스 대스', ''], ["that's", 'that', 'thats', '', '댓 뎃'], ["there's", '', '', '데어즈 데얼즈 데어스 데얼스', ''], ["here's", '', '', '히어즈 히얼즈 히어스 히얼스', ''],
  ["what's", '', '', '왓츠 웟츠 와츠 왓스 웟스', ''], ["where's", '', '', '웨어즈 웨얼즈 웨어스 웨얼스', ''], ["who's", '', '', '후즈', '후스'], ["how's", '', '', '하우즈', '하우스'],
  ["let's", '', '', '렛츠 렛스', '레츠 레스'], ["we're", '', '', '위어 위아 위알 위얼', ''], ["they're", 'their', 'poss-c', '데이어 데이아 데이얼 데이알', ''],
  ["we've", '', '', '위브 위입', ''], ["they've", '', '', '데이브 데이입', ''], ["we'll", '', '', '위일 위을 위ㄹ', ''], ["they'll", '', '', '데이일 데이을', '데일'],
  ["don't", '', '', '돈트 도운트 도운 던트 돈ㅌ', '돈'], ["doesn't", '', '', '더즌트 더즌ㅌ', '더즌'], ["didn't", '', '', '디든트 디든ㅌ', '디든'],
  ["can't", '', '', '캔트 칸트 캐ㄴ트 캔ㅌ', ''], ["can", "can't", 'cant', '', '캔'], ["couldn't", '', '', '쿠든트 쿠던트 쿠든ㅌ', '쿠든'],
  ["won't", 'want', 'wont', '', '원트'], ["won't", '', '', '우온트 워운트 우운트 원ㅌ트', ''], ["wouldn't", '', '', '우든트 우던트', '우든'], ["shouldn't", '', '', '슈든트 슈던트', '슈든'],
  ["isn't", '', '', '이즌트 이즌ㅌ', '이즌'], ["aren't", '', '', '아렌트 아른트 알은트', '아렌'], ["wasn't", '', '', '워즌트 와즌트', '워즌'], ["weren't", '', '', '워른트', '위런트'],
  ["haven't", '', '', '해븐트', '해븐'], ["hasn't", '', '', '해즌트', '해즌'], ["hadn't", '', '', '해든트', '해든'], ["ain't", '', '', '에인트', '에인'], ['eight', "ain't", 'eight', '', '에이트'],
  ['there', "they're", 'there', '', '데어'], ['gonna', '', '', '고너 거너 고너ㄴ 가너', '고나 가나 거나'], ['wanna', '', '', '워너 워나 원나 와나 원너', ''], ['gotta', '', '', '가타 갓타 가러 가따 갓터 가터', '가라'],
  ['gimme', '', '', '김미 기므', '기미'], ['lemme', '', '', '레미 렘미 레므', ''], ['tryna', '', '', '트라이나 트롸이나 츄라이나 쥬라이나 트라이너', ''],
  ['kinda', '', '', '카인다 카인더', '카이다'], ['sorta', '', '', '소타 소르타 쏘타 소터', ''], ['outta', '', '', '아웃타 아웃터', '아우타 아우터'],
  ['cause', '', '', '커즈 코즈 커스 코오즈 컬즈 커우즈', ''], ['bout', '', '', '바웃 바우트', ''], ['til', '', '', '틸', ''], ['them', '', '', '', '뎀']
];
const CONTR = new Map();
for (const [w, alt, kind, strong, weak] of CT_DEF) {
  for (const k of strong.split(/\s+/)) if (k && !CONTR.has(k)) CONTR.set(k, { w, alt, kind, weak: false });
  for (const k of weak.split(/\s+/)) if (k && !CONTR.has(k)) CONTR.set(k, { w, alt, kind, weak: true });
}
const hasStrongCt = (toks) => toks.some((t) => { const c = CONTR.get(t); return c && !c.weak; });
const W = (s) => new Set(s.split(/\s+/));
const ING_NOT = /^(thing|king|ring|sing|bring|wing|spring|string|sting|swing|everything|nothing|something|anything|morning|evening|ceiling|darling)s?$/;
const isIng = (w) => w.length > 4 && /ing$/.test(w) && !ING_NOT.test(w);
// 뒤에 오면 "you are / he is" 쪽 (줄임말) · 명사가 오면 "your / his" 쪽 (소유)
const CT_AFTER = W('not so the a an all just still never always only gonna going too very here there now really almost already my our your his her their this that what who how where when as like in on at out up down away alone ready sure right wrong beautiful happy sad lonely scared afraid tired gone dead alive free fine good bad strong weak blue cold hot sorry mine yours the one nothing no everything');
const NOUN_AFTER = W('heart love eyes eye name world life mind soul body face hand hands arms hair lips voice home house door way light dream dreams smile kiss kisses tears tear song music mother father mom dad friend friends girl boy baby babe man woman fire sky sun moon star stars night day time money gold diamond king queen lady lover heaven angel devil word words story place side mouth skin touch fear pain hope truth lie lies wings wing hands feet arms head back');
const WANT_NEXT = W('to you me it him her us them a the some more my your our his their this that what something nothing everything anything someone another one all no any your');
const WONT_NEXT = W('be go leave stop say let give take make see know find tell stay run cry hold lose forget change fall break bring call wait love hurt die live work try come get put turn walk fly sleep dance sing quit move miss need help believe hide lie fight cry');
const ARM_PREV = W('my your his her the our their an one left right broken strong open of in on with around');
const THATS_NEXT = W('not why all what how where when right okay enough so true over it a');
const THAT_PREV = W('know say said think hope so see mean believe sure hear feel wish is was now thought knew told show find found');
const POSS_PREV = W('be to for with of in on at from by about into without over under');
const THEYRE_NEXT = W('not so all just still never always too very gone ready gonna going alone coming');
const AINT_NEXT = W('no nothing nobody gonna got never a like nobody without more');
const AINT_PREV = W('i you we they he she it that there who nobody');
// 뜻 고르기: true면 두 번째(alt) 뜻
function ctPickAlt(ct, prev, next) {
  const n = next || '', p = prev || '';
  switch (ct.kind) {
    case 'poss-c': // you're / your (기본: 줄임말, "your"는 명사 앞에서만)
      if (POSS_PREV.has(p)) return true; // be your / to your / with your
      if (isIng(n) || CT_AFTER.has(n)) return false;
      return NOUN_AFTER.has(n);
    case 'am': return ARM_PREV.has(p);
    case 'wont': return WANT_NEXT.has(n) ? true : WONT_NEXT.has(n) ? false : true;
    case 'there': return isIng(n) || THEYRE_NEXT.has(n); // 데어 = there (기본) / they're
    case 'thats': return !(THATS_NEXT.has(n) && !THAT_PREV.has(p)); // 댓/뎃: 뒤에 not·why… 가 오면 that's
    case 'cant': return false; // 기본: can (두 번째 줄에서 can't)
    case 'eight': return AINT_PREV.has(p) || AINT_NEXT.has(n);
    default: return false;
  }
}

// 한글로 적은 영어 줄 → { words, coverage, converted, total, lines }
// isKorean(tok): 진짜 한국어 낱말·토씨 같은 말이면 true (그런 말은 영어로 바꾸지 않는다 — 영어 줄이 확실할 때만 짧은 말을 바꾼다)
export function convertEnglish(lyric, isKorean = () => false, legacy = () => null) {
  const toks = String(lyric || '').split(/\s+/).map((t) => t.replace(/^[^가-힣A-Za-z]+|[^가-힣A-Za-z'’]+$/g, '')).filter(Boolean);
  const total = toks.length;
  // -in' 꼴(베긴·러닌·크라이인)이 또렷하게 들어 있으면 줄임말처럼 짧은 줄도 바꾼다
  const inStrong = toks.some((t) => HANGUL.test(t) && !CONTR.has(t) && !isKorean(t) && lookup(t).some((c) => INSET.has(c.w) && c.tier <= 2));
  const ctStrong = hasStrongCt(toks) || inStrong;
  if (total < 1 || (total < (ctStrong ? 2 : 3) && !toks.some((t) => HANGUL.test(t) && t.length >= 6)) || !toks.some((t) => HANGUL.test(t))) return null;
  // 1차: 한국어 같지 않은 말만 (2음절 이상 또는 표에 확실히 있는 말)
  const info = toks.map((t) => {
    if (!HANGUL.test(t)) return { t, latin: LATIN.test(t), cands: [] };
    const ct = CONTR.get(t);
    if (ct) return { t, ct, kor: false, cands: [{ w: ct.w, tier: 1 }], sure: !ct.weak, multi: !ct.weak };
    const kor = isKorean(t) || (t.length >= 3 && (KO_END.test(t) || KO_PART.test(t)));
    let cands = lookup(t);
    let parts = null;
    if (!cands.length && t.length >= 4 && !kor) parts = splitChunk(t);
    // 옛 낱말 표(song-translit.js)에 있으면 그것을 믿는다 (규칙이 느슨하게만 맞출 때도)
    const lg = !kor && (!cands.length || cands[0].tier > 2) ? legacy(t) : null;
    if (lg) { parts = lg.map((w) => [{ w, tier: 1 }]); cands = []; }
    const strict = cands.length > 0 && cands[0].tier <= (t.length < 2 ? 1 : 2);
    if (!strict && !parts && cands.length) cands = cands.map((c) => ({ ...c, loose: true }));
    return { t, kor, cands, parts, legacy: Boolean(lg), sure: !kor && (strict || Boolean(lg) || Boolean(parts && t.length >= 6)), multi: !kor && t.length >= 2 && (strict || Boolean(lg) || Boolean(parts && t.length >= 6)) };
  });
  // 헷갈리는 줄임말 표기(암·돈·원트…)는 또렷한 영어가 2개 이상 있는 줄에서만 줄임말로 본다. 아니면 옛 방식대로 낱말 표에서 찾는다.
  const sure0 = info.filter((x) => x.sure).length;
  for (const x of info) if (x.ct && x.ct.weak) {
    if (sure0 >= 2) { x.sure = true; x.multi = true; } else { x.ct = null; x.kor = isKorean(x.t); x.cands = lookup(x.t); x.sure = x.cands.length > 0 && x.cands[0].tier <= (x.t.length < 2 ? 1 : 2); x.multi = false; }
  }
  const sureN = info.filter((x) => x.sure).length;
  const latinN = info.filter((x) => x.latin).length;
  const koN = info.filter((x) => x.kor && !SHORT_OK.has(x.t)).length;
  const englishLine = koN / total < 0.25 && sureN >= (ctStrong ? 2 : 3) && info.filter((x) => x.multi).length >= 2 && (sureN + latinN) / total >= 0.45;
  const slots = [], idx = [], ctSlot = [];
  const out = []; // 칸마다 영어 낱말 칸 목록
  for (const x of info) {
    let opts = null;
    if (x.latin) opts = [{ w: x.t.toLowerCase(), cost: 0, fixed: true, latin: true }];
    else if (x.ct) opts = [{ w: x.ct.w, cost: 0, fixed: true }];
    else if (x.parts && (x.legacy || englishLine || x.t.length >= 6)) { // 붙여 쓴 말은 조각마다 가장 앞 후보
      for (const p of x.parts) { slots.push(p.slice(0, 3).map((c, k) => ({ w: c.w, cost: k * 0.6 + (c.tier - 1) * 0.4 }))); idx.push(x.t); ctSlot.push(null); }
      out.push({ t: x.t, n: x.parts.length, conv: true });
      continue;
    } else if (x.cands.length && (x.sure || (englishLine && (!x.kor || SHORT_OK.has(x.t))))) {
      opts = x.cands.slice(0, 4).map((c, k) => ({ w: c.w, cost: k * 0.6 + (c.tier - 1) * 0.4 }));
    } else if (x.cands.length && x.kor === undefined) opts = null;
    if (opts) { slots.push(opts); idx.push(x.t); ctSlot.push(x.ct || null); out.push({ t: x.t, n: 1, conv: !x.latin, latin: x.latin }); }
    else out.push({ t: x.t, n: 0, conv: false });
  }
  if (!slots.length) return null;
  // 바뀌지 않은 말이 사이에 끼면 앞뒤를 끊어 따로 고른다 (짝 점수가 엉뚱하게 이어지지 않게)
  const { best: best0, alts: alts0 } = chooseWords(slots);
  // 줄임말 뜻 고르기 (앞뒤 낱말을 보고). flip이면 반대 뜻으로 (두 번째 줄용)
  const hasAmb = ctSlot.some((c) => c && c.alt);
  const hasCant = ctSlot.some((c) => c && c.kind === 'cant');
  const resolve = (words, flip) => (hasAmb ? words.map((w, i) => { const c = ctSlot[i]; if (!c || !c.alt) return w; const f = Boolean(flip) && (!hasCant || c.kind === 'cant'); return ctPickAlt(c, words[i - 1], words[i + 1]) !== f ? c.alt : w; }) : words);
  const best = resolve(best0), alts = alts0.map((a) => resolve(a));
  const flipped = hasAmb ? resolve(best0, true) : null;
  const render = (words) => {
    let p = 0;
    return out.map((o) => (o.n ? words.slice(p, (p += o.n)).join(' ') : o.t)).join(' ');
  };
  const converted = out.filter((o) => o.conv).reduce((a, o) => a + o.n, 0);
  const latinC = out.filter((o) => o.latin).length;
  const words = out.reduce((a, o) => a + Math.max(1, o.n), 0);
  const coverage = (converted + latinC) / words;
  const lines = [render(best), ...(flipped ? [render(flipped)] : []), ...alts.map(render)].filter((v, i, a) => a.indexOf(v) === i).slice(0, 2);
  // 바뀐 낱말 중 긴 것 6~10개만 이어 붙인 줄 (남은 한글이 섞인 줄은 이쪽이 검색에 낫다)
  const convWords = [];
  { let p = 0; for (const o of out) { const ws = best.slice(p, (p += o.n)); if (o.conv || o.latin) convWords.push(...ws); } }
  let sub = '';
  if (convWords.length >= 4) {
    const keep = convWords.map((w, i) => ({ w, i })).sort((a, b) => b.w.length - a.w.length || a.i - b.i).slice(0, Math.min(10, Math.max(6, convWords.length)));
    sub = keep.sort((a, b) => a.i - b.i).map((x) => x.w).join(' ');
  }
  const ctN = ctSlot.filter(Boolean).length;
  const inN = best.filter((w) => INSET.has(w)).length;
  return { lines, sub, coverage, converted, total: words, hangulWords: converted, ctN, inN };
}

export const _test = { g2p, norm, toJamo, lookup, WORDS };
export const wordCount = () => WORDS.length;
