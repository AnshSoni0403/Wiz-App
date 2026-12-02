import { SiriOrb as Orb } from "../ui/siri-orb";

// Faster currents while Wizz listens or thinks; slow and calm otherwise.
const DURATION = { idle: 20, listening: 9, thinking: 4, speaking: 7 };

/**
 * Wizz voice orb: the shared Siri orb (components/ui/siri-orb) in the app's gold palette. `phase` sets the speed;
 * the live mic level (the `--level` CSS variable set on an ancestor) gently scales it.
 */
const SiriOrb = ({ size = 34, phase = "idle", className = "" }) => (
    <span className={`wizz-orb ${className}`} data-phase={phase} aria-hidden="true">
        <Orb size={`${size}px`} animationDuration={DURATION[phase] || DURATION.idle} />
    </span>
);

export default SiriOrb;
