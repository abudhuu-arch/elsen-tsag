// Browser tests for Элсэн цаг.
//   cd tests && npm install && npm run setup && npm test
// A Chromium build can also be given with PW_CHROMIUM=/path/to/chrome.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
let server, base, browser;

before(async () => {
  server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const f = path.join(ROOT, p);
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://localhost:${server.address().port}/`;
  browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
});
after(async () => { await browser?.close(); server?.close(); });

// A fresh phone-sized page with empty storage; fails the test on any page error.
async function open(t, seed, opts = {}) {
  const ctx = await browser.newContext({ locale: opts.locale || 'en-GB', viewport: { width: 390, height: 844 }, permissions: ['notifications', 'clipboard-read', 'clipboard-write'], acceptDownloads: true, ...(opts.mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}), ...(opts.tz ? { timezoneId: opts.tz } : {}) });
  const page = await ctx.newPage();
  if (opts.time) await page.clock.setFixedTime(opts.time);     // Date fixed, timers still run
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('response', r => { if (r.status() >= 400) errors.push(`HTTP ${r.status()} ${r.url()}`); });
  // No seed: a person who already used the app (history exists, settings never saved) → the early default list.
  // opts.fresh: a brand-new person (empty storage) → welcome screens.
  // weather (BUD-107): never the real network in a test; clear and 5° unless a test routes its own
  await ctx.route('https://api.open-meteo.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ current: { temperature_2m: 5, weather_code: 0, cloud_cover: 10 } }) }));
  if (opts.setup) await opts.setup(ctx);
  if (!seed && !opts.fresh) seed = `()=>{localStorage.elsen_hist='{}'}`;
  // BUD-136 A2: ⏱ (with "Now") and 🥣 start off for everyone, once (cfg.xv). Tests from before see someone who kept
  // them on; opts.moveX is the first start after that update.
  const keepX = !opts.fresh && !opts.moveX ? `;(()=>{const c=JSON.parse(localStorage.elsen_cfg||'null')||{};if(c.xv==null){c.xv=2;localStorage.elsen_cfg=JSON.stringify(c)}})()` : '';
  if (seed) await ctx.addInitScript(`if(!sessionStorage.getItem('__seeded')){localStorage.clear();(${seed})()${keepX};sessionStorage.setItem('__seeded','1')}`);
  await page.goto(base + (opts.query || ''));
  t.after(async () => { assert.deepEqual(errors, [], 'page errors'); await ctx.close(); });
  return { page, ctx };
}
// One screen (BUD-107): a view opens from its header button; the day comes back with ‹ (already there: nothing to do)
const go = async (page, v) => page.click(`.vbtn[data-v="${v}"]`);   // BUD-127: every view is a tab
// One card of the day shows at a time (BUD-101): close the ones before it, as a person would, until this one shows.
// BUD-107: a long press on a habit opens its editor (a right click / the context-menu key does the same)
const editHabit = async (page, i) => {
  await page.locator('#tasks .task').nth(i).locator('.tx').dispatchEvent('contextmenu'); await page.waitForSelector('#hedit.on');
  for (const d of await page.locator('#heEdit details.more:not([open]) > summary').all()) await d.click();   // "Details" open
  return page.locator('#heEdit .editbox');
};
const saveHabit = page => page.click('#heSave');
// BUD-149: Profile is a stack of pages. prof(page, sel) opens it (if closed) and taps down to the page that holds sel.
const saveProf = async page => { if (await page.isVisible('#save')) await page.click('#save'); else await page.evaluate(() => saveSettings()); };
async function prof(page, sel) {
  const on = () => page.evaluate(() => document.getElementById('sheet').classList.contains('on'));
  if (!(await on())) await page.click('#openSet');
  const want = await page.evaluate(s => { const out = []; let pg = document.querySelector(s).closest('.pg');
    while (pg && pg.id !== 'pg-root') { out.unshift(pg.id); pg = document.getElementById(pg.dataset.up); } return out; }, sel);
  for (;;) { const st = await page.evaluate(() => pgStack.join()); if (want.join().startsWith(st)) break; await page.click('#setBack'); await page.waitForFunction(s => pgStack.join() !== s, st); }
  for (const id of want.slice(await page.evaluate(() => pgStack.length))) await page.click(`#sheet .pg.on [data-go="${id}"]`);
}
// BUD-136 Б4: after "Start" come 3 skippable questions; skip whatever is left
const onbRest = async page => { while (await page.isVisible('#onb')) await page.click('#onbSkip'); };
async function showCard(page, id) {
  // BUD-107: the cards of the day live in 📖
  if (!(await page.isVisible('#v-read'))) await page.click('.vbtn[data-v="v-read"]');
  await page.waitForSelector('#' + id, { state: 'visible', timeout: 3000 }).catch(() => {});   // BUD-149: the lesson's texts (daily.js) load when 📖 opens
  assert.ok(await page.isVisible('#' + id), `card in 📖: ${id}`);
}
const keyAgo = days => { const d = new Date(); d.setDate(d.getDate() - days); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

test('index.html is well-formed: no script text leaks into the page', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok(html.startsWith('<!DOCTYPE html>'));
  const outside = html.replace(/<script>[\s\S]*?<\/script>/g, '').replace(/<style>[\s\S]*?<\/style>/g, '');
  assert.doesNotMatch(outside, /\b(const|let|function)\s+\w+\s*[=(]/);
});

test('tab bar (BUD-127): Day · Stats · Profile float at the bottom; ⏱ 🥣 join when on; the open tab scrolls to the top', async t => {
  const { page } = await open(t);
  assert.equal(await page.locator('#backDay').count(), 0, 'no ‹: the Day tab goes back');
  const tabs = await page.evaluate(() => [...document.querySelectorAll('#tabs .tab')].filter(b => b.offsetParent).map(b => b.dataset.v || b.id));
  assert.deepEqual(tabs, ['v-day', 'v-sw', 'v-food', 'v-stat', 'openSet'], 'someone with data: every view');
  assert.equal(await page.getAttribute('.tab[data-v="v-day"]', 'aria-current'), 'page');
  // floating: away from the bottom edge, as wide as the screen less its margins, every tab ≥ 44 pt
  const box = await page.evaluate(() => { const r = document.getElementById('tabs').getBoundingClientRect(); return [r.left, innerWidth - r.right, innerHeight - r.bottom, Math.min(...[...document.querySelectorAll('#tabs .tab')].filter(b => b.offsetParent).map(b => b.getBoundingClientRect().height))]; });
  assert.ok(box[0] >= 8 && box[1] >= 8 && box[2] >= 8 && box[2] < 40 && box[3] >= 44, String(box));
  for (const v of ['v-sw', 'v-food', 'v-stat']) {
    await page.click(`.vbtn[data-v="${v}"]`);
    assert.ok(await page.$eval('#' + v, e => e.offsetHeight > 0), v);
    assert.equal(await page.getAttribute(`.tab[data-v="${v}"]`, 'aria-current'), 'page');
    await page.click('.vbtn[data-v="v-day"]');
    assert.ok(await page.$eval('#v-day', e => e.offsetHeight > 0), 'back from ' + v);
  }
  // the bar stays while the page scrolls; a tap on the open tab brings its top back
  await page.evaluate(() => scrollTo(0, 400)); await page.waitForTimeout(100);
  assert.ok(await page.isVisible('#tabs'), 'stays while scrolling');
  await page.click('.vbtn[data-v="v-day"]'); await page.waitForFunction(() => scrollY === 0);
  assert.ok(await page.isVisible('#v-day'));
  assert.match(await page.textContent('#clock'), /^\d\d:\d\d:\d\d$/);
  assert.equal(await page.locator('#tasks .task').count(), 6);
  // out of the way while typing
  await page.click('#libPlus'); assert.ok(await page.isHidden('#tabs'), 'hidden while typing'); await page.keyboard.press('Escape');
  await page.waitForSelector('#tabs', { state: 'visible' });   // back 300 ms after typing ends
  // Profile: the avatar tab opens it; a name gives the avatar its first letter, an emoji replaces it
  await page.click('#openSet'); assert.match(await page.textContent('#sheetTitle'), /Профайл/);
  assert.ok(await page.isHidden('#tabs'), 'Profile covers the bar');
  await page.click('#meEdit'); await prof(page, '#meName'); await page.fill('#meName', 'budhuu'); await saveProf(page);   // BUD-149: the head card opens «Personal details»
  assert.equal(await page.textContent('#tabAv'), 'B');
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.elsen_cfg).me), { name: 'budhuu', emo: '' });
  await page.click('#openSet'); await page.click('#meEdit'); await prof(page, '#meEmo'); await page.click('#meEmo button:has-text("🦊")'); await saveProf(page);
  assert.equal(await page.textContent('#tabAv'), '🦊');
  // groups in rounded cards; language, clock and week start as segmented controls
  await prof(page, '#langSel');
  assert.deepEqual(await page.$$eval('#sheet .gh', e => e.map(x => getComputedStyle(x).textTransform)).then(a => [...new Set(a)]), ['uppercase']);
  assert.ok((await page.locator('#sheet .gh').count()) >= 5);
  for (const id of ['langSel', 'clockSel', 'weekSel']) assert.equal(await page.locator(`.segc[data-for="${id}"] button`).count(), 3, id);
  await prof(page, '#clockSel'); await page.click('.segc[data-for="clockSel"] button[data-val="12"]');
  assert.equal(await page.inputValue('#clockSel'), '12');
  assert.equal(await page.getAttribute('.segc[data-for="clockSel"] button[data-val="12"]', 'aria-checked'), 'true');
  await saveProf(page); assert.equal(await page.evaluate(() => cfg.clock), '12');
});

test('extras (BUD-107): a new person starts with every extra off; Settings → Extras turns one on; anyone with data keeps them all', async t => {
  const { page } = await open(t, null, { fresh: true, time: new Date(2026, 11, 8, 12, 0) });
  await page.fill('#onbIn', 'Read a book'); await page.click('#onbNext'); await onbRest(page);   // first start (BUD-107, BUD-136 Б4)
  assert.ok(await page.isHidden('#onb'));
  const off = await page.evaluate(() => XTRA.filter(k => X(k)));
  assert.deepEqual(off, [], 'every extra off');
  assert.deepEqual(await page.evaluate(() => [cfg.emoji, cfg.space, cfg.waterGoal, cfg.rituals, cfg.sun.mode]), [false, false, 0, false, 'tz']);
  // the Day screen: the hourglass, the habits and one "+"
  for (const sel of ['.now', '#clock', '#waterSec', '.vbtn[data-v="v-sw"]', '.vbtn[data-v="v-food"]', '.vbtn[data-v="v-read"]']) assert.ok(await page.isHidden(sel), sel);
  // BUD-127: three tabs to start with
  await page.waitForFunction(() => [...document.querySelectorAll('#tabs .tab')].filter(b => b.offsetParent).map(b => b.dataset.v || b.id).join() === 'v-day,v-stat,openSet');
  // one line under the hourglass (BUD-107), no count or progress bar over the habits
  assert.match(await page.textContent('#left b'), /^\d+ h \d+ min$/);            // a new phone in English (BUD-137: big)
  assert.match(await page.getAttribute('#left', 'aria-label'), /^\d+ h \d+ min left today$/);
  assert.equal(await page.locator('#cnt, #prog, #tasks .st:not(:empty)').count(), 0);
  // the sky is for everyone (moon, sun from the time zone, 🌌 the sky page), no location asked; 🛰 is hidden (BUD-136 A2)
  for (const sel of ['#hg', '#moonBtn', '#sunLine', '#spaceBtn', '#tasks .task', '#libPlus', '.vbtn[data-v="v-stat"]']) assert.ok(await page.isVisible(sel), sel);
  assert.ok(await page.isHidden('#issBtn'));
  assert.equal(await page.evaluate(() => cfg.sun.mode), 'tz');
  assert.deepEqual(await page.evaluate(() => TODAY_CARDS.filter(id => document.getElementById(id).offsetParent !== null)), [], 'no card of the day');
  await page.click('#libPlus'); assert.ok(await page.isVisible('#addIn'), '"+" opens one text field'); assert.ok(await page.isHidden('#lib'));
  await page.keyboard.press('Escape'); assert.ok(await page.isHidden('#addF'));
  // Settings → Extras: everything is there, unticked; ticking two brings them back, and they stay after a reload
  await page.click('#openSet');
  for (const k of await page.evaluate(() => XTRA)) assert.equal(await page.isChecked('#x_' + k), false, k);
  await prof(page, '#x_now'); await page.click('label:has(#x_now)'); await prof(page, '#x_sw'); await page.click('label:has(#x_sw)'); await saveProf(page);
  assert.ok(await page.isHidden('.now'), 'time things are not on the Day screen');
  await page.click('.vbtn[data-v="v-sw"]');
  for (const sel of ['#clock', '.now', '#dayMap', '#swGo']) assert.ok(await page.isVisible(sel), sel);   // ⏱: everything about time
  await page.reload();
  assert.ok(await page.isVisible('.now'));
  // ⏱ stays while "Now" is on; with both off, it goes back to the day
  await page.click('#openSet'); await prof(page, '#x_sw'); await page.click('label:has(#x_sw)'); await saveProf(page);
  assert.ok(await page.isVisible('#v-sw'));
  await page.click('#openSet'); await prof(page, '#x_now'); await page.click('label:has(#x_now)'); await saveProf(page);
  assert.ok(await page.isVisible('#v-day'));

  // a person with data: nothing they had disappears
  const { page: old } = await open(t, null, { time: new Date(2026, 11, 8, 12, 0) });
  assert.equal(await old.evaluate(() => XTRA.every(k => X(k))), true);
  for (const sel of ['#moonBtn', '.vbtn[data-v="v-sw"]', '.vbtn[data-v="v-food"]', '.vbtn[data-v="v-read"]']) assert.ok(await old.isVisible(sel), sel);
  // BUD-127: ⏱ and 🥣 are tabs; the header keeps 📖 only
  assert.deepEqual(await old.evaluate(() => [...document.querySelectorAll('header .hbtns>button')].map(b => b.textContent.trim())), ['📖 Өдрийн карт'], '📖 says what it is (BUD-136 A2)');
  await old.click('.vbtn[data-v="v-sw"]'); assert.ok(await old.isVisible('.now'));
  await old.click('.vbtn[data-v="v-read"]'); await old.waitForSelector('#lesson', { state: 'visible', timeout: 3000 }); assert.ok(await old.isVisible('#lesson'));
  await old.click('.vbtn[data-v="v-day"]');
  await old.click('#openSet'); assert.ok(await old.isChecked('#x_lesson'));
});

test('old saved data migrates without losing history', async t => {
  const hist = { [keyAgo(3)]: { t1: '08:00', t5: '21:00' } };
  const { page } = await open(t, `()=>{localStorage.elsen_cfg=${JSON.stringify(JSON.stringify({ dayStart: '00:00', sleepS: '23:00', sleepE: '07:00', workS: '09:00', workE: '18:00', tasks: [{ id: 't1', name: 'Гадаад хэл' }, { id: 't5', name: 'Ном унших 30 минут' }] }))};localStorage.elsen_hist=${JSON.stringify(JSON.stringify(hist))}}`);
  const tasks = await page.evaluate(() => cfg.tasks);
  assert.deepEqual(tasks, [{ id: 't1', name: 'Гадаад хэл', min: 0, rem: '', unit: '', link: '', freq: { t: 'daily' } , dose: null, after: '', mini: '', where: '' }, { id: 't5', name: 'Ном унших 30 минут', min: 30, rem: '', unit: '', link: '', freq: { t: 'daily' } , dose: null, after: '', mini: '', where: '' }]);
  assert.deepEqual(JSON.parse(await page.evaluate(() => localStorage.elsen_hist)), hist);
  assert.deepEqual(await page.$$eval('.tbtn', b => b.map(x => x.textContent)), ['▶ 30м']);
});

test('corrupted or hand-edited data does not break the app', async t => {
  const bad = {
    elsen_cfg: { dayStart: 'abc', sleepS: 5, tasks: [{ id: 't1', name: 'Ном 20 мин', min: 'x', rem: '25:99' }, null, { name: 'no id' }, { id: 7, name: 'Гүйх', min: 99999 }] },
    elsen_hist: { '2026-01-01': 'oops', [keyAgo(1)]: { t1: '08:00' } },
    elsen_tm: { x: 5, [keyAgo(1)]: { t1: { acc: 'no' }, t7: { acc: 60000, run: 'later' } } },
    elsen_snap: { [keyAgo(1)]: 'nope' }, elsen_sw: { acc: 'z', laps: 3 }, elsen_pantry: { a: 1 }, elsen_plan: { days: 'no' }
  };
  const { page } = await open(t, `()=>{const b=${JSON.stringify(bad)};for(const k in b)localStorage.setItem(k,JSON.stringify(b[k]))}`);
  const c = await page.evaluate(() => cfg);
  assert.equal(c.dayStart, '00:00'); assert.equal(c.sleepS, '23:00');
  assert.deepEqual(c.tasks, [{ id: 't1', name: 'Ном 20 мин', min: 20, rem: '', unit: '', link: '', freq: { t: 'daily' } , dose: null, after: '', mini: '', where: '' }, { id: '7', name: 'Гүйх', min: 600, rem: '', unit: '', link: '', freq: { t: 'daily' } , dose: null, after: '', mini: '', where: '', lib: 'br' }]);   // the library's Run: its template id is added
  assert.match(await page.textContent('#clock'), /^\d\d:\d\d:\d\d$/);
  for (const v of ['v-sw', 'v-food', 'v-stat']) await page.click(`.vbtn[data-v="${v}"]`);
});

test('ticking a task updates count, week and storage; keyboard works', async t => {
  const { page } = await open(t);
  await page.click('.task[data-id="t6"] .box');                // only ☐ ticks; t2 is the water task: ☐ there adds a cup
  assert.equal(String(await page.evaluate(() => scoreFor(dayKey(new Date())).c)), '1');
  assert.equal(await page.$eval('.day.today .dot', e => e.textContent), '1');
  await page.focus('.task[data-id="t3"] .box'); await page.keyboard.press('Space');
  assert.equal(await page.getAttribute('.task[data-id="t3"] .box', 'aria-checked'), 'true');
  const h = JSON.parse(await page.evaluate(() => localStorage.elsen_hist));
  assert.deepEqual(Object.keys(Object.values(h).find(d => Object.keys(d).length)).sort(), ['t3', 't6']);
});

test('task timer counts down, pauses, and completes the task', async t => {
  const { page } = await open(t);
  await page.click('.task[data-id="t5"] .tbtn');
  await page.waitForTimeout(1100); await page.evaluate(() => tick());
  assert.match(await page.textContent('.task[data-id="t5"] .tbtn'), /^⏸ 29:5\d$/);
  await page.evaluate(() => { const s = tm[dayKey(new Date())].t5; s.run = Date.now() - 31 * 60000; });
  await page.evaluate(() => tick());
  assert.equal(await page.getAttribute('.task[data-id="t5"] .box', 'aria-checked'), 'true');
  assert.match(await page.textContent('#toastMsg'), /дууслаа/);
});

test('a countdown running over the day boundary continues on the new day', async t => {
  const { page } = await open(t);
  const r = await page.evaluate(() => {
    cfg.tasks.find(x => x.id === 't5').min = 3000;
    const today = dayKey(new Date()), b = dayStartTime(today).getTime(), y = dayKey(new Date(b - 3600000));
    tm[y] = { t5: { acc: 8 * 60000, run: b - 2 * 60000, base: 0 } };
    const expected = 10 * 60000 + (Date.now() - b);
    tick();
    return { old: tm[y].t5, moved: Math.abs(tmProg(tm[today].t5) - expected) < 2000, running: !!tm[today].t5.run };
  });
  assert.equal(r.old.run, null); assert.equal(r.old.acc, 10 * 60000);
  assert.ok(r.moved); assert.ok(r.running);
});

test('reminder fires once, and a missed one is marked late', async t => {
  // midday, so "2 hours ago" is still today whenever the tests run (at 00:55 it would be yesterday's 22:55)
  const { page } = await open(t, undefined, { time: new Date(2026, 10, 18, 12, 0) });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.evaluate(() => {
    const at = m => { const d = new Date(Date.now() + m * 60000); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
    cfg.tasks[0].rem = at(-2); cfg.tasks[1].rem = at(-120); store.set('elsen_cfg', cfg);
    // Record only: newer headless Chromium rejects real notifications, which would make the app's fallback count twice.
    window.__n = [];
    ServiceWorkerRegistration.prototype.showNotification = function (a) { __n.push(a); return Promise.resolve(); };
    window.Notification = class { constructor(a) { __n.push(a); } static get permission() { return 'granted'; } };
    lastRemCheck = -1; tick();
  });
  await page.waitForTimeout(300);
  assert.equal((await page.evaluate(() => __n)).length, 1);
  assert.ok(await page.$eval('.task[data-id="t2"] .tm', e => e.classList.contains('late')));
  assert.match(await page.textContent('.task[data-id="t2"] .tm'), /^💧 0\/8 · ⏰ \d\d:\d\d$/);   // water task keeps its reminder
  await page.evaluate(() => { lastRemCheck = -1; tick(); });
  await page.waitForTimeout(200);
  assert.equal((await page.evaluate(() => __n)).length, 1, 'not sent twice');
});

test('stopwatch laps, persists, and credits time to a task', async t => {
  const { page } = await open(t);
  await page.click('.vbtn[data-v="v-sw"]');
  await page.click('#swFor .chip:has-text("Гадаад хэл")');
  await page.click('#swGo'); await page.waitForTimeout(600);
  await page.click('#swLap'); await page.waitForTimeout(300); await page.click('#swGo');
  assert.equal(await page.locator('.lap').count(), 1);
  assert.ok(await page.evaluate(() => tm[dayKey(new Date())].t1.acc > 800));
  await page.reload();
  assert.equal(await page.evaluate(() => document.querySelector('.view.on').id), 'v-sw');
  assert.equal(await page.locator('.lap').count(), 1);
});

test('food plan works offline (fallbackPlan); Claude is not asked while the AI plan is off (BUD-136 A2)', async t => {
  const { page } = await open(t);
  await page.click('.vbtn[data-v="v-food"]');
  await page.click('#quickBtn');                                       // the quick-add chips start folded (BUD-101)
  await page.click('#quick .chip:has-text("Өндөг")');
  await page.fill('#note', 'загас идэхгүй'); await page.dispatchEvent('#note', 'change');
  await page.click('#gen'); await page.waitForTimeout(200);
  const p = await page.evaluate(() => plan);
  assert.equal(p.src, 'local'); assert.equal(p.days.length, 7);
  assert.ok(!JSON.stringify(p.days).toLowerCase().includes('загас'));
  await page.evaluate(() => { window.claude = { use: async n => { if (n !== 'sample') return null; const f = async () => ({ text: '' }); f.json = async () => ({ days: [{ day: 'Даваа', breakfast: 'A', lunch: 'B', dinner: 'C', snack: 'D', workout: ['W'] }], uses: [], tips: [] }); return f; } }; });
  await page.click('#gen'); await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => plan.src), 'local', 'the AI plan is off');
  assert.equal(await page.locator('#plan .ex').count(), 0, 'no workouts while fitness is hidden');
});

test('backup downloads, restores, and can be undone', async t => {
  const { page } = await open(t, `()=>{localStorage.elsen_hist=${JSON.stringify(JSON.stringify({ [keyAgo(2)]: { t1: '08:00' } }))};localStorage.elsen_pantry='["Өндөг"]'}`);
  await prof(page, '#exportBtn');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#exportBtn')]);
  const file = path.join(os.tmpdir(), `elsen-${Date.now()}.json`); await dl.saveAs(file);
  const j = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(j.app, 'elsen-tsag'); assert.ok(j.data.elsen_cfg && j.data.elsen_hist);
  await page.evaluate(() => { localStorage.elsen_pantry = '["Мах"]'; });
  await page.reload(); await page.click('#openSet');
  await prof(page, '#importFile'); await page.setInputFiles('#importFile', file);
  await Promise.all([page.waitForNavigation(), page.click('#toastBtn')]);
  assert.equal(await page.evaluate(() => localStorage.elsen_pantry), '["Өндөг"]');
  await page.waitForSelector('#toastBtn:not([hidden])');
  await Promise.all([page.waitForNavigation(), page.click('#toastBtn')]);
  assert.equal(await page.evaluate(() => localStorage.elsen_pantry), '["Мах"]');
  fs.unlinkSync(file);
});

test('monthly stats count only days since first use', async t => {
  const hist = {}; for (let i = 1; i <= 3; i++) hist[keyAgo(i)] = { t1: '1', t2: '1', t3: '1', t4: '1', t5: '1', t6: '1' };
  const { page } = await open(t, `()=>{localStorage.elsen_hist=${JSON.stringify(JSON.stringify(hist))}}`, { query: '?v=v-stat' });
  assert.equal(await page.evaluate(() => document.querySelector('.view.on').id), 'v-stat');
  const r = await page.evaluate(() => { const today = dayKey(new Date()), [y, m] = today.split('-').map(Number); return monthSummary(y, m - 1, firstUseKey(), today); });
  const inMonth = Object.keys(hist).filter(k => k.slice(0, 7) === keyAgo(0).slice(0, 7)).length;
  assert.equal(r.full, inMonth);
  assert.equal(r.counted.length, inMonth + 1);
});

test('works offline after the first visit (service worker)', async t => {
  const { page, ctx } = await open(t);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await ctx.setOffline(true);
  await page.reload();
  assert.equal(await page.title(), 'Элсэн цаг');
  assert.equal(await page.locator('#tasks .task').count(), 6);
  assert.ok(await page.evaluate(() => document.fonts.check('16px Manrope', 'Өдөр')));
  await ctx.setOffline(false);
  // opening the privacy page must not replace the app's offline copy
  await page.goto(base + 'privacy.html?lang=en');
  assert.match(await page.textContent('article.on h1'), /Privacy/);
  await ctx.setOffline(true);
  await page.goto(base);
  assert.equal(await page.title(), 'Элсэн цаг');
  assert.equal(await page.locator('#tasks .task').count(), 6);
  await page.goto(base + 'privacy.html');
  assert.match(await page.textContent('article.on h1'), /Privacy|Нууцлал|soukromí/, 'the privacy page opens offline too');
  await ctx.setOffline(false);
});

test('phone: back button, settings scroll lock, reminder clear, keyboard, 16px fields', async t => {
  const { page } = await open(t, null, { mobile: true });
  const view = () => page.evaluate(() => document.querySelector('.view.on').id);
  const sheetOn = () => page.evaluate(() => document.getElementById('sheet').classList.contains('on'));
  // Android back: another tab → Day; Day → (would leave the app)
  await page.tap('.vbtn[data-v="v-stat"]');
  await page.tap('.vbtn[data-v="v-sw"]');
  assert.equal(await view(), 'v-sw');
  await page.goBack({ waitUntil: 'commit' }); await page.waitForFunction(() => document.getElementById('v-day').classList.contains('on'));
  // tapping Day in the bar after another tab leaves no extra history entry behind
  await page.tap('.vbtn[data-v="v-food"]'); await page.tap('.vbtn[data-v="v-day"]');
  assert.equal(await page.evaluate(() => history.state), null);
  // Settings: page behind it is pinned at its scroll position, back closes it and restores the scroll
  await page.evaluate(() => window.scrollTo(0, 300)); const y = await page.evaluate(() => scrollY);
  await page.evaluate(() => document.getElementById('openSet').click()); assert.ok(await sheetOn());  // tap() would scroll to the button first
  assert.equal(await page.evaluate(() => getComputedStyle(document.body).position), 'fixed');
  await page.goBack({ waitUntil: 'commit' }); await page.waitForFunction(() => !document.getElementById('sheet').classList.contains('on'));
  assert.equal(await page.evaluate(() => scrollY), y);
  assert.equal(await view(), 'v-day');
  // Closing with the button also removes the history entry it added
  await page.tap('#openSet'); await page.tap('#setBack');
  await page.waitForFunction(() => !(history.state && history.state.sheet));
  // Fields are 16px so iPhone does not zoom in; reminder can be cleared
  await editHabit(page, 0);
  assert.equal(await page.$eval('#heEdit .editbox input.nm', e => getComputedStyle(e).fontSize), '16px');
  const rem = page.locator('#heEdit .editbox').first().locator('input[type=time]');
  await rem.fill('09:30');
  const clr = page.locator('#heEdit .editbox').first().locator('.remclr');
  assert.ok(await clr.isVisible());
  await clr.tap();
  assert.equal(await page.evaluate(() => heDraft[0].rem), '');
  assert.ok(!(await clr.isVisible()));
  // Keyboard up → tab bar hidden
  await page.locator('.editbox input.nm').first().focus();
  assert.ok(await page.evaluate(() => document.body.classList.contains('typing')));
  await page.locator('.editbox input.nm').first().blur();
  await page.waitForFunction(() => !document.body.classList.contains('typing'));
  await page.click('#heClose');
  // iPhone launch screens exist for every <link> declared
  for (const href of await page.$$eval('link[rel=apple-touch-startup-image]', ls => ls.map(l => l.getAttribute('href'))))
    assert.ok(fs.existsSync(path.join(ROOT, href)), href);
});

test('daylight saving days (Prague: 23 h in March, 25 h in October) keep the day and the sand right', async t => {
  const { page } = await open(t, null, { tz: 'Europe/Prague' });
  const r = await page.evaluate(() => {
    cfg.dayStart = '05:00';
    const H = 3600000, b = d => { const x = dayBounds(d); return (x.end - x.start) / H; };
    const frac = d => { const x = dayBounds(d); return (d - x.start) / (x.end - x.start); };
    const fall = new Date(2026, 9, 25, 2, 59);          // 02:59 CEST, a minute later the clock shows 02:00 CET
    return {
      spring: dayKey(new Date(2026, 2, 29, 5, 30)), beforeStart: dayKey(new Date(2026, 9, 25, 4, 30)),
      // with the day starting 05:00 the 02:00 change falls in the day that began the morning before
      hSpring: b(new Date(2026, 2, 28, 12)), hFall: b(new Date(2026, 9, 24, 12)), hNormal: b(new Date(2026, 10, 15, 12)),
      grows: frac(new Date(fall.getTime() + 60000)) > frac(fall),
      week: (() => { cfg.dayStart = '00:00'; return true; })(),
    };
  });
  assert.equal(r.spring, '2026-03-29');
  assert.equal(r.beforeStart, '2026-10-24');
  assert.deepEqual([r.hSpring, r.hFall, r.hNormal], [23, 25, 24]);
  assert.ok(r.grows, 'sand never flows backwards when the clocks go back');
});

test('the clock keeps running even if one update throws; hero animates only on the Day tab', async t => {
  const { page } = await open(t);
  await page.evaluate(() => { const orig = checkTimers; let once = true; window.checkTimers = checkTimers = () => { if (once) { once = false; throw new Error('boom'); } orig(); }; });
  const a = await page.textContent('#clock');
  await page.waitForFunction(x => document.getElementById('clock').textContent !== x, a, { timeout: 3000 });
  assert.match(await page.textContent('#clock'), /^\d\d:\d\d:\d\d$/);
  assert.ok(await page.evaluate(() => (gRaf || gWait) !== 0));
  await page.click('.vbtn[data-v="v-stat"]');
  assert.equal(await page.evaluate(() => gRaf || gWait), 0);
  assert.equal(await page.evaluate(() => cfg.sandSound), false);
});

test('shift rotation: hours follow the running shift and switch every N days', async t => {
  const { page } = await open(t);
  await page.click('#openSet');
  await prof(page, '#shiftOn'); await page.check('#shiftOn', { force: true });
  assert.ok(await page.isVisible('#shiftSec')); assert.ok(!(await page.isVisible('#fixedSch')));
  assert.equal(await page.locator('#shiftList .shbox').count(), 3);
  // night shift is running since 2 days ago, rotates every 7 days
  await prof(page, '#shiftCur'); await page.selectOption('#shiftCur', '2');
  await prof(page, '#shiftFrom'); await page.fill('#shiftFrom', keyAgo(2)); await prof(page, '#shiftFrom'); await page.dispatchEvent('#shiftFrom', 'change');
  await saveProf(page);
  const r = await page.evaluate(() => {
    const k = dayKey(new Date()), now = shiftOn(k), later = shiftOn(addDays(k, 5)), before = shiftOn(addDays(k, -3));
    return { now: now.shift.name, day: now.day, later: later.shift.name, laterDay: later.day, before: before.shift.name,
      sch: sch(k), b23: blockAt(23 * 60), b12: blockAt(12 * 60), saved: JSON.parse(localStorage.elsen_cfg).shifts.on };
  });
  assert.equal(r.now, 'Шөнийн ээлж'); assert.equal(r.day, 3);
  assert.equal(r.later, 'Өглөөний ээлж'); assert.equal(r.laterDay, 1);   // wraps round to the first shift
  assert.equal(r.before, 'Оройн ээлж');
  assert.equal(r.b23, 'work'); assert.equal(r.b12, 'sleep');
  assert.ok(r.saved);
  assert.match(await page.textContent('#shiftInfo'), /Шөнийн ээлж · 3\/7/);
  // reopening settings shows the same running shift
  await page.click('#openSet');
  assert.equal(await page.inputValue('#shiftCur'), '2');
});

