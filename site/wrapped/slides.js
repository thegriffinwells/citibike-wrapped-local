// @ts-nocheck
import { C, F, FONT, MONO, PAD, St, THEMES } from './state.js';
import { BOROUGH_MILES, MONTHS, PLACES, SERVICE_MILES, num, nyDate } from './stats.js';
import { EASE_IN_OUT, EASE_OUT, bikeIcon, fit, frame, smooth, wrap, yearOfBikes } from './draw.js';
import { REVEAL } from './anim.js';

// once with no map to measure its words, then for real.
const FOOT = 150;           // the address at the bottom, and a gap above it
export function bandFor(slide, s, wx) {
    const end = slide.draw(s, wx, null, 0).end;
    return Math.max(520, Math.min(St.H - 420, Math.round(St.H - FOOT - end)));
}

// The pictures. "all": every ride ever in heat colours, framed the way the map
// always was. "grey": the same, every line grey, the backdrop for slides that
// light up just their own rides on top. "city": this year's rides in one
// colour, zoomed out so they sit among the streets not ridden. The ones whose
function countUp(text) {
    if (F.k >= 1 || /\d:\d/.test(text)) return text;
    return text.replace(/\d[\d,]*(?:\.\d+)?/g, m => {
        if (/^(19|20)\d\d$/.test(m)) return m;
        const v = parseFloat(m.replace(/,/g, '')) * F.k, dp = (m.split('.')[1] || '').length;
        return dp ? v.toFixed(dp) : Math.round(v).toLocaleString();
    });
}
function statRow(ctx, items, y, inner) {
    const colW = inner / items.length;
    let lines = 1;
    items.forEach(([value, label, still], i) => {
        ctx.fillStyle = C.white;
        ctx.font = `700 ${fit(ctx, value, colW - 28, 84, 700)}px ${FONT}`;
        const was = F.k;
        if (typeof still === 'number') F.k = still;          // this number has its own clock
        ctx.fillText(still === true ? value : countUp(value), PAD + i * colW, y);
        F.k = was;
        ctx.fillStyle = C.faint;
        ctx.font = `400 ${TYPE.label}px ${MONO}`;
        // mono runs wide: a long label takes two lines
        const ls = wrap(ctx, label, colW - 24).slice(0, 2);
        ls.forEach((l, k) => ctx.fillText(l, PAD + i * colW, y + 44 + k * 30));
        lines = Math.max(lines, ls.length);
    });
    return lines;
}

