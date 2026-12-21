/*
 * iPhone only. Safari drops a web app's microphone permission soon after the mic goes off, so the next tap fails or asks
 * again. While Wizz waits for the next tap this keeps the mic held, so the
 * permission stays for as long as the chat is open. Nothing listens to the held mic: it is not recorded or sent.
 * It is let go just before the speech recogniser opens the mic, because the two can't share it, and before Wizz speaks,
 * because iPhone keeps Wizz's voice silent while a mic is held. Not used in the iOS app package (it grants the mic itself).
 */

import { isNativeIosApp } from "../pwa/installPrompt";

const CONSTRAINTS ={ audio: { echoCancellation: false } }; // echo cancelling would turn down Wizz's voice

let stream = null;
let request = 0; // a newer hold or release makes an older, still waiting one void
let refused = false; // asked in the background and refused: only a tap may ask again

const isHeld = () => Boolean(stream?.getAudioTracks().some((track) => track.readyState === "live"));

export const releaseHeldMic = () => {
    request += 1;
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
};

const open = async () => {
    releaseHeldMic();
    const mine = request;
    const opened = await navigator.mediaDevices.getUserMedia(CONSTRAINTS);
    if (mine !== request) {
        opened.getTracks().forEach((track) => track.stop());
        return;
    }
    stream = opened;
};

/**
 * Keeps the mic after a turn. Never asks twice: if iPhone refuses, the next tap deals with it.
 * Not in the iOS app package: it grants the mic itself, so there is nothing to keep alive.
 */
export const holdMic = async () => {
    if (isNativeIosApp()) return;
    if (refused || isHeld() || document.hidden || !navigator.mediaDevices?.getUserMedia) return;
    try {
        await open();
    } catch {
        refused = true;
    }
};

/** From a tap: shows iPhone's own permission popup. @returns {Promise<boolean>} allowed */
export const askForMic = async () => {
    if (!navigator.mediaDevices?.getUserMedia) return false;
    try {
        await open();
        refused = false;
        return true;
    } catch {
        return false;
    }
};

// In the background iPhone takes the mic away anyway, and the orange dot shouldn't follow people to other apps.
document.addEventListener("visibilitychange", () => {
    if (document.hidden) releaseHeldMic();
});
