/* ── 코스 설계 ──────────────────────────────────────────────────────
   무장애·날씨맞춤·랜덤·맞춤형 코스와 직접 담은 일정이 모두 이 파일의 규칙으로 짜인다.

   지키는 규칙
     ① 접근성 : 휠체어·유모차 접근이 어려운 곳은 추천에서 뺀다.
                다른 후보가 없어 꼭 들어가야 하면 ⚠️ 주의 문구를 붙인다.
     ② 식사   : 관광지 → 식당 → 관광지 2곳 → 식당 → 관광지처럼 점심·저녁 때에 맞춘다.
                지금 몇 시인지 보고 남은 시간에 맞는 순서만 쓴다.
     ③ 동선   : 장소끼리의 거리를 재서 되돌아가지 않는 순서로 놓는다.
     ④ 저녁   : 해가 진 뒤에는 야경을 볼 수 있는 곳(이응다리·호수공원)을 넣는다.
     ⑤ 휴관일 : 관광공사 소개정보의 쉬는 날·이용시간을 확인해 못 가는 곳은 바꾼다.
   화면에 그리는 일은 schedule.js가 한다.
   ────────────────────────────────────────────────────────────────*/

/* ═══ 1. 장소의 성격 ═══════════════════════════════════════════════ */

/* 편의시설이 "있다"고 적힌 값인지. "대여 불가"·"없음"이면 없는 것으로 본다. */
function bfHas(bf, key) {
    const v = bf && bf[key];
    if (!v) return false;
    if (!/(없음|없습니다|불가|미설치)/.test(v)) return true;
    return /(있음|있습니다|가능)/.test(v.replace(/불가능?/g, ''));   // "화장실 있음 / 수평바 없음"은 있는 것
}
/* 관광공사 문구 끝에 붙는 "_무장애 편의시설" 같은 꼬리표를 뗀다 */
function bfText(value) {
    return String(value || '').replace(/_[가-힣]*\s*편의시설\s*$/, '').trim();
}

/* 접근성 판정
     hard : 접근로·출입구 안내에 "어렵다·가파르다"가 적힌 곳 → 추천에서 제외
     care : 갈 수는 있지만 일부 불편이 있는 곳(9층 계단 2칸 등) → 주의 문구
     ok   : 무장애 정보가 있고 걸리는 문구가 없는 곳
     none : 무장애 정보가 등록되지 않은 일반 장소
   "턱이 없어 접근 가능"처럼 좋은 뜻의 문장이 많아서 '턱'만 보고 판단하지 않는다. */
const ACCESS_BLOCK = /(접근|진입|이동|이용|통과|출입|통행)[^.\/\n]{0,16}(어려|어렵|불가|힘들|곤란)|가파르|가파른|급경사/;
const ACCESS_TROUBLE = /어려|어렵|불가|힘들|곤란|가파|급경사/;
const ACCESS_STEP = /계단(?![^.\/\n]{0,10}없)|(턱|단차)(이|가|은|는|도)?\s*(있|높)/;

function accessInfo(place) {
    const bf = place && place.barrierFree;
    if (!bf) {
        /* 정보가 없는 곳 중 산성·산길은 이름과 분류로 짐작할 수 있다 */
        const steep = /^HS0102/.test(place.lcls || '') || /산성|등산|MTB/i.test(place.name || '');
        return steep
            ? { level: 'care', steep: true, note: '산길·경사가 있을 수 있어요 (무장애 정보가 등록되지 않은 곳)' }
            : { level: 'none', note: '' };
    }
    const clause = (text, rule) => {
        const s = bfText(text);
        return s.split(/\s\/\s|\.\s|\n/).find(x => rule.test(x)) || s;
    };

    for (const k of ['route', 'exit']) {
        if (bf[k] && ACCESS_BLOCK.test(bf[k])) return { level: 'hard', note: clause(bf[k], ACCESS_BLOCK).trim() };
    }
    for (const k of ['route', 'exit', 'elevator', 'restroom', 'auditorium', 'ticketoffice']) {
        const v = bf[k];
        if (!v) continue;
        if (ACCESS_TROUBLE.test(v)) return { level: 'care', note: clause(v, ACCESS_TROUBLE).trim() };
        /* 접근로·출입구에 계단이 있어도 경사로가 함께 있으면 괜찮다 */
        const solved = (k === 'route' || k === 'exit') && /가능|경사로|리프트/.test(v);
        if (!solved && ACCESS_STEP.test(v)) return { level: 'care', note: clause(v, ACCESS_STEP).trim() };
    }
    return { level: 'ok', note: '' };
}

/* 무장애 코스에 넣어도 되는 곳 — 들어가는 길이 확인된 장소만 */
function isBarrierFreeReady(place) {
    const bf = place.barrierFree;
    if (!bf || accessInfo(place).level === 'hard') return false;
    return !!(bf.route || bf.exit) || ['wheelchair', 'stroller', 'elevator'].some(k => bfHas(bf, k));
}

/* 관광지 / 식사 / 카페 / 축제 / 의료 */
function placeKind(place) {
    if (place.category === '먹거리') {
        return /카페|커피|베이커리|제과|디저트|찻집|브런치|빙수|과자점|coffee|roast/i.test(`${place.name} ${place.desc || ''}`)
            ? 'cafe' : 'meal';
    }
    if (place.category === '축제') return 'fest';
    if (place.category === '의료기관') return 'med';
    return 'spot';
}

/* 추천 코스의 관광지로 어울리는 곳인지. 골프장·캠핑장·산악자전거장은
   목록에서는 볼 수 있지만 하루 코스에 저절로 끼워 넣지는 않는다. */
