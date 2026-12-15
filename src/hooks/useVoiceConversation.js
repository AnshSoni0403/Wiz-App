import { useRef, useState } from "react";
import config from "../config";
import { isIos } from "../pwa/installPrompt";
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
const CUE_FIRST_MS = 900; // "Wait a minute, I'm ..." if the answer takes this long
const CUE_REPEAT_MS = 14000; // one reassurance after that

const getRecognition = () => window.SpeechRecognition || window.webkitSpeechRecognition || null;

/*
 * The speech recogniser is the only thing that opens the microphone. It asks for permission itself (once; the browser
 * remembers it), and a second stream of our own would ask again on every turn and can leave the recogniser hearing
 * nothing. So the orb's level comes from speech events. On Android, `continuous` mode also repeats earlier words in
 * later results, so there we listen one phrase at a time.
 */
const isAndroid = () => /Android/i.test(navigator.userAgent || "");

export const voiceSupported = () => Boolean(getRecognition());

export const createRecognition = () => new (getRecognition())();

/** What to tell the user for a speech error; "" when it is only silence. The code is shown so a report says which one. */
export const voiceErrorMessage = (code) => {
    switch (code) {
        case "not-allowed":
            return "Microphone permission was refused. Allow it in your browser settings, or type your message. (not-allowed)";
        case "service-not-allowed":
            return isIos()
                ? "iPhone's speech service didn't start. Check that Dictation is on in Settings → General → Keyboard, then tap again. (service-not-allowed)"
                : "The browser's speech service didn't start. Try again or type your message. (service-not-allowed)";
        case "audio-capture":
            return "The microphone couldn't be opened. Close other apps using it and try again. (audio-capture)";
        case "network":
            return "Voice needs its speech service online. Type your message instead. (network)";
        default:
            return "";
    }
};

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
    for (const key of ["silenceTimer", "noSpeechTimer", "restartTimer", "stopTimer", "cueTimer", "cueAgainTimer"]) {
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
        levelRef.current = 0;
        setPhase("idle");
        setCaption("");
        setNotice(message);
        setCanReadMore(false);
    };

    const go = (s, next) => {
        s.phase = next;
        setPhase(next);
    };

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
        const voice = pickVoice();
        const lang = navigator.language || "en-US";
        let index = 0;
        const next = () => {
            if (s.speechId !== id || sessionRef.current !== s) return;
            if (index >= chunks.length) {
                done?.();
                return;
            }
            const utterance = new Utterance(chunks[index]);
            index += 1;
            utterance.lang = lang;
            utterance.rate = 1.02;
            if (voice) utterance.voice = voice;
            utterance.onend = next;
            utterance.onerror = next;
            synth.speak(utterance);
        };
        next();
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
        rec.onstart = () => {
            // Counted from here, so time spent on the browser's permission question isn't "silence".
            if (!current()) return;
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
            const message = voiceErrorMessage(event.error);
            if (message) finish(message, heard(s));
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
            // iPhone may refuse a mic that opens without a tap, so there a silent round ends and waits for one.
            if (s.ios || s.restarts >= MAX_RESTARTS) {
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

    /** Lets go of the microphone but keeps the session, its caption and "read more". */
    const releaseMic = (s) => {
        dropRecognition(s);
        for (const key of ["silenceTimer", "noSpeechTimer", "restartTimer", "stopTimer"]) window.clearTimeout(s[key]);
        s.active = false;
        window.cancelAnimationFrame(s.frame);
        levelRef.current = 0;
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
        releaseMic(s);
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
            ios: isIos(),
        };
        sessionRef.current = s;
        setNotice("");
        setCaption("");
        setPhase("idle");
        openMic(s);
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
        releaseMic(s);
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
        stop: () => finish(""),
    };
}
