import { Button, Text } from "@mantine/core";
import { useEffect, useRef, useState } from "react";
import SettingsRow from "./SettingsRow";
import { createRecognition, voiceErrorMessage, voiceSupported } from "../../hooks/useVoiceConversation";
import { isIos, isStandalone } from "../../pwa/installPrompt";

const TEST_MS = 8000;

const IOS_STEPS = isStandalone()
    ? "To allow it: iPhone Settings → Safari (under Apps on newer iPhones) → Microphone → Allow."
    : "To allow it: Safari's page menu → Website Settings → Microphone → Allow.";

/**
 * "Microphone" settings row: tries the same speech recogniser the voice chat uses and says what happened.
 * It can't grant the permission for good; only the phone or browser can.
 */
const MicrophoneCard = () => {
    const [testing, setTesting] = useState(false);
    const [result, setResult] = useState(null); // { ok, text }
    const stopRef = useRef(null);

    useEffect(() => () => stopRef.current?.(), []);

    if (!voiceSupported()) return null;

    const test = () => {
        const rec = createRecognition();
        let timer = 0;
        const release = () => {
            window.clearTimeout(timer);
            stopRef.current = null;
            rec.onresult = null;
            rec.onerror = null;
            rec.onend = null;
            try {
                rec.abort();
            } catch {
                // Already stopped.
            }
        };
        const end = (ok, text) => {
            release();
            setTesting(false);
            setResult({ ok, text });
        };
        const silent = () => end(false, "The microphone opened, but nothing was heard. Try again and speak clearly.");
        stopRef.current = release;
        rec.lang = navigator.language || "en-US";
        rec.interimResults = true;
        rec.onstart = () => {
            timer = window.setTimeout(silent, TEST_MS);
        };
        rec.onresult = (event) => {
            const text = event.results[0]?.[0]?.transcript?.trim();
            if (text) end(true, `Working. Heard: “${text}”`);
        };
        rec.onerror = (event) => {
            const message = voiceErrorMessage(event.error);
            if (message) end(false, message);
            else silent();
        };
        rec.onend = silent;
        setResult(null);
        setTesting(true);
        try {
            rec.start(); // straight from the tap: iPhone refuses it otherwise
        } catch {
            end(false, "Voice couldn't start. Close and reopen the app, then try again.");
        }
    };

    return (
        <SettingsRow
            icon="microphone"
            label="Microphone"
            description={
                <>
                    {testing ? "Say something…" : "Used when you talk to Wizz."}
                    {isIos() ? <div>{IOS_STEPS}</div> : null}
                    {result ? (
                        <Text size="xs" c={result.ok ? "teal.7" : "red.7"} role={result.ok ? "status" : "alert"} mt={2}>
                            {result.text}
                        </Text>
                    ) : null}
                </>
            }
            right={
                <Button size="xs" variant="outline" color="gold" onClick={test} loading={testing} aria-label="Test microphone">
                    Test
                </Button>
            }
        />
    );
};

export default MicrophoneCard;
