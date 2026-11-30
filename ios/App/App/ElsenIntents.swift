import Foundation
import AppIntents
import WidgetKit

// Siri, Shortcuts and the Action button (BUD-82): "Hey Siri, log Run in Elsen Tsag", "start Read timer",
// "what's left today". They work while the app is closed, through the same App Group as the widget:
//  - the app writes today's snapshot (habits, what is done, its labels in the app's language);
//  - a tick made here is queued as "pending", exactly like a widget tick; the app adds it to the history on opening;
//  - a timer needs the app's page, so that intent opens the app and leaves {action: "timer"} in the queue.
// Siri itself only speaks its own languages (not Mongolian or Czech); Shortcuts and the Action button work for all.

@available(iOS 17.0, *)
enum ShortcutStore {
    static var defaults: UserDefaults? { UserDefaults(suiteName: elsenAppGroup) }

    /// The snapshot as plain JSON, so fields this file does not know (the word of the hour…) are kept on save.
    static func load() -> [String: Any]? {
        guard let s = defaults?.string(forKey: "snapshot"),
              let o = try? JSONSerialization.jsonObject(with: Data(s.utf8)) as? [String: Any] else { return nil }
        return o
    }

    static func save(_ snap: [String: Any]) {
        if let d = try? JSONSerialization.data(withJSONObject: snap), let s = String(data: d, encoding: .utf8) {
            defaults?.set(s, forKey: "snapshot")
        }
        WidgetCenter.shared.reloadAllTimelines()
    }

    static func habits() -> [HabitEntity] {
        guard let list = load()?["habits"] as? [[String: Any]] else { return [] }
        return list.compactMap { h in
            guard let id = h["id"] as? String, let name = h["name"] as? String else { return nil }
            return HabitEntity(id: id, name: name, minutes: h["min"] as? Int ?? 0)
        }
    }

    static func label(_ key: String, _ fallback: String, _ vars: [String: String] = [:]) -> String {
        var s = ((load()?["l"] as? [String: String])?[key]).flatMap { $0.isEmpty ? nil : $0 } ?? fallback
        for (k, v) in vars { s = s.replacingOccurrences(of: "{\(k)}", with: v) }
        return s
    }

    private static let keyFormat: DateFormatter = {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd"
        return f
    }()
    private static let hm: DateFormatter = {
        let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX"); f.dateFormat = "HH:mm"; return f
    }()

    /// The person's day key: before their day start the date still counts as yesterday.
    static func today(_ snap: [String: Any]) -> String {
        let p = ((snap["dayStart"] as? String) ?? "00:00").split(separator: ":").compactMap { Int($0) }
        let start = p.count == 2 ? p[0] * 60 + p[1] : 0
        return keyFormat.string(from: Date().addingTimeInterval(TimeInterval(-start * 60)))
    }

    static func queue(_ item: [String: Any]) {
        let raw = defaults?.string(forKey: "pending") ?? "[]"
        var list = (try? JSONSerialization.jsonObject(with: Data(raw.utf8))) as? [[String: Any]] ?? []
        list.append(item)
        if let d = try? JSONSerialization.data(withJSONObject: list), let s = String(data: d, encoding: .utf8) {
            defaults?.set(s, forKey: "pending")
        }
    }

    /// Marks a habit done today. false: it was already done.
    static func log(_ id: String) -> Bool {
        guard var snap = load() else { return false }
        let key = today(snap), now = hm.string(from: Date())
        var done = (snap["day"] as? String) == key ? (snap["done"] as? [String: String] ?? [:]) : [:]
        if done[id] != nil { return false }
        done[id] = now
        snap["day"] = key; snap["done"] = done
        save(snap)
        queue(["k": key, "id": id, "done": true, "at": now])
        return true
    }