function isCourseSpot(place) {
    return !/^(AC05|LS0104)/.test(place.lcls || '')
        && !/골프|캠핑|야영|MTB|(^|[^a-z])CC$/i.test(`${place.name} ${place.desc || ''}`);
}
function isMealPlace(place) {
    return placeKind(place) === 'meal' && !/술집|호프|주점|포차|기업$/.test(place.desc || '');
}

/* 저녁에 가기 좋은 곳. 두 곳은 밤 11시까지 열고 해가 지면 조명이 켜진다
   (세종시·한국관광공사 안내). 나머지는 보조로만 쓴다. */
const NIGHT_MAIN = /이응다리|금강보행교|세종호수공원$/;
function nightLevel(place, date) {
    const name = String(place.name || '').replace(/\s/g, '');
    if (placeKind(place) !== 'spot') return 0;
    if (NIGHT_MAIN.test(name.replace(/\(.*?\)$/, '')) || /이응다리/.test(name)) return 2;
    if (/^세종중앙공원$/.test(name)) return 1;
    /* 음악분수는 겨울에 쉬므로 4~10월에만 */
    const m = date.getMonth() + 1;
    if (/방축천음악분수/.test(name) && m >= 4 && m <= 10) return 1;
    return 0;
}

/* 5일장 — 관광공사 이름에 "세종전통시장(4, 9일)"처럼 장날이 적혀 있다.
   true = 그날이 장날, false = 장날이 아님, null = 5일장이 아님 */
function isMarketDay(place, date) {
    const m = String(place.name || '').match(/\((\d{1,2})\s*[,·]\s*(\d{1,2})일\)/);
    return m ? date.getDate() % 5 === +m[1] % 5 : null;
}

/* 머무는 시간(분) — 장소 성격별 권장값. 관광공사가 관람 소요시간을 주면 그 값을 쓴다. */
function stayMinutes(place, intro) {
    const spend = parseSpendTime(intro && intro.spend);
    if (spend) return spend;
    const kind = placeKind(place), text = `${place.name} ${place.desc || ''}`;
    if (kind === 'meal') return 60;
    if (kind === 'cafe') return 40;
    if (kind === 'fest') return 90;
    if (kind === 'med')  return 40;
    if (/수목원|식물원|베어트리/.test(text)) return 100;
    if (/체험|테마|키즈|뽀로로|레포츠/.test(text)) return 90;
    if (/박물관|미술관|전시|기록관|도서관|천문대/.test(text)) return 70;
    if (/공원|호수|수변|습지|생태|산책/.test(text)) return 70;
    if (/시장|다리|보행교|전망대|거리/.test(text)) return 50;
    if (/역사|사찰|향교|묘|성당|은행나무/.test(text)) return 40;
    return 60;
}
/* "약 1시간 30분", "40분~1시간" → 분 (너무 짧거나 긴 값은 쓰지 않는다) */
function parseSpendTime(text) {
    const s = String(text || '');
    if (!s) return null;
    const h = s.match(/(\d+)\s*시간/), m = s.match(/(\d+)\s*분/);
    const total = (h ? +h[1] * 60 : 0) + (m ? +m[1] : 0);
    return total >= 20 && total <= 180 ? total : null;
}

/* ═══ 2. 날짜·시각 ═════════════════════════════════════════════════ */

const HM = (h, m = 0) => h * 60 + m;
const DAY_START   = HM(10, 30);      // 오전에 추천하면 이 시각에 첫 장소 도착
const LAST_START  = HM(19, 30);      // 이보다 늦으면 내일 일정으로 짠다
const LUNCH_FROM  = HM(11, 30);
const DINNER_FROM = HM(17, 0);
const LUNCH_LAST  = HM(14, 30);     // 첫 식사가 이보다 늦어지면 점심이 아니라 저녁으로 잡는다
const WEEKDAYS = '일월화수목금토';

const ceilTo = (v, unit) => Math.ceil(v / unit) * unit;
function hmLabel(min) {
    const v = Math.round(min) % 1440;
    return `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`;
}
function durationLabel(min) {
    const v = Math.max(0, Math.round(min)), h = Math.floor(v / 60), m = v % 60;
    return h && m ? `${h}시간 ${m}분` : h ? `${h}시간` : `${m}분`;
}
function dateLabel(date) {
    return `${date.getMonth() + 1}월 ${date.getDate()}일(${WEEKDAYS[date.getDay()]})`;
}
function addDays(date, n) {
    const d = new Date(date); d.setDate(d.getDate() + n); return d;
}
/* 세종시 해 지는 시각(분) — 동지 무렵 17:20, 하지 무렵 19:50 사이를 매끄럽게 잇는 어림값 */
function sunsetMinutes(date) {
    const day = Math.floor((date - new Date(date.getFullYear(), 0, 0)) / 86400000);
    return Math.round(HM(18, 35) - 75 * Math.cos(2 * Math.PI * (day + 10) / 365));
}
function isEveningAt(min, date) {
    return min >= HM(17, 30) || min >= sunsetMinutes(date) - 10;
}

/* 첫 장소에 언제 도착할지. 지금 출발해 갈 수 있는 시각을 기준으로 하고,
   남은 시간으로 다 돌 수 없으면 내일 일정으로 넘긴다. */
function planClock(neededMin = 0, lastStart = LAST_START) {
    const now = new Date(), nowMin = now.getHours() * 60 + now.getMinutes();
    const center = { lat: 36.50, lng: 127.27 };
    const lead = Math.min(240, Math.max(15, estimateLeg(userLoc, center).min));
    const first = ceilTo(nowMin + lead, 10);
    if (first <= DAY_START) return { date: now, first: DAY_START, offset: 0 };
    if (first > lastStart || first + neededMin > HM(21, 30))
        return { date: addDays(now, 1), first: DAY_START, offset: 1 };
    return { date: now, first, offset: 0 };
}

