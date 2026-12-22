/* ── 추천 결과 확정/재추천 ─────────────────────────────────────────
   추천은 곧바로 여행로그에 저장하지 않는다. 사용자가 [이대로 여행하기]를
   눌러 마음에 든다고 확인했을 때만 기록으로 남긴다.                    */
let _lastRecommendKind = null;   // 'random' | 'weather' | 'product' | 'barrier'

function showRecommendActions(kind) {
    _lastRecommendKind = kind;
    document.getElementById('recommend-actions')?.classList.remove('hidden');
}
function hideRecommendActions() {
    document.getElementById('recommend-actions')?.classList.add('hidden');
    _lastRecommendKind = null;
}
function confirmRecommendation() {
    if (!cart.length) { showToast('추천된 장소가 없어요', 'error'); return; }
    addToTravelLog(cart, _lastRecommendKind || 'random');
    hideRecommendActions();
    showToast('여행로그에 저장됐어요 ✓ 즐거운 여행 되세요!');
}
function retryRecommendation() {
    if (_lastRecommendKind === 'weather')      generateWeatherSchedule();
    else if (_lastRecommendKind === 'product') generateTravelProduct();
    else if (_lastRecommendKind === 'barrier') generateBarrierFreeSchedule();
    else                                       generateRandomSchedule();
}

/* ── 추천 화면 공통 ────────────────────────────────────────────── */
function setScheduleBanner(html) {
    const banner = document.getElementById('weather-banner');
    if (!banner) return;
    banner.innerHTML = html || '';
    banner.classList.toggle('hidden', !html);
}
function scheduleMessage(text) {
    const box = document.getElementById('schedule-timeline-box');
    box.innerHTML = `<p class="text-center py-4 small m-0" style="color:var(--yeoro-muted);">${text}</p>`;
}

/* 추천은 받아오는 동안 다른 추천을 또 누를 수 있다.
   늦게 끝난 앞선 추천이 화면을 덮어쓰지 않도록 번호를 매긴다. */
let _courseSeq = 0;
function beginCourse(text) {
    const seq = ++_courseSeq;
    changeScreen('schedule');
    hideRecommendActions();
    setScheduleBanner('');
    document.getElementById('schedule-timeline-box').innerHTML =
        `<div style="text-align:center;padding:32px;color:var(--yeoro-muted);">${text}</div>`;
    return seq;
}
/* 완성된 코스를 화면에 올리고, 구간 이동시간을 길찾기 값으로 바꿔 다시 그린다 */
async function presentCourse(course, seq) {
    if (seq !== _courseSeq) return false;
    currentCourse = course;
    cart = course.days.flatMap(d => d.items.map(it => it.place));
    syncCartBadge();
    renderCourse(course);
    loadCourseLegs(course)
        .then(() => { if (currentCourse === course) renderCourse(course); })
        .catch(() => {});
    return true;
}

/* ── ♿ 무장애 코스 추천 ────────────────────────────────────────────
   휠체어·유모차로 들어갈 수 있다고 확인된 곳만으로 하루 코스를 짠다.
   관광지뿐 아니라 식당·카페도 무장애 정보가 있는 곳에서만 고른다.
   여로가 5060 세대·유아 동반 가족을 위한 앱인 만큼 가장 중요한 추천이다. */
async function generateBarrierFreeSchedule() {
    const seq = beginCourse('♿ 무장애 코스를 짜는 중...');
    const { spots, foods } = await loadCoursePlaces();
    if (seq !== _courseSeq) return;

    /* 접근이 어렵다고 적힌 곳은 뺀다. 그러고도 관광지가 세 곳이 안 되면
       어려운 곳을 후보에 되돌리고, 화면에서 주의 문구를 붙인다. */
    const ready = isBarrierFreeReady;
    let barrierSpots = spots.filter(p => ready(p) && isCourseSpot(p));
    if (barrierSpots.length < 3) barrierSpots = spots.filter(p => p.barrierFree && isCourseSpot(p));
    const lists = {
        spot:  barrierSpots,
        night: barrierSpots,
        meal:  foods.filter(p => ready(p) && isMealPlace(p)),
        cafe:  foods.filter(p => ready(p) && placeKind(p) === 'cafe'),
    };
    if (!lists.spot.length) { scheduleMessage('무장애 정보가 등록된 장소를 찾지 못했어요.'); return; }

    const clock = planClock();
    const slots = buildDaySlots(clock.first, clock.date).map(s => ({ ...s, day: 0, date: clock.date }));
    const course = await designCourse('barrier', slots, lists, { offset: clock.offset });
    if (seq !== _courseSeq) return;
    if (!course) { scheduleMessage('무장애 정보가 등록된 장소를 찾지 못했어요.'); return; }

    await presentCourse(course, seq);
    setScheduleBanner(`♿ <b>무장애 코스</b><br>
        <span style="font-size:.9em;">관광지와 식당 모두 휠체어·유모차로 갈 수 있다고 등록된 곳만 골랐어요.
        접근이 어렵다고 안내된 곳은 뺐어요.</span>`);
    showRecommendActions('barrier');
}

