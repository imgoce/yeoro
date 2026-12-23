/* ── 카테고리별 데이터 로딩 ──────────────────────────────────────
   각 카테고리마다 1~2개 API를 호출 → 병합 → 실패 시 폴백
   속도 전략(1초 이내 표시):
   ① localStorage 캐시(10분) → 재방문·재클릭 시 즉시 표시
   ② 실도로 거리(OSRM)는 렌더를 막지 않고 백그라운드에서 채운 뒤 라벨만 갱신
   ③ 앱 시작 직후 prefetchPlaces()가 전 카테고리를 미리 받아둠 → 첫 클릭도 즉시
   ─────────────────────────────────────────────────────────────────*/
const PLACES_CACHE_TTL = 10 * 60 * 1000;   // 10분
/* 목록을 어떻게 만드는지가 바뀌면 이 번호를 올린다.
   올리지 않으면 예전에 저장해 둔 목록(최대 10분)이 그대로 보여서,
   앱을 새로 깔아도 "그대로인데?" 하는 상황이 된다.
   v3 — 관광공사 + 카카오맵 합치기(중복 제거) 적용
   v4 — 직접 고른 장소 목록(local-places.js) 추가
   v5 — 세종시 밖(공주·청주·대전 경계) 장소 제외
   v6 — 관광공사 지역코드를 법정동 코드로 바꿈 (받는 장소가 크게 늘었다)
   v7 — 상세 조회용 관광타입·응급실 기관번호를 함께 저장 */
const PLACES_CACHE_VER = 'v7';

function loadPlacesFromStorage(category) {
    try {
        const raw = localStorage.getItem(`yeoro_places_${PLACES_CACHE_VER}_${category}`);
        if (!raw) return null;
        const { ts, places } = JSON.parse(raw);
        if (Date.now() - ts > PLACES_CACHE_TTL) return null;
        return places;
    } catch(e) { return null; }
}
/* 내 위치가 바뀌면 받아둔 목록의 거리·정렬이 맞지 않으므로 캐시를 비운다.
   (기본 좌표로 먼저 보여주고, 실제 위치가 도착하면 다시 계산하기 위한 것) */
function invalidatePlacesCache() {
    apiCache = {};
    try {
        Object.keys(localStorage)
            .filter(k => k.startsWith(`yeoro_places_${PLACES_CACHE_VER}_`))
            .forEach(k => localStorage.removeItem(k));
    } catch (e) { /* 저장소를 못 읽어도 메모리 캐시는 비웠다 */ }
}

function savePlacesToStorage(category, places) {
    try {
        localStorage.setItem(`yeoro_places_${PLACES_CACHE_VER}_${category}`,
            JSON.stringify({ ts: Date.now(), places }));
    } catch(e) { /* 저장공간 부족 등 — 캐시는 없어도 동작 */ }
}

/* ── 여러 출처(관광공사 + 카카오맵) 합치기 ────────────────────────
   같은 장소가 두 API에 다 들어 있는 경우가 많다. 그대로 이어붙이면
   목록에 같은 곳이 두 번 나오므로, 아래 기준으로 하나로 합친다.

   같은 곳으로 보는 기준
     ① 이름이 같다 (띄어쓰기·괄호·지점 표기를 뗀 뒤 비교)
     ② 또는 서로 100m 안에 있으면서 한쪽 이름이 다른 쪽에 포함된다
        (예: "고복자연공원" ↔ "고복자연공원 주차장")

   합칠 때는 먼저 들어온 쪽(관광공사)을 남긴다. 무장애 정보·소개글이
   공공데이터에만 있기 때문이다. 대신 그쪽에 없는 항목(전화번호,
   도로명 주소, 카카오맵 링크)은 카카오 쪽 값으로 채워 넣는다.        */
function normalizePlaceName(name) {
    const s = String(name || '')
        .replace(/\(.*?\)/g, '')            // 괄호 안 설명 제거: 연화사(세종) → 연화사
        .trim()
        /* 지점 표기는 "가게이름 + 띄어쓰기 + ○○점" 형태일 때만 뗀다.
           띄어쓰기 없이 붙은 "안터반점"·"식원반점"은 가게 이름 자체다.
           (예전에는 그것까지 떼어 이름이 통째로 사라졌다) */
        .replace(/\s+(본점|직영점|\d+호점|[가-힣A-Za-z0-9]{1,6}점)$/, '');
    return s.replace(/\s+/g, '').toLowerCase();
}

/* 두 좌표 사이 거리(m). 짧은 거리라 간단한 근사식으로 충분하다. */
function roughDistanceMeters(a, b) {
    if (!a.lat || !a.lng || !b.lat || !b.lng) return Infinity;
    const dLat = (a.lat - b.lat) * 111000;
    const dLng = (a.lng - b.lng) * 88000;   // 위도 36도 부근 보정값
    return Math.sqrt(dLat*dLat + dLng*dLng);
}

function isSamePlace(a, b) {
    const na = normalizePlaceName(a.name), nb = normalizePlaceName(b.name);
    if (!na || !nb) return false;
    if (na === nb) return true;
    const near = roughDistanceMeters(a, b) <= 100;
    return near && (na.includes(nb) || nb.includes(na));
}

/* 비어 있는 항목만 다른 출처의 값으로 채운다 (기존 값은 덮어쓰지 않는다) */
function fillMissingFields(target, extra) {
    ['addr', 'tel', 'placeUrl'].forEach(k => {
        if (!target[k] && extra[k]) target[k] = extra[k];
    });
    if (!target.lat && extra.lat) { target.lat = extra.lat; target.lng = extra.lng; }
    return target;
}

/* 출처 여러 개를 순서대로 합치면서 중복을 없앤다. 앞쪽 목록이 우선. */
function mergePlaceSources(...lists) {
    const merged = [];
    lists.flat().forEach(p => {
        if (!p || !p.name) return;
        const dup = merged.find(m => isSamePlace(m, p));
        if (dup) { fillMissingFields(dup, p); return; }
        merged.push(p);
    });
    return merged;
}