test('backup by copy and paste: copies all data, paste restores it, bad text is refused', async t => {
  const { page } = await open(t, `()=>{localStorage.elsen_pantry='["Өндөг"]'}`);
  await page.click('#openSet');
  await prof(page, '#copyBtn'); await page.click('#copyBtn');
  const txt = await page.evaluate(() => navigator.clipboard.readText());
  assert.equal(JSON.parse(txt).app, 'elsen-tsag');
  assert.deepEqual(JSON.parse(txt).data.elsen_pantry, ['Өндөг']);
  await page.evaluate(() => { localStorage.elsen_pantry = '["Мах"]'; });
  await prof(page, '#pasteBtn'); await page.click('#pasteBtn');
  await page.waitForFunction(x => document.getElementById('pasteIn').value === x, txt);   // picked up from the clipboard
  await prof(page, '#pasteIn'); await page.fill('#pasteIn', 'юу ч биш');
  await prof(page, '#pasteGo'); await page.click('#pasteGo');
  assert.match(await page.textContent('#toastMsg'), /нөөц биш/);
  await prof(page, '#pasteIn'); await page.fill('#pasteIn', txt);
  await prof(page, '#pasteGo'); await page.click('#pasteGo');
  await Promise.all([page.waitForNavigation(), page.click('#toastBtn')]);
  assert.equal(await page.evaluate(() => localStorage.elsen_pantry), '["Өндөг"]');
});

test('water: count cups, tap a cup, goal from settings, shown in stats', async t => {
  const { page } = await open(t);
  assert.equal(await page.locator('#cups .cup').count(), 8);
  await editHabit(page, 1);                                // the cups are in the water habit's editor (BUD-107)
  for (let i = 0; i < 3; i++) await page.click('#wPlus');
  assert.equal(await page.textContent('#wCnt'), '3');
  await page.click('#cups .cup >> nth=5');                 // fill up to the 6th cup
  assert.equal(await page.textContent('#wCnt'), '6');
  await page.click('#cups .cup >> nth=5');                 // tapping the last full cup takes one back
  assert.equal(await page.textContent('#wCnt'), '5');
  await page.click('#wMinus');
  assert.equal(await page.evaluate(() => water[dayKey(new Date())]), 4);
  await page.click('#heClose'); await page.click('#openSet'); await prof(page, '#waterGoalIn'); await page.fill('#waterGoalIn', '0'); await saveProf(page);
  assert.ok(!(await page.isVisible('#waterSec')));
  await page.click('.vbtn[data-v="v-stat"]');
  assert.match(await page.textContent('#dayInfo'), /💧 4 аяга ус/);
  assert.match(await page.textContent('#moreTiles'), /Ус · өдрийн дундаж\s*4/);
});

test('task amounts: log km on a task, shown in day details and month total', async t => {
  const { page } = await open(t);
  let eb = await editHabit(page, 3);
  await eb.locator('input.unit').fill('км');   // "Алхах 30 минут"
  await saveHabit(page);
  const card = page.locator('#tasks .task').nth(3), day = page.locator('#heDay');
  await editHabit(page, 3);                      // the amount is logged in the habit's editor (BUD-107)
  await day.locator('.tqty').click();
  await day.locator('.tqin').fill('5,5');                 // comma works as a decimal point
  await day.locator('.tqin').press('Enter');
  assert.equal(await day.locator('.tqty').textContent(), '5.5 км');
  await page.click('#heClose');
  assert.equal(await page.evaluate(() => (qty[dayKey(new Date())] || {}).t4), 5.5);
  assert.equal(await card.locator('.box').getAttribute('aria-checked'), 'false');   // logging an amount does not tick the task
  await page.click('.vbtn[data-v="v-stat"]');
  assert.match(await page.textContent('#dayInfo'), /5\.5 км/);
  assert.match(await page.textContent('#perTask'), /Нийт 5\.5 км · 1 өдөр/);
  // clearing the field removes it
  await page.click('.vbtn[data-v="v-day"]'); await editHabit(page, 3);
  await day.locator('.tqty').click(); await day.locator('.tqin').fill(''); await day.locator('.tqin').press('Enter');
  assert.equal(await day.locator('.tqty').textContent(), '+ км');
});

test('evening review: from an hour before bed (23:00 → 22:00), one tap, the line after it; saved and in stats', async t => {
  const day = new Date(); day.setHours(21, 30, 0, 0);
  const { page: p1 } = await open(t, null, { time: day });
  assert.ok(!(await p1.isVisible('#reviewSec')));
  const eve = new Date(); eve.setHours(22, 30, 0, 0);
  const { page } = await open(t, null, { time: eve });
  await showCard(page, 'reviewSec');
  assert.equal(await page.textContent('#reviewSec h2'), '🌙 Оройн 1 минут');
  assert.ok(await page.isHidden('#revNote'));                                    // one tap is enough
  await page.click('#rates button >> nth=3');
  assert.ok(await page.isVisible('#revNote'));
  await page.fill('#revNote', 'Гүйлт сайхан байлаа');
  await page.press('#revNote', 'Enter');
  const r = await page.evaluate(() => review[dayKey(new Date())]);
  assert.deepEqual(r, { r: 4, n: 'Гүйлт сайхан байлаа' });
  assert.equal(await page.getAttribute('#rates button >> nth=3', 'aria-checked'), 'true');
  await page.click('.vbtn[data-v="v-stat"]');
  assert.match(await page.textContent('#dayInfo'), /4\/5 · «Гүйлт сайхан байлаа»/);
  assert.match(await page.textContent('#moreTiles'), /Өдрийн үнэлгээ\s*4\.0/);
});

test('morning minute: from waking for 4 hours, "the one important thing" stays for the day and can be ticked; follows shifts', async t => {
  const cfg = { dayStart: '00:00', v: 2, onboarded: true, sleepS: '23:00', sleepE: '07:00', tasks: [] };
  const { page } = await open(t, `()=>{localStorage.elsen_cfg=${JSON.stringify(JSON.stringify(cfg))}}`, { time: new Date(2026, 10, 18, 6, 30) });
  await go(page, 'v-read');                                                      // BUD-107: the morning card is in 📖
  assert.ok(await page.isHidden('#morning'));                                    // before waking
  await page.clock.setFixedTime(new Date(2026, 10, 18, 7, 5)); await page.evaluate(() => tick());
  assert.ok(await page.isVisible('#morning'));
  await page.fill('#amIn', 'Тайлангаа дуусгах'); await page.click('#amSave');
  assert.equal(await page.textContent('#amText'), '🎯 Тайлангаа дуусгах');
  await page.click('#amFocus');
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.elsen_focus)), { '2026-11-18': { t: 'Тайлангаа дуусгах', d: true } });
  await page.clock.setFixedTime(new Date(2026, 10, 18, 16, 0)); await page.evaluate(() => tick());
  assert.ok(await page.isVisible('#amShow'));                                    // answered: stays all day
  await page.clock.setFixedTime(new Date(2026, 10, 19, 12, 0)); await page.evaluate(() => tick());
  assert.ok(await page.isHidden('#morning'));                                    // next day, 5 h after waking, nothing written
  await page.click('#amLesson').catch(() => {});
  // the times follow the plan: reminders at waking and an hour before bed (iOS app plans them)
  assert.deepEqual(await page.evaluate(() => [eveningNow(new Date(2026, 10, 19, 21, 59)), eveningNow(new Date(2026, 10, 19, 22, 1))]), [false, true]);
  assert.ok(await page.evaluate(() => DATA_KEYS.includes('elsen_focus')));
});

test('first week: one small new thing a day, day 3 warns about days 3–4; the 7-day pledge gives a badge', async t => {
  const cfg = { dayStart: '00:00', v: 2, onboarded: true, tasks: [{ id: 'a', name: 'Ном унших', start: '2026-11-16' }] };
  const hist = { '2026-11-16': { a: '08:00' }, '2026-11-17': { a: '08:00' } };     // first used on the 16th → the 18th is day 3
  const { page } = await open(t, `()=>{localStorage.elsen_cfg=${JSON.stringify(JSON.stringify(cfg))};localStorage.elsen_hist=${JSON.stringify(JSON.stringify(hist))}}`,
    { time: new Date(2026, 10, 18, 12, 0) });
  await go(page, 'v-read');                                                      // BUD-107: in 📖
  assert.ok(await page.isVisible('#journey'));
  assert.equal(await page.textContent('#journey .jk'), 'Эхний 7 хоног · 3/7');
  assert.match(await page.textContent('#journey'), /урам хугарч магадгүй/);
  await page.locator('#journey .btn', { hasText: 'Ойлголоо' }).click();
  assert.ok(await page.isHidden('#journey h3 >> nth=1').catch(() => true));
  // the pledge is still offered; take it
  await page.locator('#journey .btn', { hasText: 'Би амлаж байна' }).click();
  assert.equal(await page.evaluate(() => journey.pledge.start), '2026-11-18');
  await go(page, 'v-day'); await page.locator('#tasks .task').first().locator('.box').click(); await go(page, 'v-read');   // today done
  assert.match(await page.textContent('#journey h3'), /1\/7/);
  // six more kept days → kept, badge
  await page.evaluate(() => { for (let i = 1; i <= 6; i++) (hist[addDays('2026-11-18', i)] = { a: '08:00' }); store.set('elsen_hist', hist); });
  await page.clock.setFixedTime(new Date(2026, 10, 24, 12, 0)); await page.evaluate(() => { tick(); renderTasks(); });
  assert.match(await page.textContent('#journey h3'), /7 хоногийн амлалт биелсэн/);
  assert.equal(await page.evaluate(() => journey.pledge.done), '2026-11-24');
  await page.click('.vbtn[data-v="v-stat"]');
  assert.match(await page.textContent('#badges'), /7 хоногийн амлалт/);
  // a missed day breaks it; it can start again
  // (two missed days a month are covered by rest days, as for streaks; the third breaks it)
  await page.evaluate(() => { journey.pledge = { start: '2026-11-20' }; ['2026-11-21', '2026-11-22', '2026-11-23'].forEach(k => delete hist[k]); store.set('elsen_hist', hist); renderJourney(); });
  assert.ok((await page.evaluate(() => pledgeState())).broken);
  assert.ok(await page.isHidden('#journey'));                                     // after the first week a broken pledge isn't pushed
  // an old user sees no first-week card
  const { page: old } = await open(t, `()=>{localStorage.elsen_cfg=${JSON.stringify(JSON.stringify(cfg))};localStorage.elsen_hist=JSON.stringify({'2026-01-05':{a:'08:00'}})}`, { time: new Date(2026, 10, 18, 12, 0) });
  assert.ok(await old.isHidden('#journey'));
  assert.ok(await page.evaluate(() => DATA_KEYS.includes('elsen_journey')));
});

test('word of the hour: a new word each hour on the topic of the day; tapping shows the meaning and adds it to review (1, 3, 7… days)', async t => {
  const cfg = { dayStart: '00:00', v: 2, onboarded: true, lang: 'mn', wordLang: 'en',
    tasks: [{ id: 'l', name: 'Шинэ үг цээжлэх', lib: 'lw', start: '2026-11-01' }] };
  const { page } = await open(t, `()=>{localStorage.elsen_cfg=${JSON.stringify(JSON.stringify(cfg))}}`, { time: new Date(2026, 10, 18, 9, 5) });
  await showCard(page, 'lesson');                          // the word lives in the lesson card (BUD-101)
  assert.ok(await page.isVisible('#word'));
  const w1 = await page.textContent('#wordW');
  assert.match(await page.textContent('#wordP'), /^\/.+\/$/);                          // IPA
  assert.ok(await page.isHidden('#wordM'));                                           // try to remember first
  await page.click('#wordBtn');
  assert.ok(await page.isVisible('#wordM'));
  const e = await page.evaluate(w => findWord(w), w1);
  assert.equal(await page.evaluate(() => document.querySelector('#wordM').firstChild.textContent), e[2]);   // meaning in Mongolian
  assert.deepEqual(await page.evaluate(w => words.en[w], w1), { s: 0, d: '2026-11-19' });
  // the next hour brings another word
  await page.clock.setFixedTime(new Date(2026, 10, 18, 10, 5)); await page.evaluate(() => tick());
  assert.notEqual(await page.textContent('#wordW'), w1);
  // tomorrow it is due: known → in 1 day, then 3; not known → back to tomorrow
  await page.clock.setFixedTime(new Date(2026, 10, 19, 9, 0)); await page.evaluate(() => tick());
  await showCard(page, 'lesson');                          // a new day: yesterday's closed cards are back
  assert.equal(await page.textContent('#revOpen'), '🔁 Давтах үг: 1');
  await page.click('#revOpen'); await page.click('#wordRev .wbody');
  await page.locator('#wordRev .btn', { hasText: 'Мэдсэн' }).click();
  assert.deepEqual(await page.evaluate(w => words.en[w], w1), { s: 1, d: '2026-11-20' });
  await page.evaluate(w => gradeWord(w, true), w1);
  assert.deepEqual(await page.evaluate(w => words.en[w], w1), { s: 2, d: '2026-11-22' });
  await page.evaluate(w => gradeWord(w, false), w1);
  assert.deepEqual(await page.evaluate(w => words.en[w], w1), { s: 0, d: '2026-11-20' });
  // 10 reviews in a day tick the language habit
  await page.evaluate(w => { for (let i = 0; i < 7; i++) gradeWord(w, true); }, w1);
  assert.equal(await page.evaluate(() => words.rev['2026-11-19']), 10);
  assert.ok(await page.evaluate(() => !!hist['2026-11-19'].l));
  // stats and reminders carry it; off when no language is chosen
  await page.click('.vbtn[data-v="v-stat"]');
  assert.match(await page.textContent('#moreTiles'), /Сурсан үг\s*1/);
  assert.match(await page.evaluate(() => wordLine(new Date(2026, 10, 19, 18, 0))), /^🗣 \S/);
  await page.evaluate(() => { cfg.wordLang = ''; renderWord(); });
  assert.ok(await page.isHidden('#word'));
  assert.ok(await page.evaluate(() => DATA_KEYS.includes('elsen_words')));
});

test('words: 10 topics × 50 words (500) in English and Czech, every entry complete, no word twice', () => {
  const W = new Function(fs.readFileSync(path.join(ROOT, 'words.js'), 'utf8') + ';return WORDS')();
  for (const l of ['en', 'cs']) {
    assert.deepEqual(Object.keys(W[l]).sort(), Object.keys(W.topics).sort());
    for (const [tp, list] of Object.entries(W[l])) {
      assert.equal(list.length, 50, `${l}/${tp}`);
      for (const e of list) assert.ok(e.length === 5 && e.every(x => typeof x === 'string' && x.trim()), `${l}/${tp}/${e[0]}`);
      assert.equal(new Set(list.map(e => e[0])).size, list.length, `${l}/${tp} duplicates`);
    }
    const all = Object.values(W[l]).flat().map(e => e[0]);
    assert.equal(all.length, 500); assert.equal(new Set(all).size, 500, `${l}: a word in two topics`);
    for (const e of Object.values(W[l]).flat()) assert.match(e[1], l === 'en' ? /^\/.+\/$/ : /^\[.+\]$/, `${l}/${e[0]} pronunciation`);
  }
});

test('sleep log: times give the duration, 7-day average, stats', async t => {
  const prev = { [keyAgo(1)]: { s: '22:00', w: '06:00' }, [keyAgo(2)]: { s: '00:30', w: '07:30' }, [keyAgo(9)]: { s: '20:00', w: '10:00' } };
  const { page } = await open(t, `()=>{localStorage.elsen_sleep=${JSON.stringify(JSON.stringify(prev))}}`);
  await page.click('.vbtn[data-v="v-stat"]');              // sleep lives in Statistics (BUD-101)
  await page.fill('#slS', '23:30'); await page.dispatchEvent('#slS', 'change');
  assert.equal(await page.textContent('#slDur'), '');                // only one time so far: no lone dash (BUD-136)
  await page.fill('#slW', '06:45'); await page.dispatchEvent('#slW', 'change');
  assert.equal(await page.textContent('#slDur'), '7ц 15м');           // across midnight
  // 7 h 15 m, 8 h, 7 h → 7 h 25 m; the night 9 days ago is outside the week
  assert.equal(await page.textContent('#slAvg'), '7 хоногт дунджаар 7ц 25м');
  assert.ok(!(await page.isVisible('#slNow')));
  assert.match(await page.textContent('#dayInfo'), /😴 7ц 15м \(23:30–06:45\)/);
  assert.match(await page.textContent('#moreTiles'), /Нойр · дундаж/);
});

test('weekly report (BUD-107: in 📊 only): best day, weak task, totals', async t => {
  // a fixed Sunday evening; data for the Monday..Sunday before it
  const sun = new Date(2026, 10, 15, 21, 0, 0);
  const { page } = await open(t, null, { time: sun });
  await page.evaluate(() => {
    const mon = '2026-11-09', all = { t1: '1', t2: '1', t3: '1', t4: '1', t5: '1', t6: '1' };
    hist['2026-10-20'] = { t1: '1' };                                    // past the first 7 days (BUD-136 A2)
    for (let i = 0; i < 7; i++) { const k = addDays(mon, i); snap[k] = cfg.tasks.map(x => x.id); hist[k] = { ...all }; }
    delete hist['2026-11-11'].t5; delete hist['2026-11-12'].t5; delete hist['2026-11-12'].t2;   // Wed, Thu miss some
    cfg.tasks[3].unit = 'км'; qty['2026-11-10'] = { t4: 4 }; qty['2026-11-13'] = { t4: 6.5 };
    water['2026-11-09'] = 6; water['2026-11-10'] = 8;
    renderTasks();
  });
  assert.equal(await page.locator('#wkDay, #wkDaySec').count(), 0, 'no week card on the Day screen');
  await page.click('.vbtn[data-v="v-stat"]');
  const txt = await page.textContent('#wkStat');
  assert.match(txt, /93%/);                                   // 39 of 42
  assert.match(txt, /5 өдөр бүгдийг биелүүлсэн/);
  assert.match(txt, /Анхаарах дадал: Ном унших 30 минут 5\/7 өдөр/);
  assert.match(txt, /Алхах 30 минут: 10\.5 км/);
  assert.match(txt, /Ус дунджаар 7 аяга/);
  assert.equal(await page.locator('#wkStat .wbars i.full').count(), 5);
  assert.ok(await page.isDisabled('#wkNext'));
});

test('food tab follows the shift schedule: this week\'s shifts, meal times per day, told to the generator', async t => {
  // Wednesday; morning shift Mon–Sat... rotation every 7 days starting Monday 2026-11-09 with night shift
  const { page } = await open(t, null, { time: new Date(2026, 10, 11, 10, 0, 0) });
  await page.evaluate(() => {
    cfg.shifts = { ...cfg.shifts, on: true, every: 7, cur: 2, from: '2026-11-09' };   // night shift this week
    store.set('elsen_cfg', cfg); drawBar(); renderFoodShift(); renderPlan();
  });
  await page.click('.vbtn[data-v="v-food"]');
  assert.ok(!(await page.isVisible('#shiftRow')));
  assert.match(await page.textContent('#shiftAuto'), /Да–Ня Шөнийн ээлж/);
  await page.click('#gen');
  await page.waitForSelector('#plan .meal');
  const labels = await page.$$eval('#plan .meal .k', ks => ks.map(k => k.textContent));
  // night shift: wake 15:00, work 22:00–06:00
  assert.deepEqual(labels.slice(0, 3), ['Сэрээд · 15:30', 'Ажлын өмнө · 21:00', 'Ажил дээр · 02:00']);
  assert.doesNotMatch(await page.textContent('#plan'), /Шөнийн ээлжинд хүнд хоолноос/, 'tips hidden (BUD-136 A2)');
  assert.ok(await page.evaluate(() => plan.tips.some(x => /Шөнийн ээлжинд хүнд хоолноос/.test(x))), 'the plan still has them');
  assert.match(await page.evaluate(() => { const f = foodShiftInfo(); return planPrompt({ ...foodCfg, ...f, shiftDetail: f.detail, pantry: [] }); }),
    /Да–Ня: Шөнийн ээлж \(ажил 22:00–06:00, унтах 08:00–15:00\)/);
  // a morning schedule gives breakfast, at work, evening
  assert.deepEqual(await page.evaluate(() => mealTimes({ sleepS: 22 * 60, sleepE: 5 * 60, workS: 6 * 60, workE: 14 * 60 }).slice(0, 3)),
    ['Сэрээд · 05:30', 'Ажил дээр · 10:00', 'Орой · 19:00']);
  // shifts off → the manual choice is back
  await page.evaluate(() => { cfg.shifts.on = false; renderFoodShift(); });
  assert.ok(await page.isVisible('#shiftRow'));
});

test('"Ус уух 8 аяга" follows the water counter: taps add cups, it ticks itself at the goal', async t => {
  const { page } = await open(t);
  const card = page.locator('#tasks .task').nth(1);
  assert.equal(await page.evaluate(() => cfg.tasks[1].link), 'water');       // linked automatically by its name
  assert.equal(await page.evaluate(() => cfg.waterGoal), 8);
  await card.locator('.box').click(); await card.locator('.box').click();
  assert.equal(await page.textContent('#wCnt'), '2');                         // ☐ on the water task = one cup
  assert.match(await card.locator('.tm').textContent(), /💧 2\/8/);
  assert.equal(await card.locator('.box').getAttribute('aria-checked'), 'false');
  await editHabit(page, 1);                                                   // its editor: cups and −/+
  await page.click('#cups .cup >> nth=7');                                    // 8 cups
  assert.equal(await card.locator('.box').getAttribute('aria-checked'), 'true');
  assert.ok(await page.evaluate(() => !!hist[dayKey(new Date())].t2));
  await page.click('#wMinus');                                                // back under the goal → not done
  assert.equal(await card.locator('.box').getAttribute('aria-checked'), 'false');
  // unlink in its editor: the task becomes an ordinary tick box again, and stays unlinked after reload
  await page.locator('#heEdit label.wl input').uncheck();
  await saveHabit(page);
  await card.locator('.box').click();
  assert.equal(await card.locator('.box').getAttribute('aria-checked'), 'true');
  assert.equal(await page.textContent('#wCnt'), '7');
  await page.reload();
  assert.equal(await page.evaluate(() => cfg.tasks[1].link), '');
});

test('data safety: a full copy is kept before the format upgrade; unknown fields and removed habits are never lost', async t => {
  const old = { dayStart: '00:00', sleepS: '23:00', sleepE: '07:00', workS: '09:00', workE: '18:00',
    tasks: [{ id: 't1', name: 'Гадаад хэл', future: { x: 1 } }, { id: 't5', name: 'Ном унших 30 минут' }] };
  const hist = { [keyAgo(2)]: { t1: '08:00', t5: '21:00' }, [keyAgo(1)]: { t5: '20:00' } };
  const { page } = await open(t, `()=>{localStorage.elsen_cfg=${JSON.stringify(JSON.stringify(old))};localStorage.elsen_hist=${JSON.stringify(JSON.stringify(hist))};localStorage.elsen_undo='"keep me out"'}`, { moveX: true });
  // untouched copy of the old data, made once, before anything was rewritten
  const pre = await page.evaluate(() => JSON.parse(localStorage.elsen_premig_v1));
  assert.deepEqual(JSON.parse(pre.data.elsen_cfg), old);
  assert.deepEqual(JSON.parse(pre.data.elsen_hist), hist);
  assert.ok(!('elsen_undo' in pre.data));
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.elsen_cfg).v), 2);
  // a field this version doesn't know survives load and a save in Settings
  await page.click('#openSet'); await saveProf(page);
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.elsen_cfg).tasks[0].future), { x: 1 });
  // removing a habit archives it: its history and its row in Stats stay
  await editHabit(page, 1); await page.click('#heDel');
  assert.equal(await page.locator('#tasks .task').count(), 1);
  // "Буцаах" brings it back as it was, then delete it again
  assert.equal(await page.textContent('#toastBtn'), 'Буцаах'); await page.click('#toastBtn');
  assert.deepEqual(await page.evaluate(() => [cfg.tasks.map(x => x.id), cfg.archive.length]), [['t1', 't5'], 0]);
  await editHabit(page, 1); await page.click('#heDel');
  const c = await page.evaluate(() => JSON.parse(localStorage.elsen_cfg));
  assert.deepEqual(c.archive.map(x => [x.id, x.name]), [['t5', 'Ном унших 30 минут']]);
  assert.deepEqual(JSON.parse(await page.evaluate(() => localStorage.elsen_hist))[keyAgo(1)], { t5: '20:00' });
  await page.reload();
  const copy = await page.evaluate(() => localStorage.elsen_premig_v1);
  assert.equal(JSON.parse(copy).at, pre.at);                                   // made once, never replaced
  if (keyAgo(2).slice(0, 7) === keyAgo(0).slice(0, 7)) {
    await page.click('.vbtn[data-v="v-stat"]');
    assert.match(await page.textContent('#perTask'), /Ном унших 30 минут · архив/);
  }
});

test('habits: own streak per habit, frequency (daily / N a week / weekdays), days off never break a streak', async t => {
  // Wednesday 2026-11-18, noon. Read: every day. Run: Mon/Wed/Fri. Swim: 2 a week. Journal: every day, missed Monday.
  const K = d => `2026-${d}`;
  const cfg = { dayStart: '00:00', sleepS: '23:00', sleepE: '07:00', workS: '09:00', workE: '18:00', v: 2, tasks: [
    { id: 'r', name: 'Ном унших', start: K('10-01') },
    { id: 'g', name: 'Гүйх', freq: { t: 'days', d: [1, 3, 5] }, start: K('10-01') },
    { id: 's', name: 'Усанд сэлэх', freq: { t: 'week', n: 2 }, start: K('10-01') },
    { id: 'j', name: 'Тэмдэглэл', start: K('10-01') }] };
  const hist = {};
  const add = (k, ...ids) => { hist[k] = hist[k] || {}; ids.forEach(i => hist[k][i] = '08:00'); };
  for (let d = 1; d <= 17; d++) add(K(`11-${String(d).padStart(2, '0')}`), 'r');          // read 1–17 Nov
  add(K('11-14'), 'j'); add(K('11-15'), 'j'); add(K('11-17'), 'j');                     // journal: Mon 16 missed
  add(K('11-09'), 'g'); add(K('11-11'), 'g'); add(K('11-13'), 'g'); add(K('11-16'), 'g'); // runs on Mon/Wed/Fri only
  add(K('11-04'), 's'); add(K('11-06'), 's'); add(K('11-10'), 's'); add(K('11-14'), 's'); add(K('11-17'), 's');
  const { page } = await open(t, `()=>{localStorage.elsen_cfg=${JSON.stringify(JSON.stringify(cfg))};localStorage.elsen_hist=${JSON.stringify(JSON.stringify(hist))}}`,
    { time: new Date(2026, 10, 18, 12, 0) });
  // the habit's line without its rest button
  const line = i => page.locator('#tasks .task').nth(i).locator('.st').evaluate(e => [...e.childNodes].filter(n => n.nodeName !== 'BUTTON').map(n => n.textContent).join('').replace(/ · $/, ''));
  const fire = i => page.evaluate(i => streakOf(cfg.tasks[i], dayKey(new Date())), i);   // BUD-107: the streak is in 📊, not on the row
  assert.equal(await fire(0), 17); assert.equal(await line(0), '');              // today not done yet: doesn't break it
  assert.equal(await fire(1), 4); assert.equal(await line(1), 'Да·Лх·Ба');       // Tue/Thu/Sat/Sun are not run days
  assert.equal(await fire(2), 5); assert.equal(await line(2), await page.evaluate(() => freqText(cfg.tasks[2].freq)));   // weeks of 2+ in a row
  assert.equal(await fire(3), 1);                                               // Monday (a due day) missed: only Tuesday counts
  // 66-day path: started 1 Oct → 18 Nov is day 49
  const pw = page.locator('#tasks .task').nth(0).locator('.pw');
  assert.equal(await pw.locator('span').textContent(), '49/66');
  assert.equal(await pw.getAttribute('aria-label'), '66 хоногийн замын 49 дэх өдөр');
  assert.equal(Math.round(parseFloat(await pw.locator('i').evaluate(e => e.style.width))), 74);
    // tick reading: it becomes "18 дахь өдөр"
  await page.locator('#tasks .task').nth(0).locator('.box').click();
  assert.equal(await fire(0), 18);
  // the day's score: fixed habits due today; "2 a week" counts only on a day it's done
  assert.equal(String(await page.evaluate(() => scoreFor(dayKey(new Date())).tot)), '3');
  assert.deepEqual(await page.evaluate(() => snap[dayKey(new Date())]), ['r', 'g', 'j']);
  // Thursday: running is not due — shown dimmed, not in the count, still tickable as an extra
  await page.clock.setFixedTime(new Date(2026, 10, 19, 12, 0)); await page.evaluate(() => tick());
  const run = page.locator('#tasks .task').nth(1);
  assert.match(await run.getAttribute('class'), /\boff\b/);
  assert.match(await line(1), /Өнөөдөр биш · Да·Лх·Ба/);
  assert.equal(String(await page.evaluate(() => scoreFor(dayKey(new Date())).tot)), '2');
  await run.locator('.box').click();
  assert.equal(String(await page.evaluate(() => scoreFor(dayKey(new Date())).tot)), '3');                  // done on an extra day → counts that day
  // the habit's editor (long press): frequency saves weekdays and "N a week"
  const box = (await editHabit(page, 0)).first();
  await box.locator('.fq:not(.dose):not(.after):not(.mini):not(.where) select').selectOption('week');
  await box.locator('.fq:not(.dose):not(.after):not(.mini):not(.where) input').fill('4');
  await saveHabit(page);
  await (await editHabit(page, 3)).locator('.fq select').first().selectOption('days');
  await saveHabit(page);
  const saved = await page.evaluate(() => JSON.parse(localStorage.elsen_cfg).tasks.map(x => x.freq));
  assert.deepEqual(saved, [{ t: 'week', n: 4 }, { t: 'days', d: [1, 3, 5] }, { t: 'week', n: 2 }, { t: 'days', d: [1, 3, 5] }]);
});

test('66-day path: finished habits show it, a new habit starts at day 1', async t => {
  const cfg = { dayStart: '00:00', sleepS: '23:00', sleepE: '07:00', workS: '09:00', workE: '18:00', v: 2,
    tasks: [{ id: 'a', name: 'Хуучин', start: '2026-08-01' }] };
  const { page } = await open(t, `()=>{localStorage.elsen_cfg=${JSON.stringify(JSON.stringify(cfg))}}`, { time: new Date(2026, 10, 18, 12, 0) });
  const pw = page.locator('#tasks .task').nth(0).locator('.pw');
  assert.equal(await pw.locator('span').textContent(), '66 ✓');
  assert.match(await pw.getAttribute('class'), /\bfin\b/);
  await page.click('#libPlus'); await page.fill('#addIn', 'Шинэ дадал'); await page.press('#addIn', 'Enter');
  assert.equal(await page.locator('#tasks .task').nth(1).locator('.pw span').textContent(), '1/66');
  assert.equal(await page.evaluate(() => cfg.tasks[1].start), '2026-11-18');
});

