import Foundation
import Capacitor
import CryptoKit

/// Over-the-air updates of the web part (BUD-87). The app updates itself from the project's GitHub Pages site
/// (no server of ours). Only the web files (HTML, JS, fonts, icons) can come this way; Swift code still
/// comes with an App Store / Xcode install.
///  1. check(): reads update.json from the site. If its version is new, every file is downloaded into
///     Library/NoCloud/ionic_built_snapshots/<version>/ and its sha256 checked. Nothing is used yet.
///  2. apply() (the "Update" button) or the next cold start switches the web view to that folder.
///  3. The new page calls ok() once it has drawn. Without it (a broken update) the app goes back to the
///     previous files: after 20 s in this session, or after two starts that never got to ok().
/// The data is never touched: the page keeps its origin (capacitor://localhost), so localStorage stays.
/// update.json must come with update.sig, an Ed25519 signature made with the project's private key (kept off
/// git and off GitHub): the sha256 sums show a file is whole, the signature shows who published the list.
/// A new install of the app (Xcode, App Store) brings its own files and drops the downloaded ones.
/// Versions are ordered by update.json "seq" (the version is a hash): the app never goes to a version whose seq
/// is not above the one it runs, so files installed by cable that are newer than the site stay (BUD-106).
// BEGIN OTAPolicy (Foundation only: tests/app.test.mjs compiles this part with swiftc)
/// BUD-103 option B: a store build (Release: TestFlight, App Store) takes over the air only text and fonts:
/// i18n.js, words.js and fonts/. Any other file (index.html, native.js, lib/, icons/, manifest.json) must be
/// exactly the one the app was installed with, or the update waits for a new App Store version ("app").
/// Those files are never downloaded: they are copied from the app itself, so no code comes from the network.
/// A build installed by cable from Xcode (Debug) still takes every file, for testing.
enum OTAPolicy {
    #if DEBUG
    static let storeBuild = false
    #else
    static let storeBuild = true
    #endif

    /// a file that may come over the air in a store build
    static func dataOnly(_ path: String) -> Bool {
        path == "i18n.js" || path == "words.js" || (path.hasPrefix("fonts/") && !path.contains(".."))
    }

    /// The files of `new` (path: sha256) that a store build cannot take: a code file that differs from the
    /// app's own (`bundled`), is new, or is gone. Empty: the update is only text and fonts.
    static func blocked(new: [String: String], bundled: [String: String]) -> [String] {
        let paths = Set(new.keys).union(bundled.keys).filter { !dataOnly($0) }
        return paths.filter { new[$0]?.lowercased() != bundled[$0]?.lowercased() }.sorted()
    }
}
// END OTAPolicy

enum LiveUpdate {
    static let site = "https://abudhuu-arch.github.io/elsen-tsag/"
    /// What this build's Swift side offers; update.json "minNative" above it waits for a new app install.
    /// 2: Info.plist has NSCameraUsageDescription, so the page may offer the camera for the day's sky photo (BUD-139).
    static let nativeLevel = 2
    /// Ed25519 public key (raw, base64) that update.sig must verify with; the same as OTA_PUBLIC_KEY in scripts/build-web.mjs.
    static let publicKey = "t2dMpdXk8XeLA/bysA19IITPFxUlEaR6dFuqCi9Mrns="

    /// true when `sig` (base64 text) is a valid signature of exactly these bytes
    static func signed(_ data: Data, sig: Data) -> Bool {
        guard let raw = Data(base64Encoded: publicKey),
              let key = try? Curve25519.Signing.PublicKey(rawRepresentation: raw),
              let text = String(data: sig, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines),
              let s = Data(base64Encoded: text) else { return false }
        return key.isValidSignature(s, for: data)
    }

    private static let ud = UserDefaults.standard
    private enum K {
        static let current = "ota.current"   // version of the downloaded files in use (none: the app's own)
        static let ready = "ota.ready"       // downloaded, not used yet
        static let bundle = "ota.bundle"     // the app's own version when `current` was switched on
        static let trial = "ota.trial"       // switched on, the page has not said ok() yet
        static let boots = "ota.boots"       // cold starts during the trial
        static let bad = "ota.bad"           // versions that failed; never tried again
    }

