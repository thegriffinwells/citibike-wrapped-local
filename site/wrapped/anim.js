// @ts-nocheck
import { C, F, FONT, MONO, St, W, rgba, use } from './state.js';
import { BOROUGH_MILES, MONTHS, borough, falseStart, nyDate, stationPoint } from './stats.js';
import { ONE, ember, emberStroke, mercX, mercY } from './maps.js';
import { bikeGrid, EASE_IN_OUT, EASE_OUT, bezier, bridgeFrame, flushWords, smooth } from './draw.js';
import { NEED } from './slides.js';

// ═══════════════ Animation ═══════════════
// A slide lasts SLIDE_MS. Its numbers count up and its bars grow in the first
// couple of seconds; its map tells its own story over the whole slide:
//   distance  every ride draws on, oldest first, the way your history lands
//   month / when / days  everything grey, only that month's / that hour's /
//             that streak's rides light up and draw on top
//   stations  everything grey, the five stations pulse
//   streets   this year's rides draw on in one colour, zoomed out to the city
//   stations  also draws the rides on the bike you kept getting
// The video is the same with the words already in place: only the lines move.
export const SLIDE_MS = 7500;
const LEN = { distance: 5000, month: 6000 };         // slides that say what they have to say sooner
export const REVEAL = 3000;            // stations slide: when the ten dots become the top three
const ANIM = { START: 300, END: 6300, SWEEP: 1200, POP: 800, COUNT_AT: 200, COUNT: 3000, SETTLE: 600 };
export const REDUCED = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
// The map's line-width scale by zoom (ROUTE_WIDTH in core.js).
const zoomWidth = z => z <= 10 ? 0.75 : z <= 13 ? 0.75 + (z - 10) / 12 : z <= 16 ? 1 + (z - 13) * 0.7 / 3 : 1.7;
const ease = x => 1 - Math.pow(1 - Math.max(0, Math.min(1, x)), 3);
const when = r => r._ts || r.start_ms || 0;

// Which picture a slide sits on, and what moves on it.
function mapPlan(id, s, imgs) {
    const vs = imgs.vs, year = s.list.filter(r => r._g && r.start_ms);
    const day = r => nyDate.format(r.start_ms);
    switch (id) {
        case 'distance': return { key: 'flat', draw: (vs.flat || vs.all).rides, end: 3800 };          // leaves time to read what the miles add up to
        case 'summary': return { key: 'all', draw: vs.all.rides, end: 4200 };     // the bookends: every ride draws on
        case 'month': {
            // the year, a month at a time, then the biggest month's rides stay
            const months = MONTHS.map(() => []);
            for (const r of year) months[+day(r).slice(5, 7) - 1].push(r);
            return { key: 'grey', steps: months, peak: s.monthKey ? +s.monthKey.slice(5) - 1 : 0, calendar: true };
        }
        case 'days': return { key: 'all' };            // this slide shows the year of bikes, not the map
        case 'stations': {
            const a = s.all;
            const bike = a.bike && a.bikeRides > 1 ? RM.rides.filter(r => r._g && r.bike_number === a.bike && !falseStart(r)) : [];
            return { key: 'grey', dots: s.topStations.map((t, i) => ({ at: stationPoint(t[0], s.list), n: i + 1 })).filter(d => d.at), hi: bike, delay: REVEAL + 1500 };
        }
        case 'streets': return vs.city ? { key: 'city', draw: vs.city.rides, parts: s.boro, end: 4400 } : { key: 'all' };
        default: return { key: 'all' };
    }
}

// The camera: which part of a slide's map picture is on screen, as a rectangle
// of the picture. Slides on the same map glide from one framing to the next.
const CAM = { MS: 1400 };
const CAM_EASE = bezier(0.4, 0, 0.2, 1);        // moves from its first frame: no dead beat before the map goes