test('rest days: two a month per habit keep the streak; chosen with a button or covering a missed day', async t => {
  // Wednesday 18 Nov. Reading done 1–17 Nov except 10 and 12 (missed: covered by the 2 rests of November).
  const cfg = { dayStart: '00:00', sleepS: '23:00', sleepE: '07:00', workS: '09:00', workE: '18:00', v: 2,
    tasks: [{ id: 'r', name: 'Ном унших', start: '2026-11-01' }, { id: 'j', name: 'Тэмдэглэл', start: '2026-11-01' }] };
  const hist = {};
  for (let d = 1; d <= 17; d++) if (d !== 10 && d !== 12) hist[`2026-11-${String(d).padStart(2, '0')}`] = { r: '08:00', j: '09:00' };
  hist['2026-11-10'] = { j: '09:00' }; hist['2026-11-12'] = { j: '09:00' };
  const { page } = await open(t, `()=>{localStorage.elsen_cfg=${JSON.stringify(JSON.stringify(cfg))};localStorage.elsen_hist=${JSON.stringify(JSON.stringify(hist))}}`,
    { time: new Date(2026, 10, 18, 12, 0) });
  const row = i => page.locator('#tasks .task').nth(i);
  const fire = i => page.evaluate(i => streakOf(cfg.tasks[i], dayKey(new Date())), i);   // BUD-107: the streak is in 📊, not on the row
  assert.equal(await fire(0), 15); assert.equal(await row(0).locator('.st').textContent(), '');
  await editHabit(page, 0); assert.equal(await page.locator('#heDay .rbtn').count(), 0, '2 missed days covered: no rest left'); await page.click('#heClose');
  assert.match(await page.textContent('#streak'), /\b15\b/);                       // whole-day streak survives too (rest days don't add)
  // journal has both rests left: rest today (from its editor) → out of today's count, streak kept, can be undone
  await editHabit(page, 1);
  assert.equal(await page.textContent('#heDay .rbtn'), '☾ Амрах 2/2');
  assert.equal(String(await page.evaluate(() => scoreFor(dayKey(new Date())).tot)), '2');
  await page.click('#heDay .rbtn');
  assert.match(await row(1).getAttribute('class'), /\brest\b/);
  assert.equal(await page.textContent('#heDay .rbtn'), 'Амрах өдрийг цуцлах');
  await page.click('#heClose');
  assert.match(await row(1).locator('.st').textContent(), /^☾ Амрах өдөр/); assert.equal(await fire(1), 17);
  assert.equal(String(await page.evaluate(() => scoreFor(dayKey(new Date())).tot)), '1');
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.elsen_rest)), { '2026-11-18': ['j'] });
  assert.ok(await page.evaluate(() => DATA_KEYS.includes('elsen_rest')));          // in backups
  // next day: the rest day didn't break the streak; one rest left this month
  await page.clock.setFixedTime(new Date(2026, 10, 19, 12, 0)); await page.evaluate(() => tick());
  assert.equal(await fire(1), 17);
  await editHabit(page, 1); assert.equal(await page.textContent('#heDay .rbtn'), '☾ Амрах 1/2'); await page.click('#heClose');
  // a third missed day in the month breaks it: miss the 19th and 20th, look on the 21st
  await page.clock.setFixedTime(new Date(2026, 10, 21, 12, 0)); await page.evaluate(() => tick());
  assert.equal(await fire(1), 0);
  // ticking a habit on a picked rest day clears the rest
  await page.evaluate(() => { setRest(cfg.tasks[0], dayKey(new Date()), true); renderTasks(); });
  await row(0).locator('.box').click();
  assert.equal(await page.evaluate(() => restPicked(cfg.tasks[0], dayKey(new Date()))), false);
});

test('2-minute version: a busy day keeps the streak; full and small are told apart; set in Settings', async t => {
  const cfg = { dayStart: '00:00', sleepS: '23:00', sleepE: '07:00', workS: '09:00', workE: '18:00', v: 2,
    tasks: [{ id: 'r', name: 'Ном унших', start: '2026-11-01', mini: 'Ганц хуудас' }, { id: 'w', name: 'Алхах', start: '2026-11-01' }] };
  const hist = {};
  for (let d = 1; d <= 17; d++) hist[`2026-11-${String(d).padStart(2, '0')}`] = { r: '08:00', w: '18:00' };
  const { page } = await open(t, `()=>{localStorage.elsen_cfg=${JSON.stringify(JSON.stringify(cfg))};localStorage.elsen_hist=${JSON.stringify(JSON.stringify(hist))}}`,
    { time: new Date(2026, 10, 18, 12, 0) });
  const row = i => page.locator('#tasks .task').nth(i);
  const fire = i => page.evaluate(i => streakOf(cfg.tasks[i], dayKey(new Date())), i);   // BUD-107: the streak is in 📊, not on the row
  // a tap on the row = full; its editor (long press) has "⚡ 2 мин" = the smallest version
  await editHabit(page, 0);
  assert.equal(await page.textContent('#heDay .mbtn'), '⚡ 2 мин · Ганц хуудас');
  await page.click('#heDay .mbtn');
  assert.match(await row(0).getAttribute('class'), /\bdone\b.*\bmini\b/);
  assert.equal(await page.textContent('#heDay .mbtn'), '↑ Бүтэн');
  await page.click('#heClose');
  assert.match(await row(0).locator('.st').textContent(), /^⚡ Ганц хуудас$/); assert.equal(await fire(0), 18);   // the streak goes on
  assert.equal(String(await page.evaluate(() => scoreFor(dayKey(new Date())).c)), '1');
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.elsen_mini)), { '2026-11-18': { r: 1 } });
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.elsen_hist)['2026-11-18'].r), '12:00');   // hist keeps its format
  // stats: the day shows ⚡, the habit tells full from small
  await page.click('.vbtn[data-v="v-stat"]');
  assert.match(await page.locator('#dayInfo .di.mini').textContent(), /⚡Ном унших · 2 мин/);
  assert.match(await page.locator('#perTask .pt').first().textContent(), /⚡ 17 нь бүтэн, 1 нь 2 мин/);
  await page.click('.vbtn[data-v="v-day"]');
  // "↑ Бүтэн" turns it into a full day; untick clears the mark too
  await editHabit(page, 0); await page.click('#heDay .mbtn');
  assert.doesNotMatch(await row(0).getAttribute('class'), /\bmini\b/);
  assert.match(await row(0).getAttribute('class'), /\bdone\b/);
  assert.equal(await page.locator('#heDay .mbtn').count(), 0); await page.click('#heClose');
  await editHabit(page, 1); await page.click('#heDay .mbtn'); await page.click('#heClose'); await row(1).locator('.box').click();
  assert.doesNotMatch(await row(1).getAttribute('class'), /\bdone\b/);
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.elsen_mini)), {});
  // next day without the smallest version marked: a mini day still counts for the streak
  await editHabit(page, 1); await page.click('#heDay .mbtn'); await page.click('#heClose');
  await page.clock.setFixedTime(new Date(2026, 10, 19, 12, 0)); await page.evaluate(() => tick());
  assert.equal(await fire(1), 18);
  // set in the habit's editor, kept in backups
  const mi = (await editHabit(page, 1)).locator('.fq.mini input');
  assert.equal(await mi.getAttribute('placeholder'), '2 мин: ганц хуудас унших');
  await mi.fill('  5 минут алхах  ');
  await saveHabit(page);
  assert.equal(await page.evaluate(() => cfg.tasks[1].mini), '5 минут алхах');
  assert.ok(await page.evaluate(() => DATA_KEYS.includes('elsen_mini')));
});

test('when, where, after what (BUD-107: never asked): set in the habit\'s editor, shown on the card and in the reminder', async t => {
  const { page } = await open(t, `()=>{localStorage.elsen_cfg=${JSON.stringify(JSON.stringify({ dayStart: '00:00', v: 2, tasks: [{ id: 'a', name: 'Ном унших' }, { id: 'b', name: 'Гүйх', ask: 1 }] }))}}`,
    { time: new Date(2026, 10, 18, 12, 0) });
  const row = i => page.locator('#tasks .task').nth(i);
  assert.equal(await page.locator('#tasks .plan').count(), 0, 'no question, not even for a habit that was waiting for one');
  // a new habit from "+" and one from Settings: no question either
  await page.click('#libPlus'); await page.fill('#addIn', 'Бясалгал'); await page.press('#addIn', 'Enter');
  await page.click('#libPlus'); await page.fill('#addIn', 'Иога'); await page.press('#addIn', 'Enter');
  assert.equal(await page.locator('#tasks .task').count(), 4); assert.equal(await page.locator('#tasks .plan').count(), 0);
  assert.ok(await page.evaluate(() => cfg.tasks.slice(2).every(t => !('ask' in t))));
  // "after" and "where" in the habit's editor show on the card and in the reminder
  await (await editHabit(page, 1)).locator('.fq.where input').fill('Цэцэрлэгт хүрээлэнд'); await saveHabit(page);
  assert.match(await row(1).locator('.st').textContent(), /📍 Цэцэрлэгт хүрээлэнд/);
  await page.evaluate(() => { cfg.tasks[1].after = 'Ажлаас ирсний'; renderTasks() });
  assert.match(await row(1).locator('.st').textContent(), /^🔗 Ажлаас ирсний дараа · 📍 Цэцэрлэгт хүрээлэнд/);
  assert.equal(await page.evaluate(() => remBody(cfg.tasks[1])), 'Ажлаас ирсний дараа · Цэцэрлэгт хүрээлэнд — Хийх цаг боллоо');
});

test('international: 12 h AM/PM or 24 h clock, the week starts on Monday or Sunday; saved times stay 24 h', async t => {
  const cfg = { dayStart: '00:00', v: 2, lang: 'en', clock: '12', weekStart: 0,
    tasks: [{ id: 'a', name: 'Run', rem: '18:30', start: '2026-11-01' }] };
  const { page } = await open(t, `()=>{localStorage.elsen_cfg=${JSON.stringify(JSON.stringify(cfg))};localStorage.elsen_hist=JSON.stringify({'2026-11-18':{a:'07:05'}})}`,
    { time: new Date(2026, 10, 18, 19, 4, 9) });                                   // Wednesday 18 Nov, 7:04 PM
  assert.equal((await page.textContent('#clock')).replace(/\s/g, ''), '7:04:09PM');
  assert.equal(await page.textContent('#ampm'), 'PM');
  assert.equal(await page.locator('#tasks .task .tm').first().textContent(), '7:05 AM');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.elsen_hist)['2026-11-18'].a), '07:05');   // data stays 24 h
  assert.match(await page.textContent('#ticks'), /^12 AM6 AM12 PM6 PM12 AM$/);
  // week from Sunday: the calendar starts with Sunday, Saturday shows the week's report
  await page.click('.vbtn[data-v="v-stat"]');
  assert.equal(await page.locator('#calHead span').first().textContent(), 'Sun');
  assert.equal(await page.locator('#cal span:not([class])').count(), 0);             // 1 Nov 2026 is a Sunday: no blank lead
  assert.equal(await page.evaluate(() => mondayOf('2026-11-18')), '2026-11-15');
  // 24 h and Monday
  await page.click('.vbtn[data-v="v-day"]');
  await page.click('#openSet'); await prof(page, '#clockSel'); await page.selectOption('#clockSel', '24'); await prof(page, '#weekSel'); await page.selectOption('#weekSel', '1'); await saveProf(page);
  assert.equal((await page.textContent('#clock')).replace(/\s/g, ''), '19:04:09');
  assert.equal(await page.locator('#tasks .task .tm').first().textContent(), '07:05');
  assert.equal(await page.evaluate(() => mondayOf('2026-11-18')), '2026-11-16');
  const c = await page.evaluate(() => JSON.parse(localStorage.elsen_cfg));
  assert.equal(c.clock, '24'); assert.equal(c.weekStart, 1);
});

test('international: "as on the phone" follows the region (en-US: 12 h, weeks from Sunday; cs-CZ: 24 h, Monday)', async t => {
  for (const [locale, clock, wk] of [['en-US', /^7:04:09PM$/, '2026-11-15'], ['cs-CZ', /^19:04:09$/, '2026-11-16']]) {
    const { page } = await open(t, `()=>{localStorage.elsen_cfg=JSON.stringify({lang:'en',v:2,tasks:[]})}`, { locale, time: new Date(2026, 10, 18, 19, 4, 9) });
    assert.match((await page.textContent('#clock')).replace(/\s/g, ''), clock, locale);
    assert.equal(await page.evaluate(() => mondayOf('2026-11-18')), wk, locale);
  }
});

test('1-minute lesson: 60 in 5 pillars and 3 languages; own areas come more often; read ones go to My library', async t => {
  const src = fs.readFileSync(path.join(ROOT, 'i18n.js'), 'utf8') + fs.readFileSync(path.join(ROOT, 'daily.js'), 'utf8');   // BUD-149: the day's texts in daily.js
  const I = new Function(src + ';return I18N')();
  assert.equal(I.minute.length, 60);
  for (const p of ['body', 'mind', 'soul', 'rel', 'work']) assert.equal(I.minute.filter(m => m.p === p).length, 12, p);
  for (const m of I.minute) {
    for (const f of ['src', 'q', 'b', 't']) assert.ok(m[f].length === 3 && m[f].every(x => x.trim()), `${m.id}.${f}`);
    assert.match(m.t[0], /^Өнөөдөр /, m.id); assert.match(m.t[1], /^Today, /, m.id); assert.match(m.t[2], /^Dnes[ ,]/, m.id);
  }
  // a reading habit from the library → the "mind" pillar comes every other day
  const cfg = { dayStart: '00:00', v: 2, lang: 'mn', onboarded: true, tasks: [{ id: 'r', name: 'Ном унших', lib: 'mb', start: '2026-11-01' }] };
  const { page } = await open(t, `()=>{localStorage.elsen_cfg=${JSON.stringify(JSON.stringify(cfg))}}`, { time: new Date(2026, 10, 18, 12, 0) });
  const lib = await page.evaluate(() => I18.library.find(x => x.id === 'mb'));
  const want = { lang: 'mind', mind: 'mind', body: 'body', calm: 'soul', family: 'rel', money: 'work' }[lib.cat];
  const days = await page.evaluate(() => Array.from({ length: 10 }, (_, i) => pillarFor(addDays('2026-11-18', i))));
  assert.ok(days.filter(p => p === want).length >= 5, days.join());
  // open, read, it stays today's lesson and is in My library
  await showCard(page, 'lesson');
  assert.ok(await page.isHidden('#minute'));
  await page.click('#minBtn');
  const q = await page.textContent('#minute .mq');
  assert.match(await page.textContent('#minute .mt'), /^Өнөөдөр /);
  await page.click('#minRead');
  assert.equal(await page.textContent('#minRead'), '✓ Миний санд хадгалсан');
  const read = await page.evaluate(() => JSON.parse(localStorage.elsen_minute).read);
  assert.deepEqual(Object.values(read), ['2026-11-18']);
  await page.evaluate(() => renderMinute());
  assert.equal(await page.textContent('#minute .mq'), q);
  await page.click('#minMine');
  assert.equal(await page.locator('#libBody .mine .li').count(), 1);
  assert.match(await page.textContent('#libBody .mine .li .q'), new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  await page.click('#libClose');
  // next day: a new, unread lesson
  await page.clock.setFixedTime(new Date(2026, 10, 19, 12, 0)); await page.evaluate(() => { tick(); renderMinute(); });
  assert.notEqual(await page.textContent('#minute .mq'), q);
  assert.ok(await page.evaluate(() => DATA_KEYS.includes('elsen_minute')));
});

test('start small: 5 → 30 minutes, +5 every 7 days; the timer follows; changing the plan restarts its weeks', async t => {
  const cfg = { dayStart: '00:00', sleepS: '23:00', sleepE: '07:00', workS: '09:00', workE: '18:00', v: 2,
    tasks: [{ id: 'm', name: 'Бясалгал', dose: { from: 5, to: 30, step: 5, unit: 'мин', since: '2026-11-01' } },
            { id: 'p', name: 'Ном', dose: { from: 10, to: 12, step: 5, unit: 'хуудас', since: '2026-10-01' } }] };
  const { page } = await open(t, `()=>{localStorage.elsen_cfg=${JSON.stringify(JSON.stringify(cfg))}}`, { time: new Date(2026, 10, 18, 12, 0) });
  const row = i => page.locator('#tasks .task').nth(i);
  // 1 Nov + 17 days = week 2 → 5 + 2×5 = 15 min, and the timer is 15 min
  assert.equal(await page.evaluate(() => doseNow(cfg.tasks[0], dayKey(new Date()))), 15);   // shown in 📊 (BUD-107)
  assert.equal(await row(0).locator('.tbtn').textContent(), '▶ 15м');
  assert.equal(await page.evaluate(() => doseNow(cfg.tasks[1], dayKey(new Date()))), 12);   // reached the goal, never above it
  assert.equal(await row(1).locator('.tbtn').count(), 0);
  // a week later it grows by itself
  await page.clock.setFixedTime(new Date(2026, 10, 22, 12, 0)); await page.evaluate(() => tick());
  assert.equal(await row(0).locator('.tbtn').textContent(), '▶ 20м');
  // edit (long press): new plan counts from today; untouched plan keeps its date
  const box = (await editHabit(page, 0)).first();
  assert.equal(await box.locator('input.dn').nth(0).inputValue(), '5');
  await box.locator('input.dn').nth(1).fill('40');
  await saveHabit(page);
  const d = await page.evaluate(() => JSON.parse(localStorage.elsen_cfg).tasks.map(x => x.dose));
  assert.deepEqual(d[0], { from: 5, to: 40, step: 5, unit: 'мин', since: '2026-11-22' });
  assert.equal(d[1].since, '2026-10-01');
  assert.equal(await row(0).locator('.tbtn').textContent(), '▶ 5м');
  // clearing the fields turns it off
  await editHabit(page, 0);
  await box.locator('input.dn').nth(0).fill(''); await saveHabit(page);
  assert.equal(await page.evaluate(() => cfg.tasks[0].dose), null);
});

test('habit stacking: "after ___" is set in the habit\'s editor and shown on the habit', async t => {
  const { page } = await open(t);
  const inp = (await editHabit(page, 4)).locator('.after input');
  assert.equal(await inp.getAttribute('list'), 'afterIdeas');
  assert.ok(await page.locator('#afterIdeas option').count() >= 5);
  await inp.fill('  Оройн хоолны ');
  await saveHabit(page);
  assert.match(await page.locator('#tasks .task').nth(4).locator('.st').textContent(), /^🔗 Оройн хоолны дараа/);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.elsen_cfg).tasks[4].after), 'Оройн хоолны');
  // user text never becomes HTML
  await editHabit(page, 4); await inp.fill('<b>x</b>'); await saveHabit(page);
  assert.equal(await page.locator('#tasks .task').nth(4).locator('.st b').count(), 0);
});

test('stats follow habits: per-habit streaks, weekly goals, rest days, days with nothing due', async t => {
  // Wednesday 18 Nov. Run Mon/Wed/Fri since 2 Nov; swim 2 a week since 2 Nov.
  const cfg = { dayStart: '00:00', sleepS: '23:00', sleepE: '07:00', workS: '09:00', workE: '18:00', v: 2, tasks: [
    { id: 'g', name: 'Гүйх', freq: { t: 'days', d: [1, 3, 5] }, start: '2026-11-02', dose: { from: 2, to: 5, step: 1, unit: 'км', since: '2026-11-02' } },
    { id: 's', name: 'Сэлэх', freq: { t: 'week', n: 2 }, start: '2026-11-02' }] };
  const hist = {}; const add = (d, id) => { const k = `2026-11-${String(d).padStart(2, '0')}`; (hist[k] = hist[k] || {})[id] = '07:00'; };
  [2, 4, 6, 9, 11, 13, 16].forEach(d => add(d, 'g'));        // every run day up to Mon 16th
  [3, 5, 10].forEach(d => add(d, 's'));                       // week 1: 2/2, week 2: 1/2, week 3: 0 so far
  const { page } = await open(t, `()=>{localStorage.elsen_cfg=${JSON.stringify(JSON.stringify(cfg))};localStorage.elsen_hist=${JSON.stringify(JSON.stringify(hist))}}`,
    { time: new Date(2026, 10, 18, 12, 0) });
  await page.click('.vbtn[data-v="v-stat"]');
  const rows = page.locator('#perTask .pt');
  // run: 7 of 8 run days (today not yet) → 7/8; streak 7, path day 17, distance 4 of 5 km
  assert.match(await rows.nth(0).textContent(), /7\/8 · 88%/);
  assert.equal(await rows.nth(0).locator('.hb').textContent(), '🔥 7 өдөр тасралтгүй · Хамгийн урт 7 · 66 хоногийн 17-р өдөр · Да·Лх·Ба · 📈 4/5 км');
  // swim: weeks 2–8 Nov (2 of 2), 9–15 (1 of 2), 16–18 (0 of 2) → 3/6
  assert.match(await rows.nth(1).textContent(), /3\/6 удаа · 50%/);
  assert.match(await rows.nth(1).locator('.hb').textContent(), /^Хамгийн урт 2 · 66 хоногийн 17-р өдөр · 7 хоногт 2 удаа$/);
  // average counts only days with something due: Sundays/Tuesdays here have nothing fixed
  const avg = await page.evaluate(() => monthSummary(2026, 10, firstUseKey(), dayKey(new Date())).avg);
  assert.ok(avg > 50, `average ${avg}% should ignore empty days`);
  // weekly report: the weak habit is the swim, against its goal of 2
  assert.match(await page.textContent('#wkStat'), /Анхаарах дадал: Сэлэх 0\/2 удаа/);
});

test('lesson of the day: one of 365, changes with the date, offline from daily.js (loaded when 📖 opens, BUD-149)', async t => {
  const { page } = await open(t, null, { time: new Date(2026, 0, 1, 12, 0) });
  assert.equal(await page.evaluate(() => typeof I18N.lessons), 'undefined', 'not at start');
  await showCard(page, 'lesson');
  assert.equal(await page.evaluate(() => I18N.lessons.length), 365);
  assert.equal(await page.evaluate(() => new Set(I18N.lessons.map(l => l[1])).size), 365);
  const first = await page.textContent('#lessonT');
  assert.equal(first, await page.evaluate(() => I18N.lessons[0][1]));
  assert.match(await page.textContent('#lessonK'), /^Өдрийн сургамж · (Монгол зүйр үг|Сургаал үг|Зөвлөгөө)$/);
  await page.clock.setFixedTime(new Date(2026, 11, 31, 12, 0)); await page.evaluate(() => tick());
  assert.equal(await page.textContent('#lessonT'), await page.evaluate(() => I18N.lessons[364][1]));
  // every kind, every language present and filled
  assert.ok(await page.evaluate(() => I18N.lessons.every(l => ['p', 's', 't'].includes(l[0]) && l.slice(1).every(x => typeof x === 'string' && x.length > 5))));
});

test('"+" (BUD-107): one field, your own words, Enter; numbers in it set the timer, amount, days and reminder; nothing else is asked', async t => {
  const { page } = await open(t, `()=>{localStorage.elsen_cfg=${JSON.stringify(JSON.stringify({ dayStart: '00:00', v: 2, tasks: [{ id: 'a', name: 'Шинэ үг цээжлэх', lib: 'lw', dose: { from: 5, to: 20, step: 5, unit: 'үг', since: '2026-11-01' } }] }))};localStorage.elsen_hist='{}'}`,
    { time: new Date(2026, 10, 18, 12, 0) });
  const add = async txt => { await page.click('#libPlus'); await page.fill('#addIn', txt); await page.press('#addIn', 'Enter'); return page.evaluate(() => cfg.tasks[cfg.tasks.length - 1]) };
  assert.ok(await page.isHidden('#addF'));
  await page.click('#libPlus');
  assert.ok(await page.isVisible('#addIn')); assert.equal(await page.evaluate(() => document.activeElement.id), 'addIn');
  assert.ok(await page.isHidden('#addMic'), 'Mongolian: typing only');
  assert.equal(await page.locator('#libBtns, #openLib, #openChal, #openPlan, #libTabs').count(), 0, 'no library, challenge or goal planner');
  await page.click('#libPlus'); assert.ok(await page.isHidden('#addF'), 'a second tap closes it');
  // the name stays as written; the numbers only fill in the details
  let h = await add('20 мин гүйх');
  assert.deepEqual([h.name, h.min, h.rem, h.freq, h.dose, h.lib, 'ask' in h], ['20 мин гүйх', 20, '', { t: 'daily' }, null, undefined, false]);
  assert.ok(await page.isHidden('#addF')); assert.equal(await page.textContent('#toastMsg'), '«20 мин гүйх» нэмэгдлээ ✓');
  h = await add('  Ном   унших 10 хуудас ');
  assert.deepEqual([h.name, h.unit, h.dose], ['Ном унших 10 хуудас', 'хуудас', { from: 10, to: 10, step: 0, unit: 'хуудас', since: '2026-11-18' }]);
  h = await add('Усанд сэлэх 7 хоногт 3 удаа');
  assert.deepEqual(h.freq, { t: 'week', n: 3 });
  h = await add('Бясалгал 06:45');
  assert.equal(h.rem, '06:45');
  h = await add('Шатар тоглох');
  assert.deepEqual([h.name, h.min, h.rem, h.unit, h.freq], ['Шатар тоглох', 0, '', '', { t: 'daily' }]);
  // empty does nothing; Escape closes without adding
  const n = await page.evaluate(() => cfg.tasks.length);
  await add('   '); await page.click('#libPlus'); await page.fill('#addIn', 'юу ч биш'); await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => cfg.tasks.length), n);
  // saved, on the list, and the old habit from the library is untouched
  const saved = await page.evaluate(() => JSON.parse(localStorage.elsen_cfg).tasks);
  assert.deepEqual(saved.map(t => t.name), ['Шинэ үг цээжлэх', '20 мин гүйх', 'Ном унших 10 хуудас', 'Усанд сэлэх 7 хоногт 3 удаа', 'Бясалгал 06:45', 'Шатар тоглох']);
  assert.equal(saved[0].lib, 'lw'); assert.deepEqual(saved[0].dose, { from: 5, to: 20, step: 5, unit: 'үг', since: '2026-11-01' });
  assert.equal(await page.locator('#tasks .task').count(), 6);
  // the library data stays (old habits keep their names in every language)
  const cats = await page.evaluate(() => I18N.cats.map(c => [c.id, I18N.library.filter(x => x.cat === c.id).length]));
  assert.deepEqual(cats.map(c => c[0]), ['lang', 'body', 'mind', 'family', 'calm', 'money']);
  // English and Czech: the field is translated, and 🎤 is there where the phone can listen
  for (const [lang, ph, said] of [['en', 'Write your habit, then Enter', 'Run 3x a week'], ['cs', 'Napiš svůj návyk a stiskni Enter', 'Běhat 3x týdně']]) {
    const { page: q } = await open(t, `()=>{localStorage.elsen_cfg=JSON.stringify({v:2,lang:'${lang}',tasks:[]});localStorage.elsen_hist='{}';
      window.SpeechRecognition=class{start(){setTimeout(()=>{this.onresult({results:[[{transcript:${JSON.stringify(said)}}]]});this.onend()},20)}stop(){}}}`);
    await q.click('#libPlus');
    assert.equal(await q.getAttribute('#addIn', 'placeholder'), ph);
    assert.ok(await q.isVisible('#addMic'), lang + ': 🎤 shown');
    await q.click('#addMic'); await until(async () => await q.inputValue('#addIn') === said, 'dictated into the field');
    assert.equal(await q.evaluate(() => cfg.tasks.length), 0, 'dictation only fills the field; Enter adds');
    await q.press('#addIn', 'Enter');
    assert.deepEqual(await q.evaluate(() => [cfg.tasks[0].name, cfg.tasks[0].freq]), [said, { t: 'week', n: 3 }]);
  }
});

test('30-day challenge (already running): today\'s task, tick, days go by, finish; kept after BUD-107', async t => {
  const { page } = await open(t, null, { time: new Date(2026, 10, 18, 12, 0) });
  assert.equal(await page.evaluate(() => I18N.challenges.length), 6);
  assert.ok(await page.evaluate(() => I18N.challenges.every(c => (c.vals || c.days).length === 30)));
  assert.ok(await page.isHidden('#chalSec'));
  // BUD-107: no new challenges are started; one already running keeps its card to the end
  await page.evaluate(() => { chal.cur = { id: 'sq', start: '2026-11-18' }; chal.log['sq@2026-11-18'] = {}; saveChal(); renderChal() });
  assert.ok(await page.isVisible('#chalSec'));
  assert.equal(await page.textContent('#chDay'), '1 дэх өдөр / 30');
  assert.equal(await page.textContent('#chCard .ct .t'), 'Өнөөдөр 20 суулт хий');
  await page.click('#chCard .ct');
  assert.equal(await page.getAttribute('#chCard .ct', 'aria-checked'), 'true');
  assert.equal(await page.locator('#chCard .dots i.ok').count(), 1);
  // day 4 is a rest day; day 2 and 3 were missed
  await page.clock.setFixedTime(new Date(2026, 10, 21, 12, 0)); await page.evaluate(() => tick());
  assert.equal(await page.textContent('#chDay'), '4 дэх өдөр / 30');
  assert.equal(await page.textContent('#chCard .ct .t'), 'Амрах өдөр: 5 минут сунгалт хий');
  assert.equal(await page.locator('#chCard .dots i.miss').count(), 2);
  // after 30 days: finished card, then it's archived
  await page.clock.setFixedTime(new Date(2026, 11, 19, 12, 0)); await page.evaluate(() => tick());
  assert.match(await page.textContent('#chCard'), /Сорилт дууслаа!.*30 өдрөөс 1 өдөр нь/s);
  await page.click('#chCard .btn');
  assert.ok(await page.isHidden('#chalSec'));
  const c = await page.evaluate(() => JSON.parse(localStorage.elsen_chal));
  assert.deepEqual(c.past, [{ id: 'sq', start: '2026-11-18', end: '2026-12-19', done: 1 }]);
  assert.ok(await page.evaluate(() => DATA_KEYS.includes('elsen_chal')));
});

test('first start (BUD-107): one screen: the language, one field for the first habit, Enter; no questions, no sample habits', async t => {
  const { page } = await open(t, null, { fresh: true, time: new Date(2026, 10, 18, 12, 0) });
  assert.ok(await page.isVisible('#onb'));
  assert.equal(await page.evaluate(() => cfg.tasks.length), 0);                      // nobody else's list
  assert.deepEqual(await page.evaluate(() => ONB_STEPS()), ['one', 'day', 'lang', 'city']);   // BUD-136 Б4
  assert.ok(await page.isHidden('#onbBack'));
  // what was typed survives a language change: English → the page reloads and stays on the welcome screen
  await page.fill('#onbIn', '20 min run');
  await page.locator('#onbBody .langs button', { hasText: 'English' }).click();
  await page.waitForFunction(() => document.documentElement.lang === 'en');
  assert.ok(await page.isVisible('#onb'));
  assert.equal(await page.textContent('#onbTitle'), 'Welcome');
  assert.equal(await page.inputValue('#onbIn'), '20 min run');
  assert.equal(await page.textContent('#onbNext'), 'Start');
  const before = await page.evaluate(() => [cfg.sleepS, cfg.workS]);
  await page.press('#onbIn', 'Enter');                                               // Enter starts: the questions follow
  assert.equal(await page.textContent('#onbTitle'), 'What are your days like?');
  await onbRest(page);
  assert.ok(await page.isHidden('#onb'));
  const c = await page.evaluate(() => JSON.parse(localStorage.elsen_cfg));
  assert.equal(c.onboarded, true); assert.equal(c.lang, 'en');
  assert.deepEqual([c.sleepS, c.workS], before, 'hours keep their defaults');
  assert.deepEqual(c.tasks.map(x => [x.name, x.min]), [['20 min run', 20]]);       // read like "+": a 20-minute timer
  assert.equal(await page.locator('#tasks .task').count(), 1);
  assert.equal(await page.locator('#tasks .task .tbtn').textContent(), '▶ 20m');
  await page.reload();
  assert.ok(await page.isHidden('#onb'));                                             // only once
  // "Start" with nothing typed: an empty list, like "Skip"
  const { page: p2 } = await open(t, null, { fresh: true });
  await p2.click('#onbNext'); await onbRest(p2);
  assert.ok(await p2.isHidden('#onb')); assert.equal(await p2.locator('#tasks .task').count(), 0);
});

test('first start: skipping leaves an empty list with a pointer to the library', async t => {
  const { page } = await open(t, null, { fresh: true });
  await page.click('#onbSkip');
  assert.ok(await page.isHidden('#onb'));
  assert.equal(await page.locator('#tasks .task').count(), 0);
  assert.match(await page.textContent('#tasks .empty'), /“\+” button/);           // a new phone in English
});

test('existing data never sees the welcome screens and keeps its own list', async t => {
  const { page } = await open(t, `()=>{localStorage.elsen_cfg=JSON.stringify({tasks:[{id:'x',name:'Миний дадал'}]})}`);
  assert.ok(await page.isHidden('#onb'));
  assert.deepEqual(await page.evaluate(() => cfg.tasks.map(x => x.name)), ['Миний дадал']);
  assert.equal(await page.evaluate(() => cfg.lang), 'mn');
});

