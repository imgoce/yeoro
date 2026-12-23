/* ── API 호출 함수들 ───────────────────────────────────────────────
   모든 함수는 실패 시 null/[] 반환 — 절대 예외를 밖으로 던지지 않음
   ─────────────────────────────────────────────────────────────────*/

/* 공통 fetch 래퍼 (타임아웃 + 에러 흡수) */
async function safeFetch(url, options={}) {
    try {
        const controller = new AbortController();
        const timer = setTimeout(()=>controller.abort(), API_CONFIG.HTTP_TIMEOUT);
        const res = await fetch(url, {...options, signal:controller.signal});
        clearTimeout(timer);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return await res.json();
    } catch(e) {
        console.warn(`[API] 실패: ${url.substring(0,60)}... (${e.message})`);
        return null;
    }
}

/* 공공데이터 응답에서 item 배열 안전 추출 */
function extractItems(json) {
    try {
        const items = json?.response?.body?.items?.item;
        if (!items) return [];
        return Array.isArray(items) ? items : [items];
    } catch(e) { return []; }
}

/* 관광공사 분류코드(cat2) → 사람이 읽을 수 있는 이름 */
const TOUR_CAT_LABELS = {
    A0101:'자연관광지', A0102:'관광자원',
    A0201:'역사관광지', A0202:'휴양관광지', A0203:'체험관광지', A0204:'산업관광지',
    A0205:'건축/조형물', A0206:'문화시설', A0207:'축제', A0208:'공연/행사',
    A0301:'레포츠', A0302:'육상레포츠', A0303:'수상레포츠', A0304:'항공레포츠',
    A0401:'쇼핑', A0502:'음식점', B0201:'숙박',
};
/* 새 분류코드(lclsSystm) → 이름.
   관광공사가 cat1~3을 비워서 보내므로 이제 이쪽이 기준이다.
   날씨 추천(실내 판별)과 맞춤코스(취향 고르기)가 이 이름을 보고 고르기 때문에,
   비어 있으면 카페·문화시설을 못 찾는다. 앞부분이 긴 코드부터 맞춰 본다. */
const TOUR_LCLS_LABELS = {
    NA:'자연관광지',
    HS01:'역사관광지', HS02:'역사관광지', HS03:'역사관광지 · 종교성지', HS:'역사관광지',
    EX:'체험관광지',
    VE01:'건축/조형물', VE02:'체험관광지 · 테마시설', VE03:'휴양관광지 · 공원', VE04:'관광지 · 거리',
    VE06:'문화시설 · 공연장', VE07:'문화시설 · 전시시설', VE09:'문화시설 · 교육시설', VE12:'문화시설 · 복합문화공간',
    VE:'관광지',
    LS:'레포츠', AC05:'레포츠 · 캠핑', AC:'숙박', SH06:'쇼핑 · 전통시장', SH:'쇼핑',
    FD01:'음식점 · 한식', FD0201:'음식점 · 중식', FD0202:'음식점 · 일식', FD0203:'음식점 · 양식',
    FD03:'음식점 · 간이음식', FD05:'음식점 · 카페', FD:'음식점',
    EV:'축제',
};
function tourCatLabel(it) {
    const lcls = String(it.lclsSystm3 || it.lclsSystm2 || it.lclsSystm1 || '');
    for (let n = 6; n >= 2; n -= 2) {
        const label = lcls.length >= n && TOUR_LCLS_LABELS[lcls.slice(0, n)];
        if (label) return label;
    }
    const code = it.cat2 || (it.cat3||'').slice(0,5);
    return TOUR_CAT_LABELS[code] || '한국관광공사 제공';
}

/* 세종시를 감싸는 사각형 —
   북쪽 소정면(36.72) · 남쪽 금남면(36.40) · 서쪽 장군면(127.08) · 동쪽 부강면(127.38)에
   여유를 조금 둔 값이다. 두 곳에 쓴다.
     ① 관광공사 데이터에 좌표가 잘못 등록된 항목 걸러내기
        (예: 축제 하나가 수천 km 밖으로 찍힘 — 좌표가 null이면 거리 표시·길찾기가 빠진다)
     ② 카카오 로컬 검색을 세종시 영역으로 제한하기 (rect 파라미터) */
const SEJONG_BOUNDS = { minLat: 36.40, maxLat: 36.76, minLng: 127.05, maxLng: 127.42 };
const SEJONG_RECT = [SEJONG_BOUNDS.minLng, SEJONG_BOUNDS.minLat,
                     SEJONG_BOUNDS.maxLng, SEJONG_BOUNDS.maxLat].join(',');

function inSejongBox(lat, lng) {
    return lat >= SEJONG_BOUNDS.minLat && lat <= SEJONG_BOUNDS.maxLat
        && lng >= SEJONG_BOUNDS.minLng && lng <= SEJONG_BOUNDS.maxLng;
}

function sejongCoord(mapy, mapx) {
    const lat = parseFloat(mapy), lng = parseFloat(mapx);
    if (!lat || !lng) return { lat: null, lng: null };
    if (!inSejongBox(lat, lng)) {
        console.warn(`[좌표오류] 세종 범위 밖 좌표라 무시합니다: ${lat},${lng}`);
        return { lat: null, lng: null };
    }
    return { lat, lng };
}

/* 주소가 세종시인지 — 관광공사·카카오·심평원 모두 주소 맨 앞에 시도명을 준다.
   판단할 주소가 없으면 null을 돌려 좌표로 판단하게 넘긴다.
   \b(단어 경계)는 한글에서 동작하지 않으므로 공백/끝으로 직접 끊는다. */
function isSejongAddress(addr) {
    const s = String(addr || '').trim();
    if (!s) return null;
    return /^세종(특별자치시|시)?(\s|$)/.test(s);
}

/* 이 장소가 세종시 안에 있는가 — 주소로 먼저 보고, 주소가 없으면 좌표로 본다.
   세종시 밖은 보여주지 않기로 했으므로 둘 다 없어 확인이 안 되면 뺀다. */
function isInSejong(place) {
    const byAddr = isSejongAddress(place && place.addr);
    if (byAddr !== null) return byAddr;
    if (place && place.lat && place.lng) return inSejongBox(place.lat, place.lng);
    console.warn(`[세종 범위] 주소·좌표가 없어 확인 불가라 제외: ${place && place.name}`);
    return false;
}

