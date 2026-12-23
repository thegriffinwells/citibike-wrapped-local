// @ts-nocheck
import { FONT, MONO, St, SITE, THEMES, W, use } from './state.js';
import { MONTHS, SERVICE_MILES, buildStats, num, weather } from './stats.js';
import { captureMap, has, keepOnly, shots } from './maps.js';
import { SLIDES, bandFor, needs, slideTheme } from './slides.js';
import { exportFrame } from './draw.js';
import { REDUCED, SLIDE_MS, makeAnim } from './anim.js';

function slideHeight() {
    const vv = window.visualViewport, w = vv ? vv.width : window.innerWidth, h = vv ? vv.height : window.innerHeight;
    // A phone: the screen's own shape, so the story fills it edge to edge.
    return w <= 600 ? Math.max(1600, Math.min(2600, Math.round(W * h / w))) : 1920;
}
// browser can make one (Safari, recent Chrome), WebM otherwise.
const VIDEO_TYPES = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
const videoType = (() => {
    try {
        if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) return '';
        return VIDEO_TYPES.find(t => MediaRecorder.isTypeSupported(t)) || '';
    } catch { return ''; }
})();

// One canvas plays the current slide, on top of its picture.
const Live = {
    cv: null, raf: 0, anim: null, i: -1, last: null, lead: 0,
    canvas() {
        if (!this.cv) { this.cv = document.createElement('canvas'); this.cv.className = 'wrapped-live'; }
        if (this.cv.width !== W || this.cv.height !== St.H) { this.cv.width = W; this.cv.height = St.H; }
        return this.cv;
    },
    play(i, opts = {}) {
        this.stop();
        const slot = document.getElementById('wrapped-strip').children[i];
        if (!slot || !lastPaint || REDUCED) return false;
        const { stats, wx } = lastPaint, slide = SLIDES[i], was = St.theme;
        let anim;
        use(slideTheme(i));
        try { anim = makeAnim(slide, stats, wx, shots(St.theme), bandFor(slide, stats, wx)); } catch { anim = null; }
        use(was);
        if (!anim) return false;
        const cv = this.canvas(), counting = true;
        anim.arrive(St.lastCam, false);
        // In the story, going forward, the last slide turns into this one first.
        const last = this.last;
        let lead = 0;
        if (opts.bridge && last && last.i === i - 1 && anim.bridge && last.anim.out) {
            try { lead = anim.bridge(last.anim.out()) || 0; } catch { lead = 0; }
        }
        this.last = { i, anim }; this.lead = lead;
        anim.compose(cv, 0, counting, lead ? 0 : null);
        slot.appendChild(cv);
        this.anim = anim; this.i = i;
        const t0 = performance.now() + lead;
        const step = now => {
            this.raf = 0;
            const t = now - t0;
            if (t < 0) { anim.compose(cv, 0, counting, 1 + t / lead); this.raf = requestAnimationFrame(step); return; }
            anim.compose(cv, Math.min(t, anim.len), counting);
            if (t < anim.len) this.raf = requestAnimationFrame(step);
            else this.end();
        };
        this.raf = requestAnimationFrame(step);
        return true;
    },
    end() {
        if (this.cv && this.cv.parentNode) this.cv.remove();
        this.anim = null; this.i = -1;
    },
    stop() {
        cancelAnimationFrame(this.raf); this.raf = 0;
        if (this.cv && this.cv.parentNode) this.cv.remove();
        this.anim = null; this.i = -1;
    },
};