/* ── 프랜차이즈 카페 걸러내기 ──────────────────────────────────────
   여로는 "그 동네에만 있는 곳"을 보여주는 앱이라, 어디에나 있는
   프랜차이즈 카페는 목록에서 뺀다. 판단 근거는 두 가지다.

   ① 카카오 분류에 브랜드가 붙는다
      개인 카페   → "음식점 > 카페"  /  "음식점 > 카페 > 테마카페"
      프랜차이즈  → "음식점 > 카페 > 커피전문점 > 스타벅스"  ← 4단계에 브랜드
   ② 이름이 "○○점"으로 끝난다 — 지점이 여러 개라는 뜻이다
      (예: "텐퍼센트커피 세종시청점")

   ①만으로는 카카오가 브랜드를 안 채운 경우를 놓치므로, 널리 알려진
   브랜드 이름도 함께 본다.                                          */
const FRANCHISE_CAFE_BRANDS = [
    '스타벅스','투썸','이디야','메가커피','메가엠지씨','컴포즈','빽다방','파스쿠찌',
    '할리스','커피빈','탐앤탐스','엔젤리너스','폴바셋','카페베네','매머드','더벤티',
    '커피에반하다','드롭탑','블루보틀','공차','설빙','베스킨','던킨','뚜레쥬르',
    '파리바게뜨','요거프레소','감성커피','더리터','하삼동','매드포갈릭',
];

function isFranchiseCafe(place) {
    const cat  = String(place.desc || '');
    const name = String(place.name || '');
    if (!/카페|커피|디저트|베이커리/.test(cat)) return false;   // 카페가 아니면 대상 아님

    /* ① 카카오 분류 4단계에 브랜드가 붙어 있으면 프랜차이즈 */
    const depth = cat.split('>').length;
    if (depth >= 4) return true;

    /* ② 이름이 "○○커피 세종시청점"처럼 지점 표기로 끝나면 체인점.
       띄어쓰기가 있을 때만 본다 — 붙여 쓴 이름은 상호 자체일 수 있다. */
    if (/\s[가-힣A-Za-z0-9]{1,10}점$/.test(name.trim())) return true;

    /* ③ 알려진 브랜드 이름이 들어 있으면 프랜차이즈 */
    const flat = name.replace(/\s/g, '');
    return FRANCHISE_CAFE_BRANDS.some(b => flat.includes(b));
}

/* 무장애 시설 정보를 장소에 붙인다 (여로의 핵심 정보).
   실시간 API로 받은 자료는 contentid로, 앱에 넣어둔 자료는 이름으로
   찾게 되어 있어 두 가지를 모두 확인한다. */
function attachBarrierFree(places, barrierFree) {
    if (!barrierFree) return places;
    places.forEach(p => {
        const cid = String(p.id || '').replace(/^tour-/, '');
        const byName = barrierFree[normalizePlaceName(p.name)];
        if (barrierFree[cid])   p.barrierFree = barrierFree[cid];
        else if (byName)        p.barrierFree = byName;
    });
    return places;
}

/* 무장애 자료가 뒤늦게 도착하면 이미 받아둔 목록에도 붙인다 (api.js가 부른다) */
function applyBarrierFreeToLists(map) {
    ['관광명소', '먹거리'].forEach(c => {
        if (!apiCache[c]) return;
        attachBarrierFree(apiCache[c], map);
        savePlacesToStorage(c, apiCache[c]);
    });
}

/* 화면에 이미 그려진 카드의 거리 라벨을 실도로 값으로 갱신 (재정렬은 하지 않음) */
function updateVisibleDriveLabels(places) {
    places.forEach(p => {
        if (p._driveMin == null) return;
        const meta = document.querySelector(`.place-card[data-pid="${CSS.escape(p.id)}"] .place-meta`);
        if (meta) meta.textContent = `🚗 약 ${p._driveMin}분 (${p._driveKm}km) · 세종시`;
    });
}

/* 합쳐진 목록에서 세종시 밖 장소를 뺀다.
   출처마다 범위가 달라서(카카오는 좌표 기준, 관광공사는 시도 기준) 마지막에 한 번 더 거른다. */
function onlySejong(list) {
    const all  = list || [];
    const kept = all.filter(isInSejong);
    if (kept.length !== all.length) {
        console.info(`[세종 범위] ${all.length - kept.length}곳 제외 (세종시 밖)`);
    }
    return kept;
}

