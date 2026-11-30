import WidgetKit
import SwiftUI
import AppIntents

// Элсэн цаг widgets. The app writes a snapshot of today into the shared App Group; the widget shows it
// and can tick a habit without opening the app (the tick is queued for the app as "pending").

let elsenAppGroup = "group.mn.elsentsag.app"

struct Habit: Codable, Hashable { let id: String; let name: String }
struct WordSnap: Codable { let w: String; let m: String }

struct Snapshot: Codable {
    var v: Int
    var day: String                    // day key the "done" map belongs to
    var dayStart: String               // "HH:mm": when the person's day begins
    var habits: [Habit]                // every habit that can be ticked (water-linked ones are left out)
    var days: [String: [String]]       // day key → ids due that day (today and the next 6 days)
    var done: [String: String]         // habit id → "HH:mm" for `day`
    var streak: Int                    // whole-day streak as the app counts it
    var l: [String: String]            // labels in the app's language
    var word: WordSnap?                // word of the hour, when the person is learning a language
}

enum Store {
    static var defaults: UserDefaults? { UserDefaults(suiteName: elsenAppGroup) }

    static func load() -> Snapshot? {
        guard let s = defaults?.string(forKey: "snapshot"), let d = s.data(using: .utf8) else { return nil }
        return try? JSONDecoder().decode(Snapshot.self, from: d)
    }

    static func save(_ snap: Snapshot) {
        if let d = try? JSONEncoder().encode(snap), let s = String(data: d, encoding: .utf8) {
            defaults?.set(s, forKey: "snapshot")
        }
    }

    static func startMinutes(_ s: Snapshot) -> Int {
        let p = s.dayStart.split(separator: ":").compactMap { Int($0) }
        return p.count == 2 ? p[0] * 60 + p[1] : 0
    }

    private static let keyFormat: DateFormatter = {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd"
        return f
    }()

    /// The person's day key: before their day start the date still counts as yesterday.
    static func dayKey(_ date: Date, _ startMin: Int) -> String {
        keyFormat.string(from: date.addingTimeInterval(TimeInterval(-startMin * 60)))
    }

    /// Share of the person's day that has passed (0…1).
    static func dayFraction(_ date: Date, _ startMin: Int) -> Double {
        let cal = Calendar.current
        let shifted = date.addingTimeInterval(TimeInterval(-startMin * 60))
        let start = cal.startOfDay(for: shifted).addingTimeInterval(TimeInterval(startMin * 60))
        guard let end = cal.date(byAdding: .day, value: 1, to: start) else { return 0 }
        return min(1, max(0, date.timeIntervalSince(start) / end.timeIntervalSince(start)))
    }

    static func hhmm(_ date: Date) -> String {
        let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX"); f.dateFormat = "HH:mm"
        return f.string(from: date)
    }
}

struct Item: Hashable { let habit: Habit; let done: Bool }

/// What a widget shows at one moment.
struct DayEntry: TimelineEntry {
    let date: Date
    let fraction: Double
    let items: [Item]
    let streak: Int
    let labels: [String: String]
    let hasData: Bool
    var word: WordSnap? = nil

    var doneCount: Int { items.filter { $0.done }.count }

    static func make(_ date: Date) -> DayEntry {
        guard let s = Store.load() else {
            return DayEntry(date: date, fraction: Store.dayFraction(date, 0), items: [], streak: 0, labels: [:], hasData: false)
        }
        let start = Store.startMinutes(s), key = Store.dayKey(date, start)
        let done = key == s.day ? s.done : [:]
        let due = s.days[key] ?? []
        let items = due.compactMap { id in s.habits.first { $0.id == id } }.map { Item(habit: $0, done: done[$0.id] != nil) }
        return DayEntry(date: date, fraction: Store.dayFraction(date, start), items: items, streak: s.streak, labels: s.l, hasData: true, word: s.word)
    }
}

struct Provider: TimelineProvider {
    func placeholder(in context: Context) -> DayEntry {
        DayEntry(date: Date(), fraction: 0.4, items: [Item(habit: Habit(id: "a", name: "Ном унших"), done: true), Item(habit: Habit(id: "b", name: "Алхах"), done: false)],
                 streak: 5, labels: [:], hasData: true)
    }
    func getSnapshot(in context: Context, completion: @escaping (DayEntry) -> Void) {
        completion(context.isPreview && Store.load() == nil ? placeholder(in: context) : DayEntry.make(Date()))
    }
    /// The sand moves: a fresh entry every 15 minutes for the next 6 hours.
    func getTimeline(in context: Context, completion: @escaping (Timeline<DayEntry>) -> Void) {
        let now = Date()
        let entries = (0..<24).map { DayEntry.make(now.addingTimeInterval(Double($0) * 900)) }
        completion(Timeline(entries: entries, policy: .atEnd))
    }
}

