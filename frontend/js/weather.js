/* ── 날씨 맞춤 코스 추천 ─────────────────────────────────────────
   기상청 실황(callWeatherNow)을 읽어 오늘 날씨에 맞는 일정을 자동 구성한다.
   - 맑음: 야외 명소 위주 + 실내 1곳 + 맛집
   - 비:   실내(박물관·전시·문화시설) 위주로 젖지 않는 코스
   - 눈:   미끄럼 위험 → 이동시간이 가장 짧은 실내 위주로 짜고 경고 안내
   - 강풍: 다리·호숫가·공원을 피하고 실내 위주로
   - 폭염/한파: 실내 위주 + 무리하지 않는 동선 (한파는 바람을 더한 체감온도로 판단)
   ─────────────────────────────────────────────────────────────────*/

/* 실내 판별은 "장소 이름"으로만 한다.
   분류명(desc)에 키워드를 대면 '역사관'⊂'역사관광지', '체험관'⊂'체험관광지' 같은
   부분일치 충돌로 야외 장소가 실내로 오인된다. desc는 '문화시설'만 신뢰. */
const INDOOR_WORDS  = ['박물관','미술관','도서관','전시','갤러리','아트','공연','영화',
                       '전당','과학관','기념관','역사관','체험관','홍보관','컨벤션',
                       '아쿠아','키즈','온천','스파','시장','쇼핑','실내','센터'];

function isIndoorPlace(p) {
    if ((p.desc || '').includes('문화시설')) return true;      // 관광공사 공식 실내 분류
    return INDOOR_WORDS.some(w => (p.name || '').includes(w));
    /* 그 외(자연·역사·휴양·체험관광지 등)는 야외로 간주 —
       비·눈 오는 날 야외가 실내로 잘못 들어가는 것이 최악이므로 기본값은 야외 */
}

/* ── 날씨 캐시 (5분) — 홈 패널·코스 추천이 재조회 없이 즉시 쓴다 ── */
const WEATHER_TTL = 5 * 60 * 1000;
let _weatherCache = null;
async function getWeatherCached() {
    if (_weatherCache && Date.now() - _weatherCache.ts < WEATHER_TTL) return _weatherCache.data;
    try {
        const saved = JSON.parse(localStorage.getItem('yeoro_weather_v1') || 'null');
        if (saved && Date.now() - saved.ts < WEATHER_TTL) { _weatherCache = saved; return saved.data; }
    } catch(e) {}
    return refreshWeatherNow();
}

/* 캐시를 무시하고 기상청에서 새로 받아온다 (실시간 감시용) */
async function refreshWeatherNow() {
    const data = await callWeatherNow();
    if (data) {
        _weatherCache = { ts: Date.now(), data };
        try { localStorage.setItem('yeoro_weather_v1', JSON.stringify(_weatherCache)); } catch(e) {}
        return data;
    }
    return _weatherCache ? _weatherCache.data : null;   // 실패 시 마지막 값 유지
}

/* ── 바람 ──────────────────────────────────────────────────────────
   기상청 예보용어: 4~9m/s '약간 강한 바람', 9~14m/s '강한 바람', 14m/s부터 강풍주의보.
   유모차·휠체어는 바람에 밀리기 쉬워 '강한 바람'(9m/s)부터 야외를 피한다. */
const WIND_STRONG = 9;
const WIND_BREEZY = 4;
function windLabel(w) {
    if (!w || w.wind == null) return '';
    const word = w.wind >= 14 ? '매우 강한 바람' : w.wind >= WIND_STRONG ? '강한 바람'
               : w.wind >= WIND_BREEZY ? '약간 강한 바람' : '약한 바람';
    return `${word} ${w.wind}m/s`;
}
/* 바람을 더한 체감온도 (기상청 겨울철 산출식 — 기온 10°C 이하, 풍속 1.3m/s 이상일 때만) */
function feelsLike(w) {
    if (!w || w.temp == null) return null;
    if (w.wind == null || w.wind < 1.3 || w.temp > 10) return w.temp;
    const v = Math.pow(w.wind * 3.6, 0.16);          // m/s → km/h
    return Math.round((13.12 + 0.6215 * w.temp - 11.37 * v + 0.3965 * v * w.temp) * 10) / 10;
}