    static var bundleDir: URL { Bundle.main.bundleURL.appendingPathComponent("public", isDirectory: true) }
    static var snapshots: URL {
        FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("NoCloud/ionic_built_snapshots", isDirectory: true)
    }
    static func dir(_ v: String) -> URL { snapshots.appendingPathComponent(v, isDirectory: true) }

    private static func meta(in dir: URL) -> [String: Any]? {
        guard let d = try? Data(contentsOf: dir.appendingPathComponent("update.json")) else { return nil }
        return try? JSONSerialization.jsonObject(with: d) as? [String: Any]
    }
    static func version(in dir: URL) -> String? { meta(in: dir)?["version"] as? String }
    /// update.json "seq"; 0 when it has none (built before seq existed)
    static func seq(_ m: [String: Any]?) -> Int { max(0, (m?["seq"] as? Int) ?? 0) }
    static func seq(in dir: URL) -> Int { seq(meta(in: dir)) }
    /// true when a version numbered `candidate` may replace the one numbered `current`
    static func newer(_ candidate: Int, than current: Int) -> Bool { candidate > current }

    static var bundledVersion: String { version(in: bundleDir) ?? "" }
    static var bundledFiles: [String: String] { meta(in: bundleDir)?["files"] as? [String: String] ?? [:] }
    static var bundledSeq: Int { seq(in: bundleDir) }
    static var running: String { ud.string(forKey: K.current) ?? bundledVersion }
    static var runningSeq: Int { ud.string(forKey: K.current).map { seq(in: dir($0)) } ?? bundledSeq }
    static var bad: [String] { ud.stringArray(forKey: K.bad) ?? [] }

    private static func usable(_ v: String?) -> Bool {
        guard let v = v, !v.isEmpty, !bad.contains(v) else { return false }
        return FileManager.default.fileExists(atPath: dir(v).appendingPathComponent("index.html").path)
    }

    /// Called once per cold start, before the web view loads: the folder to load, or nil for the app's own.
    static func launchDirectory() -> URL? {
        // A new app install brings newer files of its own: the downloaded ones are dropped.
        if ud.string(forKey: K.current) != nil, ud.string(forKey: K.bundle) != bundledVersion {
            ud.removeObject(forKey: K.current); ud.removeObject(forKey: K.trial); ud.removeObject(forKey: K.ready)
        }
        // Downloaded files not newer than the app's own (a cable install of newer files, BUD-106): the app's own.
        if let c = ud.string(forKey: K.current), !newer(seq(in: dir(c)), than: bundledSeq) {
            print("LiveUpdate drop \(c) seq=\(seq(in: dir(c))): app's own \(bundledVersion) seq=\(bundledSeq)")
            ud.removeObject(forKey: K.current); ud.removeObject(forKey: K.trial)
        }
        // Downloaded last time and not switched on yet: this start is the moment.
        if let r = ud.string(forKey: K.ready), r != running {
            ud.removeObject(forKey: K.ready)
            if usable(r) && r != bundledVersion && newer(seq(in: dir(r)), than: runningSeq) { switchOn(r) }
        }
        guard let cur = ud.string(forKey: K.current) else { return nil }
        guard usable(cur) else { ud.removeObject(forKey: K.current); ud.removeObject(forKey: K.trial); return nil }
        if ud.string(forKey: K.trial) == cur {
            let n = ud.integer(forKey: K.boots) + 1
            ud.set(n, forKey: K.boots)
            if n > 2 { rollBack(); return currentDirOrNil() }
        }
        return dir(cur)
    }

    static func currentDirOrNil() -> URL? { ud.string(forKey: K.current).map(dir) }

    static func switchOn(_ v: String) {
        ud.set(ud.string(forKey: K.current) ?? "", forKey: "ota.previous")
        ud.set(v, forKey: K.current)
        ud.set(bundledVersion, forKey: K.bundle)
        ud.set(v, forKey: K.trial)
        ud.set(0, forKey: K.boots)
    }