/* 관광공사 item 1건 → 여로 표준 장소 객체로 변환 */
function mapTourItem(it) {
    return {
        id:    'tour-'+(it.contentid||it.title),
        name:  (it.title||'').trim(),
        addr:  ((it.addr1||'')+' '+(it.addr2||'')).trim(),
        ...sejongCoord(it.mapy, it.mapx),
        desc:  tourCatLabel(it),
        lcls:  String(it.lclsSystm3||''),   // 새 분류코드 — 쇼핑에서 시장만 고를 때 쓴다
        ctype: String(it.contenttypeid||''),   // 관광타입 — 이용시간·쉬는 날(detailIntro2) 조회에 필요
        tel:   it.tel||'',
        /* 관광공사 사진 주소는 http로 오는데, 안드로이드 앱은 보안 정책상
           http 이미지를 막아 사진이 안 보인다. https로 바꿔서 넘긴다. */
        image: String(it.firstimage||it.firstimage2||'').replace(/^http:\/\//, 'https://'),
        source:'tourapi',
    };
}

/* 관광공사 areaBasedList2 한 페이지 호출 (원본 json 반환) */
function tourApiUrl(contentTypeId, rows, pageNo) {
    return 'https://apis.data.go.kr/B551011/KorService2/areaBasedList2?' +
        new URLSearchParams({
            serviceKey:    API_CONFIG.DATA_GO_KR_KEY,
            numOfRows: rows, pageNo,
            MobileOS:'ETC', MobileApp:'Yero', _type:'json',
            lDongRegnCd: API_CONFIG.TOUR_LDONG_CODE, contentTypeId,
        });
}

/* 쇼핑(38) 중 여행지로 볼 만한 곳만 남긴다.
   세종 쇼핑 22곳 중 19곳이 올리브영·노브랜드 같은 일반 매장(SH04)이라 그대로 넣으면
   관광명소가 매장으로 뒤덮인다. 전통시장(SH06)과 한글상점이 속한 SH05만 쓴다. */
function isTravelShopping(place) {
    return /^SH0[56]/.test(place.lcls || '');
}

/* 국문관광정보 API — contentTypeId: 12=관광지, 14=문화시설, 15=축제, 38=쇼핑, 39=음식점
   세종시(법정동 시도코드 36110)에 "분류된 전체" 데이터를 가져온다 — 다른 지역은 포함되지 않음.
   totalCount를 읽어 페이지를 끝까지 순회하므로 100건이 넘어도 전부 표시된다.
   거리 계산·가까운 순 정렬은 places.js에서 좌표 기반으로 처리한다. */
async function callTourApi(contentTypeId, rows=100) {
    if (!API_CONFIG.DATA_GO_KR_KEY) return null;

    /* 1페이지를 먼저 받아 전체 개수(totalCount)를 확인한다 */
    const first = await safeFetch(tourApiUrl(contentTypeId, rows, 1));
    if (!first) return null;

    const total = parseInt(first?.response?.body?.totalCount, 10) || 0;
    let items = extractItems(first);

    /* 100건(rows)보다 많으면 남은 페이지를 병렬로 모두 받아 이어붙인다 */
    const lastPage = Math.ceil(total / rows);
    if (lastPage > 1) {
        const rest = [];
        for (let p = 2; p <= lastPage; p++) rest.push(safeFetch(tourApiUrl(contentTypeId, rows, p)));
        const pages = await Promise.all(rest);
        pages.forEach(j => { if (j) items = items.concat(extractItems(j)); });
    }

    console.info(`[관광API] contentType ${contentTypeId}: 세종시 전체 ${total}건 중 ${items.length}건 수신`);
    return items.map(mapTourItem).filter(p=>p.name);
}

/* ── 축제 (한국관광공사 searchFestival2) ─────────────────────────────
   지금까지 쓰던 areaBasedList2(축제15)는 행사 기간을 주지 않아서
   이미 끝난 축제까지 섞여 나왔다 ("2025 세종미술주간 갤러리 가는 날" 등).
   축제 전용 API는 시작·종료일을 함께 주므로 올해 열리는 축제만 고를 수 있다.
   ────────────────────────────────────────────────────────────────*/
function festivalUrl(year, pageNo) {
    return 'https://apis.data.go.kr/B551011/KorService2/searchFestival2?' +
        new URLSearchParams({
            serviceKey: API_CONFIG.DATA_GO_KR_KEY,
            numOfRows: 100, pageNo,
            MobileOS:'ETC', MobileApp:'Yero', _type:'json',
            lDongRegnCd: API_CONFIG.TOUR_LDONG_CODE,
            eventStartDate: `${year}0101`,   // 올해 안에 열리는 것만
            eventEndDate:   `${year}1231`,
        });
}

/* 20260912 → "2026.09.12" */
function formatEventDate(raw) {
    const s = String(raw || '');
    if (s.length !== 8) return '';
    return `${s.slice(0,4)}.${s.slice(4,6)}.${s.slice(6,8)}`;
}

/* "축제 · 2026.09.12 ~ 09.14" 처럼 기간이 보이는 설명을 만든다 */
function festivalLabel(it) {
    const from = formatEventDate(it.eventstartdate);
    const to   = formatEventDate(it.eventenddate);
    if (!from) return '축제';
    const shortTo = to && to.slice(0,4) === from.slice(0,4) ? to.slice(5) : to;
    return shortTo ? `축제 · ${from} ~ ${shortTo}` : `축제 · ${from}`;
}

async function callFestivalApi(year = new Date().getFullYear()) {
    if (!API_CONFIG.DATA_GO_KR_KEY) return null;

    const first = await safeFetch(festivalUrl(year, 1));
    if (!first) return null;
    const total = parseInt(first?.response?.body?.totalCount, 10) || 0;
    let items = extractItems(first);

    const lastPage = Math.ceil(total / 100);
    if (lastPage > 1) {
        const rest = [];
        for (let p = 2; p <= lastPage; p++) rest.push(safeFetch(festivalUrl(year, p)));
        (await Promise.all(rest)).forEach(j => { if (j) items = items.concat(extractItems(j)); });
    }

    console.info(`[축제API] ${year}년 세종시 축제 ${total}건 수신`);
    return items.map(it => ({
        ...mapTourItem(it),
        desc: festivalLabel(it),
        eventStart: String(it.eventstartdate || ''),
        eventEnd:   String(it.eventenddate   || ''),
    })).filter(p => p.name);
}

/* 이름에 지난 연도가 박혀 있는 행사를 걸러낸다.
   ("2025 세종미술주간"처럼 이름에 연도가 들어 있는 경우)
   ⚠️ Array.filter에 그대로 넘기면 두 번째 인자로 '인덱스'가 들어와
   연도 비교가 망가진다. 반드시 filter(p => isThisYearEvent(p)) 형태로 쓸 것. */
function isThisYearEvent(place, year = new Date().getFullYear()) {
    const m = String(place.name || '').match(/(19|20)\d{2}/);
    if (!m) return true;              // 연도 표기가 없으면 판단 불가 — 남긴다
    return parseInt(m[0], 10) >= year;
}

/* 카카오맵 검색 결과에서 "진짜 축제"만 남긴다.
   "세종 축제"로 검색하면 축제 자체가 아닌 것들이 함께 나온다.
     · 세종호수공원 축제섬, 국립세종수목원 축제마당 → 공원 시설물
     · 조치원복숭아축제추진위원회               → 단체
     · 톳나라 본점                              → 이름만 걸린 음식점       */
function isFestivalPlace(place) {
    const cat  = String(place.desc || '');
    const name = String(place.name || '');
    if (/음식점|카페|단체,협회|공공기관|공원시설물|숙박|학교/.test(cat)) return false;
    if (/이벤트|페스티벌|축제|공연|행사/.test(cat)) return true;
    return /축제|페스티벌|문화제/.test(name);
}

/* ── 무장애 여행정보 (한국관광공사 KorWithService2) ──────────────────
   여로의 핵심인 "휠체어·유모차로 갈 수 있는 곳"을 실제 데이터로 확인한다.
   ① 목록(areaBasedList2)으로 세종시 무장애 등록 장소를 받고
   ② 각 장소의 상세(detailWithTour2)에서 시설 정보를 가져온다.
      (경사로·출입구·장애인 화장실·엘리베이터·점자블록·수유실 등)
   ────────────────────────────────────────────────────────────────*/
const BARRIER_FREE_LABELS = {
    wheelchair:   ['♿', '휠체어 대여'],
    parking:      ['🅿️', '장애인 주차'],
    route:        ['🛤️', '접근로'],
    exit:         ['🚪', '출입구'],
    elevator:     ['🛗', '엘리베이터'],
    restroom:     ['🚻', '장애인 화장실'],
    braileblock:  ['⠿', '점자블록'],
    helpdog:      ['🦮', '안내견 동반'],
    lactationroom:['🍼', '수유실'],
    stroller:     ['🚼', '유모차 대여'],
    babysparechair:['🪑', '유아용 의자'],
    auditorium:   ['💺', '장애인 관람석'],
    guidehuman:   ['🙋', '안내 도우미'],
    ticketoffice: ['🎫', '매표소 편의'],
    publictransport:['🚌', '대중교통 접근'],
    /* 아래 다섯 가지도 실제로 값이 내려오는데 지금까지 화면에 안 나왔다.
       "의자식 테이블 있음", "점자 핸드레일 설치", "가족 화장실·유아 놀이방 있음"
       처럼 실제로 도움이 되는 안내라서 함께 보여준다. */
    handicapetc:  ['🪑', '의자·테이블'],
    blindhandicapetc:['👁️', '시각장애 편의'],
    brailepromotion: ['📖', '점자 안내물'],
    bigprint:     ['🔠', '큰 글씨 안내'],
    infantsfamilyetc:['👨‍👩‍👧', '가족 편의'],
};

/* 무장애 상세 1건.
   공공데이터포털은 짧은 시간에 몰아서 부르면 429(요청 과다)를 돌려준다.
   그래서 실패하면 잠시 쉬었다가 한 번 더 시도한다. */
async function fetchBarrierFreeDetail(contentId, attempt = 0) {
    const url = 'https://apis.data.go.kr/B551011/KorWithService2/detailWithTour2?' +
        new URLSearchParams({
            serviceKey: API_CONFIG.DATA_GO_KR_KEY,
            MobileOS:'ETC', MobileApp:'Yero', _type:'json', contentId,
        });
    const json = await safeFetch(url);
    if (!json && attempt < 1) {          // 한 번만 더 시도 (뒤에서 도는 작업이라 서두르지 않는다)
        await new Promise(r => setTimeout(r, 500));
        return fetchBarrierFreeDetail(contentId, attempt + 1);
    }
    const items = json?.response?.body?.items;
    if (!items || !items.item) return null;
    const it = Array.isArray(items.item) ? items.item[0] : items.item;
    /* 값이 채워진 항목만 남긴다 (빈 문자열은 '정보 없음') */
    const facts = {};
    Object.keys(BARRIER_FREE_LABELS).forEach(k => {
        const v = (it[k] || '').trim();
        if (v) facts[k] = v;
    });
    return Object.keys(facts).length ? facts : null;
}

/* 세종시 무장애 장소 전체 → { contentId: {시설정보} }
   장소마다 상세를 한 번씩 불러야 해서 70번쯤 호출이 나간다. 자주 바뀌는
   정보가 아니므로 저장해 두고 다시 쓴다 — 앱을 켤 때마다
   같은 요청을 반복하면 공공데이터포털이 429(요청 과다)로 막는다. */
const BARRIER_FREE_CACHE_KEY = 'yeoro_barrierfree_v2';
const BARRIER_FREE_TTL = 24 * 60 * 60 * 1000;   // 하루 — 일부만 받았을 때
const BARRIER_FREE_FULL_DAYS = 7;               // 다 받았으면 일주일 — 자주 바뀌지 않고, 호출 한도도 아낀다

function loadBarrierFreeFromStorage() {
    try {
        const raw = localStorage.getItem(BARRIER_FREE_CACHE_KEY);
        if (!raw) return null;
        const { ts, map, full } = JSON.parse(raw);
        if (Date.now() - ts > BARRIER_FREE_TTL * (full ? BARRIER_FREE_FULL_DAYS : 1)) return null;
        return map;
    } catch (e) { return null; }
}
function saveBarrierFreeToStorage(map, full) {
    try {
        localStorage.setItem(BARRIER_FREE_CACHE_KEY, JSON.stringify({ ts: Date.now(), map, full }));
    } catch (e) { /* 저장공간 부족 — 캐시는 없어도 동작 */ }
}

let _barrierFreeCache = null;

/* 목록 화면에서 부르는 창구.
   ⚠️ 절대 오래 걸리면 안 된다. 상세 조회는 70번이나 나가고 한도(429)에
   걸리면 재시도까지 겹쳐 20초 넘게 걸린다. 예전에는 이걸 기다리느라
   관광명소 목록이 통째로 늦게 떴다.
   그래서 화면에는 이미 가지고 있는 자료(저장분 → 내장 자료)를 바로 주고,
   실제 API는 뒤에서 받아 다음 번을 위해 저장만 해둔다. */
async function loadBarrierFreeMap() {
    if (_barrierFreeCache) return _barrierFreeCache;
    const stored = loadBarrierFreeFromStorage();
    if (stored && Object.keys(stored).length) {
        _barrierFreeCache = { ...barrierFreeFallback(), ...stored };
        return _barrierFreeCache;
    }

    refreshBarrierFreeInBackground();   // 기다리지 않는다
    return barrierFreeFallback();
}

/* 실제 API로 최신 자료를 받아 저장해 둔다 (화면을 기다리게 하지 않음) */
let _barrierFreeRefreshing = false;
async function refreshBarrierFreeInBackground() {
    if (_barrierFreeRefreshing || !API_CONFIG.DATA_GO_KR_KEY) return;
    _barrierFreeRefreshing = true;
    try { await fetchBarrierFreeMapFromApi(); }
    catch (e) { /* 실패해도 내장 자료로 이미 보여주고 있다 */ }
    _barrierFreeRefreshing = false;
}

async function fetchBarrierFreeMapFromApi() {
    const url = 'https://apis.data.go.kr/B551011/KorWithService2/areaBasedList2?' +
        new URLSearchParams({
            serviceKey: API_CONFIG.DATA_GO_KR_KEY,
            numOfRows: 100, pageNo: 1,
            MobileOS:'ETC', MobileApp:'Yero', _type:'json',
            lDongRegnCd: API_CONFIG.TOUR_LDONG_CODE,
        });
    const json = await safeFetch(url);
    const list = extractItems(json);
    if (!list.length) return null;

    /* 상세는 장소마다 한 번씩 불러야 한다.
       동시에 3건씩, 사이에 150ms를 두고 천천히 부른다 —
       한꺼번에 몰아 부르면 서버가 429로 막아 한 곳도 못 받는다.
       앞의 다섯 번이 내리 실패하면 한도에 걸린 것으로 보고 그만둔다. */
    const map = {};
    const queue = list.map(it => String(it.contentid));
    let cursor = 0, failStreak = 0;
    const worker = async () => {
        while (cursor < queue.length && failStreak < 5) {
            const id = queue[cursor++];
            const facts = await fetchBarrierFreeDetail(id);
            if (facts) { map[id] = facts; failStreak = 0; }
            else failStreak++;
            await new Promise(r => setTimeout(r, 150));
        }
    };
    await Promise.all(Array.from({ length: Math.min(3, queue.length) }, worker));

    if (!Object.keys(map).length) {
        console.warn('[무장애] 상세 API를 받지 못했습니다 (내장 자료로 표시 중)');
        return null;
    }
    /* 일부만 받았을 수 있으므로 내장 자료 위에 덮어쓴다 (받은 것이 우선) */
    _barrierFreeCache = { ...barrierFreeFallback(), ...map };
    saveBarrierFreeToStorage(map, Object.keys(map).length >= list.length * 0.8);
    console.info(`[무장애] ${list.length}곳 중 ${Object.keys(map).length}곳 시설정보 수신`);
    applyBarrierFreeToLists(_barrierFreeCache);     // 이미 띄운 목록에도 바로 붙인다
    return map;
}

/* 내장 자료 (barrier-free-data.js). 파일이 없으면 빈 값으로 동작한다.
   실시간 API는 contentid로, 내장 자료는 장소 이름으로 찾으므로
   비교하기 좋게 이름을 다듬어 색인을 만들어 둔다. */
let _barrierFreeFallbackIndex = null;
function barrierFreeFallback() {
    if (typeof BARRIER_FREE_SNAPSHOT === 'undefined') return {};
    if (!_barrierFreeFallbackIndex) {
        _barrierFreeFallbackIndex = {};
        Object.keys(BARRIER_FREE_SNAPSHOT).forEach(name => {
            _barrierFreeFallbackIndex[normalizePlaceName(name)] = BARRIER_FREE_SNAPSHOT[name];
        });
    }
    if (!_barrierFreeCache) _barrierFreeCache = _barrierFreeFallbackIndex;
    return _barrierFreeFallbackIndex;
}

/* 웰니스 관광정보 (한국관광공사 WellnessTursmService)
   국문관광정보와 항목 이름이 다르다 (baseAddr·mapX·mapY·orgImage 등).
   세종에 등록된 곳이 없으면 0건이 오고, 그때는 목록에 아무것도 더해지지 않는다. */
async function callWellnessApi(rows=10) {
    if (!API_CONFIG.DATA_GO_KR_KEY) return null;
    const url = 'https://apis.data.go.kr/B551011/WellnessTursmService/areaBasedList?' +
        new URLSearchParams({
            serviceKey: API_CONFIG.DATA_GO_KR_KEY,
            numOfRows:rows, pageNo:1,
            MobileOS:'ETC', MobileApp:'Yero', _type:'json',
            langDivCd: 'KOR',     // 필수값 — 빠지면 오류가 난다
            lDongRegnCd: API_CONFIG.TOUR_LDONG_CODE,
        });
    const json = await safeFetch(url);
    if (!json) return null;
    const items = extractItems(json);
    console.info(`[웰니스API] 세종시 ${items.length}건 수신`);
    return items.map(it=>({
        id:    'wellness-'+(it.contentId||it.title),
        name:  (it.title||'').trim(),
        addr:  ((it.baseAddr||'')+' '+(it.detailAddr||'')).trim(),
        ...sejongCoord(it.mapY, it.mapX),
        desc:  '🧘 웰니스 힐링 추천 장소',
        tel:   it.tel||'',
        image: String(it.orgImage||it.thumbImage||'').replace(/^http:\/\//, 'https://'),
        source:'wellness',
    })).filter(p=>p.name);
}

/* ── 기상청 초단기실황 (세종시 격자 nx=66, ny=103) ────────────────
   PTY(강수형태): 0없음 · 1비 · 2비/눈 · 3눈 · 5빗방울 · 6빗방울눈날림 · 7눈날림
   T1H(기온℃) · RN1(1시간 강수량mm) · WSD(풍속m/s)
   발표가 매시 40분쯤 나오므로 45분 전 시각의 정시 발표분을 조회한다. */
async function callWeatherNow() {
    if (!API_CONFIG.DATA_GO_KR_KEY) return null;
    const t  = new Date(Date.now() - 45 * 60 * 1000);
    const bd = `${t.getFullYear()}${String(t.getMonth()+1).padStart(2,'0')}${String(t.getDate()).padStart(2,'0')}`;
    const bt = String(t.getHours()).padStart(2,'0') + '00';
    const url = 'https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0/getUltraSrtNcst?' +
        new URLSearchParams({
            serviceKey: API_CONFIG.DATA_GO_KR_KEY,
            numOfRows: 10, pageNo: 1, dataType: 'JSON',
            base_date: bd, base_time: bt,
            nx: API_CONFIG.WEATHER_NX, ny: API_CONFIG.WEATHER_NY,
        });
    const json = await safeFetch(url);
    const items = json?.response?.body?.items?.item;
    if (!items || !items.length) return null;
    const val = c => { const it = items.find(i => i.category === c);
                       return it ? parseFloat(it.obsrValue) : null; };
    const pty = val('PTY') ?? 0;
    const kind = [1,5].includes(pty)     ? 'rain'
               : [2,3,6,7].includes(pty) ? 'snow'   // 비/눈·눈날림도 미끄럼 위험으로 취급
               : 'clear';
    return { temp: val('T1H'), rain1h: val('RN1'), wind: val('WSD'), pty, kind };
}

/* ── 자동차 기준 이동시간·거리 ─────────────────────────────────────
   목록에 보여주는 "🚗 약 N분 (Nkm)"은 길찾기 버튼을 눌렀을 때 열리는
   카카오맵 화면의 값과 반드시 같아야 한다. 그래서 계산도 카카오내비
   (모빌리티) 길찾기 API로 한다. 실시간 교통·신호가 반영된 값이다.

   ⚠️ 다중 목적지 API는 간이 계산이라 길찾기 화면과 거리가 미세하게 어긋난다.
      그래서 길찾기 화면이 쓰는 것과 동일한 '단일 길찾기' API를 장소마다 호출한다.
      결과는 10분간 캐시되므로(places.js) 실제 호출은 자주 일어나지 않는다.

   계산 순서
     ① 카카오 단일 길찾기 — 장소마다 호출 (동시 호출 수 제한)
     ② 카카오 키가 없거나 실패하면 OSRM으로 대체 (그것도 실패하면 직선거리 표시)
   ────────────────────────────────────────────────────────────────*/
const KAKAO_NAVI_CONCURRENCY = 4;    // 동시에 보낼 요청 수
const KAKAO_NAVI_MIN_GAP_MS  = 45;   // 요청 사이 최소 간격 — 너무 몰아서 보내면
                                     // 카카오가 "API limit has been exceeded"로 거절한다
const KAKAO_NAVI_RETRY_MS    = 700;  // 거절당했을 때 잠시 쉬었다 재시도하는 간격

/* 요청을 일정 간격으로 흘려보낸다 (초당 호출 제한 대응) */
let _naviNextSlot = 0;
function naviPace() {
    const now = Date.now();
    const slot = Math.max(now, _naviNextSlot);
    _naviNextSlot = slot + KAKAO_NAVI_MIN_GAP_MS;
    const wait = slot - now;
    return wait > 0 ? new Promise(r => setTimeout(r, wait)) : Promise.resolve();
}

function applyDriveSummary(place, meters, seconds) {
    if (meters == null || seconds == null) return;
    place._driveMin = Math.max(1, Math.round(seconds / 60));
    place._driveKm  = Math.round(meters / 100) / 10;
}

/* 카카오 단일 길찾기 — 길찾기 버튼이 여는 카카오맵 화면과 같은 기준으로 계산한다.
   거리 제한이 없어 먼 장소도 그대로 처리된다. { meters, seconds } 또는 null */
async function kakaoDirections(from, to, attempt = 0) {
    const url = 'https://apis-navi.kakaomobility.com/v1/directions?' +
        new URLSearchParams({
            origin: `${from.lng},${from.lat}`,
            destination: `${to.lng},${to.lat}`,
        });
    await naviPace();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), API_CONFIG.HTTP_TIMEOUT);
    try {
        const res  = await fetch(url, {
            headers: { Authorization: 'KakaoAK ' + API_CONFIG.KAKAO_NAVI_KEY },
            signal: controller.signal,
        });
        const json = await res.json();

        /* 호출이 몰려 거절당하면(code -10) 잠시 쉬었다 한 번 더 시도 */
        if (json?.code === -10 && attempt < 2) {
            await new Promise(r => setTimeout(r, KAKAO_NAVI_RETRY_MS * (attempt + 1)));
            return kakaoDirections(from, to, attempt + 1);
        }
        const route = json?.routes?.[0];
        /* 104 = 출발지와 도착지가 너무 가까움(5m 이내) — 걸어서 바로 가는 거리 */
        if (route?.result_code === 104) return { meters: 0, seconds: 60 };
        if (route?.result_code === 0 && route.summary) {
            return { meters: route.summary.distance, seconds: route.summary.duration };
        }
    } catch (e) {
        /* 네트워크 오류 등 — 값이 없으면 직선거리로 표시된다 */
    } finally {
        clearTimeout(timer);
    }
    return null;
}