/* 하루 흐름을 만든다. 오전에 시작하면
   관광지 → 점심 → 관광지 → 관광지 → 저녁 → 관광지(야경) 이 된다.
   늦게 시작하면 이미 지난 식사는 빼고 남은 시간만큼만 넣는다. */
function buildDaySlots(first, date, maxCount = 6) {
    const SPOT = 80, MEAL = 60, CAFE = 40, MOVE = 20;
    const slots = [];
    let t = first, lunch = first > HM(13, 40), dinner = false, night = 0;
    while (slots.length < maxCount) {
        if (!lunch && t >= HM(11, 20)) {
            const at = Math.max(t, LUNCH_FROM);
            slots.push({ type: 'meal', at }); lunch = true; t = at + MEAL + MOVE; continue;
        }
        /* 오후에 두 곳을 봤는데 저녁까지 시간이 뜨면 카페에서 쉬어 간다 */
        const spots = slots.filter(s => s.type === 'spot').length;
        if (!dinner && spots >= 2 && t >= HM(15, 50) && t < HM(16, 30) && slots.length <= maxCount - 3) {
            slots.push({ type: 'cafe', at: t }); t += CAFE + MOVE; continue;
        }
        if (!dinner && t >= (slots.length ? HM(16, 30) : HM(17, 0))) {
            const at = Math.max(t, DINNER_FROM);
            slots.push({ type: 'meal', at }); dinner = true; t = at + MEAL + MOVE; continue;
        }
        if (dinner && (night >= 1 && slots.length >= 3 || night >= 2)) break;
        if (t > HM(21, 0)) break;
        slots.push({ type: 'spot', at: t, evening: isEveningAt(t, date) });
        if (dinner) night++;
        t += SPOT + MOVE;
    }
    return slots;
}

/* 순서가 이미 정해진 코스(맞춤형 여행상품)에 예상 시각만 붙인다 */
function timeSlots(types, first, date) {
    const STAY = { spot: 80, meal: 60, cafe: 40 };
    let t = first, meals = 0;
    return types.map(type => {
        if (type === 'meal') {
            if (!meals && t < LUNCH_FROM) t = LUNCH_FROM;
            else if ((meals || t >= LUNCH_LAST) && t < DINNER_FROM) t = DINNER_FROM;
            meals++;
        }
        const slot = { type, at: t, evening: type === 'spot' && isEveningAt(t, date) };
        t += STAY[type] + 20;
        return slot;
    });
}
function slotsLength(slots) {
    if (!slots.length) return 0;
    const STAY = { spot: 80, meal: 60, cafe: 40 };
    const last = slots[slots.length - 1];
    return last.at + STAY[last.type] - slots[0].at;
}

/* ═══ 3. 쉬는 날·이용시간 ══════════════════════════════════════════ */

/* 해마다 날짜가 바뀌는 명절 (당일 기준, 양력 'M-D') */
const LUNAR_DAYS = {
    2026: { seol: '2-17', chuseok: '9-25', buddha: '5-24' },
    2027: { seol: '2-7',  chuseok: '9-15', buddha: '5-13' },
    2028: { seol: '1-27', chuseok: '10-3', buddha: '5-2'  },
};
const FIXED_HOLIDAYS = ['1-1', '3-1', '5-1', '5-5', '6-6', '7-17', '8-15', '10-3', '10-9', '12-25'];
const mdKey = d => `${d.getMonth() + 1}-${d.getDate()}`;

function lunarDay(date, name, around = 0) {
    const md = (LUNAR_DAYS[date.getFullYear()] || {})[name];
    if (!md) return false;
    const [m, d] = md.split('-').map(Number);
    const base = new Date(date.getFullYear(), m - 1, d);
    const gap = Math.round((new Date(date.getFullYear(), date.getMonth(), date.getDate()) - base) / 86400000);
    return Math.abs(gap) <= around;
}
function isPublicHoliday(date) {
    return FIXED_HOLIDAYS.includes(mdKey(date)) || lunarDay(date, 'buddha')
        || lunarDay(date, 'seol', 1) || lunarDay(date, 'chuseok', 1);
}

/* 쉬는 날 안내문을 읽어 그날 쉬는지 판단한다.
   "매주 월요일", "둘째·넷째 주 일요일", "1월 1일, 설날·추석 당일",
   "월요일(공휴일인 경우 다음 날)" 같은 표기를 다룬다.
   뜻을 확실히 알 수 없는 문장은 쉬지 않는 것으로 두고, 안내문은 화면에 그대로 보여준다. */
