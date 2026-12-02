import { ActionIcon, Loader, Text, Textarea, Tooltip } from "@mantine/core";
import { IconArrowUp } from "@tabler/icons-react";
import { forwardRef, useImperativeHandle, useRef, useState } from "react";
import config from "../../config";

/**
 * Message composer in the prompt-kit "PromptInput" style: one rounded container with the text area on top and an
 * actions row underneath (extra controls on the left, send on the right). Enter sends, Shift+Enter adds a line,
 * max 4000 characters (the count only appears near the limit). `voiceControl` is optional (currently unused).
 */
const Composer = forwardRef(({ onSend, disabled = false, busy = false, voiceControl = null, placeholder = "Ask Wizz anything…" }, ref) => {
    const [text, setText] = useState("");
    const areaRef = useRef(null);
    const max = config.maxMessageLength;
    const trimmed = text.trim();
    const canSend = !disabled && !busy && trimmed.length > 0 && text.length <= max;

    useImperativeHandle(ref, () => ({
        focus: () => areaRef.current?.focus(),
        setText: (value) => setText(value),
        setVoiceDraft: (value) => setText((current) => [current.trimEnd(), value].filter(Boolean).join(" ").slice(0, max)),
    }));

    const submit = () => {
        if (!canSend) return;
        onSend(trimmed);
        setText("");
    };

    const onKeyDown = (event) => {
        if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            submit();
        }
    };

    const remaining = max - text.length;

    return (
        <form
            className="composer"
            onSubmit={(e) => {
                e.preventDefault();
                submit();
            }}
        >
            <div className="composer__box" onClick={() => areaRef.current?.focus()}>
                <Textarea
                    ref={areaRef}
                    className="composer__input"
                    variant="unstyled"
                    autosize
                    minRows={1}
                    maxRows={8}
                    value={text}
                    maxLength={max}
                    placeholder={placeholder}
                    aria-label="Message"
                    enterKeyHint="send"
                    disabled={disabled}
                    onChange={(e) => setText(e.currentTarget.value.slice(0, max))}
                    onKeyDown={onKeyDown}
                />
                <div className="composer__actions">
                    <div className="composer__tools" />
                    {/* ChatGPT-style: the voice orb sits where Send is while the box is empty; typing brings Send back. */}
                    {voiceControl && !trimmed && !busy ? (
                        voiceControl
                    ) : (
                    <Tooltip label={busy ? "Wizz is replying" : "Send"} disabled={!canSend && !busy}>
                        <ActionIcon
                            type="submit"
                            variant="filled"
                            color="dark"
                            radius="xl"
                            size={34}
                            disabled={!canSend}
                            aria-label={busy ? "Wizz is replying" : "Send"}
                            className="composer__send"
                            onClick={(e) => e.stopPropagation()}
                        >
                            {busy ? <Loader size={15} color="white" /> : <IconArrowUp size={18} stroke={2.4} />}
                        </ActionIcon>
                    </Tooltip>
                    )}
                </div>
            </div>
            {remaining <= 500 ? (
                <Text size="xs" c={remaining <= 0 ? "red" : "dimmed"} ta="right" className="composer__count" aria-live="polite">
                    {remaining} characters left
                </Text>
            ) : null}
        </form>
    );
});

Composer.displayName = "Composer";

export default Composer;
