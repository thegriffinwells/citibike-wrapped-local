// @ts-check
/** @typedef {import('./types').Ride} Ride @typedef {import('./types').Routed} Routed @typedef {import('./types').Tally} Tally */
/** @typedef {import('./types').Stats} Stats @typedef {import('./types').Pt} Pt @typedef {import('./types').Boro} Boro */

// Cities all over the world with their straight-line miles from New York
// (rounded; good to a few percent). The year's miles are set against the
// farthest one they reach.
/** @type {[string, number][]} */
export const PLACES = /** @type {[string, number][]} */ ([['Philadelphia', 80], ['Baltimore', 170], ['Boston', 190], ['Washington', 205], ['Montreal', 330],
    ['Toronto', 345], ['Pittsburgh', 315], ['Detroit', 480], ['Charlotte', 530], ['Chicago', 710], ['Atlanta', 750],
    ['Nashville', 760], ['Bermuda', 775], ['Miami', 1090], ['New Orleans', 1170], ['Havana', 1310], ['Dallas', 1370],
    ['San Juan', 1600], ['Denver', 1630], ['Mexico City', 2090], ['Las Vegas', 2230], ['Seattle', 2400],
    ['Los Angeles', 2450], ['Bogotá', 2490], ['San Francisco', 2570], ['Reykjavik', 2610], ['Dublin', 3180],
    ['Lisbon', 3360], ['London', 3460], ['Madrid', 3590], ['Paris', 3630], ['Amsterdam', 3640], ['Lima', 3640],
    ['Marrakesh', 3650], ['Berlin', 3970], ['Rome', 4280], ['Moscow', 4660], ['Rio de Janeiro', 4800],
    ['Athens', 4930], ['Honolulu', 4960], ['Istanbul', 5020], ['Lagos', 5250], ['Buenos Aires', 5300], ['Cairo', 5600],
    ['Beijing', 6840], ['Dubai', 6840], ['Tokyo', 6740], ['Seoul', 6880], ['Nairobi', 7360], ['Delhi', 7320],
    ['Mumbai', 7790], ['Cape Town', 7800], ['Hong Kong', 8050], ['Bangkok', 8660], ['Singapore', 9530],
    ['Sydney', 9930]]).sort((a, b) => a[1] - b[1]);
const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });
// Keep ISO day keys even when the browser formats en-CA with slashes.
import { highs } from './highs.js';
const dayKeys = new Map();
export const nyDate = {
    /** @param {number} ms */
    format(ms) {
        const cached = dayKeys.get(ms);
        if (cached) return cached;
        const parts = Object.fromEntries(formatter.formatToParts(ms).map(p => [p.type, p.value]));
        const key = [parts.year, parts.month, parts.day].join('-');
        if (dayKeys.size >= 30000) dayKeys.clear();
        dayKeys.set(ms, key);
        return key;
    }
};
export const num = (/** @type {number} */ n) => Math.round(n).toLocaleString();
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const nyHourFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' });
const nyHour = (/** @type {number} */ ms) => +nyHourFmt.format(ms);          // the hour a ride started, New York time
// A false start: straight back into the same dock within three minutes.
export const falseStart = (/** @type {Ride} */ r) => !!r.start_station && r.start_station === r.end_station && (r.duration_ms || 0) > 0 && (r.duration_ms || 0) < 180e3;
const bump = (/** @type {Map<string, number>} */ m, /** @type {string} */ k) => m.set(k, (m.get(k) || 0) + 1);
/** The biggest entry of a tally. @param {Map<string, number>} counter @returns {[string | null, number]} */
function top(counter) {
    let best = null, n = 0;
    for (const [k, v] of counter) if (v > n) { best = k; n = v; }
    return [best, n];
}

