// Optional. Only ever send station pairs to a local cycling OSRM instance.
import {readFile, writeFile} from 'node:fs/promises';
const [input, stationsFile] = process.argv.slice(2);
if (!input || !stationsFile) throw Error('Usage: node routes.mjs rides.json stations.json');
const read = async file => JSON.parse(await readFile(file,'utf8'));
const rides = await read(input);
const feed = await read(stationsFile);
const coords = new Map();
for (const station of feed.data?.stations || feed) {
    const {lat,lon,name} = station;
    if (Number.isFinite(lat) && Number.isFinite(lon)) coords.set(name, [lon,lat].join(','));
}
const cache = new Map();
for (const ride of rides) {
    const start = coords.get(ride.start_station), end = coords.get(ride.end_station);
    if (ride.polyline || !start || !end || start === end) continue;
    const pair = start + ';' + end;
    if (!cache.has(pair)) {
        const response = await fetch('http://127.0.0.1:5000/route/v1/bike/' + pair +
            '?overview=full&geometries=polyline', {redirect:'error', signal:AbortSignal.timeout(15000)});
        const data = await response.json();
        if (!response.ok && !['NoRoute','NoSegment'].includes(data.code)) throw Error('Local router failed');
        cache.set(pair,data.routes?.[0]?.geometry || '');
    }
    ride.polyline = cache.get(pair);
}
await writeFile(input+'.routed.json', JSON.stringify(rides), {flag:'wx',mode:0o600});
console.log(rides.filter(r=>r.polyline).length,'rides mapped. Open the .routed.json file.');
