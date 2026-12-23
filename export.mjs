import { chromium } from 'playwright-core';
import { createInterface } from 'node:readline/promises';
import { mkdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { history } from './history.mjs';

const origin = 'https://account.citibikenyc.com';
const url = origin + '/ride-history';

async function download() {
    const browser = await chromium.launch({channel: 'chrome', headless: false});
    try {
        const context = await browser.newContext();
        const page = await context.newPage();
        await page.goto(url, {waitUntil:'domcontentloaded'});
        const terminal = createInterface({input:process.stdin, output:process.stdout});
        try {
            await terminal.question('Sign in on the official website in Chrome. When your Citi Bike ride history is visible, press Enter here. ');
        } finally { terminal.close(); }
        if (new URL(page.url()).origin !== origin) throw Error('Sign-in incomplete');
        // This browser context manages the session. Never read or export the cookies.
        return await history(async (query, variables) => {
            await delay(350);
            const response = await context.request.post(origin + '/bikesharefe-gql', {
                data: {query, variables}, headers: {Origin:origin, Referer:url},
                maxRedirects:0, timeout:25000
            });
            try {
                if (!response.ok()) throw Error('Request failed');
                const body = await response.json();
                if (body.errors?.length || !body.data?.me) throw Error('History unavailable');
                return body.data.me;
            } finally { await response.dispose(); }
        }, n => console.log(n, 'rides read'));
    } finally { await browser.close(); }
}

try {
    const rides = await download();
    if (!rides.length) throw Error('Empty history');
    const dir = join(homedir(), 'CitiBikeLocal');
    await mkdir(dir, {recursive:true, mode:0o700});
    const output = join(dir, 'rides-' + Date.now() + '.json');
    await writeFile(output, JSON.stringify(rides), {flag:'wx', mode:0o600});
    console.log('Private ride file saved to', output);
} catch {
    console.error('Could not complete export. Check Chrome, your sign-in and the ride history page. The provider may have changed its API.');
    process.exitCode = 1;
}
