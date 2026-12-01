import Foundation
import Capacitor
import HealthKit

/// Apple Health (BUD-93): a habit ticks itself when Health already has it (a 30 min run, 8000 steps…).
/// Read only; nothing leaves the phone. The person gives the permission themselves (iOS asks, with our text).
///  - available() → {available}
///  - request({kinds}) → asks to read those kinds (iOS shows its sheet once; later calls are silent)
///  - read({kind, from, to}) → {value}: minutes (run, workout, mindful, sleep) or steps, between from and to (ms)
/// kinds: "run" (running workouts), "workout" (exercise minutes), "steps", "mindful", "sleep".
/// iOS never says whether reading was refused: a refused kind simply reads 0.
@objc(HealthPlugin)
public class HealthPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "HealthPlugin"
    public let jsName = "Health"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "available", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "request", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "read", returnType: CAPPluginReturnPromise)
    ]
    private let store = HKHealthStore()

    private func type(_ kind: String) -> HKObjectType? {
        switch kind {
        case "run": return HKObjectType.workoutType()
        case "workout": return HKQuantityType(.appleExerciseTime)
        case "steps": return HKQuantityType(.stepCount)
        case "mindful": return HKCategoryType(.mindfulSession)
        case "sleep": return HKCategoryType(.sleepAnalysis)
        default: return nil
        }
    }

    @objc func available(_ call: CAPPluginCall) {
        call.resolve(["available": HKHealthStore.isHealthDataAvailable()])
    }

    @objc func request(_ call: CAPPluginCall) {
        let kinds = (call.getArray("kinds") as? [String]) ?? []
        let read = Set(kinds.compactMap(type))
        guard HKHealthStore.isHealthDataAvailable(), !read.isEmpty else { call.resolve(["ok": false]); return }
        store.requestAuthorization(toShare: nil, read: read) { ok, error in
            if let e = error { print("ElsenHealth request failed: \(e)") }
            call.resolve(["ok": ok])
        }
    }

    @objc func read(_ call: CAPPluginCall) {
        let kind = call.getString("kind") ?? ""
        let from = Date(timeIntervalSince1970: (call.getDouble("from") ?? 0) / 1000)
        let to = Date(timeIntervalSince1970: (call.getDouble("to") ?? Date().timeIntervalSince1970 * 1000) / 1000)
        guard HKHealthStore.isHealthDataAvailable(), type(kind) != nil else { call.resolve(["value": 0]); return }
        let inRange = HKQuery.predicateForSamples(withStart: from, end: to, options: [])
        let done: (Double) -> Void = { v in call.resolve(["value": v]) }

        switch kind {
        case "workout", "steps":
            let qt = kind == "steps" ? HKQuantityType(.stepCount) : HKQuantityType(.appleExerciseTime)
            let unit = kind == "steps" ? HKUnit.count() : HKUnit.minute()
            let q = HKStatisticsQuery(quantityType: qt, quantitySamplePredicate: inRange, options: .cumulativeSum) { _, stats, _ in
                done(stats?.sumQuantity()?.doubleValue(for: unit) ?? 0)
            }
            store.execute(q)
        case "run":
            let p = NSCompoundPredicate(andPredicateWithSubpredicates: [inRange, HKQuery.predicateForWorkouts(with: .running)])
            let q = HKSampleQuery(sampleType: .workoutType(), predicate: p, limit: HKObjectQueryNoLimit, sortDescriptors: nil) { _, samples, _ in
                done((samples ?? []).reduce(0) { $0 + $1.endDate.timeIntervalSince($1.startDate) } / 60)
            }
            store.execute(q)
        default: // mindful, sleep: minutes of the samples (for sleep, only the asleep ones)
            // asleep = every value but "in bed" and "awake" (unspecified, core, deep, REM; works before iOS 16 too)
            let notAsleep: Set<Int> = [HKCategoryValueSleepAnalysis.inBed.rawValue, HKCategoryValueSleepAnalysis.awake.rawValue]
            let q = HKSampleQuery(sampleType: type(kind) as! HKCategoryType, predicate: inRange, limit: HKObjectQueryNoLimit, sortDescriptors: nil) { _, samples, _ in
                let s = (samples as? [HKCategorySample] ?? []).filter { kind != "sleep" || !notAsleep.contains($0.value) }
                done(s.reduce(0) { $0 + $1.endDate.timeIntervalSince($1.startDate) } / 60)
            }
            store.execute(q)
        }
    }
}