function isClosedOn(restText, date) {
    const text = String(restText || '').replace(/\s+/g, ' ').trim();
    if (!text) return false;
    const dow = WEEKDAYS[date.getDay()], nth = Math.ceil(date.getDate() / 7);
    const holiday = isPublicHoliday(date);
    const shifts = /공휴일(인|일|이면|과|에)[^.,]{0,12}(경우|때|이면|겹)|공휴일이면/.test(text);

    /* 명절·1월 1일·특정 날짜 */
    const wide = /연휴/.test(text) ? 1 : 0;
    if (/설|명절/.test(text) && lunarDay(date, 'seol', wide)) return true;
    if (/추석|명절/.test(text) && lunarDay(date, 'chuseok', wide)) return true;
    if (/신정|새해/.test(text) && mdKey(date) === '1-1') return true;
    if (/성탄|크리스마스/.test(text) && mdKey(date) === '12-25') return true;
    for (const m of text.matchAll(/(\d{1,2})\s*월\s*(\d{1,2})\s*일/g)) {
        if (`${+m[1]}-${+m[2]}` === mdKey(date)) return true;
    }
    /* 공휴일 휴무 — "공휴일 정상운영", "공휴일인 경우 다음 날"은 제외 */
    if (/공휴일\s*의?\s*(다음|익일)/.test(text) && isPublicHoliday(addDays(date, -1))) return true;
    if (holiday && !shifts && /공휴일(?!\s*(은|에|도|의)?\s*(정상|운영|개관|개방|영업|제외|다음|익일))/.test(text)) return true;

    /* 요일 — "1월 1일, 월요일"의 '일'을 일요일로 읽지 않도록 날짜부터 지운다.
       "매주 월", "토·일 휴무"처럼 '요일'을 줄여 쓴 표기도 풀어 쓴다. */
    const days = '월화수목금토일';
    const plain = text.replace(/\d{1,2}\s*월\s*\d{1,2}\s*일|\d{1,2}\s*일(?!요)/g, ' ')
        .replace(/매주\s*([월화수목금토일])(?![요가-힣])/g, '매주 $1요일')
        .replace(/([월화수목금토일])(?=\s*(휴무|휴관|휴원|휴점))/g, '$1요일');
    const rule = /((?:[월화수목금토일](?:요일)?\s*[,·\/&~\-와과및]\s*)*[월화수목금토일])요일|주말/g;
    let weekly = false;
    for (const m of plain.matchAll(rule)) {
        const after = plain.slice(m.index + m[0].length, m.index + m[0].length + 12);
        if (/^\s*(은|는|에|도|엔)?\s*(정상|운영|개관|개방|영업|오픈)/.test(after)) continue;
        let set = m[0] === '주말' ? ['토', '일'] : [];
        if (!set.length) {
            const range = m[0].match(/([월화수목금토일])(?:요일)?\s*[~\-]\s*([월화수목금토일])요일/);
            if (range) {
                let i = days.indexOf(range[1]);
                for (let n = 0; n < 7; n++, i = (i + 1) % 7) { set.push(days[i]); if (days[i] === range[2]) break; }
            } else {
                set = m[0].replace(/요일/g, '').match(/[월화수목금토일]/g) || [];
            }
        }
        if (!set.includes(dow)) continue;

        /* 앞에 "둘째·넷째 주"가 붙어 있으면 그 주에만 쉰다 */
        const before = plain.slice(Math.max(0, m.index - 22), m.index);
        if (/격주/.test(before)) continue;                            // 어느 주인지 알 수 없다
        const weeks = [];
        const cut = before.split(/[/;)]|요일|매주/).pop();
        [['첫', 1], ['둘', 2], ['두', 2], ['셋', 3], ['세', 3], ['넷', 4], ['네', 4], ['다섯', 5]]
            .forEach(([w, n]) => { if (new RegExp(`${w}\\s*(째|번째)`).test(cut)) weeks.push(n); });
        if (/(째|번째|주)/.test(cut)) for (const w of cut.matchAll(/([1-5])(?=\s*(째|번째|주|[,·]))/g)) weeks.push(+w[1]);
        if (/마지막/.test(cut) && addDays(date, 7).getMonth() !== date.getMonth()) weeks.push(nth);
        if ((weeks.length || /마지막/.test(cut)) && !weeks.includes(nth)) continue;
        weekly = true;
    }
    if (weekly) return !(shifts && holiday);       // 쉬는 요일이 공휴일이면 문을 연다
    /* 어제가 "쉬는 요일이자 공휴일"이었다면 오늘 대신 쉰다 */
    if (shifts && /다음\s*날|익일/.test(text)) {
        const y = addDays(date, -1);
        if (isPublicHoliday(y) && isClosedOn(text.replace(/\(.*?\)|공휴일.*$/g, ''), y)) return true;
    }
    return false;
}

/* 이용시간이 "09:00~18:00"처럼 한 가지로만 적혀 있을 때만 시각을 판단한다.
   여름·겨울이 다르거나 쉬는 시간이 섞여 있으면 단정하지 않는다. */
function singleHours(text) {
    const found = [...String(text || '').matchAll(/(\d{1,2})\s*[:시]\s*(\d{2})?\s*분?\s*[~\-–∼]\s*(\d{1,2})\s*[:시]\s*(\d{2})?/g)];
    if (found.length !== 1) return null;
    const [, a, b, c, d] = found[0];
    const open = HM(+a, +(b || 0)), close = HM(+c, +(d || 0));
    return close > open ? { open, close } : null;
}
/* 도착했을 때 이미 닫았거나 곧 닫는가 (최소 30분은 볼 수 있어야 한다) */
function isShutAt(hoursText, arrive) {
    const h = singleHours(hoursText);
    return !!h && (arrive + 30 > h.close || arrive + 15 < h.open);
}

/* ═══ 4. 거리와 순서 ═══════════════════════════════════════════════ */

function geoKm(a, b) {
    const rad = v => v * Math.PI / 180;
    const x = Math.sin(rad(b.lat - a.lat) / 2) ** 2
            + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
    return 12742 * Math.asin(Math.sqrt(x));
}
/* 길찾기 응답이 오기 전에 보여줄 어림값. 도로는 직선보다 1.35배쯤 길고 시내 평균 30km/h로 본다. */
function estimateLeg(a, b) {
    const km = geoKm(a, b) * 1.35;
    const speed = km > 30 ? 60 : 30;
    return { min: Math.max(1, Math.round(km / speed * 60 + 2)), km: Math.round(km * 10) / 10, src: 'est' };
}
/* 멀리 건너뛰는 이동일수록 더 크게 매긴다 — 한 번에 멀리 갔다 돌아오는 코스를 피하려는 것 */
const hopCost = km => km + 0.06 * km * km;