test('language: Settings switches mn → en → cs; every text, date and the data stay right', async t => {
  const { page } = await open(t, null, { time: new Date(2026, 10, 17, 12, 0) });
  assert.equal(await page.textContent('.tab[data-v="v-stat"] .tl'), 'Өдрүүд');
  await page.click('#openSet');
  await prof(page, '#langSel'); await page.selectOption('#langSel', 'en');
  await page.waitForFunction(() => document.documentElement.lang === 'en');
  assert.equal(await page.textContent('h1'), 'Elsen');                               // BUD-152: the new name
  assert.equal(await page.textContent('#date'), 'Tue, 17 November 2026');
  assert.equal(await page.textContent('.tab[data-v="v-stat"] .tl'), 'Days');          // BUD-140: Today · Days · Profile
  assert.equal(await page.locator('#tasks .task').count(), 6);                       // the list itself is the person's text
  await showCard(page, 'lesson'); await go(page, 'v-day');   // BUD-149: the lesson's texts come when 📖 opens
  assert.match(await page.textContent('#lessonK'), /^Lesson of the day · /);
  assert.equal(await page.textContent('#lessonT'), await page.evaluate(() => I18N.lessons[daysBetween('2026-01-01', '2026-11-17')][2]));
  await page.click('#openSet');
  await prof(page, '#langSel'); await page.selectOption('#langSel', 'cs');
  await page.waitForFunction(() => document.documentElement.lang === 'cs');
  assert.equal(await page.textContent('h1'), 'Elsen');
  assert.equal(await page.textContent('#date'), 'Út 17. listopadu 2026');
  await page.click('.vbtn[data-v="v-stat"]');
  assert.equal(await page.textContent('#mTitle'), 'Listopad 2026');
  // food tab choices keep their saved (Mongolian) values and show Czech text
  await page.click('.vbtn[data-v="v-food"]');
  assert.equal(await page.inputValue('#goal'), 'Эрүүл хооллолт');
  assert.equal(await page.$eval('#goal', s => s.selectedOptions[0].textContent), 'Zdravé stravování');
  assert.equal(await page.inputValue('#shift'), 'Өглөөний ээлж');
  // no Mongolian left on any tab (the person's own habit names aside)
  for (const v of ['v-day', 'v-sw', 'v-food', 'v-stat']) {
    await go(page, v);
    const txt = await page.evaluate(() => { const c = document.querySelector('.view.on').cloneNode(true); c.querySelectorAll('#tasks,#swFor,#perTask,#wkStat,#wkDay,#dayInfo,#badges,#mSum').forEach(e => e.remove()); return c.innerText; });
    assert.doesNotMatch(txt, /[А-Яа-яӨөҮү]/, v);
  }
  await page.click('#openSet');
  await prof(page, '#langSel'); await page.selectOption('#langSel', 'mn');
  await page.waitForFunction(() => document.documentElement.lang === 'mn');
  assert.equal(await page.textContent('h1'), 'Элсэн цаг');
});

test('the app is called Elsen in English and Czech, Элсэн цаг in Mongolian; the old names are gone (BUD-152)', () => {
  const I = new Function(fs.readFileSync(path.join(ROOT, 'i18n.js'), 'utf8') + ';return I18N')();
  assert.deepEqual(I.ui['Элсэн цаг'], ['Elsen', 'Elsen']);
  assert.match(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), /<title>Элсэн цаг<\/title>/);
  const files = ['i18n.js', 'index.html', 'privacy.html', 'support.html', 'manifest.json', 'appstore/en.md', 'appstore/cs.md', 'appstore/mn.md', 'appstore/premium.md',
    'ios/App/App/Info.plist', 'ios/App/App/ElsenIntents.swift', 'ios/App/ElsenWidget/ElsenWidget.swift'];
  for (const f of files) {
    const s = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.doesNotMatch(s, /Sand Clock/i, f);
    // the Czech word for the thing stays («přesýpací hodiny»), never as the app's name
    assert.doesNotMatch(s, /„Přesýpací hodiny“|Přesýpací hodiny \(|Přesýpacích hodin\b|Přesýpací hodiny ·|Přesýpací hodiny (ti|o vás|ukazují|nainstalovány)/, f);
  }
  assert.match(fs.readFileSync(path.join(ROOT, 'appstore/en.md'), 'utf8'), /\*\*Name\*\* \(30\): Elsen: Sky Hourglass\n/);
  assert.match(fs.readFileSync(path.join(ROOT, 'appstore/cs.md'), 'utf8'), /\*\*Název\*\* \(30\): Elsen – přesýpací hodiny\n/);
});

test('translations: every text the code shows has English and Czech', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const src = fs.readFileSync(path.join(ROOT, 'i18n.js'), 'utf8') + fs.readFileSync(path.join(ROOT, 'daily.js'), 'utf8');   // BUD-149: the day's texts in daily.js
  const I18N = new Function(src + ';return I18N')();
  const ui = I18N.ui;
  for (const [k, v] of Object.entries(ui)) assert.ok(Array.isArray(v) && v.length === 2 && v.every(x => typeof x === 'string' && x.length), k);
  const js = html.slice(html.indexOf('<script src="i18n.js">'));
  const used = [...js.matchAll(/\bT\("((?:[^"\\]|\\.)*)"/g)].map(m => m[1].replace(/\\"/g, '"')).filter(k => /[А-Яа-яӨөҮү]/.test(k));
  const missing = [...new Set(used)].filter(k => !ui[k] && !ui[k.replace(/^[a-z]+:/, '')]);
  assert.deepEqual(missing, []);
  for (const l of I18N.lessons) assert.equal(l.length, 4);
  for (const x of I18N.library) assert.equal(x.name.length, 3);
  // the same {parts} in all three ({ord} is a Mongolian ordinal ending only)
  const ph = s => [...new Set([...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]))].filter(x => x !== 'ord').sort().join();
  for (const [k, [en, cs]] of Object.entries(ui)) { const mn = k.replace(/^[a-z]+:/, ''); assert.equal(ph(en), ph(mn), `en ${k}`); assert.equal(ph(cs), ph(mn), `cs ${k}`); }
  // number words: English one|other, Czech one|few|other (1 den, 2 dny, 5 dní)
  for (const [k, [en, cs]] of Object.entries(ui)) {
    if (en.includes('|')) assert.equal(en.split('|').length, 2, `en forms: ${k}`);
    if (cs.includes('|')) assert.equal(cs.split('|').length, 3, `cs forms: ${k}`);
  }
});

test('translations: Czech and English everywhere (Settings, library, first start) and number words follow the language', async t => {
  for (const [lang, day] of [['cs', /^1 den\|2 dny\|5 dní\|0 dní$/], ['en', /^1 day\|2 days\|5 days\|0 days$/]]) {
    const { page } = await open(t, null, { fresh: true, time: new Date(2026, 10, 17, 12, 0) });
    const noMn = async (sel, why) => { const txt = (await page.evaluate(s => { const e = document.querySelector(s); if (s !== '#sheet') return e.innerText;   // BUD-149: every Profile page
      const ps = [...e.querySelectorAll('.pg')], on = ps.find(p => p.classList.contains('on')); ps.forEach(p => p.classList.add('on')); const t = e.innerText; ps.forEach(p => p.classList.toggle('on', p === on)); return t; }, sel)).replace(/Монгол/g, ''); assert.doesNotMatch(txt, /[А-Яа-яӨөҮү]/, `${lang} ${why}: ${(txt.match(/[^\n]*[А-Яа-яӨөҮү][^\n]*/) || [''])[0]}`); };
    await page.locator('#onbBody .langs button').nth(lang === 'cs' ? 2 : 1).click();
    await page.waitForFunction(l => document.documentElement.lang === l, lang);
    await noMn('#onb', 'first start');                                       // the welcome screen (BUD-107)
    await page.click('#onbNext');
    for (let i = 0; i < 3; i++) { await noMn('#onb', 'question ' + (i + 1)); await page.click('#onbSkip'); }   // BUD-136 Б4
    await page.click('#openSet'); await noMn('#sheet', 'Settings'); await page.click('#setBack');
    // "+" (BUD-107): one field
    await page.click('#libPlus'); await noMn('#addF', '"+"'); await page.click('#libPlus');
    assert.match(await page.evaluate(() => [1, 2, 5, 0].map(n => T('{n} өдөр', { n })).join('|')), day);
  }
});

test('every screen in English and Czech: library habits and units follow the language; only the users own text stays Mongolian', async t => {
  for (const [lang, words] of [['cs', /\/20 slov/], ['en', /\/20 words/]]) {
    // old data: habits added from the library in Mongolian (no template id yet), one renamed by hand, one of the users own
    const cfg = { lang, dayStart: '00:00', sleepS: '23:00', sleepE: '07:00', workS: '09:00', workE: '18:00', v: 2, onboarded: true, tasks: [
      { id: 'a', name: 'Шинэ үг цээжлэх', start: '2026-11-10', dose: { from: 5, to: 20, step: 5, unit: 'үг', since: '2026-11-10' } },
      { id: 'b', name: 'Хадмалтай кино үзэх', start: '2026-11-10', lib: 'lv', freq: { t: 'week', n: 2 } },
      { id: 'c', name: 'Ном унших', start: '2026-11-01', unit: 'хуудас', dose: { from: 5, to: 30, step: 5, unit: 'мин', since: '2026-11-01' } },
      { id: 'd', name: 'Миний өглөөний цай', start: '2026-11-10' }] };
    const hist = {}, qty = {};
    for (let d = 10; d <= 17; d++) { const k = `2026-11-${d}`; hist[k] = { a: '08:00', c: '21:00' }; qty[k] = { c: 12 }; }
    const { page } = await open(t, `()=>{localStorage.elsen_cfg=${JSON.stringify(JSON.stringify(cfg))};localStorage.elsen_hist=${JSON.stringify(JSON.stringify(hist))};localStorage.elsen_qty=${JSON.stringify(JSON.stringify(qty))}}`,
      { time: new Date(2026, 10, 18, 12, 0) });
    const noMn = async (sel, why) => { const txt = (await page.evaluate(s => { const e = document.querySelector(s); if (s !== '#sheet') return e.innerText;   // BUD-149: every Profile page
      const ps = [...e.querySelectorAll('.pg')], on = ps.find(p => p.classList.contains('on')); ps.forEach(p => p.classList.add('on')); const t = e.innerText; ps.forEach(p => p.classList.toggle('on', p === on)); return t; }, sel)).replace(/Монгол|Миний өглөөний цай/g, '');
      assert.doesNotMatch(txt, /[А-Яа-яЁёӨөҮү]/, `${lang} ${why}: ${(txt.match(/[^\n]*[А-Яа-яЁёӨөҮү][^\n]*/) || [''])[0]}`); };
    await page.waitForSelector('#tasks .task');
    const names = await page.locator('#tasks .task .t').allTextContents();
    assert.equal(names[0], lang === 'cs' ? 'Učit se nová slovíčka' : 'Learn new words');
    assert.equal(names[3], 'Миний өглөөний цай');
    for (const v of ['v-day', 'v-sw', 'v-stat', 'v-food']) { await go(page, v); await noMn(`#${v}`, v); }
    assert.match(await page.textContent('#v-stat'), words);
    await page.click('#openSet'); await noMn('#sheet', 'Settings');
    await page.click('#setBack');
    assert.equal(await (await editHabit(page, 0)).locator('input.nm').first().inputValue(), names[0]);
    await noMn('#hedit', 'habit editor'); await page.click('#heClose');
    // the stored names are untouched (only the template id is added); a renamed habit shows its own name
    const st = await page.evaluate(() => JSON.parse(localStorage.elsen_cfg).tasks);
    assert.deepEqual(st.map(x => x.name), ['Шинэ үг цээжлэх', 'Хадмалтай кино үзэх', 'Ном унших', 'Миний өглөөний цай']);
    assert.deepEqual(st.map(x => x.lib || ''), ['lw', 'lv', 'mr', '']);
    assert.equal(await page.evaluate(() => HN({ name: 'Мой', lib: 'lw' })), 'Мой');
    assert.equal(await page.evaluate(() => [1, 2, 5].map(n => U('үг', n)).join(' ')), lang === 'cs' ? 'slovo slova slov' : 'word words words');
    assert.equal(await page.evaluate(() => U('бортс')), 'бортс');
  }
});

test('badges: 7 in a row earns one with a small celebration; old streaks earn quietly; badge page in Stats', async t => {
  const cfg = { dayStart: '00:00', sleepS: '23:00', sleepE: '07:00', workS: '09:00', workE: '18:00', v: 2, tasks: [
    { id: 'r', name: 'Ном унших', start: '2026-10-01', unit: 'хуудас' }, { id: 'w', name: 'Алхах', start: '2026-11-10' }] };
  const hist = {}, qty = {}, tmd = {};
  for (let d = 1; d <= 31; d++) { const k = `2026-10-${String(d).padStart(2, '0')}`; hist[k] = { r: '08:00' }; }   // 31 in October
  for (let d = 1; d <= 17; d++) { const k = `2026-11-${String(d).padStart(2, '0')}`; hist[k] = { r: '08:00' }; qty[k] = { r: 10 }; tmd[k] = { r: { acc: 30 * 60000, run: null, base: 0 } }; }
  for (let d = 12; d <= 17; d++) hist[`2026-11-${d}`].w = '19:00';                                                // walking: 6 days
  const { page } = await open(t, `()=>{localStorage.elsen_cfg=${JSON.stringify(JSON.stringify(cfg))};localStorage.elsen_hist=${JSON.stringify(JSON.stringify(hist))};localStorage.elsen_qty=${JSON.stringify(JSON.stringify(qty))};localStorage.elsen_tm=${JSON.stringify(JSON.stringify(tmd))}}`,
    { time: new Date(2026, 10, 18, 12, 0) });
  // reading's past streak (48 days): 7 and 21 earned quietly at load
  let b = await page.evaluate(() => JSON.parse(localStorage.elsen_badges));
  assert.deepEqual(Object.keys(b.r).sort(), ['21', '7']);
  assert.ok(await page.isHidden('#bpop'));
  // walking reaches 7 today → badge + pop-up
  await page.locator('#tasks .task').nth(1).locator('.box').click();
  await page.waitForSelector('#bpop:not([hidden])');
  assert.equal(await page.textContent('#bpopT'), '7 хоногийн тэмдэг');
  assert.equal(await page.textContent('#bpopS'), 'Алхах');
  assert.match(await page.textContent('#bpopP'), /^7 хоног! /);                           // full screen, waits for a tap, can be shared
  assert.ok(await page.isVisible('#bpopShare'));
  await page.click('#bpopOk'); assert.ok(await page.isHidden('#bpop'));
  b = await page.evaluate(() => JSON.parse(localStorage.elsen_badges));
  assert.equal(b.w['7'], '2026-11-18');
  // unticking never takes a badge away
  await page.locator('#tasks .task').nth(1).locator('.box').click();
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.elsen_badges).w['7']), '2026-11-18');
  assert.ok(await page.evaluate(() => DATA_KEYS.includes('elsen_badges')));
  // Stats: badge page and the month in words
  await page.click('.vbtn[data-v="v-stat"]');
  assert.equal(await page.locator('#badges .bh').count(), 2);
  assert.equal(await page.locator('#badges .bh').nth(0).locator('.bdg span.on').count(), 2);
  assert.match(await page.locator('#badges .bh').nth(0).locator('small').textContent(), /Дараагийн тэмдэг: 48\/66/);
  assert.equal(await page.textContent('#badgeCnt'), '3 / 8');
  const story = await page.locator('#mSum p').allTextContents();
  assert.ok(story.length >= 3 && story.length <= 4, story.join(' | '));
  assert.equal(story[0], 'Энэ сард «Ном унших»-д 8ц 30м зарцууллаа.');
  assert.equal(story[1], '«Ном унших»: нийт 170 хуудас.');
  assert.match(story.join(' '), /Шинэ тэмдэг: 3\./);
});

test('praise: a short warm line after each tick, by habit kind, never the same within 7 days; all done glows; settings for emoji and vibration', async t => {
  const cfg = { dayStart: '00:00', sleepS: '23:00', sleepE: '07:00', workS: '09:00', workE: '18:00', v: 2, onboarded: true, tasks: [
    { id: 'r', name: 'Гүйх', start: '2026-11-01' }, { id: 'b', name: 'Ном унших', start: '2026-11-01' }, { id: 'x', name: 'Бясалгал', start: '2026-11-17' }] };
  const hist = {};
  for (let d = 1; d <= 9; d++) hist[`2026-11-0${d}`] = { b: '20:00' };      // reading: a week off (more than the 2 rest days) → a fresh start
  for (let d = 15; d <= 17; d++) (hist[`2026-11-${d}`] = hist[`2026-11-${d}`] || {}).r = '07:00';  // running: 3 days so far
  const { page } = await open(t, `()=>{localStorage.elsen_cfg=${JSON.stringify(JSON.stringify(cfg))};localStorage.elsen_hist=${JSON.stringify(JSON.stringify(hist))};localStorage.elsen_journey='{"done":1}'}`,
    { time: new Date(2026, 10, 18, 12, 0) });
  const P = await page.evaluate(() => I18.praise);
  const total = Object.values(P).filter(Array.isArray).reduce((a, g) => a + g.length, 0);
  assert.ok(total >= 40, `${total} lines`);
  for (const g of Object.values(P).filter(Array.isArray)) for (const l of g) { assert.equal(l.length, 3); l.forEach(x => assert.ok(x.trim())); }
  const all = Object.values(P).filter(Array.isArray).flat().flat().join(' ');
  assert.doesNotMatch(all, /алгас|алдс|skipped|missed|vynechal|zmeškal/i);                     // never guilt
  const msg = async () => (await page.waitForSelector('#toast.on')) && page.textContent('#toastMsg');
  const tick = async i => { await page.locator('#tasks .task').nth(i).locator('.box').click(); };
  await tick(0);                                                                                   // run: 4 days, body kind or any
  const m1 = await msg();
  const fromGroup = (m, gs) => gs.some(g => P[g].some(l => l[0].replace('{n}', '4') === m));
  assert.ok(fromGroup(m1, ['body', 'any', 'streak']), m1);
  await tick(1);                                                                                   // reading came back after a break
  assert.ok(fromGroup(await msg(), ['fresh']));
  await tick(2);                                                                                   // last one: all done, the glass glows
  assert.ok(fromGroup(await msg(), ['all']));
  assert.ok(await page.evaluate(() => document.querySelector('.hero .glass').classList.contains('glow')));
  // 7 days without repeats: the any-group has 22 lines, so 22 picks are all different, and are remembered (with the day)
  const picks = await page.evaluate(() => { for (const k in praiseSeen) delete praiseSeen[k]; return Array.from({ length: 22 }, () => pickPraise('any')); });
  assert.equal(new Set(picks).size, 22);
  const seen = await page.evaluate(() => JSON.parse(localStorage.elsen_praise));
  assert.equal(Object.keys(seen).filter(k => k.startsWith('any')).length, 22);
  assert.ok(await page.evaluate(() => DATA_KEYS.includes('elsen_praise')));
  // settings: emoji off removes the emoji; vibration has its own switch (old "sound off" keeps vibration off)
  await page.click('#openSet'); await page.evaluate(() => { $('emojiOn').checked = false; $('vibrateOn').checked = false; }); await saveProf(page);
  assert.match(await page.evaluate(() => pickPraise('mini')), /^[A-Za-zА-Яа-яӨөҮү0-9]/);
  const c = await page.evaluate(() => JSON.parse(localStorage.elsen_cfg));
  assert.equal(c.emoji, false); assert.equal(c.vibrate, false); assert.notEqual(c.sound, false);
  // English and Czech: plural forms in the streak line
  assert.match(await page.evaluate(() => { cfg.lang = 'cs'; return pickPraise('streak', { n: 3 }); }), /3 dny v řadě/);
});

test('offline in English: translations, lessons and the library come from the cache', async t => {
  const { page, ctx } = await open(t, `()=>{localStorage.elsen_hist='{}';localStorage.elsen_cfg=JSON.stringify({lang:'en',tasks:[{id:'a',name:'Шинэ үг цээжлэх',lib:'lw'}]})}`);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await ctx.setOffline(true);
  await page.reload();
  assert.equal(await page.title(), 'Elsen');
  await showCard(page, 'lesson');
  assert.match(await page.textContent('#lessonK'), /^Lesson of the day/);
  assert.equal(await page.locator('#tasks .task .t').first().textContent(), 'Learn new words');
  await ctx.setOffline(false);
});

test('old phone data: every saved key survives the upgrade and language changes untouched', async t => {
  const k = keyAgo;
  const old = {
    elsen_cfg: { dayStart: '04:00', sleepS: '23:30', sleepE: '06:30', workS: '08:00', workE: '17:00', tasks: [{ id: 't1', name: 'Гадаад хэл 15 минут', min: 15, rem: '07:30', unit: '' }, { id: 't2', name: 'Ус уух 8 аяга' }, { id: 't5', name: 'Ном унших 30 минут', unit: 'хуудас' }] },
    elsen_hist: { [k(1)]: { t1: '07:40', t5: '22:00' }, [k(2)]: { t1: '07:35' } },
    elsen_tm: { [k(1)]: { t1: { acc: 900000, run: null, base: 0 } } },
    elsen_snap: { [k(1)]: ['t1', 't2', 't5'] },
    elsen_water: { [k(1)]: 6 }, elsen_qty: { [k(1)]: { t5: 24 } }, elsen_sleep: { [k(1)]: { s: '23:40', w: '06:30' } },
    elsen_review: { [k(1)]: { r: 4, n: 'Сайн өдөр' } }, elsen_pantry: ['Өндөг'], elsen_plan: null
  };
  const { page } = await open(t, `()=>{const o=${JSON.stringify(old)};for(const k in o) if(o[k]!=null) localStorage.setItem(k,JSON.stringify(o[k]))}`, { moveX: true });
  const keep = ['elsen_hist', 'elsen_tm', 'elsen_snap', 'elsen_water', 'elsen_qty', 'elsen_sleep', 'elsen_review', 'elsen_pantry'];
  // every old entry is still there, unchanged (today's new entries may be added)
  const same = async (why) => { const now = await page.evaluate(ks => ks.map(k => JSON.parse(localStorage.getItem(k))), keep);
    keep.forEach((k, i) => { if (Array.isArray(old[k])) assert.deepEqual(now[i], old[k], k + ' ' + why);
      else for (const d in old[k]) assert.deepEqual(now[i][d], old[k][d], `${k} ${d} ${why}`); }); };
  await same('after upgrade');
  assert.ok(await page.isHidden('#onb'));
  for (const lang of ['en', 'cs', 'mn']) {
    await page.click('#openSet'); await prof(page, '#langSel'); await page.selectOption('#langSel', lang);
    await page.waitForFunction(l => document.documentElement.lang === l, lang);
    await same(lang);
    assert.equal(await page.locator('#tasks .task').count(), 3);
  }
  const c = await page.evaluate(() => JSON.parse(localStorage.elsen_cfg));
  assert.deepEqual(c.tasks.map(x => [x.id, x.name, x.rem]), [['t1', 'Гадаад хэл 15 минут', '07:30'], ['t2', 'Ус уух 8 аяга', ''], ['t5', 'Ном унших 30 минут', '']]);
  assert.equal(c.dayStart, '04:00');
  assert.deepEqual(JSON.parse(JSON.parse(await page.evaluate(() => localStorage.elsen_premig_v1)).data.elsen_cfg), old.elsen_cfg);
});

/* ---------- the iOS app (Capacitor): a stand-in for the native plugins, kept in Node so it outlives reloads ---------- */
const FAKE_CAP = `(()=>{const call=(...a)=>window.__nat(...a);
window.Capacitor={isNativePlatform:()=>true,Plugins:{
 Preferences:{get:({key})=>call('pget',key).then(value=>({value})),set:({key,value})=>call('pset',key,value),remove:({key})=>call('premove',key),keys:()=>call('pkeys').then(keys=>({keys}))},
 LocalNotifications:{checkPermissions:()=>call('lperm').then(display=>({display})),requestPermissions:()=>call('lask').then(display=>({display})),
  getPending:()=>call('lpending').then(notifications=>({notifications})),cancel:({notifications})=>call('lcancel',notifications.map(n=>n.id)),
  schedule:({notifications})=>call('lschedule',notifications.map(n=>({...n,at:+new Date(n.schedule.at)})))},
 Filesystem:{writeFile:({path,data})=>call('fwrite',path,data).then(()=>({uri:'file:///cache/'+path}))},
 Share:{share:o=>call('share',o)},
 SplashScreen:{hide:o=>call('splash',o)},
 WidgetBridge:{update:({json})=>call('wupdate',json),takePending:()=>call('wtake').then(items=>({items}))},
 Speech:{available:({locale})=>call('savail',locale),start:({locale})=>call('slisten',locale),stop:()=>call('sstop'),say:({text,lang})=>call('ssay',text,lang)},
 Health:{available:()=>call('havail'),request:({kinds})=>call('hreq',kinds),read:({kind,from,to})=>call('hread',kind,from,to)},
 LiveUpdate:{info:()=>call('uinfo'),check:()=>call('ucheck'),apply:()=>call('uapply'),ok:()=>call('uok')}}}})()`;
function nativeApp(perm = 'granted') {
  const st = { pref: {}, pending: new Map(), shared: [], file: null, perm, splash: 0, widget: null, ticks: [], heard: [], say: '', said: [], ota: { status: 'none', checks: 0, ok: 0, applied: 0 }, health: { run: 0, steps: 0, sleep: 0 }, asked: [], reads: [] };
  return { st, async setup(ctx) {
    await ctx.exposeFunction('__nat', (op, a, b) => {
      switch (op) {
        case 'pget': { const v = a in st.pref ? st.pref[a] : null;
          // st.hold: every read but the restore mark waits until released (a slow native side)
          return st.hold && a !== 'elsen_native_v1' ? new Promise(r => st.held.push(() => r(v))) : v; }
        case 'pset': st.pref[a] = b; return;
        case 'premove': delete st.pref[a]; return;
        case 'pkeys': return Object.keys(st.pref);
        case 'lperm': return st.perm;
        case 'lask': st.perm = 'granted'; return st.perm;
        case 'lpending': return [...st.pending.values()].map(n => ({ id: n.id }));
        case 'lcancel': a.forEach(id => st.pending.delete(id)); return;
        case 'lschedule': a.forEach(n => st.pending.set(n.id, n)); return;
        case 'fwrite': st.file = { path: a, data: b }; return;
        case 'share': st.shared.push(a); return;
        case 'splash': st.splash++; return;
        case 'wupdate': st.widget = JSON.parse(a); return;
        case 'wtake': { const t = st.ticks; st.ticks = []; return t; }
        case 'savail': return { available: a !== 'mn-MN', onDevice: true };
        case 'slisten': st.heard.push(a); if (a === 'mn-MN') throw Object.assign(new Error('UNSUPPORTED'), { code: 'UNSUPPORTED' }); return { text: st.say };
        case 'sstop': return;
        case 'ssay': st.said.push([a, b]); return { done: true };
        case 'havail': return { available: true };
        case 'hreq': st.asked.push(a); return { ok: true };
        case 'hread': st.reads.push([a, b]); return { value: st.health[a] || 0 };
        case 'uinfo': return { running: 'abc1234def56', bundled: 'abc1234def56' };
        case 'ucheck': st.ota.checks++; return { status: st.ota.status, version: '0123456789ab' };
        case 'uapply': st.ota.applied++; return { applied: true };
        case 'uok': st.ota.ok++; return { running: 'abc1234def56' };
      }
    });
    await ctx.addInitScript(FAKE_CAP);
  } };
}
const until = async (fn, why, ms = 5000) => { const end = Date.now() + ms;
  for (;;) { try { if (await fn()) return; } catch (e) { /* page reloading */ } if (Date.now() > end) assert.fail('timed out: ' + why); await new Promise(r => setTimeout(r, 50)); } };

test('iOS app: old localStorage is copied to Preferences, writes are mirrored, an emptied web storage comes back', async t => {
  const nat = nativeApp();
  const cfgOld = { dayStart: '00:00', tasks: [{ id: 't1', name: 'Ном унших', min: 0 }, { id: 't2', name: 'Алхах', min: 0 }] };
  const histOld = { [keyAgo(1)]: { t1: '21:00', t2: '18:00' }, [keyAgo(2)]: { t1: '20:00' } };
  const { page } = await open(t, `()=>{localStorage.elsen_cfg=${JSON.stringify(JSON.stringify(cfgOld))};localStorage.elsen_hist=${JSON.stringify(JSON.stringify(histOld))};localStorage.elsen_pantry='["Өндөг"]'}`, { setup: nat.setup });
  await until(() => nat.st.pref.elsen_native_v1, 'first copy');
  assert.equal(await page.evaluate(() => window.NATIVE), true);
  await until(() => nat.st.splash === 1, 'launch screen hidden once the page has drawn');
  // BUD-89: on a later start the launch screen waits for one Preferences read (the restore decision), not one per key
  nat.st.hold = true; nat.st.held = [];
  await page.reload();
  await until(() => nat.st.splash === 2, 'launch screen hidden while the key-by-key check is still waiting');
  assert.ok(nat.st.held.length > 3, 'the key-by-key check was still waiting');
  nat.st.hold = false; nat.st.held.forEach(r => r());
  // every elsen_* key is in Preferences, byte for byte, and localStorage still has its own copy
  const ls = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).filter(k => /^elsen_/.test(k)).map(k => [k, localStorage.getItem(k)])));
  // the copy to Preferences is asynchronous (a key written just after the start, like elsen_ota_seen, arrives a moment later)
  await until(() => Object.keys(ls).every(k => k === 'elsen_native_ls' || nat.st.pref[k] === ls[k]), 'every key mirrored');
  for (const k in ls) if (k !== 'elsen_native_ls') assert.equal(nat.st.pref[k], ls[k], k);
  assert.deepEqual(JSON.parse(ls.elsen_hist), histOld);
  assert.equal(ls.elsen_pantry, '["Өндөг"]');
  assert.ok(nat.st.pref.elsen_premig_v1, 'the pre-upgrade copy goes along too');
  // a new tick is mirrored
  await page.locator('#tasks .task').nth(0).locator('.box').click();
  await until(() => JSON.parse(nat.st.pref.elsen_hist)[keyAgo(0)]?.t1, 'mirrored tick');
  // iOS empties the web storage: everything comes back from Preferences, no welcome screens
  await page.evaluate(() => { localStorage.clear(); location.reload(); });
  await until(() => page.evaluate(() => localStorage.elsen_native_ls && document.readyState === 'complete' && typeof cfg === 'object' && cfg.tasks.length === 2), 'restored');
  const back = await page.evaluate(() => JSON.parse(localStorage.elsen_hist));
  for (const d in histOld) assert.deepEqual(back[d], histOld[d]);
  assert.ok(back[keyAgo(0)].t1);
  assert.equal(await page.evaluate(() => localStorage.elsen_pantry), '["Өндөг"]');
  assert.ok(await page.isHidden('#onb'));
  assert.equal(await page.locator('#tasks .task').count(), 2);
});

test('iOS app: reminders and a running timer are handed to the system for when the app is closed', async t => {
  const nat = nativeApp('prompt');
  const day = new Date(2026, 10, 18, 8, 0);      // Wednesday 08:00
  const k0 = '2026-11-18';
  const tasks = [{ id: 'a', name: 'Англи хэл', min: 15, rem: '09:30' }, { id: 'b', name: 'Сунгалт', min: 0, rem: '07:00' },
    { id: 'c', name: 'Гүйх', min: 0, rem: '19:00', freq: { t: 'days', d: [6] } }, { id: 'd', name: 'Ном', min: 0, rem: '21:00' }];
  const { page } = await open(t, `()=>{localStorage.elsen_cfg=${JSON.stringify(JSON.stringify({ dayStart: '00:00', tasks }))};localStorage.elsen_hist=${JSON.stringify(JSON.stringify({ [k0]: { d: '07:50' } }))}}`, { setup: nat.setup, time: day });
  await page.waitForTimeout(800);
  assert.equal(nat.st.pending.size, 0, 'nothing is scheduled before the permission');
  await prof(page, '#notifBtn');
  assert.ok(await page.isVisible('#notifBtn'));
  await prof(page, '#notifBtn'); await page.click('#notifBtn');
  await until(() => nat.st.pending.size > 0, 'scheduled');
  await page.waitForTimeout(600);
  const keys = [...nat.st.pending.values()].map(n => n.extra.key);
  const of = id => keys.filter(x => x.startsWith(`rem-${id}-`)).sort();
  assert.equal(of('a').length, 8, 'today 09:30 and the next 7 days');
  assert.equal(of('a')[0], 'rem-a-' + k0);
  assert.ok(!of('b').includes('rem-b-' + k0), '07:00 has passed today');
  assert.equal(of('b').length, 7);
  assert.deepEqual(of('c'), ['rem-c-2026-11-21'], 'Saturday only (window: today + 7 days)');
  assert.ok(!of('d').includes('rem-d-' + k0), 'done today: no reminder');
  const a0 = [...nat.st.pending.values()].find(n => n.extra.key === 'rem-a-' + k0);
  assert.equal(a0.at, +new Date(2026, 10, 18, 9, 30));
  assert.match(a0.title, /Англи хэл/);
  assert.match(await page.textContent('#notifNote'), /апп хаалттай үед ч/);
  // a running timer: its end is scheduled; pausing takes it away
  await saveProf(page);
  await page.locator('#tasks .task').nth(0).locator('.tbtn').click();
  await until(() => [...nat.st.pending.values()].some(n => n.extra.key === 'timer-a'), 'timer scheduled');
  const tmr = [...nat.st.pending.values()].find(n => n.extra.key === 'timer-a');
  assert.equal(tmr.at, +day + 15 * 60000);
  await page.locator('#tasks .task').nth(0).locator('.tbtn').click();
  await until(() => ![...nat.st.pending.values()].some(n => n.extra.key === 'timer-a'), 'timer removed');
  // a one-time reminder (by voice) is planned once, on its day, in place of the daily one
  await page.evaluate(k => { cfg.tasks.find(x => x.id === 'a').remOnce = { k, t: '10:15' }; store.set('elsen_cfg', cfg); nativePlan(); }, '2026-11-19');
  await until(() => [...nat.st.pending.values()].some(n => n.extra && n.extra.key === 'once-a-2026-11-19'), 'one-time reminder planned');
  { const keys = [...nat.st.pending.values()].map(n => n.extra && n.extra.key);
    assert.ok(!keys.includes('rem-a-2026-11-19'), 'the daily one gives way that day');
    assert.ok(keys.includes('rem-a-2026-11-20')); }
  // ticking a habit removes today's reminder for it
  await page.locator('#tasks .task').nth(0).locator('.box').click();
  await until(() => !keys.length || ![...nat.st.pending.values()].some(n => n.extra.key === 'rem-a-' + k0), 'done today');
});

