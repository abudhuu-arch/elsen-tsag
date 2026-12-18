// App Store screenshots (BUD-134):  node tests/shots.mjs
// Writes appstore/screenshots/v2/6.9 (1320×2868) and v2/6.5 (1242×2688). The older sets stay as they are.
// A made-up person (no real data): 6 habits, three weeks of history, Czech as the language being learned, Prague,
// a fixed clock and fixed weather, so the pictures come out the same every time.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { serve } from './perf.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const SIZES = { '6.9': [440, 956], '6.5': [414, 896] };
const AT = new Date(2026, 11, 9, 8, 40);        // a morning: the sun is up, the sky is lit
const now = Math.floor(AT.getTime() / 1000);
const WX = { current: { temperature_2m: 3.4, weather_code: 2, cloud_cover: 45 }, daily: { temperature_2m_max: [6.1], temperature_2m_min: [-0.8], precipitation_probability_max: [20] },
  hourly: { time: Array.from({ length: 30 }, (_, i) => now + i * 3600), temperature_2m: Array.from({ length: 30 }, (_, i) => 3 + Math.round(3 * Math.sin(i / 4))), precipitation_probability: Array.from({ length: 30 }, (_, i) => i > 8 && i < 12 ? 40 : 10), weather_code: Array.from({ length: 30 }, (_, i) => i > 8 && i < 12 ? 61 : 2) } };

const SEED = `()=>{const h={},sky={},key=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
  const pal=[['#2d4f8a','#5f86c4','#9cbbe3','#e9c9a0','#f6e3c4'],['#3b3f6b','#7a6fa3','#c99ab0','#f0b58c','#fbe0c0'],['#244a6e','#4f7fa6','#8fb4cf','#cfdce6','#eef2f5']];
  for(let i=1;i<=22;i++){const d=new Date(2026,11,9-i),k=key(d);h[k]={read:'07:30',walk:'12:10',water:'09:00',lang:'20:00'};if(i%3)h[k].stretch='06:50';if(i%4)h[k].sleep='22:30';
    if(i%2===0) sky[k]={c:pal[i%3],seen:'07:'+(10+i)}}
  h['2026-12-09']={stretch:'06:50',water:'08:10'};sky['2026-12-09']={seen:'08:05'};
  localStorage.elsen_hist=JSON.stringify(h);localStorage.elsen_sky=JSON.stringify(sky);
  localStorage.elsen_cfg=JSON.stringify({v:2,xv:2,lang:'mn',wordLang:'cs',sun:{mode:'city',lat:50.08,lon:14.44},x:{sw:false,now:false,food:false},
    tasks:[{id:'read',name:'Ном унших',min:15,start:'2026-11-10'},{id:'walk',name:'Алхах',min:20,start:'2026-11-10'},{id:'water',name:'Ус уух',start:'2026-11-10'},
      {id:'lang',name:'Чех хэл',min:10,start:'2026-11-10'},{id:'stretch',name:'Сунгалт',min:5,start:'2026-11-10'},{id:'sleep',name:'22:30-д унтах',start:'2026-11-10'}]})}`;

const { server, base } = await serve(ROOT);
const browser = await chromium.launch();
try {
  for (const [dir, [w, hgt]] of Object.entries(SIZES)) {
    const out = path.join(ROOT, 'appstore', 'screenshots', 'v2', dir); fs.mkdirSync(out, { recursive: true });
    const shot = async (name, page) => { await page.waitForTimeout(2600); await page.screenshot({ path: path.join(out, name) }); console.log(dir, name); };
    const ctx = await browser.newContext({ locale: 'mn-MN', timezoneId: 'Europe/Prague', viewport: { width: w, height: hgt }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    await ctx.route('https://api.open-meteo.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(WX) }));
    await ctx.addInitScript(`if(!sessionStorage.getItem('__s')){localStorage.clear();(${SEED})();sessionStorage.setItem('__s','1')}`);
    const page = await ctx.newPage(); await page.clock.setFixedTime(AT);
    await page.goto(base);
    // 1. «Таны нүүр дэлгэц — өдөр бүр шинэ тэнгэр»: the Day screen under this morning's sky
    await shot('01-sky.png', page);
    // 2. the hourglass full screen
    await page.click('#hg'); await shot('02-hourglass.png', page); await page.click('#hg');
    // 3. today's habits, «Next» and the word of the hour
    await page.evaluate(() => document.getElementById('nextC').scrollIntoView({ block: 'start' })); await shot('03-habits.png', page);
    // 4. the weather hours
    await page.evaluate(() => scrollTo(0, 0)); await page.click('#wxLine').catch(() => {}); await shot('04-weather.png', page);
    // 5. Days: the calendar painted with the sky
    await page.click('.tab[data-v="v-stat"]'); await page.evaluate(() => document.getElementById('cal').scrollIntoView({ block: 'center' })); await shot('05-days.png', page);
    await ctx.close();
    // 6. the first start: one question at a time
    const c2 = await browser.newContext({ locale: 'mn-MN', timezoneId: 'Europe/Prague', viewport: { width: w, height: hgt }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    await c2.route('https://api.open-meteo.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(WX) }));
    const p2 = await c2.newPage(); await p2.clock.setFixedTime(AT); await p2.goto(base);
    await p2.click('#onbNext').catch(() => {}); await shot('06-start.png', p2);
    await c2.close();
  }
} finally { await browser.close(); server.close(); }