function weatherShortLabel(w) {
    if (!w) return '';
    const mode = weatherModeOf(w);
    const icon = { rain: '🌧️', snow: '❄️', wind: '💨', heat: '🥵', cold: '🥶' }[mode] || '☀️';
    const desc = w.kind === 'rain' ? '비' : w.kind === 'snow' ? '눈' : mode === 'wind' ? '강한 바람' : '맑음';
    return `${icon} 오늘 세종시 ${w.temp != null ? w.temp + '°C' : ''} ${desc}`;
}

/* 날씨별 배너 테마 — 배경 그라데이션 + 뱃지색을 한 세트로 관리한다.
   badge:[배경, 글자], banner:배너 배경 그라데이션 */
function weatherTheme(w) {
    const mode = weatherModeOf(w) || 'clear';
    /* 배너 글자가 흰색이라 배경은 충분히 진해야 읽힌다.
       날씨마다 색이 달라지는 것은 그대로 두고 톤만 깊게 잡았다. */
    const LIGHT = {
        clear: { text: '#FFFFFF', shadow: 'rgba(0,0,0,.28)', banner: 'linear-gradient(135deg,#2E6AE0 0%,#3F7CEA 48%,#639CF2 100%)' },
        rain:  { text: '#FFFFFF', shadow: 'rgba(0,0,0,.32)', banner: 'linear-gradient(135deg,#3C5A79 0%,#2E4A67 55%,#243B52 100%)' },
        snow:  { text: '#FFFFFF', shadow: 'rgba(0,0,0,.28)', banner: 'linear-gradient(135deg,#5C7CB6 0%,#7597CA 50%,#94B3DD 100%)' },
        heat:  { text: '#FFFFFF', shadow: 'rgba(0,0,0,.28)', banner: 'linear-gradient(135deg,#E2683A 0%,#EE8B3C 55%,#F5A64B 100%)' },
        cold:  { text: '#FFFFFF', shadow: 'rgba(0,0,0,.28)', banner: 'linear-gradient(135deg,#2F5C8F 0%,#3F71A6 50%,#5A8BBD 100%)' },
        wind:  { text: '#FFFFFF', shadow: 'rgba(0,0,0,.30)', banner: 'linear-gradient(135deg,#3E6670 0%,#4C7C86 50%,#6A9AA3 100%)' },
    };
    /* 어두운 모드 — 같은 날씨 느낌을 유지하되 어둡게, 글자는 밝게 */
    const DARK = {
        clear: { text: '#FFD98A', shadow: 'rgba(0,0,0,.5)', banner: 'linear-gradient(135deg,#16233D 0%,#1E2C48 45%,#3A3320 100%)' },
        rain:  { text: '#BFD8F2', shadow: 'rgba(0,0,0,.5)', banner: 'linear-gradient(135deg,#141E2E 0%,#1B2B40 55%,#22374F 100%)' },
        snow:  { text: '#CBD9F5', shadow: 'rgba(0,0,0,.5)', banner: 'linear-gradient(135deg,#1A2237 0%,#232F4A 50%,#2B3757 100%)' },
        heat:  { text: '#FFC59A', shadow: 'rgba(0,0,0,.5)', banner: 'linear-gradient(135deg,#33210F 0%,#48290F 55%,#5A2E14 100%)' },
        cold:  { text: '#C3DAF2', shadow: 'rgba(0,0,0,.5)', banner: 'linear-gradient(135deg,#14202F 0%,#1C2B3E 50%,#243449 100%)' },
        wind:  { text: '#BFE0E5', shadow: 'rgba(0,0,0,.5)', banner: 'linear-gradient(135deg,#142427 0%,#1C3236 50%,#254146 100%)' },
    };
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const set = isDark ? DARK : LIGHT;
    return set[mode] || set.clear;
}

/* 홈 배너 — 로그인 전/게스트/이메일/카카오 어떤 상태에서도 항상 표시되며
   날씨에 맞춰 뱃지색과 배너 배경색이 함께 실시간으로 바뀐다. */
