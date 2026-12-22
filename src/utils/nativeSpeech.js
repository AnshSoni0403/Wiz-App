/*
 * iOS app package only. Apple doesn't let the browser speech engine run inside an app's web view (it always fails with
 * "service-not-allowed"), so the app ships its own: ios/WizzSpeech.swift, Apple's speech recogniser behind a
 * "wizzSpeech" message handler. This class looks like the browser's SpeechRecognition (the parts
 * useVoiceConversation uses), so the voice flow works the same on both.
 *
 * Page -> app: { cmd: "start" | "stop" | "abort", id, lang, interim }
 * App -> page: window.__wizzSpeechEvent({ id, type: "start" | "speechstart" | "result" | "error" | "end", text, isFinal, error })
 * Each start gets a new id, so late events of an earlier round can't reach the current one.
 */

const handler = () => window.webkit?.messageHandlers?.wizzSpeech || null;

/** True inside an app build that has the native speech bridge. */
export const hasNativeSpeech = () => Boolean(handler());

let nextId = 0;
const live = new Map();

window.__wizzSpeechEvent = (event) => {
    live.get(event?.id)?.receive(event);
};

export class NativeSpeechRecognition {
    constructor() {
        this.lang = "en-US";
        this.continuous = false;
        this.interimResults = false;
        this.maxAlternatives = 1;
        this.onstart = null;
        this.onspeechstart = null;
        this.onresult = null;
        this.onerror = null;
        this.onend = null;
        this.id = 0;
    }

    start() {
        const bridge = handler();
        if (!bridge || this.id) throw new Error("Speech can't start.");
        nextId += 1;
        this.id = nextId;
        live.set(this.id, this);
        bridge.postMessage({ cmd: "start", id: this.id, lang: this.lang, interim: Boolean(this.interimResults) });
    }

    stop() {
        if (live.has(this.id)) handler()?.postMessage({ cmd: "stop", id: this.id });
    }

    abort() {
        if (!live.has(this.id)) return;
        handler()?.postMessage({ cmd: "abort", id: this.id });
        live.delete(this.id);
    }

    receive(event) {
        switch (event.type) {
            case "start":
                this.onstart?.();
                break;
            case "speechstart":
                this.onspeechstart?.();
                break;
            case "result": {
                // The app sends everything heard so far as one result, like a browser result list of length 1.
                const result = Object.assign([{ transcript: String(event.text || ""), confidence: 1 }], {
                    isFinal: Boolean(event.isFinal),
                });
                this.onresult?.({ results: [result], resultIndex: 0 });
                break;
            }
            case "error":
                this.onerror?.({ error: event.error });
                break;
            case "end":
                live.delete(this.id);
                this.onend?.();
                break;
            default:
                break;
        }
    }
}