test('iOS app: food plan never asks Claude, shows the medical note; backup goes to the share sheet; no install hint', async t => {
  const nat = nativeApp();
  const { page } = await open(t, `()=>{localStorage.elsen_hist=${JSON.stringify(JSON.stringify({ [keyAgo(1)]: { t1: '08:00' } }))};
    window.claude={use:async()=>{throw new Error('Claude must not be asked in the iOS app')}}}`, { setup: nat.setup });
  await page.click('.vbtn[data-v="v-food"]');
  assert.match(await page.textContent('#v-food .disclaim'), /эмнэлгийн зөвлөгөө биш/);
  await page.click('#gen');
  await page.waitForSelector('#plan .meal');
  assert.match(await page.textContent('#genStatus'), /офлайн/);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.elsen_plan).src), 'local');
  await page.click('#openSet');
  assert.ok(await page.isHidden('#appSec'));
  assert.ok(await page.isHidden('#remNoteWeb')); assert.match(await page.textContent('#remNoteNat'), /апп хаалттай үед ч ирнэ/);
  await page.evaluate(() => { cfg.tasks[0].rem = '23:59'; lastRemCheck = -1; tick(); });
  assert.equal(await page.locator('#remHint').count(), 0, 'no "only while open" hint on the Day screen (BUD-107)');
  await prof(page, '#exportBtn'); await page.click('#exportBtn');
  await until(() => nat.st.shared.length, 'share sheet');
  assert.match(nat.st.file.path, /^elsen-tsag-\d{4}-\d\d-\d\d\.json$/);
  assert.deepEqual(JSON.parse(nat.st.file.data).data.elsen_hist, { [keyAgo(1)]: { t1: '08:00' } });
  assert.deepEqual(nat.st.shared[0].files, ['file:///cache/' + nat.st.file.path]);
});

test('iOS widget: today is handed to the widget, ticks made on it come back into the history; first start explains it', async t => {
  const nat = nativeApp();
  nat.st.ticks = [{ k: '2026-11-18', id: 'b', done: true, at: '07:10' }, { k: '2026-11-18', id: 'x', done: true, at: '07:11' }];   // x: unknown, ignored
  const cfg = { dayStart: '00:00', v: 2, lang: 'mn', onboarded: true, tasks: [
    { id: 'a', name: 'Ном унших', start: '2026-11-01' }, { id: 'b', name: 'Алхах', start: '2026-11-01', freq: { t: 'days', d: [3, 5] } },
    { id: 'w', name: 'Ус уух 8 аяга', start: '2026-11-01', link: 'water' }] };
  const { page } = await open(t, `()=>{localStorage.elsen_cfg=${JSON.stringify(JSON.stringify(cfg))};localStorage.elsen_hist=JSON.stringify({'2026-11-18':{a:'06:30'}})}`,
    { setup: nat.setup, time: new Date(2026, 10, 18, 12, 0) });                         // Wednesday
  await until(() => nat.st.widget && nat.st.widget.done.b, 'snapshot with the widget tick');
  const w = nat.st.widget;
  assert.equal(w.day, '2026-11-18');
  assert.deepEqual(w.habits.map(h => h.id), ['a', 'b']);                               // the water counter is not ticked on the widget
  assert.deepEqual(w.days['2026-11-18'], ['a', 'b']);
  assert.deepEqual(w.days['2026-11-19'], ['a']);                                        // walking: Wednesdays and Fridays
  assert.deepEqual(w.days['2026-11-20'], ['a', 'b']);
  assert.equal(w.l.habits, 'Өнөөдрийн дадал');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.elsen_hist)['2026-11-18'].b), '07:10');
  assert.match(await page.locator('#tasks .task[data-id="b"]').getAttribute('class'), /\bdone\b/);
  // unticked on the widget later
  nat.st.ticks = [{ k: '2026-11-18', id: 'a', done: false, at: '12:01' }];
  await page.evaluate(() => widgetPending());
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.elsen_hist)['2026-11-18'].a), undefined);
  await until(() => !nat.st.widget.done.a, 'snapshot follows');
  // Siri / Shortcuts (BUD-82): habits carry their timer, answers come in the app's language, "start the timer" opens the app
  assert.deepEqual(nat.st.widget.habits.map(h => h.min), [0, 0]);
  assert.equal(nat.st.widget.l.sStatus, 'Өнөөдөр {a}/{b} хийсэн. Үлдсэн: {list}.');
  assert.equal(nat.st.widget.l.sAlready, '«{name}» аль хэдийн хийгдсэн ✓');
  nat.st.ticks = [{ k: '2026-11-18', id: 'a', action: 'timer' }];
  await page.evaluate(() => widgetPending());
  assert.ok(await page.evaluate(() => !!tm['2026-11-18'].a.run), 'timer started');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.elsen_cfg).tasks[0].min), 30);     // a habit without a timer gets 30 min
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.elsen_hist)['2026-11-18'].a), undefined);   // a timer request is not a tick
});

test('iOS voice: the "+" 🎤 dictates through the native plugin in the app language; Mongolian is typing only; no header 🎤', async t => {
  const nat = nativeApp();
  const cfg = { dayStart: '00:00', v: 2, lang: 'cs', onboarded: true, tasks: [] };
  const { page } = await open(t, `()=>{localStorage.elsen_cfg=${JSON.stringify(JSON.stringify(cfg))};localStorage.elsen_hist='{}'}`, { setup: nat.setup, time: new Date(2026, 10, 18, 12, 0) });
  assert.equal(await page.locator('header #micBtn, #voice, #x_voice').count(), 0, 'one 🎤 only: inside "+"');
  nat.st.say = 'Běhat 3x týdně';
  await page.click('#libPlus'); await page.click('#addMic');
  await until(async () => await page.inputValue('#addIn') === 'Běhat 3x týdně', 'dictated into the field');
  assert.deepEqual(nat.st.heard, ['cs-CZ']);
  await page.press('#addIn', 'Enter');
  assert.deepEqual(await page.evaluate(() => cfg.tasks.map(x => x.name)), ['Běhat 3x týdně']);
  // Mongolian: the iPhone can't recognise it (BUD-92), so the 🎤 stays hidden and it is typing only
  await page.evaluate(() => { cfg.lang = 'mn'; });
  await page.click('#libPlus');
  assert.ok(await page.isVisible('#addIn')); assert.ok(await page.isHidden('#addMic'));
});
test('iOS over-the-air update (BUD-87): the page says it drew, finds a new version, offers it; Settings checks on request', async t => {
  const nat = nativeApp();
  nat.st.ota.status = 'ready';
  const cfg = { dayStart: '00:00', v: 2, lang: 'mn', onboarded: true, tasks: [{ id: 'a', name: 'Ном унших', start: '2026-11-01' }] };
  const { page } = await open(t, `()=>{localStorage.elsen_cfg=${JSON.stringify(JSON.stringify(cfg))};localStorage.elsen_hist='{}'}`, { setup: nat.setup });
  await until(() => nat.st.ota.ok === 1, 'ok() once the page has drawn');
  assert.equal(await page.evaluate(() => localStorage.elsen_ota_seen), 'abc1234');
  await until(() => nat.st.ota.checks === 1, 'looks for a new version after start', 8000);
  await until(async () => (await page.textContent('#toastMsg')) === 'Шинэ хувилбар бэлэн боллоо', 'offered');
  await page.click('#toastBtn');
  await until(() => nat.st.ota.applied === 1, 'applied on the button');
  // Settings: version and a check on request
  nat.st.ota.status = 'none';
  await prof(page, '#otaSec');
  assert.ok(await page.isVisible('#otaSec'));
  await prof(page, '#otaBtn'); await page.click('#otaBtn');
  await until(async () => /Хувилбар abc1234 · Хамгийн сүүлийн хувилбар байна ✓/.test(await page.textContent('#otaNote')), 'up to date');
  nat.st.ota.status = 'app';
  await prof(page, '#otaBtn'); await page.click('#otaBtn');
  await until(async () => /App Store/.test(await page.textContent('#otaNote')), 'needs a new app');
  // coming back to the screen does not check again within 30 min
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  assert.equal(nat.st.ota.checks, 3);
  // the first start of a new version says so, once
  await page.evaluate(() => { localStorage.elsen_ota_seen = 'old0000'; });
  await page.reload();
  await until(async () => (await page.textContent('#toastMsg')) === 'Апп шинэчлэгдлээ ✓ Хувилбар abc1234', 'updated note');
  assert.equal(await page.evaluate(() => localStorage.elsen_ota_seen), 'abc1234');
  // the data is untouched by all of it
  assert.deepEqual(JSON.parse(await page.evaluate(() => localStorage.elsen_cfg)).tasks.map(x => x.id), ['a']);
});

test('iOS Apple Health (BUD-93): a habit ticks itself when Health has it, from Settings with a threshold; read only, never unticks', async t => {
  const nat = nativeApp();
  nat.st.health = { run: 25, steps: 3000, sleep: 7.5 * 60 };
  const cfg = { dayStart: '00:00', v: 2, lang: 'mn', onboarded: true, tasks: [
    { id: 'r', name: 'Гүйх', start: '2026-11-01', health: { k: 'run', n: 20 } },
    { id: 's', name: 'Алхах', start: '2026-11-01', health: { k: 'steps', n: 8000 } },
    { id: 'z', name: 'Эрт унтах', start: '2026-11-01', health: { k: 'sleep', n: 7 } },
    { id: 'b', name: 'Ном унших', start: '2026-11-01' }] };
  const { page } = await open(t, `()=>{localStorage.elsen_cfg=${JSON.stringify(JSON.stringify(cfg))};localStorage.elsen_hist='{}'}`,
    { setup: nat.setup, time: new Date(2026, 10, 18, 12, 0) });
  await until(async () => page.evaluate(() => !!(hist['2026-11-18'] || {}).r), 'run 25 min ≥ 20 → ✓');
  await until(async () => page.evaluate(() => !!(hist['2026-11-18'] || {}).z), 'sleep 7.5 h ≥ 7 → ✓');
  assert.equal(await page.evaluate(() => (hist['2026-11-18'] || {}).s), undefined, '3000 steps < 8000');
  assert.match(await page.textContent('#toastMsg'), /Health-ээс «.*» бүртгэгдлээ!/);
  // today since the day start; sleep from 18:00 the evening before
  const r = nat.st.reads.find(x => x[0] === 'run'), z = nat.st.reads.find(x => x[0] === 'sleep');
  assert.equal(r[1], +new Date(2026, 10, 18, 0, 0)); assert.equal(z[1], +new Date(2026, 10, 17, 18, 0));
  // more steps later, back on screen → ✓; the habit without Health is never touched
  nat.st.health.steps = 9000;
  await page.evaluate(() => healthSync());
  assert.ok(await page.evaluate(() => !!hist['2026-11-18'].s));
  assert.equal(await page.evaluate(() => hist['2026-11-18'].b), undefined);
  // BUD-136 A2: Health is hidden for now. A habit without it shows no option; a linked one keeps its row (to unlink)
  await editHabit(page, 3);
  assert.equal(await page.locator('#heEdit .fq.health select').count(), 0, 'no new Health link while hidden');
  await page.click('#heClose');
  await editHabit(page, 0);
  const sel = page.locator('#heEdit .fq.health select');
  assert.equal(await sel.count(), 1); assert.equal(await sel.inputValue(), 'run');
  await sel.selectOption(''); await saveHabit(page);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.elsen_cfg).tasks[0].health), null);
});

test('store build takes only text and fonts over the air (BUD-103 B): a code change waits for the App Store', async t => {
  const { execFileSync } = await import('node:child_process');
  const fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path');
  const swift = fs.readFileSync(new URL('../ios/App/App/LiveUpdate.swift', import.meta.url), 'utf8');
  const part = swift.match(/\/\/ BEGIN OTAPolicy[^\n]*\n([\s\S]*?)\/\/ END OTAPolicy/);
  assert.ok(part, 'the OTAPolicy part is marked in LiveUpdate.swift');
  assert.match(swift, /if OTAPolicy\.storeBuild \{\s*let no = OTAPolicy\.blocked\(new: files, bundled: own\)[\s\S]*?return \.needsApp\(v\)/, 'check() refuses before any download');
  assert.match(swift, /if OTAPolicy\.storeBuild && !OTAPolicy\.dataOnly\(path\) \{\s*\/\/[^\n]*\n\s*data = try Data\(contentsOf: bundleDir/, 'code files are copied from the app, not downloaded');
  try { execFileSync('swiftc', ['--version'], { stdio: 'ignore' }); } catch { t.skip('no swiftc on this machine'); return; }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'policy.swift'), 'import Foundation\n' + part[1]);
  fs.writeFileSync(path.join(dir, 'main.swift'), `
let own = ["index.html": "aa", "native.js": "bb", "i18n.js": "cc", "words.js": "dd", "fonts/a.woff2": "ee", "lib/x.js": "ff"]
func out(_ n: [String: String]) -> String { OTAPolicy.blocked(new: n, bundled: own).joined(separator: ",") }
var n = own; n["i18n.js"] = "c2"; n["words.js"] = "d2"; n["fonts/a.woff2"] = "e2"; n["fonts/b.woff2"] = "new"
print("text:" + out(n))
n = own; n["index.html"] = "a2"; print("html:" + out(n))
n = own; n["lib/y.js"] = "new"; print("newcode:" + out(n))
n = own; n["native.js"] = nil; print("gone:" + out(n))
n = own; n["index.html"] = "AA"; print("case:" + out(n))
print("data:" + [OTAPolicy.dataOnly("i18n.js"), OTAPolicy.dataOnly("words.js"), OTAPolicy.dataOnly("fonts/x.woff2"), OTAPolicy.dataOnly("index.html"), OTAPolicy.dataOnly("i18n.js.map"), OTAPolicy.dataOnly("fonts/../index.html")].map { $0 ? "1" : "0" }.joined())
print("debug:" + (OTAPolicy.storeBuild ? "store" : "dev"))
`);
  for (const [flags, mode] of [[[], 'store'], [['-D', 'DEBUG'], 'dev']]) {
    execFileSync('swiftc', [...flags, '-o', path.join(dir, 'p'), path.join(dir, 'policy.swift'), path.join(dir, 'main.swift')], { stdio: 'pipe' });
    const r = execFileSync(path.join(dir, 'p'), { encoding: 'utf8' }).trim().split('\n');
    assert.deepEqual(r, ['text:', 'html:index.html', 'newcode:lib/y.js', 'gone:native.js', 'case:', 'data:111000', 'debug:' + mode]);
  }
  // the build's warning (scripts/build-web.mjs) follows the same rule
  const { storeOnly, otaDataOnly } = await import('../scripts/build-web.mjs');
  const own = { 'index.html': 'aa', 'native.js': 'bb', 'i18n.js': 'cc', 'words.js': 'dd', 'fonts/a.woff2': 'ee', 'lib/x.js': 'ff' };
  assert.deepEqual(storeOnly({ ...own, 'i18n.js': 'c2', 'words.js': 'd2', 'fonts/b.woff2': 'n' }, own), []);
  assert.deepEqual(storeOnly({ ...own, 'index.html': 'a2', 'lib/y.js': 'n' }, own), ['index.html', 'lib/y.js']);
  assert.deepEqual(['i18n.js', 'words.js', 'fonts/x.woff2', 'index.html', 'i18n.js.map', 'fonts/../index.html'].map(otaDataOnly), [true, true, true, false, false, false]);
  // i18n.js and words.js stay data: no function in them, so what comes over the air carries no logic
  for (const f of ['i18n.js', 'words.js']) {
    const src = fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
    assert.doesNotMatch(src.replace(/"(?:[^"\\\n]|\\.)*"/g, '""').replace(/'(?:[^'\\\n]|\\.)*'/g, "''"), /\bfunction\b|=>|\beval\b|\bimport\b/, f + ' must hold data only');
  }
});

test('update.sig: update.json is signed with the over-the-air key (BUD-87); a changed byte or another key fails', async () => {
  const { verifySig, OTA_PUBLIC_KEY } = await import('../scripts/build-web.mjs');
  const json = fs.readFileSync(path.join(ROOT, 'update.json')), sig = fs.readFileSync(path.join(ROOT, 'update.sig'), 'utf8');
  assert.ok(verifySig(json, sig), 'update.sig does not match update.json: run npm run build with the signing key');
  const bad = Buffer.from(json); bad[bad.length - 3] ^= 1;
  assert.equal(verifySig(bad, sig), false);
  assert.equal(verifySig(json, Buffer.alloc(64).toString('base64')), false);
  const swift = fs.readFileSync(path.join(ROOT, 'ios/App/App/LiveUpdate.swift'), 'utf8');
  assert.ok(swift.includes(`"${OTA_PUBLIC_KEY}"`), 'the app has the same public key');
});

test('update.json lists every web file with its sha256 (run npm run build before committing)', async () => {
  const { manifest } = await import('../scripts/build-web.mjs');
  const live = JSON.parse(fs.readFileSync(path.join(ROOT, 'update.json'), 'utf8'));
  assert.deepEqual(live, manifest(), 'update.json is out of date: run npm run build');
  for (const f of ['index.html', 'i18n.js', 'words.js', 'native.js', 'fonts/fonts.css']) assert.ok(live.files[f], f);
  assert.equal(live.minNative, 1);
  assert.ok(Number.isInteger(live.seq) && live.seq >= 1, 'update.json has a seq');
});

test('update.json seq orders the versions: up by one on any change, the same on a rebuild; the app never goes back (BUD-106)', async () => {
  const { manifest, nextSeq } = await import('../scripts/build-web.mjs');
  // the rule
  assert.equal(nextSeq({}, 'aaa'), 1, 'the first version');
  assert.equal(nextSeq({ version: 'aaa' }, 'aaa'), 1, 'a list from before seq: 1');
  assert.equal(nextSeq({ version: 'aaa', seq: 7 }, 'aaa'), 7, 'a rebuild of the same files keeps it');
  assert.equal(nextSeq({ version: 'aaa', seq: 7 }, 'bbb'), 8, 'new files: one up');
  assert.equal(nextSeq({ version: 'aaa', seq: -3 }, 'bbb'), 1);
  assert.equal(nextSeq({ version: 'aaa', seq: '9' }, 'bbb'), 1, 'only a whole number counts');
  // on the real files: a rebuild changes nothing, any edit is one up
  const now = manifest();
  assert.equal(manifest(undefined, now).seq, now.seq);
  assert.equal(manifest(undefined, { ...now, version: 'other' }).seq, now.seq + 1);
  // the app: a version is taken only when its seq is above the running one, and seq is in the signed list
  const swift = fs.readFileSync(path.join(ROOT, 'ios/App/App/LiveUpdate.swift'), 'utf8');
  assert.match(swift, /func newer\(_ candidate: Int, than current: Int\) -> Bool \{ candidate > current \}/);
  assert.match(swift, /guard newer\(seq\(m\), than: runningSeq\) else/, 'check() skips a version that is not newer');
  assert.match(swift, /!newer\(seq\(in: dir\(c\)\), than: bundledSeq\)/, 'a start drops downloaded files not newer than the app\'s own');
  assert.match(swift, /newer\(seq\(in: dir\(r\)\), than: runningSeq\) else \{ return nil \}/, 'apply() too');
  assert.ok(swift.indexOf('signed(d, sig: sig)') < swift.indexOf('guard newer(seq(m)'), 'seq is read only from a signed list');
});

test('sound and the silent switch: the iOS app speaks through the phone (BUD-92); the web sets playback only while speaking; the only 🎤 is inside "+"', async t => {
  const stub = `Object.defineProperty(navigator,'audioSession',{value:{type:'auto'}});
      Object.defineProperty(window,'speechSynthesis',{value:{cancel(){},speak(u){(window.__said=window.__said||[]).push(u)}}})`;
  const cfg = { dayStart: '00:00', v: 2, lang: 'mn', onboarded: true, tasks: [{ id: 'a', name: 'Ном унших', start: '2026-11-01' }] };
  const seed = `()=>{localStorage.elsen_cfg=${JSON.stringify(JSON.stringify(cfg))};localStorage.elsen_hist='{}'}`;
  // iOS app: the native voice says it (it sets the sound up itself), the web speechSynthesis stays silent
  const nat = nativeApp();
  const { page } = await open(t, seed, { setup: async ctx => { await nat.setup(ctx); await ctx.addInitScript(stub); } });
  await page.evaluate(() => sayWord('hello'));
  await page.evaluate(() => sayWord('world'));
  await until(() => nat.st.said.length === 2, 'spoken natively');
  assert.deepEqual(nat.st.said, [['hello', 'en-GB'], ['world', 'en-GB']]);
  assert.equal(await page.evaluate(() => (window.__said || []).length), 0);
  // no 🎤 in the header: the only one is inside "+"
  assert.equal(await page.locator('#micBtn').count(), 0);

  // web: "playback" only while speaking, then back to "ambient" (chime and sand respect the switch)
  const { page: w } = await open(t, seed, { setup: ctx => ctx.addInitScript(stub) });
  assert.equal(await w.evaluate(() => navigator.audioSession.type), 'ambient');
  await w.evaluate(() => sayWord('hello'));
  assert.equal(await w.evaluate(() => navigator.audioSession.type), 'playback');
  await w.evaluate(() => sayWord('world'));                            // a newer one starts: the first ending changes nothing
  await w.evaluate(() => window.__said[0].onend());
  assert.equal(await w.evaluate(() => navigator.audioSession.type), 'playback');
  await w.evaluate(() => window.__said[1].onend());
  assert.equal(await w.evaluate(() => navigator.audioSession.type), 'ambient');
  assert.deepEqual(await w.evaluate(() => window.__said.map(u => [u.text, u.lang])), [['hello', 'en-GB'], ['world', 'en-GB']]);
});

test('iOS first start shows how to add the widget, folded on the same screen; the web version has none', async t => {
  const nat = nativeApp();
  const { page } = await open(t, null, { setup: nat.setup, fresh: true, time: new Date(2026, 10, 18, 12, 0) });
  assert.deepEqual(await page.evaluate(() => ONB_STEPS()), ['one', 'day', 'lang', 'city']);   // BUD-136 Б4
  assert.equal(await page.textContent('#onbBody .onbwidget summary'), '🧩 Add a widget to your Home Screen');   // a new phone in English
  assert.ok(await page.isHidden('#onbBody .onbsteps'));
  await page.click('#onbBody .onbwidget summary');
  assert.equal(await page.locator('#onbBody .onbsteps li').count(), 4);
  await page.click('#onbNext'); await onbRest(page);
  assert.ok(await page.isHidden('#onb'));
  const { page: web } = await open(t, null, { fresh: true });
  assert.equal(await web.locator('#onbBody .onbwidget').count(), 0);
});

test('web: the medical note is there in every language and native.js stays out of the way', async t => {
  const { page } = await open(t);
  assert.equal(await page.evaluate(() => window.NATIVE), false);
  await page.click('#openSet'); await prof(page, '#langSel'); await page.selectOption('#langSel', 'en');
  await page.waitForFunction(() => document.documentElement.lang === 'en');
  assert.match(await page.textContent('#v-food .disclaim'), /not medical advice/);
  assert.ok(await page.isHidden('#otaSec'), 'the web version updates through its service worker, no update section');
  await editHabit(page, 0); assert.equal(await page.locator('#heEdit .fq.health').count(), 0, 'Health only in the iOS app'); await page.click('#heClose');
});

test('privacy and support pages: one language at a time, the other page keeps it; linked from Settings', async t => {
  const { page, ctx } = await open(t);
  await page.click('#openSet'); await prof(page, '#langSel'); await page.selectOption('#langSel', 'cs');
  await page.waitForFunction(() => document.documentElement.lang === 'cs');
  await page.click('#openSet');
  assert.equal(await page.textContent('#privLink b'), '🔒 Ochrana soukromí');
  assert.match(await page.getAttribute('#privLink', 'href'), /^https:\/\/abudhuu-arch\.github\.io\/elsen-tsag\/privacy\.html\?lang=cs$/);
  assert.equal(await page.getAttribute('#helpLink', 'target'), '_blank');
  for (const name of ['privacy', 'support']) {
    const p = await ctx.newPage(), errs = [];
    p.on('pageerror', e => errs.push(e.message)); p.on('response', r => { if (r.status() >= 400) errs.push(r.url()); });
    await p.goto(base + name + '.html?lang=en');
    assert.equal(await p.locator('article:visible').count(), 1);
    assert.equal(await p.getAttribute('html', 'lang'), 'en');
    assert.match(await p.textContent('article:visible h1'), name === 'privacy' ? /Privacy Policy/ : /Support/);
    await p.click('.lang button[data-l="mn"]');
    assert.equal(await p.locator('article:visible').getAttribute('lang'), 'mn');
    assert.match(await p.locator('article:visible a[href*="' + (name === 'privacy' ? 'support' : 'privacy') + '.html"]').first().getAttribute('href'), /\?lang=mn$/);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
    assert.deepEqual(errs, []); await p.close();
  }
});

test('share card (BUD-94): a milestone or the week as a picture, Story or square, names only when chosen, the app link with it', async t => {
  const cfg = { dayStart: '00:00', v: 2, tasks: [{ id: 'w', name: 'Алхах', start: '2026-11-10' }, { id: 'p', name: 'Нууц дадал', start: '2026-11-10' }] };
  const hist = {}; for (let d = 12; d <= 17; d++) hist[`2026-11-${d}`] = { w: '19:00', p: '20:00' };
  const seed = `()=>{localStorage.elsen_cfg=${JSON.stringify(JSON.stringify(cfg))};localStorage.elsen_hist=${JSON.stringify(JSON.stringify(hist))};localStorage.elsen_notes='{"2026-11-17":"нууц тэмдэглэл"}'}`;
  const shared = [];
  const { page } = await open(t, seed, { time: new Date(2026, 10, 18, 12, 0), setup: async ctx => {
    await ctx.exposeFunction('__shared', o => shared.push(o));
    await ctx.addInitScript(() => { Object.defineProperty(navigator, 'canShare', { value: () => true }); Object.defineProperty(navigator, 'share', { value: async o => window.__shared({ text: o.text, files: o.files.map(f => [f.name, f.type, f.size]) }) }); });
  } });
  const size = () => page.evaluate(() => new Promise(r => { const i = document.getElementById('scardImg'); const go = () => r([i.naturalWidth, i.naturalHeight]); i.complete && i.naturalWidth ? go() : i.onload = go; }));
  // a new badge: the celebration's Share opens the card with the habit's name
  await page.locator('#tasks .task').nth(0).locator('.box').click();
  await page.waitForSelector('#bpop:not([hidden])');
  await page.click('#bpopShare');
  await page.waitForSelector('#scard:not([hidden])');
  assert.deepEqual(await size(), [1080, 1920]);
  assert.ok(await page.isChecked('#scardNames'));
  assert.match(await page.getAttribute('#scardImg', 'alt'), /7 хоногийн тэмдэг: Алхах/);
  await page.screenshot({ path: path.join(os.tmpdir(), 'elsen-scard-badge.png') });
  await page.click('#scardSize [data-s="square"]');
  await page.waitForFunction(() => document.getElementById('scardImg').naturalHeight === 1080);
  assert.equal(await page.getAttribute('#scardSize [data-s="square"]', 'aria-checked'), 'true');
  await page.uncheck('#scardNames');
  assert.doesNotMatch(await page.getAttribute('#scardImg', 'alt'), /Алхах/);
  await page.click('#scardGo');
  await until(() => shared.length === 1, 'shared');
  assert.deepEqual(shared[0].files.map(f => f.slice(0, 2)), [['elsen-tsag-badge-square.png', 'image/png']]);
  assert.ok(shared[0].files[0][2] > 10000, 'a real picture');
  assert.match(shared[0].text, /https:\/\/abudhuu-arch\.github\.io\/elsen-tsag\//);
  assert.doesNotMatch(shared[0].text, /Алхах|нууц/);
  await page.keyboard.press('Escape');
  assert.ok(await page.isHidden('#scard')); assert.ok(await page.isVisible('#bpop'), 'Escape closes only the card');
  await page.click('#bpopOk');
  // the week from Stats: no names unless chosen, never notes
  await page.click('.vbtn[data-v="v-stat"]');
  await page.click('#wkShare');
  await page.waitForSelector('#scard:not([hidden])');
  assert.ok(!(await page.isChecked('#scardNames')));
  const alt = await page.getAttribute('#scardImg', 'alt');
  assert.match(alt, /Энэ долоо хоног: \d+% хийсэн/); assert.doesNotMatch(alt, /Алхах|Нууц|нууц/);
  await page.screenshot({ path: path.join(os.tmpdir(), 'elsen-scard-week.png') });
  await page.click('#scardX'); assert.ok(await page.isHidden('#scard'));
});

test('share card (BUD-94) in English and Czech: no Mongolian text left', async t => {
  for (const lang of ['en', 'cs']) {
    const { page } = await open(t, `()=>{localStorage.elsen_cfg=JSON.stringify({lang:'${lang}',v:2,tasks:[{id:'a',name:'Run',start:'2026-11-10'}]});localStorage.elsen_hist=JSON.stringify({'2026-11-17':{a:'08:00'}})}`, { time: new Date(2026, 10, 18, 12, 0) });
    await page.click('.vbtn[data-v="v-stat"]'); await page.click('#wkShare');
    const txt = await page.evaluate(() => document.getElementById('scard').innerText + ' ' + document.getElementById('scardImg').alt + ' ' + document.getElementById('wkShare').getAttribute('aria-label'));
    assert.doesNotMatch(txt, /[А-Яа-яӨөҮү]/, lang + ': ' + txt);
    await page.screenshot({ path: path.join(os.tmpdir(), `elsen-scard-${lang}.png`) });
  }
});

test('calm mode before sleep (BUD-95): offered 30 min before bed, feeds the evening review and tomorrow morning, 1 minute of breathing', async t => {
  const cfg = { dayStart: '00:00', sleepS: '23:00', sleepE: '07:00', v: 2, tasks: [{ id: 'a', name: 'Ном унших' }] };
  // 22:00: not yet; 22:31: offered
  const { page } = await open(t, `()=>{localStorage.elsen_cfg=${JSON.stringify(JSON.stringify(cfg))};localStorage.elsen_hist='{}';localStorage.elsen_focus=${JSON.stringify(JSON.stringify({ '2026-11-19': { t: 'Өмнө бичсэн', d: false } }))}}`,
    { time: new Date(2026, 10, 18, 22, 31) });
  await showCard(page, 'reviewSec');                       // the calm offer is inside the evening card
  assert.ok(await page.isVisible('#calmOffer'));
  await page.click('#calmStart');
  assert.ok(await page.isVisible('#calm'));
  assert.equal(await page.textContent('#calmStep'), '1/3 алхам');
  assert.ok(await page.isDisabled('#calmNext'), 'a rating first');
  await page.click('#calmBody .rates button:nth-child(4)');
  await page.fill('#calmGood', 'Найзтайгаа алхсан');
  await page.click('#calmNext');
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.elsen_review)['2026-11-18']), { r: 4, n: 'Найзтайгаа алхсан' });
  // tomorrow's one thing: what was already there is shown to edit, not replaced unseen
  assert.equal(await page.inputValue('#calmNextIn'), 'Өмнө бичсэн');
  await page.fill('#calmNextIn', 'Тайлангаа дуусгах');
  await page.click('#calmNext');
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.elsen_focus)['2026-11-19']), { t: 'Тайлангаа дуусгах', d: false });
  // breathing: counts down from 60, in and out
  assert.equal(await page.textContent('#calmT'), '1 минут амьсгал');
  await page.waitForFunction(() => /Амьсгал ав/.test(document.getElementById('calmSay').textContent));
  assert.ok(await page.evaluate(() => document.getAnimations().some(a => a.playState === 'running')), 'the light breathes (transform)');
  await page.click('#calmNext');
  assert.equal(await page.textContent('#calmT'), 'Сайхан амраарай');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.elsen_calm)['2026-11-18']), 'done');
  await page.click('#calmNext');
  assert.ok(await page.isHidden('#calm')); assert.ok(await page.isHidden('#calmOffer'), 'once a day');
  assert.ok(await page.evaluate(() => DATA_KEYS.includes('elsen_calm')));
  // the evening review shows the same rating
  assert.equal(await page.getAttribute('#rates button:nth-child(4)', 'aria-checked'), 'true');
});

