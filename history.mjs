// Minimal read-only subset of the ride history shown in the rider's account.
const list = `query($c: String) {
  me { rideHistory(startTimeMs: $c) { hasMore
    rideHistoryList { rideId startTimeMs rideableName duration distance { value unit } }
  } }
}`;

function miles(distance) {
    if (distance?.value == null) return null;
    const value = Number(distance.value);
    if (!Number.isFinite(value)) return null;
    const unit = String(distance.unit).toLowerCase();
    if (['km','kilometers','kilometer','kilometres'].includes(unit)) return value / 1.609344;
    if (['m','meters','meter','metres'].includes(unit)) return value / 1609.344;
    return value;
}

export async function history(query, progress = () => {}) {
    const rides = [], seen = new Set(), cursors = new Set();
    let c = null;
    for (;;) {
        const {rideHistoryList: page, hasMore} = (await query(list, {c})).rideHistory;
        const fresh = page.filter(r => {
            if (!r.rideId || seen.has(r.rideId)) return false;
            seen.add(r.rideId);
            return true;
        });
        if (fresh.length) {
            const fields = fresh.map((r,i) => `r${i}: rideDetails(rideId: ${JSON.stringify(String(r.rideId))}) {
                startAddressStr endAddressStr price { formatted }
            }`);
            const details = await query('query { me { ' + fields.join(' ') + ' } }', {});
            fresh.forEach((r,i) => {
                const d = details['r'+i];
                const start_ms = Number(r.startTimeMs);
                if (!Number.isSafeInteger(start_ms) || start_ms <= 0) throw Error('Missing ride time');
                rides.push({
                    start_ms, duration_ms: r.duration == null ? null : Number(r.duration),
                    bike_number: r.rideableName, distance_miles: miles(r.distance),
                    start_station: d?.startAddressStr || '', end_station: d?.endAddressStr || '',
                    total_charged: d?.price?.formatted || ''
                });
            });
            progress(rides.length);
        }
        if (!hasMore) return rides;
        const next = page.at(-1)?.startTimeMs;
        if (!next || cursors.has(String(next))) throw Error('Pagination stalled');
        c = String(next);
        cursors.add(c);
    }
}
