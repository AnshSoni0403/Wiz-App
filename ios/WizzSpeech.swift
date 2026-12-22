// WizzSpeech.swift: speech-to-text for the Wizz iOS app (PWABuilder WKWebView wrapper).
//
// Apple doesn't let the browser speech engine (webkitSpeechRecognition) run inside an app's web view: it always fails
// with "service-not-allowed". This file gives the page Apple's own recogniser instead, through a "wizzSpeech" message
// handler. The page side is src/utils/nativeSpeech.js in marwizvision-v2-wizz.
//
// Setup in Xcode:
//   1. Add this file to the app target.
//   2. Right after the web view is created (PWABuilder's ViewController.viewDidLoad, after
//      `PWAShell.webView = createWebView(...)`), add:   WizzSpeech.shared.attach(to: PWAShell.webView)
//   3. Info.plist must have both keys (iOS closes the app without them):
//        NSMicrophoneUsageDescription        "Wizz listens when you tap the voice orb."
//        NSSpeechRecognitionUsageDescription "Wizz turns what you say into a message."
//
// Page -> app: { cmd: "start" | "stop" | "abort", id, lang, interim }
// App -> page: window.__wizzSpeechEvent({ id, type: "start" | "speechstart" | "result" | "error" | "end", ... })

import AVFoundation
import Speech
import WebKit

final class WizzSpeech: NSObject, WKScriptMessageHandler {
    static let shared = WizzSpeech()

    private weak var webView: WKWebView?
    private let engine = AVAudioEngine()
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var recognizer: SFSpeechRecognizer?
    private var currentId: Int?
    private var heardSpeech = false

    func attach(to webView: WKWebView) {
        self.webView = webView
        let controller = webView.configuration.userContentController
        controller.removeScriptMessageHandler(forName: "wizzSpeech")
        controller.add(self, name: "wizzSpeech")
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let cmd = body["cmd"] as? String else { return }
        let id = (body["id"] as? NSNumber)?.intValue ?? 0
        switch cmd {
        case "start":
            start(id: id, lang: body["lang"] as? String ?? "en-US", interim: body["interim"] as? Bool ?? true)
        case "stop":
            // Stop listening; the recogniser then sends its final result and the round ends.
            guard id == currentId else { return }
            stopAudio()
            request?.endAudio()
        case "abort":
            if id == currentId { finish(error: nil) }
        default:
            break
        }
    }

    // MARK: - Listening

    private func start(id: Int, lang: String, interim: Bool) {
        finish(error: nil) // never two rounds at once
        currentId = id
        heardSpeech = false
        SFSpeechRecognizer.requestAuthorization { status in
            DispatchQueue.main.async {
                guard self.currentId == id else { return }
                guard status == .authorized else { self.finish(error: "not-allowed"); return }
                AVAudioSession.sharedInstance().requestRecordPermission { granted in
                    DispatchQueue.main.async {
                        guard self.currentId == id else { return }
                        guard granted else { self.finish(error: "not-allowed"); return }
                        self.begin(id: id, lang: lang, interim: interim)
                    }
                }
            }
        }
    }

    private func begin(id: Int, lang: String, interim: Bool) {
        guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: lang)) ?? SFSpeechRecognizer(),
              recognizer.isAvailable else {
            finish(error: "network")
            return
        }
        self.recognizer = recognizer

        do {
            // playAndRecord + defaultToSpeaker: Wizz's spoken reply plays on the loudspeaker, not the earpiece.
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .allowBluetooth])
            try session.setActive(true, options: .notifyOthersOnDeactivation)
        } catch {
            finish(error: "audio-capture")
            return
        }

        let request = SFSpeechAudioBufferRecognitionRequest()
        request.shouldReportPartialResults = interim
        self.request = request

        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else {
            finish(error: "audio-capture")
            return
        }
        input.removeTap(onBus: 0)
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in
            request.append(buffer)
        }
        engine.prepare()
        do {
            try engine.start()
        } catch {
            finish(error: "audio-capture")
            return
        }

        task = recognizer.recognitionTask(with: request) { [weak self] result, error in
            DispatchQueue.main.async {
                guard let self = self, self.currentId == id else { return }
                if let result = result {
                    let text = result.bestTranscription.formattedString
                    if !text.isEmpty {
                        if !self.heardSpeech {
                            self.heardSpeech = true
                            self.send(id, ["type": "speechstart"])
                        }
                        self.send(id, ["type": "result", "text": text, "isFinal": result.isFinal])
                    }
                    if result.isFinal {
                        self.finish(error: nil)
                        return
                    }
                }
                // Ending with nothing heard is a silent round, which the page handles like a browser "no-speech".
                if error != nil { self.finish(error: self.heardSpeech ? nil : "no-speech") }
            }
        }
        send(id, ["type": "start"])
    }

    /// Ends the current round: mic off, recogniser dropped, then "end" (after "error" if there is one) to the page.
    private func finish(error: String?) {
        guard let id = currentId else { return }
        currentId = nil
        stopAudio()
        task?.cancel()
        task = nil
        request = nil
        recognizer = nil
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        if let error = error { send(id, ["type": "error", "error": error]) }
        send(id, ["type": "end"])
    }

    private func stopAudio() {
        if engine.isRunning { engine.stop() }
        engine.inputNode.removeTap(onBus: 0)
    }

    private func send(_ id: Int, _ event: [String: Any]) {
        var payload = event
        payload["id"] = id
        guard let data = try? JSONSerialization.data(withJSONObject: payload),
              let json = String(data: data, encoding: .utf8) else { return }
        webView?.evaluateJavaScript("window.__wizzSpeechEvent && window.__wizzSpeechEvent(\(json))", completionHandler: nil)
    }
}
