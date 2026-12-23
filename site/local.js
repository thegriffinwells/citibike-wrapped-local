import { open } from './wrapped/viewer.js';
import { St } from './wrapped/state.js';

const geometry = RideMap({ GRID_CELL: 0.001, MIN_POLYLINE_LEN: 6, MAX_SEG_JUMP: 0.02 },
    [[-74.35, 40.45], [-73.65, 40.95]]);
window.RM = { rides: [], drawable: [], revision: 0 };
const result = document.querySelector('#result');
const show = document.querySelector('#show');

function readRide(row, index) {
    if (!Number.isSafeInteger(row?.start_ms) || row.start_ms < Date.UTC(2013,0) || row.start_ms >= Date.UTC(2100,0))
        throw Error('Check start_ms on ride ' + (index + 1));
    const ride = { _id: index, start_ms: row.start_ms };
    for (const key of ['start_station','end_station','bike_number','polyline']) {
        if (row[key] != null) ride[key] = String(row[key]);
    }
    for (const key of ['duration_ms','distance_miles','cents','origin_lat','origin_lng','dest_lat','dest_lng']) {
        if (row[key] != null && Number.isFinite(row[key])) ride[key] = row[key];
    }
    if (ride.cents == null && /^\$?\d+(\.\d{1,2})?$/.test(row.total_charged))
        ride.cents = Math.round(Number(String(row.total_charged).replace('$','')) * 100);

    return ride;
}

async function fillRoutes(rides) {
    const missing = rides.filter(r => !r.polyline && r.start_station && r.end_station && r.start_station !== r.end_station);
    if (!missing.length) return 0;
    result.textContent = 'Mapping rides locally…';
    const worker = new Worker('./route-worker.js', {type:'module'});
    try {
        const lines = await new Promise((resolve, reject) => {
            worker.onerror = reject;
            worker.onmessageerror = reject;
            worker.onmessage = ({data}) => {
                if (data.failed) reject();
                else if (data.lines) resolve(data.lines);
                else result.textContent = 'Mapping rides locally… ' + data.done + ' of ' + missing.length;
            };
            worker.postMessage(missing.map(r=>[r.start_station,r.end_station]));
        });
        lines.forEach((line,i) => { if (line) missing[i].polyline = line; });
        return lines.filter(Boolean).length;
    } finally { worker.terminate(); }
}

async function load(rows) {
    if (!Array.isArray(rows) || !rows.length) throw Error('Choose a JSON array of rides.');
    const rides = rows.map(readRide).sort((a,b) => b.start_ms - a.start_ms);
    let estimated = 0, failed = false;
    try { estimated = await fillRoutes(rides); }
    catch { failed = true; }
    const pairs = new Map(), docks = new Map();
    for (const r of rides) {
        geometry.geom(r);
        const pair = JSON.stringify([r.start_station,r.end_station]);
        pairs.set(pair, (pairs.get(pair) || 0) + 1);
        if (r._g) {
            const points = r._g.coords;
            for (const pt of [points[0], points.at(-1)]) docks.set(String(pt), pt);
        }
    }
    for (const r of rides) r._score = pairs.get(JSON.stringify([r.start_station,r.end_station]));
    geometry.rank(rides, () => true);
    St.docks = [...docks.values()].flat();
    RM.rides = rides;
    RM.drawable = rides.filter(r => r._g);
    RM.revision++;
    result.textContent = rides.length + ' rides · ' + RM.drawable.length + ' mapped. ' +
        (failed ? 'Offline routing failed. Reload the viewer and reopen your file.' :
         estimated ? estimated + ' estimated locally.' : '');
    show.hidden = false;
}

document.querySelector('input').onchange = async event => {
    const file = event.target.files[0];
    if (!file) return;
    show.hidden = true;
    const sample = document.querySelector('#example');
    event.target.disabled = sample.disabled = true;
    result.textContent = '';
    try { await load(JSON.parse(await file.text())); }
    catch (error) { result.textContent = error instanceof SyntaxError ? 'Invalid JSON file.' : error.message; }
    event.target.disabled = sample.disabled = false;
    event.target.value = '';
};
show.onclick = () => open();
document.querySelector('#example').onclick = () => {
    load(Array.from({length: 36}, (_,i) => ({
        start_ms: Date.UTC(2025, Math.floor(i/3), 2 + i%3, 14),
        start_station: 'Sample North', end_station: 'Sample South',
        duration_ms: 600000, distance_miles: 1.1, cents: 125,
        polyline: 'odnwF~btbMo}@o}@'
    })));
};