// Videos are made in the background, on a canvas of their own off screen: the
// slide on the share screen is recorded as soon as it is showing, so by the
// time Video is St.picked it is usually ready.
const Bg = {
    cv: null, raf: 0, rec: null, i: -1,
    want(i) {
        if (format !== 'video' || !videoType || !lastPaint || videos[i] || this.i === i || Story.on || Story.armed) return;
        this.stop();
        const { stats, wx } = lastPaint, slide = SLIDES[i], was = St.theme;
        let anim;
        use(slideTheme(i));
        try { anim = makeAnim(slide, stats, wx, shots(St.theme), bandFor(slide, stats, wx)); } catch { anim = null; }
        use(was);
        if (!anim) return;
        if (!this.cv) {
            this.cv = document.createElement('canvas');
            this.cv.style.cssText = 'position:fixed;left:-9999px;top:0;width:2px;height:2px;pointer-events:none';
            document.body.appendChild(this.cv);
        }
        const cv = this.cv;
        const cam = St.lastCam;
        anim.arrive(null, true); St.lastCam = cam;          // its own camera; the slide on screen keeps its
        exportFrame(() => anim.compose(cv, 0, true));
        try {
            const stream = cv.captureStream(30);
            const rec = new MediaRecorder(stream, { mimeType: videoType, videoBitsPerSecond: 18e6 });
            const chunks = [], gen = paintGen;
            rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
            rec.onstop = () => {
                stream.getTracks().forEach(tr => tr.stop());
                if (this.rec === rec) { this.rec = null; this.i = -1; }
                if (!rec.cancelled && gen === paintGen && chunks.length) {
                    videos[i] = new Blob(chunks, { type: (rec.mimeType || videoType).split(';')[0] });
                }
                actions();
            };
            rec.start(250);
            this.rec = rec; this.i = i;
            const t0 = performance.now();
            const step = now => {
                this.raf = 0;
                if (this.rec !== rec) return;
                const t = now - t0;
                exportFrame(() => anim.compose(cv, Math.min(t, anim.len), true));
                if (t < anim.len) this.raf = requestAnimationFrame(step);
                else setTimeout(() => { try { rec.stop(); } catch { /* done */ } }, 150);    // let the last frame land
            };
            this.raf = requestAnimationFrame(step);
        } catch { this.rec = null; this.i = -1; }
        actions();
    },
    stop() {
        cancelAnimationFrame(this.raf); this.raf = 0;
        const rec = this.rec;
        this.rec = null; this.i = -1;
        if (rec) { rec.cancelled = true; try { rec.stop(); } catch { /* done */ } }
    },
};

// ═══════════════ Viewer ═══════════════
const blobs = [];
let videos = [], current = 0, building = 0, lastPaint = null, paintGen = 0;
let changingColour = false;
function colourBusy(busy) {
    changingColour = busy;
    const buttons = document.querySelectorAll('#wrapped-themes button');
    for (const b of buttons) {
        if (busy && b.getAttribute('aria-pressed') === 'true') b.setAttribute('aria-busy', 'true');
        else b.removeAttribute('aria-busy');
    }
}
let format = 'photo';           // what Share and Save hand over: 'photo' or 'video'

function paint(stats, wx) {
    const strip = document.getElementById('wrapped-strip');
    lastPaint = { stats, wx };
    const gen = ++paintGen;
    let left = SLIDES.length;
    videos = []; Bg.stop();
    const was = St.theme;
    SLIDES.forEach((slide, i) => {
        use(slideTheme(i));
        const imgs = shots(St.theme), band = bandFor(slide, stats, wx);
        let anim = null;
        try { anim = makeAnim(slide, stats, wx, imgs, band); } catch { anim = null; }
        const cv = exportFrame(() => anim ? anim.still() : slide.draw(stats, wx, imgs, band).cv);
        cv.toBlob(async b => {
            if (gen !== paintGen) return;
            blobs[i] = b;
            const el = strip.children[i] && strip.children[i].querySelector('img');
            if (el && b) {
                const old = el.src;
                el.src = URL.createObjectURL(b);
                if (old.startsWith('blob:')) URL.revokeObjectURL(old);
                if (changingColour) await el.decode().catch(() => {});
            }
            if (--left === 0 && gen === paintGen && changingColour) {
                colourBusy(false);
                actions();
            }
        }, 'image/jpeg', 0.92);
        cv.width = cv.height = 0; // toBlob has taken its snapshot. Release the full-size backing store.
    });
    use(was);
    actions();
    if (!Story.on && !Story.armed) Bg.want(current);
}

