// Speed measurement for Элсэн цаг (BUD-89):  node tests/perf.mjs [--cpu 4] [--runs 5] [--json]
// Chromium with the CPU slowed down (default 4×, roughly a mid-range phone; a real iPhone is the final judge).
// Prints a table: cold start (first paint, app ready), tap response (✓), tab switch, idle main-thread use on
// the Day tab (battery), the long tasks at start, and the bytes the first start loads.
// The same numbers feed the budget test in app.test.mjs (`measure()` is exported).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.webp': 'image/webp' };

export function serve(root = ROOT) {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const f = path.join(root, p);
    if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r({ server, base: `http://localhost:${server.address().port}/` })));
}

// A person with a week of history and 6 habits: the usual start, not the welcome screens.
const SEED = `()=>{const d=new Date(),h={};for(let i=1;i<8;i++){const x=new Date(d);x.setDate(d.getDate()-i);
  const k=x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0');h[k]={t1:'08:00',t2:'09:00',t3:'10:00'}}
  localStorage.elsen_hist=JSON.stringify(h);localStorage.elsen_seen=JSON.stringify('x')}`;

const median = a => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

async function once(browser, base, cpu) {
  const ctx = await browser.newContext({ locale: 'mn-MN', viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  await ctx.addInitScript(`if(!sessionStorage.getItem('__s')){localStorage.clear();(${SEED})();sessionStorage.setItem('__s','1')}
    window.__lt=[];try{new PerformanceObserver(l=>{for(const e of l.getEntries())__lt.push(e.duration)}).observe({type:'longtask',buffered:true})}catch(e){}`);
  // weather (BUD-107): rain, the heaviest case (drops fall inside the glass with the grains); never the real network
  await ctx.route('https://api.open-meteo.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ current: { temperature_2m: 7.4, weather_code: 63, cloud_cover: 95 } }) }));
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  await cdp.send('Performance.enable');
  let bytes = 0;
  page.on('response', async r => { try { const b = await r.body(); bytes += b.length; } catch (_) {} });
  await page.goto(base, { waitUntil: 'load' });
  await page.waitForFunction(() => performance.getEntriesByName('elsen-ready').length || document.readyState === 'complete');
  await page.waitForTimeout(300);
  const start = await page.evaluate(() => {
    const p = performance.getEntriesByType('paint').find(e => e.name === 'first-contentful-paint');
    const r = performance.getEntriesByName('elsen-ready')[0];
    const n = performance.getEntriesByType('navigation')[0];
    return { fcp: p ? p.startTime : NaN, ready: r ? r.startTime : n.domContentLoadedEventEnd, dcl: n.domContentLoadedEventEnd, load: n.loadEventEnd, longTasks: window.__lt.slice() };
  });
  // BUD-149: "first start" is what opening the app loads; what a tab loads later (words.js, daily.js on 📖) is not counted
  const startBytes = bytes;
  // tap → the next frame is drawn
  const tapAt = async sel => page.evaluate(sel => new Promise(res => {
    const el = document.querySelector(sel); const t0 = performance.now(); el.click();
    requestAnimationFrame(() => setTimeout(() => res(performance.now() - t0), 0));
  }), sel);
  const tap = await tapAt('#tasks .task');
  await tapAt('#tasks .task'); // back to how it was
  const tabs = [];
  // BUD-127: the tab bar (and 📖 in the header) open a view; the Day tab goes back
  for (const v of ['v-stat', 'v-sw', 'v-food', 'v-read']) {
    const sel = `.vbtn[data-v="${v}"]:not(.xoff)`;
    if (await page.$(sel)) { tabs.push(await tapAt(sel)); tabs.push(await tapAt('.vbtn[data-v="v-day"]')); }
  }
  if (!tabs.length) throw new Error('no view switch measured: the tab bar was not found');
  // idle on the Day tab: main-thread busy time over 3 s
  await page.waitForTimeout(500);
  const m0 = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m => [m.name, m.value]));
  await page.waitForTimeout(3000);
  const m1 = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m => [m.name, m.value]));
  const idle = (m1.TaskDuration - m0.TaskDuration) / ((m1.Timestamp - m0.Timestamp) || 3) * 100;
  await ctx.close();
  return { ...start, tap, tab: Math.max(...tabs), idle, bytes: startBytes };
}

export async function measure({ cpu = 4, runs = 5, browser: given } = {}) {
  const browser = given || await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const { server, base } = await serve();
  const all = [];
  try {
    for (let i = 0; i < runs; i++) all.push(await once(browser, base, cpu));
  } finally { server.close(); if (!given) await browser.close(); }
  return {
    cpu, runs,
    fcp: median(all.map(r => r.fcp)), dcl: median(all.map(r => r.dcl)), ready: median(all.map(r => r.ready)), load: median(all.map(r => r.load)),
    longest: median(all.map(r => Math.max(0, ...r.longTasks))), longCount: median(all.map(r => r.longTasks.length)),
    tap: median(all.map(r => r.tap)), tab: median(all.map(r => r.tab)), idle: median(all.map(r => r.idle)),
    kb: Math.round(median(all.map(r => r.bytes)) / 1024),
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? +process.argv[i + 1] : d; };
  const r = await measure({ cpu: arg('--cpu', 4), runs: arg('--runs', 5) });
  if (process.argv.includes('--json')) console.log(JSON.stringify(r));
  else {
    const f = x => Math.round(x);
    console.log(`CPU ${r.cpu}× slower, median of ${r.runs}`);
    console.log(`| first paint | DOM ready | app ready | load | longest task | long tasks | ✓ tap | tab switch | idle CPU (Day) | first start |`);
    console.log(`| ${f(r.fcp)} ms | ${f(r.dcl)} ms | ${f(r.ready)} ms | ${f(r.load)} ms | ${f(r.longest)} ms | ${r.longCount} | ${f(r.tap)} ms | ${f(r.tab)} ms | ${r.idle.toFixed(1)} % | ${r.kb} KB |`);
  }
}