// ═══════════════ Stats ═══════════════
/** @param {Ride[]} rides @returns {Tally} */
function compute(rides) {
    let spentCents = null;
    let miles = 0, hours = 0, longest = /** @type {Ride | null} */ (null);
    const byMonth = new Array(12).fill(0);
    const stations = new Map(), bikes = new Map(), months = new Map(), days = new Map(), years = new Map();
    for (const r of rides) {
        if (r.cents != null) spentCents = (spentCents ?? 0) + r.cents;
        miles += r.distance_miles || 0;
        hours += (r.duration_ms || 0) / 60000 / 60;
        if (r.start_station) bump(stations, r.start_station);
        if (r.end_station && r.end_station !== r.start_station) bump(stations, r.end_station);
        if (r.bike_number && !falseStart(r)) bump(bikes, r.bike_number);
        // the longest reported ride, even if the route is missing
        if ((r.distance_miles || 0) > (longest ? longest.distance_miles || 0 : 0)) longest = r;
        if (!r.start_ms) continue;
        const d = nyDate.format(r.start_ms);    // YYYY-MM-DD in New York
        bump(months, d.slice(0, 7)); bump(days, d); bump(years, d.slice(0, 4));
        byMonth[+d.slice(5, 7) - 1]++;
    }
    const [bike, bikeRides] = top(bikes);
    const times = rides.flatMap(r => r.start_ms ? [r.start_ms] : []).sort((a, b) => a - b);
    return {
        rides: rides.length, spentCents, miles, hours, longest, byMonth, bike, bikeRides, months, days,
        topStations: [...stations.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10),
        monthKey: top(months)[0] || '',
        years: [...years.entries()].sort((a, b) => b[0].localeCompare(a[0])),       // [year, rides], newest first
        first: times[0], last: times[times.length - 1],
    };
}

// How many miles of DISTINCT street this rider has covered. Every route is
// walked in ~10 m steps over a ~30 m grid; a step only counts if no EARLIER
// ride had already been through that grid cell. Riding the same street a
// hundred times counts once. Routes are street-routed approximations, so this
// is an estimate.
// Which borough a point is in, near enough for a share of its streets: the
// East River's centre line splits Manhattan from Brooklyn and Queens, and
// Newtown Creek and the Bushwick/Ridgewood line split those two. Each is a
// list of [lat, lng] (river) or [lng, lat] (border) read off the map.
const EAST_RIVER = [[40.685, -74.015], [40.700, -74.003], [40.705, -73.996], [40.709, -73.986], [40.713, -73.974],
    [40.720, -73.967], [40.740, -73.964], [40.750, -73.960], [40.760, -73.953], [40.770, -73.945], [40.780, -73.940],
    [40.790, -73.932], [40.800, -73.928],
    [40.830, -73.934], [40.850, -73.928], [40.872, -73.911]];      // and on up the Harlem River
const BK_QNS = [[-73.962, 40.738], [-73.930, 40.728], [-73.922, 40.713], [-73.911, 40.700], [-73.897, 40.683],
    [-73.868, 40.691], [-73.857, 40.650]];
const along = (/** @type {number[][]} */ line, /** @type {number} */ v) => {
    if (v <= line[0][0]) return line[0][1];
    for (let i = 1; i < line.length; i++) {
        if (v <= line[i][0]) { const a = line[i - 1], b = line[i]; return a[1] + (b[1] - a[1]) * (v - a[0]) / (b[0] - a[0]); }
    }
    return line[line.length - 1][1];
};
/** @param {number} lng @param {number} lat @returns {Boro} */
export function borough(lng, lat) {
    if (lng < -74.03) return 'other';                             // New Jersey
    if (lat > 40.80) return lng < along(EAST_RIVER, lat) && lat < 40.88 ? 'manhattan' : 'bronx';
    if (lng < along(EAST_RIVER, lat)) return lat >= 40.698 ? 'manhattan' : 'other';
    if (lng > -73.857) return 'queens';
    return lat < along(BK_QNS, lng) ? 'brooklyn' : 'queens';
}
// Miles of street within Citi Bike's reach in each borough: the ground within
// 350 m of a dock (measured from the station list, api/_lib/stations.json), at
// New York's roughly 22 miles of street to the square mile. Most of Brooklyn,
// Queens and the Bronx has no docks, and Staten Island none, so the whole
// city's 6,300 miles would make anyone's share look tiny.
export const BOROUGH_MILES = { manhattan: 500, brooklyn: 650, queens: 480, bronx: 340 };
export const SERVICE_MILES = 1970;