    /// The version on trial failed: remember it as bad and go back to what ran before it.
    static func rollBack() {
        guard let t = ud.string(forKey: K.trial) else { return }
        ud.set(Array(Set(bad + [t])), forKey: K.bad)
        let prev = ud.string(forKey: "ota.previous") ?? ""
        if !prev.isEmpty && usable(prev) { ud.set(prev, forKey: K.current) } else { ud.removeObject(forKey: K.current) }
        ud.removeObject(forKey: K.trial); ud.removeObject(forKey: K.boots)
    }

    /// The page drew: the version in use is good. Folders no longer needed are removed
    /// (only downloaded app files: the person's data is not in them).
    static func confirm() {
        ud.removeObject(forKey: K.trial); ud.removeObject(forKey: K.boots)
        let keep = Set([ud.string(forKey: K.current), ud.string(forKey: K.ready)].compactMap { $0 })
        if let items = try? FileManager.default.contentsOfDirectory(atPath: snapshots.path) {
            for f in items where !keep.contains(f) { try? FileManager.default.removeItem(at: snapshots.appendingPathComponent(f)) }
        }
    }

    enum Outcome { case none, ready(String), needsApp(String) }

    /// Reads update.json from the site and downloads a new version. Never touches the files in use.
    static func check() async throws -> Outcome {
        let stamp = Int(Date().timeIntervalSince1970)
        let (d, resp) = try await fetch(URL(string: site + "update.json?t=\(stamp)")!)
        guard (resp as? HTTPURLResponse)?.statusCode == 200 else { throw err("update.json: HTTP") }
        // the signature first: nothing from an unsigned or changed list is read or downloaded
        // (GitHub Pages may briefly serve a new list with the old signature: the next check tries again)
        let (sig, sresp) = try await fetch(URL(string: site + "update.sig?t=\(stamp)")!)
        guard (sresp as? HTTPURLResponse)?.statusCode == 200, signed(d, sig: sig) else { throw err("update.json: signature") }
        guard
              let m = try JSONSerialization.jsonObject(with: d) as? [String: Any],
              let v = m["version"] as? String, v.range(of: "^[0-9a-f]{6,64}$", options: .regularExpression) != nil,
              let files = m["files"] as? [String: String], files["index.html"] != nil
        else { throw err("bad update.json") }
        if v == running || bad.contains(v) { return .none }
        // an older version (or one with the same number) is never offered, however it differs (BUD-106)
        guard newer(seq(m), than: runningSeq) else {
            print("LiveUpdate skip \(v) seq=\(seq(m)): running \(running) seq=\(runningSeq)")
            return .none
        }
        if (m["minNative"] as? Int ?? 1) > nativeLevel { return .needsApp(v) }
        // BUD-103 B: a store build takes only text and fonts; changed code waits for the App Store
        let own = bundledFiles
        if OTAPolicy.storeBuild {
            let no = OTAPolicy.blocked(new: files, bundled: own)
            if !no.isEmpty { print("LiveUpdate \(v): needs the App Store for \(no.joined(separator: ", "))"); return .needsApp(v) }
        }
        if ud.string(forKey: K.ready) == v && usable(v) { return .ready(v) }

        let fm = FileManager.default
        let tmp = snapshots.appendingPathComponent(".tmp-\(v)", isDirectory: true)
        try? fm.removeItem(at: tmp)
        try fm.createDirectory(at: tmp, withIntermediateDirectories: true)
        defer { try? fm.removeItem(at: tmp) }
        for (path, sum) in files {
            // only plain relative paths inside the folder
            guard path.range(of: "^[A-Za-z0-9_][A-Za-z0-9._/-]*$", options: .regularExpression) != nil,
                  !path.contains("..") else { throw err("bad path \(path)") }
            let data: Data
            if OTAPolicy.storeBuild && !OTAPolicy.dataOnly(path) {
                // the same file as the app's own (checked above): copied from the app, never downloaded
                data = try Data(contentsOf: bundleDir.appendingPathComponent(path))
            } else {
                let enc = path.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? path
                let (got, r) = try await fetch(URL(string: site + enc + "?v=" + String(sum.prefix(12)))!)
                guard (r as? HTTPURLResponse)?.statusCode == 200 else { throw err("\(path): HTTP") }
                data = got
            }
            let got = SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
            // GitHub Pages may still be serving the previous file: try again on the next check
            guard got == sum.lowercased() else { throw err("\(path): checksum") }
            let to = tmp.appendingPathComponent(path)
            try fm.createDirectory(at: to.deletingLastPathComponent(), withIntermediateDirectories: true)
            try data.write(to: to, options: .atomic)
        }
        try d.write(to: tmp.appendingPathComponent("update.json"), options: .atomic)
        try? fm.removeItem(at: dir(v))
        try fm.moveItem(at: tmp, to: dir(v))
        ud.set(v, forKey: K.ready)
        return .ready(v)
    }

