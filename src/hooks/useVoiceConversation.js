import { useRef, useState } from "react";
import config from "../config";
import { isIphone, isNativeIosApp, isStandalone } from "../pwa/installPrompt";
import { askForMic, holdMic, releaseHeldMic } from "../utils/micHold";
import { hasNativeSpeech, NativeSpeechRecognition } from "../utils/nativeSpeech";
import { voiceFiller } from "../utils/voiceFiller";

/*
 * Voice conversation state machine (browser speech only, no server calls of its own):
 *   idle -> listening -> thinking -> speaking -> listening -> ...
 * Listening uses the Web Speech API. A turn ends after SILENCE_MS of quiet following speech
 * (our own endpointing, so it is quicker than the browser's), then the text goes through the
 * normal chat send. Replies are spoken sentence by sentence, and the mic reopens afterwards,
 * so the conversation feels hands-free.
 */

const SILENCE_MS = 1300; // quiet after speech that ends the turn
const NO_SPEECH_MS = 9000; // nothing said after the mic opens
const MAX_RESTARTS = 3; // silent listening rounds before the session gives up
const RESTART_MS = 300; // lets the browser let go of the mic before the next round opens it
const STOP_WAIT_MS = 1500; // some browsers never report the end after stop(); carry on without it
const IPHONE_FAILED_MS = 1000; // a round this short on iPhone means the mic didn't open properly, not silence
const CUE_FIRST_MS = 900; // "Wait a minute, I'm ..." if the answer takes this long
const CUE_REPEAT_MS = 14000; // one reassurance after that
const IPHONE_SPEAK_DELAY_MS = 250; // lets iPhone switch its audio from the mic back to the speaker
const SPEAK_START_MS = 4000; // an utterance that hasn't started by then was dropped

// The iOS app package has its own recogniser (utils/nativeSpeech.js): Apple blocks the browser one inside apps.
const getRecognition = () =>
    hasNativeSpeech() ? NativeSpeechRecognition : window.SpeechRecognition || window.webkitSpeechRecognition || null;

/*
 * The speech recogniser is the only thing that opens the microphone. It asks for permission itself (once; the browser
 * remembers it), and a second stream of our own would ask again on every turn and can leave the recogniser hearing
 * nothing. So the orb's level comes from speech events. On Android, `continuous` mode also repeats earlier words in
 * later results, so there we listen one phrase at a time.
 * iPhone forgets the permission once the mic is off, so there the mic is held between turns (utils/micHold.js), never
 * while the recogniser is listening.
 */
const isAndroid = () => /Android/i.test(navigator.userAgent || "");

const iphoneMicSteps = () =>
    isNativeIosApp()
        ? "The microphone is off for Wizz. Open iPhone Settings → Wizz and turn on Microphone and Speech Recognition, then try again."
        : isStandalone()
        ? "The microphone is still off. Close Wizz fully, open it again and tap Allow. If no question appears, check iPhone Settings → Safari → Microphone."
        : "The microphone is still off. In Safari, open the page menu → Website Settings → Microphone → Allow, then try again.";

export const voiceSupported = () => Boolean(getRecognition());

