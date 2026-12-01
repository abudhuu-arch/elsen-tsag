// The space pictures behind the 1-minute lesson (BUD-99):  node scripts/space-images.mjs [count]
// Picks pictures from NASA's Image and Video Library (images-api.nasa.gov: no API key), keeps only ones that are
// NASA's own work (public domain under NASA's media guidelines), shrinks them to 720 px JPEG with macOS `sips`
// and writes space/<id>.jpg plus space/list.json. GitHub Pages serves them; the app downloads one a day while
// online and shows a plain background otherwise. The app carries no key and no NASA address: only this list.
// Run it about once a month (or when the list runs short) and commit space/.
import { mkdirSync, writeFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "space");
const WANT = +process.argv[2] || 31;
const TOPICS = ["earth from space station", "aurora from space station", "earthrise", "Jupiter Juno", "Saturn Cassini rings",
  "Mars Perseverance panorama", "Mars Curiosity landscape", "Pluto New Horizons", "Spitzer nebula", "Chandra supernova remnant",
  "solar dynamics observatory sun", "moon Lunar Reconnaissance Orbiter", "Artemis Earth", "Milky Way from space station", "Neptune Voyager"];
// anything that may belong to someone else is left out
const NOT_OURS = /©|copyright|courtesy|used with permission|\bESA\b|\bCSA\b|\bJAXA\b|Roscosmos|Getty|Reuters|AP Photo|Bill Ingalls/i;

// a real view, with a real name: no bare frame numbers, drawings, charts or event photos
const NOT_A_VIEW = /^[a-z]{2,4}\d{3}e\d+|^\w*\d{5,}\w*$|illustration|artist|concept|history|diagram|chart|graphic|logo|poster|patch|infographic|anniversary|celebrat|crew|astronaut|press|briefing|launch|Skylab/i;
const get = async u => { const r = await fetch(u, { headers: { "User-Agent": "elsen-tsag-space-list" } }); if (!r.ok) throw new Error(u + " " + r.status); return r; };
const groups = [], seen = new Set();
for (const q of TOPICS) {
  const d = await (await get(`https://images-api.nasa.gov/search?q=${encodeURIComponent(q)}&media_type=image&page_size=40`)).json();
  const pick = [];
  for (const it of d.collection.items) {
    const m = it.data[0], text = [m.title, m.description, m.photographer, m.secondary_creator, (m.keywords || []).join(" ")].join(" ");
    const title = m.title.trim().toLowerCase().replace(/\W+/g, " ");
    if (pick.length >= 4 || seen.has(m.nasa_id) || seen.has(title) || NOT_OURS.test(text) || NOT_A_VIEW.test(m.title) || m.title.length >= 90 || !/\.jpe?g$/i.test((it.links || [])[0]?.href || "")) continue;
    seen.add(m.nasa_id); seen.add(title); pick.push(it);
  }
  groups.push(pick);
}
// a mix of topics, day by day: the first of each topic, then the second of each…
const byTopic = [];
for (let i = 0; i < 4; i++) groups.forEach(g => g[i] && byTopic.push(g[i]));
rmSync(out, { recursive: true, force: true }); mkdirSync(out);
const list = [];
for (const it of byTopic) {
  if (list.length >= WANT) break;
  const m = it.data[0], id = m.nasa_id.replace(/[^A-Za-z0-9_-]/g, "_");
  const href = it.links[0].href.replace(/~(thumb|small)\.jpg$/i, "~medium.jpg");
  let buf; try { buf = Buffer.from(await (await get(href)).arrayBuffer()); } catch { continue; }
  const raw = join(out, id + ".src.jpg"), jpg = join(out, id + ".jpg");
  writeFileSync(raw, buf);
  execFileSync("sips", ["-s", "format", "jpeg", "-s", "formatOptions", "68", "-Z", "720", raw, "--out", jpg], { stdio: "ignore" });
  rmSync(raw);
  if (statSync(jpg).size > 160000) { rmSync(jpg); continue; }
  const credit = (m.secondary_creator && !/^nasa$/i.test(m.secondary_creator) ? m.secondary_creator : `NASA${m.center ? "/" + m.center : ""}`).trim().slice(0, 60);
  list.push({ id, file: id + ".jpg", title: m.title.trim(), credit, url: `https://images.nasa.gov/details/${encodeURIComponent(m.nasa_id)}` });
  process.stdout.write(".");
}
writeFileSync(join(out, "list.json"), JSON.stringify({ made: new Date().toISOString().slice(0, 10), source: "NASA Image and Video Library (public domain, NASA media guidelines)", items: list }, null, 1) + "\n");
const kb = readdirSync(out).reduce((a, f) => a + statSync(join(out, f)).size, 0) / 1024;
console.log(`\n${list.length} pictures, ${Math.round(kb)} KB in space/`);