/* ── 🎲 랜덤 코스 ──────────────────────────────────────────────────
   축제는 기간이 정해져 있어 아무 날에나 갈 수 없으므로 추천에서 제외한다. */
async function generateRandomSchedule() {
    const seq = beginCourse('🎲 일정 생성 중...');
    const { spots, foods } = await loadCoursePlaces();
    if (seq !== _courseSeq) return;

    const clock = planClock();
    const slots = buildDaySlots(clock.first, clock.date).map(s => ({ ...s, day: 0, date: clock.date }));
    const spotList = spots.filter(isCourseSpot);
    const course = await designCourse('random', slots, {
        spot: spotList, night: spotList,
        meal: foods.filter(isMealPlace),
        cafe: foods.filter(p => placeKind(p) === 'cafe'),
    }, { offset: clock.offset });
    if (seq !== _courseSeq) return;
    if (!course) { scheduleMessage('추천할 장소를 찾지 못했어요.'); return; }

    await presentCourse(course, seq);
    showRecommendActions('random');   // [이대로 여행하기 / 다시 추천] 노출
}

/* ── 직접 담은 일정 ────────────────────────────────────────────────
   장바구니에 담은 곳을 이동이 짧고 식사 때에 맞는 순서로 다시 놓는다.
   좌표가 없는 곳은 거리를 잴 수 없어 맨 뒤에 둔다. */
async function recalculateAndSortRoute() {
    if (!cart.length) return;
    const seq = ++_courseSeq;
    setScheduleBanner('');
    const placed = cart.filter(p => p.lat && p.lng), unplaced = cart.filter(p => !(p.lat && p.lng));
    const build = () => {
        const needed = cart.reduce((a, p) => a + stayMinutes(p, cachedTourIntro(p)) + 15, 0);
        const clock = planClock(needed);
        const ordered = placed.length ? orderFreely(placed, clock.first, clock.date) : [];
        const places = [...ordered, ...unplaced];
        const slots = places.map((p, i) => ({ type: placeKind(p), at: i ? null : clock.first, day: 0, date: clock.date }));
        return makeCourse('cart', places, slots, { offset: clock.offset });
    };
    await presentCourse(build(), seq);

    /* 쉬는 날 안내는 받아 오는 대로 덧붙인다 (순서는 바꾸지 않는다) */
    const course = currentCourse;
    loadTourIntros(cart).then(() => {
        if (currentCourse !== course) return;
        applyTimetable(course);
        renderCourse(course);
    }).catch(() => {});
}

/* ── 일정 그리기 ───────────────────────────────────────────────── */
function chipHtml(icon, text, cls = '') {
    return `<span class="reason-chip ${cls}">${icon} ${esc(text)}</span>`;
}
/* 장소 이름 옆 표시 — 무장애 / 주의 / 일반을 구분한다 */
function accessTag(place) {
    const kind = placeKind(place);
    if (kind === 'med' || kind === 'fest') return '';
    const { level } = accessInfo(place);
    if (level === 'hard') return '<span class="bf-tag warn">⚠️ 접근 주의</span>';
    if (place.barrierFree) return '<span class="bf-tag">♿ 무장애</span>';
    return '<span class="bf-tag plain">일반</span>';
}
function legText(leg) {
    const about = leg.src === 'est' ? '예상 ' : '약 ';
    return leg.km ? `${about}${leg.min}분 (${leg.km}km)` : `${about}${leg.min}분`;
}

