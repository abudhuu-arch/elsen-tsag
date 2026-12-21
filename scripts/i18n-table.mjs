// Every text of the app in one table, for translation review: docs/i18n/strings.csv
//   node scripts/i18n-table.mjs
// Columns: id, area, Монгол, English, Čeština, where (index.html line and the function or screen it is in).
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
// daily.js (lessons, minute texts) adds to I18N and loads apart since BUD-149, so read both.
const I18N = new Function(readFileSync(join(root, "i18n.js"), "utf8") + ";" + readFileSync(join(root, "daily.js"), "utf8") + ";return I18N")();
const html = readFileSync(join(root, "index.html"), "utf8").split("\n");

// Where a line sits: the nearest function above it in the script, or the nearest id="…" above it in the markup.
const scriptFrom = html.findIndex(l => l.includes('<script src="i18n.js">'));
function context(i) {
  const re = i > scriptFrom ? /function\s+([\w$]+)\s*\(|^(?:const|let)\s+([\w$]+)\s*=/ : /\bid="([\w-]+)"/;
  for (let j = i; j >= 0; j--) { const m = re.exec(html[j]); if (m) return m[1] || m[2]; }
  return "";
}
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function where(key) {
  const out = [], plain = key.replace(/^[a-z]+:/, "");
  const inCode = new RegExp(`\\bT\\("${esc(key)}"`), inHtml = new RegExp(`>\\s*${esc(plain)}\\s*<|"${esc(plain)}"`);
  html.forEach((l, i) => { if (inCode.test(l) || (i < scriptFrom && inHtml.test(l)) || (i > scriptFrom && l.includes(`"${plain}"`) && !out.length))
    out.push(`${i + 1} ${context(i)}`.trim()); });
  return [...new Set(out)].slice(0, 3).join("; ") || "—";
}

const rows = [["id", "area", "mn", "en", "cs", "where"]];
let n = 0;
for (const [k, [en, cs]] of Object.entries(I18N.ui)) rows.push([`ui-${++n}`, "ui", k, en, cs, where(k)]);
I18N.lessons.forEach(([kind, mn, en, cs], i) => rows.push([`lesson-${i + 1}`, `lesson (${{ p: "proverb", s: "saying", t: "tip" }[kind] || kind})`, mn, en, cs, "Day tab · lesson of the day"]));
Object.entries(I18N.pillars || {}).forEach(([id, p]) => { rows.push([`pillar-${id}`, "lesson pillar", ...p.name, "Day tab · 1-minute lesson"]); rows.push([`pillar-${id}-about`, "lesson pillar", ...p.about, "Day tab · 1-minute lesson"]); });
(I18N.minute || []).forEach(m => ["src", "q", "b", "t"].forEach(f => rows.push([`minute-${m.id}-${f}`, `1-minute lesson (${m.p})`, ...m[f], "Day tab · 1-minute lesson; My library"])));
Object.entries(I18N.praise || {}).forEach(([g, list]) => Array.isArray(list) ? list.forEach((l, i) => rows.push([`praise-${g}-${i + 1}`, `praise (${g})`, ...l, "after a tick (toast)"]))
  : Object.entries(list).forEach(([n, l]) => rows.push([`praise-mile-${n}`, "praise (milestone)", ...l, "milestone celebration"])));
(I18N.units || []).forEach((u, i) => rows.push([`unit-${i + 1}`, "unit", ...u, "habit amounts (U())"]));
I18N.cats.forEach(c => rows.push([`cat-${c.id}`, "library category", ...c.name, "Habit library"]));
I18N.library.forEach(h => {
  rows.push([`habit-${h.id}`, "library habit", ...h.name, "Habit library"]);
  if (h.unit) rows.push([`habit-${h.id}-unit`, "library unit", ...h.unit, "Habit library"]);
});
I18N.challenges.forEach(c => {
  rows.push([`chal-${c.id}`, "challenge name", ...c.name, "30-day challenges"]);
  rows.push([`chal-${c.id}-desc`, "challenge text", ...c.desc, "30-day challenges"]);
  if (c.tpl) rows.push([`chal-${c.id}-tpl`, "challenge day", ...c.tpl, "30-day challenges"]);
  if (c.rest) rows.push([`chal-${c.id}-rest`, "challenge day", ...c.rest, "30-day challenges"]);
  (c.days || []).forEach((d, i) => rows.push([`chal-${c.id}-d${i + 1}`, "challenge day", ...d, "30-day challenges"]));
});

const csv = rows.map(r => r.map(v => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v).join(",")).join("\n") + "\n";
mkdirSync(join(root, "docs/i18n"), { recursive: true });
writeFileSync(join(root, "docs/i18n/strings.csv"), csv);
console.log(`docs/i18n/strings.csv: ${rows.length - 1} texts`);

// The word-of-the-hour list (words.js) in its own table, for a native speaker to check: docs/i18n/words.csv
const WORDS = new Function(readFileSync(join(root, "words.js"), "utf8") + ";return WORDS")();
const wrows = [["lang", "topic", "word", "pronunciation", "Монгол", "meaning (cs for English words, en for Czech)", "example"]];
for (const l of ["en", "cs"]) for (const [t, list] of Object.entries(WORDS[l])) list.forEach(e => wrows.push([l, t, ...e]));
writeFileSync(join(root, "docs/i18n/words.csv"), wrows.map(r => r.map(v => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v).join(",")).join("\n") + "\n");
console.log(`docs/i18n/words.csv: ${wrows.length - 1} words`);
