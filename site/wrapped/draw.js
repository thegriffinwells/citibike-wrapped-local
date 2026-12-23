// @ts-nocheck
import { C, EXPORT_SCALE, F, FONT, MONO, PAD, St, SITE, W } from './state.js';
import { ONE, ember, emberStroke, mix } from './maps.js';

let wordSheet = null;
// Fallback when the map picture isn't ready: just the routes on a dark panel.
function drawRoutes(ctx, x, y, w, h) {
    ctx.fillStyle = C.mapBg;
    ctx.fillRect(x, y, w, h);
    const routes = RM.drawable;
    if (!routes.length) return;
    const xs = routes.map(r => r._g.midX).sort((a, b) => a - b);
    const ys = routes.map(r => (r._g.y0 + r._g.y1) / 2).sort((a, b) => a - b);
    const q = (arr, p) => arr[Math.min(arr.length - 1, Math.floor(p * arr.length))];
    let x0 = q(xs, 0.03), x1 = q(xs, 0.97), y0 = q(ys, 0.03), y1 = q(ys, 0.97);
    const mx = (x1 - x0) * 0.18 || 1e-4, my = (y1 - y0) * 0.18 || 1e-4;
    x0 -= mx; x1 += mx; y0 -= my; y1 += my;
    const scale = Math.max(w / (x1 - x0), h / (y1 - y0));
    const ox = x + w / 2 - ((x0 + x1) / 2) * scale, oy = y + h / 2 - ((y0 + y1) / 2) * scale;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const r of routes) {
        const { xy, n } = r._g, t = r._t;
        ctx.beginPath();
        ctx.moveTo(xy[0] * scale + ox, xy[1] * scale + oy);
        for (let i = 1; i < n; i++) ctx.lineTo(xy[i * 2] * scale + ox, xy[i * 2 + 1] * scale + oy);
        ctx.lineWidth = 1.6 + 4.2 * t * t * t * t;
        ctx.strokeStyle = emberStroke(ember(r), t);
        ctx.stroke();
    }
}

// The map fills the top `h` pixels of a slide, edge to edge, and melts into the
// blue below it.
function drawMapBand(ctx, img, h) {
    if (h <= 0) return;             // measuring the words only
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, W, h); ctx.clip();
    if (F.mapHook) {
        F.mapHook(ctx, h);
    } else if (img) {
        const scale = Math.max(W / img.width, h / img.height);          // cover
        const dw = img.width * scale, dh = img.height * scale;
        ctx.drawImage(img, (W - dw) / 2, (h - dh) / 2, dw, dh);
    } else {
        drawRoutes(ctx, 0, 0, W, h);
    }
    // Map-to-map transitions scale the capture, but the footer fade
    // stays in screen space. Apply it just once to the composite.
    if (F.words?.bareMap) { ctx.restore(); return; }
    if (F.morph?.prev.id === 'distance') ctx.globalAlpha = F.morph.al;
    const fade = ctx.createLinearGradient(0, h - 190, 0, h);
    fade.addColorStop(0, C.clear);
    fade.addColorStop(1, C.bg);
    ctx.fillStyle = fade;
    ctx.fillRect(0, h - 190, W, 190);
    ctx.restore();
}

// ═══════════════ Slides ═══════════════
export function fit(ctx, text, maxW, size, weight) {
    for (let px = size; px > 22; px -= 2) {
        ctx.font = `${weight} ${px}px ${FONT}`;
        if (ctx.measureText(text).width <= maxW) return px;
    }
    return 22;
}
export function wrap(ctx, text, maxW) {
    const lines = [];
    let line = '';
    for (const word of text.split(' ')) {
        const next = line ? line + ' ' + word : word;
        if (ctx.measureText(next).width > maxW && line) { lines.push(line); line = word; }
        else line = next;
    }
    if (line) lines.push(line);
    return lines;
}

