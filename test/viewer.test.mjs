import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import * as fs from 'node:fs/promises';

test('sample and file import render six slides offline and export a JPEG', async () => {
 const browser=await chromium.launch({channel:'chrome'});
 try {
 const page=await browser.newPage();
 page.setDefaultTimeout(12000);
 const errors=[];
 page.on('pageerror',e=>{errors.push(e);console.error(e.stack)});
 page.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,160))});
 await page.route('**/*',async r=>{
 const u=new URL(r.request().url());
 if(u.origin!=='http://localhost'){errors.push(u.href);return r.abort()}
 await r.fulfill({path:'site'+(u.pathname==='/'?'/index.html':u.pathname)});
 });
 await page.goto('http://localhost/');
 await page.click('#example');console.log(await page.textContent('#result'));
 await page.click('#show');
 await page.waitForFunction(()=>document.querySelectorAll('.wrapped-slide img[src^="blob:"]').length===6);
 console.log('6 ready');
 const [dl]=await Promise.all([page.waitForEvent('download'),page.click('#wrapped-share')]);
 assert.match(dl.suggestedFilename(),/\.jpg$/);
 const image=await fs.readFile(await dl.path());
 assert.equal(image[0],255);
 assert.equal(image[1],216);
 console.log('export',dl?.suggestedFilename());
 await page.click('#wrapped-exit');
 await page.setInputFiles('input',{name:'ledger.json',mimeType:'application/json',buffer:Buffer.from('[{"start_ms":1750000000000,"duration_ms":600000,"distance_miles":1.2}]')});
 await page.waitForFunction(()=>document.querySelector('#result').textContent.includes('0 mapped'));
 await page.click('#show');
 await page.waitForFunction(()=>document.querySelectorAll('.wrapped-slide img[src^="blob:"]').length===6);console.log('stats only',await page.locator('.wrapped-slide img[src^="blob:"]').count());
 assert.deepEqual(errors,[]);
 }finally{await browser.close()}
});