function renderHomeWeatherWith(w) {
    if (!w) return;
    const theme = weatherTheme(w);

    /* 배너 배경색을 날씨에 맞게 변경 (CSS transition으로 부드럽게 전환) */
    const banner = document.querySelector('#screen-main .hero-banner');
    if (banner) banner.style.background = theme.banner;

    /* 배너 위쪽 뱃지에 날씨를 적는다.
       뱃지는 반투명 흰 배경이라 어떤 날씨 색 위에서도 그대로 읽힌다. */
    const line = document.getElementById('home-weather-line');
    if (line) line.textContent = weatherShortLabel(w);
}
async function renderHomeWeather() {
    renderHomeWeatherWith(await getWeatherCached());
}

/* ── 실시간 날씨 감시 ────────────────────────────────────────────
   5분마다(+ 화면으로 돌아올 때마다) 기상청을 다시 조회해 홈 패널을 갱신하고,
   비↔맑음↔눈↔강풍처럼 날씨가 바뀌면 알림을 띄우고 코스 배너도 새 날씨로 바꾼다. */
let _weatherWatchTimer = null;
let _lastWeatherMode = null;

async function weatherWatchTick(force) {
    const w = force ? await refreshWeatherNow() : await getWeatherCached();
    if (!w) return;
    renderHomeWeatherWith(w);
    const mode = weatherModeOf(w);
    if (_lastWeatherMode !== null && _lastWeatherMode !== mode) {
        showToast(`${weatherShortLabel(w)} — 날씨가 바뀌었어요! '🌤️ 날씨 맞춤'을 다시 눌러보세요`);
        /* 배너는 날씨 코스를 보고 있을 때만 바꾼다 (무장애·맞춤 코스 안내를 덮지 않도록).
           코스는 그대로이므로 다시 추천받으라고 알린다. */
        const banner = document.getElementById('weather-banner');
        if (banner && !banner.classList.contains('hidden') && currentCourse && currentCourse.kind === 'weather') {
            banner.innerHTML = `${weatherShortLabel(w)}${weatherDetail(w)} — 날씨가 바뀌었어요.
                <b>다시 추천</b>을 누르면 지금 날씨에 맞게 다시 짜드려요.`;
        }
    }
    _lastWeatherMode = mode;
}

function startWeatherWatch() {
    if (_weatherWatchTimer) return;
    weatherWatchTick(false);                                        // 즉시 1회 표시
    _weatherWatchTimer = setInterval(() => weatherWatchTick(true), WEATHER_TTL);
    document.addEventListener('visibilitychange', () => {           // 앱으로 돌아오면 바로 갱신
        if (!document.hidden) weatherWatchTick(true);
    });
}

function weatherModeOf(w) {
    if (!w) return null;
    if (w.kind === 'snow') return 'snow';
    if (w.kind === 'rain') return 'rain';
    if (w.wind != null && w.wind >= WIND_STRONG) return 'wind';
    if (w.temp != null && w.temp >= 33)  return 'heat';
    const feel = feelsLike(w);
    if (feel != null && feel <= -10) return 'cold';      // 기온이 -5°C라도 바람이 불면 한파로 본다
    return 'clear';
}

/* " (3°C · 체감 -1°C · 약간 강한 바람 5m/s)" */
function weatherDetail(w) {
    const parts = [];
    if (w.temp != null) parts.push(`${w.temp}°C`);
    const feel = feelsLike(w);
    if (feel != null && w.temp - feel >= 1) parts.push(`체감 ${feel}°C`);
    if (w.wind != null) parts.push(windLabel(w));
    return parts.length ? ` (${parts.join(' · ')})` : '';
}

