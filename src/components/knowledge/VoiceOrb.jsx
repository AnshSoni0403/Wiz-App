import { ActionIcon } from "@mantine/core";
import { IconPlayerStopFilled, IconWaveSine } from "@tabler/icons-react";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import config from "../../config";
import "../../styles/voice.css";

const THINKING_DELAY_MS = 2000;
const RECOGNITION_START_TIMEOUT_MS = 8000;
const RECOGNITION_STOP_TIMEOUT_MS = 2500;
const labels = {
    idle: "Start voice conversation",
    starting: "Cancel voice input",
    finishing: "Cancel voice input",
    listening: "Finish speaking",
    thinking: "Stop voice playback",
    speaking: "Stop speaking",
};

const spokenText = (reply) => {
    const text = String(reply.text || "")
        .replace(/```[\s\S]*?```/g, " Code is available in the chat. ")
        .replace(/\[([^\]]+)\]\([^\s)]+\)/g, "$1")
        .replace(/https?:\/\/\S+/g, "")
        .replace(/^[\s]*[#>*-]+\s*/gm, "")
        .replace(/[*_`|~]/g, "")
        .trim();
    return [text, reply.taskAction?.status === "pending" ? "Review and confirm in the chat." : ""]
        .filter(Boolean).join(" ");
};

const VoiceOrb = forwardRef(({ onSend, onDraft, disabled, busy }, ref) => {
    const [phase, setPhase] = useState("idle");
    const [notice, setNotice] = useState("");
    const activeRef = useRef(null);
    const speechRef = useRef(null);

    const stopSpeech = useCallback(() => {
        const speech = speechRef.current;
        if (!speech) return;
        speechRef.current = null;
        speech.onend = null;
        speech.onerror = null;
        window.speechSynthesis.cancel();
    }, []);

    const release = useCallback(() => {
        const session = activeRef.current;
        activeRef.current = null;
        if (session) {
            window.clearTimeout(session.timer);
            const recognition = session.recognition;
            if (recognition) {
                recognition.onstart = recognition.onresult = recognition.onerror = recognition.onend = null;
                recognition.abort();
            }
        }
        stopSpeech();
    }, [stopSpeech]);

    const reset = useCallback(() => {
        release();
        setPhase("idle");
        setNotice("");
    }, [release]);

    useImperativeHandle(ref, () => ({ reset }), [reset]);
    useEffect(() => release, [release]);

    const speak = (text, onFinished) => {
        stopSpeech();
        if (!text || !window.speechSynthesis || !window.SpeechSynthesisUtterance) {
            onFinished?.();
            return;
        }
        const speech = new window.SpeechSynthesisUtterance(text);
        speechRef.current = speech;
        const finish = () => {
            if (speechRef.current !== speech) return;
            speechRef.current = null;
            onFinished?.();
        };
        speech.onend = speech.onerror = finish;
        window.speechSynthesis.speak(speech);
    };

    const submit = async (session, text) => {
        setPhase("thinking");
        setNotice("Wizz is thinking…");
        session.timer = window.setTimeout(() => speak("One moment, Wizz is thinking."), THINKING_DELAY_MS);
        let reply;
        try {
            reply = await onSend(text.slice(0, config.maxMessageLength));
        } catch {
            if (activeRef.current === session) {
                reset();
                setNotice("Couldn’t send the voice message. Try again or type your message.");
            }
            return;
        } finally {
            window.clearTimeout(session.timer);
        }
        if (activeRef.current !== session) return;
        if (!reply) {
            reset();
            return;
        }
        setPhase("speaking");
        setNotice("Wizz is speaking");
        speak(spokenText(reply), reset);
    };

    const activate = () => {
        if (phase === "listening") {
            const session = activeRef.current;
            if (!session?.recognition) return;
            setPhase("finishing");
            setNotice("Finishing transcription…");
            session.timer = window.setTimeout(() => session.finish("Voice input didn’t finish. Try again."), RECOGNITION_STOP_TIMEOUT_MS);
            try {
                session.recognition.stop();
            } catch {
                session.finish();
            }
            return;
        }
        if (phase !== "idle") {
            reset();
            return;
        }
        const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!Recognition) {
            setNotice("Voice input is unavailable in this browser. You can type your message below.");
            return;
        }
        const recognition = new Recognition();
        const session = { recognition, transcript: "", complete: false };
        activeRef.current = session;
        recognition.lang = navigator.language || document.documentElement.lang || "en";
        recognition.interimResults = true;
        recognition.onstart = () => {
            if (activeRef.current !== session) return;
            window.clearTimeout(session.timer);
            setPhase("listening");
            setNotice("Listening…");
        };
        recognition.onresult = (event) => {
            if (activeRef.current !== session) return;
            const results = Array.from(event.results);
            const transcript = results.map((result) => result[0]?.transcript).filter(Boolean).join(" ").trim();
            if (!transcript) return;
            session.transcript = transcript;
            session.complete = results.every((result) => result.isFinal);
            setNotice(transcript);
        };
        session.finish = (error) => {
            if (activeRef.current !== session) return;
            window.clearTimeout(session.timer);
            recognition.onstart = recognition.onresult = recognition.onerror = recognition.onend = null;
            session.recognition = null;
            if (error) recognition.abort();
            if (session.transcript && session.complete && !error) {
                void submit(session, session.transcript);
                return;
            }
            reset();
            if (session.transcript) {
                onDraft(session.transcript.slice(0, config.maxMessageLength));
                setNotice("Check the captured text, then tap Send.");
            } else {
                setNotice(error || "No speech heard. Tap the orb to try again.");
            }
        };
        recognition.onend = () => session.finish();
        recognition.onerror = (event) => {
            if (["not-allowed", "service-not-allowed"].includes(event.error)) {
                session.finish("Voice input is blocked. Check microphone permissions or use keyboard dictation.");
            } else if (event.error === "no-speech") {
                session.finish("No speech heard. Tap the orb to try again.");
            } else if (event.error === "audio-capture") {
                session.finish("No microphone was available. Check your audio input or use keyboard dictation.");
            } else {
                session.finish("Voice recognition couldn’t connect. Try again or use keyboard dictation.");
            }
        };
        setPhase("starting");
        setNotice("Opening microphone…");
        session.timer = window.setTimeout(() => {
            session.finish("Voice recognition didn’t start. Check microphone permissions or use keyboard dictation.");
        }, RECOGNITION_START_TIMEOUT_MS);
        try {
            recognition.start();
        } catch {
            session.finish("Voice input couldn’t start. Try again or use keyboard dictation.");
        }
    };

    return (
        <div className="voice-control">
            {notice ? <p className="voice-control__status" role="status">{notice}</p> : null}
            <ActionIcon
                type="button"
                variant="transparent"
                className="voice-orb"
                data-phase={phase}
                aria-label={labels[phase]}
                title={labels[phase]}
                onClick={activate}
                disabled={phase === "idle" && (disabled || busy)}
            >
                {phase === "speaking" || phase === "thinking"
                    ? <IconPlayerStopFilled size={14} aria-hidden="true" />
                    : <IconWaveSine size={24} stroke={2} aria-hidden="true" />}
            </ActionIcon>
        </div>
    );
});

VoiceOrb.displayName = "VoiceOrb";
export default VoiceOrb;