export function makeAnim(slide, s, wx, imgs, band) {
    const T = St.theme;                    // the colour this slide is in, whatever is being drawn elsewhere
    if (band <= 0) return null;
    if (NEED[slide.id] && !NEED[slide.id].length) {
        // no map on this slide: just the clock for its own animation
        let prevOut = null;
        const compose = (target, t, counting, p) => p != null && prevOut ? bridgeFrame(target, prevOut, p, T, sc => paintAt(sc, 0, counting), null, x => smooth(x * prevOut.gridMs / Math.min(1450, prevOut.gridMs))) : paintAt(target, t, counting);
        const paintAt = (target, t, counting) => {
            const was = St.theme;
            use(F.morph && F.morph.theme || T);
            // the numbers keep pace with the bikes filling the year, start to finish
            F.raw = counting ? Math.max(0, Math.min(1, (t - 300) / 5200)) : 1;
            F.k = F.raw;
            F.t = t >= SLIDE_MS ? Infinity : t;
            F.wordT = counting ? F.t : Infinity;
            F.target = target;
            try { const cv = slide.draw(s, wx, imgs, band).cv; flushWords(); return cv; } finally { F.k = F.raw = 1; F.target = null; F.t = F.wordT = Infinity; use(was); }
        };
        // what this slide leaves behind: its picture without the bikes, and where each bike sits
        const out = () => {
            F.bikeLog = []; F.hideBikes = true;
            const words = document.createElement('canvas');
            F.words = { cv: words, a: 1 };
            let still, bikes;
            try { still = paintAt(null, SLIDE_MS, false); } finally { bikes = F.bikeLog; F.bikeLog = null; F.hideBikes = false; F.words = null; }
            return { id: slide.id, band, theme: T, still, words, bikes, sprite: F.bikeSheet };
        };
        const bridge = prev => {
            prevOut = prev?.cal ? { ...prev, gridMs: bikeGrid(band, +s.year).duration } : null;
            return prevOut?.gridMs || 0;
        };
        return { compose, arrive() {}, out, bridge, len: SLIDE_MS, still: () => compose(null, SLIDE_MS, false) };
    }
    if (!imgs) return null;
    let plan = mapPlan(slide.id, s, imgs);
    if (!imgs.pics[plan.key]) plan = { key: 'all' };
    const P = imgs.pics[plan.key];
    if (!P) return null;
    const pic = P.img, view = P.view, v = P.v;
    // Lines that draw on start from the bare map, then hand over to the finished
    // picture; lines that light up on grey are drawn here, start to finish.
    const bare = plan.draw ? P.bare : null;
    if (plan.draw && !bare) plan = { key: plan.key };
    const group = plan.key === 'all' || plan.key === 'grey' || plan.key === 'flat' ? 'main' : plan.key;

    // Picture pixels: R of them to one CSS pixel of the map that drew it.
    const IW = pic.width, IH = pic.height, R = IW / v.w;
    const toX = x => (x * view.sc + view.ox) * R, toY = y => (y * view.sc + view.oy) * R;
    // The whole picture, cropped to the band's shape (as a cover fit would).
    const aspect = W / band;
    // Home: centred, as wide as the map was framed to be shown (homeW), cropped
    // to the band's shape. The camera only ever pans from here, never zooms.
    let fw = Math.min(IW, (v.homeW || v.w) * R), fh = fw / aspect;
    if (fh > IH) { fh = IH; fw = fh * aspect; }
    const full = { w: fw, h: fh, x: (IW - fw) / 2, y: (IH - fh) / 2 };
    const S0 = W / full.w;                                  // picture px -> slide px, whole view
    const px = R * S0;                                      // one CSS pixel of the map, on the slide
    const night = St.theme.id === 'night', light = St.theme.id === 'cream', zf = zoomWidth(view.z);
    const LINE = St.theme.line || St.theme.ink;        // what rides are drawn in
    const popRgb = night ? '255,255,255' : rgba(LINE, 1).slice(5, -3);

    // The week plan: each day's rides as one set of lines, shown in turn.
    const NS = plan.steps ? plan.steps.length : 0;
    const WEEK = { AT: 300, DAY: 230, FADE: 160 };
    const weekPaths = plan.steps ? plan.steps.map(list => list.filter(r => r._g).map(r => {
        const { xy, n: m } = r._g, out = new Float32Array(m * 2);
        for (let i = 0; i < m; i++) { out[i * 2] = toX(xy[i * 2]); out[i * 2 + 1] = toY(xy[i * 2 + 1]); }
        return out;
    })) : null;
    // which day is lit at time t, and which is fading out behind it
    const weekAt = t => {
        const k = Math.floor((t - WEEK.AT) / WEEK.DAY);
        if (k < 0) return { day: 0, a: 0, prev: -1, going: true };
        const day = k < NS ? k : plan.peak, since = k < NS ? t - WEEK.AT - k * WEEK.DAY : t - WEEK.AT - NS * WEEK.DAY;
        const prev = k === 0 ? -1 : k <= NS ? k - 1 : -1;
        return { day, a: Math.min(1, since / WEEK.FADE), prev, going: k < NS };
    };
    const rides = (plan.draw || plan.hi || []).filter(r => r._g).slice().sort((a, b) => when(a) - when(b));
    const n = rides.length;
    // The streets slide draws a borough at a time, the one you covered most
    // first, with a beat between them. A ride belongs to where it starts.
    const PAUSE = 120;
    let partOf = null, partNames = null;
    if (plan.parts) {
        const lng = x => x * 360 - 180, lat = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI;
        const home = r => { const b = borough(lng(r._g.xy[0]), lat(r._g.xy[1])); return b in BOROUGH_MILES ? b : 'other'; };
        const hb = new Map(rides.map(r => [r, home(r)]));
        partNames = [...new Set(hb.values())].sort((a, b) => (a === 'other') - (b === 'other') || (plan.parts[b] || 0) - (plan.parts[a] || 0));
        rides.sort((a, b) => partNames.indexOf(hb.get(a)) - partNames.indexOf(hb.get(b)) || when(a) - when(b));
        partOf = rides.map(r => partNames.indexOf(hb.get(r)));
    }
    const T0 = plan.delay ?? (v.simple ? 600 : ANIM.START);
    const gap = n > 1 ? Math.min(((plan.end || ANIM.END) - T0 - ANIM.SWEEP) / (n - 1), 450) : 0;
    // Widths are slide pixels at the whole view; paths are in picture pixels.
    const paths = rides.map(r => {
        const { xy, cum, n: m } = r._g, out = new Float32Array(m * 2);
        for (let i = 0; i < m; i++) { out[i * 2] = toX(xy[i * 2]); out[i * 2 + 1] = toY(xy[i * 2 + 1]); }
        // a handful of line styles, not one per ride, so each can be drawn in one stroke
        const h = Math.round((r._t || 0) * 6) / 6, w = 0.9 + 2.3 * h * h * h * h;
        let rest, width, flash;
        if (plan.hi) { rest = night ? ONE : LINE; width = 2.6 * px; flash = night ? '#ffd27a' : LINE; }
        else if (v.one) { rest = night ? ONE : LINE; width = (v.lw || 1.6) * px; flash = rest; }
        else if (night) {
            const rgb = ember(r);
            rest = emberStroke(rgb, h); width = w * zf * px;
            flash = `rgb(${rgb})`;
        } else {
            const lo = light ? 0.5 : 0.4;
            rest = rgba(LINE, (lo + (1 - lo) * Math.min(1, Math.max(0, (w - 0.9) / 2.3))).toFixed(3));
            width = w * zf * px; flash = LINE;
        }
        return { p: out, cum, m, rest, width: width / S0, flash };
    });
    // A route may end at a former station or a street-snapped point a
    // few pixels off the current dock list. Keep the geometry unchanged.
    let docks = null;
    if (v.simple) {
        const points = [], seen = new Set();
        function addPoint(x, y) {
            const key = Math.round(x * S0) + ',' + Math.round(y * S0);
            if (seen.has(key)) return;
            seen.add(key);
            points.push(x, y);
        }
        for (let i = 0; i < (St.docks?.length || 0); i += 2) {
            addPoint(toX(mercX(St.docks[i])), toY(mercY(St.docks[i + 1])));
        }
        for (const { p } of paths) {
            addPoint(p[0], p[1]);
            addPoint(p[p.length - 2], p[p.length - 1]);
        }
        docks = new Float32Array(points);
    }
    const dots = (plan.dots || []).map(d => [toX(mercX(d.at[0])), toY(mercY(d.at[1])), d.n]);

    // Where this slide's camera ends up: around what it's about, if anything.
    let target = full;
    if (plan.hi || dots.length) {
        // Where the bulk of it is (the middle 92% of its points, so one ride
        // out to the edge of town doesn't drag the map with it). The map only
        // moves if that doesn't already fit, and then only as far as it must.
        const xs = [], ys = [];
        for (const q of paths) for (let i = 0; i < q.m; i++) { xs.push(q.p[i * 2]); ys.push(q.p[i * 2 + 1]); }
        for (const [x, y] of dots) { xs.push(x); ys.push(y); }
        if (xs.length) {
            xs.sort((a, b) => a - b); ys.sort((a, b) => a - b);
            const q = (a, f) => a[Math.min(a.length - 1, Math.floor(f * a.length))];
            const fitAxis = (lo, hi, start, size, max, endPad = 0.08) => {
                const m = size * 0.08, m2 = size * endPad;
                let v = start;
                if (hi - lo > size - m - m2) v = (lo + hi) / 2 - size / 2 + (m2 - m) / 2;      // too big to fit: centre it
                else if (lo < v + m) v = lo - m;
                else if (hi > v + size - m2) v = hi + m2 - size;
                return Math.max(0, Math.min(max - size, v));
            };
            const { w, h } = full;
            target = { w, h, x: fitAxis(q(xs, 0.04), q(xs, 0.96), full.x, w, IW), y: fitAxis(dots.length ? Math.min(...dots.map(d => d[1])) : q(ys, 0.04), dots.length ? Math.max(...dots.map(d => d[1])) : q(ys, 0.96),
                    full.y, h, IH, Math.max(0.08, 250 / band)) };        // the bottom of the map fades into the slide
        }
    }
    const opening = slide.id === 'distance' && plan.key === 'flat';
    let from = target;
    const camAt = t => {
        if (from === target) return target;
        // centre and width move; height always follows this band's shape, so
        // the picture is never stretched and the lines stay on their streets
        const e = CAM_EASE(t / (opening ? T0 : v.simple ? 1900 : CAM.MS)), l = (a, b) => a + (b - a) * e;
        const w = l(from.w, target.w), h = w / aspect;
        const cx = l(from.x + from.w / 2, target.x + target.w / 2), cy = l(from.y + from.h / 2, target.y + target.h / 2);
        const clamp = (v, hi) => Math.max(0, Math.min(Math.max(0, hi), v));
        return { w, h, x: clamp(cx - w / 2, IW - w), y: clamp(cy - h / 2, IH - h) };
    };

    // Rides draw on in groups a twentieth of a second apart: with thousands of
    // rides, each frame strokes a couple of dozen groups, not hundreds of lines.
    const STEP = 50, groups = [];
    paths.forEach((q, i) => {
        const off = partOf ? partOf[i] * PAUSE : 0;
        const g = gap >= STEP && !partOf ? i : Math.floor((i * gap + off) / STEP);
        (groups[g] = groups[g] || { start: T0 + (gap >= STEP && !partOf ? i * gap : g * STEP), items: [] }).items.push(q);
    });
    { let k = 0; for (let g = 0; g < groups.length; g++) if (groups[g]) groups[k++] = groups[g]; groups.length = k; }      // the beats leave holes
    // Within a group, rides that share a line style are one batch: one stroke.
    for (const g of groups) {
        const by = new Map();
        for (const q of g.items) { const k = q.rest + '|' + q.width.toFixed(2); (by.get(k) || by.set(k, []).get(k)).push(q); }
        g.batches = [...by.values()];
    }
    const G = groups.length;
    const drawn = G ? groups[G - 1].start + ANIM.SWEEP : 0;
    // A line eases out: it looks finished well before its sweep ends, so the
    // numbers stop counting then, not at the very last pixel.
    const TAIL = ANIM.SWEEP * 0.4, counted = drawn - ANIM.SWEEP + TAIL;
    // when each borough's lines start and look finished
    const spans = partNames ? partNames.map((name, pi) => {
        const a = partOf.indexOf(pi), b = partOf.lastIndexOf(pi);
        return { name, from: T0 + a * gap + pi * PAUSE, to: T0 + b * gap + pi * PAUSE + TAIL };
    }) : null;
    const trace = (ctx, q, f) => {                 // the first fraction f of a path
        const { p, cum, m } = q;
        ctx.moveTo(p[0], p[1]);
        for (let i = 1; i < m; i++) {
            if (cum[i] >= f) {
                const a = cum[i - 1], t = cum[i] > a ? (f - a) / (cum[i] - a) : 1;
                ctx.lineTo(p[i * 2 - 2] + (p[i * 2] - p[i * 2 - 2]) * t, p[i * 2 - 1] + (p[i * 2 + 1] - p[i * 2 - 1]) * t);
                return;
            }
            ctx.lineTo(p[i * 2], p[i * 2 + 1]);
        }
    };
    // A group at fraction f of the way on, in the lines' own colour and
    // weight from the first frame: a line only ever gets longer, it never
    // changes thickness or brightness.
    const lay = (c, g, f) => {
        for (const batch of g.batches) {
            c.beginPath();
            for (const q of batch) trace(c, q, f);
            c.lineWidth = batch[0].width; c.strokeStyle = batch[0].rest; c.stroke();
        }
    };
    // Rides that have finished drawing, at rest, in picture pixels (made only
    // when the slide actually plays).
    let settled = null, sctx = null, baked = 0, lastT = -1;

    // ── Picking up where the last slide left off (the story only) ──
    const DOT_R = 2.7, DOT_ALPHA = 0.4;
    // All tracks share the bridge clock. Reveal the map under the moving
    // bikes, then bring in nearby docks as the last dots settle.
    const FLIGHT_MS = 1160, MAP_MS = 650, DOT_END = 800, DOCK_FADE = 500;
    const BRIDGE_MS = DOT_END + DOCK_FADE;
    const streetColor = p => smooth(p * BRIDGE_MS / MAP_MS);
    let prevOut = null, calOut = null;
    // where a point of the world lands on the slide, for a framing: screen = merc * a + b
    const geoAt = c => { const S = W / c.w; return { a: view.sc * R * S, bx: (view.ox * R - c.x) * S, by: (view.oy * R - c.y) * S }; };
    // One map into another: the last slide's map zooms (about a fixed point, so
    // nothing slides sideways) to this slide's framing while this one fades in over it.
    const stationsToSummary = () => prevOut?.id === 'stations' && slide.id === 'summary';
    function mapGeom(p) {
        const c = target, S = W / c.w, g = prevOut.geo, me = geoAt(c);
        const k = me.a / g.a, dx = me.bx - k * g.bx, dy = me.by - k * g.by;
        const e = EASE_IN_OUT(p), z = Math.pow(k, e), f = Math.abs(k - 1) < 1e-3 ? e : (z - 1) / (k - 1), q = z / k;
        // This slide's picture is only so big: when zooming in, the colours
        // wait until it has grown enough to fill the band, then all change together.
        let al = smooth(p / 0.7);
        // Match the night fade to the actual distance travelled by the camera.
        if (stationsToSummary()) al = f;
        else if (k > 1.05) {
            const fx = dx / (1 - k), fy = dy / (1 - k), need = (f, lo, hi, size) => Math.max(f > 0 ? f / (f - lo) : 0, f < size ? (size - f) / (hi - f) : 0);
            const q0 = Math.min(0.97, Math.max(1 / k, need(fx, -c.x * S, (IW - c.x) * S, W), need(fy, -c.y * S, (IH - c.y) * S, band)));
            al = smooth((q - q0) / (1 - q0));
        }
        return { c, S, dx, dy, z, q, ox: dx * f, oy: dy * f, al };
    }
    function mapToMap(ctx, mo) {
        const { c, S, dx, dy, z, q, ox, oy } = mapGeom(mo.p), pb = mo.prev.band;
        ctx.fillStyle = mo.prev.theme.bg; ctx.fillRect(0, 0, W, band);          // what the old map melted into, wherever it doesn't reach
        ctx.save(); ctx.translate(ox, oy); ctx.scale(z, z);
        // Continue the map beyond the captured viewport as it pans down.
        if (mo.prev.backdrop) ctx.drawImage(...mo.prev.backdrop);
        ctx.drawImage(mo.prev.still, 0, 0, W, pb, 0, 0, W, pb);
        ctx.restore();
        ctx.save();
        ctx.globalAlpha = mo.al;
        ctx.translate(ox - dx * q, oy - dy * q); ctx.scale(q, q);
        ctx.drawImage(plan.draw && bare ? bare : pic, -c.x * S, -c.y * S, IW * S, IH * S);
        ctx.restore();
        ctx.globalAlpha = 1;
    }
    let seeded, flights;
    // The year of bikes into the dock dots: every bike gets a dock that is in
    // view as this slide opens, row for row so they don't cross much.
    function seed(prev) {
        seeded = flights = null;
        if (!docks || !prev.bikes || !prev.bikes.length) return false;
        const c = camAt(0), S = W / c.w, inView = [];
        for (let i = 0; i < docks.length; i += 2) {
            const x = (docks[i] - c.x) * S, y = (docks[i + 1] - c.y) * S;
            if (x > 24 && x < W - 24 && y > 110 && y < band - 150) inView.push({ i: i / 2, x, y, h: ((i / 2 * 40503) >>> 0) % 9973 });
        }
        if (inView.length < 20) return false;
        const some = inView.sort((a, b) => a.h - b.h).slice(0, prev.bikes.length).sort((a, b) => a.y - b.y);
        const cols = Math.max(1, prev.bikes.filter(b => b.y === prev.bikes[0].y).length), order = [];
        for (let r = 0; r * cols < some.length; r++) order.push(...some.slice(r * cols, (r + 1) * cols).sort((a, b) => a.x - b.x));
        seeded = new Uint8Array(docks.length / 2);
        flights = prev.bikes.map((b, j) => { const d = order[j % order.length]; seeded[d.i] = 1; return { b, d, h: (((j + 7) * 2654435761) >>> 0) % 1000 / 1000 }; });
        return true;
    }
    function over(ctx, p) {
        if (!flights || !F.morph || !F.morph.prev.bikes) return;
        const ms = p * BRIDGE_MS;
        const { theme, prev } = F.morph;
        const turn = smooth((ms - 120) / (DOT_END - 120));
        const dot = smooth((ms - 420) / (DOT_END - 420));
        const k = 1 - 0.85 * turn, radius = DOT_R * (1.6 - 0.6 * dot);
        ctx.fillStyle = theme.ink;
        for (const { b, d, h } of flights) {
            const e = EASE_IN_OUT((ms / FLIGHT_MS - 0.04 - h * 0.3) / 0.62);
            const x = b.x + (d.x - b.x) * e, y = b.y + (d.y - b.y) * e;
            if (prev.sprite && dot < 1) {
                ctx.globalAlpha = b.a * (1 - dot);
                ctx.drawImage(prev.sprite, x - b.w*k/2, y - b.h*k/2, b.w*k, b.h*k);
            }
            if (dot > 0) {
                ctx.globalAlpha = dot * (b.a + (DOT_ALPHA - b.a) * dot);
                ctx.beginPath();
                ctx.arc(x, y, radius, 0, Math.PI * 2);
                ctx.fill();
            }
        }
        ctx.globalAlpha = 1;
    }
    function bridge(prev) {
        prevOut = seeded = flights = null;
        if (!prev) return 0;
        let ms = 0;
        if (plan.calendar) ms = prev.geo ? 1600 : 0;
        else if (v.simple && prev.bikes) ms = seed(prev) ? BRIDGE_MS : 0;
        else if (prev.geo) ms = prev.group === group ? 800 : 1500;
        if (ms) {
            prevOut = prev;
            // The bridge already interpolates between both final projections.
            // Starting a second pan here would move the newly drawn lines.
            if (!prev.bikes) from = target;
        }
        return ms;
    }
    function out() {
        const words = document.createElement('canvas');
        F.words = { cv: words, a: 1, bareMap: slide.id === 'streets' || slide.id === 'stations' };
        let still;
        try { still = paintAt(null, SLIDE_MS, false); } finally { F.words = null; }
        const o = { id: slide.id, band, group, theme: T, still, words };
        if (plan.calendar) o.cal = calOut;
        else {
            o.geo = geoAt(target);
            if (slide.id === 'stations') {
                const S = W / target.w;
                o.backdrop = [pic, -target.x * S, -target.y * S, IW * S, IH * S];
            }
            o.line = night ? ONE : LINE;
            o.lw = (v.lw || 1.6) * px;
        }
        return o;
    }

    function drawMap(ctx, t) {
        ctx.globalAlpha = 1;
        const c = camAt(t), S = W / c.w;
        const put = img => ctx.drawImage(img, c.x, c.y, c.w, c.h, 0, 0, W, band);
        const finished = t >= drawn + (plan.draw ? ANIM.SETTLE : 0);
        if (plan.calendar && weekPaths) { calendar(ctx, t); return; }      // the months slide is the calendar, start to finish
        if (F.morph && F.morph.prev.geo) { mapToMap(ctx, F.morph); return; }      // the last slide's map, zooming into this one
        put(plan.draw && !finished && bare ? bare : pic);
        if (F.morph && F.morph.prev.bikes) {            // the last slide's colour, lifting off this map
            ctx.globalAlpha = 1 - F.morph.al; ctx.fillStyle = F.morph.prev.theme.bg; ctx.fillRect(0, 0, W, band); ctx.globalAlpha = 1;
        }
        if (n && !(plan.draw && finished)) {
            ctx.save();
            ctx.scale(S, S); ctx.translate(-c.x, -c.y);         // picture pixels from here
            ctx.lineCap = ctx.lineJoin = 'round';
            if (finished) {
                for (const g of groups) lay(ctx, g, 1);         // the finished picture, drawn straight
            } else {
                if (!settled) {
                    settled = document.createElement('canvas'); settled.width = IW; settled.height = IH;
                    sctx = settled.getContext('2d'); sctx.lineCap = sctx.lineJoin = 'round';
                }
                if (t < lastT) { baked = 0; sctx.clearRect(0, 0, IW, IH); }
                lastT = t;
                while (baked < G && t >= groups[baked].start + ANIM.SWEEP) lay(sctx, groups[baked++], 1);
                ctx.drawImage(settled, 0, 0);
                for (let g = baked; g < G && groups[g].start <= t; g++) lay(ctx, groups[g], EASE_OUT((t - groups[g].start) / ANIM.SWEEP));
            }
            ctx.restore();
            if (plan.draw && t > drawn) {                // hand over to the finished picture
                ctx.globalAlpha = EASE_OUT((t - drawn) / ANIM.SETTLE);
                put(pic);
                ctx.globalAlpha = 1;
            }
        }
        // Fade the remaining docks in as soon as the bike shapes are gone.
        const flying = F.morph?.prev.bikes;
        const dockAlpha = flying ? smooth((F.morph.p * BRIDGE_MS - DOT_END) / DOCK_FADE) : 1;
        if (docks && dockAlpha && (!F.morph || flying)) {
            ctx.globalAlpha = dockAlpha;
            ctx.fillStyle = rgba(St.theme.ink, DOT_ALPHA);
            ctx.beginPath();
            for (let i = 0; i < docks.length; i += 2) {
                // The moving layer still owns the bikes' destinations.
                if (flying && seeded[i / 2]) continue;
                const x = (docks[i] - c.x) * S, y = (docks[i + 1] - c.y) * S;
                if (x < -4 || x > W + 4 || y < -4 || y > band + 4) continue;
                ctx.moveTo(x + DOT_R, y); ctx.arc(x, y, DOT_R, 0, Math.PI * 2);
            }
            ctx.fill();
            ctx.globalAlpha = 1;
        }
        drawDots(ctx, t, c, S);
    }
    // The top stations: a solid dot each, with a ring pulsing out of it.
    function drawDots(ctx, t, c, S) {
        if (!dots.length) return;
        const col = night ? ONE : LINE, ring = night ? '255,142,50' : popRgb;
        // All ten pop in one after another; then the rest drop away and the
        // top three stay, pulsing.
        // Ten small plain dots pop in; then the top three grow and take their
        // numbers while the rest drop away.
        const done = t >= SLIDE_MS;
        for (let i = dots.length - 1; i >= 0; i--) {
            const [ix, iy, label] = dots[i], top3 = label <= 3;
            if (done && !top3) continue;
            const x = (ix - c.x) * S, y = (iy - c.y) * S;
            const inn = done ? 1 : EASE_OUT((t - 250 - i * 130) / 320);
            const pick = done ? 1 : EASE_OUT((t - REVEAL - (top3 ? (label - 1) * 220 : 0)) / 450);     // first, second, third
            const a = inn * (top3 ? 1 : 1 - pick);
            if (a <= 0.01) continue;
            const born = t - 250 - i * 130;
            if (!done && born > 0 && born < 900) {              // an echo as it lands
                const ph = born / 900;
                ctx.strokeStyle = `rgba(${ring},${(0.6 * (1 - ph)).toFixed(2)})`;
                ctx.lineWidth = 3;
                ctx.beginPath(); ctx.arc(x, y, 11 + 38 * EASE_OUT(ph), 0, Math.PI * 2); ctx.stroke();
            }
            const r = (11 + (top3 ? 13 * pick : 0)) * (0.85 + 0.15 * inn);
            if (top3 && !done && pick >= 1) {
                const ph = ((t - REVEAL - (label - 1) * 220 - 450) / 1600) % 1;        // each from its own start, so #1 rings first
                ctx.strokeStyle = `rgba(${ring},${(0.7 * (1 - ph)).toFixed(2)})`;
                ctx.lineWidth = 4;
                ctx.beginPath(); ctx.arc(x, y, r + 44 * ease(ph), 0, Math.PI * 2); ctx.stroke();
            }
            ctx.globalAlpha = a;
            ctx.fillStyle = col;
            ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = C.bg; ctx.lineWidth = 3 + (top3 ? pick : 0); ctx.stroke();
            if (top3 && pick > 0.05) {          // its rank, matching the list below
                ctx.globalAlpha = a * pick;
                ctx.fillStyle = C.bg; ctx.font = `700 28px ${FONT}`;
                ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
                ctx.fillText(String(label), x, y + 2);
                ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
            }
            ctx.globalAlpha = 1;
        }
    }
    // The year as a calendar: twelve small maps, a month's rides in each. They
    // arrive one after another, the newest lit, and it ends with the biggest lit.
    const calendarAlpha = 0.45;
    let cells = null;
    function calendar(ctx, t) {
        const gx = 36, gy = 130, gw = W - 72, gh = band - gy - 140, cw = gw / 4, ch = gh / 3, mh = ch - 44;
        const cellK = Math.min(cw / full.w, mh / full.h) * 1.3;
        const cellW = Math.ceil(cw - 8), cellH = Math.ceil(mh);
        if (!cells) {
            const k = cellK;
            cells = weekPaths.map(list => {
                const cv = document.createElement('canvas'); const density = ctx.getTransform().a;
                cv.width = Math.ceil(cellW * density); cv.height = Math.ceil(cellH * density);
                const x = cv.getContext('2d');
                x.lineCap = x.lineJoin = 'round';
                x.scale(cv.width / cellW, cv.height / cellH);
                x.translate(cellW / 2, mh / 2); x.scale(k, k); x.translate(-(full.x + full.w / 2), -(full.y + full.h / 2));
                x.strokeStyle = night ? ONE : LINE; x.lineWidth = 1.8 / k;
                x.beginPath();
                for (const p of list) { x.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) x.lineTo(p[i], p[i + 1]); }
                x.stroke();
                return cv;
            });
        }
        calOut = { lines: weekPaths, k: cellK, halfW: cellW / 2, halfH: mh / 2, x: full.x + full.w / 2, y: full.y + full.h / 2, peak: plan.peak,
            at: m => ({ x: gx + (m % 4 + 0.5) * cw, y: gy + Math.floor(m / 4) * ch + mh / 2 }) };
        const { day, a, prev } = weekAt(t);
        ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, band);
        ctx.font = `400 22px ${MONO}`;
        if (F.morph?.prev.geo) {
            // Paint the destination first. The outgoing snapshot contains
            // both the basemap and orange routes, so one fade controls both.
            ctx.fillStyle = F.morph.to.bg;
            ctx.fillRect(0, 0, W, band);
            const g = F.morph.prev.geo, sp = g.a / (view.sc * R), mx = g.bx - view.ox * R * sp, my = g.by - view.oy * R * sp;
            const fcx = full.x + full.w / 2, fcy = full.y + full.h / 2, kc = Math.min(cw / full.w, mh / full.h) * 1.3;
            const l = (p, q, e) => p + (q - p) * e, to = night ? ONE : LINE;
            ctx.lineCap = ctx.lineJoin = 'round';
            for (let m = 0; m < 12; m++) {
                const e = EASE_IN_OUT((F.morph.p - 0.14 - m * 0.014) / 0.7);
                const x0 = gx + (m % 4) * cw, y0 = gy + Math.floor(m / 4) * ch, half = Math.ceil(cw - 8) / 2;
                // Interpolate position and magnification together for straight travel.
                const sc = l(sp, kc, e);
                ctx.save();
                ctx.beginPath(); ctx.rect(l(0, x0 + cw / 2 - half, e), l(0, y0, e), l(W, half * 2, e), l(band, Math.ceil(mh), e)); ctx.clip();
                ctx.translate(l(fcx * sp + mx, x0 + cw / 2, e), l(fcy * sp + my, y0 + mh / 2, e)); ctx.scale(sc, sc); ctx.translate(-fcx, -fcy);
                ctx.globalAlpha = calendarAlpha; ctx.strokeStyle = to; ctx.lineWidth = l(F.morph.prev.lw || 1.8, 1.8, e) / sc;
                ctx.beginPath();
                for (const p of weekPaths[m]) { ctx.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]); }
                ctx.stroke();
                ctx.restore();
                const label = MONTHS[m].slice(0, 3);
                ctx.globalAlpha = smooth((e - 0.5) / 0.5); ctx.fillStyle = C.faint; ctx.fillText(label, x0 + (cw - ctx.measureText(label).width) / 2, y0 + ch - 8);
            }
            if (F.morph.al < 1) {
                const { still, band: pb, theme } = F.morph.prev;
                ctx.globalAlpha = 1 - F.morph.al;
                ctx.drawImage(still, 0, 0, W, pb, 0, 0, W, pb);
                if (pb < band) {
                    ctx.fillStyle = theme.bg;
                    ctx.fillRect(0, pb, W, band - pb);
                }
            }
            ctx.globalAlpha = 1;
            return;
        }
        for (let m = 0; m < 12; m++) {
            const inn = prevOut ? 1 : EASE_OUT(Math.max(0, Math.min(1, (t - WEEK.AT - m * WEEK.DAY) / 420)));
            if (inn <= 0) continue;
            const lit = m === day ? a : m === prev ? 1 - a : 0;
            const held = t - WEEK.AT - NS * WEEK.DAY;           // since it settled on the biggest
            const x0 = gx + (m % 4) * cw, y0 = gy + Math.floor(m / 4) * ch, sc = (0.94 + 0.06 * inn) * (m === plan.peak && held > 0 ? 1 + 0.1 * EASE_OUT(held / 500) : 1);
            const cv = cells[m];
            ctx.globalAlpha = inn * (calendarAlpha + (1 - calendarAlpha) * lit);
            ctx.drawImage(cv, x0 + cw / 2 - cellW * sc / 2, y0 + mh / 2 - cellH * sc / 2, cellW * sc, cellH * sc);
            const label = MONTHS[m].slice(0, 3), lx = x0 + (cw - ctx.measureText(label).width) / 2;
            ctx.globalAlpha = inn; ctx.fillStyle = C.faint; ctx.fillText(label, lx, y0 + ch - 8);
            if (lit > 0) { ctx.globalAlpha = inn * lit; ctx.fillStyle = C.white; ctx.fillText(label, lx, y0 + ch - 8); }
        }
        ctx.globalAlpha = 1;
    }
    // The whole slide at time t: counting (or not), the map at t. With p, it is
    // still turning into this slide from the last one.
    function compose(target, t, counting, p) {
        return p != null && prevOut ? bridgeFrame(target, prevOut, p, T, sc => paintAt(sc, 0, counting), over, prevOut.bikes ? streetColor : plan.calendar ? null : x => mapGeom(x).al) : paintAt(target, t, counting);
    }
    function paintAt(target, t, counting) {
        const was = St.theme;
        use(F.morph && F.morph.theme || T);
        F.raw = counting ? Math.max(0, Math.min(1, (t - ANIM.COUNT_AT) / ANIM.COUNT)) : 1;
        F.k = counting ? EASE_OUT(F.raw) : 1;
        // every ride drawing on: the numbers count for exactly as long as the lines do
        if ((counting || slide.id === 'streets') && plan.draw && drawn > T0) { F.k = F.raw = Math.max(0, Math.min(1, (t - T0) / (counted - T0))); F.countEnd = counted; }
        const bandNow = F.morph?.prev.geo && !plan.calendar
            ? Math.round(F.morph.prev.band + (band - F.morph.prev.band) * (stationsToSummary() ? F.morph.al : smooth(F.morph.p))) : band;
        if (spans) { F.partK = {}; for (const sp of spans) F.partK[sp.name] = Math.max(0, Math.min(1, (t - sp.from) / (sp.to - sp.from))); }
        F.mapHook = ctx => drawMap(ctx, t);
        F.target = target;
        const wk = weekPaths ? weekAt(t) : null;
        F.monthIntro = wk && !prevOut?.geo ? smooth((t - WEEK.AT) / WEEK.FADE) : 1;
        F.day = wk && wk.going ? wk.day : null;        // null once it has settled on the biggest
        F.t = t >= SLIDE_MS ? Infinity : t;
        F.wordT = counting ? F.t : Infinity;
        try { const cv = slide.draw(s, wx, imgs, bandNow).cv; flushWords(); return cv; } finally { F.k = F.raw = 1; F.partK = null; F.countEnd = null; F.wordT = Infinity; F.mapHook = null; F.target = null; F.day = null; F.monthIntro = 1; F.t = Infinity; use(was); }
    }
    // Glide in from the framing the last slide on this map ended on (or, for a
    // video, from the whole map).
    function arrive(prev, video) {
        const p = prev && prev.group === group && prev.rect;
        // the last slide's framing, re-cut to this band's shape around its centre
        from = p ? { w: p.w, h: p.w / aspect, x: p.x + p.w / 2 - p.w / 2, y: p.y + p.h / 2 - p.w / aspect / 2 } : video ? full : target;
        if (opening && !REDUCED && paths.length) {
            // Pull back from the ride cluster during the existing lead-in.
            // The final projection is fixed from the first stroke into the calendar.
            const w = target.w * .82, h = w / aspect;
            from = { w, h, x: target.x + (target.w - w) / 2, y: target.y + (target.h - h) / 2 };
        }
        if (v.simple && paths.length) {
            // start in close on where you ride, then pull back to the whole city
            let cx = 0, cy = 0;
            for (const q of paths) { cx += q.p[0]; cy += q.p[1]; }
            cx /= paths.length; cy /= paths.length;
            const w = full.w * 0.42, h = w / aspect;
            from = { w, h, x: cx - w / 2, y: cy - h / 2 };
        }
        if (Math.abs(from.w - target.w) < 1 && Math.abs(from.x - target.x) < 1 && Math.abs(from.y - target.y) < 1) from = target;
        St.lastCam = { group, rect: target };
    }
    return { compose, arrive, out, bridge, len: LEN[slide.id] || SLIDE_MS, still: () => compose(null, SLIDE_MS, false) };
}

// Video: the playing slide's canvas, recorded as it plays. MP4 where the
