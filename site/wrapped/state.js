// What every part of Wrapped shares: the slide size and colours, and the one
// "frame" being drawn right now.
// @ts-check
/** @typedef {import('./types').Theme} Theme */
export const W = 1080, PAD = 76;
// Keep the existing layout coordinates at every output density.
export const EXPORT_SCALE = 1440 / W;
export const SITE = 'citibike-social.vercel.app';
export const FONT = '"ABC Diatype Rounded", "Avenir Next", "Helvetica Neue", Arial, sans-serif';
export const MONO = '"ABC Diatype Rounded Mono", "SF Mono", Menlo, monospace';   // the small labels
// Colour options, Spotify-style: pick the one that suits you. Black ("night")
// is the default. (Fan-made — no logos.)
/** @type {Theme[]} */
export const THEMES = [
    { id: 'night', name: 'Black', bg: '#131210', ink: '#f4efe6', accent: '#ff8e32' },
    { id: 'blue',  name: 'Blue',  bg: '#1c3fa8', ink: '#ffffff' },
    { id: 'pink',  name: 'Pink',  bg: '#f0189f', ink: '#ffffff' },
    { id: 'orange', name: 'Orange', bg: '#ee5a1c', ink: '#ffffff' },
    { id: 'green', name: 'Green', bg: '#0c7a53', ink: '#ffffff' },
    // "Classic": the big map's own look. Light grey land, pale water, rides in
    // Citi Bike blue, near-black words. (id kept from the cream it replaced.)
    { id: 'cream', name: 'Classic', bg: '#f5f6f8', ink: '#0f1729', line: '#1c40c4', land: '#f5f6f8', water: '#d6e1ec', road: '#dcdfe5' },
];
/** @param {string} hex @param {number | string} a */
export function rgba(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}
/** @param {Theme} t @returns {import('./types').Palette} */
function themed(t) {
    return { bg: t.bg, white: t.ink, soft: rgba(t.ink, 0.8), faint: rgba(t.ink, 0.58),
             line: rgba(t.ink, 0.22), dim: rgba(t.ink, 0.36), track: rgba(t.ink, 0.16),
             clear: rgba(t.bg, 0), mapBg: '#0e0e0e',
             // the key number in a headline: its own colour where the theme has one,
             // otherwise full strength against slightly quieter words
             key: t.accent || t.line || t.ink, word: t.accent || t.line ? t.ink : rgba(t.ink, 0.72) };
}
// The colours in use right now, the slide height (1080 x 1920, or taller on a
// phone so a story fills the screen), and what carries over between slides.
/** @type {{ theme: Theme, H: number, mixOn: boolean, picked: Theme | null, docks: number[] | null, lastCam: import('./types').Cam | null }} */
export const St = { theme: THEMES[0], H: 1920, mixOn: true, picked: null, docks: null, lastCam: null };
export const C = themed(St.theme);
/** @param {Theme} t */
export function use(t) { St.theme = t; Object.assign(C, themed(t)); }
// The frame being drawn: where its slide is in time, and what it is turning from.
export const F = {
    k: 1, raw: 1,               // how far the numbers have counted up (eased, and plain), 0..1
    t: Infinity,                // ms into the slide (a finished slide: forever)
    wordT: Infinity,            // the clock for words that come in late (forever in a video or a photo)
    day: null,                  // the month lit right now, while they play through in turn
    countEnd: null,             // when the big number finishes counting (ms)
    partK: null,                // streets slide: how far each borough's lines have drawn
    mapHook: null, target: null,            // what draws the map, and the canvas to draw on
    morph: null,                // one slide turning into the next: { p, prev, al, to, theme }
    words: null,                // the sheet the words go on while that happens
    bikesLit: null, bikeLog: null, hideBikes: false, bikeSheet: null,
};