/** @param {Routed[]} routes @param {Partial<Record<Boro, number>>} [tally] this year's miles, by borough */
function distinctMiles(routes, tally) {
    const LAT = 0.00027, LNG = 0.000355;            // ~30 m at New York's latitude
    const seen = new Set();
    const paths = new Set();
    let metres = 0;
    for (const r of routes) {
        // Repeated commute paths add no new grid cells.
        if (r.polyline && paths.has(r.polyline)) continue;
        if (r.polyline) paths.add(r.polyline);
        const pts = r._g.coords, mine = [];
        for (let i = 1; i < pts.length; i++) {
            const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
            const len = Math.hypot((x1 - x0) * 84400, (y1 - y0) * 111320);
            const steps = Math.max(1, Math.round(len / 10)), stepLen = len / steps;
            for (let k = 0; k < steps; k++) {
                const f = (k + 0.5) / steps;
                const px = x0 + (x1 - x0) * f, py = y0 + (y1 - y0) * f;
                const key = Math.floor(py / LAT) * 1e7 + Math.floor(px / LNG);
                if (!seen.has(key)) {
                    metres += stepLen; mine.push(key);
                    if (tally) { const b = borough(px, py); tally[b] = (tally[b] || 0) + stepLen / 1609.34; }
                }
            }
        }
        for (const key of mine) seen.add(key);
    }
    return metres / 1609.34;
}

// Everything the slides need. `s` is the Wrapped year (the latest one, unless
// it has barely begun); s.all is every ride ever, s.prev the same stretch of the
// year before.
/** @type {{ n: number, s: Stats } | null} */
let statsMemo = null;
export function buildStats() {
    if (statsMemo && statsMemo.n === RM.revision) return statsMemo.s;
    const rides = RM.rides, all = compute(rides);
    const ymd = new Map(rides.map(r => [r, r.start_ms ? nyDate.format(r.start_ms) : '']));
    const on = (/** @type {Ride} */ r) => ymd.get(r) || '';
    let year = all.years.length ? all.years[0][0] : '', upTo = all.last ? nyDate.format(all.last).slice(5) : '12-31';
    if (all.years.length > 1 && all.years[0][1] < 20) { year = all.years[1][0]; upTo = '12-31'; }
    const prevYear = String(+year - 1);
    const list = rides.filter(r => year && on(r).startsWith(year));
    const routes = /** @type {Routed[]} */ (rides.filter(r => r._g));
    const tally = compute(list), boro = {};        // boro: this year's distinct miles, by borough
    /** @type {Stats} */
    const s = {
        ...tally, year, prevYear, list, boro,
        all: { ...all, distinct: distinctMiles(routes) },
        prev: compute(rides.filter(r => on(r).startsWith(prevYear) && on(r).slice(5) <= upTo)),
        distinct: distinctMiles(routes.filter(r => on(r).startsWith(year)), boro),
        daysOut: dayStats(tally.days, year),
        fun: funFacts(list),
    };
    statsMemo = { n: RM.revision, s };
    return s;
}

// The year in days: how many had a ride, out of how many so far, and the longest run of them.
/** @param {Map<string, number>} days @param {string} year @returns {import('./types').DayStats | null} */
function dayStats(days, year) {
    const list = [...days.keys()].filter(d => d.startsWith(year)).sort();
    if (!list.length) return null;
    const t = (/** @type {string} */ d) => Date.parse(d + 'T00:00:00Z') / 864e5;
    let streak = 1, run = 1;
    for (let i = 1; i < list.length; i++) {
        run = t(list[i]) - t(list[i - 1]) === 1 ? run + 1 : 1;
        if (run > streak) streak = run;
    }
    const today = nyDate.format(Date.now());
    const last = today > list[list.length - 1] ? today : list[list.length - 1];
    const done = last >= year + '-12-31';
    const total = t(done ? `${year}-12-31` : last) - t(`${year}-01-01`) + 1;
    return { n: list.length, total, done, streak };
}


