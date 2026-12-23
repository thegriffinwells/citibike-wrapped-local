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
    geometry.geom(ride);
    return ride;
}

function load(rows) {
    if (!Array.isArray(rows) || !rows.length) throw Error('Choose a JSON array of rides.');
    const rides = rows.map(readRide).sort((a,b) => b.start_ms - a.start_ms);
    const pairs = new Map(), docks = new Map();
    for (const r of rides) {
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
        (RM.drawable.length ? '' : 'Add route polylines to see maps.');
    show.hidden = false;
}

document.querySelector('input').onchange = async event => {
    const file = event.target.files[0];
    if (!file) return;
    show.hidden = true;
    try { load(JSON.parse(await file.text())); }
    catch (error) { result.textContent = error instanceof SyntaxError ? 'Invalid JSON file.' : error.message; }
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
