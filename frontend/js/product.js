/* ── 맞춤형 여행상품 ─────────────────────────────────────────────
   좋아하는 장소 유형과 음식 종류를 고르면, 당일치기 또는 1박 2일
   코스를 그 취향에 맞춰 자동으로 짜준다.

   코스 짜는 방식 (사용자가 하루를 보내는 순서에 맞춤)
     당일치기 : 관광지 → 음식점 → 카페 → 관광지          (4곳)
     1박 2일  : 하루씩 나눠, 날마다 관광지로 시작해 점심을 먹는다
   어느 장소를 넣고 어떤 순서로 돌지는 course.js의 규칙(동선·식사·야경·휴관일)을 따른다.
   ────────────────────────────────────────────────────────────────*/

/* 관광지 취향 — 관광공사 분류(cat2)와 무장애 정보로 가른다 */
const SPOT_THEMES = [
    { key:'barrierfree', label:'♿ 무장애',   match: p => !!p.barrierFree },
    { key:'park',        label:'🌳 공원·자연', match: p => /공원|수목원|숲|호수|생태|자연|둘레|정원|습지/.test(p.name)
                                                        || /자연관광지|휴양관광지/.test(p.desc||'') },
    { key:'culture',     label:'🎨 문화시설', match: p => /문화시설|박물관|미술관|전시|도서관|공연|전당|센터/.test(`${p.desc||''} ${p.name}`) },
    { key:'history',     label:'🏛️ 역사',     match: p => /역사관광지|유적|사찰|고택|서원|향교|성지/.test(`${p.desc||''} ${p.name}`)
                                                        || /사(?![ا-힣])|암$|묘$|총$/.test(p.name) },
    { key:'experience',  label:'🎪 체험·레포츠', match: p => /체험관광지|레포츠|체험|캠핑|놀이|테마/.test(`${p.desc||''} ${p.name}`) },
];

/* 음식 취향 — 관광공사 음식 분류(cat3)를 이름·설명으로 판별 */
const FOOD_THEMES = [
    { key:'cafe',    label:'☕ 카페·디저트', match: p => /카페|커피|베이커리|제과|디저트|찻집|브런치|roast|coffee/i.test(`${p.name} ${p.desc||''}`) },
    { key:'korean',  label:'🍚 한식',       match: p => /한식|국밥|칼국수|김치|한정식|백반|비빔|찌개|삼겹|갈비|국수|해장|손맛|밥/.test(`${p.name} ${p.desc||''}`) },
    { key:'snack',   label:'🍢 분식',       match: p => /분식|떡볶|김밥|만두|튀김|우동|라면|순대/.test(`${p.name} ${p.desc||''}`) },
    { key:'western', label:'🍝 양식',       match: p => /양식|파스타|피자|스테이크|버거|레스토랑|이탈리|western/i.test(`${p.name} ${p.desc||''}`) },
    { key:'asian',   label:'🍜 중식·일식',  match: p => /중식|일식|짜장|짬뽕|초밥|스시|라멘|우육|돈까스|돈가스|덮밥|회$|횟집/.test(`${p.name} ${p.desc||''}`) },
];

let _tripType = 'day';                 // 'day'(당일치기) | 'overnight'(1박 2일)
let _spotPicks = new Set();            // 고른 관광지 취향
let _foodPicks = new Set();            // 고른 음식 취향
let _courseCount = 4;                  // 코스에 넣을 장소 수 (사용자가 고른다)

/* 고를 수 있는 장소 수 — 기간에 따라 알맞은 범위를 보여준다 */
const COUNT_RANGE = { day: [3,4,5,6], overnight: [5,6,7,8,9,10] };

/* ── 화면 열기 ─────────────────────────────────────────────────── */
function openTravelProduct() {
    renderThemeChips();
    setTripType(_tripType);
    changeScreen('product');
}