/// Tick or untick a habit for today from the widget.
struct ToggleHabitIntent: AppIntent {
    static var title: LocalizedStringResource = "Toggle habit"
    static var isDiscoverable = false

    @Parameter(title: "Habit") var habitID: String

    init() {}
    init(habitID: String) { self.habitID = habitID }

    func perform() async throws -> some IntentResult {
        guard var snap = Store.load() else { return .result() }
        let now = Date(), key = Store.dayKey(now, Store.startMinutes(snap))
        if snap.day != key { snap.day = key; snap.done = [:] }
        let nowDone = snap.done[habitID] == nil
        if nowDone { snap.done[habitID] = Store.hhmm(now) } else { snap.done.removeValue(forKey: habitID) }
        Store.save(snap)
        // queue it for the app, which owns the real history
        let raw = Store.defaults?.string(forKey: "pending") ?? "[]"
        var list = (try? JSONSerialization.jsonObject(with: Data(raw.utf8))) as? [[String: Any]] ?? []
        list.append(["k": key, "id": habitID, "done": nowDone, "at": Store.hhmm(now)])
        if let d = try? JSONSerialization.data(withJSONObject: list), let s = String(data: d, encoding: .utf8) {
            Store.defaults?.set(s, forKey: "pending")
        }
        return .result()
    }
}

// MARK: - Views

let sand = Color(red: 0.886, green: 0.698, blue: 0.427)
let ink = Color(red: 0.96, green: 0.93, blue: 0.87)
let mute = Color(red: 0.62, green: 0.57, blue: 0.5)
let ok = Color(red: 0.49, green: 0.66, blue: 0.47)
let night = Color(red: 0.059, green: 0.051, blue: 0.043)

/// An hourglass whose sand has run down by `fraction` of the day.
struct Hourglass: View {
    let fraction: Double
    var body: some View {
        GeometryReader { g in
            let w = g.size.width, h = g.size.height, r = 1 - fraction
            ZStack {
                Path { p in                                   // sand left in the top bulb
                    let y0 = h / 2 - (h / 2 - 3) * r, half = (w / 2 - 3) * r
                    p.move(to: CGPoint(x: w / 2 - half, y: y0)); p.addLine(to: CGPoint(x: w / 2 + half, y: y0))
                    p.addLine(to: CGPoint(x: w / 2, y: h / 2)); p.closeSubpath()
                }.fill(sand.opacity(0.9))
                Path { p in                                   // the pile in the bottom bulb
                    let hh = (h / 2 - 3) * fraction, half = (w / 2 - 3) * fraction
                    p.move(to: CGPoint(x: w / 2, y: h - 3 - hh)); p.addLine(to: CGPoint(x: w / 2 + half, y: h - 3))
                    p.addLine(to: CGPoint(x: w / 2 - half, y: h - 3)); p.closeSubpath()
                }.fill(sand)
                Path { p in                                   // the glass
                    p.move(to: CGPoint(x: 1, y: 1)); p.addLine(to: CGPoint(x: w - 1, y: 1)); p.addLine(to: CGPoint(x: w / 2 + 1.5, y: h / 2))
                    p.addLine(to: CGPoint(x: w - 1, y: h - 1)); p.addLine(to: CGPoint(x: 1, y: h - 1)); p.addLine(to: CGPoint(x: w / 2 - 1.5, y: h / 2))
                    p.closeSubpath()
                }.stroke(ink.opacity(0.55), lineWidth: 1.5)
            }
        }
        .aspectRatio(0.62, contentMode: .fit)
        .accessibilityHidden(true)
    }
}

struct HabitRow: View {
    let habit: Habit
    let done: Bool
    var body: some View {
        Button(intent: ToggleHabitIntent(habitID: habit.id)) {
            HStack(spacing: 8) {
                ZStack {
                    RoundedRectangle(cornerRadius: 5).strokeBorder(done ? ok : sand, lineWidth: 1.6)
                        .background(RoundedRectangle(cornerRadius: 5).fill(done ? ok : .clear))
                    if done { Image(systemName: "checkmark").font(.system(size: 10, weight: .bold)).foregroundStyle(night) }
                }.frame(width: 18, height: 18)
                Text(habit.name).font(.system(size: 13, weight: .medium)).foregroundStyle(done ? mute : ink)
                    .strikethrough(done, color: mute).lineLimit(1)
                Spacer(minLength: 0)
            }
        }
        .buttonStyle(.plain)
        .accessibilityLabel(habit.name)
        .accessibilityValue(done ? "✓" : "")
    }
}