// While a slide animates: how far its numbers have counted up and its bars
// grown (0-1), what draws its map, and the canvas it draws on.
export const smooth = x => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
export function bezier(x1, y1, x2, y2) {
    const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
    const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
    const sx = t => ((ax * t + bx) * t + cx) * t, sy = t => ((ay * t + by) * t + cy) * t;
    return x => {
        if (x <= 0) return 0; if (x >= 1) return 1;
        let t = x;
        for (let i = 0; i < 8; i++) {
            const d = 3 * ax * t * t + 2 * bx * t + cx, e = sx(t) - x;
            if (Math.abs(e) < 1e-5 || !d) break;
            t -= e / d;
        }
        return sy(Math.max(0, Math.min(1, t)));
    };
}
export const EASE_OUT = bezier(0.23, 1, 0.32, 1), EASE_IN_OUT = bezier(0.77, 0, 0.175, 1);
// by the middle of it and the new ones come in after.
export function bridgeFrame(target, prev, p, T, paint, over, fade) {
    const al = fade ? fade(p) : smooth(p / 0.4);
    // Keep the copy exchange short even when the camera takes a full second.
    const words = prev.bikes || prev.id === 'distance' ? al : prev.cal ? smooth((p * prev.gridMs - 65) / 280) : smooth((p - 0.22) / 0.48);
    const wOld = 1 - smooth(words * 2), wNew = prev.cal ? smooth(1 - (1 - p) * prev.gridMs / 280) : smooth(words * 2 - 1);
    if (!wordSheet) wordSheet = document.createElement('canvas');
    F.morph = { p, prev, al, to: T, theme: al >= 1 || !prev.theme ? T : { ...T, bg: mix(prev.theme.bg, T.bg, al), ink: mix(prev.theme.ink, T.ink, al) } };
    F.words = { cv: wordSheet, a: wNew, dy: (wNew - 1) * 35 };
    try {
        paint(target);
        const ctx = target.getContext('2d');
        if (prev.words && wOld > 0) { ctx.globalAlpha = wOld; ctx.drawImage(prev.words, 0, (1 - wOld) * 35); }
        ctx.globalAlpha = 1;
        if (over) over(ctx, p);
    } finally { F.morph = null; F.words = null; }
    return target;
}
// Drawing is synchronous. Reset before the next playback frame can run.
let density = 1;
export function exportFrame(draw) {
    const previous = density;
    density = EXPORT_SCALE;
    try { return draw(); } finally { density = previous; }
}
export function frame(mapImg, mapH, kicker, painter) {
    const cv = F.target || document.createElement('canvas');
    const width = W * density;
    // Video encoders need even dimensions, including on taller phone screens.
    const height = density === 1 ? St.H : 2 * Math.round(St.H * density / 2);
    if (cv.width !== width) cv.width = width;
    if (cv.height !== height) cv.height = height;
    const ctx = cv.getContext('2d');
    ctx.setTransform(density, 0, 0, height / St.H, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, W, St.H);
    ctx.textBaseline = 'alphabetic';
    if (painter) { if (mapH > 0) painter(ctx, mapH); } else drawMapBand(ctx, mapImg, mapH);
    // the address at the bottom stays put from slide to slide
    ctx.fillStyle = C.white;
    ctx.font = `600 32px ${FONT}`;
    ctx.fillText(SITE, PAD, St.H - 62);
    // Between two slides the words go on a sheet of their own, so the old
    // ones can leave before the new ones arrive.
    let tx = ctx;
    if (F.words && mapH > 0) {
        const wc = F.words.cv;
        if (wc.width !== W) wc.width = W;
        if (wc.height !== St.H) wc.height = St.H;
        tx = wc.getContext('2d');
        tx.globalAlpha = 1; tx.clearRect(0, 0, W, St.H); tx.textBaseline = 'alphabetic'; tx.textAlign = 'left';
        F.words.used = cv;
    }
    // the little title under the map
    tx.fillStyle = C.soft;
    tx.font = `400 28px ${MONO}`;
    tx.fillText(kicker, PAD, mapH + 54);
    return { cv, ctx: tx, y: mapH + 54, inner: W - PAD * 2 };
}
export function flushWords() {
    const wl = F.words;
    if (!wl || !wl.used) return;
    const c = wl.used.getContext('2d');
    wl.used = null;
    if (wl.a > 0) { c.globalAlpha = wl.a; c.drawImage(wl.cv, 0, wl.dy || 0); c.globalAlpha = 1; }
}