function renderCourse(course) {
    const box = document.getElementById('schedule-timeline-box');
    box.innerHTML = '';
    const all = course.days.flatMap(d => d.items);
    const single = course.days.length === 1;

    /* 맨 위 요약 — 언제부터 언제까지, 이동은 모두 몇 분인지 */
    const head = document.createElement('div');
    head.className = 'course-head';
    const when = ['오늘', '내일'][course.offset] || '';
    head.innerHTML = `
        <div class="course-when">📅 ${single
            ? `${when} ${dateLabel(course.days[0].date)} · ${hmLabel(course.days[0].items[0].arrive)} ~ ${hmLabel(course.days[0].end)}`
            : `${dateLabel(course.days[0].date)} ~ ${dateLabel(course.days[course.days.length - 1].date)}`}</div>
        <div class="course-total">🚗 총 이동시간 <b>${course.estimated ? '예상' : '약'} ${durationLabel(course.totalMin)}</b>
            (${course.totalKm}km) · ${all.length}곳</div>
        ${course.offset ? '<div class="course-note">지금 출발하면 다 둘러보기 어려워 내일 일정으로 짰어요.</div>' : ''}
        ${(course.notes || []).map(n => `<div class="course-note">${n}</div>`).join('')}
        ${(course.skipped || []).slice(0, 3).map(s =>
            `<div class="course-note">🗓️ ${esc(s.name)}: ${esc(s.why)} — 다른 곳으로 바꿨어요.</div>`).join('')}`;
    box.appendChild(head);

    let no = 0;
    course.days.forEach((day, di) => {
        if (!single) {
            const title = document.createElement('div');
            title.className = 'course-day';
            title.textContent = `${di + 1}일차 · ${dateLabel(day.date)} · ${hmLabel(day.items[0].arrive)} ~ ${hmLabel(day.end)}`;
            box.appendChild(title);
        }
        /* 하루치 경로를 카카오맵으로 — 카카오맵은 한 번에 6곳까지 받는다 */
        const routePlaces = day.items.map(it => it.place).filter(p => p.lat && p.lng);
        if (routePlaces.length >= 2) {
            const names = routePlaces.slice(0, 6).map(p => esc(p.name)).join(' → ');
            const summary = document.createElement('div');
            summary.className = 'course-route';
            summary.innerHTML = `
                <button class="btn w-100 fw-bold rounded-3 schedule-route-all-btn"
                    style="background:#FEE500;color:#191919;border:none;padding:10px 12px;font-size:.9em;">🚗 ${single ? '' : `${di + 1}일차 `}전체 경로 길찾기</button>
                <div class="course-route-names">내 위치 → ${names}${routePlaces.length > 6 ? ' 외' : ''}</div>`;
            summary.querySelector('.schedule-route-all-btn')
                .addEventListener('click', () => openKakaoRouteForPlaces(routePlaces));
            box.appendChild(summary);
        }

        day.items.forEach((it, i) => {
            const p = it.place;
            no++;
            if (it.leg) {
                const leg = document.createElement('div');
                leg.className = 'timeline-leg';
                const from = i === 0 ? (di === 0 ? '내 위치에서' : '1일차 마지막 장소에서') : '다음 장소까지';
                leg.textContent = `🚗 ${from} ${legText(it.leg)}`
                    + (i === 0 && di === 0 ? ` · ${hmLabel(day.depart)} 출발` : '');
                box.appendChild(leg);
            }
            const node = document.createElement('div');
            node.className = 'timeline-node';
            node.dataset.pid = p.id;
            const access = accessInfo(p);
            const rest = restroomInfo(p);
            const showRest = it.kind !== 'med';
            const intro = cachedTourIntro(p);
            node.innerHTML = `
                <div class="timeline-time">${hmLabel(it.arrive)} 도착 <span>· 약 ${durationLabel(it.stay)} 머물기</span></div>
                <div class="timeline-title">${esc(p.name)} ${accessTag(p)}</div>
                <div class="timeline-sub">${esc(p.category)}${it.kind === 'cafe' ? ' · 카페' : ''}</div>
                <div class="reason-chips">
                    ${reasonChips(it, course, day.date).map(c => chipHtml(c[0], c[1])).join('')}
                    ${showRest ? chipHtml('🚻', rest.text, rest.state === 'yes' ? '' : 'muted') : ''}
                </div>
                ${it.closed ? `<div class="timeline-warn">🗓️ ${esc(it.closed)} — 다른 날이나 다른 곳을 골라 주세요.</div>` : ''}
                ${access.note ? `<div class="timeline-warn">⚠️ ${esc(access.note)}</div>` : ''}
                ${course.weatherMode === 'snow' ? '<div class="timeline-warn">⚠️ 눈길 미끄럼 주의 — 자동차 경로 이용 권장</div>' : ''}
                ${intro && intro.rest ? `<div class="timeline-rest">쉬는 날: ${esc(intro.rest.split('\n')[0].slice(0, 60))}</div>` : ''}
                <div class="timeline-btns">
                    ${(p.lat && p.lng)
                        ? '<button class="btn btn-sm px-3 fw-bold rounded-3 timeline-route-btn">🚗 길찾기</button>'
                        : '<span class="timeline-rest">위치 정보가 없어 길찾기를 지원하지 않아요</span>'}
                    <button class="btn btn-sm px-3 fw-bold rounded-3 timeline-info-btn">ℹ️ 정보</button>
                </div>`;
            /* 앞 장소에서 이 장소까지의 길을 연다 — 위에 적힌 이동시간과 같은 구간 */
            node.querySelector('.timeline-route-btn')
                ?.addEventListener('click', () => openKakaoRoute(p.name, p.lat, p.lng, i === 0 ? null : it.from));
            node.querySelector('.timeline-info-btn').addEventListener('click', () => openPlaceInfo(p));
            box.appendChild(node);

            const next = day.items[i + 1];
            if (next && next.slack >= 10) {
                const slack = document.createElement('div');
                slack.className = 'timeline-leg';
                slack.textContent = `☕ 식사 전 여유 시간 약 ${durationLabel(next.slack)}${next.slack >= 40 ? ' — 근처 카페에서 쉬어 가도 좋아요' : ''}`;
                box.appendChild(slack);
            }
        });
        if (day.end > HM(22)) {
            const late = document.createElement('div');
            late.className = 'course-note';
            late.textContent = '⏰ 하루에 다 돌기에는 빠듯해요. 몇 곳을 줄이는 편이 좋아요.';
            box.appendChild(late);
        }
    });

    const foot = document.createElement('div');
    foot.className = 'course-foot';
    foot.textContent = '이동시간은 지금 교통 기준 자동차 시간이에요. 머무는 시간은 권장값이라 편하게 조절하세요.';
    box.appendChild(foot);
}