/* ── 장소 수 고르기 ────────────────────────────────────────────── */
function renderCountPicker() {
    const box = document.getElementById('prod-count');
    if (!box) return;
    const range = COUNT_RANGE[_tripType];

    /* 기간을 바꾸면 그 기간에 맞는 수로 자동 조정 */
    if (!range.includes(_courseCount)) {
        _courseCount = _tripType === 'overnight' ? 6 : 4;
    }

    box.innerHTML = range.map(n => `
        <button class="count-chip ${n === _courseCount ? 'on' : ''}" data-n="${n}">${n}곳</button>
    `).join('');
    box.querySelectorAll('.count-chip').forEach(btn => {
        btn.addEventListener('click', () => {
            _courseCount = parseInt(btn.dataset.n, 10);
            renderCountPicker();
        });
    });

    /* 어떤 순서로 짜이는지 미리 알려준다 */
    const hint = document.getElementById('prod-count-hint');
    if (hint) {
        const names = { spot:'관광지', meal:'음식점', cafe:'카페' };
        const days = buildCoursePlan(_courseCount, _tripType).map(d => d.map(s => names[s]).join(' → '));
        hint.innerHTML = days.length === 1 ? days[0]
            : days.map((d, i) => `<b>${i + 1}일차</b> ${d}`).join('<br>');
    }
}

/* 고른 장소 수에 맞춰 날짜별 순서를 만든다. [[1일차…], [2일차…]]
   하루를 보내는 흐름을 따른다 — 관광지로 시작해 식사와 카페를 사이에 끼운다.
     3곳 : 관광지 → 음식점 → 관광지
     4곳 : 관광지 → 음식점 → 카페 → 관광지
     6곳 : 관광지 → 음식점 → 카페 → 관광지 → 관광지 → 음식점(저녁)
   1박 2일은 날마다 점심이 들어가고, 7곳부터는 첫날 저녁도 들어간다. */
const COURSE_DAY_FLOW = {
    1: ['spot'],
    2: ['spot','meal'],
    3: ['spot','meal','spot'],
    4: ['spot','meal','cafe','spot'],
    5: ['spot','meal','cafe','spot','spot'],
    6: ['spot','meal','cafe','spot','spot','meal'],
};
const OVERNIGHT_FLOW = {
    5:  [['spot','meal','spot'], ['spot','meal']],
    6:  [['spot','meal','cafe','spot'], ['spot','meal']],
    7:  [['spot','meal','spot','spot','meal'], ['spot','meal']],
    8:  [['spot','meal','spot','spot','meal'], ['spot','meal','spot']],
    9:  [['spot','meal','cafe','spot','spot','meal'], ['spot','meal','spot']],
    10: [['spot','meal','cafe','spot','spot','meal'], ['spot','meal','cafe','spot']],
};
function buildCoursePlan(count, tripType) {
    if (tripType === 'overnight') return [...OVERNIGHT_FLOW[Math.max(5, Math.min(10, count))]];
    return [COURSE_DAY_FLOW[Math.max(1, Math.min(6, count))]];
}

function themeChipHtml(t, picked) {
    return `<button class="theme-chip" data-key="${t.key}"
        style="border:1.5px solid ${picked?'var(--yeoro-blue)':'var(--yeoro-border)'};
               background:${picked?'var(--yeoro-blue)':'var(--yeoro-white)'};
               color:${picked?'#fff':'var(--yeoro-text)'};
               border-radius:12px;padding:9px 13px;font-size:.85em;font-weight:700;cursor:pointer;">
        ${t.label}</button>`;
}

function renderThemeChips() {
    const spotBox = document.getElementById('prod-spot-themes');
    const foodBox = document.getElementById('prod-food-themes');
    if (!spotBox || !foodBox) return;

    spotBox.innerHTML = SPOT_THEMES.map(t => themeChipHtml(t, _spotPicks.has(t.key))).join('');
    foodBox.innerHTML = FOOD_THEMES.map(t => themeChipHtml(t, _foodPicks.has(t.key))).join('');

    spotBox.querySelectorAll('.theme-chip').forEach(btn => {
        btn.addEventListener('click', () => toggleTheme(_spotPicks, btn.dataset.key));
    });
    foodBox.querySelectorAll('.theme-chip').forEach(btn => {
        btn.addEventListener('click', () => toggleTheme(_foodPicks, btn.dataset.key));
    });
}

function toggleTheme(set, key) {
    if (set.has(key)) set.delete(key); else set.add(key);
    renderThemeChips();
}

function setTripType(kind) {
    _tripType = kind;
    document.querySelectorAll('.prod-trip').forEach(btn => {
        const on = btn.dataset.trip === kind;
        btn.style.background  = on ? 'var(--yeoro-blue)' : 'var(--yeoro-white)';
        btn.style.color       = on ? '#fff' : 'var(--yeoro-text)';
        btn.style.borderColor = on ? 'var(--yeoro-blue)' : 'var(--yeoro-border)';
    });
    renderCountPicker();       // 기간에 맞는 장소 수 선택지로 갱신
}

