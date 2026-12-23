import { test } from 'node:test';
import assert from 'node:assert/strict';
import { history } from '../history.mjs';

test('overlapping pages, distance conversion, no account fields', async () => {
    const row = {rideId:'one', startTimeMs:'1750000000000', distance:{value:1609.344, unit:'meters'}, private:'omit'};
    const query = async (q,{c}) => q.includes('rideHistory(')
        ? {rideHistory:{hasMore:!c,rideHistoryList:c ? [row,{...row,rideId:'two',startTimeMs:'1740000000000'}]:[row]}}
        : {r0:{startAddressStr:'West',endAddressStr:'East',price:{formatted:'$1.00'}}};
    const rides = await history(query);
    assert.equal(rides.length,2);
    assert.equal(rides[0].distance_miles,1);
    assert.equal(rides[1].total_charged,'$1.00');
    assert.equal(rides[1].start_station,'West');
    assert.equal('rideId' in rides[0],false);
    assert.equal('private' in rides[0],false);
});
test('stalled history stops', async () => {
    await assert.rejects(history(async()=>({rideHistory:{hasMore:true,rideHistoryList:[]}})),/stalled/);
});