    /// "3 of 5 done. Left: …" in the app's language.
    static func status() -> String {
        guard let snap = load() else { return "Open Элсэн цаг once first." }
        let key = today(snap)
        let due = (snap["days"] as? [String: [String]])?[key] ?? []
        let done = (snap["day"] as? String) == key ? (snap["done"] as? [String: String] ?? [:]) : [:]
        let names = Dictionary(uniqueKeysWithValues: habits().map { ($0.id, $0.name) })
        let left = due.filter { done[$0] == nil }.compactMap { names[$0] }
        if due.isEmpty { return label("sNone", "Nothing is due today.") }
        if left.isEmpty { return label("sAll", "All done today: {n}.", ["n": "\(due.count)"]) }
        return label("sStatus", "Today: {a} of {b} done. Left: {list}.",
                     ["a": "\(due.count - left.count)", "b": "\(due.count)", "list": left.prefix(4).joined(separator: ", ")])
    }
}

@available(iOS 17.0, *)
struct HabitEntity: AppEntity {
    static var typeDisplayRepresentation: TypeDisplayRepresentation = "Habit"
    static var defaultQuery = HabitQuery()
    let id: String
    let name: String
    let minutes: Int
    var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }
}

@available(iOS 17.0, *)
struct HabitQuery: EntityStringQuery {
    func entities(for identifiers: [String]) async throws -> [HabitEntity] {
        ShortcutStore.habits().filter { identifiers.contains($0.id) }
    }
    func suggestedEntities() async throws -> [HabitEntity] { ShortcutStore.habits() }
    func entities(matching string: String) async throws -> [HabitEntity] {
        ShortcutStore.habits().filter { $0.name.localizedCaseInsensitiveContains(string) }
    }
}

@available(iOS 17.0, *)
struct LogHabitIntent: AppIntent {
    static var title: LocalizedStringResource = "Log a habit"
    static var description = IntentDescription("Marks a habit as done today, without opening the app.")
    @Parameter(title: "Habit") var habit: HabitEntity
    static var parameterSummary: some ParameterSummary { Summary("Log \(\.$habit)") }

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let fresh = ShortcutStore.log(habit.id)
        let text = fresh ? ShortcutStore.label("sLogged", "✓ {name}", ["name": habit.name])
                         : ShortcutStore.label("sAlready", "“{name}” is already done ✓", ["name": habit.name])
        return .result(dialog: "\(text)")
    }
}

@available(iOS 17.0, *)
struct StartTimerIntent: AppIntent {
    static var title: LocalizedStringResource = "Start a habit timer"
    static var description = IntentDescription("Opens the app and starts the habit's timer.")
    static var openAppWhenRun = true
    @Parameter(title: "Habit") var habit: HabitEntity
    static var parameterSummary: some ParameterSummary { Summary("Start the \(\.$habit) timer") }

    func perform() async throws -> some IntentResult {
        if let snap = ShortcutStore.load() {
            ShortcutStore.queue(["k": ShortcutStore.today(snap), "id": habit.id, "action": "timer"])
        }
        return .result()
    }
}

@available(iOS 17.0, *)
struct TodayStatusIntent: AppIntent {
    static var title: LocalizedStringResource = "What's left today"
    static var description = IntentDescription("Tells how many habits are done today and which are left.")
    func perform() async throws -> some IntentResult & ProvidesDialog {
        .result(dialog: "\(ShortcutStore.status())")
    }
}

/// The phrases Siri knows without any setup. "Elsen Tsag" and "Sand Clock" are the app's spoken names
/// (INAlternativeAppNames in Info.plist), since Siri cannot say "Элсэн цаг".
@available(iOS 17.0, *)
struct ElsenShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: LogHabitIntent(), phrases: [
            "Log \(\.$habit) in \(.applicationName)",
            "Mark \(\.$habit) done in \(.applicationName)",
            "Log a habit in \(.applicationName)"
        ], shortTitle: "Log habit", systemImageName: "checkmark.circle")
        AppShortcut(intent: StartTimerIntent(), phrases: [
            "Start \(\.$habit) timer in \(.applicationName)",
            "Start a timer in \(.applicationName)"
        ], shortTitle: "Start timer", systemImageName: "timer")
        AppShortcut(intent: TodayStatusIntent(), phrases: [
            "What's left today in \(.applicationName)",
            "How many habits are done in \(.applicationName)"
        ], shortTitle: "Today", systemImageName: "hourglass")
    }
}