test('calm mode (BUD-95): follows the shift (sleeping in the morning after a night shift), "Not today" hides it, English has no Mongolian left', async t => {
  const shifts = { on: true, every: 1, from: '2026-11-18', cur: 0, list: [{ name: 'Шөнө', sleepS: '08:00', sleepE: '16:00', workS: '22:00', workE: '06:00' }] };
  const cfg = { dayStart: '00:00', sleepS: '23:00', sleepE: '07:00', v: 2, lang: 'en', tasks: [{ id: 'a', name: 'Read' }], shifts };
  const { page } = await open(t, `()=>{localStorage.elsen_cfg=${JSON.stringify(JSON.stringify(cfg))};localStorage.elsen_hist='{}'}`, { time: new Date(2026, 10, 18, 7, 40) });
  const night = await page.evaluate(() => sch(dayKey(new Date())).sleepS);
  if (night === 480) {                          // the shift is read as planned: offered at 07:40, before sleeping at 08:00
    await showCard(page, 'reviewSec');                       // the calm offer is inside the evening card
  assert.ok(await page.isVisible('#calmOffer'));
    await page.click('#calmStart');
    const txt = await page.evaluate(() => document.getElementById('calm').innerText);
    assert.doesNotMatch(txt, /[А-Яа-яӨөҮү]/, txt);
    await page.click('#calmX');
    await page.click('#calmLater');
    assert.ok(await page.isHidden('#calmOffer'));
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.elsen_calm)['2026-11-18']), 'later');
  } else assert.fail('shift schedule not applied: sleepS ' + night);
});

test('lite mode (BUD-90): reduce transparency or frames missed for 3 s turn the heavy effects off; normal frames do not', async t => {
  const { page } = await open(t);
  assert.equal(await page.evaluate(() => LITE.on), false);
  // a new tab arrives softly (transform + opacity), only on a real change
  await page.click('.vbtn[data-v="v-stat"]');
  assert.deepEqual(await page.evaluate(() => document.getElementById('v-stat').getAnimations().map(a => Object.keys(a.effect.getKeyframes()[0]).filter(k => !['offset', 'easing', 'composite', 'computedOffset'].includes(k)).sort().join())), ['opacity,transform']);
  await page.click('.vbtn[data-v="v-day"]');
  // 3 s of steady 33 ms frames: stays
  assert.equal(await page.evaluate(() => { LITE.t0 = 0; let ts = 1000; fpsWatch(33, ts); for (let i = 0; i < 100; i++) fpsWatch(33, ts += 33); return LITE.on; }), false);
  // 3 s of 80 ms frames: lite, the grains stop, the dashed stream shows
  assert.ok(await page.evaluate(() => (gRaf || gWait) !== 0));
  assert.equal(await page.evaluate(() => { LITE.t0 = 0; let ts = 9000; fpsWatch(80, ts); for (let i = 0; i < 45; i++) fpsWatch(80, ts += 80); return LITE.why; }), 'fps');
  assert.equal(await page.evaluate(() => gRaf || gWait), 0);
  assert.ok(await page.evaluate(() => document.documentElement.classList.contains('lite')));
  await page.click('.vbtn[data-v="v-sw"]');
  assert.equal(await page.evaluate(() => document.getElementById('v-sw').getAnimations().length), 0, 'no tab animation in lite mode');
  await page.click('.vbtn[data-v="v-day"]');
  assert.equal(await page.evaluate(() => gRaf || gWait), 0, 'stays off');
  const ctx = await browser.newContext({ reducedMotion: 'no-preference' });
  await ctx.route('https://api.open-meteo.com/**', r => r.abort());
  const p2 = await ctx.newPage(); await p2.emulateMedia({ reducedMotion: 'reduce' }); await p2.goto(base);
  assert.equal(await p2.evaluate(() => LITE.why), 'motion'); await ctx.close();
});

test('weather (BUD-107): Open-Meteo with the sun\'s place, no new permission; rain or snow in the hourglass, clouds in the sky, a small ° on the sun line', async t => {
  const asked = []; let reply = { temperature_2m: -3.6, weather_code: 73, cloud_cover: 100 };
  const setup = ctx => ctx.route('https://api.open-meteo.com/**', r => { asked.push(r.request().url()); r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ current: reply }) }); });
  const { page } = await open(t, null, { tz: 'Europe/Prague', setup, time: new Date(2026, 11, 9, 12, 0) });
  assert.equal(asked.length, 0, 'not before the page has drawn');
  await until(() => asked.length === 1, 'asked once, after the first paint');
  const u = new URL(asked[0]);
  assert.deepEqual([u.origin + u.pathname, u.searchParams.get('latitude'), u.searchParams.get('longitude'), u.searchParams.get('current')],
    ['https://api.open-meteo.com/v1/forecast', '50.1', '14.4', 'temperature_2m,weather_code,cloud_cover']);
  assert.deepEqual([u.searchParams.get('daily'), u.searchParams.get('hourly')], ['temperature_2m_max,temperature_2m_min,precipitation_probability_max', 'precipitation_probability,weather_code']);
  await until(async () => /🌨 -4° цастай$/.test(await page.textContent('#wxLine')), 'snow and -4° under the hourglass (BUD-128)');
  assert.equal(await page.evaluate(() => WX_KIND), 'snow');
  assert.ok(await page.evaluate(() => document.documentElement.classList.contains('wx-cloud')), 'clouds in the sky');
  assert.ok(await page.isVisible('#clouds'));
  await until(() => page.evaluate(() => wxP.length === 22 && wxP.every(p => p.snow)), 'flakes fall in the glass');
  // not again within the hour; a new hour asks again
  await page.evaluate(() => wxCheck()); assert.equal(asked.length, 1);
  reply = { temperature_2m: 11.2, weather_code: 61, cloud_cover: 90 };
  await page.clock.setFixedTime(new Date(2026, 11, 9, 13, 5)); await page.evaluate(() => { WX.at = Date.now() - 3600001; return wxCheck(); });
  await until(async () => /🌧 11° бороотой$/.test(await page.textContent('#wxLine')), 'rain');
  await until(() => page.evaluate(() => wxP.length === 26 && wxP.every(p => !p.snow)), 'drops');
  // clear sky: no clouds, nothing in the glass, just the temperature
  reply = { temperature_2m: 20, weather_code: 1, cloud_cover: 20 };
  await page.evaluate(() => wxCheck(true));
  await until(async () => /☀️ 20° тунгалаг$/.test(await page.textContent('#wxLine')), 'clear');
  assert.equal(await page.isVisible('#clouds'), false); assert.equal(await page.evaluate(() => WX_KIND), '');
  // kept between visits; older than 3 hours → not shown
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.elsen_wx).t), 20);
  await page.evaluate(() => { WX.at = Date.now() - 3 * 3600000 - 1; wxBusy = true; wxApply(); });
  assert.ok(await page.isHidden('#wxLine'));
  await page.evaluate(() => { wxBusy = false; });
  // Settings: turned off → no ask, nothing shown
  await page.click('#openSet'); assert.ok(await page.isChecked('#wxOn')); await prof(page, '#wxOn'); await page.click('label:has(#wxOn)'); await saveProf(page);
  const n = asked.length; await page.evaluate(() => wxCheck(true)); assert.equal(asked.length, n);
  assert.ok(await page.isHidden('#wxLine'));
  // a rough place (unknown time zone) is never sent
  const { page: p2 } = await open(t, null, { tz: 'Pacific/Galapagos', setup });
  await p2.evaluate(() => { cfg.wx = true; wxReady = true; return wxCheck(true); });
  assert.equal(asked.length, n, 'no guess is sent');
  assert.equal(await p2.evaluate(() => sunPlace().rough), true);
});

test('swipe between screens (BUD-107): 📖 · Day · ⏱ · 🥣 · 📊 side by side; stars streak for 0.3 s; Reduce Motion just switches', async t => {
  const { page } = await open(t, null, { time: new Date(2026, 11, 8, 12, 0) });
  const swipe = (sel, dx, dy = 0) => page.evaluate(([sel, dx, dy]) => {
    const el = document.querySelector(sel), r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + Math.min(20, r.height / 2);
    const T = (cx, cy) => new Touch({ identifier: 1, target: el, clientX: cx, clientY: cy });
    el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [T(x, y)], changedTouches: [T(x, y)] }));
    el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [], changedTouches: [T(x + dx, y + dy)] }));
    return document.querySelector('.view.on').id;
  }, [sel, dx, dy]);
  assert.deepEqual(await page.evaluate(() => viewsOn()), ['v-read', 'v-day', 'v-sw', 'v-food', 'v-stat']);
  assert.equal(await swipe('#v-day .sh', -120), 'v-sw', 'swipe left → the next screen');
  assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('warp')).display), 'block', 'the stars streak');
  await until(async () => await page.evaluate(() => document.getElementById('warp').hidden), 'warp gone after 0.3 s', 2000);
  assert.equal(await swipe('#v-sw .clock', -120), 'v-food');
  assert.equal(await swipe('#v-food h2', -120), 'v-stat');
  assert.equal(await swipe('#v-stat .mnav h2', -120), 'v-stat', 'the last one stays');
  assert.equal(await swipe('#v-stat .mnav h2', 120), 'v-food', 'swipe right → back');
  assert.equal(await swipe('#v-food h2', 30), 'v-food', 'a short move is not a swipe');
  assert.equal(await swipe('#v-food h2', 90, 120), 'v-food', 'mostly up or down is scrolling');
  assert.equal(await swipe('#v-food input[type=text]', 120), 'v-food', 'not from a field');
  await page.click('.vbtn[data-v="v-day"]');
  assert.equal(await swipe('#v-day .sh', 120), 'v-read');
  await page.click('.vbtn[data-v="v-day"]');
  // turned-off extras are skipped
  await page.evaluate(() => { cfg.x = { sw: false, now: false, food: true }; applyX(); });
  assert.equal(await swipe('#v-day .sh', -120), 'v-food');
  // Reduce Motion: a plain switch, no stars, no slide
  const ctx = await browser.newContext({ reducedMotion: 'reduce' });
  await ctx.route('https://api.open-meteo.com/**', r => r.abort());
  const p2 = await ctx.newPage(); await p2.goto(base);
  await p2.evaluate(() => { localStorage.elsen_cfg = JSON.stringify({ v: 2, xv: 2, lang: 'mn', onboarded: true, tasks: [{ id: 'a', name: 'Ном унших', start: '2026-11-01' }] }); }); await p2.reload();
  await p2.evaluate(() => swipeView(1));
  assert.equal(await p2.evaluate(() => document.querySelector('.view.on').id), 'v-sw');
  assert.deepEqual(await p2.evaluate(() => { const w = document.getElementById('warp'); return [!!w && !w.hidden, document.getElementById('v-sw').getAnimations().length]; }), [false, 0]);
  await ctx.close();
});

test('tilting sand (BUD-90): off until turned on in Settings; the tilt pulls the grains sideways; stops with the Day tab', async t => {
  // the iPhone asks for the motion sensor when the setting is switched on: granted here, refused below
  const perm = { answer: 'granted', asked: 0 };
  // noon: a full top bulb drops grains (near midnight almost no sand is left and the grains never come, BUD-136)
  const { page } = await open(t, null, { time: new Date(2026, 11, 1, 12, 0), setup: async ctx => {
    await ctx.exposeFunction('__motion', () => (perm.asked++, perm.answer));
    await ctx.addInitScript(() => { DeviceOrientationEvent.requestPermission = () => window.__motion(); });
  } });
  assert.equal(await page.evaluate(() => cfg.tilt), false);
  const tilt = g => page.evaluate(g => dispatchEvent(Object.assign(new Event('deviceorientation'), { gamma: g, beta: 0, alpha: 0 })), g);
  await tilt(45); assert.equal(await page.evaluate(() => tiltX), 0, 'nothing is read while it is off');
  await page.click('#openSet'); await prof(page, '#tiltOn'); await page.click('label:has(#tiltOn)'); assert.ok(await page.isChecked('#tiltOn')); await saveProf(page);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.elsen_cfg).tilt), true);
  await page.click('.vbtn[data-v="v-sw"]'); await page.click('.vbtn[data-v="v-day"]');
  await tilt(45); assert.equal(await page.evaluate(() => tiltX), 1);
  await page.waitForFunction(() => grains.length > 5);
  await page.waitForTimeout(400);
  assert.ok(await page.evaluate(() => grains.reduce((a, g) => a + g.vx, 0) / grains.length > 3), 'grains drift to the low side');
  await page.click('.vbtn[data-v="v-stat"]');
  assert.equal(await page.evaluate(() => tiltLive), false, 'the sensor is let go with the Day tab');
  assert.equal(perm.asked, 1);
  // refused: the setting goes back off and says why
  await page.click('.vbtn[data-v="v-day"]');
  await page.click('#openSet'); await prof(page, '#tiltOn'); await page.click('label:has(#tiltOn)'); await saveProf(page);
  perm.answer = 'denied';
  await page.click('#openSet'); await prof(page, '#tiltOn'); await page.click('label:has(#tiltOn)'); await saveProf(page);
  await page.waitForFunction(() => cfg.tilt === false && JSON.parse(localStorage.elsen_cfg).tilt === false);
});

test('sun clock (BUD-96): sunrise and sunset from the time zone, the sand changes colour with the sun, marks on the day line, polar days', async t => {
  const at = (h, m = 0) => new Date(Date.UTC(2026, 11, 1, h - 1, m));    // Prague (UTC+1), 1 December
  let { page } = await open(t, null, { tz: 'Europe/Prague', time: at(12) });
  const st = await page.evaluate(() => { const s = sunToday(new Date()); const f = d => d.toTimeString().slice(0, 5); return [f(s.rise), f(s.set)]; });
  assert.deepEqual(st, ['07:40', '16:04']);                     // published: 07:39 / 16:03
  assert.match(await page.textContent('#sunLine'), /^🌇 Нар жаргахад 4ц [45]м · 🌅 07:40$/);
  assert.equal(await page.locator('#bar .sunmk').count(), 2);
  assert.equal(await page.getAttribute('#hg', 'data-sun'), 'noon');
  // BUD-149: the sand is «pure gold» now; «Sand» (Badges and themes) still follows the sun
  assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('hg')).getPropertyValue('--sg1').trim()), '#ffe08a');
  await page.evaluate(() => { cfg.theme = 'sand'; renderSun(); });
  assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('hg')).getPropertyValue('--sg1').trim()), '#f6e7c6');
  for (const [h, m, ph] of [[7, 0, 'night'], [7, 20, 'dawn'], [9, 0, 'morning'], [15, 0, 'evening'], [22, 0, 'night']]) {
    ({ page } = await open(t, null, { tz: 'Europe/Prague', time: at(h, m) }));
    assert.equal(await page.getAttribute('#hg', 'data-sun'), ph, h + ':' + m);
  }
  assert.match(await page.textContent('#sunLine'), /^🌅 Маргааш нар 07:41-д мандана$/);
  // Svalbard in June: no sunset; in December: no sunrise
  ({ page } = await open(t, `()=>{localStorage.elsen_cfg=JSON.stringify({v:2,tasks:[],sun:{mode:'gps',lat:78.2,lon:15.6}});localStorage.elsen_hist='{}'}`, { tz: 'Europe/Oslo', time: new Date(Date.UTC(2026, 5, 21, 20)) }));
  assert.equal(await page.textContent('#sunLine'), '☀️ Өнөөдөр нар жаргахгүй');
  assert.equal(await page.locator('#bar .sunmk').count(), 0);
  ({ page } = await open(t, `()=>{localStorage.elsen_cfg=JSON.stringify({v:2,tasks:[],sun:{mode:'gps',lat:78.2,lon:15.6}});localStorage.elsen_hist='{}'}`, { tz: 'Europe/Oslo', time: new Date(Date.UTC(2026, 11, 21, 11)) }));
  assert.equal(await page.textContent('#sunLine'), '🌑 Өнөөдөр нар мандахгүй');
  assert.equal(await page.getAttribute('#hg', 'data-sun'), 'night');
  // Settings: a city; there is no "off" any more (BUD-107: the sun is for everyone)
  await page.click('#openSet'); await prof(page, '#sunSel'); await page.selectOption('#sunSel', { label: 'Улаанбаатар' });
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.elsen_cfg).sun), { mode: 'city', lat: 47.92, lon: 106.92 });
  assert.equal(await page.locator('#sunSel option[value="off"]').count(), 0);
  // someone who had turned it off sees it again, from the time zone
  ({ page } = await open(t, `()=>{localStorage.elsen_cfg=JSON.stringify({v:2,tasks:[],sun:{mode:'off'}});localStorage.elsen_hist='{}'}`, { tz: 'Europe/Prague', time: at(12) }));
  assert.ok(await page.isVisible('#sunLine')); assert.equal(await page.evaluate(() => cfg.sun.mode), 'tz');
  await page.click('#sunLine'); assert.match(await page.textContent('#toastMsg'), /^🌇 Нар жаргахад/, 'a tap shows the whole line');
});

test('sun clock (BUD-96) in English and Czech: the line and the Settings list have no Mongolian left', async t => {
  for (const lang of ['en', 'cs']) {
    const { page } = await open(t, `()=>{localStorage.elsen_cfg=JSON.stringify({lang:'${lang}',v:2,tasks:[]});localStorage.elsen_hist='{}'}`, { tz: 'Asia/Ulaanbaatar', time: new Date(Date.UTC(2026, 11, 1, 4)) });
    await page.click('#openSet');
    const txt = await page.evaluate(() => document.getElementById('sunLine').textContent + [...document.querySelectorAll('#sunSel option')].map(o => o.textContent).join() + document.querySelector('label[for=sunSel]').textContent);
    assert.doesNotMatch(txt, /[А-Яа-яӨөҮү]/, lang + ': ' + txt);
  }
});

test('the moon (BUD-97): phase and lit share, next full and new moon, rise and set, mirrored in the south, a fact on full-moon day', async t => {
  let { page } = await open(t, null, { tz: 'Europe/Prague', time: new Date(Date.UTC(2026, 11, 1, 12)) });
  const m = await page.evaluate(() => { const m = moonToday(new Date()); return { name: m.name, frac: Math.round(m.frac * 100), full: m.full.toISOString().slice(0, 10), nw: m.nw.toISOString().slice(0, 10) }; });
  assert.deepEqual(m, { name: 'Сүүлийн хагас сар', frac: 48, full: '2026-12-24', nw: '2026-12-08' });   // last quarter 1 Dec 06:08 UTC; full 24 Dec 01:28; new 9 Dec 00:52 UTC (8 Dec in our 1-hour margin)
  assert.match(await page.getAttribute('#moonBtn', 'aria-label'), /^Сүүлийн хагас сар · 48%$/);
  assert.equal(await page.locator('#moonBtn svg path').count(), 1);
  await page.click('#moonBtn');
  const msg = await page.textContent('#toastMsg');
  assert.match(msg, /🌕 Тэргэл сар 23 хоногийн дараа/); assert.match(msg, /🌑 Шинэ сар 8 хоногийн дараа/); assert.match(msg, /Сар мандах/);
  assert.doesNotMatch(msg, /Cajochen/);
  // last quarter: lit on the left in the north, on the right in the south
  const side = () => page.evaluate(() => { const m = moonToday(new Date()); const d = new DOMParser().parseFromString(moonSVG(m, m.place.lat < 0, 22), 'image/svg+xml'); return / 0 0 1 0,10 /.test(d.querySelector('path').getAttribute('d')) ? 'right' : 'left'; });
  assert.equal(await side(), 'left');
  ({ page } = await open(t, `()=>{localStorage.elsen_cfg=JSON.stringify({v:2,tasks:[],sun:{mode:'city',lat:-33.87,lon:151.21}});localStorage.elsen_hist='{}'}`, { tz: 'Australia/Sydney', time: new Date(Date.UTC(2026, 11, 1, 2)) }));
  assert.equal(await side(), 'right');
  // full moon day: 🌙 tells a short fact (BUD-107: only there)
  ({ page } = await open(t, null, { tz: 'Europe/Prague', time: new Date(Date.UTC(2026, 11, 24, 9)) }));
  assert.equal(await page.evaluate(() => moonToday(new Date()).name), 'Тэргэл сар');
  await page.click('#moonBtn'); assert.match(await page.textContent('#toastMsg'), /🌕 Өнөөдөр тэргэл сар\. Тэргэл сарын үеэр/);
});

test('ISS (BUD-98): off by default (nothing fetched); on: one orbit file a day, visible passes for the place, a notice 2 minutes before', async t => {
  const tle = fs.readFileSync(path.join(ROOT, 'tests/iss-2026-12-01.tle'), 'utf8');      // CelesTrak, epoch 1 Dec 2026
  const asked = [];
  const nat = nativeApp();
  const setup = async ctx => { await nat.setup(ctx); await ctx.route('https://celestrak.org/**', r => { asked.push(r.request().url()); r.fulfill({ status: 200, contentType: 'text/plain', body: tle, headers: { 'access-control-allow-origin': '*' } }); }); };
  const { page } = await open(t, null, { tz: 'Europe/Prague', time: new Date(Date.UTC(2026, 11, 1, 11)), setup });
  await page.waitForTimeout(2000);
  assert.equal(asked.length, 0, 'nothing is fetched while it is off');
  assert.equal(await page.evaluate(() => !!window.satellite), false, 'the orbit library is not even loaded');
  // BUD-136 A2: 🛰 is hidden and BUD-98 paused; someone who already had it on keeps it
  assert.ok(await page.isHidden('#issBtn'));
  await page.evaluate(() => { cfg.iss = true; store.set('elsen_cfg', cfg); issUpdate(); });
  await until(() => page.evaluate(() => issPasses.length > 0), 'passes worked out', 8000).catch(async e => { throw new Error(e.message + ' ' + await page.evaluate(() => JSON.stringify([issErr, issBusy, cfg.iss, !!window.satellite, iss.at]))); });
  assert.equal(asked.length, 1); assert.doesNotMatch(asked[0], /50\.|14\.|lat|lon/i, 'no location in the request');
  const ps = await page.evaluate(() => issPasses.map(p => [p.start.toTimeString().slice(0, 5), p.max]));
  assert.deepEqual(ps[0], ['17:06', 23]);                                           // dusk pass from the west
  assert.match(await page.evaluate(() => issStatus()), /^Дараагийн нислэг: .*17:06, хамгийн өндөр 23°$/);
  // the iOS app has it scheduled for when it is closed
  await until(() => [...nat.st.pending.values()].some(n => /^🛰 ISS$/.test(n.title)), 'scheduled');
  const n = [...nat.st.pending.values()].find(n => n.title === '🛰 ISS');
  assert.equal(n.body, '2 минутын дараа ISS баруунаас өмнөд тийш нисэнэ. Тэнгэр рүү хар!');
  assert.equal(new Date(n.at).toTimeString().slice(0, 5), '17:04');
  // a second update the same day uses the kept file
  await page.evaluate(() => issUpdate()); await page.waitForTimeout(300);
  assert.equal(asked.length, 1);
});

test('ISS (BUD-98): offline for more than 3 days or no real place → it says so instead of guessing; English text', async t => {
  const old = { tle: fs.readFileSync(path.join(ROOT, 'tests/iss-2026-12-01.tle'), 'utf8').split(/\n/).filter(x => /^[12] 25544/.test(x)).map(x => x.trimEnd()), at: '2026-11-20T10:00:00.000Z' };
  const setup = ctx => ctx.route('https://celestrak.org/**', r => r.fulfill({ status: 200, contentType: 'text/plain', body: '', headers: { 'access-control-allow-origin': '*' } }));   // no usable data (like offline)
  let { page } = await open(t, `()=>{localStorage.elsen_cfg=JSON.stringify({v:2,lang:'en',tasks:[],iss:true});localStorage.elsen_hist='{}';localStorage.elsen_iss=${JSON.stringify(JSON.stringify(old))}}`, { tz: 'Europe/Prague', time: new Date(Date.UTC(2026, 11, 1, 11)), setup });
  await until(() => page.evaluate(() => issErr === 'old'), 'old');
  assert.equal(await page.evaluate(() => issStatus()), "The orbit data is out of date: it updates when you're online.");
  ({ page } = await open(t, `()=>{localStorage.elsen_cfg=JSON.stringify({v:2,tasks:[],iss:true});localStorage.elsen_hist='{}'}`, { tz: 'Pacific/Fiji', time: new Date(Date.UTC(2026, 11, 1, 11)), setup }));
  await until(() => page.evaluate(() => issErr === 'place'), 'place');
});