/** Reply text as it should be read aloud: no code blocks, links, URLs or markdown marks. */
export const spokenText = (reply) => {
    const text = String(reply.text || "")
        .replace(/```[\s\S]*?```/g, " Code is available in the chat. ")
        .replace(/\[([^\]]+)\]\([^\s)]+\)/g, "$1")
        .replace(/https?:\/\/\S+/g, "")
        .replace(/^[\s]*[#>*-]+\s*/gm, "")
        .replace(/[*_`|~]/g, "")
        .trim();
    return [text, reply.taskAction?.status === "pending" ? "Review and confirm in the chat." : ""]
        .filter(Boolean)
        .join(" ");
};

/** Splits text into sentences; browsers cut off very long single utterances. */
export const toSentences = (text) =>
    (text.match(/[^.!?\n]+[.!?]*/g) || []).map((part) => part.trim()).filter(Boolean);

const wordCount = (s) => (String(s).match(/\S+/g) || []).length;
const REST_IN_CHAT = "The rest is in the chat.";

/**
 * What to say first: the server's short `spoken` version (voice questions), else the same rule applied here —
 * short answers whole, long ones as their first two sentences + "The rest is in the chat."
 */
export const shortSpoken = (reply) => {
    const server = String(reply?.spoken || "").trim();
    if (server) return server;
    const full = spokenText(reply);
    const sentences = toSentences(full);
    if (sentences.length <= 3 && wordCount(full) <= 45) return full;
    return `${sentences.slice(0, 2).join(" ")} ${REST_IN_CHAT}`;
};

/** "read more", "continue", "tell me more", "go on", "read the rest" … — asks to hear the full answer. */
export const isReadMore = (text) =>
    /^(?:(?:please|ok(?:ay)?|yes|yeah)[,\s]+)?(?:read (?:more|on|it(?: all| out)?|the (?:rest|full answer|whole thing|whole answer))|continue|carry on|go on|tell me more|more|keep going|full answer)[.!\s]*$/i.test(
        String(text || "").trim()
    );

// Browsers load the voice list asynchronously; keep a copy so the first reply already gets the
// chosen voice instead of the default one.
let voiceList = [];
const refreshVoices = () => {
    const list = window.speechSynthesis?.getVoices?.() || [];
    if (list.length) voiceList = list;
};
if (window.speechSynthesis?.addEventListener) {
    window.speechSynthesis.addEventListener("voiceschanged", refreshVoices);
}
refreshVoices();

/**
 * Speech output must start from a tap on iOS/Safari. Speaking a silent utterance inside the tap
 * unlocks later replies, which arrive after a network call.
 */
let speechUnlocked = false;
const unlockSpeech = () => {
    if (speechUnlocked) return; // once is enough; repeating it can disturb a mic that is just opening
    const synth = window.speechSynthesis;
    const Utterance = window.SpeechSynthesisUtterance;
    if (!synth || !Utterance) return;
    // Not volume 0: phones can keep that volume for the utterances after it, and Wizz's voice goes silent.
    synth.speak(new Utterance(" "));
    speechUnlocked = true;
};

const pickVoice = () => {
    if (!voiceList.length) refreshVoices();
    const voices = voiceList;
    const base = (navigator.language || "en-US").toLowerCase().split("-")[0];
    const sameLanguage = voices.filter((v) => v.lang?.toLowerCase().startsWith(base));
    const pool = sameLanguage.length ? sameLanguage : voices.filter((v) => v.lang?.toLowerCase().startsWith("en"));
    return (
        pool.find((v) => /natural|neural|online/i.test(v.name))
        || pool.find((v) => /google|samantha|aria|jenny|zira/i.test(v.name))
        || pool[0]
        || null
    );
};

const clearTimers = (s) => {
    for (const key of ["silenceTimer", "noSpeechTimer", "restartTimer", "stopTimer", "cueTimer", "cueAgainTimer", "speakTimer"]) {
        window.clearTimeout(s[key]);
    }
};

const heard = (s) => [s.final, s.interim].filter(Boolean).join(" ").trim();

/** The orb's level: speech events bump it, this loop lets it fade. */
const startMeter = (s, levelRef) => {
    window.cancelAnimationFrame(s.frame);
    const tick = () => {
        if (!s.active) return;
        levelRef.current *= 0.9;
        s.frame = window.requestAnimationFrame(tick);
    };
    tick();
};

/** Drops a recogniser: its late events are ignored and it lets go of the mic. */
const dropRecognition = (s) => {
    const rec = s.recognition;
    s.recognition = null;
    if (!rec) return;
    rec.onstart = null;
    rec.onresult = null;
    rec.onerror = null;
    rec.onend = null;
    rec.onspeechstart = null;
    try {
        rec.abort();
    } catch {
        // Already stopped.
    }
};

export default function useVoiceConversation({ onSend, onDraft }) {
    const [phase, setPhase] = useState("idle");
    const [caption, setCaption] = useState("");
    const [notice, setNotice] = useState("");
    // What Wizz says it is doing while the answer is on its way ("Wait a minute, I'm ...").
    const [filler, setFiller] = useState("");
    // The last reply was spoken in short; its full text can still be read ("read more" or the button).
    const [canReadMore, setCanReadMore] = useState(false);
    // iPhone took the permission away: "allow" offers its popup again, "reload" when the popup alone didn't bring it back.
    const [micHelp, setMicHelp] = useState("");
    const askRef = useRef(0); // changes when the panel closes, so an answered popup can't start a closed conversation
    const reallowedRef = useRef(false); // allowed through the popup, and no mic has opened since
    const levelRef = useRef(0);
    const sessionRef = useRef(null);
    const sendRef = useRef(onSend);
    sendRef.current = onSend;
    const draftRef = useRef(onDraft);
    draftRef.current = onDraft;

    // Every callback below works through sessionRef and the state setters, so the closures
    // captured by the browser's speech callbacks stay valid across renders.
    // `draft`: text heard before a failure, handed to the composer so nothing is lost.
    const finish = (message = "", draft = "") => {
        const s = sessionRef.current;
        sessionRef.current = null;
        if (draft) draftRef.current?.(draft);
        if (s) {
            s.active = false;
            clearTimers(s);
            dropRecognition(s);
            window.cancelAnimationFrame(s.frame);
        }
        window.speechSynthesis?.cancel();
        if (s?.iphone && s.micOpened) void holdMic();
        levelRef.current = 0;
        setPhase("idle");
        setCaption("");
        setNotice(message);
        setMicHelp("");
        setCanReadMore(false);
    };

    const go = (s, next) => {
        s.phase = next;
        setPhase(next);
    };

    /*
     * iPhone: Wizz's voice is silent while any mic capture is live (the held mic, or a recogniser still letting go),
     * so the held mic is let go first and speech starts a moment later. iOS also drops an utterance spoken straight
     * after cancel(), can leave speech paused, and loses the end event of an utterance nothing keeps a reference to:
     * resume(), the short delay and s.utterance cover those, and a watchdog moves on from an utterance that never starts.
     */
    const speak = (s, chunks, done) => {
        const synth = window.speechSynthesis;
        const Utterance = window.SpeechSynthesisUtterance;
        if (!synth || !Utterance || !chunks.length) {
            done?.();
            return;
        }
        s.speechId += 1;
        const id = s.speechId;
        synth.cancel(); // fires onend for the old utterance, which is ignored by the id check
        if (s.iphone) releaseHeldMic();
        const voice = pickVoice();
        const lang = navigator.language || "en-US";
        let index = 0;
        const next = () => {
            window.clearTimeout(s.speakTimer);
            if (s.speechId !== id || sessionRef.current !== s) return;
            if (index >= chunks.length) {
                s.utterance = null;
                done?.();
                return;
            }
            const utterance = new Utterance(chunks[index]);
            index += 1;
            utterance.lang = lang;
            utterance.rate = 1.02;
            utterance.volume = 1;
            if (voice) utterance.voice = voice;
            let ended = false;
            const end = () => {
                if (ended) return;
                ended = true;
                next();
            };
            utterance.onstart = () => window.clearTimeout(s.speakTimer);
            utterance.onend = end;
            utterance.onerror = end;
            s.utterance = utterance;
            if (synth.paused) synth.resume(); // only when paused: calling it otherwise can stall speech on Android
            synth.speak(utterance);
            s.speakTimer = window.setTimeout(() => {
                if (!synth.speaking) end(); // never started: don't leave the orb stuck on "speaking"
            }, SPEAK_START_MS);
        };
        window.clearTimeout(s.speakTimer);
        if (s.iphone) s.speakTimer = window.setTimeout(next, IPHONE_SPEAK_DELAY_MS);
        else next();
    };

    /** Ends this listening round; onend then sends what was heard (or opens the next round). */
    const endRound = (s) => {
        const rec = s.recognition;
        if (!rec) return;
        window.clearTimeout(s.silenceTimer);
        window.clearTimeout(s.noSpeechTimer);
        window.clearTimeout(s.stopTimer);
        const { onend } = rec;
        s.stopTimer = window.setTimeout(() => {
            if (s.recognition === rec) onend?.();
        }, STOP_WAIT_MS);
        try {
            rec.stop();
        } catch {
            // Never started; stopTimer moves on.
        }
    };

    const listen = (s) => {
        if (sessionRef.current !== s) return;
        dropRecognition(s); // never two recognisers at once
        if (s.iphone) releaseHeldMic();
        const Recognition = getRecognition();
        if (!Recognition) {
            finish("Voice isn't supported in this browser. Type your message instead.");
            return;
        }
        const rec = new Recognition();
        s.recognition = rec;
        s.final = "";
        s.interim = "";
        rec.lang = navigator.language || "en-US";
        rec.continuous = !s.android;
        rec.interimResults = true;
        rec.maxAlternatives = 1;
        const current = () => sessionRef.current === s && s.recognition === rec;
        let openedAt = 0;
        rec.onstart = () => {
            // Counted from here, so time spent on the browser's permission question isn't "silence".
            if (!current()) return;
            openedAt = Date.now();
            s.micOpened = true;
            reallowedRef.current = false;
            window.clearTimeout(s.noSpeechTimer);
            s.noSpeechTimer = window.setTimeout(() => endRound(s), NO_SPEECH_MS);
        };
        rec.onspeechstart = () => {
            if (current()) levelRef.current = Math.max(levelRef.current, 0.5);
        };
        rec.onresult = (event) => {
            if (!current()) return;
            // Rebuilt from the whole list each time, so a browser re-sending earlier results can't duplicate words.
            let final = "";
            let interim = "";
            for (let i = 0; i < event.results.length; i += 1) {
                const result = event.results[i];
                if (result.isFinal) final = `${final} ${result[0].transcript}`;
                else interim = `${interim} ${result[0].transcript}`;
            }
            s.final = final.trim();
            s.interim = interim.trim();
            s.restarts = 0;
            levelRef.current = Math.max(levelRef.current, 0.65);
            setCaption(heard(s));
            window.clearTimeout(s.noSpeechTimer);
            window.clearTimeout(s.silenceTimer);
            s.silenceTimer = window.setTimeout(() => endRound(s), SILENCE_MS);
        };
        rec.onerror = (event) => {
            if (!current()) return;
            const draft = heard(s);
            if (isNativeIosApp() && ["not-allowed", "service-not-allowed"].includes(event.error)) {
                // In the app, a popup in the page can't give the mic back: only iPhone Settings can.
                // service-not-allowed here means an app build without the native speech bridge.
                finish(
                    event.error === "not-allowed" || hasNativeSpeech()
                        ? iphoneMicSteps()
                        : "Voice needs the latest version of the Wizz app. Update Wizz, or type your message.",
                    draft
                );
            } else if (s.iphone && event.error === "not-allowed") {
                s.micOpened = false; // permission is gone: nothing to hold
                const again = reallowedRef.current;
                finish(
                    again
                        ? "iPhone still isn't giving Wizz the microphone. Reload Wizz, then tap the orb again."
                        : "iPhone turned the microphone off for Wizz. Tap the button to allow it again.",
                    draft
                );
                setMicHelp(again ? "reload" : "allow");
            } else if (s.iphone && event.error === "service-not-allowed") {
                finish("iPhone's speech service didn't start. Check that Settings → General → Keyboard → Enable Dictation is on, then tap the orb again.", draft);
            } else if (["not-allowed", "service-not-allowed"].includes(event.error)) {
                finish("Microphone access is blocked. Allow it in your browser settings, or type your message.", draft);
            } else if (event.error === "audio-capture") {
                finish("No microphone was found.", draft);
            } else if (event.error === "network") {
                finish("Voice needs its speech service online. Type your message instead.", draft);
            }
            // no-speech and aborted are handled in onend.
        };
        rec.onend = () => {
            if (!current()) return;
            window.clearTimeout(s.stopTimer);
            window.clearTimeout(s.noSpeechTimer);
            const text = heard(s);
            if (text) {
                submit(s, text);
                return;
            }
            // On iPhone a silent round ends and waits for a tap, since reopening the mic can ask for permission again.
            // Only a mic that failed straight away gets one more try.
            const silentOnIphone = s.iphone && (s.restarts >= 1 || (openedAt && Date.now() - openedAt > IPHONE_FAILED_MS));
            if (silentOnIphone || s.restarts >= MAX_RESTARTS) {
                finish("I didn't hear anything. Tap the orb to try again.");
                return;
            }
            s.restarts += 1;
            dropRecognition(s);
            s.restartTimer = window.setTimeout(() => listen(s), RESTART_MS);
        };
        try {
            rec.start();
        } catch {
            finish("Voice couldn't start. Try again or type your message.");
            return;
        }
        go(s, "listening");
        setNotice("");
        setCaption(""); // don't leave Wizz's last words under "Listening…"
    };

    /**
     * Lets go of the microphone but keeps the session, its caption and "read more".
     * `hold: false` when Wizz is about to speak: on iPhone a held mic would silence the voice (speak() lets it go anyway).
     */
    const releaseMic = (s, { hold = true } = {}) => {
        dropRecognition(s);
        for (const key of ["silenceTimer", "noSpeechTimer", "restartTimer", "stopTimer"]) window.clearTimeout(s[key]);
        s.active = false;
        window.cancelAnimationFrame(s.frame);
        levelRef.current = 0;
        if (hold && s.iphone && s.micOpened) void holdMic();
    };

    /** After Wizz has answered: mic stays off until the orb is tapped again. */
    const rest = (s) => {
        if (sessionRef.current !== s) return;
        releaseMic(s);
        go(s, "idle");
    };

    /** Starts listening, straight from the tap: no waiting in between, so a second tap can't open a second mic. */
    const openMic = (s) => {
        s.active = true;
        s.restarts = 0;
        startMeter(s, levelRef);
        listen(s);
    };

    /** Reads the full text of the last shortened reply, then rests (mic off). */
    const readFull = (s) => {
        const full = s.fullText;
        if (!full) return false;
        s.fullText = "";
        setCanReadMore(false);
        go(s, "speaking");
        setCaption(full);
        speak(s, toSentences(full), () => rest(s));
        return true;
    };

    const submit = (s, text) => {
        // The turn is over: release the mic now so it isn't held while Wizz thinks and speaks.
        releaseMic(s, { hold: false });
        s.restarts = 0;
        // "Read more" after a shortened answer reads the rest; nothing is sent to Wizz.
        if (isReadMore(text) && readFull(s)) return;
        s.fullText = "";
        setCanReadMore(false);
        go(s, "thinking");
        setCaption(text);
        const cue = voiceFiller(text, s.lastFiller);
        s.lastFiller = cue.first;
        setFiller(cue.first);
        s.cueTimer = window.setTimeout(() => speak(s, toSentences(cue.first)), CUE_FIRST_MS);
        s.cueAgainTimer = window.setTimeout(() => {
            setFiller(cue.again);
            speak(s, toSentences(cue.again));
        }, CUE_FIRST_MS + CUE_REPEAT_MS);

        const answer = async () => {
            let reply;
            try {
                reply = await sendRef.current(text.slice(0, config.maxMessageLength));
            } catch {
                if (sessionRef.current === s) finish("Couldn't send that. Try again or type your message.");
                return;
            }
            if (sessionRef.current !== s) return;
            clearTimers(s);
            window.speechSynthesis?.cancel(); // cut the thinking cue short
            const spoken = reply ? shortSpoken(reply) : "";
            if (!spoken) {
                finish("");
                return;
            }
            // Keep the full answer when the spoken one is noticeably shorter, for "read more".
            const full = reply ? spokenText(reply) : "";
            const shortened = wordCount(full) > wordCount(spoken) + 12;
            s.fullText = shortened ? full : "";
            setCanReadMore(shortened);
            go(s, "speaking");
            setCaption(spoken);
            speak(s, toSentences(spoken), () => rest(s));
        };
        void answer();
    };

    const start = () => {
        setMicHelp("");
        const current = sessionRef.current;
        if (current) {
            // Resting after an answer (mic off): this tap reopens the mic for the next question.
            if (current.phase !== "idle") return;
            unlockSpeech();
            window.speechSynthesis?.cancel();
            current.speechId += 1;
            setNotice("");
            openMic(current);
            return;
        }
        if (!getRecognition()) {
            setNotice("Voice isn't supported in this browser. Type your message instead.");
            return;
        }
        unlockSpeech(); // must run synchronously inside the tap, before any await
        const s = {
            active: true,
            phase: "idle",
            final: "",
            interim: "",
            restarts: 0,
            speechId: 0,
            lastFiller: "",
            recognition: null,
            frame: 0,
            android: isAndroid(),
            iphone: isIphone(),
            micOpened: false,
        };
        sessionRef.current = s;
        setNotice("");
        setCaption("");
        setPhase("idle");
        openMic(s);
    };

    /** "Allow microphone" button (iPhone): its popup again, then straight back to listening. */
    const allowMic = async () => {
        askRef.current += 1;
        const mine = askRef.current;
        const allowed = await askForMic();
        if (mine !== askRef.current) return;
        if (!allowed) {
            setNotice(iphoneMicSteps());
            return;
        }
        reallowedRef.current = true;
        start();
    };

    const stop = () => {
        askRef.current += 1;
        finish("");
    };

    /** Leaving the chat: stops everything and lets the held mic go. */
    const leave = () => {
        stop();
        releaseHeldMic();
    };

    /** Tap while Wizz speaks: cut in and listen. Tap while listening: send what was said now. */
    const interrupt = () => {
        const s = sessionRef.current;
        if (!s) return;
        if (s.phase === "speaking") {
            s.speechId += 1; // the cancelled utterance's callbacks are ignored by the id check
            window.speechSynthesis?.cancel();
            openMic(s);
        } else if (s.phase === "listening") {
            endRound(s);
        }
    };

    /** Button: hear the full answer of the last shortened reply (stops listening first). */
    const readMore = () => {
        const s = sessionRef.current;
        if (!s || !s.fullText) return;
        releaseMic(s, { hold: false });
        clearTimers(s);
        readFull(s);
    };

    return {
        phase,
        caption,
        notice,
        filler,
        canReadMore,
        levelRef,
        start,
        interrupt,
        readMore,
        micHelp,
        allowMic,
        stop,
        leave,
    };
}