async function fetchKakaoDriveSingle(place) {
    const got = await kakaoDirections(userLoc, place);
    if (got) applyDriveSummary(place, got.meters, got.seconds);
}

/* 일정 화면의 "이전 장소 → 다음 장소" 한 구간. 카카오 → OSRM 순으로 묻고,
   둘 다 안 되면 null (화면에는 어림값이 '예상'으로 남는다). */
async function fetchRouteLeg(from, to) {
    let got = API_CONFIG.KAKAO_NAVI_KEY ? await kakaoDirections(from, to) : null;
    let src = 'navi';
    if (!got) {
        const json = await safeFetch('https://router.project-osrm.org/route/v1/driving/' +
            `${from.lng},${from.lat};${to.lng},${to.lat}?overview=false`);
        const route = json?.code === 'Ok' ? json.routes?.[0] : null;
        if (route) { got = { meters: route.distance, seconds: route.duration }; src = 'osrm'; }
    }
    if (!got) return null;
    return { min: Math.max(1, Math.round(got.seconds / 60)), km: Math.round(got.meters / 100) / 10, src };
}

/* 대체 수단: 카카오를 못 쓸 때만 사용 (값이 카카오맵과 다를 수 있음) */
async function fetchDrivingInfoOsrm(places) {
    const CHUNK = 60;   // URL 길이 제한 대비 분할
    for (let i = 0; i < places.length; i += CHUNK) {
        const chunk  = places.slice(i, i + CHUNK);
        const coords = [`${userLoc.lng},${userLoc.lat}`,
                        ...chunk.map(p => `${p.lng},${p.lat}`)].join(';');
        const url = `https://router.project-osrm.org/table/v1/driving/${coords}` +
                    `?sources=0&annotations=duration,distance`;
        const json = await safeFetch(url);
        if (!json || json.code !== 'Ok') return;   // 실패 시 직선거리 폴백 유지
        chunk.forEach((p, idx) => {
            applyDriveSummary(p, json.distances?.[0]?.[idx + 1], json.durations?.[0]?.[idx + 1]);
        });
    }
}

