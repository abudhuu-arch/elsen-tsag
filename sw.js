/* Элсэн цаг — service worker: works offline by caching every file the app needs. */
const VERSION = "elsen-v17";
const SHELL = [
  "./",
  "./index.html",
  "./manifest.json",
  "./i18n.js",
  "./native.js",
  "./words.js",
  "./daily.js",
  "./icons/icon.svg",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-192.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png",
  "./icons/favicon-32.png",
  "./icons/badge-96.png",
  "./fonts/fonts.css",
  "./fonts/cormorant-garamond-cyrillic-ext.woff2",
  "./fonts/cormorant-garamond-cyrillic.woff2",
  "./fonts/cormorant-garamond-latin.woff2",
  "./fonts/manrope-cyrillic-ext.woff2",
  "./fonts/manrope-cyrillic.woff2",
  "./fonts/manrope-latin.woff2",
  "./lib/satellite.min.js"
];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)));
});

self.addEventListener("activate", e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith("elsen-") && k !== VERSION).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener("message", e => {
  if (e.data === "SKIP_WAITING") self.skipWaiting();
});

// Page: network first (3 s), fall back to cache so the app opens offline.
async function page(req) {
  const cache = await caches.open(VERSION);
  // no-cache: revalidate with the server, so a host's HTTP cache (GitHub Pages: 10 min) can't serve an old page
  const net = fetch(req.url, { cache: "no-cache", credentials: "same-origin" }).then(res => {
    if (res.ok) cache.put("./index.html", res.clone());
    return res;
  });
  net.catch(() => {});
  const timeout = new Promise(r => setTimeout(r, 3000));
  try {
    const res = await Promise.race([net, timeout]);
    if (res) return res;
  } catch (_) { /* offline */ }
  const cached = await cache.match("./index.html");
  return cached || net;
}

// Any other page (privacy.html, support.html): network first, its own cached copy when offline.
async function other(req) {
  const cache = await caches.open(VERSION);
  try {
    const res = await fetch(req, { cache: "no-cache" });
    if (res.ok && new URL(req.url).origin === location.origin) cache.put(req, res.clone());
    return res;
  } catch (_) {
    return (await cache.match(req, { ignoreSearch: true })) || Response.error();
  }
}

// Same-origin files: cache first, refresh in the background.
async function asset(req) {
  const cache = await caches.open(VERSION);
  const cached = await cache.match(req, { ignoreSearch: true });
  const net = fetch(req, { cache: "no-cache" }).then(res => { if (res.ok) cache.put(req, res.clone()); return res; }).catch(() => null);
  return cached || (await net) || Response.error();
}

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (req.mode === "navigate") {
    // Only the app itself is "the page"; the privacy and support pages must never be stored as index.html.
    const app = url.origin === location.origin && /\/(index\.html)?$/.test(url.pathname);
    return e.respondWith(app ? page(req) : other(req));
  }
  if (url.origin === location.origin) return e.respondWith(asset(req));
});

// Tapping a notification opens (or focuses) the app.
// The morning sky (BUD-136 Е9): "✓" is told to an open app, or opens it with ?sky=seen; "📸" opens it with ?sky=photo.
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const act = e.action || "", k = (e.notification.data && e.notification.data.k) || "";
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    if (act === "seen") { if (all.length) { all.forEach(c => c.postMessage({ sky: "seen", k })); return; } return self.clients.openWindow("./?sky=seen&k=" + encodeURIComponent(k)); }
    if (act === "later") return;
    for (const c of all) { if ("focus" in c) { if (act === "photo") c.postMessage({ sky: "photo", k }); return c.focus(); } }
    return self.clients.openWindow(act === "photo" ? "./?sky=photo" : "./");
  })());
});
