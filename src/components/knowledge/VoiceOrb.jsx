import { ActionIcon } from "@mantine/core";
import { IconPlayerStopFilled, IconWaveSine } from "@tabler/icons-react";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import config from "../../config";
import "../../styles/voice.css";

const THINKING_DELAY_MS = 2000;
const labels = {
    idle: "Start voice conversation",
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

const VoiceOrb = forwardRef(({ onSend, disabled, busy }, ref) => {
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
                recognition.onresult = recognition.onerror = recognition.onend = null;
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
            activeRef.current?.recognition?.stop();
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
        const session = { recognition, transcript: "", error: "" };
        activeRef.current = session;
        recognition.lang = document.documentElement.lang || navigator.language;
        recognition.interimResults = true;
        recognition.onresult = (event) => {
            if (activeRef.current !== session) return;
            const results = Array.from(event.results);
            session.transcript = results.filter((result) => result.isFinal)
                .map((result) => result[0].transcript).join(" ").trim();
            setNotice(results.map((result) => result[0].transcript).join(" ").trim() || "Listening…");
        };
        recognition.onerror = (event) => {
            session.error = ["not-allowed", "service-not-allowed"].includes(event.error)
                ? "Voice input is blocked. Check microphone permissions or type your message."
                : event.error === "no-speech"
                    ? "No speech heard. Tap the orb to try again."
                    : "Voice input couldn’t connect. Try again or type your message.";
        };
        recognition.onend = () => {
            if (activeRef.current !== session) return;
            session.recognition = null;
            if (session.transcript && !session.error) {
                void submit(session, session.transcript);
            } else {
                reset();
                setNotice(session.error || "No speech heard. Tap the orb to try again.");
            }
        };
        try {
            recognition.start();
            setPhase("listening");
            setNotice("Listening…");
        } catch {
            reset();
            setNotice("Voice input couldn’t start. Try again or type your message.");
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