async function fetchDrivingInfo(places) {
    const withCoord = places.filter(p => p.lat && p.lng);
    if (!withCoord.length) return;

    /* 카카오 키가 없으면 대체 수단으로 */
    if (!API_CONFIG.KAKAO_NAVI_KEY) return fetchDrivingInfoOsrm(withCoord);

    /* ① 가까운 곳부터, 동시 호출 수를 제한해가며 개별 조회 */
    const queue = [...withCoord].sort((a, b) => (a._dist ?? Infinity) - (b._dist ?? Infinity));
    let cursor = 0;
    const worker = async () => {
        while (cursor < queue.length) {
            await fetchKakaoDriveSingle(queue[cursor++]);
        }
    };
    await Promise.all(
        Array.from({ length: Math.min(KAKAO_NAVI_CONCURRENCY, queue.length) }, worker));

    /* ② 카카오가 통째로 실패했다면(키 오류·장애) 대체 수단으로 한 번 더 */
    if (!withCoord.some(p => p._driveMin != null)) {
        await fetchDrivingInfoOsrm(withCoord);
    }
}

/* 카카오 로컬 API 공통 헤더.
   브라우저/WebView에서 dapi.kakao.com을 부르면 KA 헤더가 필수다(없으면 401).
   KA 헤더의 origin 값은 카카오 콘솔의 [플랫폼 > Web 사이트 도메인]에 등록돼 있어야 한다. */