async function getPlaces(category, options = {}) {
    /* withDrive: 자동차 소요시간까지 계산할지. 화면에 목록을 보여줄 때만 true.
       (미리받기처럼 화면에 안 쓰는 호출은 false로 두어 API 호출을 아낀다) */
    const withDrive = options.withDrive !== false;

    if (apiCache[category]) {
        if (withDrive) ensureDrivingInfo(category, apiCache[category]);
        return apiCache[category];
    }

    /* ① 저장 캐시 — 소요시간까지 담겨 있으면 즉시 완성형으로 표시 */
    const cached = loadPlacesFromStorage(category);
    if (cached) {
        apiCache[category] = cached;
        if (withDrive) ensureDrivingInfo(category, cached);
        return cached;
    }

    let places = null;

    try {
        if (category === '관광명소') {
            /* 세종시로 분류된 볼거리를 전부 표시:
               관광공사(관광지12 + 문화시설14 + 레포츠28 + 여행코스25 + 쇼핑38 중 시장 + 웰니스)
               + 카카오맵(AT4 관광명소, CT1 문화시설)
               관광공사에 없는 최신 장소는 카카오맵이 채워준다. */
            const [tour, culture, leports, course, shopping, wellness,
                   kakaoSpot, kakaoCulture, barrierFree] = await Promise.all([
                callTourApi('12', 100),
                callTourApi('14', 100),
                callTourApi('28', 100),
                callTourApi('25', 100),
                callTourApi('38', 100),    // 아래에서 전통시장 등만 남긴다
                callWellnessApi(8),
                callKakaoCategory('AT4', 15),
                callKakaoCategory('CT1', 10),
                loadBarrierFreeMap(),      // 휠체어·경사로·엘리베이터 등 무장애 시설 정보
            ]);
            /* 관광공사끼리는 contentid가 같으면 같은 장소다 */
            const seen = new Set();
            const tourAll = [...(tour||[]), ...(culture||[]), ...(leports||[]),
                             ...(course||[]), ...(shopping||[]).filter(isTravelShopping),
                             ...(wellness||[])].filter(p=>{
                if (seen.has(p.id)) return false;
                seen.add(p.id); return true;
            });
            /* 관광공사 → 카카오맵 → 직접 고른 목록 순으로 붙이면서
               같은 장소는 하나로 합친다 (앞쪽 출처가 우선) */
            const deduped = onlySejong(mergePlaceSources(tourAll, kakaoSpot||[], kakaoCulture||[],
                                                         curatedPlaces('관광명소')));
            attachBarrierFree(deduped, barrierFree);
            if (deduped.length > 0) places = deduped;
        }
        else if (category === '먹거리') {
            /* 국문관광정보(음식점39) + 카카오맵(FD6 음식점, CE7 카페) 병렬 호출.
               같은 식당이 양쪽에 다 있는 경우가 많아 하나로 합친다. */
            /* 카페는 프랜차이즈를 빼고 나면 수가 확 줄어드니 두 페이지(최대 30곳)를
               받아 두고 거른다. */
            const [tourFood, kakaoFood, cafe1, cafe2, barrierFreeFood] = await Promise.all([
                callTourApi('39', 100),
                callKakaoCategory('FD6', 15),
                callKakaoCategory('CE7', 15, 1),
                callKakaoCategory('CE7', 15, 2),
                loadBarrierFreeMap(),   // 식당·카페에도 무장애 등록된 곳이 많다
            ]);
            const localCafes = [...(cafe1||[]), ...(cafe2||[])].filter(p => !isFranchiseCafe(p));
            /* 직접 고른 조치원 음식점·개인 카페를 마지막에 붙인다.
               (직접 고른 목록은 프랜차이즈 자동 제외 대상이 아니다 — 넣기로 고른 곳들이다) */
            const combined = onlySejong(mergePlaceSources(tourFood||[], kakaoFood||[], localCafes,
                                                          curatedPlaces('음식점', '카페')));
            attachBarrierFree(combined, barrierFreeFood);
            if (combined.length > 0) places = combined;
        }
        else if (category === '축제') {
            /* 올해 열리는 축제만 보여준다.
               ① 관광공사 축제 API — 행사 기간이 있어 올해 것만 고를 수 있다
               ② 카카오맵 키워드 검색 — 관광공사에 아직 안 올라온 행사를 채운다
                  (이름에 지난 연도가 박힌 것은 뺀다) */
            const [fest, kwFest, kwFestival, kwCulture] = await Promise.all([
                callFestivalApi(),
                callKakaoKeyword('세종 축제', 10),
                callKakaoKeyword('세종 페스티벌', 10),
                callKakaoKeyword('세종 문화제', 10),
            ]);
            /* 축제가 아닌 것(공원 시설물·추진위원회 등)과 지난해 행사를 뺀다 */
            const kakaoThisYear = [...(kwFest||[]), ...(kwFestival||[]), ...(kwCulture||[])]
                .filter(p => isFestivalPlace(p) && isThisYearEvent(p));

            /* 축제 API가 비면 예전 방식(축제15)으로라도 보여준다.
               (관광공사에 올해 축제가 아직 등록되지 않은 시기가 있다) */
            let base = fest;
            if (!base || base.length === 0) {
                base = ((await callTourApi('15', 100)) || []).filter(p => isThisYearEvent(p));
            }
            const combined = onlySejong(mergePlaceSources(base || [], kakaoThisYear));
            if (combined.length > 0) places = combined;
        }
        else if (category === '의료기관') {
            /* 응급의료기관(E-Gen) + 병원정보(심평원) + 카카오맵(HP8) 병렬 호출 */
            const [emergency, hospital, kakaoHosp, keyword] = await Promise.all([
                callEmergencyApi(12),
                callHospitalInfoApi(15),
                callKakaoCategory('HP8', 10),
                callKakaoKeyword('세종 병원 응급', 5),
            ]);
            /* 응급의료기관을 앞쪽에 우선 배치하고, 같은 병원은 하나로 합친다.
               (예: "세종충남대학교병원"과 "세종충남대병원"처럼 표기가 조금씩 다르다) */
            const deduped = onlySejong(mergePlaceSources(emergency||[], hospital||[],
                                                         kakaoHosp||[], keyword||[]));
            if (deduped.length > 0) places = deduped;
        }
    } catch(e) {
        console.warn('[getPlaces] 예외:', e.message);
        places = null;
    }

    /* API 실패 또는 키 없음 → 로컬 폴백 */
    if (!places || places.length === 0) {
        places = (LOCAL_FALLBACK[category]||[]).map(p=>({...p, category}));
        if (places.length === 0) {
            console.info(`[폴백] ${category}: 데이터 없음`);
        }
    }

    /* 직선거리 계산 + 가까운 순 1차 정렬 → 즉시 반환(1초 이내 표시가 목표) */
    places = places
        .map(p=>({...p, category, _dist:(p.lat&&p.lng)
            ? haversine(userLoc.lat,userLoc.lng,p.lat,p.lng) : null}))
        .sort((a,b)=>(a._dist===null)-(b._dist===null)||(a._dist||0)-(b._dist||0));

    apiCache[category] = places;

    /* ② 자동차 소요시간은 백그라운드에서 채운다 (화면 표시를 막지 않음) */
    if (withDrive) ensureDrivingInfo(category, places);
    else savePlacesToStorage(category, places);

    return places;
}

/* 자동차 소요시간·거리를 백그라운드로 채우고, 이미 그려진 라벨만 갱신한다.
   같은 카테고리에 대해 동시에 두 번 돌지 않도록 진행 중 표시를 둔다. */
const _driveInFlight = new Set();
function ensureDrivingInfo(category, places) {
    if (_driveInFlight.has(category)) return;
    /* 좌표가 있는 장소가 모두 이미 계산돼 있으면 다시 부르지 않는다 */
    const pending = places.filter(p => p.lat && p.lng && p._driveMin == null);
    if (!pending.length) return;

    _driveInFlight.add(category);
    fetchDrivingInfo(places).then(() => {
        updateVisibleDriveLabels(places);
        const sortKey = p => p._driveMin!=null ? p._driveMin
                           : p._dist!=null     ? p._dist*3 : Infinity;
        const sorted = [...places].sort((a,b)=>sortKey(a)-sortKey(b));
        apiCache[category] = sorted;
        savePlacesToStorage(category, sorted);
    }).catch(()=>{ savePlacesToStorage(category, places); })
      .finally(()=>{ _driveInFlight.delete(category); });
}