const WEATHER_BANNERS = {
    clear: w => `☀️ 지금 세종시 맑음${weatherDetail(w)} — 야외 명소 위주로 추천해요!`
              + (w.wind >= WIND_BREEZY ? '<br>바람이 조금 부니 겉옷을 챙기세요.' : ''),
    rain:  w => `🌧️ 지금 세종시에 비가 와요${weatherDetail(w)} — 젖지 않는 실내 코스로 짰어요.`,
    snow:  w => `❄️ 눈·미끄럼 주의!${weatherDetail(w)} — 이동이 가장 짧은 실내 위주 코스예요.<br>
                 <b style="color:#c0392b;">⚠️ 길찾기는 큰길 위주의 자동차 경로를 이용하고, 도보 이동은 최소화하세요.</b>`,
    wind:  w => `💨 바람이 강해요${weatherDetail(w)} — 다리·호숫가를 피해 실내 위주로 짰어요.
                 유모차·휠체어는 바람에 밀릴 수 있으니 조심하세요.`,
    heat:  w => `🥵 폭염이에요${weatherDetail(w)} — 시원한 실내 위주로 추천해요. 물을 꼭 챙기세요!`,
    cold:  w => `🥶 한파예요${weatherDetail(w)} — 따뜻한 실내 위주로 추천해요.`,
};

/* forceKind: 테스트용 강제 모드('rain'|'snow'|'wind'|'clear'|'heat'|'cold') — 평소엔 안 씀 */
async function generateWeatherSchedule(forceKind) {
    const seq = beginCourse('🌤️ 날씨 확인하고 코스 짜는 중...');

    /* 1) 기상청 실황 조회 — 캐시 덕에 대부분 즉시 (실패 시 맑음 기준 진행) */
    let w = await getWeatherCached();
    let weatherFailed = false;
    if (!w) { weatherFailed = true; w = { temp: null, wind: null, pty: 0, kind: 'clear' }; }
    if (forceKind) w = { ...w, kind: ['rain','snow'].includes(forceKind) ? forceKind : 'clear',
                         wind: forceKind==='wind' ? 11 : 1,
                         temp: forceKind==='heat' ? 35 : forceKind==='cold' ? -12 : w.temp };
    const mode = weatherModeOf(w);

    /* 2) 장소 목록 — 축제는 기간이 정해져 있어 코스에서 제외한다 */
    const { spots, foods } = await loadCoursePlaces();
    if (seq !== _courseSeq) return;
    const usable  = spots.filter(isCourseSpot);
    const indoor  = usable.filter(isIndoorPlace);
    const outdoor = usable.filter(p => !isIndoorPlace(p));

    /* 3) 날씨별 후보 — 맑으면 야외 위주에 실내를 조금 섞고, 나머지는 실내에서만 고른다.
          저녁 야경은 맑은 날에만 넣고, 궂은 날 저녁은 카페에서 마무리한다. */
    const stayIn = mode !== 'clear';
    let spotList = indoor;
    if (!stayIn) {
        const some = [...indoor].sort(() => Math.random() - 0.5).slice(0, Math.ceil(outdoor.length / 4));
        spotList = [...outdoor, ...some];
    } else if (indoor.length < 3) {
        spotList = usable;                    // 실내 정보가 거의 없을 때(통신 오류 등)의 안전장치
    }
    const clock = planClock();
    /* 눈길: 미끄럼 위험 — 네 곳까지만, 가까운 곳끼리 */
    const slots = buildDaySlots(clock.first, clock.date, mode === 'snow' ? 4 : 6)
        .map(s => ({ ...s, day: 0, date: clock.date }));
    const course = await designCourse('weather', slots, {
        spot: spotList, night: usable,
        meal: foods.filter(isMealPlace),
        cafe: foods.filter(p => placeKind(p) === 'cafe'),
    }, { offset: clock.offset, weatherMode: weatherFailed ? null : mode, noNight: stayIn, compact: mode === 'snow' });
    if (seq !== _courseSeq) return;
    if (!course) { scheduleMessage('추천할 장소를 찾지 못했어요.'); return; }
    if (clock.offset && !weatherFailed) {
        course.notes.push('🌤️ 지금 날씨로 짠 코스예요. 내일 아침에 다시 추천받으면 그때 날씨에 맞춰 드려요.');
    }

    /* 4) 일정·날씨 배너 표시 */
    await presentCourse(course, seq);
    setScheduleBanner(weatherFailed
        ? `🌤️ 날씨 정보를 잠시 불러오지 못해 일반 추천으로 보여드려요.`
        : WEATHER_BANNERS[mode](w));
    showRecommendActions('weather');   // [이대로 여행하기 / 다시 추천] 노출
}