// Play the slide on screen (recording it too when video is the format and
// there's no video of it yet).
function playCurrent() {
    if (Story.armed) return;
    Live.play(current);
    Bg.want(current);
    actions();
}

// One button: Download. While a video is still being made it says so.
function actions() {
    const sh = document.getElementById('wrapped-share');
    if (!sh) return;
    const making = format === 'video' && !videos[current];
    if (making) { sh.innerHTML = `<span class="btn-busy">Making video…</span>`; Bg.want(current); }
    else sh.textContent = 'Download';
    sh.disabled = making || changingColour;
    document.querySelectorAll('#wrapped-format button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.f === format)));
}

const BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';

// Draw the map picture ahead of time, once the rides are in, so the slides are
// ready the moment they are asked for.
function prewarm() {
    if (!RM.rides.length) return;
    const go = async () => { for (const [t, keys] of needs()) await captureMap(t, keys).catch(() => null); };
    (window.requestIdleCallback || (f => setTimeout(f, 800)))(go);
}

async function open(opts) {
    const asStory = !!(opts && opts.story === true);
    const box = document.getElementById('wrapped');
    const strip = document.getElementById('wrapped-strip');
    const dots = document.getElementById('wrapped-dots');
    box.hidden = false;
    if (!RM.rides.length) { document.getElementById('wrapped-status').textContent = 'Your rides are still loading.'; return; }
    document.getElementById('wrapped-status').textContent = '';
    if (!strip.children.length) {
        // A blank pixel until each slide is drawn, so no empty-image marker shows.
        strip.innerHTML = SLIDES.map((s, i) => `<div class="wrapped-slide" data-i="${i}"><img alt="${s.label}" src="${BLANK}"></div>`).join('');
        const fmt = document.getElementById('wrapped-format');
        if (fmt && !videoType) fmt.hidden = true;
        dots.innerHTML = SLIDES.map((s, i) => `<button aria-label="${s.label}" data-i="${i}"></button>`).join('');
        document.getElementById('wrapped-themes').innerHTML =
            THEMES.map(t => `<button data-theme="${t.id}" aria-label="${t.name}" title="${t.name}" style="background:${t.bg};color:${t.ink}"></button>`).join('');
    }
    repaint = null;
    setTheme('mix');                    // every opening starts with a colour per slide
    const name = document.body.dataset.riderName || '';
    St.H = slideHeight();
    box.style.setProperty('--slide-ar', `${W} / ${St.H}`);
    Story.stop();
    St.lastCam = null; Live.last = null;
    box.classList.toggle('is-story', asStory);
    if (asStory) Story.arm(name);
    setCurrent(0); requestAnimationFrame(() => goTo(0));
    const token = ++building;
    try { await Promise.all([document.fonts.load(`700 60px ${FONT}`), document.fonts.load(`400 24px ${MONO}`)]); } catch { /* fallback face */ }
    const complete = window.prepareWrappedRoutes ? await window.prepareWrappedRoutes(() => token === building) : true;
    if (token !== building) return;
    const stats = lastStats = buildStats();
    if (asStory) {
        progress.maps = needs().flatMap(([theme, keys]) => keys.map(key => [theme, key]));
        document.getElementById('wrapped-cover-years').textContent = stats.year;
        document.getElementById('wrapped-cover-sub').textContent = `${num(stats.rides)} rides`;
    }
    // Paint once the map picture for this colour is ready (about half a second),
    // so the map never shows one framing and then jumps to another. If the map
    // can't be rendered at all, fall back to drawing the routes alone.
    const status = document.getElementById('wrapped-status');
    const ok = () => needs().every(([t, keys]) => has(t, keys));
    let wx = weather(stats), painted = false;
    const refresh = (fromMap = false) => {
        if (token !== building || (changingColour && !fromMap)) return;
        if (!ok() && painted && !changingColour) return;       // mid colour change: wait for that colour's maps
        paint(stats, wx);
        const first = !painted;
        painted = true;
        status.textContent = '';
        if (first && asStory) Story.ready(complete);
        if (first && !asStory || replay) { replay = false; playCurrent(); }
    };
    let asked = 0;
    const withMap = async () => {
        const mine = ++asked;
        if (!ok()) {
            if (window.innerWidth <= 600) {     // a phone only keeps the colours on screen
                keepOnly(new Set(needs().map(x => x[0].id)));
            }
            for (const [t, keys] of needs()) await captureMap(t, keys);
        }
        if (token !== building || mine !== asked) return;
        refresh(true);
    };
    // Changing colour keeps the current slides on screen until the new colour's
    // maps are ready, then swaps them in one go.
    repaint = withMap;
    await withMap();

}

// ═══════════════ Story mode ═══════════════
// The first time someone's whole history has landed, the slides play through
// like a story. It opens on a title card ("…'s Citi Bike Wrapped"); a tap, or a
// few seconds, starts it. Then one slide at a time with a progress bar per
// slide across the top: tap the right side to skip ahead, the left to go back,
// hold to pause. After the last one the colour picker and share buttons appear.
// Observe existing work only. The cover never waits on the counter.
const progress = {
    start() {
        this.stop();
        this.el = document.getElementById('wrapped-percent');
        this.value = this.target = 0;
        this.el.textContent = '0%';
        this.maps = null;
        this.revision = -1;
        this.timer = setInterval(() => {
            if (this.maps) {
                const done = this.maps.filter(([theme, key]) => has(theme, [key])).length;
                this.target = Math.max(this.target, 35 + 60 * done / this.maps.length);
            } else if (this.revision !== RM.revision) {
                this.revision = RM.revision;
                const total = RM.rides.length;
                const pending = RM.rides.reduce((n, r) => n + (r.route_pending ? 1 : 0), 0);
                this.target = Math.max(this.target, 5 + 25 * (total - pending) / Math.max(1, total));
            }
            if (this.value < Math.floor(this.target)) {
                this.value += REDUCED ? Math.floor(this.target) - this.value : Math.ceil((this.target - this.value) / 3);
                this.el.textContent = this.value + '%';
            }
        }, 80);
    },
    stop() {
        clearInterval(this.timer);
        this.maps = null;
    },
};

const Story = {
    MS: SLIDE_MS, COVER_MS: 3200, timer: 0, coverTimer: 0, startedAt: 0, left: 0, on: false, armed: false, isReady: false,
    box: () => document.getElementById('wrapped'),
    bars: () => document.getElementById('wrapped-progress'),
    cover: () => document.getElementById('wrapped-cover'),
    // Title card up, bars empty, slides still being drawn behind it.
    arm(name) {
        this.armed = true; this.isReady = false;
        progress.start();
        this.box().classList.add('is-armed');
        const title = name ? `${name}’s Citi Bike Wrapped` : 'Your Citi Bike Wrapped';
        document.getElementById('wrapped-cover-title').textContent = title;
        document.getElementById('wrapped-hud-title').textContent = title;
        const s = buildStats();
        document.getElementById('wrapped-cover-years').textContent = s.year;
        document.getElementById('wrapped-cover-sub').textContent = `${num(s.rides)} rides`;
        document.getElementById('wrapped-cover-hint').textContent = '\u00a0';     // filled in once the slides are drawn
        document.getElementById('wrapped-cover-load').hidden = false;              // the bike spins until then
        this.bars().innerHTML = SLIDES.map(() => '<i><b></b></i>').join('');
        this.cover().hidden = false;
    },
    // The slides exist: a tap starts it, and so does waiting.
    ready(complete) {
        if (!this.armed) return;
        this.isReady = true;
        progress.stop();
        progress.el.textContent = '100%';
        document.getElementById('wrapped-cover-hint').textContent = complete ? 'Tap to start' : 'Some routes are still loading. Tap to view available rides.';
        document.getElementById('wrapped-cover-load').hidden = true;
        clearTimeout(this.coverTimer);
        if (complete) this.coverTimer = setTimeout(() => this.start(), this.COVER_MS);
    },
    start() {
        if (!this.armed || !this.isReady) return;
        clearTimeout(this.coverTimer); this.coverTimer = 0;
        this.armed = false;
        this.box().classList.remove('is-armed');
        this.cover().hidden = true;
        this.on = true;
        this.show(0);
    },
    show(i) {
        if (!this.on) return;
        if (i >= SLIDES.length) return this.finish();
        i = Math.max(0, i);
        const forward = !!Live.last && Live.last.i === i - 1;
        goTo(i);
        setCurrent(i);
        Live.lead = 0;
        Live.play(current, { bridge: forward });
        // A canvas bridge starts with the outgoing frame. A second opacity
        // transition on the stack would dim it against black.
        this.box().classList.toggle('has-bridge', Live.lead > 0);
        actions();
        [...this.bars().children].forEach((seg, k) => {
            const fill = seg.firstChild;
            fill.style.transition = 'none';
            fill.style.width = k < i ? '100%' : '0%';
        });
        this.run((Live.anim ? Live.anim.len : this.MS) + Live.lead);
    },
    run(ms) {
        clearTimeout(this.timer);
        const fill = this.bars().children[current].firstChild;
        void fill.offsetWidth;                         // restart the transition
        fill.style.transition = `width ${ms}ms linear`;
        fill.style.width = '100%';
        this.left = ms; this.startedAt = performance.now();
        this.timer = setTimeout(() => this.show(current + 1), ms);
    },
    pause() {
        if (!this.on || !this.timer) return;
        clearTimeout(this.timer); this.timer = 0;
        this.left = Math.max(300, this.left - (performance.now() - this.startedAt));
        const fill = this.bars().children[current].firstChild;
        fill.style.width = getComputedStyle(fill).width;
        fill.style.transition = 'none';
    },
    resume() { if (this.on && !this.timer) this.run(this.left); },
    finish() {
        this.stop();
        this.box().classList.remove('is-story');       // reveal colours + share
        goTo(current, true);                           // the row, already on the slide that was showing
        Bg.want(current);
    },
    stop() {
        progress.stop();
        Live.stop();
        clearTimeout(this.timer); clearTimeout(this.coverTimer);
        this.timer = this.coverTimer = 0;
        this.on = this.armed = this.isReady = false;
        this.box().classList.remove('is-armed');
        const c = this.cover(); if (c) c.hidden = true;
    },
};

function goTo(i, instant) {
    const strip = document.getElementById('wrapped-strip'), el = strip.children[i];
    if (document.getElementById('wrapped').classList.contains('is-story')) return;    // a story is a stack, not a row
    if (el) strip.scrollTo({ left: el.offsetLeft + el.offsetWidth / 2 - strip.clientWidth / 2, behavior: instant ? 'auto' : 'smooth' });
}

function setCurrent(i) {
    current = i;
    const dots = document.getElementById('wrapped-dots');
    [...dots.children].forEach((d, k) => d.setAttribute('aria-current', String(k === i)));
    const strip = document.getElementById('wrapped-strip');
    [...strip.children].forEach((el, k) => el.classList.toggle('is-current', k === i));
    document.getElementById('wrapped-label').textContent = SLIDES[i].label;
    actions();
}

let repaint = null, replay = false;
function setTheme(id) {
    replay = false;                     // a new colour just swaps the pictures: nothing plays again
    Live.stop(); Live.last = null;
    St.mixOn = id === 'mix';
    if (!St.mixOn) St.picked = THEMES.find(t => t.id === id) || THEMES[0];
    use(St.picked || THEMES[0]);
    const sw = document.getElementById('wrapped-themes');
    if (sw) [...sw.children].forEach(b => b.setAttribute('aria-pressed', String(b.dataset.theme === (St.mixOn ? 'mix' : St.picked.id))));
    if (repaint) {
        ++paintGen; // A late JPEG from an earlier tap must never replace this choice.
        colourBusy(true);
        Bg.stop();
        document.getElementById('wrapped-share').disabled = true;
        repaint();
    }
}

// Once the story has been seen, the way back in steps out of the middle.
function markSeen() {
    const b = document.getElementById('share-btn');
    if (b) { b.classList.add('is-seen'); b.textContent = 'Wrapped'; }
}
function close() {
    markSeen();
    Bg.stop();
    Story.stop();
    Live.stop();
    const box = document.getElementById('wrapped');
    box.hidden = true; box.classList.remove('is-story');
    building++; paintGen++; repaint = null; colourBusy(false);
}

// The line of text that travels with the image — one per slide.
let lastStats = null;
const fileFor = i => {
    const id = SLIDES[i].id;
    if (format === 'video') {
        const v = videos[i];
        return v ? new File([v], `citi-bike-${id}.${v.type.includes('mp4') ? 'mp4' : 'webm'}`, { type: v.type }) : null;
    }
    return blobs[i] ? new File([blobs[i]], `citi-bike-${id}.jpg`, { type: 'image/jpeg' }) : null;
};
function save() {
    const file = fileFor(current);
    if (!file) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

function init() {
    const on = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };
    on('share-btn', () => open({ story: true }));
    on('wrapped-close', close);
    on('wrapped-x', close);
    on('wrapped-cover', () => Story.start());
    on('wrapped-replay', () => open({ story: true }));
    on('wrapped-skip', () => Story.finish());
    on('wrapped-share', save);
    on('wrapped-exit', close);
    on('wrapped', e => { if (e.target.id === 'wrapped' || e.target.classList.contains('wrapped-card')) close(); });
    document.addEventListener('keydown', e => {
        if (document.getElementById('wrapped').hidden) return;
        if (e.key === 'Escape') return close();
        const step = e.key === 'ArrowRight' || e.key === ' ' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (!step) return;
        if (Story.armed) { e.preventDefault(); Story.start(); }
        else if (Story.on) { e.preventDefault(); Story.show(current + step); }
    });
    const strip = document.getElementById('wrapped-strip');
    if (strip) {
        let raf = 0;
        strip.addEventListener('scroll', () => {
            if (raf) return;
            raf = requestAnimationFrame(() => {
                raf = 0;
                const mid = strip.scrollLeft + strip.clientWidth / 2;
                let best = 0, dist = Infinity;
                [...strip.children].forEach((el, k) => {
                    const d = Math.abs(el.offsetLeft + el.offsetWidth / 2 - mid);
                    if (d < dist) { dist = d; best = k; }
                });
                if (best !== current) { setCurrent(best); if (!Story.on) playCurrent(); }
            });
        }, { passive: true });
        strip.addEventListener('click', e => {
            if (Story.on) {                              // tap right = next, left = back
                // measured on the slide itself, which sits mid-strip on a wide screen
                const r = (strip.children[current] || strip).getBoundingClientRect();
                return Story.show(current + (e.clientX - r.left > r.width * 0.3 ? 1 : -1));
            }
            const el = e.target.closest('.wrapped-slide');
            if (el && +el.dataset.i !== current) goTo(+el.dataset.i);
            else if (el) playCurrent();                   // tap the slide on screen: play it again
        });
        strip.addEventListener('pointerdown', () => Story.pause());
        for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) strip.addEventListener(ev, () => Story.resume());
        document.addEventListener('visibilitychange', () => document.hidden ? Story.pause() : Story.resume());
        document.getElementById('wrapped-themes').addEventListener('click', e => {
            const b = e.target.closest('button');
            if (b) setTheme(b.dataset.theme);
        });
        const fmt = document.getElementById('wrapped-format');
        if (fmt) fmt.addEventListener('click', e => {
            const b = e.target.closest('button');
            if (!b || b.dataset.f === format) return;
            format = b.dataset.f;
            if (format !== 'video') Bg.stop();
            actions();
        });
        document.getElementById('wrapped-dots').addEventListener('click', e => {
            const b = e.target.closest('button');
            if (b) goTo(+b.dataset.i);
        });
    }
}
init();
export { open };