// One type scale and one set of gaps for every slide. A sheet keeps a cursor
// (the baseline of the last thing drawn) and each kind of text knows its size,
// colour and how much air goes above it:
//   hero 112 bold · lead 40 · body 30 soft · label 24 mono faint · title 46 bold
//   · stats 84 bold over a label
const TYPE = { hero: 112, lead: 40, body: 30, label: 24, title: 46, stat: 84 };
function sheet(ctx, y0, inner) {
    let y = y0;
    const cap = px => px * 0.72;
    const put = (text, px, weight, color, gap, font = FONT, shrink = false, still = true, fitText = text) => {
        ctx.font = `${weight} ${px}px ${font}`;
        if (shrink) { px = fit(ctx, fitText, inner, px, weight); ctx.font = `${weight} ${px}px ${font}`; }
        const lines = shrink ? [text] : wrap(ctx, text, inner), lh = Math.round(px * 1.32);
        y += gap + cap(px);
        ctx.fillStyle = color;
        lines.forEach((l, i) => {
            const text = still ? l : countUp(l);
            if (px !== TYPE.hero || !/\d/.test(text)) return ctx.fillText(text, PAD, y + i * lh);
            // a headline: only its number is in the key colour
            let x = PAD;
            for (const run of text.split(/(\$?\d[\d,.]*%?(?: (?:miles|mile|days|day|rides|ride)\b)?)/)) {
                if (!run) continue;
                ctx.fillStyle = /\d/.test(run) ? C.key : C.word;
                ctx.fillText(run, x, y + i * lh);
                x += ctx.measureText(run).width;
            }
        });
        y += (lines.length - 1) * lh;
    };
    return {
        get y() { return y; }, set y(v) { y = v; },
        hero(t, still, fitText) { put(t, TYPE.hero, 700, C.white, 46, FONT, true, !!still, fitText); },
        lead(t) { put(t, TYPE.lead, 400, C.white, 46); },
        body(t) { put(t, TYPE.body, 400, C.soft, 28); },
        label(t, gap = 60) { put(t, TYPE.label, 400, C.faint, gap, MONO); },
        title(t, gap = 24) { put(t, TYPE.title, 700, C.white, gap, FONT, true); },
        stats(items, gap = 64) {
            y += gap + cap(TYPE.stat);
            const lines = statRow(ctx, items, y, inner);
            y += 44 + (lines - 1) * 30;
        },
        chart(h, draw, gap = 60) { y = draw(y + gap, h); },
    };
}
// "12% more rides than this time last year."
function versus(now, before, what) {
    if (!before) return '';
    const ch = Math.round(100 * (now - before) / before);
    return ch === 0 ? `The same ${what} as this time last year.`
        : `${Math.abs(ch)}% ${ch > 0 ? 'more' : 'fewer'} ${what} than this time last year.`;
}
// "Jan 22" from "2026-01-22".
const shortDay = ymd => ymd ? `${MONTHS[+ymd.slice(5, 7) - 1].slice(0, 3)} ${+ymd.slice(8)}` : '';
// Keep the prefix fixed. Only the destination rolls through the line.
function destination(ctx, L, miles, next) {
    const reached = PLACES.filter(([, distance]) => distance <= miles);
    if (!reached.length) {
        L.lead(`${Math.round(100 * miles / next[1])}% of the way to ${next[0]}.`);
        return;
    }
    const prefix = 'New York to ';
    L.lead(prefix);
    ctx.save();
    ctx.font = `400 ${TYPE.lead}px ${FONT}`;
    const x = PAD + ctx.measureText(prefix).width;
    // Skip tightly clustered stops on very long rides, retaining the last.
    const stops = [];
    const duration = F.countEnd || 3000;
    for (const [name, distance] of reached.slice().reverse()) {
        const at = distance / miles * duration;
        if (!stops.length || stops[0].at - at >= 205) stops.unshift({ name, at });
    }
    const elapsed = F.countEnd == null ? Infinity : F.k * duration + Math.max(0, F.wordT - F.countEnd);
    const index = Math.max(0, stops.findLastIndex(stop => stop.at <= elapsed));
    const progress = !index ? 1 : smooth((elapsed - stops[index].at) / 165);
    const prev = index > 0 ? stops[index-1].name : '';
    const current = stops[index].name;
    ctx.beginPath(); ctx.rect(x - 2, L.y - 42, 630, 54); ctx.clip();
    if (progress < 1) {
        ctx.globalAlpha = 1 - progress;
        ctx.fillText(prev + '.', x, L.y - progress * 46);
    }
    ctx.globalAlpha = progress;
    ctx.fillText(current + '.', x, L.y + (1-progress)*46);
    ctx.restore();
}