test('the sky page (BUD-136 A2): 🌙 ☀️ 🌌 under the hourglass; 🌌 opens one «Sky» page: moon, sun, the ISS for those who had it, the day\'s picture', async t => {
  const tle = fs.readFileSync(path.join(ROOT, 'tests/iss-2026-12-01.tle'), 'utf8');
  const asked = [], got = [];
  const setup = async ctx => { await ctx.route('https://celestrak.org/**', r => { asked.push(r.request().url()); r.fulfill({ status: 200, contentType: 'text/plain', body: tle, headers: { 'access-control-allow-origin': '*' } }); });
    ctx.on('request', r => { if (/\/space\//.test(r.url())) got.push(r.url()); }); };
  const seed = `()=>{localStorage.elsen_cfg=JSON.stringify({v:2,tasks:[],sun:{mode:'city',lat:50.08,lon:14.42}});localStorage.elsen_hist='{}'}`;
  const { page } = await open(t, seed, { tz: 'Europe/Prague', time: new Date(Date.UTC(2026, 11, 1, 11)), setup });
  assert.deepEqual(await page.evaluate(() => [...document.querySelector('.sky').children].filter(e => !e.hidden).map(e => e.id)), ['moonBtn', 'sunLine', 'spaceBtn'], 'one row: 🌙 ☀️ 🌌');
  const row = await page.evaluate(() => [...document.querySelector('.sky').children].filter(e => !e.hidden).map(e => Math.round(e.getBoundingClientRect().top + e.offsetHeight / 2)));
  assert.ok(Math.max(...row) - Math.min(...row) <= 2, 'on one line: ' + row);
  await page.waitForTimeout(1500);
  assert.equal(asked.length, 0, 'nothing fetched'); assert.equal(got.length, 0);
  // 🌌: the page has the moon and the sun, no ISS line for someone who never had it
  await page.click('#spaceBtn');
  assert.equal(await page.textContent('#spaceT'), '🌌 Тэнгэр');
  assert.match(await page.textContent('#skyInfo'), /🌙 .*гэрэлтэй/);
  assert.equal(await page.locator('#skyIss, #skyIssOff').count(), 0);
  await page.keyboard.press('Escape');
  // someone who had the ISS on: its next pass on the page, and a way to turn it off
  await page.evaluate(() => { cfg.iss = true; store.set('elsen_cfg', cfg); issUpdate(); });
  await until(() => page.evaluate(() => issPasses.length > 0), 'passes', 8000);
  assert.equal(asked.length, 1); assert.doesNotMatch(asked[0], /50\.|14\.|lat|lon/i);
  await page.click('#spaceBtn');
  assert.match(await page.textContent('#skyIss'), /^🛰 Дараагийн нислэг: .*17:06/);
  await page.click('#skyIssOff');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.elsen_cfg).iss), false);
  assert.equal(await page.locator('#skyIss').count(), 0);
  await page.keyboard.press('Escape');
  // 🌌: the day's picture from the app's own site, with the NASA credit; Escape closes it
  const list = JSON.parse(fs.readFileSync(path.join(ROOT, 'space/list.json'), 'utf8')), want = list.items[334 % list.items.length];
  await page.click('#spaceBtn');
  await page.waitForSelector('#spaceImg:not([hidden])');
  assert.match(await page.getAttribute('#spaceImg', 'src'), new RegExp(want.file.replace('.', '\\.')));
  assert.equal(await page.textContent('#spaceCap a'), `📷 ${want.title} · ${want.credit}`);
  await page.keyboard.press('Escape'); assert.ok(await page.isHidden('#spaceView'));
});

test('space picture (BUD-99, BUD-107): only behind 🌌; the pictures are small and credited; the 1-minute lesson fetches nothing', async t => {
  const list = JSON.parse(fs.readFileSync(path.join(ROOT, 'space/list.json'), 'utf8'));
  assert.ok(list.items.length >= 28 && list.items.every(x => fs.existsSync(path.join(ROOT, 'space', x.file)) && /^https:\/\/images\.nasa\.gov\/details\//.test(x.url)));
  assert.ok(list.items.every(x => fs.statSync(path.join(ROOT, 'space', x.file)).size < 160000), 'small pictures');
  const got = [];
  const { page } = await open(t, null, { time: new Date(2026, 11, 1, 12), setup: ctx => ctx.on('request', r => { if (/\/space\//.test(r.url())) got.push(r.url()); }) });
  await showCard(page, 'lesson');
  await page.click('#minBtn'); await page.waitForTimeout(500);
  assert.equal(got.length, 0, 'the lesson has no picture behind it any more');
  assert.equal(await page.evaluate(() => document.getElementById('minute').classList.contains('space')), false);
  assert.equal(await page.locator('#spaceOn').count(), 0, 'no switch in Settings');
});

test('one thing, one place (BUD-107): Day = hourglass, sky, habits, "+"; cards of the day in 📖; time in ⏱; stats in 📊', async t => {
  const { page } = await open(t, null, { time: new Date(2026, 10, 18, 8, 0) });
  const keys0 = await page.evaluate(() => Object.keys(localStorage).sort());
  // a 390×844 phone: the hourglass and the time left show without scrolling (BUD-137: the habits come right under them)
  const fold = await page.evaluate(() => { const nav = innerHeight;
    return ['#hg', '#left', '#nextC'].map(sel => document.querySelector(sel).getBoundingClientRect().top < nav); });   // BUD-127: the next habit, big
  assert.deepEqual(fold, [true, true, true]);
  // the Day screen holds nothing else
  for (const sel of ['.now', '#dayMap', '#clock', '#journey', '#morning', '#reviewSec', '#lesson', '#wkStat']) assert.ok(await page.isHidden(sel), sel);
  assert.equal(await page.locator('#v-day #todayX, #v-day #cnt, #v-day #prog, #v-day #remHint').count(), 0);
  // 📖: every card that applies, none to close
  await page.click('.vbtn[data-v="v-read"]'); await page.waitForSelector('#lesson', { state: 'visible', timeout: 3000 });
  const shown = await page.evaluate(() => TODAY_CARDS.filter(id => document.getElementById(id).offsetParent !== null));
  assert.ok(shown.includes('morning') && shown.includes('lesson'), shown.join());
  assert.equal(await page.locator('#todayX').count(), 0);
  // ⏱: the clock, now / next and the 24-hour bar, always open
  await page.click('.vbtn[data-v="v-sw"]');
  for (const sel of ['#clock', '.now', '#bar']) assert.ok(await page.isVisible(sel), sel);
  await page.click('.vbtn[data-v="v-day"]');
  await page.evaluate(() => Promise.all(document.getElementById('v-day').getAnimations().map(a => a.finished)));   // the 0.3 s arrival
  // ☐ is a 44×44 tap target: taps 21px from its centre still tick it
  const hit = await page.evaluate(() => { const b = document.querySelector('#tasks .task .box'); b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(),
    cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    return [[-21, 0], [21, 0], [0, -21], [0, 21]].map(([dx, dy]) => document.elementFromPoint(cx + dx, cy + dy) === b); });
  assert.deepEqual(hit, [true, true, true, true]);
  // one "+": one text field
  await page.click('#libPlus'); assert.ok(await page.isVisible('#addIn')); await page.click('#libPlus');
  // nothing new is stored by looking around
  assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).sort()), keys0);
});

test('a habit row (BUD-107 stage 3): a tap ticks, ▶ runs its timer, a long press edits it; Settings has no habit list', async t => {
  const cfg = { dayStart: '00:00', v: 2, tasks: [{ id: 'a', name: 'Ном унших', min: 20 }, { id: 'b', name: 'Гүйх' }, { id: 'c', name: 'Бясалгал' }] };
  const { page } = await open(t, `()=>{localStorage.elsen_cfg=${JSON.stringify(JSON.stringify(cfg))};localStorage.elsen_hist='{}'}`, { time: new Date(2026, 10, 18, 12, 0) });
  const row = i => page.locator('#tasks .task').nth(i);
  // a tap anywhere on the row ticks it, a second tap unticks
  await row(1).locator('.t').click();
  assert.equal(await row(1).locator('.box').getAttribute('aria-checked'), 'true');
  await row(1).locator('.t').click();
  assert.equal(await row(1).locator('.box').getAttribute('aria-checked'), 'false');
  // ▶ is on the row (only for a habit with minutes) and does not tick it
  assert.equal(await row(0).locator('.tbtn').textContent(), '▶ 20м'); assert.equal(await row(1).locator('.tbtn').count(), 0);
  await row(0).locator('.tbtn').click();
  assert.match(await row(0).getAttribute('class'), /\brunning\b/); assert.equal(await row(0).locator('.box').getAttribute('aria-checked'), 'false');
  await row(0).locator('.tbtn').click();
  // a real press and hold (600 ms) opens the editor and does not tick
  await row(2).evaluate(e => e.scrollIntoView({ block: 'center' }));   // BUD-149: the smaller hourglass puts it right under the tab bar
  const b = await row(2).locator('.t').boundingBox();
  await page.mouse.move(b.x + 5, b.y + 5); await page.mouse.down(); await page.waitForTimeout(650); await page.mouse.up();
  assert.ok(await page.isVisible('#hedit'));
  assert.equal(await page.textContent('#heTitle'), 'Бясалгал');
  assert.equal(await row(2).locator('.box').getAttribute('aria-checked'), 'false', 'the long press did not tick');
  // name, reminder and how often in view; the rest folded under "Details" for a habit that uses none of it
  assert.ok(await page.isVisible('#heEdit input.nm')); assert.ok(await page.isVisible('#heEdit input[type=time]'));
  assert.equal(await page.locator('#heEdit details.more').getAttribute('open'), null);
  assert.ok(await page.isHidden('#heEdit .fq.after input'));
  await page.click('#heEdit details.more > summary'); assert.ok(await page.isVisible('#heEdit .fq.after input'));
  // rename, move up, save
  await page.locator('#heEdit input.nm').fill('Бясалгал 10 мин');
  await page.click('#heUp');
  assert.deepEqual(await page.evaluate(() => cfg.tasks.map(t => t.id)), ['a', 'c', 'b']);
  await page.click('#heSave');
  assert.ok(await page.isHidden('#hedit'));
  assert.equal(await row(1).locator('.t').textContent(), 'Бясалгал 10 мин');
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.elsen_cfg).tasks.map(t => t.name)), ['Ном унших', 'Бясалгал 10 мин', 'Гүйх']);
  // a habit with a timer opens with "Details" open
  await page.keyboard.press('Escape'); await page.locator('#tasks .task').nth(0).locator('.tx').dispatchEvent('contextmenu');
  assert.equal(await page.locator('#heEdit details.more').getAttribute('open'), ''); await page.click('#heClose');
  // Back (the phone's back) with a change not saved asks first (BUD-149); «Don't save» changes nothing
  await editHabit(page, 2); await page.locator('#heEdit input.nm').fill('xxx'); await page.goBack();
  await page.waitForSelector('#ask:not([hidden])'); await page.click('#askNo');
  assert.ok(await page.isHidden('#hedit')); assert.equal(await row(2).locator('.t').textContent(), 'Гүйх');
  // an empty name is not saved
  await editHabit(page, 2); await page.locator('#heEdit input.nm').fill('  '); await page.click('#heSave');
  assert.ok(await page.isVisible('#hedit')); assert.equal(await page.textContent('#toastMsg'), 'Нэр хоосон байна');
  await page.keyboard.press('Escape'); await page.click('#askNo'); assert.ok(await page.isHidden('#hedit'));   // BUD-149: «Save?» first
  // Settings: no habit list any more
  await page.click('#openSet');
  assert.equal(await page.locator('#sheet #editList, #sheet #addTask, #sheet .editbox').count(), 0);
  await page.click('#setBack');
});

test('clean-up (BUD-136 A1): early habits in every language, Czech "ty", 24 h in Mongolian and Czech, buttons ≥ 44 pt, no "0/1 day"', async t => {
  // the early default list (no saved list) in English and Czech: no Mongolian name left; a renamed one keeps its name
  for (const [lang, want] of [['en', 'Drink 8 glasses of water'], ['cs', 'Vypij 8 sklenic vody']]) {
    const { page } = await open(t, `()=>{localStorage.elsen_hist='{}';localStorage.elsen_cfg=JSON.stringify({lang:'${lang}'})}`);
    const names = await page.locator('#tasks .task .t').allTextContents();
    assert.equal(names.length, 6, lang); assert.ok(names.includes(want), names.join());
    assert.ok(names.every(n => !/[А-Яа-яӨөҮү]/.test(n)), names.join());
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.elsen_cfg).tasks[1].name), 'Ус уух 8 аяга', 'saved name unchanged');
  }
  const { page: own } = await open(t, `()=>{localStorage.elsen_cfg=JSON.stringify({lang:'en',v:2,tasks:[{id:'t2',name:'Ус уух 2 литр'}]})}`);
  assert.equal(await own.locator('#tasks .task .t').first().textContent(), 'Ус уух 2 литр');
  // Czech welcome: "ty" and "Začít"
  const { page: cs } = await open(t, null, { fresh: true, locale: 'cs-CZ' });
  assert.equal(await cs.textContent('#onbNext'), 'Začít');
  assert.equal(await cs.getAttribute('#onbIn', 'placeholder'), 'Napiš svůj první návyk');
  assert.doesNotMatch(await cs.textContent('#onb'), /nastavíte|Napište/);
  // a Czech or Mongolian app on a 12-hour (en-US) phone reads 24 h, in the time fields too; English follows the phone
  for (const [lang, re] of [['cs', /^19:04:09$/], ['mn', /^19:04:09$/], ['en', /^7:04:09PM$/]]) {
    const { page } = await open(t, `()=>{localStorage.elsen_cfg=JSON.stringify({lang:'${lang}',v:2,onboarded:true,dayStart:'00:00',sleepS:'23:00',tasks:[]})}`,
      { locale: 'en-US', time: new Date(2026, 10, 18, 19, 4, 9) });
    assert.match((await page.textContent('#clock')).replace(/\s/g, ''), re, lang);
    await page.click('#openSet');
    assert.equal(await page.textContent('#dayStart + .tv'), lang === 'en' ? '12:00 AM' : '00:00', lang);
    assert.equal(await page.inputValue('#dayStart'), '00:00');
    if (lang === 'cs') {                                                 // the label follows typing and the 12 h choice
      await prof(page, '#sleepS'); await page.fill('#sleepS', '22:30'); assert.equal(await page.textContent('#sleepS + .tv'), '22:30');
      await prof(page, '#clockSel'); await page.click('.segc[data-for="clockSel"] button[data-val="12"]'); await saveProf(page); await page.click('#openSet');
      assert.equal(await page.textContent('#sleepS + .tv'), '10:30 PM');
      // the sun's place fits its field
      assert.ok(await page.$eval('#sunSel', e => e.scrollWidth <= e.clientWidth + 1 || e.options[e.selectedIndex].text.length < 26));
    }
  }
  // every button on the Day screen is at least 44 × 44; the last habit scrolls out from under the tab bar
  const { page } = await open(t);
  const small = await page.evaluate(() => [...document.querySelectorAll('#v-day button, header button, #tabs button')].filter(b => b.offsetParent)
    .map(b => [b.id || b.className, b.getBoundingClientRect()]).filter(([, r]) => r.width < 44 || r.height < 44).map(([n, r]) => `${n} ${r.width}×${r.height}`));
  assert.deepEqual(small, []);
  await page.evaluate(() => scrollTo(0, 1e5)); await page.waitForTimeout(100);
  const [last, bar] = await page.evaluate(() => [[...document.querySelectorAll('#v-day .task, #v-day .wrow')].filter(e => e.offsetParent).at(-1).getBoundingClientRect().bottom, document.getElementById('tabs').getBoundingClientRect().top]);
  assert.ok(last <= bar, `${last} > ${bar}`);
  // first day: no lone "—" for sleep, no "needs attention 0/1 day"
  const { page: d1 } = await open(t, `()=>{localStorage.elsen_cfg=JSON.stringify({lang:'en',v:2,onboarded:true,tasks:[{id:'a',name:'Run 20 min'}]})}`);
  await d1.click('.vbtn[data-v="v-stat"]');
  assert.equal(await d1.textContent('#slDur'), '');
  assert.doesNotMatch(await d1.textContent('#wkStat'), /Needs attention|0\/1/);
});

test('hide (BUD-136 A2): ⏱ and 🥣 move to Extras once, data kept; a running stopwatch keeps ⏱; 📖 has a name; no fitness, AI or Health link', async t => {
  // someone from before: both go off once, with one note; the pantry and laps are still there
  const seed = `()=>{localStorage.elsen_hist='{}';localStorage.elsen_pantry='["Өндөг"]';localStorage.elsen_sw=JSON.stringify({acc:5000,run:null,laps:[3000]})}`;
  const { page } = await open(t, seed, { moveX: true });
  await page.waitForFunction(() => /Профайл › Нэмэлт/.test(document.getElementById('toastMsg').textContent));
  const tabs = await page.evaluate(() => [...document.querySelectorAll('#tabs .tab')].filter(b => b.offsetParent).map(b => b.dataset.v || b.id));
  assert.deepEqual(tabs, ['v-day', 'v-stat', 'openSet']);
  const c = await page.evaluate(() => JSON.parse(localStorage.elsen_cfg));
  assert.equal(c.xv, 2); assert.deepEqual([c.x.sw, c.x.now, c.x.food, c.x.lesson], [false, false, false, true]);
  assert.equal(await page.evaluate(() => localStorage.elsen_pantry), '["Өндөг"]');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.elsen_sw).laps.length), 1);
  // "Show" opens Profile, where they come back with one switch
  await page.click('#toastBtn'); await prof(page, '#x_food'); await page.click('label:has(#x_food)'); await saveProf(page);
  assert.ok(await page.isVisible('.tab[data-v="v-food"]'));
  // only once: a reload keeps the choice and says nothing
  await page.reload(); await page.waitForTimeout(1500);
  assert.ok(await page.isVisible('.tab[data-v="v-food"]')); assert.doesNotMatch(await page.textContent('#toastMsg'), /Нэмэлт/);
  // the stopwatch is running: ⏱ stays
  const { page: run } = await open(t, `()=>{localStorage.elsen_hist='{}';localStorage.elsen_sw=JSON.stringify({acc:0,run:Date.now()-5000,laps:[]})}`, { moveX: true });
  assert.ok(await run.isVisible('.tab[data-v="v-sw"]')); assert.ok(await run.isHidden('.tab[data-v="v-food"]'));
  // 📖 says what it is, in every language
  for (const [locale, lang, name] of [['en-GB', 'en', "Today's cards"], ['cs-CZ', 'cs', 'Karty dne']]) {
    const { page: p } = await open(t, `()=>{localStorage.elsen_hist='{}';localStorage.elsen_cfg=JSON.stringify({lang:'${lang}'})}`, { locale });
    assert.equal((await p.textContent('.vbtn[data-v="v-read"]')).trim(), '📖 ' + name);
    assert.equal(await p.getAttribute('.vbtn[data-v="v-read"]', 'aria-label'), name);
  }
  // a first week: no "needs attention" even with missed days
  const k = i => { const d = new Date(2026, 11, 7 + i); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const hist = { [k(0)]: {}, [k(1)]: {}, [k(2)]: {}, [k(3)]: { a: '1' } };
  const { page: wk } = await open(t, `()=>{localStorage.elsen_cfg=JSON.stringify({lang:'en',v:2,onboarded:true,tasks:[{id:'a',name:'Run'}]});localStorage.elsen_hist=${JSON.stringify(JSON.stringify(hist))}}`,
    { time: new Date(2026, 11, 11, 20) });
  await wk.click('.vbtn[data-v="v-stat"]');
  assert.doesNotMatch(await wk.textContent('#wkStat'), /Needs attention/);
  assert.deepEqual(await wk.evaluate(() => HIDE), { fit: true, health: true, ai: true });
});

test('My schedule (BUD-138): work becomes a block; own blocks by weekday, over midnight, in every language; no work → the word never shows', async t => {
  // someone from before: their work time is the "💼 Work" block, same hours as before
  const { page } = await open(t, null, { time: new Date(2026, 11, 14, 10, 0) });            // Monday 10:00
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.elsen_cfg || '{}').workS ?? cfg.workS), '09:00');
  assert.deepEqual(await page.evaluate(() => cfg.blocks.map(b => b.id)), ['work']);
  assert.equal(await page.evaluate(() => blockAt(600)), 'work');
  // Profile: add "🎓 School" (weekdays 08–14), rename it, and a late "✍️ Project" every day 22:00–02:00
  await page.click('#openSet'); await prof(page, '#blkAdd'); await page.click('#blkAdd');
  await prof(page, '#blkPre'); await page.click('#blkPre .chip:has-text("🎓")');
  const box = page.locator('#blkList .blkbox').last();
  await box.locator('.nm').fill('Их сургууль');
  await prof(page, '#blkAdd'); await page.click('#blkAdd'); await prof(page, '#blkPre'); await page.click('#blkPre .chip:has-text("✍️")');
  const pj = page.locator('#blkList .blkbox').last();
  await pj.locator('input[data-f="s"]').fill('22:00'); await pj.locator('input[data-f="e"]').fill('02:00');
  await saveProf(page);
  const c = await page.evaluate(() => JSON.parse(localStorage.elsen_cfg).blocks);
  assert.deepEqual(c.map(b => [b.id === 'work' ? 'work' : b.p, b.s || '', b.e || '', b.days.join(''), b.name]),
    [['work', '', '', '', ''], ['school', '08:00', '14:00', '12345', 'Их сургууль'], ['project', '22:00', '02:00', '', '']]);
  const ids = await page.evaluate(() => cfg.blocks.map(b => b.id));
  assert.deepEqual(await page.evaluate(() => [blockAt(600), blockAt(15 * 60), blockAt(22 * 60 + 30), blockAt(60), blkName(cfg.blocks[1].id)]),
    [ids[1], 'work', ids[2], 'sleep', '🎓 Их сургууль'], 'school at 10, work at 15, the project at 22:30; at 1 a.m. sleep comes first');
  // the day line and the legend show it in its own colour
  assert.ok(await page.evaluate(() => [...document.querySelectorAll('#bar .seg')].some(s => s.dataset.b === cfg.blocks[1].id)));
  assert.match(await page.textContent('#lgBlk'), /Их сургууль/);
  // Saturday: no school
  assert.equal(await page.evaluate(() => { const b = cfg.blocks[1]; return blkOn(b, '2026-12-19') }), false);
  // English: a preset name follows the language, the typed name stays as typed
  const en = { v: 2, xv: 2, lang: 'en', onboarded: true, tasks: [], blocks: [{ id: 'k', p: 'kids', s: '16:00', e: '18:00', days: [] }, { id: 'm', p: 'own', name: 'Hudba', s: '19:00', e: '20:00', days: [] }] };
  const { page: pe } = await open(t, `()=>{localStorage.elsen_cfg=${JSON.stringify(JSON.stringify(en))}}`, { time: new Date(2026, 11, 14, 17, 0) });
  assert.deepEqual(await pe.evaluate(() => [blkName('k'), blkName('m'), blockAt(17 * 60)]), ['👶 With the kids', '⭐ Hudba', 'k']);
  // no work block: the word "work" (Ажил, ажлын — not the verb ажиллана) is nowhere to be seen (Day, ⏱, 📊, Profile)
  const nw = { v: 2, xv: 2, lang: 'mn', onboarded: true, x: { sw: true, now: true }, tasks: [{ id: 'a', name: 'Read' }], blocks: [{ id: 'k', p: 'kids', s: '16:00', e: '18:00', days: [] }] };
  const { page: pn } = await open(t, `()=>{localStorage.elsen_cfg=${JSON.stringify(JSON.stringify(nw))}}`, { time: new Date(2026, 11, 14, 10, 0) });
  assert.equal(await pn.evaluate(() => blockAt(600)), 'free');
  const seen = async () => pn.evaluate(() => document.body.innerText);
  const WORD = /(^|[^А-Яа-яӨөҮү])(ажил|ажлын)(?![А-Яа-яӨөҮү])/i;
  for (const v of ['v-day', 'v-sw', 'v-stat']) { await pn.click(`.vbtn[data-v="${v}"]`); assert.doesNotMatch(await seen(), WORD, v); }
  await pn.click('#openSet'); assert.doesNotMatch(await seen(), WORD, 'Profile');
  // three shifts, 5 days each: 15 days come round in order
  const sh = { v: 2, xv: 2, lang: 'mn', onboarded: true, tasks: [], shifts: { on: true, every: 5, cur: 0, from: '2026-12-01', list: [
    { id: 's1', name: 'Өглөө', workS: '06:00', workE: '14:00', sleepS: '22:00', sleepE: '05:00' },
    { id: 's2', name: 'Орой', workS: '14:00', workE: '22:00', sleepS: '00:00', sleepE: '08:00' },
    { id: 's3', name: 'Шөнө', workS: '22:00', workE: '06:00', sleepS: '08:00', sleepE: '15:00' }] } };
  const { page: ps } = await open(t, `()=>{localStorage.elsen_cfg=${JSON.stringify(JSON.stringify(sh))}}`);
  assert.equal(await ps.evaluate(() => Array.from({ length: 16 }, (_, i) => shiftOn(addDays('2026-12-01', i)).shift.id.slice(1)).join('')), '1111122222333331');
});

test('first start (BUD-136 Б4): 3 questions — the days set My schedule, the language the word of the hour, the city the sky; each skippable', async t => {
  // regular work, Czech, Prague
  const { page } = await open(t, null, { fresh: true, locale: 'en-GB' });
  await page.fill('#onbIn', 'Read 10 pages'); await page.click('#onbNext');
  assert.equal(await page.locator('#onbBody .onbpick button').count(), 4);
  assert.ok(await page.isVisible('#onbBack')); assert.ok(await page.isHidden('#onbNext'));
  await page.click('#onbBody button[data-k="fixed"]');
  assert.equal(await page.textContent('#onbTitle'), 'Which language are you learning?');
  assert.equal(await page.locator('#onbBody button[data-k="en"]').count(), 0, 'not the language the app is in');
  await page.click('#onbBack'); assert.equal(await page.textContent('#onbTitle'), 'What are your days like?');
  assert.equal(await page.getAttribute('#onbBody button[data-k="fixed"]', 'aria-checked'), 'true', 'the answer is remembered');
  await page.click('#onbBody button[data-k="fixed"]'); await page.click('#onbBody button[data-k="cs"]');
  assert.equal(await page.textContent('#onbTitle'), 'Where do you live?');
  await page.click('#onbBody button:has-text("Prague")');
  assert.ok(await page.isHidden('#onb'));
  const c = await page.evaluate(() => JSON.parse(localStorage.elsen_cfg));
  assert.deepEqual([c.blocks.map(b => b.id), c.wordLang, c.sun.mode, c.sun.lat, c.tasks.length, c.shifts.on], [['work'], 'cs', 'city', 50.08, 1, false]);
  // shifts: the 3 shifts start today; the rest skipped
  const { page: sh } = await open(t, null, { fresh: true });
  await sh.click('#onbNext'); await sh.click('#onbBody button[data-k="shift"]'); await onbRest(sh);
  const c2 = await sh.evaluate(() => JSON.parse(localStorage.elsen_cfg));
  assert.deepEqual([c2.blocks.map(b => b.id), c2.shifts.on, c2.shifts.list.length, c2.wordLang, c2.sun.mode], [['work'], true, 3, '', 'tz']);
  // at home: no work anywhere; the language question in Mongolian offers both
  const { page: hm } = await open(t, `()=>{localStorage.elsen_cfg=JSON.stringify({lang:'mn',onboarded:false})}`);
  await hm.click('#onbNext'); await hm.click('#onbBody button[data-k="home"]');
  assert.equal(await hm.locator('#onbBody button[data-k="en"], #onbBody button[data-k="cs"]').count(), 2);
  await onbRest(hm);
  assert.deepEqual(await hm.evaluate(() => [cfg.blocks.length, blockAt(600)]), [0, 'free']);
});

test('big hourglass (BUD-137): half the screen, the time left in big type; a tap fills the screen; "current block" mode; a new block turns it over', async t => {
  const { page } = await open(t, null, { time: new Date(2026, 11, 1, 17, 59, 50) });
  // BUD-149: the real size, about 30 % of the screen (250–280 px at 390×844), 1.7 : 1 like a real hourglass
  const g = await page.evaluate(() => { const r = document.getElementById('gwrap').getBoundingClientRect(), l = document.getElementById('left').getBoundingClientRect(); return [r.height, l.bottom, innerHeight, r.width]; });
  assert.ok(g[0] >= 250 && g[0] <= 280, 'hourglass ' + g[0] + ' px'); assert.ok(g[1] <= g[2], 'the time left shows without scrolling');
  const ratio = (g[0] * 292 / 320) / (g[3] * 144 / 200); assert.ok(ratio > 1.6 && ratio < 1.8, 'height : width ' + ratio);
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#left b')).fontSize), '34px');
  assert.match(await page.textContent('#left span'), /Ажл|Work/);
  // the whole day by default; Profile → "Current block": the work block's 10 s are left
  assert.equal(await page.evaluate(() => cfg.glass), 'day');
  await page.click('#openSet'); await prof(page, '#glassSel'); await page.selectOption('#glassSel', 'block'); await saveProf(page);
  await page.evaluate(() => tick());
  assert.equal(await page.textContent('#left b'), '0 ц 0 мин');
  assert.ok(await page.evaluate(() => G.rem < 0.01), 'the block is nearly over');
  // 18:00: work → free, the hourglass turns over (0.8 s)
  const n0 = await page.evaluate(() => flipGlass.n || 0);
  await page.clock.setFixedTime(new Date(2026, 11, 1, 18, 0, 5)); await page.evaluate(() => tick());
  assert.equal(await page.evaluate(n0 => (flipGlass.n || 0) - n0, n0), 1);
  assert.match(await page.textContent('#left span'), /Чөлөөт/);
  assert.equal(JSON.parse(await page.evaluate(() => localStorage.elsen_cfg)).glass, 'block');
  // «Цаг харах»: a tap fills the screen with the glass; another tap returns
  await page.click('#hg');
  assert.ok(await page.evaluate(() => document.body.classList.contains('watch')));
  const big = await page.evaluate(() => [document.querySelector('.hero').getBoundingClientRect().height, innerHeight]);
  assert.equal(big[0], big[1]);
  await page.click('#hg'); assert.equal(await page.evaluate(() => document.body.classList.contains('watch')), false);
  // grains: never more than 150
  assert.ok(await page.evaluate(() => grains.length <= 150));
  // scrolled away: a small one stays at the top; a tap scrolls back
  await page.evaluate(() => { for (let i = 0; i < 12; i++) cfg.tasks.push({ id: 'z' + i, name: 'Z' + i }); renderTasks(); scrollTo(0, 900); });
  await page.waitForFunction(() => !document.getElementById('miniHg').hidden);
  await page.click('#miniHg'); await page.waitForFunction(() => scrollY < 50 && document.getElementById('miniHg').hidden);
});

test('structure (BUD-127, BUD-140): Today · Days · Profile; «‹» on Profile and Days (and a swipe from the left edge); a greeting; the next habit, big; segments', async t => {
  const { page } = await open(t, `()=>{localStorage.elsen_hist='{}';localStorage.elsen_cfg=JSON.stringify({lang:'en',me:{name:'Saran'},tasks:[{id:'a',name:'Read',rem:'20:00'},{id:'b',name:'Run',min:20,rem:'09:30'},{id:'c',name:'Stretch'}],xv:2,x:{sw:false,now:false,food:false}})}`, { time: new Date(2026, 11, 1, 8, 0) });
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#tabs .tab .tl')].filter(e => e.offsetParent).map(e => e.textContent)), ['Today', 'Days', 'Profile']);
  assert.equal(await page.textContent('#greet'), 'Good morning, Saran');
  // next: the habit with the nearest reminder (09:30 Run, a timer)
  assert.equal(await page.textContent('#nextN'), 'Run'); assert.equal(await page.textContent('#nextGo'), '▶ 20 min');
  assert.equal(await page.locator('#segs i').count(), 3); assert.equal(await page.locator('#segs i.on').count(), 0);
  await page.click('#tasks .task[data-id="b"] .box');
  assert.equal(await page.textContent('#nextN'), 'Read'); assert.equal(await page.textContent('#nextGo'), '✓ Done');
  assert.equal(await page.locator('#segs i.on').count(), 1);
  await page.click('#nextGo'); assert.equal(await page.locator('#segs i.on').count(), 2);
  await page.click('#nextGo'); assert.ok(await page.isHidden('#nextC'), 'all done: no next card');
  // Profile: «‹ Today» (44 pt, "Back") closes it
  await page.click('#openSet');
  assert.equal(await page.textContent('#setBack .bl'), 'Today'); assert.equal(await page.getAttribute('#setBack', 'aria-label'), 'Back');
  const bb = await page.locator('#setBack').boundingBox(); assert.ok(bb.height >= 44 && bb.width >= 44);
  await page.click('#setBack'); await page.waitForFunction(() => !document.getElementById('sheet').classList.contains('on'));
  // a swipe from the left edge closes it too
  await page.click('#openSet');
  const edge = () => page.evaluate(() => { const T = (x, y) => new Touch({ identifier: 1, target: document.body, clientX: x, clientY: y });
    document.body.dispatchEvent(new TouchEvent('touchstart', { touches: [T(8, 400)], changedTouches: [T(8, 400)], bubbles: true }));
    document.body.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: [T(150, 410)], bubbles: true })); });
  await edge(); await page.waitForFunction(() => !document.getElementById('sheet').classList.contains('on'));
  // Days: «‹ Today» goes back where it came from; so does the edge swipe
  await page.click('.tab[data-v="v-stat"]'); assert.equal(await page.textContent('#statBack .bl'), 'Today');
  await page.click('#statBack'); assert.ok(await page.evaluate(() => document.getElementById('v-day').classList.contains('on')));
  await page.click('.tab[data-v="v-stat"]'); await edge();
  assert.ok(await page.evaluate(() => document.getElementById('v-day').classList.contains('on')));
  // four type sizes
  assert.deepEqual(await page.evaluate(() => { const c = getComputedStyle(document.documentElement); return ['--t-num', '--t-title', '--t-body', '--t-small', '--t-cap'].map(v => c.getPropertyValue(v).trim()); }), ['34px', '20px', '16px', '13px', '13px']);
});

test('the word list (84 KB) loads only for someone learning a language (BUD-89 size); choosing one in Profile loads it', async t => {
  const got = [];
  const { page } = await open(t, null, { time: new Date(2026, 11, 1, 10), setup: ctx => ctx.on('request', r => { if (/words\.js/.test(r.url())) got.push(r.url()); }) });
  assert.equal(got.length, 0); assert.equal(await page.evaluate(() => typeof WORDS), 'undefined');
  await page.click('#openSet'); await prof(page, '#wordSel'); await page.selectOption('#wordSel', 'cs'); await saveProf(page);
  await page.waitForFunction(() => typeof WORDS !== 'undefined' && TOPICS.length > 0);
  assert.ok(await page.evaluate(() => !!wordAt(new Date())));
  await page.reload(); assert.equal(await page.evaluate(() => typeof WORDS), 'object', 'from then on it loads at start');
});