// The two circles and four continuous strokes of public/favicon.svg.
// Both the transition and the final sprites use this same vector geometry.
const bikeParts = [
    'M2 21a6 6 0 1 0 12 0a6 6 0 1 0 -12 0',
    'M18 21a6 6 0 1 0 12 0a6 6 0 1 0 -12 0',
    'M8 21l4.5-9.5h8.5l3 9.5', 'M12.5 11.5l3 9.5 5.5-9.5',
    'M21 11.5l-1-3.5h3.5', 'M10.5 8.5h4.5',
];
const bikePath = new Path2D(bikeParts.join(' '));
export function bikeIcon(ctx, x, y, size, color = C.white) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size / 32, size / 32);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.6;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.stroke(bikePath);
    ctx.restore();
}

const sprites = new Map();
function bikeSprite(color, size) {
    const key = color + '|' + Math.round(size);
    let cv = sprites.get(key);
    if (!cv) {
        cv = document.createElement('canvas');
        cv.width = Math.ceil(size); cv.height = Math.ceil(size * 0.72);
        bikeIcon(cv.getContext('2d'), 0, -5.5 * size / 32, size, color);
        if (sprites.size > 40) sprites.clear();
        sprites.set(key, cv);
    }
    return cv;
}
// Sample each SVG stroke once. The street polylines bend as connected
// paths, with no independent motion of their constituent line segments.
const samples = 48;
const outlines = bikeParts.map(path => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    svg.setAttribute('d', path);
    const length = svg.getTotalLength();
    return Array.from({ length: samples + 1 }, (_, i) => {
        const pt = svg.getPointAtLength(length * i / samples);
        return [pt.x - 16, pt.y - 17];
    });
});

// Clip the routes to the same bounds as the calendar canvases. A street
// outside the crop should never appear when we start moving the maps.
function visibleEdge(x, y, u, v, cal) {
    let lo = 0, hi = 1;
    const dx = u - x, dy = v - y;
    for (const [start, delta, half] of [[x, dx, cal.halfW], [y, dy, cal.halfH]]) {
        if (!delta) {
            if (Math.abs(start) > half) return null;
            continue;
        }
        const a = (-half - start) / delta, b = (half - start) / delta;
        lo = Math.max(lo, Math.min(a, b));
        hi = Math.min(hi, Math.max(a, b));
        if (hi <= lo) return null;
    }
    return [x + lo*dx, y + lo*dy, x + hi*dx, y + hi*dy];
}

