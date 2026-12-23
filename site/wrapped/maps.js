// Route-only canvas renderer. No network tiles.
import { EXPORT_SCALE, St, rgba } from './state.js';
import { buildStats } from './stats.js';

/** @typedef {import('./types').Routed} Routed @typedef {import('./types').Theme} Theme @typedef {import('./types').Pt} Pt */
/** @typedef {'all' | 'flat' | 'grey' | 'city'} MapKey */
/**
 * What one picture shows and how it is framed. grey: every line grey (a backdrop).
 * one: every line the same colour, lw wide. simple: no names or streets. bare: also
 * keep a picture of the map with no rides on it, for lines that draw themselves on.
 * @typedef {{ rides: Routed[], w: number, h: number, homeW?: number, bounds: [Pt, Pt], padding: object,
 *   bare?: boolean, grey?: boolean, one?: boolean, simple?: boolean, lw?: number }} Variant
 * @typedef {{ sc: number, ox: number, oy: number, z: number }} View  mercator -> picture pixels
 * @typedef {{ img: HTMLCanvasElement, bare: HTMLCanvasElement | null, view: View, v: Variant }} Pic
 * @typedef {{ vs: Partial<Record<MapKey, Variant>>, pics: Partial<Record<MapKey, Pic>>, tried: Set<MapKey>, rides: number, H: number }} Shots
 */
export const ONE = '#ff8e32';          // the one colour for lines that stand out, on black
export const mercX = (/** @type {number} */ lng) => (lng + 180) / 360;
export const mercY = (/** @type {number} */ lat) => (1 - Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) / Math.PI) / 2;
const q = (/** @type {number[]} */ a, /** @type {number} */ p) => a[Math.min(a.length - 1, Math.floor(p * a.length))];

/** Where the rides are: all of a handful, else the middle 94% so one far-flung trip doesn't shrink the rest. @param {Routed[]} list @returns {[Pt, Pt]} */
function boundsOf(list) {
    const few = list.length < 40;
    const pts = few ? list.flatMap(r => r._g.coords) : list.map(r => r._g.coords[r._g.n >> 1]);
    const lng = pts.map(c => c[0]).sort((a, b) => a - b), lat = pts.map(c => c[1]).sort((a, b) => a - b);
    return few ? [[lng[0], lat[0]], [lng[lng.length - 1], lat[lat.length - 1]]] : [[q(lng, 0.03), q(lat, 0.03)], [q(lng, 0.97), q(lat, 0.97)]];
}

// "all" and "grey" show all years. "flat" fits this year's rides in one
// colour, while "city" shows the same year in a fixed citywide frame.
/** @type {[Pt, Pt]} */
const CITY = [[-74.06, 40.60], [-73.82, 40.84]];
/** @param {import('./types').Stats} s @returns {Partial<Record<MapKey, Variant>>} */
export function variants(s) {
    // All six themes use identical route bounds for one stats revision.
    const cached = byStats.get(s);
    if (cached) return cached;
    const result = computeVariants(s);
    byStats.set(s, result);
    return result;
}

/** @type {WeakMap<import('./types').Stats, Partial<Record<MapKey, Variant>>>} */
const byStats = new WeakMap();
/** @param {import('./types').Stats} s @returns {Partial<Record<MapKey, Variant>>} */
function computeVariants(s) {
    // coldest first, so the streets ridden most are drawn on top, as on the main map
    const all = /** @type {Routed[]} */ (RM.rides.filter(r => r._g)).sort((x, y) => (x._t || 0) - (y._t || 0));
    if (!all.length) return {};
    // Drawn 760 wide at the zoom a 540-wide picture would have, and tall, so the
    // camera has room to pan between slides without zooming.
    /** @type {Variant} */
    const base = { rides: all, w: 760, h: 860, homeW: 540, bounds: boundsOf(all), padding: { top: 166, bottom: 166, left: 156, right: 156 }, bare: true };
    const year = /** @type {Routed[]} */ (s.list.filter(r => r._g));
    // Fit route extents instead of midpoints. Ignore only isolated outliers
    // in large histories and reserve space for the story controls and footer.
    const opening = year.length ? year : all;
    const edge = (/** @type {'x0'|'x1'|'y0'|'y1'} */ key, /** @type {boolean} */ high) => {
        const a = opening.map(r => r._g[key]).sort((x,y) => x-y);
        const trim = Math.floor(a.length / 100);
        return a[high ? a.length - 1 - trim : trim];
    };
    const lat = (/** @type {number} */ y) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI;
    /** @type {[Pt, Pt]} */
    const bounds = [[edge('x0', false)*360-180, lat(edge('y1', true))],
                    [edge('x1', true)*360-180, lat(edge('y0', false))]];
    return {
        all: base, grey: { ...base, grey: true, bare: false }, flat: { ...base, rides: opening, bounds, one: true, lw: 1.5,
            padding: { top: 202, bottom: 202, left: 158, right: 158 } },
        ...(year.length ? { city: { rides: year, one: true, simple: true, lw: 1.3, bare: true, w: 540, h: 860, bounds: CITY, padding: { top: 60, bottom: 60, left: 10, right: 10 } } } : {}),
    };
}