test('weather sky (BUD-128): 8 states × 6 times of day, all WCAG AA; data-wx, theme-color, a 2 s cross-fade; «Outside now» with high/low/rain and the hours; rain at a block end; a horizon', async t => {
  const now = Math.floor(new Date(2026, 11, 9, 16, 0).getTime() / 1000);
  const body = { current: { temperature_2m: 3.2, weather_code: 3, cloud_cover: 95 }, daily: { temperature_2m_max: [5.4], temperature_2m_min: [-1.2], precipitation_probability_max: [70] },
    hourly: { time: Array.from({ length: 30 }, (_, i) => now + i * 3600), precipitation_probability: Array.from({ length: 30 }, (_, i) => i === 2 ? 80 : 10), weather_code: Array.from({ length: 30 }, (_, i) => i === 2 ? 61 : 3) } };
  const setup = ctx => ctx.route('https://api.open-meteo.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) }));
  const { page } = await open(t, null, { tz: 'Europe/Prague', setup, time: new Date(2026, 11, 9, 17, 25) });
  // the states, from the WMO code and cloud cover
  assert.deepEqual(await page.evaluate(() => [[0, 10, 1], [2, 40, 1], [3, 95, 1], [45, 100, 1], [61, 90, 1], [73, 100, 1], [75, 100, 1], [95, 100, 1], [3, 70, 1], [3, 70, 0]].map(([c, cl, up]) => wxState(c, cl, !!up))),
    ['clear', 'partly', 'overcast', 'fog', 'rain', 'snow', 'blizzard', 'storm', 'rays', 'overcast']);
  // every state at every time of day: the text on the page stays ≥ 4.5 : 1
  const bad = await page.evaluate(() => { const out = [];
    for (const ph of ['night', 'dawn', 'morning', 'noon', 'day', 'evening']) for (const wx of ['clear', 'partly', 'overcast', 'fog', 'rain', 'snow', 'blizzard', 'storm', 'rays']) {
      const p = skyPalette(ph, wx); for (const c of [p.top, p.mid, mixC(p.top, p.glow, p.ga)]) if (contrastC('#f4ead9', c) < 4.5) out.push(ph + '/' + wx + ' ' + c); }
    return out; });
  assert.deepEqual(bad, []);
  assert.notEqual(await page.evaluate(() => JSON.stringify(skyPalette('noon', 'clear'))), await page.evaluate(() => JSON.stringify(skyPalette('noon', 'overcast'))));
  assert.equal(await page.evaluate(() => skyPalette('noon', 'clear', ['#112233', '#223344']).glow), '#112233', 'a sky photo gives its colours (BUD-139)');
  // on screen
  await until(() => page.evaluate(() => document.documentElement.dataset.wx === 'overcast'), 'data-wx');
  assert.equal(await page.textContent('#wxLine'), 'Гадаа одоо: ☁️ 3° бүрхэг · ↑5° ↓-1° · ☔ 70%');
  assert.equal(await page.evaluate(() => document.querySelector('meta[name=theme-color]').content), await page.evaluate(() => skyPalette(document.documentElement.dataset.sky, 'overcast').theme));
  assert.ok(await page.evaluate(() => document.documentElement.classList.contains('nostars')) || await page.evaluate(() => document.documentElement.dataset.sky !== 'night'));
  await page.click('#wxLine'); assert.ok(await page.isVisible('#wxHours')); assert.ok((await page.locator('#wxHours div').count()) >= 6);
  // the weather changes: the old sky fades out over 2 s
  body.current = { temperature_2m: 4, weather_code: 0, cloud_cover: 5 };
  await page.evaluate(() => wxCheck(true));
  await until(() => page.evaluate(() => document.documentElement.dataset.wx === 'clear' && !document.getElementById('skyOld').hidden), 'cross-fade');
  // rain at the end of work (18:00, 80 % at that hour): once, only when turned on
  await page.evaluate(() => { wxRainCheck(); });
  assert.equal(await page.locator('.toast:has-text("дуусахад")').count(), 0, 'off unless turned on');
  await page.click('#openSet'); await prof(page, '#wxRainOn'); await page.click('label:has(#wxRainOn)'); await prof(page, '#horSel'); await page.selectOption('#horSel', 'steppe'); await saveProf(page);
  await page.clock.setFixedTime(new Date(2026, 11, 9, 17, 35)); await page.evaluate(() => wxRainCheck());
  await until(async () => /18:00-д дуусахад бороо орно ☔/.test(await page.evaluate(() => document.body.innerText)), 'the rain note');
  assert.ok(await page.isVisible('#horizon'));
  assert.deepEqual(await page.evaluate(() => [cfg.wxRain, cfg.horizon]), [true, 'steppe']);
});

test('privacy (BUD-110): the short version says where the weather place goes, in 3 languages; "we do not keep it", Open-Meteo may for 90 days', () => {
  const h = fs.readFileSync(path.join(ROOT, 'privacy.html'), 'utf8');
  const leads = [...h.matchAll(/<p class="lead">([\s\S]*?)<\/p>/g)].map(m => m[1]);
  assert.equal(leads.length, 3);
  for (const l of leads) { assert.match(l, /Open-Meteo/); assert.match(l, /10 km|10 км/); assert.doesNotMatch(l, /sends nothing anywhere|хаашаа ч илгээдэггүй|nikam nic neposílají/); }
  assert.equal((h.match(/90 (хоног|days|dní)/g) || []).length, 3);
});

test('waking up (BUD-140, BUD-136 Е9): at the end of sleep (a shift\'s too) one sky note with ✓ · 📸 · Later; in the app «✓ Харлаа»; then "Good morning · 5° · …"; no blame', async t => {
  const { page } = await open(t, null, { time: new Date(2026, 11, 1, 7, 5) });
  assert.equal(await page.evaluate(() => cfg.skyAm), false, 'off unless turned on');
  assert.ok(await page.isVisible('#skyAsk')); assert.ok(await page.isVisible('#skyAmOffer'));
  await page.click('#skySeenBtn');
  const k = await page.evaluate(() => dayKey(new Date()));
  assert.equal(JSON.parse(await page.evaluate(() => localStorage.elsen_sky))[k].seen, '07:05');
  assert.ok(await page.isHidden('#skyAsk'));
  assert.match(await page.textContent('#greet'), /^Өглөөний мэнд/);
  assert.doesNotMatch(await page.evaluate(() => document.body.innerText), /алгасл|Чи .*алгас/);
  // later in the day: no ask
  await page.clock.setFixedTime(new Date(2026, 11, 1, 14, 0)); await page.evaluate(() => tick());
  assert.ok(await page.isHidden('#skyAsk'));
  // shifts: the note comes when *this* shift's sleep ends, once
  const { page: sh } = await open(t, `()=>{localStorage.elsen_hist='{}';localStorage.elsen_cfg=JSON.stringify({skyAm:true,rituals:true,shifts:{on:true,every:5,cur:2,from:'2026-12-01',list:[
    {id:'s1',name:'A',workS:'06:00',workE:'14:00',sleepS:'22:00',sleepE:'05:00'},{id:'s2',name:'B',workS:'14:00',workE:'22:00',sleepS:'00:00',sleepE:'08:00'},{id:'s3',name:'C',workS:'22:00',workE:'06:00',sleepS:'08:00',sleepE:'15:00'}]}})}`,
    { time: new Date(2026, 11, 2, 15, 3) });
  const end = await sh.evaluate(() => sch(dayKey(new Date())).sleepE);
  assert.equal(end, 15 * 60, 'the night shift sleeps until 15:00');
  assert.deepEqual(await sh.evaluate(() => notified[dayKey(new Date())]), { sky: 1, am: 1 }, 'the app sent it by itself at 15:00');
  await sh.evaluate(() => { window.__sky = []; skyNotifyWeb = k => window.__sky.push(k); notified = {}; lastRemCheck = -1; checkReminders(); lastRemCheck = -1; checkReminders(); });
  assert.deepEqual(await sh.evaluate(() => window.__sky), ['2026-12-02'], 'one note, not two; the morning-minute note is folded into it');
  // ✓ from the notification (or a link) marks the day without any screen
  const { page: q } = await open(t, null, { time: new Date(2026, 11, 3, 7, 30), query: '?sky=seen&k=2026-12-03' });
  await q.waitForFunction(() => JSON.parse(localStorage.elsen_sky || '{}')['2026-12-03']);
  assert.equal(await q.evaluate(() => location.search), '');
});

test('my sky (BUD-139 A): after 7 days a photo a day → 5 colours paint the app; ≤ 1600 px, no EXIF; Days = the sky journal: coloured days, the photo, ⭐, a year ago today', async t => {
  const seed = `()=>{const h={};for(let i=1;i<=10;i++){const d=new Date(2026,11,1-i);h[d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')]={t1:'08:00'}}
    localStorage.elsen_hist=JSON.stringify(h);localStorage.elsen_sky=JSON.stringify({'2025-12-01':{seen:'07:10',c:['#101820','#203040','#405870','#6080a0','#90b0d0'],w:[-3,'snow']}})}`;
  const { page } = await open(t, seed, { time: new Date(2026, 11, 1, 9, 0) });
  assert.ok(await page.evaluate(() => skyOffer()), 'day 11: the photo is offered');
  // a 3000 × 2000 "photo": blue sky over dark ground
  const k = await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 3000; c.height = 2000; const g = c.getContext('2d');
    g.fillStyle = '#5983c7'; g.fillRect(0, 0, 3000, 700); g.fillStyle = '#84b4f0'; g.fillRect(0, 700, 3000, 400); g.fillStyle = '#e0d7b7'; g.fillRect(0, 1100, 3000, 100); g.fillStyle = '#3a3020'; g.fillRect(0, 1200, 3000, 800);
    const b = await new Promise(r => c.toBlob(r, 'image/jpeg', .9));
    await skySavePhoto(new File([b], 'sky.jpg', { type: 'image/jpeg' })); return dayKey(new Date()); });
  const e = await page.evaluate(k => JSON.parse(localStorage.elsen_sky)[k], k);
  assert.equal(e.c.length, 5); assert.ok(e.c.every(x => /^#[0-9a-f]{6}$/.test(x))); assert.equal(e.ph, 1); assert.ok(e.seen);
  assert.ok(await page.evaluate(() => document.documentElement.style.getPropertyValue('--sky').includes(skyPhoto()[0])), 'the sky is today\'s photo');
  const img = await page.evaluate(async k => { const b = await PH.get(k); const bm = await createImageBitmap(b); const u = new Uint8Array(await b.arrayBuffer());
    let exif = false; for (let i = 2; i < Math.min(u.length, 64); i++) if (u[i] === 0xff && u[i + 1] === 0xe1) exif = true; return [bm.width, bm.height, b.type, exif]; }, k);
  assert.deepEqual(img, [1600, 1067, 'image/jpeg', false]);
  // Days: the calendar wears the sky, the photo opens with the day, ⭐ collects it; a year ago today
  await page.click('.tab[data-v="v-stat"]');
  assert.ok(await page.isVisible('#skyShot'));
  assert.equal(await page.locator('#cal button.sky').count(), 1);
  await page.waitForSelector('#dayInfo img.dayphoto');
  await page.click('#dayInfo .dstar'); assert.equal(await page.evaluate(k => JSON.parse(localStorage.elsen_sky)[k].star, k), true);
  await page.click('#skyStars'); assert.equal(await page.locator('#skyStarList button').count(), 1);
  assert.match(await page.textContent('#skyYear'), /2025|12/);
  assert.match(await page.textContent('#skyYear'), /🌨 -3°/);
  // a new person (day 1): no photo offered anywhere
  const { page: p2 } = await open(t, null, { fresh: true, time: new Date(2026, 11, 1, 7, 10) });
  assert.equal(await p2.evaluate(() => skyOffer()), false);
});

test('word of the hour on the Day screen (BUD-136 З11): in the language being learned; a tap shows the meaning and adds it to the review; none without a language', async t => {
  const { page } = await open(t, `()=>{localStorage.elsen_hist='{}';localStorage.elsen_cfg=JSON.stringify({wordLang:'cs'})}`, { time: new Date(2026, 11, 1, 10, 0) });
  await page.waitForFunction(() => !document.getElementById('dayWord').hidden);
  const w = await page.evaluate(() => wordAt(new Date()).e);
  assert.equal(await page.textContent('#dayWordW'), w[0]); assert.ok(await page.isHidden('#dayWordM'));
  await page.click('#dayWord');
  assert.match(await page.textContent('#dayWordM'), new RegExp(w[2].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.ok(await page.evaluate(w => !!JSON.parse(localStorage.elsen_words).cs[w], w[0]), 'joins the review');
  // the next hour: a new word
  await page.clock.setFixedTime(new Date(2026, 11, 1, 11, 0)); await page.evaluate(() => renderWord());
  assert.notEqual(await page.textContent('#dayWordW'), w[0]);
  const { page: none } = await open(t, null, { time: new Date(2026, 11, 1, 10, 0) });
  assert.ok(await none.isHidden('#dayWord'));
});

test('never miss twice (BUD-136 З12): missed yesterday → one soft line and it comes first in «Next»; missed 2 days → no line (a new start); no blame', async t => {
  const seed = `()=>{const h={},key=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
    for(let i=2;i<=9;i++){const d=new Date(2026,11,10-i);h[key(d)]={a:'08:00',b:'08:00'}} const d3=new Date(2026,11,7);delete h[key(d3)].b; delete h[key(new Date(2026,11,8))].b;
    localStorage.elsen_hist=JSON.stringify(h);localStorage.elsen_cfg=JSON.stringify({lang:'en',tasks:[{id:'a',name:'Read',start:'2026-11-30'},{id:'b',name:'Run',start:'2026-11-30'},{id:'w',name:'Swim',start:'2026-11-30',freq:{t:'week',n:2}}]})}`;
  const { page } = await open(t, seed, { time: new Date(2026, 11, 10, 9, 0) });
  // yesterday (9th) nothing was done: a missed once (8th done), b missed twice (7th–8th missing as well)
  assert.deepEqual(await page.evaluate(() => cfg.tasks.map(t => missedOnce(t, dayKey(new Date())))), [true, false, false]);
  assert.equal(await page.locator('#tasks .task.again').count(), 1);
  assert.equal(await page.textContent('#tasks .task.again .againl'), '↺ Missed yesterday. Today even 2 minutes is enough.');
  assert.equal(await page.textContent('#nextN'), 'Read'); assert.match(await page.textContent('#nextS'), /Missed yesterday/);
  await page.click('#tasks .task[data-id="a"] .box');
  assert.equal(await page.locator('#tasks .task.again').count(), 0, 'done: the line goes');
  assert.doesNotMatch(await page.evaluate(() => document.body.innerText), /streak lost|you missed|failed/i);
});

test('unlocks (BUD-133, no account): 💯 at 100 ticks; 21 days in a row is marked; 66 → «Night sky»; locked ones say what opens them; gold is everyone\'s (BUD-149)', async t => {
  const seed = `()=>{const h={},key=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
    for(let i=1;i<=25;i++){const d=new Date(2026,11,10-i);h[key(d)]={a:'08:00',b:'08:00',c:'08:00',d:'08:00',e:'08:00'}}
    localStorage.elsen_hist=JSON.stringify(h);localStorage.elsen_cfg=JSON.stringify({lang:'en',tasks:['a','b','c','d','e'].map(id=>({id,name:'H'+id,start:'2026-11-01'}))})}`;
  const { page } = await open(t, seed, { time: new Date(2026, 11, 10, 9, 0) });
  await page.evaluate(() => { lastTickAt = Date.now(); checkBadges(); });
  const u = await page.evaluate(() => JSON.parse(localStorage.elsen_unlock));
  assert.ok(u.total100 && u.gold); assert.equal(u.night, undefined);
  await page.click('#openSet');
  assert.equal(await page.evaluate(() => document.querySelector('#themeSel option[value=sand]').disabled), false);
  assert.match(await page.textContent('#themeSel option[value=night]'), /🔒 66 days in a row/);
  assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('hg')).getPropertyValue('--sg1').trim()), '#ffe08a');   // gold from the start
  await prof(page, '#themeSel'); await page.selectOption('#themeSel', 'sand'); await saveProf(page);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.elsen_cfg).theme), 'sand');
  assert.notEqual(await page.evaluate(() => getComputedStyle(document.getElementById('hg')).getPropertyValue('--sg1').trim()), '#ffe08a');
  // a locked colour cannot be set by hand
  await page.evaluate(() => { cfg.theme = 'night'; }); assert.equal(await page.evaluate(() => unlockedTheme()), '');
  await page.click('.tab[data-v="v-stat"]'); assert.match(await page.textContent('#badges'), /First 100 habits/);
});

test('backup with photos (BUD-136 И14): the file carries elsen_sky, elsen_unlock and the sky photos; restoring puts them back; an older backup leaves them alone', async t => {
  const { page } = await open(t, `()=>{localStorage.elsen_hist='{}';localStorage.elsen_sky=JSON.stringify({'2026-11-30':{c:['#112233','#223344','#334455','#445566','#556677'],ph:1}});localStorage.elsen_unlock=JSON.stringify({gold:'2026-11-20'})}`, { time: new Date(2026, 11, 1, 9, 0) });
  const full = await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 40; c.height = 30; c.getContext('2d').fillRect(0, 0, 40, 30);
    await PH.put('2026-11-30', await new Promise(r => c.toBlob(r, 'image/jpeg', .8)));
    const f = backupData(); f.photos = await backupPhotos(); return f; });
  assert.ok(full.data.elsen_sky['2026-11-30'] && full.data.elsen_unlock.gold);
  assert.ok(full.photos['2026-11-30'].length > 100, 'the photo is in the file');
  const { page: p2 } = await open(t, `()=>{localStorage.elsen_hist='{}'}`, { time: new Date(2026, 11, 1, 9, 0) });
  const back = await p2.evaluate(async f => { applyBackup(f.data); const n = await restorePhotos(f.photos); const b = await PH.get('2026-11-30'); return [n, b && b.size, JSON.parse(localStorage.elsen_sky)['2026-11-30'].ph]; }, full);
  assert.equal(back[0], 1); assert.ok(back[1] > 100); assert.equal(back[2], 1);
  // a backup made before these keys existed does not wipe them
  await p2.evaluate(f => { delete f.data.elsen_sky; delete f.data.elsen_unlock; applyBackup(f.data); }, full);
  assert.ok(await p2.evaluate(() => !!localStorage.elsen_sky && !!localStorage.elsen_unlock));
});

test('14-day trial (BUD-136 К15): on day 14 three questions on Today; answers stay on the phone; Share gives one text; Later hides it for today', async t => {
  const seed = `()=>{localStorage.elsen_hist=JSON.stringify({'2026-11-18':{a:'08:00'},'2026-11-20':{a:'08:00'}});localStorage.elsen_cfg=JSON.stringify({lang:'en',tasks:[{id:'a',name:'Read',start:'2026-11-18'}]})}`;
  const { page } = await open(t, seed, { time: new Date(2026, 11, 1, 9, 0) });
  assert.equal(await page.evaluate(() => journeyDay()), 14);
  assert.ok(await page.isVisible('#trialC'));
  assert.equal(await page.textContent('#trialH'), '🌱 14 days in · 3 questions');
  await page.fill('#trialA1', 'I sleep earlier'); await page.fill('#trialA2', 'Night shifts'); await page.selectOption('#trialN', '8');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.elsen_trial).n), '8');
  const text = await page.evaluate(() => trialText());
  assert.match(text, /What changed in these 14 days\? I sleep earlier/); assert.match(text, /8\/10/); assert.match(text, /Days with a habit done: 2/);
  await page.evaluate(() => { window.__shared = null; navigator.share = async d => { window.__shared = d.text } });
  await page.click('#trialShare');
  assert.equal(await page.evaluate(() => window.__shared), text);
  assert.ok(await page.isHidden('#trialC'), 'sent: the card goes');
  const { page: p2 } = await open(t, seed, { time: new Date(2026, 11, 1, 9, 0) });
  await p2.click('#trialLater'); assert.ok(await p2.isHidden('#trialC'));
  const { page: early } = await open(t, seed, { time: new Date(2026, 10, 25, 9, 0) });
  assert.ok(await early.isHidden('#trialC'), 'day 8: not yet');
});

/* ---------- speed budget (BUD-89) ----------
   Chromium with the CPU slowed down 4× (a stand-in for a phone; the real iPhone is the final judge). A design or
   feature change that goes over any of these fails here and is not pushed. Numbers: `node tests/perf.mjs`. */
export const BUDGET = { ready: 1000, fcp: 1000, tap: 100, tab: 100, longest: 200, idle: 10, kb: 800 };
test('speed budget (BUD-89): opens in under 1 s, a tap and a tab switch answer in under 100 ms, idle Day tab stays light', async () => {
  const { measure } = await import('./perf.mjs');
  const r = await measure({ cpu: 4, runs: 3, browser });
  const over = Object.entries(BUDGET).filter(([k, max]) => !(r[k] <= max)).map(([k, max]) => `${k} ${Math.round(r[k])} > ${max}`);
  assert.deepEqual(over, [], JSON.stringify(r));
});

/* ---------- Profile v3 and the back stack (BUD-149) ---------- */
test('Profile v3 (BUD-149): one screen of rows, pages one level at a time, every setting still there; Back takes one step everywhere', async t => {
  const { page } = await open(t, null, { mobile: true });
  const st = () => page.evaluate(() => ({ sheet: document.getElementById('sheet').classList.contains('on'), pg: document.querySelector('#sheet .pg.on').id, watch: document.body.classList.contains('watch') }));
  await page.tap('#openSet');
  // the first page: no scrolling at 390×844, a 28 px title, the head card, rows with a grey line and ›
  const pnl = await page.evaluate(() => { const p = document.querySelector('#sheet .panel'); return [p.scrollHeight, p.clientHeight]; });
  assert.ok(pnl[0] <= pnl[1], `Profile fits: ${pnl}`);
  assert.equal(await page.$eval('#sheetTitle', e => getComputedStyle(e).fontSize), '28px');
  assert.match(await page.textContent('#meStat'), /өдөр · \d+ дадал/);
  for (const b of await page.locator('#pg-root .nrow').all()) assert.ok((await b.boundingBox()).height >= 44);
  // every setting is on a page under Profile (none lost)
  for (const id of ['langSel', 'themeSel', 'glassSel', 'sunSel', 'wxOn', 'wxRainOn', 'horSel', 'weekSel', 'dayStart', 'clockSel', 'shiftOn', 'sleepS', 'workS', 'blkAdd', 'ritualOn', 'skyAmOn', 'soundOn', 'vibrateOn',
    'x_sw', 'x_food', 'x_now', 'x_journey', 'x_ritual', 'x_calm', 'x_lesson', 'wordSel', 'x_share', 'waterGoalIn', 'emojiOn', 'sandOn', 'tiltOn', 'exportBtn', 'importBtn', 'copyBtn', 'pasteBtn', 'meName', 'privLink', 'helpLink'])
    assert.ok(await page.evaluate(i => !!document.getElementById(i).closest('#sheet .pg'), id), id);
  // three levels in: Profile › Settings › Sky; the phone's Back three times → Today; a fourth asks before leaving
  await page.tap('[data-go="pg-set"]'); await page.tap('#pg-set [data-go="pg-sky"]');
  assert.equal(await page.textContent('#sheetTitle'), 'Тэнгэр ба цаг агаар');
  await page.goBack({ waitUntil: 'commit' }); await page.waitForFunction(() => document.querySelector('#sheet .pg.on').id === 'pg-set');
  await page.goBack({ waitUntil: 'commit' }); await page.waitForFunction(() => document.querySelector('#sheet .pg.on').id === 'pg-root');
  await page.goBack({ waitUntil: 'commit' }); await page.waitForFunction(() => !document.getElementById('sheet').classList.contains('on'));
  assert.equal(await page.evaluate(() => document.querySelector('.view.on').id), 'v-day');
  await page.goBack({ waitUntil: 'commit' }); await page.waitForFunction(() => document.getElementById('toastMsg').textContent === 'Гарахын тулд дахин дар');
  assert.equal(await page.evaluate(() => document.querySelector('.view.on').id), 'v-day');
  await page.waitForFunction(() => history.state === null, null, { timeout: 4000 });   // after 2 s Today is on top again
  // ‹ goes one page back too; a change not saved asks «Save?» on the way out
  await prof(page, '#soundOn'); await page.tap('#soundOn + i'); await page.tap('#setBack');
  assert.equal((await st()).pg, 'pg-set'); await page.tap('#setBack'); assert.equal((await st()).pg, 'pg-root');
  await page.tap('#setBack'); await page.waitForSelector('#ask:not([hidden])');
  await page.tap('#askYes'); await page.waitForFunction(() => !document.getElementById('sheet').classList.contains('on'));
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.elsen_cfg).sound), false);
  // other windows: «Watch the time» and a tab come back with Back as well
  await page.tap('#hg'); assert.ok((await st()).watch);
  await page.goBack({ waitUntil: 'commit' }); await page.waitForFunction(() => !document.body.classList.contains('watch'));
  await page.tap('.vbtn[data-v="v-stat"]'); await page.goBack({ waitUntil: 'commit' });
  await page.waitForFunction(() => document.getElementById('v-day').classList.contains('on'));
});

test('gold hourglass (BUD-149): small · medium · large, no glow, grains from 3 ready pictures, «Time is gold» when watching', async t => {
  const { page } = await open(t, `()=>{localStorage.elsen_hist='{}';localStorage.elsen_cfg=JSON.stringify({lang:'en',xv:2})}`);
  const h = () => page.evaluate(() => document.getElementById('gwrap').getBoundingClientRect().height);
  const mid = await h(); assert.ok(mid >= 250 && mid <= 280, 'medium ' + mid);
  assert.doesNotMatch(await page.$eval('#hg .glass', e => getComputedStyle(e).filter), /227, 178, 107/, 'no golden halo');
  assert.equal(await page.evaluate(() => grainSprites().length), 4);
  await prof(page, '#gsizeSel');
  assert.deepEqual(await page.locator('.segc[data-for="gsizeSel"] button').allTextContents(), ['Small', 'Medium', 'Large']);
  await page.click('.segc[data-for="gsizeSel"] button[data-val="l"]'); await saveProf(page);
  assert.ok((await h()) > mid + 30, 'large'); assert.equal(await page.evaluate(() => JSON.parse(localStorage.elsen_cfg).gsize), 'l');
  await prof(page, '#gsizeSel'); await page.click('.segc[data-for="gsizeSel"] button[data-val="s"]'); await saveProf(page);
  assert.ok((await h()) < mid - 20, 'small');
  assert.ok(await page.isHidden('#goldLine'));
  await page.click('#hg'); assert.equal(await page.textContent('#goldLine'), 'Time is gold'); assert.ok(await page.isVisible('#goldLine'));
});

test('share today\'s sky and invite a friend (BUD-149): a 9:16 or 1:1 picture with the sky, a small hourglass, «N days» if chosen, the link; nothing private; the invite is a short text with the link', async t => {
  const hist = { '2026-12-01': { a: '08:00' }, '2026-12-02': { a: '08:00' }, '2026-12-03': { a: '08:00' } };
  const { page } = await open(t, `()=>{localStorage.elsen_hist=${JSON.stringify(JSON.stringify(hist))};localStorage.elsen_cfg=JSON.stringify({lang:'en',xv:2,tasks:[{id:'a',name:'Secret habit'}]});localStorage.elsen_sleep=JSON.stringify({'2026-12-03':{h:6}})}`, { time: new Date(2026, 11, 4, 9, 0) });
  await page.click('#openSet');
  assert.deepEqual(await page.locator('#pg-root .nrow b').allTextContents().then(a => a.slice(1, 3)), ['📤 Share today\'s sky', '💌 Invite a friend']);
  await page.click('#shareSky'); await page.waitForSelector('#scard:not([hidden])');
  assert.equal(await page.textContent('#scardT'), 'Today\'s sky');
  assert.ok(await page.isHidden('#scardNamesL'), 'no habit names on the sky card');
  const card = () => page.evaluate(() => [scard.canvas.width, scard.canvas.height, shareCardData(scard).text]);
  let [w, h, text] = await card();
  assert.deepEqual([w, h], [1080, 1920]); assert.match(text, /Today's sky · 3 days · Elsen https:\/\/abudhuu-arch\.github\.io\/elsen-tsag\//);
  assert.doesNotMatch(text, /Secret|sleep|6/i);
  await page.click('#scardSize button[data-s="square"]'); [w, h] = await card(); assert.deepEqual([w, h], [1080, 1080]);
  await page.uncheck('#scardDays'); [, , text] = await card(); assert.doesNotMatch(text, /days/);
  // Back closes the card and stays in Profile
  await page.goBack({ waitUntil: 'commit' }); await page.waitForSelector('#scard', { state: 'hidden' });
  assert.ok(await page.evaluate(() => document.getElementById('sheet').classList.contains('on')));
  // no share sheet here (a computer): the text with the link is copied
  await page.click('#invite');
  await page.waitForFunction(() => /copied/.test(document.getElementById('toastMsg').textContent));
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /^I use «Elsen» .+ Give it a try: https:\/\/abudhuu-arch\.github\.io\/elsen-tsag\/$/);
});

test('profile photo (BUD-152): the first letter on today\'s sky by default; a gallery photo becomes ≤ 512 px with no EXIF, stays on the phone and comes back from a backup', async t => {
  const { page } = await open(t, `()=>{localStorage.elsen_hist='{}';localStorage.elsen_cfg=JSON.stringify({lang:'en',xv:2,me:{name:'budhuu',emo:''},tasks:[{id:'a',name:'Read'}]})}`);
  assert.equal(await page.textContent('#tabAv'), 'B');
  assert.match(await page.$eval('#tabAv', e => getComputedStyle(e).backgroundImage), /linear-gradient/);   // the sky's colours
  // a 1200×800 JPEG from the "gallery", with an EXIF block (GPS and camera would live there)
  const b64 = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 1200; c.height = 800; const x = c.getContext('2d');
    x.fillStyle = '#c33'; x.fillRect(0, 0, 1200, 800); x.fillStyle = '#36c'; x.fillRect(200, 0, 800, 800); return c.toDataURL('image/jpeg', .9).split(',')[1]; });
  const jpg = Buffer.from(b64, 'base64');
  const tiff = Buffer.concat([Buffer.from('MM\0*\0\0\0\x08\0\0\0\0\0\0', 'binary'), Buffer.from('SECRET-GPS-49.19N-16.61E')]);
  const app1 = Buffer.concat([Buffer.from([0xff, 0xe1]), Buffer.from([0, 0]), Buffer.from('Exif\0\0', 'binary'), tiff]); app1.writeUInt16BE(app1.length - 2, 2);
  const file = Buffer.concat([jpg.subarray(0, 2), app1, jpg.subarray(2)]);
  assert.ok(file.includes('SECRET-GPS'));
  await page.click('#openSet'); await page.click('#meEdit');
  assert.equal(await page.textContent('#mePhotoBtn'), '📷 Change photo'); assert.ok(await page.isHidden('#mePhotoDel'));
  await page.setInputFiles('#meFile', { name: 'IMG_0001.jpg', mimeType: 'image/jpeg', buffer: file });
  await page.waitForFunction(() => document.getElementById('meAv2').classList.contains('ph'));
  assert.equal(await page.evaluate(() => localStorage.elsen_avatar), undefined, 'nothing kept before Save');
  await saveProf(page);
  const ph = await page.evaluate(() => JSON.parse(localStorage.elsen_avatar));
  assert.match(ph, /^data:image\/jpeg;base64,/);
  const out = Buffer.from(ph.split(',')[1], 'base64');
  assert.ok(!out.includes('Exif') && !out.includes('SECRET-GPS'), 'no EXIF left');
  assert.deepEqual(await page.evaluate(s => new Promise(r => { const i = new Image(); i.onload = () => r([i.naturalWidth, i.naturalHeight]); i.src = s; }), ph), [512, 512]);
  assert.ok(ph.length < 300000);
  assert.equal(await page.textContent('#tabAv'), ''); assert.match(await page.$eval('#tabAv', e => e.style.backgroundImage), /data:image\/jpeg/);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.elsen_cfg).me.photo), undefined, 'not inside the settings (they go to the widget)');
  // the backup carries it; restoring brings it back
  const bk = await page.evaluate(() => backupData());
  assert.equal(bk.data.elsen_avatar, ph);
  await page.evaluate(() => { localStorage.elsen_avatar = '""'; });
  await page.reload(); assert.equal(await page.textContent('#tabAv'), 'B');
  await page.evaluate(d => { applyBackup(d); }, bk.data); await page.reload();
  assert.equal(await page.textContent('#tabAv'), ''); assert.match(await page.$eval('#tabAv', e => e.style.backgroundImage), /data:image\/jpeg/);
  // a letter or an emoji in place of the photo
  await page.click('#openSet'); await page.click('#meEdit'); assert.ok(await page.isVisible('#mePhotoDel'));
  await page.click('#mePhotoDel'); await saveProf(page);
  assert.equal(await page.textContent('#tabAv'), 'B'); assert.equal(await page.evaluate(() => JSON.parse(localStorage.elsen_avatar)), '');
});

test('21 days in a row (BUD-152): a «21 days» card in the sky card\'s design and the «Prague gold frame» for the hourglass, chosen in «Badges and themes»; locked before', async t => {
  const seed = `()=>{const h={},key=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
    for(let i=1;i<=21;i++){const d=new Date(2026,11,10-i);h[key(d)]={a:'08:00'}}
    localStorage.elsen_hist=JSON.stringify(h);localStorage.elsen_cfg=JSON.stringify({lang:'en',xv:2,tasks:[{id:'a',name:'Secret habit',start:'2026-11-01'}]})}`;
  const { page } = await open(t, seed, { time: new Date(2026, 11, 10, 9, 0) });
  const capFill = () => page.$eval('#hg .glass .cap', e => getComputedStyle(e).fill);
  assert.match(await capFill(), /woodG/);
  // locked before 21 days: the gold frame cannot be picked, even by hand
  await page.evaluate(() => { unlock = {}; cfg.frame = 'prague'; frameApply(); });
  assert.equal(await page.evaluate(() => document.documentElement.dataset.frame), undefined);
  await prof(page, '#frameSel');
  assert.equal(await page.evaluate(() => document.querySelector('#frameSel option[value=prague]').disabled), true);
  assert.match(await page.textContent('#frameSel option[value=prague]'), /Prague gold frame 🔒 21 days in a row/);
  assert.ok(await page.isHidden('#share21'));
  await page.click('#setBack'); await page.click('#setBack');
  if (await page.isVisible('#askNo')) await page.click('#askNo');
  // the 21st day: the toast offers the card
  await page.evaluate(() => { cfg.frame = ''; lastTickAt = Date.now(); checkBadges(); });
  assert.match(await page.textContent('#toastMsg'), /21 days in a row! The «Prague gold frame» is yours/);
  assert.equal(await page.textContent('#toastBtn'), '📤 Share');
  await page.click('#toastBtn'); await page.waitForSelector('#scard:not([hidden])');
  assert.ok(await page.isHidden('#scardNamesL')); assert.ok(await page.isHidden('#scardDaysL'));
  const [w, h, text] = await page.evaluate(() => [scard.canvas.width, scard.canvas.height, shareCardData(scard).text]);
  assert.deepEqual([w, h], [1080, 1920]);
  assert.match(text, /^🔥 21 days in a row! · Elsen https:\/\/abudhuu-arch\.github\.io\/elsen-tsag\/$/);
  assert.doesNotMatch(text, /Secret/);
  // gold caps on the card (the frame's top cap sits at the glass's top)
  assert.ok(await page.evaluate(() => { const g = scard.canvas.getContext('2d'), d = g.getImageData(540, 520, 1, 1).data; return d[0] > 150 && d[1] > 100 && d[2] < 120; }), 'gold cap');
  await page.click('#scardX'); await page.waitForSelector('#scard', { state: 'hidden' }); await page.waitForTimeout(400);   // the back stack settles
  // «Badges and themes»: the frame is open, the card again, and the hourglass wears it after Save
  await prof(page, '#frameSel');
  assert.ok(await page.isVisible('#share21'));
  await page.selectOption('#frameSel', 'prague'); await saveProf(page);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.elsen_cfg).frame), 'prague');
  assert.match(await capFill(), /capGold/);
  await page.reload(); assert.match(await capFill(), /capGold/);
  await prof(page, '#frameSel'); await page.selectOption('#frameSel', ''); await saveProf(page);
  assert.match(await capFill(), /woodG/);
});

test('App Store privacy label (BUD-152): Coarse Location → App Functionality, not linked, not for tracking; the listing, the iOS notes and the privacy policy in 3 languages say the same', () => {
  const r = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
  assert.match(r('appstore/en.md'), /Coarse Location only → App Functionality · Not linked to you · Not used for tracking/);
  assert.match(r('appstore/cs.md'), /Coarse Location\) → funkce aplikace · nepropojená s vámi · nepoužívá se ke sledování/);
  assert.match(r('docs/IOS.md'), /\*\*Coarse Location\*\*.+\*\*App Functionality\*\*.+\*\*Not linked to you\*\*.+\*\*Not used for tracking\*\*/);
  const p = r('privacy.html');
  assert.equal((p.match(/Coarse Location/g) || []).length, 3);
  for (const s of ['App Functionality', 'not linked to you', 'nepropojená s vámi', 'Not linked to you']) assert.ok(p.includes(s), s);
  for (const f of ['appstore/en.md', 'appstore/cs.md', 'docs/IOS.md']) assert.doesNotMatch(r(f), /Data Not Collected|neshromažďují/, f);
});