function matchStrokes(lines, cal) {
    const paths = [];
    for (const line of lines) {
        let chain = null;
        for (let j = 2; j < line.length; j += 2) {
            const edge = visibleEdge((line[j-2]-cal.x)*cal.k, (line[j-1]-cal.y)*cal.k,
                (line[j]-cal.x)*cal.k, (line[j+1]-cal.y)*cal.k, cal);
            if (!edge) { chain = null; continue; }
            const [x,y,u,v] = edge, last = chain?.at(-1);
            if (!last || Math.hypot(last[0]-x, last[1]-y) > 0.01) {
                chain = [[x,y,0]];
                paths.push(chain);
            }
            chain.push([u,v,chain.at(-1)[2] + Math.hypot(u-x,v-y)]);
        }
    }
    if (!paths.length) paths.push([[0,0,0],[0,0,0]]);
    // Match each complete road to one continuous section of the icon.
    // Even a single ride can split into six strokes; no section is omitted.
    const ordered = paths.sort((a,b) => a[0][0] - b[0][0]);
    const parts = [0,5,2,3,4,1];
    const count = Math.max(parts.length, ordered.length);
    const strokes = [];
    for (let i = 0; i < count; i++) {
        const chain = ordered[i % ordered.length], length = chain.at(-1)[2];
        const section = Math.floor(i * parts.length / count);
        const begin = Math.ceil(section * count / parts.length);
        const pieces = Math.ceil((section+1) * count / parts.length) - begin;
        const outline = outlines[parts[section]];
        const start = Math.floor(samples * (i - begin) / pieces);
        const end = Math.max(start + 1, Math.floor(samples * (i + 1 - begin) / pieces));
        const steps = Math.max(end - start, Math.min(96, chain.length * 2));
        const stroke = [];
        for (let k = 0, j = 1; k <= steps; k++) {
            const t = k / steps, distance = length * t;
            while (j < chain.length - 1 && chain[j][2] < distance) j++;
            const a = chain[j-1], b = chain[j];
            const f = (distance-a[2]) / (b[2]-a[2] || 1);
            const pos = start + (end-start)*t, idx = Math.min(samples-1, Math.floor(pos));
            const l = outline[idx], r = outline[idx+1];
            stroke.push([a[0]+(b[0]-a[0])*f, a[1]+(b[1]-a[1])*f,
                l[0]+(r[0]-l[0])*(pos-idx), l[1]+(r[1]-l[1])*(pos-idx)]);
        }
        strokes.push(stroke);
    }
    return strokes;
}

// The first row lands one bike at a time, then all remaining dates fade in where they sit.
const LAND_MS = 465, TURN_MS = 300, STEP_MS = 52, GROUP_MS = 220;
function landing(age) {
    const remaining = 1 - smooth(age / LAND_MS);
    return { remaining, scale: 1 + 2.2 * remaining, alpha: 0.22 + 0.7 * remaining };
}
function gatherMonths(ctx, cal, elapsed, grid) {
    const {cw,ch,y0,lit} = grid;
    const labels = 1 - smooth(elapsed / 195);
    if (labels > 0) {
        const { still, band: h } = F.morph.prev;
        ctx.globalAlpha = labels;
        ctx.drawImage(still, 0, 0, W, h, 0, 0, W, h);
    }
    cal.strokes ??= cal.lines.map(list => matchStrokes(list, cal));
    ctx.save();
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.strokeStyle = St.theme.id === 'night' ? ONE : St.theme.line || St.theme.ink;

    for (let m = 0; m < 12; m++) {
        const at = cal.at(m), peak = m === cal.peak;
        // Keep calendar order: January through December, left to right.
        const slot = m;
        const age = elapsed - m * STEP_MS;
        const {remaining,scale,alpha} = landing(age);
        const move = 1 - remaining, turn = smooth(age / TURN_MS);
        const unit = lit.width * scale / 32;
        const x = at.x + (PAD + (slot + 0.5)*cw - at.x)*move;
        const y = move === 1 ? y0 + ch/2 : at.y + (y0 + 0.5*ch - at.y)*move;
        const from = (peak ? 1.1 : 1) * (1-turn), to = unit*turn;
        ctx.globalAlpha = (1-labels)*((peak ? 1 : 0.45)*(1-turn) + turn*alpha);
        if (move === 1) {
            ctx.drawImage(lit,x-lit.width/2,y-lit.height/2,lit.width,lit.height);
        } else if (turn === 1) {
            bikeIcon(ctx, x-16*unit, y-17*unit, 32*unit, ctx.strokeStyle);
        } else {
            ctx.lineWidth = 1.8*from + 2.6*to*(0.2 + 0.8*smooth((turn-0.75)/0.25));
            ctx.beginPath();
            for (const stroke of cal.strokes[m]) {
                const [sx,sy,a,b] = stroke[0];
                ctx.moveTo(x+sx*from+a*to, y+sy*from+b*to);
                for (let j = 1; j < stroke.length; j++) {
                    const [u,v,c,d] = stroke[j];
                    ctx.lineTo(x+u*from+c*to, y+v*from+d*to);
                }
            }
            ctx.stroke();
        }
    }
    ctx.restore();
}

