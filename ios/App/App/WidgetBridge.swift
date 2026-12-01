import Foundation
import Capacitor
import WidgetKit

/// Shared with the widget extension (both targets carry this App Group in their entitlements).
let elsenAppGroup = "group.mn.elsentsag.app"

/// The web app hands the widget a snapshot of today (habits, what is done, the streak, its own labels),
/// and collects the ticks made on the widget while the app was closed.
@objc(WidgetBridgePlugin)
public class WidgetBridgePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "WidgetBridgePlugin"
    public let jsName = "WidgetBridge"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "update", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "takePending", returnType: CAPPluginReturnPromise)
    ]

    private var shared: UserDefaults? { UserDefaults(suiteName: elsenAppGroup) }

    @objc func update(_ call: CAPPluginCall) {
        guard let json = call.getString("json"), let store = shared else {
            call.reject("App Group is not available")
            return
        }
        store.set(json, forKey: "snapshot")
        WidgetCenter.shared.reloadAllTimelines()
        if #available(iOS 17.0, *) { ElsenShortcuts.updateAppShortcutParameters() }   // Siri learns the habit names
        call.resolve()
    }

    /// Ticks made on the widget: [{k: dayKey, id: habitId, done: Bool, at: "HH:mm"}], oldest first.
    /// They are handed over once and then removed.
    @objc func takePending(_ call: CAPPluginCall) {
        guard let store = shared else {
            call.resolve(["items": []])
            return
        }
        let raw = store.string(forKey: "pending") ?? "[]"
        store.removeObject(forKey: "pending")
        let items = (try? JSONSerialization.jsonObject(with: Data(raw.utf8))) as? [[String: Any]] ?? []
        call.resolve(["items": items])
    }
}

/// The app's web view controller; registers the plugins that live in this app (not in npm packages).
class MainViewController: CAPBridgeViewController {
    /// The web files to load: the app's own, or a version downloaded over the air (LiveUpdate.swift).
    override open func instanceDescriptor() -> InstanceDescriptor {
        let d = super.instanceDescriptor()
        if let dir = LiveUpdate.launchDirectory() { d.appLocation = dir }
        return d
    }

    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(WidgetBridgePlugin())
        bridge?.registerPluginInstance(SpeechPlugin())
        bridge?.registerPluginInstance(LiveUpdatePlugin())
        bridge?.registerPluginInstance(HealthPlugin())
    }
}
