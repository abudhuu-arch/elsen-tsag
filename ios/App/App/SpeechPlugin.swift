import Foundation
import Capacitor
import Speech
import AVFoundation

/// The 🎤 button (BUD-81): the phone's own speech recognition (Apple Speech), on the device when the language
/// allows it. No server of ours, no AI: the web app turns the words into a command with simple keywords.
///  - available({locale}) → {available, onDevice}: can this phone recognise the language?
///  - start({locale})     → {text}: listens until a pause (or stop(), or 10 s) and gives the words heard.
///  - stop()              → ends listening; the pending start() then resolves with what was heard so far.
@objc(SpeechPlugin)
public class SpeechPlugin: CAPPlugin, CAPBridgedPlugin, AVSpeechSynthesizerDelegate {
    public let identifier = "SpeechPlugin"
    public let jsName = "Speech"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "available", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "audio", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "say", returnType: CAPPluginReturnPromise)
    ]

    /// Made fresh for every listening, after the session is in record mode (BUD-92): one made earlier keeps a
    /// 0 Hz input format and installTap then aborts the app.
    private var engine: AVAudioEngine?
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var pending: CAPPluginCall?
    private var heard = ""
    private var silence: DispatchWorkItem?

    private func recognizer(_ call: CAPPluginCall) -> SFSpeechRecognizer? {
        SFSpeechRecognizer(locale: Locale(identifier: call.getString("locale") ?? "en-GB"))
    }

    /// Sound and the silent switch: "playback" while saying what the person asked to hear (🔊, the 🎤 answer),
    /// so it plays in silent mode too; "ambient" otherwise, so the praise chime and the sand sound respect the
    /// switch and mix with the person's own music.
    override public func load() {
        Self.setAudio("ambient"); synth.delegate = self
        #if DEBUG
        // Diagnostics from the terminal: ELSEN_SAY_TEST="text" speaks it 2 s after start and logs the sound state.
        if let t = ProcessInfo.processInfo.environment["ELSEN_SAY_TEST"], !t.isEmpty {
            Self.logAudio("start")
            DispatchQueue.main.asyncAfter(deadline: .now() + 2) {
                Self.setAudio("playback")
                let u = AVSpeechUtterance(string: t); u.voice = AVSpeechSynthesisVoice(language: "en-GB")
                Self.logAudio("say-test voice=\(u.voice?.identifier ?? "none")")
                self.current = u
                self.synth.speak(u)
            }
        }
        // ELSEN_JS_TEST="js" runs it in the page 4 s after start (the page's own path: talk() → Speech.say).
        if let js = ProcessInfo.processInfo.environment["ELSEN_JS_TEST"], !js.isEmpty {
            DispatchQueue.main.asyncAfter(deadline: .now() + 4) {
                self.bridge?.webView?.evaluateJavaScript(js) { r, e in print("ElsenAudio js-test result=\(String(describing: r)) error=\(String(describing: e))") }
            }
        }
        #endif
    }

    /// Speaking (BUD-92): the web view's speechSynthesis started before the app could switch to "playback",
    /// so in silent mode it was muted. Here the session is set first, then the words are spoken, then it goes back.
    ///  say({text, lang}) → resolves when spoken (or cut off by a newer say()).
    private let synth = AVSpeechSynthesizer()
    private var sayCall: CAPPluginCall?
    private var current: AVSpeechUtterance?   // the newest utterance; an older one ending changes nothing

    @objc func say(_ call: CAPPluginCall) {
        let text = call.getString("text") ?? "", lang = call.getString("lang") ?? "en-GB"
        DispatchQueue.main.async {
            if let old = self.sayCall { self.sayCall = nil; old.resolve(["done": false]) }
            if self.synth.isSpeaking { self.synth.stopSpeaking(at: .immediate) }
            guard !text.isEmpty, self.pending == nil else { call.resolve(["done": false]); return }
            Self.setAudio("playback")
            let u = AVSpeechUtterance(string: text)
            u.voice = AVSpeechSynthesisVoice(language: lang) ?? AVSpeechSynthesisVoice(language: "en-GB")
            Self.logAudio("say \(lang) voice=\(u.voice?.identifier ?? "none")")
            self.sayCall = call
            self.current = u
            self.synth.speak(u)
        }
    }

    public func speechSynthesizer(_ s: AVSpeechSynthesizer, didFinish u: AVSpeechUtterance) { spoken(u, true) }
    public func speechSynthesizer(_ s: AVSpeechSynthesizer, didCancel u: AVSpeechUtterance) { spoken(u, false) }
    /// isSpeaking is still true when didFinish arrives (BUD-92 log), so the utterance itself is compared.
    private func spoken(_ u: AVSpeechUtterance, _ done: Bool) {
        DispatchQueue.main.async {
            guard u === self.current else { return }        // a newer one is speaking
            self.current = nil
            Self.logAudio("said done=\(done)")
            if self.pending == nil {
                Self.setAudio("ambient")
                try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
            }
            if let c = self.sayCall { self.sayCall = nil; c.resolve(["done": done]) }
        }
    }

    /// One line in the device log: what iOS will do with the sound (category, where it goes, the media volume).
    static func logAudio(_ what: String) {
        let s = AVAudioSession.sharedInstance()
        let route = s.currentRoute.outputs.map { $0.portType.rawValue }.joined(separator: ",")
        print("ElsenAudio \(what) category=\(s.category.rawValue) mode=\(s.mode.rawValue) route=\(route) volume=\(s.outputVolume) otherAudio=\(s.isOtherAudioPlaying)")
    }

    static func setAudio(_ mode: String) {
        let s = AVAudioSession.sharedInstance()
        do {
            if mode == "playback" {
                try s.setCategory(.playback, mode: .spokenAudio, options: [.duckOthers])
                try s.setActive(true)
            } else {
                try s.setCategory(.ambient, mode: .default, options: [])
            }
        } catch {
            print("ElsenAudio setAudio(\(mode)) failed: \(error)")
        }
    }

    @objc func audio(_ call: CAPPluginCall) {
        let mode = call.getString("mode") ?? "ambient"
        DispatchQueue.main.async {
            // never while listening, nor while saying something: a page (re)loading asks for "ambient", and in
            // silent mode that cut the answer off mid-sentence (BUD-92 log); say() goes back to it when done
            if self.pending == nil && self.current == nil { Self.setAudio(mode) }
            call.resolve()
        }
    }

    @objc func available(_ call: CAPPluginCall) {
        let r = recognizer(call)
        call.resolve(["available": r?.isAvailable ?? false, "onDevice": r?.supportsOnDeviceRecognition ?? false])
    }

    @objc func start(_ call: CAPPluginCall) {
        guard let rec = recognizer(call), rec.isAvailable else {
            call.reject("This language is not recognised on this phone", "UNSUPPORTED")
            return
        }
        SFSpeechRecognizer.requestAuthorization { status in
            DispatchQueue.main.async {
                guard status == .authorized else { call.reject("Speech recognition not allowed", "DENIED"); return }
                AVAudioSession.sharedInstance().requestRecordPermission { ok in
                    DispatchQueue.main.async {
                        guard ok else { call.reject("Microphone not allowed", "DENIED"); return }
                        self.begin(rec, call)
                    }
                }
            }
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        request?.endAudio()
        if let e = engine, e.isRunning { e.stop(); e.inputNode.removeTap(onBus: 0) }
        call.resolve()
    }

    private func begin(_ rec: SFSpeechRecognizer, _ call: CAPPluginCall) {
        if let old = pending { pending = nil; old.resolve(["text": heard]) }
        teardown()
        heard = ""
        pending = call
        let session = AVAudioSession.sharedInstance()
        do {
            try session.setCategory(.playAndRecord, mode: .measurement, options: [.duckOthers, .defaultToSpeaker])
            try session.setActive(true, options: .notifyOthersOnDeactivation)
        } catch { finish(); return }
        let req = SFSpeechAudioBufferRecognitionRequest()
        req.shouldReportPartialResults = true
        if rec.supportsOnDeviceRecognition { req.requiresOnDeviceRecognition = true }
        request = req
        let eng = AVAudioEngine()
        engine = eng
        let input = eng.inputNode
        let format = input.outputFormat(forBus: 0)
        Self.logAudio("listen format=\(format.sampleRate)Hz/\(format.channelCount)ch")
        // no usable microphone (in a call, taken by another app…): give back nothing instead of crashing
        guard format.sampleRate > 0, format.channelCount > 0 else { finish(); return }
        input.removeTap(onBus: 0)
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in req.append(buffer) }
        eng.prepare()
        do { try eng.start() } catch { print("ElsenAudio engine start failed: \(error)"); finish(); return }
        task = rec.recognitionTask(with: req) { [weak self] result, error in
            guard let self = self else { return }
            if let r = result {
                self.heard = r.bestTranscription.formattedString
                if r.isFinal { self.finish(); return }
                self.waitForPause()
            }
            if error != nil { self.finish() }
        }
        // never listen for more than 10 seconds
        DispatchQueue.main.asyncAfter(deadline: .now() + 10) { [weak self] in
            if let self = self, self.pending === call { self.request?.endAudio(); self.finish() }
        }
    }

    /// 1.5 s without new words ends the listening (a command is short).
    private func waitForPause() {
        DispatchQueue.main.async {
            self.silence?.cancel()
            let w = DispatchWorkItem { [weak self] in self?.request?.endAudio(); self?.finish() }
            self.silence = w
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.5, execute: w)
        }
    }

    private func finish() {
        DispatchQueue.main.async {
            guard let call = self.pending else { return }
            self.pending = nil
            let text = self.heard
            self.teardown()
            call.resolve(["text": text])
        }
    }

    private func teardown() {
        silence?.cancel(); silence = nil
        if let e = engine { if e.isRunning { e.stop() }; e.inputNode.removeTap(onBus: 0) }
        engine = nil
        request?.endAudio(); request = nil
        task?.cancel(); task = nil
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        Self.setAudio("ambient")   // not left in record mode: the answer would come out of the earpiece
    }
}