/* ── 코스 만들기 ───────────────────────────────────────────────── */
function pickByThemes(pool, themes, picks) {
    if (!picks.size) return [...pool];                    // 안 고르면 전체에서
    const rules = themes.filter(t => picks.has(t.key));
    const hit = pool.filter(p => rules.some(r => r.match(p)));
    return hit.length ? hit : [...pool];                  // 고른 취향에 맞는 곳이 없으면 전체에서
}

async function generateTravelProduct() {
    const seq = beginCourse('✨ 취향에 맞는 코스를 짜는 중...');
    const { spots, foods } = await loadCoursePlaces();
    if (seq !== _courseSeq) return;

    /* 취향으로 후보를 좁힌다. 골프장·캠핑장은 '체험·레포츠'를 골랐을 때만 넣는다. */
    const wantsActivity = _spotPicks.has('experience');
    const spotPool = pickByThemes(spots.filter(p => wantsActivity || isCourseSpot(p)), SPOT_THEMES, _spotPicks);
    const cafePool = foods.filter(p => placeKind(p) === 'cafe');
    const mealPool = pickByThemes(
        foods.filter(isMealPlace),                      // 카페가 아닌 식사 장소
        FOOD_THEMES.filter(t => t.key !== 'cafe'),
        new Set([..._foodPicks].filter(k => k !== 'cafe'))
    );
    /* '무장애'를 골랐으면 식당과 카페도 무장애 정보가 있는 곳을 먼저 쓴다 */
    const barrierOnly = list => {
        if (!_spotPicks.has('barrierfree')) return list;
        const ok = list.filter(isBarrierFreeReady);
        return ok.length >= 3 ? ok : list;
    };

    /* 코스 순서 — 고른 장소 수에 맞춰 날짜별로 자리를 만든다 */
    const plan = buildCoursePlan(_courseCount, _tripType);
    const firstLength = slotsLength(timeSlots(plan[0], DAY_START, new Date()));
    const clock = planClock(firstLength, _tripType === 'overnight' ? HM(13) : LAST_START);
    /* 점심때에 출발하면 관광지보다 점심을 먼저 먹는다 */
    if (!clock.offset && clock.first >= HM(11, 40) && clock.first <= HM(13, 40) && plan[0][1] === 'meal') {
        const [spot, meal, ...rest] = plan[0];
        plan[0] = [meal, spot, ...rest];
    }
    const slots = plan.flatMap((types, day) => {
        const date = addDays(clock.date, day);
        return timeSlots(types, day ? DAY_START : clock.first, date).map(s => ({ ...s, day, date }));
    });

    const themes = SPOT_THEMES.filter(t => _spotPicks.has(t.key) && t.key !== 'barrierfree');
    const foodThemes = FOOD_THEMES.filter(t => _foodPicks.has(t.key));
    const course = await designCourse('product', slots, {
        spot: spotPool,
        night: spots.filter(p => !_spotPicks.has('barrierfree') || isBarrierFreeReady(p)),
        meal: barrierOnly(mealPool), cafe: barrierOnly(cafePool),
    }, {
        offset: clock.offset,
        /* 고른 취향에 맞아서 들어간 곳은 그 취향을 이유로 보여준다 */
        reasons: places => Object.fromEntries(places.map(p => {
            const rule = (p.category === '먹거리' ? foodThemes : themes).find(t => t.match(p));
            if (!rule) return [p.id, []];
            const [icon, ...label] = rule.label.split(' ');
            return [p.id, [[icon, label.join(' ')]]];
        })),
    });
    if (seq !== _courseSeq) return;
    if (!course) { scheduleMessage('추천할 장소를 찾지 못했어요.'); return; }

    await presentCourse(course, seq);

    /* 어떤 상품인지 안내 배너 */
    const tripName = _tripType === 'overnight' ? '1박 2일' : '당일치기';
    const picked = [...SPOT_THEMES, ...FOOD_THEMES]
        .filter(t => _spotPicks.has(t.key) || _foodPicks.has(t.key))
        .map(t => t.label).join(' · ');
    setScheduleBanner(`✨ <b>${tripName} 맞춤 코스 · ${cart.length}곳</b>` +
        (picked ? `<br><span style="font-size:.9em;">고른 취향: ${picked}</span>` : ''));
    showRecommendActions('product');
}