function kakaoHeaders() {
    /* 안드로이드 WebView(file://)에서는 location.origin이 유효한 웹 도메인이 아니므로
       카카오 콘솔에 등록된 도메인(KAKAO_WEB_ORIGIN)을 대신 쓴다. */
    const origin = (typeof location !== 'undefined' && /^https?:/.test(location.origin||''))
        ? location.origin
        : (API_CONFIG.KAKAO_WEB_ORIGIN || 'http://localhost:5500');
    return {
        Authorization: 'KakaoAK ' + API_CONFIG.KAKAO_REST_KEY,
        KA: 'sdk/1.0.0 os/javascript lang/ko-KR origin/' + origin,
    };
}

/* 카카오맵 로컬 검색 — 카테고리 코드: FD6=음식점, HP8=병원, AT4=관광명소 */
async function callKakaoCategory(code, size=15, page=1) {
    if (!API_CONFIG.KAKAO_REST_KEY) return null;
    /* 내 위치 반경으로 찾으면 세종 경계 밖(공주·청주·대전)이 섞여 들어온다.
       세종시를 감싸는 사각형(rect)으로 찾고, 주소로 한 번 더 거른다.
       가까운 순 정렬은 places.js가 좌표로 다시 하므로 여기서 필요 없다. */
    const url = 'https://dapi.kakao.com/v2/local/search/category.json?' +
        new URLSearchParams({
            category_group_code: code,
            rect: SEJONG_RECT,
            size: Math.min(size,15), page,
        });
    const json = await safeFetch(url, {headers:kakaoHeaders()});
    if (!json) return null;
    return (json.documents||[]).filter(d=>isSejongAddress(d.address_name) !== false)
                               .map(d=>({
        id:    'kakao-'+d.id,
        name:  d.place_name||'',
        addr:  d.road_address_name||d.address_name||'',
        lat:   parseFloat(d.y)||null,
        lng:   parseFloat(d.x)||null,
        desc:  d.category_name||'카카오맵 제공',
        tel:   d.phone||'',
        placeUrl: d.place_url||'',   // 카카오맵 상세 페이지
        source:'kakao',
    })).filter(p=>p.name);
}

