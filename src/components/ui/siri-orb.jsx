/**
 * Siri orb (ported from the open-source "siri-orb" shadcn component to plain React + CSS, no Tailwind/TS):
 * rotating conic gradients blurred inside a circle, with a fine dot overlay. Colours default to the Wizz theme
 * (cream ground, honey / gold / bronze currents). Props: size ("72px"), animationDuration (seconds per turn),
 * colors { bg, c1, c2, c3 }, className.
 */

const cn = (...classes) => classes.filter(Boolean).join(" ");

const SIZE_THRESHOLD_SMALL = 50;
const SIZE_THRESHOLD_TINY = 30;
const SIZE_THRESHOLD_MEDIUM = 100;
const BLUR_MULTIPLIER_SMALL = 0.008;
const BLUR_MIN_SMALL = 1;
const BLUR_MULTIPLIER_LARGE = 0.015;
const BLUR_MIN_LARGE = 4;
const CONTRAST_MULTIPLIER_SMALL = 0.004;
const CONTRAST_MIN_SMALL = 1.2;
const CONTRAST_MULTIPLIER_LARGE = 0.008;
const CONTRAST_MIN_LARGE = 1.5;
const DOT_SIZE_MULTIPLIER_SMALL = 0.004;
const DOT_SIZE_MIN_SMALL = 0.05;
const DOT_SIZE_MULTIPLIER_LARGE = 0.008;
const DOT_SIZE_MIN_LARGE = 0.1;
const SHADOW_MULTIPLIER_SMALL = 0.004;
const SHADOW_MIN_SMALL = 0.5;
const SHADOW_MULTIPLIER_LARGE = 0.008;
const SHADOW_MIN_LARGE = 2;
const MASK_RADIUS_TINY = "0%";
const MASK_RADIUS_SMALL = "5%";
const MASK_RADIUS_MEDIUM = "15%";
const MASK_RADIUS_LARGE = "25%";
const CONTRAST_TINY = 1.1;
const CONTRAST_MULTIPLIER_FINAL = 1.2;
const CONTRAST_MIN_FINAL = 1.3;

/** Wizz theme: warm cream ground with honey, deep gold and soft bronze currents (brand #8f6b2f). */
export const WIZZ_ORB_COLORS = {
    // Kept soft on purpose: the orb's contrast filter makes saturated golds look lemon-yellow.
    // Brand gold family (hue ~70–85, the hue of #8f6b2f): darker, low-chroma antique gold and bronze. No orange
    // (hues below ~60) and no lemon (bright, saturated ~80). Wizz pairs this with a gentle contrast filter (voice.css).
    bg: "oklch(90% 0.022 82)", // ivory-taupe ground
    c1: "oklch(74% 0.065 84)", // antique gold
    c2: "oklch(60% 0.075 78)", // brand gold-bronze
    c3: "oklch(44% 0.05 72)", // deep umber
};

// One copy of the orb's CSS for the whole app (the original inlined it per instance).
const ORB_CSS = `
@property --angle {
  syntax: "<angle>";
  inherits: false;
  initial-value: 0deg;
}
.siri-orb {
  display: grid;
  grid-template-areas: "stack";
  overflow: hidden;
  border-radius: 50%;
  position: relative;
  clip-path: circle(50% at 50% 50%);
  background: var(--bg);
  flex-shrink: 0;
}
.siri-orb::before,
.siri-orb::after {
  content: "";
  display: block;
  grid-area: stack;
  width: 100%;
  height: 100%;
  border-radius: 50%;
}
.siri-orb::before {
  background:
    conic-gradient(from calc(var(--angle) * 2) at 25% 70%, var(--c3), transparent 20% 80%, var(--c3)),
    conic-gradient(from calc(var(--angle) * 2) at 45% 75%, var(--c2), transparent 30% 60%, var(--c2)),
    conic-gradient(from calc(var(--angle) * -3) at 80% 20%, var(--c1), transparent 40% 60%, var(--c1)),
    conic-gradient(from calc(var(--angle) * 2) at 15% 5%, var(--c2), transparent 10% 90%, var(--c2)),
    conic-gradient(from calc(var(--angle) * 1) at 20% 80%, var(--c1), transparent 10% 90%, var(--c1)),
    conic-gradient(from calc(var(--angle) * -2) at 85% 10%, var(--c3), transparent 20% 80%, var(--c3));
  box-shadow: inset var(--bg) 0 0 var(--shadow-spread) calc(var(--shadow-spread) * 0.2);
  filter: blur(var(--blur-amount)) contrast(var(--contrast-amount));
  animation: siri-orb-rotate var(--animation-duration) linear infinite;
}
.siri-orb::after {
  background-image: radial-gradient(circle at center, var(--bg) var(--dot-size), transparent var(--dot-size));
  background-size: calc(var(--dot-size) * 2) calc(var(--dot-size) * 2);
  backdrop-filter: blur(calc(var(--blur-amount) * 2)) contrast(calc(var(--contrast-amount) * 2));
  -webkit-backdrop-filter: blur(calc(var(--blur-amount) * 2)) contrast(calc(var(--contrast-amount) * 2));
  mix-blend-mode: overlay;
}
.siri-orb[data-mask="none"]::after {
  mask-image: none;
}
.siri-orb:not([data-mask="none"])::after {
  -webkit-mask-image: radial-gradient(black var(--mask-radius), transparent 75%);
  mask-image: radial-gradient(black var(--mask-radius), transparent 75%);
}
@keyframes siri-orb-rotate {
  to { --angle: 360deg; }
}
@media (prefers-reduced-motion: reduce) {
  .siri-orb::before { animation: none; }
}
`;

