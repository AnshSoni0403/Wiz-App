/**
 * Makes Wizz behave like an app, not a web page, on phones:
 * - no pinch zoom (the proposal preview has its own zoom buttons). CSS touch-action covers most browsers; iOS Safari
 *   ignores the viewport's zoom limits, so its gesture events are stopped too.
 * - when the keyboard opens on iOS, the page is not resized but pushed up, header and all. Here the app takes exactly the
 *   height above the keyboard instead (--app-height, used by .app, bottom sheets and dialogs in shell.css), so the
 *   header, the text box and a sheet's buttons stay put. Android resizes by itself (interactive-widget in index.html).
 */
const KEYBOARD_MIN = 120; // px hidden at the bottom: more than a toolbar, so it is the keyboard

for (const type of ["gesturestart", "gesturechange"]) document.addEventListener(type, (event) => event.preventDefault(), { passive: false });

const root = document.documentElement;
const view = window.visualViewport;

const isTextField = (el) => Boolean(el?.matches?.("textarea, select, input:not([type=checkbox], [type=radio], [type=file], [type=button], [type=submit])"));

function fit() {
    const field = document.activeElement;
    const open = isTextField(field) && window.innerHeight - view.height > KEYBOARD_MIN;
    const was = root.classList.contains("keyboard-open");
    root.classList.toggle("keyboard-open", open);
    if (open) {
        const height = `${Math.round(view.height)}px`;
        if (!was || root.style.getPropertyValue("--app-height") !== height) {
            root.style.setProperty("--app-height", height);
            field.scrollIntoView({ block: "nearest" });
        }
        window.scrollTo(0, 0);
    } else if (was) {
        root.style.removeProperty("--app-height");
        window.scrollTo(0, 0);
    }
}

if (view) {
    view.addEventListener("resize", fit);
    view.addEventListener("scroll", fit);
    document.addEventListener("focusin", fit);
    document.addEventListener("focusout", () => window.setTimeout(fit, 50));
}