struct DayView: View {
    @Environment(\.widgetFamily) var family
    let entry: DayEntry

    var summary: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text("\(Int((entry.fraction * 100).rounded()))%").font(.system(size: 22, weight: .semibold, design: .serif)).foregroundStyle(ink)
            if !entry.items.isEmpty {
                Text("\(entry.doneCount)/\(entry.items.count)").font(.system(size: 13, weight: .medium)).foregroundStyle(sand)
            }
            if entry.streak > 0 { Text("🔥 \(entry.streak)").font(.system(size: 12)).foregroundStyle(mute) }
        }
    }

    var body: some View {
        Group {
            switch family {
            case .systemSmall:
                HStack(spacing: 10) { Hourglass(fraction: entry.fraction).frame(maxHeight: 96); summary }
            default:
                let limit = family == .systemLarge ? 9 : 4
                HStack(alignment: .top, spacing: 14) {
                    VStack(alignment: .leading, spacing: 8) { Hourglass(fraction: entry.fraction).frame(height: family == .systemLarge ? 120 : 72); summary }
                    VStack(alignment: .leading, spacing: family == .systemLarge ? 9 : 6) {
                        Text(entry.labels["habits"] ?? "Элсэн цаг").font(.system(size: 12, weight: .semibold)).foregroundStyle(sand)
                        if !entry.hasData || entry.items.isEmpty {
                            Text(entry.labels[entry.hasData ? "empty" : "open"] ?? "Open Sand Clock to add habits")
                                .font(.system(size: 12)).foregroundStyle(mute)
                        } else {
                            ForEach(Array(entry.items.prefix(limit)), id: \.self) { HabitRow(habit: $0.habit, done: $0.done) }
                            if entry.items.count > limit { Text("+\(entry.items.count - limit)").font(.system(size: 11)).foregroundStyle(mute) }
                            if entry.doneCount == entry.items.count { Text(entry.labels["allDone"] ?? "✓").font(.system(size: 11)).foregroundStyle(ok) }
                        }
                        if let w = entry.word, family == .systemLarge {
                            Text("🗣 \(w.w) — \(w.m)").font(.system(size: 12)).foregroundStyle(sand).lineLimit(1)
                        }
                        Spacer(minLength: 0)
                    }
                }
            }
        }
        .containerBackground(night, for: .widget)
    }
}

/// Lock Screen: the streak.
struct StreakView: View {
    @Environment(\.widgetFamily) var family
    let entry: DayEntry
    var body: some View {
        switch family {
        case .accessoryCircular:
            ZStack {
                AccessoryWidgetBackground()
                VStack(spacing: 0) { Text("🔥").font(.system(size: 14)); Text("\(entry.streak)").font(.system(size: 18, weight: .bold)) }
            }
            .containerBackground(.clear, for: .widget)
        case .accessoryInline:
            Text("🔥 \(entry.streak) · \(entry.doneCount)/\(entry.items.count)").containerBackground(.clear, for: .widget)
        default:
            VStack(alignment: .leading, spacing: 1) {
                Text("🔥 \(entry.streak)").font(.system(size: 17, weight: .bold))
                Text(entry.labels["streak"] ?? "").font(.system(size: 12)).lineLimit(1)
                if !entry.items.isEmpty { Text("\(entry.doneCount)/\(entry.items.count)").font(.system(size: 12)) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .containerBackground(.clear, for: .widget)
        }
    }
}

struct DayWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "ElsenDay", provider: Provider()) { DayView(entry: $0) }
            .configurationDisplayName(Store.load()?.l["title"] ?? "Sand Clock")
            .description(Store.load()?.l["desc"] ?? "The day's hourglass and today's habits.")
            .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    }
}

struct StreakWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "ElsenStreak", provider: Provider()) { StreakView(entry: $0) }
            .configurationDisplayName(Store.load()?.l["streakTitle"] ?? "Streak")
            .description(Store.load()?.l["streakDesc"] ?? "Days in a row with everything done.")
            .supportedFamilies([.accessoryCircular, .accessoryRectangular, .accessoryInline])
    }
}

@main
struct ElsenWidgets: WidgetBundle {
    var body: some Widget {
        DayWidget()
        StreakWidget()
    }
}