/* ③ 앱 시작 직후 전 카테고리 '목록'만 미리 받아둔다 (main.js에서 호출)
   → 탭을 처음 눌러도 즉시 표시된다.
   소요시간 계산은 화면에 실제로 보여줄 때만 한다. 앱을 켜자마자 4개 카테고리
   전부를 계산하면 길찾기 API에 수백 건이 한꺼번에 몰려 일부가 실패한다. */
function prefetchPlaces() {
    ['관광명소','먹거리','축제','의료기관'].forEach(c => {
        getPlaces(c, { withDrive: false }).catch(()=>{});
    });
    /* 관광명소가 도착하면 홈의 "세종 대표 명소"를 채운다 */
    getPlaces('관광명소', { withDrive: false })
        .then(() => renderHomeSpots())
        .catch(()=>{});
}

/* ── 홈 "세종 대표 명소" 가로 스크롤 ────────────────────────────────
   관광명소 목록에서 사진이 있는 곳을 앞에 두고 가까운 순으로 보여준다.
   사진은 관광공사가 주는 것만 쓰고, 없으면 첫 글자를 크게 띄운다.     */
const HOME_SPOT_COUNT = 10;

/* 카드 왼쪽 아래 분류 칩 — 분류 문자열에서 알아보기 쉬운 말만 뽑는다 */
function spotChipLabel(item) {
    const d = String(item.desc || '');
    if (/수목원|식물원|자연|생태|숲|산|저수지|호수/.test(d + item.name)) return ['자연·생태', 'green'];
    if (/공원|산책|도보/.test(d + item.name))                          return ['공원·산책', ''];
    if (/박물관|미술관|전시|문화시설|공연/.test(d))                     return ['문화·전시', ''];
    if (/사찰|절|향교|유적|역사/.test(d))                              return ['역사·유적', ''];
    if (/체험|레포츠|캠핑/.test(d))                                    return ['체험·레포츠', ''];
    return ['가볼 만한 곳', ''];
}

/* 홈 배너에 깔 사진 — 세종을 한눈에 보여주는 곳부터 찾는다.
   따로 받아오지 않고, 목록에 이미 들어 있는 관광공사 사진을 그대로 쓴다. */
const HERO_PHOTO_PREFER = ['세종호수공원', '밀마루전망대', '국립세종수목원', '금강수변공원', '세종중앙공원'];

function setHeroPhoto(list) {
    const hero = document.getElementById('home-hero');
    if (!hero || !list || !list.length) return;

    let pick = null;
    for (const want of HERO_PHOTO_PREFER) {
        pick = list.find(p => p.image && normalizePlaceName(p.name) === normalizePlaceName(want));
        if (pick) break;
    }
    if (!pick) pick = list.find(p => p.image);
    if (!pick) return;

    let photo = hero.querySelector('.hero-photo');
    if (!photo) {
        photo = document.createElement('div');
        photo.className = 'hero-photo';
        hero.prepend(photo);                       // 글자보다 뒤에 깔린다
    }
    /* 사진을 미리 받아본 뒤 성공했을 때만 깔아 준다 —
       실패하면 지금처럼 날씨 색 배경만 남아 화면이 깨지지 않는다. */
    const img = new Image();
    img.onload = () => {
        photo.style.backgroundImage = `url("${pick.image}")`;
        photo.classList.add('on');
    };
    img.src = pick.image;
}

/* 같은 시각에 여러 번 불려도 한 번만 그리도록 하는 표시 */
let _homeSpotsBusy = false;

async function renderHomeSpots() {
    const box = document.getElementById('home-spot-scroller');
    if (!box || _homeSpotsBusy) return;
    _homeSpotsBusy = true;
    let list = [];
    try { list = await getPlaces('관광명소', { withDrive: false }) || []; } catch (e) { list = []; }
    _homeSpotsBusy = false;

    /* 아직 자료가 안 왔으면 뼈대를 그대로 두고 잠시 뒤 다시 시도한다.
       (앱을 켜자마자 부르면 API가 아직 응답 전이라 빈 목록이 온다) */
    if (!list.length) {
        if (!box.dataset.retried) {
            box.dataset.retried = '1';
            setTimeout(renderHomeSpots, 1500);
        }
        return;
    }
    delete box.dataset.retried;

    /* 사진이 있는 곳을 먼저 — 홈은 눈으로 훑는 화면이라 사진이 중요하다 */
    const picked = [...list]
        .sort((a, b) => (b.image ? 1 : 0) - (a.image ? 1 : 0))
        .slice(0, HOME_SPOT_COUNT);

    setHeroPhoto(list);

    box.innerHTML = picked.map(item => {
        const [chip, chipCls] = spotChipLabel(item);
        const thumb = item.image
            ? `<img src="${esc(item.image)}" alt="" loading="lazy"
                    onerror="this.parentNode.innerHTML='<div class=&quot;spot-thumb-empty&quot;>${esc(item.name.charAt(0))}</div>'">`
            : `<div class="spot-thumb-empty">${esc(item.name.charAt(0))}</div>`;
        /* 주소는 한 줄에 들어가게 짧게 — "세종특별자치시 연서면 …" → "세종시 연서면" */
        const where = (item.addr || '세종시')
            .replace('세종특별자치시', '세종시')
            .split(' ').slice(0, 2).join(' ');
        return `
            <button class="spot-card" data-pid="${esc(item.id)}">
                <div class="spot-thumb">
                    ${thumb}
                    <span class="spot-chip ${chipCls}">${chip}</span>
                    <span class="spot-like" role="button" title="장바구니에 담기">
                        <span class="material-icons">favorite_border</span>
                    </span>
                </div>
                <div class="spot-body">
                    <div class="spot-name">${esc(item.name)}</div>
                    <div class="spot-sub">${esc(item.desc || '세종시 관광지')}</div>
                    <div class="spot-meta">
                        <span class="material-icons">place</span>
                        <span>${esc(where)}</span>
                    </div>
                </div>
            </button>`;
    }).join('');

    /* 카드를 누르면 정보 창, 하트를 누르면 장바구니에 담는다 */
    box.querySelectorAll('.spot-card').forEach(card => {
        const item = picked.find(p => String(p.id) === card.dataset.pid);
        if (!item) return;
        card.addEventListener('click', () => openPlaceInfo(item));
        card.querySelector('.spot-like')?.addEventListener('click', e => {
            e.stopPropagation();                    // 카드의 정보 창은 열지 않는다
            pushToCart(item);
            const icon = e.currentTarget.querySelector('.material-icons');
            icon.textContent = 'favorite';
            e.currentTarget.classList.add('on');
        });
    });
}

