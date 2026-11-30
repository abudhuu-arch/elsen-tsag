// Copies the web app into www/, the folder Capacitor bundles into the iOS app (npm run build).
// The service worker and the install screenshots/splash images are left out: the native app
// carries its own files, icon and launch screen.
//
// It also writes update.json (in the repo root, served by GitHub Pages, and in www/): the list of the
// app's files with their sha256. The iOS app reads it to update itself over the air (BUD-87,
// ios/App/App/LiveUpdate.swift). A test fails when the root update.json is out of date, so run
// `npm run build` before committing.
import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

// Raise when the web code starts to need Swift code the installed app does not have yet
// (a new plugin, a new method). Phones with an older app then wait for the App Store / Xcode update.
// 1: WidgetBridge, Speech, LiveUpdate.
export const MIN_NATIVE = 1;
export const WEB_FILES = ["index.html", "i18n.js", "words.js", "native.js", "manifest.json", "icons", "fonts"];

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function walk(p, out) {
  if (statSync(p).isDirectory()) for (const f of readdirSync(p).sort()) { if (!f.startsWith(".")) walk(join(p, f), out); }
  else out.push(p);
  return out;
}

/** {version, minNative, files: {path: sha256}}; the version is a hash of every file, so it changes with any edit. */
export function manifest(dir = root) {
  const files = {};
  for (const f of WEB_FILES) for (const p of walk(join(dir, f), []))
    files[relative(dir, p).split(sep).join("/")] = createHash("sha256").update(readFileSync(p)).digest("hex");
  const version = createHash("sha256").update(JSON.stringify([MIN_NATIVE, files])).digest("hex").slice(0, 12);
  return { version, minNative: MIN_NATIVE, files };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const out = join(root, "www");
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out);
  for (const f of WEB_FILES) cpSync(join(root, f), join(out, f), { recursive: true });
  const m = JSON.stringify(manifest(), null, 1) + "\n";
  writeFileSync(join(root, "update.json"), m);
  writeFileSync(join(out, "update.json"), m);
  console.log("www/ ready, update.json " + JSON.parse(m).version);
}
