import { ActionIcon } from "@mantine/core";
import { IconWaveSine } from "@tabler/icons-react";
import { forwardRef, useImperativeHandle, useState } from "react";
import { createPortal } from "react-dom";
import useVoiceConversation from "../../hooks/useVoiceConversation";
import VoiceSheet from "./VoiceSheet";
import "../../styles/voice.css";

/**
 * Composer voice button. Opens the full-screen voice conversation (VoiceSheet); the conversation
 * itself lives in useVoiceConversation. Parent-facing API: `reset()` ends any open conversation.
 */
const VoiceOrb = forwardRef(({ onSend, onDraft, disabled, busy }, ref) => {
    const [open, setOpen] = useState(false);
    const voice = useVoiceConversation({ onSend, onDraft });

    const close = () => {
        voice.stop();
        setOpen(false);
    };

    const openSheet = () => {
        setOpen(true);
        void voice.start();
    };

    const onOrb = () => {
        if (voice.phase === "idle") void voice.start();
        else voice.interrupt();
    };

    useImperativeHandle(ref, () => ({ reset: close }));

    return (
        <div className="voice-control">
            <ActionIcon
                type="button"
                variant="transparent"
                className="voice-orb"
                aria-label="Start voice conversation"
                title="Start voice conversation"
                onClick={openSheet}
                disabled={disabled || busy}
            >
                <IconWaveSine size={24} stroke={2} aria-hidden="true" />
            </ActionIcon>
            {open
                ? createPortal(
                    <VoiceSheet
                        phase={voice.phase}
                        caption={voice.caption}
                        notice={voice.notice}
                        levelRef={voice.levelRef}
                        onOrb={onOrb}
                        onClose={close}
                    />,
                    document.body
                )
                : null}
        </div>
    );
});

VoiceOrb.displayName = "VoiceOrb";
export default VoiceOrb;