/* ── 카드 렌더링 ──────────────────────────────────────────────── */
let _listSeq = 0;      // 늦게 도착한 이전 목록이 지금 목록을 덮어쓰지 않도록

async function loadUnifiedCategory(categoryKey) {
    const seq = ++_listSeq;
    document.querySelectorAll('.cat-tab').forEach(b=>b.classList.remove('active'));
    document.getElementById(`tab-${categoryKey}`)?.classList.add('active');
    changeScreen('api-list');
    if (!filtersFor(categoryKey).some(f => _listFilters.has(f.key))) _listFilters.clear();

    const box = document.getElementById('dynamic-api-cards-injection-box');
    renderListFilters('');
    box.innerHTML = `<div style="text-align:center;padding:48px 0;color:var(--yeoro-muted);">
        <div style="font-size:2em;margin-bottom:8px;">🔍</div>
        <div style="font-size:.85em;font-weight:600;">불러오는 중...</div>
        <div style="font-size:.75em;margin-top:4px;opacity:.7;">API 연동 중이에요</div></div>`;

    const places = await getPlaces(categoryKey);
    if (seq !== _listSeq) return;
    showPlaceList(places, categoryKey);
}

/* ── 목록 필터 ─────────────────────────────────────────────────────
   관광명소·먹거리·검색 결과 : ♿ 무장애 / 🍼 수유실 / 🚻 장애인 화장실 (겹쳐 고를 수 있다)
   의료기관                 : 👶 소아청소년과 (심평원에서 그 과목만 다시 받는다) / 🚑 응급실 */
const ACCESS_FILTERS = [
    { key:'barrier',   label:'♿ 무장애',        test: p => isBarrierFreeReady(p) },
    { key:'nursing',   label:'🍼 수유실',        test: p => bfHas(p.barrierFree, 'lactationroom') },
    { key:'restroom',  label:'🚻 장애인 화장실', test: p => bfHas(p.barrierFree, 'restroom') },
    { key:'wheelchair',label:'♿ 휠체어 대여',   test: p => bfHas(p.barrierFree, 'wheelchair') },
    { key:'stroller',  label:'🚼 유모차 대여',   test: p => bfHas(p.barrierFree, 'stroller') },
];
const MEDICAL_FILTERS = [
    { key:'pediatric', label:'👶 소아청소년과만' },
    { key:'emergency', label:'🚑 응급실만', test: p => p.source === 'egen' },
];
let _listFilters = new Set();
let _list = { places: [], category: '', query: '' };      // 지금 보고 있는 목록

function filtersFor(category) {
    if (category === '의료기관') return MEDICAL_FILTERS;
    return ['관광명소', '먹거리', 'search'].includes(category) ? ACCESS_FILTERS : [];
}

function renderListFilters(category) {
    const box = document.getElementById('list-filters');
    if (!box) return;
    const filters = filtersFor(category);
    box.classList.toggle('hidden', !filters.length);
    box.innerHTML = filters.map(f =>
        `<button class="filter-chip ${_listFilters.has(f.key) ? 'on' : ''}" data-key="${f.key}"
                 aria-pressed="${_listFilters.has(f.key)}">${f.label}</button>`).join('');
    box.querySelectorAll('.filter-chip').forEach(btn =>
        btn.addEventListener('click', () => toggleListFilter(btn.dataset.key)));
}

function toggleListFilter(key) {
    const on = !_listFilters.has(key);
    if (_list.category === '의료기관') _listFilters.clear();      // 의료기관은 한 가지만
    if (on) _listFilters.add(key); else _listFilters.delete(key);
    drawPlaceList();
}

function showPlaceList(places, category, query = '') {
    _list = { places, category, query };
    drawPlaceList();
}

async function drawPlaceList() {
    const seq = ++_listSeq;
    const { category, query } = _list;
    const box = document.getElementById('dynamic-api-cards-injection-box');
    renderListFilters(category);

    let shown = _list.places;
    if (category === '의료기관' && _listFilters.has('pediatric')) {
        box.innerHTML = `<div style="text-align:center;padding:48px 0;color:var(--yeoro-muted);font-size:.85em;">
            👶 소아청소년과를 찾는 중...</div>`;
        shown = await getPediatricClinics();
        if (seq !== _listSeq) return;
    } else {
        const active = filtersFor(category).filter(f => _listFilters.has(f.key));
        shown = shown.filter(p => active.every(f => f.test(p)));
    }

    if (!shown.length) {
        const filtered = _listFilters.size > 0;
        box.innerHTML = `<div style="text-align:center;padding:48px 0;color:var(--yeoro-muted);">
            <div style="font-size:2em;margin-bottom:8px;">${query ? '🔍' : '📭'}</div>
            <div style="font-size:.9em;">${query ? `"${esc(query)}" 검색 결과가 없어요.`
                : filtered ? '고른 조건에 맞는 곳이 없어요.' : '표시할 장소가 없어요.'}</div>
            <div style="font-size:.78em;margin-top:6px;opacity:.7;">${filtered ? '위의 조건을 하나 풀어 보세요.'
                : query ? '다른 이름으로 검색해 보세요.' : ''}</div></div>`;
    } else {
        renderPlaceCards(shown, box);
        const count = query ? `"${esc(query)}" 검색 결과 ${shown.length}곳`
                    : _listFilters.size ? `조건에 맞는 곳 ${shown.length}곳` : '';
        if (count) box.insertAdjacentHTML('afterbegin',
            `<div style="font-size:.8em;color:var(--yeoro-muted);margin-bottom:10px;padding:0 2px;">${count}</div>`);
        /* 검색 결과·소아과 목록은 보여줄 곳만 소요시간을 계산해 라벨을 채운다 */
        if (query || _listFilters.has('pediatric')) {
            const near = shown.slice(0, 30);
            fetchDrivingInfo(near).then(() => updateVisibleDriveLabels(near)).catch(() => {});
        }
    }

    if (category === '의료기관') {
        box.insertAdjacentHTML('afterbegin', `<div class="medical-note">
            위급하면 바로 ${telLinks('119', '🚨 119 전화')} 하세요. 응급실 병상은 병원이 보고한 값이라 실제와 다를 수 있으니,
            가기 전에 전화로 확인하세요.</div>`);
    }
    refreshEmergencyBeds();
}

