import { IconMicrophone, IconPlayerStopFilled, IconX } from "@tabler/icons-react";
import { useEffect, useRef } from "react";

const STATUS = {
    listening: "Listening",
    thinking: "Wizz is thinking",
    speaking: "Wizz is speaking",
};
const ORB_LABEL = {
    idle: "Start listening",
    listening: "Send now",
    thinking: "Wizz is thinking",
    speaking: "Interrupt Wizz",
};
const HINT = {
    idle: "Tap the orb to start",
    listening: "Pause when you are done, or tap to send now",
    thinking: "Hang on, this takes a moment",
    speaking: "Tap the orb to interrupt",
};

/**
 * Full-screen voice conversation (Siri-style). It only renders state from useVoiceConversation.
 * The mic level is written straight to a CSS variable each frame, so the orb animates without
 * re-rendering React.
 */
const VoiceSheet = ({ phase, caption, notice, levelRef, onOrb, onClose }) => {
    const sheetRef = useRef(null);

    useEffect(() => {
        let frame = 0;
        const tick = () => {
            sheetRef.current?.style.setProperty("--level", levelRef.current.toFixed(3));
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
        const { overflow } = document.body.style;
        document.body.style.overflow = "hidden";
        return () => {
            document.removeEventListener("keydown", onKey);
            document.body.style.overflow = overflow;
        };
    }, [onClose]);

    const label = STATUS[phase] || (notice ? "Voice is paused" : "Ready when you are");

    return (
        <div
            ref={sheetRef}
            className="voice-sheet"
            data-phase={phase}
            role="dialog"
            aria-modal="true"
            aria-label="Voice conversation with Wizz"
        >
            <div className="voice-sheet__glow" aria-hidden="true" />

            <header className="voice-sheet__top">
                <span className="voice-sheet__brand">Wizz</span>
                <button type="button" className="voice-sheet__close" onClick={onClose} aria-label="End voice conversation">
                    <IconX size={20} stroke={1.9} aria-hidden="true" />
                </button>
            </header>

            <div className="voice-sheet__stage">
                <button
                    type="button"
                    className="voice-core"
                    data-phase={phase}
                    onClick={onOrb}
                    disabled={phase === "thinking"}
                    aria-label={ORB_LABEL[phase] || "Start listening"}
                >
                    <span className="voice-core__ring voice-core__ring--spin" aria-hidden="true" />
                    <span className="voice-core__ring voice-core__ring--level" aria-hidden="true" />
                    <span className="voice-core__body" aria-hidden="true" />
                    <span className="voice-core__icon" aria-hidden="true">
                        {phase === "speaking"
                            ? <IconPlayerStopFilled size={22} />
                            : <IconMicrophone size={30} stroke={1.8} />}
                    </span>
                </button>
            </div>

            <div className="voice-sheet__text">
                <p className="voice-sheet__status" role="status" aria-live="polite">{label}</p>
                {caption ? <p className="voice-sheet__caption">{caption}</p> : null}
                {notice ? <p className="voice-sheet__notice">{notice}</p> : null}
            </div>

            <p className="voice-sheet__hint">{HINT[phase] || ""}</p>
        </div>
    );
};

export default VoiceSheet;