// ═══════════════ Fun facts ═══════════════
// The bridges into Manhattan: a short "gate" line across the middle of each
// span. A route that crosses a gate went over that bridge; which side it ends
// up on says whether it was heading in. [Manhattan-side end, far end]
/** @type {[Pt, Pt][]} */
const BRIDGES = [
    [[-74.0005, 40.7088], [-73.9942, 40.7034]],      // Brooklyn
    [[-73.9925, 40.7105], [-73.9870, 40.7035]],      // Manhattan
    [[-73.9784, 40.7155], [-73.9655, 40.7110]],      // Williamsburg
    [[-73.9600, 40.7598], [-73.9400, 40.7510]],      // Queensboro
];
const KX = Math.cos(40.72 * Math.PI / 180);       // a degree of longitude, in degrees of latitude, here
const GATES = BRIDGES.map(([m, o]) => {
    const mx = (m[0] + o[0]) / 2, my = (m[1] + o[1]) / 2;
    let dx = (o[0] - m[0]) * KX, dy = o[1] - m[1];
    const len = Math.hypot(dx, dy); dx /= len; dy /= len;
    const half = 0.0013;                         // about 140 m either side of the deck
    const a = /** @type {Pt} */ ([mx - dy * half / KX, my + dx * half]), b = /** @type {Pt} */ ([mx + dy * half / KX, my - dx * half]);
    return { a, b, m, box: [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])] };
});
// Which side of line a→b a point is on (scaled so east-west counts properly).
const side = (/** @type {Pt} */ a, /** @type {Pt} */ b, /** @type {Pt} */ p) => Math.sign(((b[0] - a[0]) * KX) * (p[1] - a[1]) - (b[1] - a[1]) * ((p[0] - a[0]) * KX));
const nyTime = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' });
// Does the step p→q cross this gate?
/** @param {typeof GATES[number]} gate @param {Pt} p @param {Pt} q */
function crosses(gate, p, q) {
    const [x0, y0, x1, y1] = gate.box;
    if (Math.max(p[0], q[0]) < x0 || Math.min(p[0], q[0]) > x1 || Math.max(p[1], q[1]) < y0 || Math.min(p[1], q[1]) > y1) return false;
    const sp = side(gate.a, gate.b, p);
    return sp !== 0 && sp !== side(gate.a, gate.b, q) && side(p, q, gate.a) !== side(p, q, gate.b);
}

/** @param {Ride[]} list @returns {import('./types').Fun} */
function funFacts(list) {
    let intoManhattan = 0;
    for (const r of list) {
        const c = r._g ? r._g.coords : [];
        for (const gate of GATES) {
            const i = c.findIndex((q, k) => k > 0 && crosses(gate, c[k - 1], q));
            if (i > 0 && side(gate.a, gate.b, c[i]) === side(gate.a, gate.b, gate.m)) intoManhattan++;
        }
    }
    // The latest ride, and the average time of day one starts. The day turns
    // over at 5 AM, so 2 AM is late, not early.
    let late = /** @type {{ k: number, ms: number } | null} */ (null), sum = 0, cnt = 0;
    for (const r of list) {
        if (!r.start_ms || falseStart(r)) continue;
        const k = ((nyHour(r.start_ms) + 19) % 24) * 60 + new Date(r.start_ms).getUTCMinutes();
        sum += k; cnt++;
        if (!late || k > late.k) late = { k, ms: r.start_ms };
    }
    let avgTime = '';
    if (cnt) {
        const m = (Math.round(sum / cnt) + 5 * 60) % 1440, h = Math.floor(m / 60);
        avgTime = `${h % 12 || 12}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
    }
    return { avgTime, intoManhattan, late: late ? nyTime.format(late.ms) : null };
}

// Daytime highs on ride dates, independent of routes and device location.
const epoch = Date.UTC(2013, 0, 1);
/** @param {string} day */
const indexOfDay = day => (Date.parse(day + 'T00:00:00Z') - epoch) / 86400000;
/** @param {Stats} s @returns {import('./types').Weather | null} */
export function weather(s) {
    let coldest = Infinity, hottest = -Infinity, coldDay = '', hotDay = '';
    for (const day of s.days.keys()) {
        const hi = highs[indexOfDay(day)];
        if (!Number.isFinite(hi)) continue;
        if (hi < coldest) { coldest = hi; coldDay = day; }
        if (hi > hottest) { hottest = hi; hotDay = day; }
    }
    return coldDay ? { coldest: Math.round(coldest), hottest: Math.round(hottest), coldDay, hotDay } : null;
}

/** @param {string} name @param {Ride[]} list @returns {Pt | null} */
export function stationPoint(name, list) {
    for (const r of list) {
        const start = r.start_station === name;
        if (!start && r.end_station !== name) continue;
        const lng = Number(start ? r.origin_lng : r.dest_lng), lat = Number(start ? r.origin_lat : r.dest_lat);
        if (lng && lat) return [lng, lat];
        if (r._g) return start ? r._g.coords[0] : r._g.coords[r._g.n - 1];
    }
    return null;
}

// How tall the map is on each slide (slide pixels).
// The map takes whatever room the slide's words leave: each slide is drawn