const _permCache = {};
function permutations(n) {
    if (n <= 1) return [[...Array(n).keys()]];
    if (_permCache[n]) return _permCache[n];
    const out = _permCache[n] = [];
    const walk = (rest, acc) => {
        if (!rest.length) { out.push(acc); return; }
        rest.forEach((v, i) => walk([...rest.slice(0, i), ...rest.slice(i + 1)], [...acc, v]));
    };
    walk([...Array(n).keys()], []);
    return out;
}

/* 같은 종류끼리만 자리를 바꿔 가며(식사 순서는 그대로) 가장 짧은 순서를 찾는다 */
function orderBySlots(places, slots, options = {}) {
    const n = places.length;
    const nodes = [userLoc, ...places];
    const dist = nodes.map(a => nodes.map(b => (a.lat && b.lat) ? geoKm(a, b) : 0));
    const groups = {};
    slots.forEach((s, i) => {
        const k = s.type + (s.evening ? '-eve' : '');
        (groups[k] = groups[k] || []).push(i);
    });
    const keys = Object.keys(groups);
    const originW = options.originWeight ?? 0.35;

    const cost = idx => {
        let sum = originW * dist[0][idx[0] + 1];       // 멀리서 올 때 첫 구간이 순서를 좌우하지 않도록 거리만 본다
        for (let i = 1; i < n; i++) {
            const newDay = slots[i].day !== slots[i - 1].day;
            sum += (newDay ? 0.4 : 1) * hopCost(dist[idx[i - 1] + 1][idx[i] + 1]);
        }
        return sum;
    };
    let best = [...Array(n).keys()], bestCost = cost(best);
    const trial = [...best];
    const search = k => {
        if (k === keys.length) {
            const c = cost(trial);
            if (c < bestCost - 1e-9) { bestCost = c; best = [...trial]; }
            return;
        }
        const pos = groups[keys[k]];
        permutations(pos.length).forEach(order => {
            order.forEach((from, i) => { trial[pos[i]] = pos[from]; });
            search(k + 1);
        });
        pos.forEach(p => { trial[p] = p; });
    };
    search(0);
    return { places: best.map(i => places[i]), cost: bestCost };
}

/* 직접 담은 일정 — 순서가 정해져 있지 않으므로 이동시간·식사 때·저녁 야경을
   함께 따져 가장 알맞은 순서를 찾는다. */
function orderFreely(places, first, date) {
    const n = places.length;
    const kinds = places.map(placeKind);
    const stays = places.map(p => stayMinutes(p));
    const nights = places.map(p => nightLevel(p, date));
    const day = places.map((p, i) => kinds[i] === 'spot' && isIndoorPlace(p));
    const move = [userLoc, ...places].map(a => places.map(b => a === b ? 0 : estimateLeg(a, b).min));

    const cost = idx => {
        let t = first, sum = 0.35 * move[0][idx[0]], meals = 0;
        for (let i = 0; i < idx.length; i++) {
            const p = idx[i];
            if (i) { const m = move[idx[i - 1] + 1][p]; sum += m + 0.02 * m * m; t += m; }
            if (kinds[p] === 'meal') {
                if (meals && t < DINNER_FROM && t > HM(14, 30)) t = DINNER_FROM;
                const off = Math.min(
                    Math.max(0, LUNCH_FROM - t, t - HM(13, 30)),
                    Math.max(0, DINNER_FROM - t, t - HM(19, 30)));
                sum += Math.min(60, off) * 0.6;
                if (i && kinds[idx[i - 1]] === 'meal') sum += 40;      // 식사를 연달아 하지 않는다
                meals++;
            }
            if (kinds[p] === 'cafe' && i === 0) sum += 8;
            const eve = isEveningAt(t, date);
            if (eve && nights[p]) sum -= 8 * nights[p];
            if (eve && day[p]) sum += 40;                              // 박물관·전시관은 저녁에 닫는다
            t += stays[p];
        }
        return sum;
    };

    if (n <= 7) {
        let best = null, bestCost = Infinity;
        permutations(n).forEach(idx => { const c = cost(idx); if (c < bestCost) { bestCost = c; best = idx; } });
        return best.map(i => places[i]);
    }
    /* 많이 담았을 때는 가까운 곳부터 잇고, 한 곳씩 옮기거나 구간을 뒤집어 보며 줄인다 */
    const rest = new Set(places.keys()), idx = [];
    let cur = 0;
    while (rest.size) {
        const next = [...rest].reduce((a, b) => move[cur][a] <= move[cur][b] ? a : b);
        idx.push(next); rest.delete(next); cur = next + 1;
    }
    let best = idx, bestCost = cost(idx);
    for (let round = 0, moved = true; moved && round < 40; round++) {
        moved = false;
        for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
            if (i === j) continue;
            const ins = [...best]; ins.splice(j, 0, ins.splice(i, 1)[0]);
            const rev = i < j ? [...best.slice(0, i), ...best.slice(i, j + 1).reverse(), ...best.slice(j + 1)] : null;
            for (const cand of [ins, rev]) {
                if (!cand) continue;
                const c = cost(cand);
                if (c < bestCost - 1e-9) { best = cand; bestCost = c; moved = true; }
            }
        }
    }
    return best.map(i => places[i]);
}

/* ═══ 5. 후보에서 코스 고르기 ══════════════════════════════════════ */

let _recentCourseIds = [];      // 바로 전에 추천한 곳 — '다시 추천'에서 덜 나오게 한다

