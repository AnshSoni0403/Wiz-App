/**
 * Animated Siri-style orb (pure CSS, no library): soft colour blobs drifting inside a glassy sphere.
 * `phase` (idle | listening | thinking | speaking) sets the motion; the live mic level is read from the
 * `--level` CSS variable (0..1) set on an ancestor, so the orb reacts to the voice without re-rendering.
 */
const SiriOrb = ({ size = 34, phase = "idle", className = "" }) => (
    <span className={`siri-orb ${className}`} data-phase={phase} style={{ "--orb-size": `${size}px` }} aria-hidden="true">
        <span className="siri-orb__blob siri-orb__blob--a" />
        <span className="siri-orb__blob siri-orb__blob--b" />
        <span className="siri-orb__blob siri-orb__blob--c" />
        <span className="siri-orb__gloss" />
    </span>
);

export default SiriOrb;
