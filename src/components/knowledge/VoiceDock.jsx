import { IconKeyboard, IconMessage, IconMicrophone, IconPlayerPlay, IconRefresh, IconX } from "@tabler/icons-react";
import { useEffect, useRef } from "react";
import SiriOrb from "./SiriOrb";

const STATUS = {
    idle: "Tap to talk",
    listening: "Listening…",
    thinking: "Thinking…",
    speaking: "Wizz is speaking",
};
const ORB_LABEL = {
    idle: "Start listening",
    listening: "Send now",
    thinking: "Wizz is thinking",
    speaking: "Interrupt Wizz",
};
const HINT = {
    idle: "Mic is off — tap the orb to ask something else",
    listening: "Pause when you're done, or tap the orb to send",
    thinking: "",
    speaking: "Tap the orb to interrupt",
};

/**
 * Siri-style voice panel at the bottom of the screen (not full screen): a glowing edge, a reacting orb and the
 * live transcript. The chat stays visible above it and every voice turn lands in the thread. It only renders
 * state from useVoiceConversation; the mic level goes straight into a CSS variable each frame.
 */
const VoiceDock = ({ phase, caption, notice, filler = "", levelRef, canReadMore = false, onReadMore, onShowInChat, micHelp = "", onAllowMic, onReload, onOrb, onClose, onKeyboard }) => {
    const rootRef = useRef(null);

    useEffect(() => {
        let frame = 0;
        const tick = () => {
            rootRef.current?.style.setProperty("--level", (levelRef.current || 0).toFixed(3));
            frame = window.requestAnimationFrame(tick);
        };
        tick();
        return () => window.cancelAnimationFrame(frame);
    }, [levelRef]);

    useEffect(() => {
        const onKey = (event) => {
            if (event.key === "Escape") onClose();
        };
        document.addEventListener("keydown", onKey);
        // Lets the chat keep its last message above the panel.
        document.body.classList.add("voice-open");
        return () => {
            document.removeEventListener("keydown", onKey);
            document.body.classList.remove("voice-open");
        };
    }, [onClose]);

    const status = notice ? "Voice paused" : (phase === "thinking" && filler) || STATUS[phase] || STATUS.idle;

    return (
        <div ref={rootRef} className="voice-dock" data-phase={phase} role="region" aria-label="Voice conversation with Wizz">
            <div className="voice-dock__edge" aria-hidden="true" />
            <div className="voice-dock__panel">
                <div className="voice-dock__text">
                    <p className="voice-dock__status" role="status" aria-live="polite">
                        {status}
                    </p>
                    {caption ? <p className="voice-dock__caption">{caption}</p> : null}
                    {notice ? <p className="voice-dock__notice">{notice}</p> : null}
                </div>
                {/* iPhone took the microphone permission away: ask for it again from a tap. */}
                {micHelp ? (
                    <div className="voice-dock__more">
                        <button type="button" className="voice-dock__chip" onClick={micHelp === "reload" ? onReload : onAllowMic}>
                            {micHelp === "reload" ? <IconRefresh size={14} stroke={2} aria-hidden="true" /> : <IconMicrophone size={14} stroke={2} aria-hidden="true" />}
                            {micHelp === "reload" ? "Reload Wizz" : "Allow microphone"}
                        </button>
                    </div>
                ) : null}
                {/* A long answer was spoken in short: hear all of it, or read it in the chat. */}
                {canReadMore && !notice && phase !== "thinking" ? (
                    <div className="voice-dock__more">
                        <button type="button" className="voice-dock__chip" onClick={onReadMore}>
                            <IconPlayerPlay size={14} stroke={2} aria-hidden="true" />
                            Read full answer
                        </button>
                        <button type="button" className="voice-dock__chip" onClick={onShowInChat}>
                            <IconMessage size={14} stroke={2} aria-hidden="true" />
                            Show in chat
                        </button>
                    </div>
                ) : null}
                <div className="voice-dock__controls">
                    <button type="button" className="voice-dock__side" onClick={onKeyboard} aria-label="Type instead">
                        <IconKeyboard size={20} stroke={1.8} aria-hidden="true" />
                    </button>
                    <button type="button" className="voice-dock__orb" onClick={onOrb} disabled={phase === "thinking"} aria-label={ORB_LABEL[phase] || "Start listening"}>
                        <SiriOrb size={72} phase={phase} />
                    </button>
                    <button type="button" className="voice-dock__side" onClick={onClose} aria-label="End voice conversation">
                        <IconX size={20} stroke={1.9} aria-hidden="true" />
                    </button>
                </div>
                <p className="voice-dock__hint">{notice ? "" : canReadMore && phase === "listening" ? "Say “read more” to hear everything, or ask something else" : HINT[phase] || ""}</p>
            </div>
        </div>
    );
};

export default VoiceDock;
