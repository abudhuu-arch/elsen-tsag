import { execFileSync } from "node:child_process";
// Copies the web app into www/, the folder Capacitor bundles into the iOS app (npm run build).
// The service worker and the install screenshots/splash images are left out: the native app
// carries its own files, icon and launch screen.
//
// It also writes update.json (in the repo root, served by GitHub Pages, and in www/): the list of the
// app's files with their sha256, and seq, a number that goes up with every new version (see nextSeq).
// The iOS app reads it to update itself over the air (BUD-87, ios/App/App/LiveUpdate.swift).
// A test fails when the root update.json is out of date, so run `npm run build` before committing.
//
// update.sig: an Ed25519 signature of update.json's exact bytes (base64). The app accepts an update only
// when it verifies with OTA_PUBLIC_KEY (also in LiveUpdate.swift), so a changed site or a man in the middle
// cannot push code into the app. The private key never goes into git: ~/.config/elsen-tsag/ota-ed25519.pem
// (or OTA_KEY=path). Without it the build cannot sign, the signature test fails and nothing is pushed.
import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash, createPrivateKey, createPublicKey, sign, verify } from "node:crypto";
import { homedir } from "node:os";
import { existsSync } from "node:fs";

// Raise when the web code starts to need Swift code the installed app does not have yet
// (a new plugin, a new method). Phones with an older app then wait for the App Store / Xcode update.
// 1: WidgetBridge, Speech, LiveUpdate.
export const MIN_NATIVE = 1;
export const WEB_FILES = ["index.html", "i18n.js", "words.js", "daily.js", "native.js", "manifest.json", "icons", "fonts", "lib"];

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// Ed25519 public key (raw 32 bytes, base64). Changing it needs a new app install (the old apps keep the old one).
export const OTA_PUBLIC_KEY = "t2dMpdXk8XeLA/bysA19IITPFxUlEaR6dFuqCi9Mrns=";
const publicKey = () => createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), Buffer.from(OTA_PUBLIC_KEY, "base64")]), format: "der", type: "spki" });
/** true when sig (base64) is a valid signature of the bytes */
export const verifySig = (bytes, sig) => { try { return verify(null, Buffer.from(bytes), publicKey(), Buffer.from(String(sig).trim(), "base64")); } catch { return false; } };

function walk(p, out) {
  if (statSync(p).isDirectory()) for (const f of readdirSync(p).sort()) { if (!f.startsWith(".")) walk(join(p, f), out); }
  else out.push(p);
  return out;
}

/** The update.json written last time ({} if none). */
export const previous = (dir = root) => { try { return JSON.parse(readFileSync(join(dir, "update.json"), "utf8")); } catch { return {}; } };

/** seq orders the versions (the version itself is a hash and says nothing about which is newer, BUD-106):
 *  it goes up by one whenever the files change and stays put when they do not, so the build is repeatable.
 *  The app never takes a version whose seq is not above the one it runs. */
export const nextSeq = (prev, version) => {
  const s = Number.isInteger(prev.seq) && prev.seq > 0 ? prev.seq : 0;
  return prev.version === version ? Math.max(s, 1) : s + 1;
};

/** {version, seq, minNative, files: {path: sha256}}; the version is a hash of every file, so it changes with any edit. */
export function manifest(dir = root, prev = previous(dir)) {
  const files = {};
  for (const f of WEB_FILES) for (const p of walk(join(dir, f), []))
    files[relative(dir, p).split(sep).join("/")] = createHash("sha256").update(readFileSync(p)).digest("hex");
  const version = createHash("sha256").update(JSON.stringify([MIN_NATIVE, files])).digest("hex").slice(0, 12);
  return { version, seq: nextSeq(prev, version), minNative: MIN_NATIVE, files };
}

/** BUD-103 B: what a store build (TestFlight, App Store) may take over the air; the same rule as OTAPolicy in LiveUpdate.swift */
export const otaDataOnly = p => p === "i18n.js" || p === "words.js" || (p.startsWith("fonts/") && !p.includes(".."));
/** the code files that differ between two manifests' file lists: these reach a store build only with a new App Store version */
export const storeOnly = (now, store) =>
  [...new Set([...Object.keys(now), ...Object.keys(store)])].filter(p => !otaDataOnly(p) && now[p] !== store[p]).sort();
/** the newest store-N git tag (N largest) and its update.json, or null */
function lastStore() {
  try {
    const tags = execFileSync("git", ["tag", "--list", "store-*"], { cwd: root, encoding: "utf8" }).split("\n").filter(t => /^store-\d+$/.test(t));
    if (!tags.length) return null;
    const tag = tags.sort((a, b) => +a.slice(6) - +b.slice(6)).at(-1);
    return { tag, m: JSON.parse(execFileSync("git", ["show", tag + ":update.json"], { cwd: root, encoding: "utf8" })) };
  } catch { return null; }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const out = join(root, "www");
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out);
  for (const f of WEB_FILES) cpSync(join(root, f), join(out, f), { recursive: true });
  const m = JSON.stringify(manifest(), null, 1) + "\n";
  writeFileSync(join(root, "update.json"), m);
  writeFileSync(join(out, "update.json"), m);
  const keyPath = process.env.OTA_KEY || join(homedir(), ".config/elsen-tsag/ota-ed25519.pem");
  const sigPath = join(root, "update.sig");
  let note = "";
  if (existsSync(keyPath)) {
    const sig = sign(null, Buffer.from(m), createPrivateKey(readFileSync(keyPath))).toString("base64");
    if (!verifySig(m, sig)) throw new Error("the private key does not match OTA_PUBLIC_KEY");
    writeFileSync(sigPath, sig + "\n"); note = ", signed";
  } else if (!(existsSync(sigPath) && verifySig(m, readFileSync(sigPath, "utf8")))) {
    note = ", NOT signed: no key at " + keyPath + " (the app will not take this version)";
  }
  console.log("www/ ready, update.json " + JSON.parse(m).version + " seq " + JSON.parse(m).seq + note);
  const st = lastStore();
  if (st) {
    const no = storeOnly(JSON.parse(m).files, st.m.files || {});
    if (no.length) console.log("note: changed since " + st.tag + ", these go out only with a new App Store version, not over the air (BUD-103): " + no.join(", "));
  }
}
