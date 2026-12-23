// Shared map primitives. Canonical source: citibike/web/ride-map.js.
// Each application supplies its own scoring policy, palette and MapLibre layers.
'use strict';
globalThis.RideMap = function createRideMap(CFG, NYC_BOUNDS) {
const clamp01 = value => Math.max(0, Math.min(1, value));
const mercX = lng => (lng + 180) / 360;
const mercY = lat => (1 - Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) / Math.PI) / 2;

function decodePolyline(s) {
    const out = [];
    let i = 0, lat = 0, lng = 0;
    const n = s.length;
    while (i < n) {
        for (let axis = 0; axis < 2; axis++) {
            let shift = 0, result = 0, b;
            do {
                if (i >= n) return null;
                b = s.charCodeAt(i++) - 63;
                if (b < 0 || b > 63 || shift >= 30) return null;
                result |= (b & 31) << shift;
                shift += 5;
            } while (b >= 32);
            const d = (result & 1) ? ~(result >> 1) : (result >> 1);
            if (axis === 0) lat += d; else lng += d;
        }
        out.push(lng / 1e5, lat / 1e5);
    }
    return out;
}

// r._g: null when the ride has no drawable route, else
// { n, coords [[lng,lat]…], xy (world-space, flat), cum (0…1 along the path),
//   x0,y0,x1,y1 (world bbox), midX, cells (density-grid keys) }
function geom(r) {
    if (r._g !== undefined) return r._g;
    r._g = null;
    const s = r.polyline;
    if (!s || s.length < CFG.MIN_POLYLINE_LEN) return null;
    const ll = decodePolyline(s);
    if (!ll || ll.length < 4) return null;
    const n = ll.length / 2;

    const coords = new Array(n);
    const xy = new Float64Array(n * 2);
    const cum = new Float32Array(n);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, total = 0;
    for (let i = 0; i < n; i++) {
        const lng = ll[i * 2], lat = ll[i * 2 + 1];
        if (lat < NYC_BOUNDS[0][1] || lat > NYC_BOUNDS[1][1] ||
            lng < NYC_BOUNDS[0][0] || lng > NYC_BOUNDS[1][0]) return null;
        if (i) {
            const dl = Math.hypot(lng - ll[i * 2 - 2], lat - ll[i * 2 - 1]);
            if (dl > CFG.MAX_SEG_JUMP) return null;
            total += dl;
        }
        cum[i] = total;
        coords[i] = [lng, lat];
        const x = mercX(lng), y = mercY(lat);
        xy[i * 2] = x; xy[i * 2 + 1] = y;
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    if (!total) return null;
    for (let i = 0; i < n; i++) cum[i] /= total;

    // Density-grid cells the path touches, interpolated so long segments
    // don't skip cells.
    const CELL = CFG.GRID_CELL, seen = new Set();
    for (let i = 0; i < n - 1; i++) {
        const lng1 = ll[i * 2], lat1 = ll[i * 2 + 1], lng2 = ll[i * 2 + 2], lat2 = ll[i * 2 + 3];
        const steps = Math.max(1, Math.ceil(Math.hypot(lat2 - lat1, lng2 - lng1) / (CELL * 0.5)));
        for (let k = 0; k <= steps; k++) {
            const f = k / steps;
            seen.add((Math.floor((lat1 + f * (lat2 - lat1)) / CELL) + 90000) * 400000 +
                     (Math.floor((lng1 + f * (lng2 - lng1)) / CELL) + 180000));
        }
    }
    r._g = { n, coords, xy, cum, x0, y0, x1, y1, midX: xy[(n >> 1) * 2], cells: Float64Array.from(seen) };
    return r._g;
}

// Stroke the stretch of a route between path fractions f0…f1 in screen space.
// Returns the end points so callers can hang a gradient on them.
const seg = { ax: 0, ay: 0, bx: 0, by: 0 };
function pathSection(ctx, g, f0, f1, ox, oy, scale) {
    const { xy, cum, n } = g;
    let lo = 0, hi = n - 1;
    while (lo < hi - 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= f0) lo = mid; else hi = mid; }
    let i = lo;
    const d0 = cum[i + 1] - cum[i];
    const u0 = d0 > 0 ? (f0 - cum[i]) / d0 : 0;
    seg.ax = (xy[i * 2] + (xy[i * 2 + 2] - xy[i * 2]) * u0) * scale + ox;
    seg.ay = (xy[i * 2 + 1] + (xy[i * 2 + 3] - xy[i * 2 + 1]) * u0) * scale + oy;
    ctx.beginPath();
    ctx.moveTo(seg.ax, seg.ay);
    i++;
    while (i < n - 1 && cum[i] < f1) {
        ctx.lineTo(xy[i * 2] * scale + ox, xy[i * 2 + 1] * scale + oy);
        i++;
    }
    const d1 = cum[i] - cum[i - 1];
    const u1 = d1 > 0 ? clamp01((f1 - cum[i - 1]) / d1) : 1;
    seg.bx = (xy[i * 2 - 2] + (xy[i * 2] - xy[i * 2 - 2]) * u1) * scale + ox;
    seg.by = (xy[i * 2 - 1] + (xy[i * 2 + 1] - xy[i * 2 - 1]) * u1) * scale + oy;
    ctx.lineTo(seg.bx, seg.by);
}

function rank(list, eligible) {
    // Rank, not raw score: ride counts are so heavy-tailed (a commute is 100× a
    // one-off) that any fixed curve leaves the map all-thin or all-thick.
    // Ranking spreads rides evenly, so "bold and yellow" always means the top
    // slice of whatever is on screen — including inside a single year.
    const ranked = list.filter(r => r._g && eligible(r)).sort((a, b) => a._score - b._score);
    const last = Math.max(1, ranked.length - 1);
    for (const r of list) r._t = 0;
    for (let i = 0; i < ranked.length; i++) {
        // ties share the rank of their first member
        ranked[i]._t = (i && ranked[i]._score === ranked[i - 1]._score) ? ranked[i - 1]._t : i / last;
    }
}

return { mercX, mercY, geom, rank, pathSection, seg };
};