// Headlines first, one idea a slide; the summary of the year comes last.
// Each draw(stats, weather, maps, band) returns the slide and where its words end.
export const SLIDES = [
    {
        id: 'distance', label: 'Distance',
        draw(s, wx, imgs, band) {
            const { cv, ctx, y, inner } = frame(imgs && imgs.pics.all ? imgs.pics.all.img : null, band, 'Distance this year');
            const L = sheet(ctx, y, inner);
            L.hero(`${num(s.miles)} miles`);
            // The farthest place those miles reach from New York, in a straight
            // line, and how close the next one was.
            const at = PLACES.filter(p => p[1] <= s.miles).pop(), next = PLACES.find(p => p[1] > s.miles);
            destination(ctx, L, s.miles, next);
            ctx.globalAlpha = F.countEnd == null ? 1 : EASE_OUT((F.wordT - F.countEnd - 180) / 500);
            const bits = [];
            if (at && next) bits.push(`${num(Math.max(1, next[1] - s.miles))} miles short of ${next[0]}.`);
            const v = versus(s.miles, s.prev.miles, 'miles');
            if (v) bits.push(v);
            if (bits.length) L.body(bits.join(' '));
            ctx.globalAlpha = 1;
            const row = [[(s.miles / Math.max(1, s.rides)).toFixed(1), 'average ride']];
            if (s.longest) row.unshift([s.longest.distance_miles.toFixed(1), 'longest ride']);
            row.push([num(s.rides), 'rides this year']);
            L.stats(row);
            return { cv, end: L.y };
        },
    },
    {
        id: 'month', label: 'Biggest month',
        draw(s, wx, imgs, band) {
            if (F.monthIntro === 0) {
                const { cv } = frame(imgs?.pics.all?.img, band, '');
                return { cv, end: band };
            }
            const { cv, ctx, y, inner } = frame(imgs && imgs.pics.all ? imgs.pics.all.img : null, band, '');
            ctx.save();
            ctx.globalAlpha = F.monthIntro ?? 1;
            ctx.fillText(F.day == null ? 'Biggest month' : 'Month by month', PAD, y);
            const L = sheet(ctx, y, inner);
            const mk = s.monthKey, peak = mk ? +mk.slice(5) - 1 : 0;
            // the month on show: each in turn while the slide plays, then the biggest
            const m = F.day ?? peak, rides = s.byMonth[m] || 0, mm = String(m + 1).padStart(2, '0');
            L.hero(mk ? MONTHS[m] : '—', true);
            // rides a day over the month, or over the days of it so far
            const last = s.last ? nyDate.format(s.last) : '';
            const days = last.startsWith(`${s.year}-${mm}`) ? +last.slice(8) : new Date(+s.year, m + 1, 0).getDate();
            const before = s.all.months.get(`${s.prevYear}-${mm}`) || 0;
            L.lead(`${num(rides)} ride${rides === 1 ? '' : 's'}. ${(rides / Math.max(1, days)).toFixed(1)} a day.`);
            L.body(before ? `Last ${MONTHS[m]}: ${num(before)}.` : `No rides last ${MONTHS[m]}.`);
            ctx.restore();
            return { cv, end: L.y };
        },
    },
    {
        id: 'days', label: 'Your year in days',
        draw(s, wx, imgs, band) {
            const d = s.daysOut, f = s.fun || {};
            F.bikesLit = null;
            const { cv, ctx, y, inner } = frame(imgs && imgs.pics.all ? imgs.pics.all.img : null, band, 'Days you rode', (c, h) => yearOfBikes(c, h, s));
            if (!d) return { cv, end: y };
            const L = sheet(ctx, y, inner);
            // the headline counts the bikes as they light up
            const days = F.bikesLit ?? d.n;
            // Keep one type size and baseline throughout the count, even at 99 → 100.
            const headline = n => `${num(n)} ${n === 1 ? 'day' : 'days'} on a bike`;
            const fitText = d.n >= 100 ? '888 days on a bike' : headline(d.n);
            L.hero(headline(days), true, fitText);
            L.lead(`Out of ${num(d.total)}${d.done ? '' : ' so far'}.`);
            // Three columns: the streak and trips, the weather, the clock.
            const top = [[num(d.streak), 'day streak']], bottom = [f.intoManhattan ? [num(f.intoManhattan), 'trips into Manhattan'] : [num(d.total - d.n), 'days off']];
            if (wx) {       // the day's high in New York on the hottest and coldest days you rode; these count up in under a second
                const quick = EASE_OUT(F.raw * 6);
                top.push([`${Math.round(wx.hottest * quick)}°`, `hottest ride, ${shortDay(wx.hotDay)}`, true]);
                bottom.push([`${Math.round(wx.coldest * quick)}°`, `coldest ride, ${shortDay(wx.coldDay)}`, true]);
            }
            const clock = t => t.replace(' ', '\u2009');
            if (f.late) top.push([clock(f.late), 'latest ride']);
            if (f.avgTime) bottom.push([clock(f.avgTime), 'average ride time']);
            while (bottom.length < top.length) bottom.push(['', '']);
            L.stats(top);
            L.stats(bottom, 56);
            return { cv, end: L.y };
        },
    },
    {
        id: 'streets', label: 'Streets',
        draw(s, wx, imgs, band) {
            const a = s.all;
            const { cv, ctx, y, inner } = frame(imgs && imgs.pics.all ? imgs.pics.all.img : null, band, 'Streets you covered');
            const L = sheet(ctx, y, inner);
            const share = m => {
                const pct = 100 * (m || 0) / SERVICE_MILES;
                return pct.toFixed(pct < 10 ? 1 : 0) + '%';
            };
            const mapped = s.list.some(r => r._g);
            if (!mapped) {
                L.hero('No routes available');
                L.lead('Your ride totals still include trips without a route.');
                return { cv, end: L.y };
            }
            // how much of each borough's streets that is
            const pct = b => { const p = 100 * (s.boro[b] || 0) / BOROUGH_MILES[b]; return `${p < 10 ? p.toFixed(1) : Math.round(p)}%`; };
            const boros = [['manhattan', 'of Manhattan'], ['brooklyn', 'of Brooklyn'], ['queens', 'of Queens'], ['bronx', 'of the Bronx']]
                .filter(([b]) => (s.boro[b] || 0) / BOROUGH_MILES[b] >= 0.005)
                .sort((x, y) => (s.boro[y[0]] || 0) - (s.boro[x[0]] || 0)).slice(0, 3).map(([b, label]) => F.partK ? [pct(b), label, F.partK[b] ?? F.k] : [pct(b), label]);
            if (boros.length) L.stats(boros, 56);
            // Boroughs lead, with the whole-city figure as context underneath.
            L.hero(`${share(s.distinct)} of bikeable streets`);
            L.lead(`${share(a.distinct)} all time.`);
            const road = s.cmp?.roads?.[0];
            if (road) {
                L.label('Top road', 52);
                L.title(road.name);
                const n = Math.round(road.rides * F.k);
                L.body(`Ridden ${num(n)} ${n === 1 ? 'time' : 'times'}.`);
            }
            return { cv, end: L.y };
        },
    },
    {
        id: 'stations', label: 'Stations and bike',
        draw(s, wx, imgs, band) {
            // Your three most-used stations, then the bike you kept getting.
            const rows = s.topStations.slice(0, 3), a = s.all;
            const { cv, ctx, y, inner } = frame(imgs && imgs.pics.all ? imgs.pics.all.img : null, band, 'Most-used stations');
            const L = sheet(ctx, y, inner);
            const max = Math.max(1, ...rows.map(r => r[1])), NUM = 62;
            // The map shows ten dots first; the top three are named once it
            // picks them out, then the bike, then the day.
            const at = (ms, dur = 600) => EASE_OUT((F.wordT - ms) / dur);
            // All ten are named as their dots land. Then four to ten fall away
            // and the top three move apart, grow, and get their bars.
            const y0 = L.y, listY = i => y0 + 62 + i * 50, lerp = (a, b, k) => a + (b - a) * k;
            s.topStations.slice(3, 10).forEach(([station, n], j) => {
                const i = j + 3, inn = at(250 + i * 130, 400), out = at(REVEAL - 300 + (9 - i) * 30, 260), g = inn * (1 - out);
                if (g <= 0) return;
                const by = listY(i) + (1 - inn) * 10 + out * 28, count = `${num(n)} rides`;
                ctx.globalAlpha = g;
                ctx.font = `400 ${TYPE.label}px ${MONO}`;
                const cw = ctx.measureText(count).width;
                ctx.fillStyle = C.faint; ctx.fillText(String(i + 1), PAD, by);
                ctx.fillStyle = C.soft; ctx.fillText(count, PAD + inner - cw, by);
                ctx.fillStyle = C.white; ctx.font = `500 ${fit(ctx, station, inner - NUM - cw - 28, 32, 500)}px ${FONT}`;
                ctx.fillText(station, PAD + NUM, by);
            });
            rows.forEach(([station, n], i) => {
                // number · name · count on one baseline, the bar under the name
                L.y += (i ? 44 : 52) + TYPE.title * 0.72;
                const fy = L.y, tx = PAD + NUM, tw = inner - NUM, count = `${num(n)} rides`;
                const inn = at(250 + i * 130, 400), k = EASE_IN_OUT((F.wordT - (REVEAL - 100 + i * 60)) / 650);
                const by = lerp(listY(i), fy, k) + (1 - inn) * 10;
                ctx.font = `400 ${TYPE.label}px ${MONO}`;
                const cw = ctx.measureText(count).width;
                ctx.globalAlpha = inn; ctx.fillStyle = C.soft;
                ctx.fillText(count, PAD + inner - cw, by);
                const p0 = fit(ctx, station, tw - cw - 28, 32, 500), p1 = fit(ctx, station, tw - cw - 28, TYPE.title, 700);
                const px = lerp(p0, p1, k), rank = lerp(TYPE.label, TYPE.title, k);
                if (k < 1) {            // as it was in the list
                    ctx.globalAlpha = inn * (1 - k);
                    ctx.fillStyle = C.faint; ctx.font = `400 ${rank}px ${MONO}`; ctx.fillText(String(i + 1), PAD, by);
                    ctx.fillStyle = C.white; ctx.font = `500 ${px}px ${FONT}`; ctx.fillText(station, tx, by);
                }
                if (k > 0) {            // as one of the three
                    ctx.globalAlpha = inn * k;
                    ctx.fillStyle = C.faint; ctx.font = `700 ${rank}px ${FONT}`; ctx.fillText(String(i + 1), PAD, by);
                    ctx.fillStyle = C.white; ctx.font = `700 ${px}px ${FONT}`; ctx.fillText(station, tx, by);
                }
                const g = at(REVEAL + 350 + i * 120, 700);
                if (g > 0) {
                    ctx.globalAlpha = Math.min(1, g * 2.5);
                    ctx.fillStyle = C.track;
                    ctx.beginPath(); ctx.roundRect(tx, by + 24, tw, 12, 6); ctx.fill();
                    ctx.fillStyle = C.white;
                    ctx.beginPath(); ctx.roundRect(tx, by + 24, Math.max(12, tw * n / max) * g, 12, 6); ctx.fill();
                }
                ctx.globalAlpha = 1;
                L.y = fy + 36;
            });
            if (a.bike && a.bikeRides > 1) {
                const BIKE = REVEAL + 1500;
                ctx.globalAlpha = at(BIKE, 400);
                L.label('Most-ridden bike', 68);
                L.title(`${a.bike}, ${a.bikeRides} times`);      // drawn still: a bike number must never count up
                // one little bike per ride on it, popping in one after another
                const n = Math.min(a.bikeRides, 10), size = 64, top = L.y + 36;
                for (let i = 0; i < n; i++) {
                    const g = at(BIKE + 250 + i * 70, 400);
                    if (g <= 0) continue;
                    ctx.globalAlpha = Math.min(1, g * 1.5);
                    bikeIcon(ctx, PAD + i * 84 - 4, top - 14 + (1 - g) * 14, size);
                }
                ctx.globalAlpha = 1;
                L.y = top + 40;
            }
            // Reserve the taller of the animated list and its final layout.
            if (s.topStations.length > 3) L.y = Math.max(L.y, listY(Math.min(9, s.topStations.length - 1)) + 38);
            return { cv, end: L.y };
        },
    },
    {
        id: 'summary', label: 'The year',
        draw(s, wx, imgs, band) {
            const note = versus(s.rides, s.prev.rides, 'rides');
            const { cv, ctx, y, inner } = frame(imgs && imgs.pics.all ? imgs.pics.all.img : null, band, `Your ${s.year} Citi Bike Wrapped`);
            const L = sheet(ctx, y, inner);
            L.stats([[num(s.rides), 'rides'], [num(s.miles), 'miles'], [num(s.hours), 'hours']], 56);
            const d = s.daysOut, row = [];
            if (d) row.push([num(d.n), 'days ridden']);
            if (s.spentCents != null) row.push(['$' + num(s.spentCents / 100), 'spent']);
            if (d) row.push([num(d.streak), 'day streak']);
            if (row.length) L.stats(row, 56);
            if (note) { L.y += 20; L.body(note); }
            return { cv, end: L.y };
        },
    },
];


// "Mix": every slide its own colour, the way the story plays. Picking one
// colour at the end redraws them all in it.
const MIX = { distance: 'night', month: 'blue', days: 'pink', stations: 'cream', streets: 'green', summary: 'night' };       // black bookends; orange is there to pick
export const slideTheme = i => St.mixOn || !St.picked ? THEMES.find(t => t.id === MIX[SLIDES[i].id]) || THEMES[0] : St.picked;
// Which map pictures each slide needs (none for the year of bikes).
export const NEED = { distance: ['flat'], summary: ['all'], month: ['grey'], stations: ['grey'], streets: ['city'], days: [] };
export function needs() {
    const m = new Map();
    SLIDES.forEach((sl, i) => {
        const t = slideTheme(i);
        if (!m.has(t)) m.set(t, new Set());
        for (const k of NEED[sl.id] || ['all']) m.get(t).add(k);
    });
    return [...m].map(([t, set]) => [t, [...set]]).filter(x => x[1].length);
}
