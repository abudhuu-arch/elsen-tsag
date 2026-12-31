/* Элсэн цаг — the native (iOS app) layer. In a browser this file does nothing but set NATIVE=false.
 *
 * Storage: the app keeps using localStorage (synchronous, as it always has). Every write to an elsen_* key
 * is mirrored to Capacitor Preferences (iOS UserDefaults: survives web-storage clean-ups and is part of the
 * phone's iCloud/computer backup). Nothing is ever deleted from localStorage here.
 *  - First start of the native app: every elsen_* key in localStorage is copied to Preferences.
 *  - iOS emptied the web storage: everything is copied back from Preferences and the page reloads once.
 * Notifications: reminders and running timers are scheduled with the system, so they arrive while the
 * app is closed. No server is involved.
 */
(function () {
  "use strict";
  const C = window.Capacitor;
  const native = !!(C && typeof C.isNativePlatform === "function" && C.isNativePlatform());
  window.NATIVE = native;
  if (!native) return;

  const Plug = C.Plugins || {};
  const Pref = Plug.Preferences, LN = Plug.LocalNotifications, FS = Plug.Filesystem, Share = Plug.Share;
  const NativeApp = (window.NativeApp = {});

  /* ---------- launch screen: keep the hourglass up until the page has drawn ---------- */
  // Without this the launch image goes away at once and an empty dark screen shows while the page loads.
  const Splash = Plug.SplashScreen;
  let splashDone = false;
  const hideSplash = () => {
    if (splashDone || !Splash) return;
    splashDone = true;
    try { Splash.hide({ fadeOutDuration: 250 }).catch(() => {}); } catch (e) {}
  };
  NativeApp.hideSplash = hideSplash;
  // After the restore decision (one call): if the web storage has to be brought back, the page reloads behind the
  // hourglass. The key-by-key check that Preferences has everything runs on after the page shows (BUD-89: it used to
  // hold the launch screen for one native round trip per key).
  window.addEventListener("load", () => NativeApp.storageChecked.then(() =>
    requestAnimationFrame(() => requestAnimationFrame(hideSplash))));
  setTimeout(hideSplash, 4000); // never keep it longer, even if something on the page fails

  /* ---------- storage: localStorage mirrored to Preferences ---------- */
  const MARK_P = "elsen_native_v1"; // in Preferences: the data has been copied there (value: when)
  const MARK_L = "elsen_native_ls"; // in localStorage: this localStorage is the one Preferences mirrors
  const ours = k => typeof k === "string" && /^elsen_/.test(k) && k !== MARK_L && k !== MARK_P;
  const ls = window.localStorage, proto = Storage.prototype, rawSet = proto.setItem, rawRemove = proto.removeItem;
  let ready = false, chain = Promise.resolve();
  const queue = new Map(); // writes made before the start-up check finished: key -> value | null

  function send(k, v) {
    if (!Pref) return;
    if (!ready) { queue.set(k, v); return; }
    // one at a time, in order: a later write never lands before an earlier one
    chain = chain.then(() => (v == null ? Pref.remove({ key: k }) : Pref.set({ key: k, value: v }))).catch(() => {});
  }
  proto.setItem = function (k, v) {
    rawSet.call(this, k, v);
    if (this === ls && ours(String(k))) send(String(k), String(v));
  };
  proto.removeItem = function (k) {
    rawRemove.call(this, k);
    if (this === ls && ours(String(k))) send(String(k), null);
  };

  let checked;
  NativeApp.storageChecked = new Promise(r => (checked = r));
  NativeApp.storageReady = (async () => {
    if (!Pref) return checked();
    try {
      const copied = (await Pref.get({ key: MARK_P })).value;
      const restore = copied && ls.getItem(MARK_L) == null;
      if (!restore) checked();
      if (restore) {
        // Web storage was emptied (iOS may do this under low space): bring every key back, then start again.
        const { keys } = await Pref.keys();
        for (const k of keys) {
          if (!ours(k)) continue;
          const { value } = await Pref.get({ key: k });
          if (value != null) rawSet.call(ls, k, value);
        }
        rawSet.call(ls, MARK_L, copied);
        location.reload();
        return new Promise(() => {}); // the page is going away
      }
      // First start: copy everything that is already here. Later starts: make sure Preferences has
      // every key localStorage has (a write can be lost if the app was killed mid-way).
      // read them all at once (each read is a round trip to the native side), then write the ones that differ, in order
      const mine = [];
      for (let i = 0; i < ls.length; i++) { const k = ls.key(i); if (ours(k)) mine.push([k, ls.getItem(k)]); }
      const have = await Promise.all(mine.map(([k]) => Pref.get({ key: k }).then(r => r.value, () => undefined)));
      for (let i = 0; i < mine.length; i++) if (have[i] !== mine[i][1]) await Pref.set({ key: mine[i][0], value: mine[i][1] });
      if (!copied) {
        const at = new Date().toISOString();
        await Pref.set({ key: MARK_P, value: at });
        rawSet.call(ls, MARK_L, at);
      }
    } catch (e) {
      console.warn("native storage", e);
    }
    checked();
    ready = true;
    for (const [k, v] of queue) send(k, v);
    queue.clear();
  })();

  /* ---------- notifications ---------- */
  let perm = "default"; // granted | denied | default — the same words as the web Notification API
  const norm = p => (p === "granted" ? "granted" : p === "denied" ? "denied" : "default");
  NativeApp.notifReady = (async () => {
    try { perm = norm((await LN.checkPermissions()).display); } catch (e) {}
  })();
  NativeApp.perm = () => perm;
  NativeApp.askNotif = async () => {
    try { perm = norm((await LN.requestPermissions()).display); } catch (e) {}
    return perm;
  };
  // Stable 31-bit id from a key such as "rem-t3-2026-11-18", so the same reminder keeps the same id.
  const nid = key => {
    let h = 2166136261;
    for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 1) || 1;
  };
  NativeApp.notify = async (title, body, key, inMs) => {
    if (perm !== "granted") return false;
    try {
      await LN.schedule({ notifications: [{ id: nid(key || "now-" + Date.now()), title, body,
        schedule: { at: new Date(Date.now() + (inMs || 1000)), allowWhileIdle: true } }] });
      return true;
    } catch (e) { return false; }
  };
  // Replace every pending notification with `list` ([{key, at, title, body}]); iOS keeps at most 64.
  let planChain = Promise.resolve();
  NativeApp.plan = list => (planChain = planChain.then(async () => {
    if (perm !== "granted") return;
    try {
      const pending = (await LN.getPending()).notifications || [];
      if (pending.length) await LN.cancel({ notifications: pending.map(n => ({ id: n.id })) });
      const items = list.slice(0, 60).map(x => ({ id: nid(x.key), title: x.title, body: x.body,
        schedule: { at: new Date(x.at), allowWhileIdle: true }, extra: { key: x.key }, ...(x.act ? { actionTypeId: x.act } : {}) }));
      if (items.length) await LN.schedule({ notifications: items });
    } catch (e) { console.warn("native plan", e); }
  }));

  /* ---------- buttons on a notification (BUD-136 Е9): «✓ Харлаа» · «📸 Зураг» · «Дараа» ----------
   The page names the buttons in its language (NativeApp.actions); a press comes back as a "nativeaction" event
   {key, action}. "✓" does not open the app (iOS runs it in the background); "📸" opens it. */
  NativeApp.actions = (id, list) => {
    try { if (LN && typeof LN.registerActionTypes === "function")
      LN.registerActionTypes({ types: [{ id, actions: list.map(a => ({ id: a.id, title: a.title, foreground: !!a.open })) }] }).catch(() => {}); } catch (e) {}
  };
  try { if (LN && typeof LN.addListener === "function")
    LN.addListener("localNotificationActionPerformed", e => {
      const n = (e && e.notification) || {}, key = (n.extra && n.extra.key) || "";
      window.dispatchEvent(new CustomEvent("nativeaction", { detail: { key, action: (e && e.actionId) || "tap" } }));
    }); } catch (e) {}
  // one notification soon (inMs) with buttons, e.g. "later" → again in 30 minutes
  NativeApp.notifyAct = async (title, body, key, inMs, act) => {
    if (perm !== "granted") return false;
    try { await LN.schedule({ notifications: [{ id: nid(key), title, body, extra: { key }, actionTypeId: act,
      schedule: { at: new Date(Date.now() + (inMs || 1000)), allowWhileIdle: true } }] }); return true; } catch (e) { return false; }
  };

  /* ---------- the day's sky photo (BUD-139): app data folder sky/<day>.jpg, never in the photo library ---------- */
  NativeApp.photo = FS ? {
    put: async (name, base64) => { try { await FS.writeFile({ path: "sky/" + name, data: base64, directory: "DATA", recursive: true }); return true; } catch (e) { return false; } },
    get: async name => { try { const r = await FS.readFile({ path: "sky/" + name, directory: "DATA" }); return r && r.data ? String(r.data) : null; } catch (e) { return null; } },
    list: async () => { try { const r = await FS.readdir({ path: "sky", directory: "DATA" }); return (r.files || []).map(f => typeof f === "string" ? f : f.name); } catch (e) { return []; } }
  } : null;

  /* ---------- widgets: today's snapshot out, ticks made on the widget back in ---------- */
  // A plugin of this app (not an npm package): the bridge may not have made a proxy for it, so call it directly.
  const W = Plug.WidgetBridge || (typeof C.nativePromise === "function" ? {
    update: o => C.nativePromise("WidgetBridge", "update", o),
    takePending: () => C.nativePromise("WidgetBridge", "takePending", {})
  } : null);
  NativeApp.widget = snap => { if (W) W.update({ json: JSON.stringify(snap) }).catch(() => {}); };
  NativeApp.widgetPending = async () => {
    if (!W) return [];
    try { const r = await W.takePending(); return Array.isArray(r && r.items) ? r.items : []; } catch (e) { return []; }
  };

  /* ---------- 🎤 speech: the phone's own recognition (ios/App/App/SpeechPlugin.swift) ---------- */
  const SP = Plug.Speech || (typeof C.nativePromise === "function" ? {
    available: o => C.nativePromise("Speech", "available", o),
    start: o => C.nativePromise("Speech", "start", o),
    stop: () => C.nativePromise("Speech", "stop", {})
  } : null);
  NativeApp.speech = SP ? {
    available: async locale => { try { return await SP.available({ locale }); } catch (e) { return { available: false }; } },
    listen: async locale => { const r = await SP.start({ locale }); return (r && r.text) || ""; },  // rejects with code UNSUPPORTED / DENIED
    stop: () => SP.stop().catch(() => {})
  } : null;

  /* ---------- over-the-air updates from GitHub Pages (ios/App/App/LiveUpdate.swift, BUD-87) ---------- */
  const LU = Plug.LiveUpdate || (typeof C.nativePromise === "function" ? {
    info: () => C.nativePromise("LiveUpdate", "info", {}),
    check: () => C.nativePromise("LiveUpdate", "check", {}),
    apply: () => C.nativePromise("LiveUpdate", "apply", {}),
    ok: () => C.nativePromise("LiveUpdate", "ok", {})
  } : null);
  // An app built before this plugin existed simply has no updates: every call answers "nothing".
  const safe = (fn, dflt) => async () => { try { return (await fn()) || dflt; } catch (e) { return dflt; } };
  NativeApp.update = LU ? {
    info: safe(() => LU.info(), {}),
    check: safe(() => LU.check(), { status: "error" }),   // {status: none | ready | app | busy | error, version}
    apply: safe(() => LU.apply(), { applied: false }),    // the page reloads with the new files
    ok: safe(() => LU.ok(), {})                           // this version drew fine: keep it
  } : null;

  // Speaks through the phone's own voice (AVSpeechSynthesizer), the sound set up first so it is heard in silent mode
  // too (BUD-92). Rejects on an app built before this method: the page then uses the web speechSynthesis.
  NativeApp.say = (text, lang) => (SP && SP.say ? SP.say({ text, lang })
    : typeof C.nativePromise === "function" ? C.nativePromise("Speech", "say", { text, lang }) : Promise.reject(new Error("no say")));
  // "playback" | "ambient" (see audioMode in index.html). An app built before this method just ignores it.
  NativeApp.audio = mode => (typeof C.nativePromise === "function" ? C.nativePromise("Speech", "audio", { mode }) : Promise.resolve()).catch(() => {});

  /* ---------- Apple Health, read only (ios/App/App/HealthPlugin.swift, BUD-93) ---------- */
  const HK = Plug.Health || (typeof C.nativePromise === "function" ? {
    available: () => C.nativePromise("Health", "available", {}),
    request: o => C.nativePromise("Health", "request", o),
    read: o => C.nativePromise("Health", "read", o)
  } : null);
  // ready: true when this app has the plugin and the phone has Health (an older app build: false, the option stays hidden)
  NativeApp.health = HK ? {
    ready: HK.available().then(r => !!(r && r.available)).catch(() => false),
    request: kinds => HK.request({ kinds }).then(r => !!(r && r.ok)).catch(() => false),
    read: (kind, from, to) => HK.read({ kind, from, to }).then(r => +(r && r.value) || 0).catch(() => 0)
  } : null;

  /* ---------- files: the backup goes out through the share sheet ---------- */
  NativeApp.shareFile = async (name, text, title) => {
    const { uri } = await FS.writeFile({ path: name, data: text, directory: "CACHE", encoding: "utf8" });
    await Share.share({ title, files: [uri] });
  };
  // a short text with a link (BUD-149 «Найзаа урих»)
  NativeApp.shareText = (text, url, title) => Share.share({ title, text, url });
  // a picture (the share card, BUD-94): base64 PNG → a file in the cache → the share sheet, with a line of text
  NativeApp.shareImage = async (name, base64, title, text) => {
    const { uri } = await FS.writeFile({ path: name, data: base64, directory: "CACHE" });
    await Share.share({ title, text, files: [uri] });
  };
})();