/* ── 전화번호 → 바로 걸기 ──────────────────────────────────────────
   "044-850-7700", "044-861-1234~5", "044-111-2222 / 044-333-4444"처럼 섞여 오는
   글에서 번호만 골라 누르면 전화 앱이 열리게 한다. 번호를 못 찾으면 글 그대로 둔다. */
function telLinks(raw, label) {
    const text = plainText(raw);
    const found = text.match(/\d{2,4}-\d{3,4}-\d{4}|1\d{3}-\d{4}|\b0\d{8,11}\b|^1\d{2}$/g);
    if (!found) return esc(text);
    return [...new Set(found)].map(n =>
        `<a class="tel-link" href="tel:${n.replace(/\D/g, '')}">${label || `📞 ${n}`}</a>`).join(' ');
}

/* ── 응급실 실시간 병상 표시 ─────────────────────────────────────── */
function emergencyBoxHtml(place) {
    const b = emergencyBedOf(place);
    if (!b || b.beds === null) {
        return `<div class="er-state">⚪ 지금 병상 정보를 받지 못했어요. 전화로 진료 가능 여부를 확인하세요.</div>`;
    }
    const left = Math.max(0, b.beds);
    const crowded = b.total && left / b.total <= 0.2;
    const [cls, word] = b.beds <= 0 ? ['full', '🔴 빈 병상 없음 · 바로 진료가 어려울 수 있어요']
                      : crowded     ? ['busy', '🟠 진료 가능해 보여요 · 병상이 얼마 안 남았어요']
                                    : ['open', '🟢 진료 가능해 보여요 · 빈 병상 있음'];
    const count = (n, total) => `${Math.max(0, n)}${total ? `/${total}` : ''}개`;
    const child = b.child !== null && b.childTotal ? ` · 소아 ${count(b.child, b.childTotal)}` : '';
    const m = b.at.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})/);
    let when = '';
    if (m) {
        const old = (Date.now() - new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5])) / 60000;
        when = ` · ${m[4]}:${m[5]} 기준${old > 120 ? ' (오래된 정보)' : ''}`;
    }
    return `<div class="er-state ${cls}"><b>${word}</b><br>
        남은 응급실 병상 ${count(b.beds, b.total)}${child}${when}
        ${b.tel ? `<div style="margin-top:4px;">응급실 직통 ${telLinks(b.tel)}</div>` : ''}</div>`;
}
/* 병상 수를 새로 받아 화면에 있는 응급실 카드만 고쳐 쓴다 */
async function refreshEmergencyBeds() {
    if (!document.querySelector('.er-box')) return;
    await fetchEmergencyBeds();
    document.querySelectorAll('.er-box').forEach(el => {
        el.innerHTML = emergencyBoxHtml({ id: el.dataset.pid, hpid: el.dataset.hpid, name: el.dataset.name, source: 'egen' });
    });
}

/* ── 장소 정보 보기 ────────────────────────────────────────────────
   카드의 [정보] 버튼. 두 곳에서 받아 함께 보여준다.
     관광공사 국문관광정보 : 소개글·이용시간·쉬는 날·주차·유모차 대여·홈페이지,
                            음식점은 영업시간·대표메뉴·어린이 놀이방
     카카오맵             : 도로명주소·전화·분류, 카카오맵 페이지 */