function weightedPick(items, weightOf) {
    const w = items.map(weightOf), total = w.reduce((a, b) => a + b, 0);
    if (!(total > 0)) return items[Math.floor(Math.random() * items.length)];
    let r = Math.random() * total;
    for (let i = 0; i < items.length; i++) { r -= w[i]; if (r <= 0) return items[i]; }
    return items[items.length - 1];
}

/* 코스에 넣을 만한 정도. 접근이 어려운 곳은 다른 후보가 있는 한 뽑히지 않는다. */
function courseWeight(place, kind, date) {
    let w = 1;
    const market = date ? isMarketDay(place, date) : null;
    if (market !== null) w *= market ? 1.6 : 0.4;         // 장이 서지 않는 날에는 덜 나오게
    if (place.image) w += 0.3;
    if (place.source === 'tourapi') w += 0.3;             // 이용시간·쉬는 날을 확인할 수 있는 곳
    const bf = place.barrierFree;
    if (bf) {
        const step = kind === 'barrier' ? 1 : 0.35;       // 무장애 코스에서는 편의시설이 많을수록 우선
        if (bfHas(bf, 'wheelchair'))    w += 0.6 * step;
        if (bfHas(bf, 'stroller'))      w += 0.6 * step;
        if (bfHas(bf, 'lactationroom')) w += 0.5 * step;
        if (bfHas(bf, 'restroom'))      w += 0.4 * step;
    }
    const access = accessInfo(place);
    if (access.level === 'care') w *= access.steep ? 0.1 : 0.6;
    if (_recentCourseIds.includes(place.id)) w *= 0.2;
    return w;
}

/* 접근이 어려운 곳을 뺀 후보. 남는 곳이 모자랄 때만 어려운 곳을 뒤에 붙인다. */
function safePool(list, need) {
    const withCoord = list.filter(p => p.lat && p.lng);
    const ok = withCoord.filter(p => { const a = accessInfo(p); return a.level !== 'hard' && !a.steep; });
    return ok.length >= need ? ok : [...ok, ...withCoord.filter(p => !ok.includes(p))];
}

/* 자리(slot)에 맞는 후보 목록 */
function poolForSlot(slot, pools) {
    if (slot.type === 'meal') return pools.meal;
    if (slot.type === 'cafe') return pools.cafe.length ? pools.cafe : pools.spot;
    if (slot.evening) return pools.night.length ? pools.night : pools.cafe.length ? pools.cafe : pools.spot;
    return pools.spot;
}

/* 한 곳(씨앗)을 먼저 정하고, 그 근처에서 나머지를 골라 여러 벌을 만든 다음
   이동이 가장 짧은 한 벌을 쓴다. 씨앗이 매번 달라 추천도 매번 달라진다. */
function composeCourse(slots, pools, options = {}) {
    const kind = options.kind || 'random';
    const weight = p => courseWeight(p, kind, slots[0].date);
    const spread = options.compact ? 1.2 : 2.2;          // 작을수록 가까운 곳만 고른다
    const daySpots = slots.map((s, i) => i).filter(i => slots[i].type === 'spot' && !slots[i].evening);
    const seedPool = daySpots.length ? pools.spot : [];
    const seed = seedPool.length
        ? (options.compact
            ? weightedPick([...seedPool].sort((a, b) => geoKm(userLoc, a) - geoKm(userLoc, b)).slice(0, 4), weight)
            /* 오늘 오후에 출발하면 남은 시간이 짧으니 먼 곳을 첫 장소로 잡지 않는다 */
            : weightedPick(seedPool, p => weight(p) * (options.late ? Math.exp(-geoKm(userLoc, p) / 6) : 1)))
        : null;
    const seedAt = seed ? daySpots[0] : -1;

    let best = null;
    for (let round = 0; round < 40; round++) {
        const used = new Set(), picked = [];
        if (seed) used.add(normalizePlaceName(seed.name));
        let anchor = seed;
        slots.forEach((slot, i) => {
            if (i === seedAt) { picked.push(seed); anchor = seed; return; }
            let cand = poolForSlot(slot, pools).filter(p => !used.has(normalizePlaceName(p.name)));
            /* 저녁 야경지가 모자라면 카페로 마무리한다 */
            if (!cand.length && slot.evening) cand = pools.cafe.filter(p => !used.has(normalizePlaceName(p.name)));
            if (!cand.length) { picked.push(null); return; }
            const from = anchor;
            const got = weightedPick(cand, p => {
                const near = from ? Math.exp(-geoKm(from, p) / spread) : 1;
                const night = slot.evening ? [0.2, 0.5, 4][nightLevel(p, slot.date)] : 1;
                return weight(p) * near * night + 1e-12;
            });
            used.add(normalizePlaceName(got.name));
            picked.push(got);
            if (!slot.evening) anchor = got;
        });
        const keep = picked.map((p, i) => p ? i : -1).filter(i => i >= 0);
        if (!keep.length) return null;
        const usedSlots = keep.map(i => slots[i]);
        const ordered = orderBySlots(keep.map(i => picked[i]), usedSlots,
                                     { originWeight: options.compact ? 1 : 0.35 });
        const gain = ordered.places.reduce((a, p) => a + Math.log(weight(p)), 0);
        const score = ordered.cost - gain * 1.2 + (slots.length - keep.length) * 50;
        if (!best || score < best.score) best = { ...ordered, slots: usedSlots, score };
    }
    return best;
}