/* ── 관광공사 상세 정보 (KorService2) ───────────────────────────────
   detailIntro2  : 이용시간·쉬는 날·주차·유모차 대여, 음식점은 영업시간·대표메뉴·어린이 놀이방
   detailCommon2 : 소개글·홈페이지 (contentId 외의 값을 보내면 오류가 난다)
   detailInfo2   : 화장실·입장료 등 이용안내
   소개정보는 [정보] 창뿐 아니라 코스를 짤 때도 쓴다 — 쉬는 날인 곳을 빼기 위해서다.
   같은 곳을 되풀이해 묻지 않도록 3일 동안 저장해 둔다.
   ────────────────────────────────────────────────────────────────*/
const TOUR_DETAIL_KEY = 'yeoro_tourdetail_v1';
const TOUR_DETAIL_TTL = 3 * 24 * 60 * 60 * 1000;
const TOUR_DETAIL_MAX = 150;
let _tourDetail = null;            // { 콘텐츠ID: { ts, intro, common } }

function tourDetailStore() {
    if (_tourDetail) return _tourDetail;
    try { _tourDetail = JSON.parse(localStorage.getItem(TOUR_DETAIL_KEY) || '{}') || {}; }
    catch (e) { _tourDetail = {}; }
    Object.keys(_tourDetail).forEach(id => {
        if (Date.now() - _tourDetail[id].ts > TOUR_DETAIL_TTL) delete _tourDetail[id];
    });
    return _tourDetail;
}
function saveTourDetail(id, patch) {
    const store = tourDetailStore();
    store[id] = { ...store[id], ...patch, ts: Date.now() };
    const ids = Object.keys(store);
    if (ids.length > TOUR_DETAIL_MAX) {
        ids.sort((a, b) => store[a].ts - store[b].ts).slice(0, ids.length - TOUR_DETAIL_MAX)
           .forEach(k => delete store[k]);
    }
    try { localStorage.setItem(TOUR_DETAIL_KEY, JSON.stringify(store)); }
    catch (e) { /* 저장공간 부족 — 이번 실행 동안은 메모리에 남는다 */ }
}

/* 관광공사 장소인지, 어떤 타입인지 */
function tourContentId(place) {
    const m = String(place.id || '').match(/^tour-(\d+)$/);
    return m ? m[1] : null;
}
function tourContentType(place) {
    if (place.ctype) return place.ctype;
    const l = place.lcls || '';
    return /^FD/.test(l) ? '39' : /^EV/.test(l) ? '15' : /^VE(06|07|09|12)/.test(l) ? '14'
         : /^(LS|AC05)/.test(l) ? '28' : /^SH/.test(l) ? '38' : '12';
}