    /// Switches to the downloaded version now (the web view reloads). false: nothing is ready.
    static func applyReady() -> URL? {
        guard let r = ud.string(forKey: K.ready), usable(r), r != running, newer(seq(in: dir(r)), than: runningSeq) else { return nil }
        ud.removeObject(forKey: K.ready)
        switchOn(r)
        return dir(r)
    }

    static var inTrial: Bool { ud.string(forKey: K.trial) != nil }

    private static func fetch(_ url: URL) async throws -> (Data, URLResponse) {
        var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 30)
        req.setValue("no-cache", forHTTPHeaderField: "Cache-Control")
        return try await URLSession.shared.data(for: req)
    }
    private static func err(_ s: String) -> NSError { NSError(domain: "LiveUpdate", code: 1, userInfo: [NSLocalizedDescriptionKey: s]) }
}

/// The web side of LiveUpdate: info(), check(), apply(), ok().
@objc(LiveUpdatePlugin)
public class LiveUpdatePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LiveUpdatePlugin"
    public let jsName = "LiveUpdate"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "info", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "check", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "apply", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ok", returnType: CAPPluginReturnPromise)
    ]
    private var checking = false

    override public func load() { if LiveUpdate.inTrial { watchdog() } }

    /// A version on trial must say ok() within 20 s, or the app goes back to the previous files.
    private func watchdog() {
        DispatchQueue.main.asyncAfter(deadline: .now() + 20) { [weak self] in
            guard LiveUpdate.inTrial else { return }
            LiveUpdate.rollBack()
            self?.load(LiveUpdate.currentDirOrNil() ?? LiveUpdate.bundleDir)
        }
    }

    private func load(_ dir: URL) {
        (bridge?.viewController as? CAPBridgeViewController)?.setServerBasePath(path: dir.path)
    }

    @objc func info(_ call: CAPPluginCall) {
        call.resolve(["running": LiveUpdate.running, "bundled": LiveUpdate.bundledVersion,
                      "seq": LiveUpdate.runningSeq, "bundledSeq": LiveUpdate.bundledSeq,
                      "ready": UserDefaults.standard.string(forKey: "ota.ready") ?? "", "native": LiveUpdate.nativeLevel])
    }

    @objc func check(_ call: CAPPluginCall) {
        if checking { call.resolve(["status": "busy"]); return }
        checking = true
        Task {
            defer { self.checking = false }
            do {
                switch try await LiveUpdate.check() {
                case .none: call.resolve(["status": "none"])
                case .ready(let v): call.resolve(["status": "ready", "version": v])
                case .needsApp(let v): call.resolve(["status": "app", "version": v])
                }
            } catch {
                call.resolve(["status": "error", "error": error.localizedDescription])
            }
        }
    }

    @objc func apply(_ call: CAPPluginCall) {
        guard let d = LiveUpdate.applyReady() else { call.resolve(["applied": false]); return }
        call.resolve(["applied": true])
        DispatchQueue.main.async { self.load(d); self.watchdog() }
    }

    @objc func ok(_ call: CAPPluginCall) {
        LiveUpdate.confirm()
        call.resolve(["running": LiveUpdate.running])
    }
}