/* 고른 곳 가운데 쉬는 날이거나 문 닫은 시각에 걸리는 곳을 가까운 다른 곳으로 바꾼다 */
async function replaceClosedPlaces(course, pools, options = {}) {
    const banned = new Set();
    const skipped = [];
    for (let round = 0; round < 4; round++) {
        await loadTourIntros(course.places);
        const bad = course.places
            .map((p, i) => i)
            .filter(i => {
                const why = closedReason(course.places[i], course.slots[i]);
                if (why) skipped.push({ name: course.places[i].name, why });
                return !!why;
            });
        if (!bad.length) break;
        bad.forEach(i => banned.add(normalizePlaceName(course.places[i].name)));
        for (const i of bad) {
            const slot = course.slots[i];
            const used = new Set(course.places.map(p => normalizePlaceName(p.name)));
            const usable = p => !used.has(normalizePlaceName(p.name)) && !banned.has(normalizePlaceName(p.name))
                             && !closedReason(p, slot);
            let cand = poolForSlot(slot, pools).filter(usable);
            if (!cand.length && slot.evening) cand = pools.cafe.filter(usable);
            if (!cand.length) continue;                         // 바꿀 곳이 없으면 두고, 화면에서 알린다
            const near = [course.places[i - 1], course.places[i + 1]].filter(p => p && p.lat);
            const detour = p => near.reduce((a, b) => a + geoKm(p, b), 0);
            course.places[i] = weightedPick(
                [...cand].sort((a, b) => detour(a) - detour(b)).slice(0, 4), p => courseWeight(p, options.kind, slot.date));
        }
        course.places = orderBySlots(course.places, course.slots,
                                     { originWeight: options.compact ? 1 : 0.35 }).places;
    }
    course.skipped = skipped.filter((s, i) => skipped.findIndex(x => x.name === s.name) === i
                                           && !course.places.some(p => p.name === s.name));
    return course;
}

/* 그날 그 시각에 갈 수 없는 이유 ('' = 문제없음). 소개정보를 받은 곳만 판단한다. */
function closedReason(place, slot) {
    const intro = cachedTourIntro(place);
    if (!intro) return '';
    if (isClosedOn(intro.rest, slot.date)) return `${dateLabel(slot.date)} 휴무`;
    if (slot.at != null && isShutAt(intro.hours, slot.at)) return `${hmLabel(slot.at)}에는 닫는 시간`;
    return '';
}

/* ═══ 6. 시간표 ════════════════════════════════════════════════════ */

/* 지금 화면에 있는 일정. 날짜별로 나뉜 장소·도착 시각·구간 이동시간을 담는다. */
let currentCourse = null;

function makeCourse(kind, places, slots, extra = {}) {
    const days = [];
    places.forEach((place, i) => {
        const slot = slots[i];
        const last = days[days.length - 1];
        if (!last || last.no !== (slot.day || 0)) {
            days.push({ no: slot.day || 0, date: slot.date, first: slot.at, items: [] });
        }
        days[days.length - 1].items.push({ place, kind: placeKind(place), evening: !!slot.evening });
    });
    const course = { kind, days, offset: 0, notes: [], reasons: {}, ...extra };
    let prev = { ...userLoc, name: '내 위치' };
    days.forEach(d => d.items.forEach(it => {
        it.from = prev;
        it.leg = (it.place.lat && prev.lat) ? cachedLeg(prev, it.place) || estimateLeg(prev, it.place) : null;
        if (it.place.lat) prev = it.place;
    }));
    applyTimetable(course);
    return course;
}

/* 도착 시각·머무는 시간을 계산한다. 도착 시각은 주차·걷는 시간을 생각해 5분 단위로 올린다.
   식사 때보다 일찍 도착하게 되면 그 앞 장소들에서 조금씩 더 머물고(한 곳에 최대 40분),
   그래도 남으면 여유 시간으로 둔다. */
function applyTimetable(course) {
    course.totalMin = 0; course.totalKm = 0; course.estimated = false;
    const now = new Date(), nowMin = now.getHours() * 60 + now.getMinutes();
    course.days.forEach((day, di) => {
        let t = null, meals = 0, since = [];          // since: 지난 식사 뒤에 들른 곳들
        day.items.forEach(it => {
            const intro = cachedTourIntro(it.place);
            it.stay = stayMinutes(it.place, intro);
            it.slack = 0;
            const legMin = it.leg ? it.leg.min : 0;
            if (it.leg) {
                course.totalMin += it.leg.min; course.totalKm += it.leg.km;
                if (it.leg.src === 'est') course.estimated = true;
            }
            if (t === null) {
                it.arrive = day.first;
                if (di === 0 && course.offset === 0) it.arrive = Math.max(day.first, ceilTo(nowMin + legMin, 5));
                day.depart = it.arrive - legMin;
            } else {
                it.arrive = ceilTo(t + legMin, 5);
            }
            if (it.kind === 'meal') {
                const target = !meals && it.arrive < LUNCH_FROM ? LUNCH_FROM
                             : (meals || it.arrive >= LUNCH_LAST) && it.arrive < DINNER_FROM ? DINNER_FROM : it.arrive;
                const gap = target - it.arrive;
                if (gap > 0) {
                    const stops = since.filter(x => x.kind !== 'cafe' && x.kind !== 'meal');
                    const more = stops.length ? Math.min(40, Math.ceil(gap / stops.length / 5) * 5) : 0;
                    let left = gap, shift = 0;
                    since.forEach(x => {
                        const add = stops.includes(x) ? Math.min(more, left) : 0;
                        x.arrive += shift; x.stay += add; shift += add; left -= add;
                        x.leave = x.arrive + x.stay;
                    });
                    it.arrive = target;
                    if (it === day.items[0]) day.depart += gap; else it.slack = left;
                }
                meals++;
                since = [];
            } else {
                since.push(it);
            }
            it.leave = it.arrive + it.stay;
            t = it.leave;
        });
        day.items.forEach(it => { it.closed = closedReason(it.place, { date: day.date, at: it.arrive }); });
        day.end = t;
    });
    course.totalKm = Math.round(course.totalKm * 10) / 10;
}