/* ── 앱 내부 카카오맵 길찾기 ─────────────────────────────────────
   외부 브라우저/웹사이트로 나가지 않고, 카카오맵 JavaScript SDK를
   앱 안의 지도 화면(#inapp-map-screen)에 띄운다.
   출발지는 위치 게이트에서 잡아둔 현재 위치(userLoc)가 자동으로 들어간다. */
let _kakaoSdkPromise = null;
function loadKakaoMapSdk() {
    if (window.kakao && window.kakao.maps && window.kakao.maps.Map) return Promise.resolve(true);
    if (!API_CONFIG.KAKAO_JS_KEY) return Promise.resolve(false);
    if (_kakaoSdkPromise) return _kakaoSdkPromise;
    _kakaoSdkPromise = new Promise(resolve => {
        const s = document.createElement('script');
        s.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${API_CONFIG.KAKAO_JS_KEY}&autoload=false`;
        s.onload = () => kakao.maps.load(() => resolve(true));
        s.onerror = () => { _kakaoSdkPromise = null; resolve(false); };
        document.head.appendChild(s);
    });
    return _kakaoSdkPromise;
}

function kakaoRoutePoint(name, lat, lng, fallback='도착지') {
    const safeName = String(name)
        .replace(/[,\/]/g, ' ')
        .trim() || fallback;
    return `${encodeURIComponent(safeName)},${lat},${lng}`;
}

/* 카카오맵 공식 길찾기 링크 — 출발지(내 위치)와 도착지가 자동 입력된 채
   실제 도로 경로·소요시간 안내 화면이 열린다.
   패턴: https://map.kakao.com/link/from/이름,위도,경도/to/이름,위도,경도 */
function kakaoRouteUrl(name, lat, lng, from) {
    const start = from && from.lat && from.lng ? from : { name: '내 위치', ...userLoc };
    return 'https://map.kakao.com/link/from/' +
        kakaoRoutePoint(start.name, start.lat, start.lng, '내 위치') +
        `/to/${kakaoRoutePoint(name, lat, lng)}`;
}

/* 여러 목적지가 있는 일정은 현재 위치를 출발지로 두고,
   앞 장소들은 순서대로 경유지, 마지막 장소는 도착지로 넘긴다.
   카카오맵 경유지는 최대 5개라 장소는 최대 6개까지만 링크에 포함된다. */
function kakaoRouteUrlForPlaces(places) {
    const routePlaces = (places || []).filter(item => item && item.lat && item.lng);
    if (routePlaces.length === 0) return null;
    if (routePlaces.length === 1) {
        const only = routePlaces[0];
        return kakaoRouteUrl(only.name, only.lat, only.lng);
    }

    const kakaoLimitPlaces = routePlaces.slice(0, 6);
    const points = [
        kakaoRoutePoint('내 위치', userLoc.lat, userLoc.lng, '내 위치'),
        ...kakaoLimitPlaces.map(item => kakaoRoutePoint(item.name, item.lat, item.lng)),
    ];
    return `https://map.kakao.com/link/by/car/${points.join('/')}`;
}

/* 길찾기 버튼 → 카카오맵 길찾기로 바로 연결.
   from을 주면 그 장소에서, 안 주면 내 위치에서 출발한다.
   (앱 안 미리보기 지도는 showInAppRoutePreview로 유지 — 필요 시 재사용) */
function openKakaoRoute(name, lat, lng, from) {
    if (!lat || !lng) { showToast('이 장소는 좌표 정보가 없어 길찾기를 열 수 없어요', 'error'); return; }
    const url = kakaoRouteUrl(name, lat, lng, from);
    /* 앱은 네이티브 브라우저 탭으로, 웹은 새 탭으로 (openExternal이 알아서 구분) */
    openExternal(url);
}

function openKakaoRouteForPlaces(places) {
    const routePlaces = (places || []).filter(item => item && item.lat && item.lng);
    if (!routePlaces.length) {
        showToast('좌표 정보가 있는 장소가 없어 길찾기를 열 수 없어요', 'error');
        return;
    }
    if (routePlaces.length < (places || []).length) {
        showToast('좌표가 없는 장소는 경로에서 제외했어요');
    }
    if (routePlaces.length > 6) {
        showToast('카카오맵 경유지는 최대 5개라 앞 6개 장소까지만 연결했어요');
    }

    const url = kakaoRouteUrlForPlaces(routePlaces);
    if (!url) return;
    openExternal(url);
}

/* 앱 안 지도 미리보기(마커 + 직선) — 길찾기 본 기능은 openKakaoRoute가 담당 */
async function showInAppRoutePreview(name, lat, lng) {
    if (!lat || !lng) { showToast('이 장소는 좌표 정보가 없어 길찾기를 열 수 없어요', 'error'); return; }
    const ok = await loadKakaoMapSdk();
    if (!ok) {
        showToast('카카오맵 연동 준비 중이에요 — 카카오 JavaScript 키를 설정하면 앱 안에서 지도가 열려요', 'error');
        return;
    }
    document.getElementById('inapp-map-screen').classList.remove('hidden');
    document.getElementById('inapp-map-title').textContent = `${name} 길찾기`;

    const from = new kakao.maps.LatLng(userLoc.lat, userLoc.lng);
    const to   = new kakao.maps.LatLng(lat, lng);
    const map  = new kakao.maps.Map(document.getElementById('inapp-map'), { center: from, level: 7 });

    new kakao.maps.Marker({ map, position: from, title: '내 위치' });
    new kakao.maps.Marker({ map, position: to,   title: name });
    new kakao.maps.Polyline({
        map, path: [from, to],
        strokeWeight: 4, strokeColor: '#2b6cf6', strokeStyle: 'shortdash', strokeOpacity: .85,
    });
    const bounds = new kakao.maps.LatLngBounds();
    bounds.extend(from); bounds.extend(to);
    map.setBounds(bounds, 60);

    const km = haversine(userLoc.lat, userLoc.lng, lat, lng);
    const info = document.getElementById('inapp-map-info');
    info.innerHTML =
        `출발: <b>내 위치</b> (자동 입력됨) → 도착: <b>${esc(name)}</b><br>직선거리 약 ${km}km<br>
        <a href="#" class="inapp-route-link" style="font-weight:700;">🚗 카카오맵 길안내 시작 →</a>`;
    info.querySelector('.inapp-route-link')?.addEventListener('click', e => {
        e.preventDefault();
        openKakaoRoute(name, lat, lng);
    });
}

function closeInAppMap() {
    document.getElementById('inapp-map-screen').classList.add('hidden');
}
