import { Tooltip, UnstyledButton } from "@mantine/core";
import { forwardRef, useCallback, useImperativeHandle, useRef, useState } from "react";
import { createPortal } from "react-dom";
import useVoiceConversation, { voiceSupported } from "../../hooks/useVoiceConversation";
import SiriOrb from "./SiriOrb";
import VoiceDock from "./VoiceDock";
import "../../styles/voice.css";

/**
 * Composer voice button: a small animated Siri-style orb. Tapping it opens the compact voice panel at the bottom
 * of the screen (VoiceDock) and starts listening; the conversation itself lives in useVoiceConversation.
 * Parent-facing API: `reset()` ends any open conversation. Hidden where the browser has no speech recognition.
 */
const VoiceOrb = forwardRef(({ onSend, onDraft, onKeyboard, disabled, busy }, ref) => {
    const [open, setOpen] = useState(false);
    const voice = useVoiceConversation({ onSend, onDraft });
    // The hook returns a fresh object each render; read it through a ref so `close` stays stable.
    const voiceRef = useRef(voice);
    voiceRef.current = voice;

    const close = useCallback(() => {
        voiceRef.current.stop();
        setOpen(false);
    }, []);

    const openDock = (event) => {
        // Don't let the tap reach the composer box, which would focus the text box (and pop the phone keyboard).
        event?.stopPropagation();
        setOpen(true);
        void voice.start();
    };

    const onOrb = () => {
        if (voice.phase === "idle") void voice.start();
        else voice.interrupt();
    };

    useImperativeHandle(ref, () => ({ reset: close }), [close]);

    if (!voiceSupported()) return null;

    return (
        <>
            <Tooltip label="Talk to Wizz" withArrow>
                <UnstyledButton type="button" className="voice-launch" aria-label="Talk to Wizz" onClick={openDock} disabled={disabled || busy}>
                    <SiriOrb size={34} phase="idle" />
                </UnstyledButton>
            </Tooltip>
            {open
                ? createPortal(
                      <VoiceDock
                          phase={voice.phase}
                          caption={voice.caption}
                          notice={voice.notice}
                          filler={voice.filler}
                          levelRef={voice.levelRef}
                          canReadMore={voice.canReadMore}
                          onReadMore={() => voiceRef.current.readMore()}
                          onShowInChat={close}
                          onOrb={onOrb}
                          onClose={close}
                          onKeyboard={() => {
                              close();
                              onKeyboard?.();
                          }}
                      />,
                      document.body
                  )
                : null}
        </>
    );
});

VoiceOrb.displayName = "VoiceOrb";
export default VoiceOrb;