/* 구간 이동시간을 길찾기 API로 채운다. 카카오맵 길찾기 화면과 같은 기준이다. */
const _legCache = new Map();
const LEG_TTL = 10 * 60 * 1000;
const legKey = (a, b) => `${a.lat},${a.lng}>${b.lat},${b.lng}`;
function cachedLeg(a, b) {
    const hit = _legCache.get(legKey(a, b));
    return hit && Date.now() - hit.ts < LEG_TTL ? hit.leg : null;
}
async function loadCourseLegs(course) {
    const items = course.days.flatMap(d => d.items).filter(it => it.leg && it.leg.src === 'est');
    if (!items.length) return;
    await Promise.all(items.map(async it => {
        const leg = await fetchRouteLeg(it.from, it.place);
        if (!leg) return;
        _legCache.set(legKey(it.from, it.place), { ts: Date.now(), leg });
        it.leg = leg;
    }));
    applyTimetable(course);
}

/* ═══ 7. 추천 이유 ═════════════════════════════════════════════════ */

/* 화장실 — 무장애 정보 → 관광공사 이용안내 순으로 찾고, 없으면 '정보 없음'으로 구분한다 */
function restroomInfo(place) {
    const bf = place.barrierFree;
    if (bf && bf.restroom) {
        return bfHas(bf, 'restroom') ? { state: 'yes', text: '장애인 화장실 있음' } : { state: 'no', text: '장애인 화장실 없음' };
    }
    const intro = cachedTourIntro(place);
    const v = intro && intro.restroom;
    if (v) return /없음|없습니다/.test(v) ? { state: 'no', text: '화장실 없음' } : { state: 'yes', text: '화장실 있음' };
    return { state: 'unknown', text: '화장실 정보 없음' };
}

function reasonChips(item, course, date) {
    const { place } = item, bf = place.barrierFree || {}, chips = [];
    const intro = cachedTourIntro(place) || {};
    if (isEveningAt(item.arrive, date) && nightLevel(place, date)) chips.push(['🌙', '야경']);
    if (item.kind === 'spot' && course.weatherMode && course.weatherMode !== 'clear' && isIndoorPlace(place)) {
        chips.push([{ rain: '🌧️', snow: '❄️', wind: '💨', heat: '🥵', cold: '🥶' }[course.weatherMode], '실내']);
    }
    if (item.kind === 'spot' && course.weatherMode === 'clear' && !isIndoorPlace(place) && !isEveningAt(item.arrive, date)) chips.push(['☀️', '야외']);
    if (isMarketDay(place, date)) chips.push(['🧺', '장날']);
    (course.reasons[place.id] || []).forEach(r => chips.push(r));
    if (bfHas(bf, 'wheelchair')) chips.push(['♿', '휠체어 대여']);
    if (bfHas(bf, 'stroller') || /^(가능|있음|대여\s*가능)/.test(intro.stroller || '')) chips.push(['🚼', '유모차 대여']);
    if (bfHas(bf, 'lactationroom')) chips.push(['🍼', '수유실']);
    if (bfHas(bf, 'elevator')) chips.push(['🛗', '엘리베이터']);
    if (bfHas(bf, 'babysparechair') || intro.kids) chips.push(['🪑', '유아 의자·놀이방']);
    if (place.barrierFree && !chips.some(c => /휠체어|유모차/.test(c[1])) && isBarrierFreeReady(place)) chips.push(['♿', '휠체어 진입']);
    const seen = new Set();
    return chips.filter(c => !seen.has(c[1]) && seen.add(c[1])).slice(0, 5);
}

/* ═══ 8. 추천 코스 만들기 (무장애·날씨·랜덤 공통) ═══════════════════ */

async function loadCoursePlaces() {
    const [spots, foods] = await Promise.all([
        getPlaces('관광명소', { withDrive: false }),
        getPlaces('먹거리',   { withDrive: false }),
    ]);
    return { spots, foods };
}

/* 자리 목록과 후보로 코스를 완성한다. 실패하면 null. */
async function designCourse(kind, slots, lists, options = {}) {
    const need = type => slots.filter(s => s.type === type).length;
    const hasEvening = slots.some(s => s.evening);
    const date = slots[0].date;
    const night = options.noNight ? [] : lists.night.filter(p => p.lat && accessInfo(p).level !== 'hard' && nightLevel(p, date) > 0);
    /* 야경 자리가 있으면 이응다리·호수공원은 그 자리를 위해 남겨 둔다 */
    const reserved = hasEvening ? new Set(night.filter(p => nightLevel(p, date) === 2).map(p => p.id)) : new Set();
    let spot = safePool(lists.spot, need('spot'));
    const free = spot.filter(p => !reserved.has(p.id));
    if (free.length >= need('spot')) spot = free;
    const pools = { spot, night, meal: safePool(lists.meal, need('meal')), cafe: safePool(lists.cafe, need('cafe')) };

    const late = !options.offset && slots[0].at >= HM(12);
    const composed = composeCourse(slots, pools, { kind, compact: options.compact, late });
    if (!composed || !composed.places.length) return null;
    await replaceClosedPlaces(composed, pools, { kind, compact: options.compact });

    _recentCourseIds = composed.places.map(p => p.id);
    const course = makeCourse(kind, composed.places, composed.slots, {
        offset: options.offset || 0, weatherMode: options.weatherMode || null,
        reasons: options.reasons ? options.reasons(composed.places) : {},
        skipped: composed.skipped || [],
    });
    return course;
}