let _infoSeq = 0;
async function openPlaceInfo(item) {
    const box = document.getElementById('place-info-body');
    if (!box) return;
    const seq = ++_infoSeq;
    box.innerHTML = `
        <div class="page-title" style="font-size:1.1em;margin-bottom:6px;">${esc(item.name)}</div>
        <p class="small m-0" style="color:var(--yeoro-muted);">정보를 불러오는 중...</p>`;
    bootstrap.Modal.getOrCreateInstance(document.getElementById('placeInfoModal')).show();

    const [info, intro, common] = await Promise.all([
        fetchPlaceInfo(item), fetchTourIntro(item), fetchTourCommon(item),
        item.source === 'egen' ? fetchEmergencyBeds() : null,
    ]);
    if (seq !== _infoSeq) return;            // 그 사이 다른 장소를 열었다

    const rowHtml = (icon, label, html) => html
        ? `<div class="info-row">
               <span style="flex:none;">${icon}</span>
               <div style="min-width:0;">
                   <div class="info-label">${label}</div>
                   <div class="info-value">${html}</div>
               </div>
           </div>` : '';
    const row = (icon, label, value) => rowHtml(icon, label, value ? esc(value).replace(/\n/g, '<br>') : '');

    const t    = intro || {};
    const addr = (info && info.addr) || item.addr || '';
    const tel  = (info && info.tel)  || item.tel  || (common && common.tel) || t.contact || '';
    const cat  = (info && info.category) || item.desc || '';
    const bf   = item.barrierFree;
    const access = accessInfo(item);
    const food = item.category === '먹거리';
    const overview = common && common.overview;
    const today = new Date();
    const closedToday = t.rest && isClosedOn(t.rest, today);

    box.innerHTML = `
        <div class="page-title" style="font-size:1.1em;margin-bottom:4px;">${esc(item.name)}</div>
        <div style="font-size:.78em;color:var(--yeoro-muted);margin-bottom:12px;">${esc(item.category||'')}</div>
        ${item.source === 'egen' ? emergencyBoxHtml(item) : ''}
        ${closedToday ? `<div class="timeline-warn">🗓️ 오늘(${WEEKDAYS[today.getDay()]}요일)은 쉬는 날이에요.</div>` : ''}
        ${access.note ? `<div class="timeline-warn">⚠️ ${esc(access.note)}</div>` : ''}

        ${overview ? `<div class="info-overview" id="info-overview">${esc(overview).replace(/\n/g, '<br>')}</div>
            ${overview.length > 120 ? '<button class="info-more" id="info-more">더 보기</button>' : ''}` : ''}

        ${row('🕘', food ? '영업시간' : '이용시간', t.hours)}
        ${row('🗓️','쉬는 날', t.rest)}
        ${row('📅','장날', t.fairday)}
        ${row('🍽️','대표 메뉴', t.firstMenu)}
        ${t.menu && t.menu !== t.firstMenu ? row('📋','메뉴', t.menu) : ''}
        ${row('🧸','어린이 놀이방', t.kids)}
        ${row('🥡','포장', t.packing)}
        ${row('📝','예약', t.reserve)}
        ${row('💳', food ? '이용요금' : '입장·이용요금', t.fee)}
        ${row('🅿️','주차', [t.parking, t.parkingFee].filter(Boolean).join('\n'))}
        ${bfHas(bf, 'stroller') ? '' : row('🚼','유모차 대여', t.stroller)}
        ${bf && bf.restroom ? '' : row('🚻','화장실', t.restroom)}
        ${row('📍','주소', addr)}
        ${rowHtml('📞','전화', tel ? telLinks(tel) : '')}
        ${row('🏷️','분류', cat)}
        ${item._driveMin!=null ? row('🚗','내 위치에서', `약 ${item._driveMin}분 (${item._driveKm}km)`) : ''}

        ${bf ? `<div class="bf-box" style="margin-top:12px;">
            <div class="bf-title">♿ 무장애 시설</div>
            <div class="bf-detail" style="display:block;">${barrierFreeDetailHtml(bf)}</div></div>` : ''}

        ${!info && !intro && !common && !tel ? `<p class="small mt-3 mb-0" style="color:var(--yeoro-muted);">
            추가 정보를 찾지 못했어요.</p>` : ''}

        <div style="display:flex;gap:8px;margin-top:16px;flex-wrap:wrap;">
            ${common && common.homepage ? '<button class="y-btn-secondary" id="info-home" style="flex:1 1 40%;margin:0;">🌐 홈페이지</button>' : ''}
            ${info && info.placeUrl ? '<button class="y-btn-secondary" id="info-kakao" style="flex:1 1 40%;margin:0;">🗺️ 카카오맵에서 보기</button>' : ''}
            ${(item.lat&&item.lng) ? '<button class="y-btn-primary" id="info-route" style="flex:1 1 40%;padding:13px;">🚗 길찾기</button>' : ''}
        </div>`;

    /* 주소·이름은 바깥에서 온 글이라 onclick 문자열에 넣지 않고 직접 연결한다 */
    const on = (id, fn) => document.getElementById(id)?.addEventListener('click', fn);
    on('info-home',  () => openExternal(common.homepage));
    on('info-kakao', () => openExternal(info.placeUrl));
    on('info-route', () => openKakaoRoute(item.name, item.lat, item.lng));
    on('info-more',  e => {
        const open = document.getElementById('info-overview').classList.toggle('open');
        e.currentTarget.textContent = open ? '접기' : '더 보기';
    });
}

/* 무장애 시설 설명 목록 — 카드와 정보 창에서 함께 쓴다 */
function barrierFreeDetailHtml(bf) {
    return Object.keys(bf).map(k => {
        const label = BARRIER_FREE_LABELS[k];
        return label ? `<div><b>${label[1]}</b> — ${esc(bfText(bf[k]))}</div>` : '';
    }).join('');
}

/* 외부 페이지 열기 — 앱에서는 네이티브가 가로채 밖에서 연다 */
/* 카카오맵 등 외부 페이지 열기.
   앱(WebView)에서는 네이티브에 맡겨 브라우저 탭으로만 띄운다 —
   location.href로 넘기면 여로 화면 자체가 그 페이지로 바뀌어버릴 수 있다. */
function openExternal(url) {
    if (window.YeoroNative && typeof window.YeoroNative.openExternalUrl === 'function') {
        window.YeoroNative.openExternalUrl(url);
        return;
    }
    const win = window.open(url, '_blank');
    if (!win) location.href = url;
}

/* 무장애 시설 정보를 칩으로 그린다.
   눌러서 자세한 설명(예: "경사로가 가파른 편…")을 볼 수 있게 한다. */
function barrierFreeChips(item) {
    const bf = item.barrierFree;
    if (!bf) return '';
    const chips = Object.keys(bf).map(k => {
        const label = BARRIER_FREE_LABELS[k];
        if (!label) return '';
        /* "대여 불가"·"없음"인 시설은 칩으로 띄우지 않는다 (자세한 설명에는 그대로 나온다) */
        if (k !== 'route' && k !== 'exit' && !bfHas(bf, k)) return '';
        return `<span class="bf-chip">${label[0]} ${label[1]}</span>`;
    }).join('');
    if (!chips) return '';
    return `<div class="bf-box">
        <div class="bf-title">♿ 무장애 시설</div>
        <div class="bf-chips">${chips}</div>
        <div class="bf-detail">${barrierFreeDetailHtml(bf)}</div>
    </div>`;
}