// The slides' own heat ramp for the black theme (ember to warm yellow).
const EMBER = [[0, 247, 55, 7], [0.35, 255, 82, 0], [0.65, 255, 136, 5], [1, 255, 218, 62]];
/** @param {string} rgb @param {number} heat */
export const emberStroke = (rgb, heat) => `rgba(${rgb},${(0.59 + 0.18 * heat).toFixed(3)})`;
/** @param {{ _t?: number }} r */
export function ember(r) {
    const t = Math.min(1, Math.max(0, (r._t || 0) * (r._t || 0)));
    let i = 1;
    while (i < EMBER.length - 1 && EMBER[i][0] < t) i++;
    const a = EMBER[i - 1], b = EMBER[i], k = (t - a[0]) / (b[0] - a[0] || 1);
    return [1, 2, 3].map(j => Math.round(a[j] + (b[j] - a[j]) * k)).join(',');
}

// Mix two hex colours (t = share of b).
/** @param {string} a @param {string} b @param {number} t */
export function mix(a, b, t) {
    const x = parseInt(a.slice(1), 16), y = parseInt(b.slice(1), 16);
    const ch = (/** @type {number} */ sh) => Math.round(((x >> sh) & 255) * (1 - t) + ((y >> sh) & 255) * t);
    return '#' + [16, 8, 0].map(sh => ch(sh).toString(16).padStart(2, '0')).join('');
}

export /** @type {Map<string, Shots>} */
const mapShots = new Map();     // by theme id
/** This theme's pictures, if they were made for the rides and slide height in use now. @param {Theme} t */
export const shots = t => { const h = mapShots.get(t.id); return h && h.rides === RM.revision && h.H === St.H ? h : null; };
/** @param {Theme} t @param {MapKey[]} keys */
export const has = (t, keys) => { const h = shots(t); return !!h && keys.every(k => h.pics[k] || h.tried.has(k)); };
/** Forget every theme's pictures but these. @param {Set<string>} keep */
export const keepOnly = keep => { for (const id of [...mapShots.keys()]) if (!keep.has(id)) mapShots.delete(id); };

// Fit Web Mercator bounds and project only the lines supplied in the file.
function picture(v, theme) {
    const [[west, south], [east, north]] = v.bounds;
    const left = mercX(west), right = mercX(east), top = mercY(north), bottom = mercY(south);
    const p = v.padding;
    const sc = Math.min(512 * 2 ** 15, (v.w-p.left-p.right)/(right-left),
        (v.h-p.top-p.bottom)/(bottom-top));
    const ox = (v.w+p.left-p.right-(left+right)*sc)/2;
    const oy = (v.h+p.top-p.bottom-(top+bottom)*sc)/2;
    const view = { sc, ox, oy, z: Math.log2(sc/512) };
    function layer() {
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(v.w*2*EXPORT_SCALE);
        canvas.height = Math.round(v.h*2*EXPORT_SCALE);
        const ctx = canvas.getContext('2d');
        ctx.scale(canvas.width/v.w, canvas.height/v.h);
        ctx.fillStyle = theme.bg;
        ctx.fillRect(0, 0, v.w, v.h);
        return canvas;
    }
    const img = layer(), ctx = img.getContext('2d');
    ctx.lineJoin = ctx.lineCap = 'round';
    for (const r of v.rides) {
        const heat = r._t, line = theme.line || theme.ink;
        ctx.lineWidth = v.one ? v.lw : 0.9 + 2.3 * heat ** 4;
        ctx.strokeStyle = v.grey ? mix(theme.bg, line, 0.24)
            : theme.id === 'night' ? (v.one ? ONE : emberStroke(ember(r), heat))
            : v.one ? line : rgba(line, 0.45 + heat*0.55);
        ctx.beginPath();
        const {xy} = r._g;
        for (let i=0; i<xy.length; i+=2) ctx.lineTo(xy[i]*sc+ox, xy[i+1]*sc+oy);
        ctx.stroke();
    }
    return {img, bare: v.bare ? layer() : null, view, v};
}

export async function captureMap(theme, keys = ['all', 'flat', 'grey', 'city']) {
    const shot = shots(theme) || {vs: variants(buildStats()), pics: {}, tried: new Set(), rides: RM.revision, H: St.H};
    for (const key of keys) {
        if (shot.vs[key] && !shot.pics[key]) shot.pics[key] = picture(shot.vs[key], theme);
        shot.tried.add(key);
    }
    mapShots.set(theme.id, shot);
}