const yearMasks = new WeakMap();
export function bikeGrid(band, year) {
    const N = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 366 : 365;
    const inner = W - PAD * 2, top = 150, availH = band - top - 60;
    let cols = 12, cw, ch, rows;
    for (; cols < 40; cols++) { cw = inner / cols; ch = cw * 0.8; rows = Math.ceil(N / cols); if (rows * ch <= availH) break; }
    const y0 = top + (availH - rows * ch) / 2, size = cw * 0.78;
    const together = (cols - 1) * STEP_MS + LAND_MS;
    return { N, cols, cw, ch, y0, size, together, duration: together + GROUP_MS };
}
export function yearOfBikes(ctx, band, s) {
    const d = s.daysOut, year = +s.year;
    if (!d) return;
    const { N, cols, cw, ch, y0, size, together, duration } = bikeGrid(band, year);
    const lit = bikeSprite(St.theme.id === 'night' ? ONE : St.theme.line || St.theme.ink, size * density);
    const cal = F.morph?.prev.cal, p = cal ? F.morph.p : 1;
    if (cal) gatherMonths(ctx, cal, p * duration, { cw, ch, y0, lit });
    // Finish the last date (including leap day) before the count starts.
    const gridTime = cal ? p * duration : Infinity;
    let count = 0;
    if (!yearMasks.has(d)) {
        const mask = new Uint16Array(N);
        let rank = 0;
        for (let i = 0; i < N; i++) {
            if (s.days.has(new Date(Date.UTC(year, 0, i + 1)).toISOString().slice(0, 10))) mask[i] = ++rank;
        }
        yearMasks.set(d, mask);
    }
    const mask = yearMasks.get(d);
    const group = smooth((gridTime - together) / GROUP_MS);
    for (let i = cal ? 12 : 0; i < N; i++) {
        const row = Math.floor(i / cols), col = i % cols;
        let offset, k, alpha;
        if (row === 0) {
            const elapsed = gridTime - i * STEP_MS;
            if (elapsed < TURN_MS) break;
            const flight = landing(elapsed);
            offset = 9 * ch * flight.remaining;
            k = flight.scale;
            alpha = flight.alpha;
        } else {
            if (!group) break;
            offset = 0;
            k = 1;
            alpha = 0.22 * group;
        }
        const cx = PAD + (col + 0.5) * cw;
        const cy = y0 + (row + 0.5) * ch + offset;
        // Keep calendar positions, but spend equal time on each ridden day.
        const age = F.t - 300 - (mask[i] - 1) * 5200 / d.n;
        const on = mask[i] && age > 0;
        if (on) count++;
        const gain = on ? 1 - Math.max(0, 1 - age / 90) ** 2 : 0;
        const al = i < d.total ? alpha + 0.78 * gain : alpha * (0.09 / 0.22);
        if (F.bikeLog) F.bikeLog.push({ x: cx, y: cy, a: al, w: lit.width * k, h: lit.height * k });
        if (F.hideBikes) continue;
        ctx.globalAlpha = al;
        const w = Math.ceil(size) * k, h = Math.ceil(size * 0.72) * k;
        ctx.drawImage(lit, cx - w / 2, cy - h / 2, w, h);
    }
    ctx.globalAlpha = 1;
    F.bikesLit = count;
    F.bikeSheet = lit;
}

// The numbers in a line of text, counted up to F.k of their value (years stay put).