/* 관광공사 글에는 <br>·&nbsp; 같은 표시가 섞여 온다 → 순수한 글로 바꾼다 */
function plainText(html) {
    const s = String(html ?? '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '')
        .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
    return s.split('\n').map(x => x.trim()).filter(Boolean).join('\n');
}

function tourDetailUrl(op, params) {
    return `https://apis.data.go.kr/B551011/KorService2/${op}?` + new URLSearchParams({
        serviceKey: API_CONFIG.DATA_GO_KR_KEY, MobileOS: 'ETC', MobileApp: 'Yero', _type: 'json', ...params,
    });
}

/* 타입마다 항목 이름이 달라서(usetime / usetimeculture / opentimefood …) 한 가지로 맞춘다 */
function normalizeIntro(it) {
    const pick = (...keys) => {
        for (const k of keys) { const v = plainText(it[k]); if (v) return v; }
        return '';
    };
    const out = {
        hours:    pick('usetime', 'usetimeculture', 'usetimeleports', 'opentime', 'opentimefood', 'playtime'),
        rest:     pick('restdate', 'restdateculture', 'restdateleports', 'restdateshopping', 'restdatefood'),
        parking:  pick('parking', 'parkingculture', 'parkingleports', 'parkingshopping', 'parkingfood'),
        parkingFee: pick('parkingfee', 'parkingfeeleports'),
        fee:      pick('usefee', 'usefeeleports', 'usetimefestival'),
        stroller: pick('chkbabycarriage', 'chkbabycarriageculture', 'chkbabycarriageleports', 'chkbabycarriageshopping'),
        spend:    pick('spendtime', 'spendtimefestival'),
        firstMenu: pick('firstmenu'),
        menu:     pick('treatmenu'),
        packing:  pick('packing'),
        reserve:  pick('reservationfood', 'reservation'),
        contact:  pick('infocenter', 'infocenterculture', 'infocenterleports', 'infocentershopping', 'infocenterfood', 'sponsor1tel'),
        guide:    pick('expguide', 'program', 'shopguide'),
        eventPlace: pick('eventplace'),
        fairday:  pick('fairday'),
        restroom: pick('restroom'),
    };
    if (/^(1|있음|가능|y)/i.test(pick('kidsfacility'))) out.kids = '있음';
    Object.keys(out).forEach(k => { if (!out[k]) delete out[k]; });
    return out;
}

/* 이미 받아 둔 소개정보 (없으면 null) */
function cachedTourIntro(place) {
    const id = tourContentId(place);
    const hit = id && tourDetailStore()[id];
    return hit && hit.intro ? hit.intro : null;
}

async function fetchTourIntro(place) {
    const id = tourContentId(place);
    if (!id || !API_CONFIG.DATA_GO_KR_KEY) return null;
    const cached = cachedTourIntro(place);
    if (cached) return cached;
    const type = tourContentType(place);

    /* 화장실은 이용안내(detailInfo2)에만 있다. 무장애 정보에 이미 있으면 묻지 않는다. */
    const needRestroom = ['12', '14', '28'].includes(type) && !(place.barrierFree && place.barrierFree.restroom);
    const [introJson, infoJson] = await Promise.all([
        safeFetch(tourDetailUrl('detailIntro2', { contentId: id, contentTypeId: type })),
        needRestroom ? safeFetch(tourDetailUrl('detailInfo2', { contentId: id, contentTypeId: type })) : null,
    ]);
    const item = extractItems(introJson)[0];
    if (!introJson?.response?.body) return null;         // 실패 — 저장하지 않고 다음에 다시 묻는다
    const intro = item ? normalizeIntro(item) : {};
    extractItems(infoJson).forEach(row => {
        const name = plainText(row.infoname).replace(/\s/g, ''), text = plainText(row.infotext);
        if (!text) return;
        if (/화장실/.test(name) && !/장애인/.test(name) && !intro.restroom) intro.restroom = text;
        if (/^(입장료|관람료|이용요금|이용료)/.test(name) && !intro.fee) intro.fee = text;
    });
    saveTourDetail(id, { intro });
    return intro;
}

/* 코스에 넣을 후보 몇 곳의 소개정보를 한꺼번에 받는다. 몰아 부르면 막히므로 3건씩. */
async function loadTourIntros(places) {
    const queue = places.filter(p => tourContentId(p) && !cachedTourIntro(p));
    let cursor = 0;
    const worker = async () => { while (cursor < queue.length) await fetchTourIntro(queue[cursor++]); };
    await Promise.all(Array.from({ length: Math.min(3, queue.length) }, worker));
}

/* 소개글·홈페이지 — [정보] 창에서만 쓴다 */
async function fetchTourCommon(place) {
    const id = tourContentId(place);
    if (!id || !API_CONFIG.DATA_GO_KR_KEY) return null;
    const hit = tourDetailStore()[id];
    if (hit && hit.common) return hit.common;
    const json = await safeFetch(tourDetailUrl('detailCommon2', { contentId: id }));
    const item = extractItems(json)[0];
    if (!item) return null;
    const link = String(item.homepage || '').match(/https?:\/\/[^\s"'<>]+/);
    const common = { overview: plainText(item.overview), homepage: link ? link[0].replace(/&amp;/g, '&') : '', tel: plainText(item.tel) };
    saveTourDetail(id, { common });
    return common;
}

/* ── 장소 상세 정보 (카카오맵) ─────────────────────────────────────
   카드의 [정보] 버튼에서 쓴다. 관광공사 데이터에는 영업정보·도로명주소가
   없는 경우가 많아, 이름과 좌표로 카카오맵에서 같은 장소를 찾아 채워준다. */
async function fetchPlaceInfo(place) {
    /* 이미 카카오에서 온 장소면 가진 정보를 그대로 쓴다 */
    if (place.source === 'kakao' && place.placeUrl) {
        return { name:place.name, addr:place.addr, tel:place.tel,
                 category:place.desc, placeUrl:place.placeUrl };
    }
    if (!API_CONFIG.KAKAO_REST_KEY) return null;

    const params = { query: place.name, size: 5 };
    if (place.lat && place.lng) {                 // 좌표가 있으면 근처에서 찾아 정확도를 높인다
        params.x = place.lng; params.y = place.lat; params.radius = 5000;
    }
    const url = 'https://dapi.kakao.com/v2/local/search/keyword.json?' + new URLSearchParams(params);
    const json = await safeFetch(url, { headers: kakaoHeaders() });
    const docs = json?.documents || [];
    if (!docs.length) return null;

    /* 이름이 가장 비슷한 것을 고른다 */
    const norm = s => String(s||'').replace(/\s|\(.*?\)/g, '');
    const target = norm(place.name);
    const hit = docs.find(d => norm(d.place_name) === target)
             || docs.find(d => norm(d.place_name).includes(target) || target.includes(norm(d.place_name)))
             || docs[0];
    return {
        name: hit.place_name,
        addr: hit.road_address_name || hit.address_name || '',
        tel:  hit.phone || '',
        category: hit.category_name || '',
        placeUrl: hit.place_url || '',
    };
}

/* XML 응답에서 item 배열 추출 (E-Gen 응급의료 API는 XML만 반환) */
async function safeFetchXmlItems(url) {
    try {
        const controller = new AbortController();
        const timer = setTimeout(()=>controller.abort(), API_CONFIG.HTTP_TIMEOUT);
        const res = await fetch(url, {signal:controller.signal});
        clearTimeout(timer);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const text = await res.text();
        const doc = new DOMParser().parseFromString(text, 'application/xml');
        return Array.from(doc.getElementsByTagName('item')).map(node=>{
            const o = {};
            Array.from(node.children).forEach(c=>{ o[c.tagName] = c.textContent; });
            return o;
        });
    } catch(e) {
        console.warn(`[API] XML 실패: ${url.substring(0,60)}... (${e.message})`);
        return null;
    }
}

/* 응급의료기관 위치기반 조회 (국립중앙의료원 E-Gen) — 현위치 주변 응급의료기관 */
async function callEmergencyApi(rows=12) {
    if (!API_CONFIG.MEDICAL_API_KEY) return null;
    const url = 'https://apis.data.go.kr/B552657/ErmctInfoInqireService/getEgytLcinfoInqire?' +
        new URLSearchParams({
            serviceKey: API_CONFIG.MEDICAL_API_KEY,
            WGS84_LON: userLoc.lng, WGS84_LAT: userLoc.lat,
            pageNo: 1, numOfRows: rows,
        });
    const items = await safeFetchXmlItems(url);
    if (!items) return null;
    return items.map(it=>({
        id:    'egen-'+(it.hpid||it.dutyName),
        name:  (it.dutyName||'').trim(),
        addr:  (it.dutyAddr||'').trim(),
        lat:   parseFloat(it.latitude||it.wgs84Lat)||null,
        lng:   parseFloat(it.longitude||it.wgs84Lon)||null,
        desc:  '🚑 '+(it.dutyEmclsName||it.dutyDivName||'응급의료기관')+(it.distance?` · ${it.distance}km`:''),
        tel:   it.dutyTel1||'',
        hpid:  it.hpid||'',              // 실시간 병상 정보와 잇는 기관번호
        source:'egen',
    })).filter(p=>p.name);
}

/* ── 응급실 실시간 병상 (국립중앙의료원 E-Gen) ─────────────────────
   각 병원이 보고한 "지금 비어 있는 응급실 병상 수"다.
     hvec  지금 남은 일반 병상(정원을 넘으면 음수)   hvs01 일반 병상 기준 수
     hv28  지금 남은 소아 병상                      hvs02 소아 병상 기준 수
     hvidate 병원이 보고한 시각    dutyTel3 응급실 직통 전화
   분 단위로 바뀌므로 장소 목록과 따로 두고 1분만 기억한다. */
const ER_BED_TTL = 60 * 1000;
let _erBeds = { ts: 0, map: null };

async function fetchEmergencyBeds() {
    if (!API_CONFIG.MEDICAL_API_KEY) return null;
    if (_erBeds.map && Date.now() - _erBeds.ts < ER_BED_TTL) return _erBeds.map;
    const url = 'https://apis.data.go.kr/B552657/ErmctInfoInqireService/getEmrrmRltmUsefulSckbdInfoInqire?' +
        new URLSearchParams({
            serviceKey: API_CONFIG.MEDICAL_API_KEY,
            STAGE1: '세종특별자치시', pageNo: 1, numOfRows: 50,
        });
    const items = await safeFetchXmlItems(url);
    if (!items || !items.length) return null;
    const num = v => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : null; };
    const map = {};
    items.forEach(it => {
        if (!it.hpid) return;
        map[it.hpid] = {
            name: (it.dutyName || '').trim(),
            beds: num(it.hvec), total: num(it.hvs01),
            child: num(it.hv28), childTotal: num(it.hvs02),
            tel: (it.dutyTel3 || '').trim(),
            at: String(it.hvidate || ''),
        };
    });
    _erBeds = { ts: Date.now(), map };
    console.info(`[응급실] 실시간 병상 ${items.length}곳 수신`);
    return map;
}
/* 받아 둔 병상 정보에서 이 병원 것을 찾는다 (기관번호 → 이름 순) */
function emergencyBedOf(place) {
    const map = _erBeds.map;
    if (!map) return null;
    if (place.hpid && map[place.hpid]) return map[place.hpid];
    const id = String(place.id || '').replace(/^egen-/, '');
    if (map[id]) return map[id];
    if (place.source !== 'egen') return null;
    const name = normalizePlaceName(place.name);
    return Object.values(map).find(b => normalizePlaceName(b.name) === name) || null;
}

/* 병원정보서비스 (건강보험심사평가원) — 세종시 병·의원 목록
   subject에 진료과목 코드를 넣으면 그 과목을 보는 곳만 받는다. */
const HIRA_PEDIATRICS = '11';          // 진료과목코드 11 = 소아청소년과
async function callHospitalInfoApi(rows=15, subject='') {
    if (!API_CONFIG.MEDICAL_API_KEY) return null;
    const url = 'https://apis.data.go.kr/B551182/hospInfoServicev2/getHospBasisList?' +
        new URLSearchParams({
            serviceKey: API_CONFIG.MEDICAL_API_KEY,
            sidoCd: API_CONFIG.MEDICAL_SIDO_CD,
            pageNo: 1, numOfRows: rows, _type:'json',
            ...(subject ? { dgsbjtCd: subject } : {}),
        });
    const json = await safeFetch(url);
    if (!json) return null;
    return extractItems(json).map(it=>({
        id:    'hira-'+(it.ykiho||it.yadmNm),
        name:  (it.yadmNm||'').trim(),
        addr:  (it.addr||'').trim(),
        lat:   parseFloat(it.YPos)||null,   // 심평원: YPos=위도, XPos=경도
        lng:   parseFloat(it.XPos)||null,
        desc:  '🏥 '+(it.clCdNm||'병원')+(subject === HIRA_PEDIATRICS ? ' · 소아청소년과 진료' : ''),
        tel:   it.telno||'',
        source:'hira',
    })).filter(p=>p.name);
}

/* 소아청소년과를 보는 병·의원만. 심평원이 안 되면 카카오맵 검색으로 대신한다.
   이름에 '소아'가 들어간 전문 의원을 앞에 두고, 그 안에서 가까운 순으로 보여준다. */
async function getPediatricClinics() {
    if (apiCache['소아청소년과']) return apiCache['소아청소년과'];
    let list = await callHospitalInfoApi(100, HIRA_PEDIATRICS);
    if (!list || !list.length) list = (await callKakaoKeyword('세종 소아청소년과', 15)) || [];
    const placed = onlySejong(mergePlaceSources(list)).map(p => ({
        ...p, category: '의료기관',
        _dist: (p.lat && p.lng) ? haversine(userLoc.lat, userLoc.lng, p.lat, p.lng) : null,
    }));
    const major = p => /소아|아동|어린이/.test(p.name) ? 0 : 1;
    placed.sort((a, b) => major(a) - major(b) || (a._dist ?? Infinity) - (b._dist ?? Infinity));
    if (placed.length) apiCache['소아청소년과'] = placed;
    return placed;
}

/* 카카오 키워드 검색 */
async function callKakaoKeyword(keyword, size=10) {
    if (!API_CONFIG.KAKAO_REST_KEY) return null;
    /* 키워드 검색도 세종시 영역(rect)으로 제한한다 —
       "세종 축제"로 찾아도 서울 세종문화회관 같은 곳이 딸려오기 때문이다. */
    const url = 'https://dapi.kakao.com/v2/local/search/keyword.json?' +
        new URLSearchParams({query:keyword, rect:SEJONG_RECT, size:Math.min(size,15)});
    const json = await safeFetch(url, {headers:kakaoHeaders()});
    if (!json) return null;
    return (json.documents||[]).filter(d=>isSejongAddress(d.address_name) !== false)
                               .map(d=>({
        id:'kakao-kw-'+d.id, name:d.place_name||'',
        addr:d.road_address_name||d.address_name||'',
        lat:parseFloat(d.y)||null, lng:parseFloat(d.x)||null,
        desc:d.category_name||'카카오맵 제공', tel:d.phone||'',
        source:'kakao',
    })).filter(p=>p.name);
}