/* 장소 카드 목록 렌더링 (카테고리 화면·검색 결과 공용) */
function renderPlaceCards(places, box) {
    box.innerHTML = '';
    places.forEach(item => {
        const inCart = cart.some(c=>c.id===item.id);
        const dist   = item._driveMin!=null ? `🚗 약 ${item._driveMin}분 (${item._driveKm}km) · `
                     : item._dist!=null     ? `직선거리 ${item._dist}km · ` : '';
        const access = accessInfo(item);
        const listed = ['관광명소', '먹거리'].includes(item.category);     // 무장애/일반을 구분해 보여줄 곳
        const card   = document.createElement('div');
        card.className = 'place-card';
        card.dataset.pid = item.id;   // 백그라운드 실도로 갱신 시 라벨 찾기용
        card.innerHTML = `
            <div class="place-name">${esc(item.name)}${sourceBadge(item.source||'local')}${listed ? ' ' + accessTag(item) : ''}</div>
            <div class="place-meta">${dist}세종시</div>
            <div class="place-desc">${esc(item.desc||'')}</div>
            ${item.source === 'egen' ? '<div class="er-box"><div class="er-state">응급실 병상을 확인하는 중...</div></div>' : ''}
            ${item.tel?`<div style="font-size:.78em;color:var(--yeoro-muted);margin-bottom:6px;">${telLinks(item.tel)}</div>`:''}
            ${listed && access.note ? `<div class="timeline-warn">⚠️ ${esc(access.note)}</div>` : ''}
            ${barrierFreeChips(item)}
            <button class="info-btn">ℹ️ 정보</button>
            ${(item.lat&&item.lng)?`<button class="route-btn">🚗 길찾기</button>`:''}
            <button class="add-btn" ${inCart?'disabled style="opacity:.5"':''}>
                ${inCart?'담김':'추가'}</button>`;
        const er = card.querySelector('.er-box');
        if (er) { er.dataset.pid = item.id; er.dataset.hpid = item.hpid || ''; er.dataset.name = item.name; }
        card.querySelector('.route-btn')?.addEventListener('click', ()=>{
            openKakaoRoute(item.name, item.lat, item.lng);
        });
        /* 무장애 칸을 누르면 자세한 설명이 펼쳐진다 */
        card.querySelector('.bf-box')?.addEventListener('click', e=>{
            e.currentTarget.classList.toggle('open');
        });
        card.querySelector('.info-btn')?.addEventListener('click', ()=>openPlaceInfo(item));
        card.querySelector('.add-btn').addEventListener('click', e=>{
            if(inCart) return;
            pushToCart(item);
            e.target.disabled=true; e.target.textContent='담김'; e.target.style.opacity='.5';
        });
        box.appendChild(card);
    });
}

/* ── 상단 통합 검색 ──────────────────────────────────────────────
   관광명소·음식점·축제·의료기관을 한 번에 검색한다.
   이름·주소·분류뿐 아니라 무장애 안내 문구도 찾는다 — "수유실", "휠체어 대여",
   "점자블록"으로 검색하면 그 시설이 있는 곳이 나온다.
   미리받기(prefetch) 캐시 덕에 대부분 즉시 결과가 나온다. */
const SEARCH_CATEGORIES = ['관광명소','먹거리','축제','의료기관'];

/* 무장애 정보를 검색용 글로 바꾼다. '대여 불가'·'없음'인 시설은 넣지 않는다. */
function barrierFreeSearchText(place) {
    const bf = place.barrierFree;
    if (!bf) return '';
    const words = Object.keys(bf)
        .filter(k => BARRIER_FREE_LABELS[k] && (k === 'route' || k === 'exit' || bfHas(bf, k)))
        .map(k => `${BARRIER_FREE_LABELS[k][1]} ${bfText(bf[k])}`);
    return `무장애 ${words.join(' ')}`;
}
/* 띄어쓰기로 나눈 낱말이 모두 들어 있으면 찾은 것으로 본다 ("공원 수유실") */
function placeMatches(place, query) {
    const hay = `${place.name||''} ${place.addr||''} ${place.desc||''} ${barrierFreeSearchText(place)}`.toLowerCase();
    const flat = hay.replace(/\s/g, '');
    return String(query).toLowerCase().split(/\s+/).filter(Boolean)
        .every(w => hay.includes(w) || flat.includes(w));
}

function onSearchInput(value) {
    document.getElementById('search-clear').style.display = value ? 'inline' : 'none';
}
function clearGlobalSearch() {
    const input = document.getElementById('global-search-input');
    if (input) input.value = '';
    document.getElementById('search-clear').style.display = 'none';
    /* 검색 지우면 현재 선택된 카테고리(없으면 관광명소)로 돌아간다 */
    const active = document.querySelector('.cat-tab.active');
    const cat = active ? active.id.replace('tab-','') : '관광명소';
    loadUnifiedCategory(cat);
}

async function runGlobalSearch(query) {
    const q = (query || '').trim();
    if (!q) {
        const active = document.querySelector('.cat-tab.active');
        loadUnifiedCategory(active ? active.id.replace('tab-','') : '관광명소');
        return;
    }

    const seqNow = ++_listSeq;
    document.querySelectorAll('.cat-tab').forEach(b=>b.classList.remove('active'));
    changeScreen('api-list');
    _listFilters.clear();
    renderListFilters('');
    const box = document.getElementById('dynamic-api-cards-injection-box');
    box.innerHTML = `<div style="text-align:center;padding:48px 0;color:var(--yeoro-muted);">
        <div style="font-size:2em;margin-bottom:8px;">🔍</div>
        <div style="font-size:.85em;font-weight:600;">"${esc(q)}" 검색 중...</div></div>`;

    /* 전 카테고리 목록만 불러와(소요시간 계산은 생략) 이름·주소·설명·무장애 문구에서 검색 */
    const lists = await Promise.all(
        SEARCH_CATEGORIES.map(c=>getPlaces(c, { withDrive:false })));
    if (seqNow !== _listSeq) return;
    const seen = new Set();
    const results = [];
    lists.flat().forEach(p=>{
        if (!seen.has(p.id) && placeMatches(p, q)) { seen.add(p.id); results.push(p); }
    });
    /* 이름에 검색어가 든 곳을 먼저, 그 안에서 가까운 순 정렬 */
    const flatQ = q.toLowerCase().replace(/\s/g, '');
    const byName = p => (p.name||'').toLowerCase().replace(/\s/g, '').includes(flatQ) ? 0 : 1;
    const key = p => p._driveMin!=null ? p._driveMin : p._dist!=null ? p._dist*3 : Infinity;
    results.sort((a,b)=>byName(a)-byName(b) || key(a)-key(b));

    showPlaceList(results, 'search', q);
}