let cssInjected = false;
const injectCss = () => {
    if (cssInjected || typeof document === "undefined") return;
    const tag = document.createElement("style");
    tag.setAttribute("data-siri-orb", "");
    tag.textContent = ORB_CSS;
    document.head.appendChild(tag);
    cssInjected = true;
};

export const SiriOrb = ({ size = "192px", className, colors, animationDuration = 20, style }) => {
    injectCss();
    const finalColors = { ...WIZZ_ORB_COLORS, ...colors };
    const sizeValue = Number.parseInt(String(size).replace("px", ""), 10) || 192;

    const blurAmount = sizeValue < SIZE_THRESHOLD_SMALL ? Math.max(sizeValue * BLUR_MULTIPLIER_SMALL, BLUR_MIN_SMALL) : Math.max(sizeValue * BLUR_MULTIPLIER_LARGE, BLUR_MIN_LARGE);
    const contrastAmount =
        sizeValue < SIZE_THRESHOLD_SMALL ? Math.max(sizeValue * CONTRAST_MULTIPLIER_SMALL, CONTRAST_MIN_SMALL) : Math.max(sizeValue * CONTRAST_MULTIPLIER_LARGE, CONTRAST_MIN_LARGE);
    const dotSize = sizeValue < SIZE_THRESHOLD_SMALL ? Math.max(sizeValue * DOT_SIZE_MULTIPLIER_SMALL, DOT_SIZE_MIN_SMALL) : Math.max(sizeValue * DOT_SIZE_MULTIPLIER_LARGE, DOT_SIZE_MIN_LARGE);
    const shadowSpread = sizeValue < SIZE_THRESHOLD_SMALL ? Math.max(sizeValue * SHADOW_MULTIPLIER_SMALL, SHADOW_MIN_SMALL) : Math.max(sizeValue * SHADOW_MULTIPLIER_LARGE, SHADOW_MIN_LARGE);

    let maskRadius = MASK_RADIUS_LARGE;
    if (sizeValue < SIZE_THRESHOLD_TINY) maskRadius = MASK_RADIUS_TINY;
    else if (sizeValue < SIZE_THRESHOLD_SMALL) maskRadius = MASK_RADIUS_SMALL;
    else if (sizeValue < SIZE_THRESHOLD_MEDIUM) maskRadius = MASK_RADIUS_MEDIUM;

    let finalContrast = contrastAmount;
    if (sizeValue < SIZE_THRESHOLD_TINY) finalContrast = CONTRAST_TINY;
    else if (sizeValue < SIZE_THRESHOLD_SMALL) finalContrast = Math.max(contrastAmount * CONTRAST_MULTIPLIER_FINAL, CONTRAST_MIN_FINAL);

    return (
        <div
            className={cn("siri-orb", className)}
            data-mask={maskRadius === "0%" ? "none" : undefined}
            aria-hidden="true"
            style={{
                width: size,
                height: size,
                "--bg": finalColors.bg,
                "--c1": finalColors.c1,
                "--c2": finalColors.c2,
                "--c3": finalColors.c3,
                "--animation-duration": `${animationDuration}s`,
                "--blur-amount": `${blurAmount}px`,
                "--contrast-amount": finalContrast,
                "--dot-size": `${dotSize}px`,
                "--shadow-spread": `${shadowSpread}px`,
                "--mask-radius": maskRadius,
                ...style,
            }}
        />
    );
};

export default SiriOrb;
