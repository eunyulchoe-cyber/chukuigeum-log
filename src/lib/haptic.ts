// Tiny haptic helper. navigator.vibrate exists on Android Chrome/Samsung Internet; iOS Safari ignores it.
function reduced(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function vibrate(pattern: number | number[]) {
  try {
    if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return;
    if (reduced()) return;
    navigator.vibrate(pattern);
  } catch {
    /* ignore */
  }
}

export const haptic = {
  tap: () => vibrate(6),
  success: () => vibrate([10, 40, 16]),
  warn: () => vibrate([24, 50, 24]),
};

const TAP_SELECTOR = "button, a.btn, .pad, .key, .chip, .event-card a";

export function initHaptics() {
  if (typeof document === "undefined") return;
  document.addEventListener(
    "pointerup",
    (e) => {
      if (e.pointerType !== "touch") return;
      const el = (e.target as Element | null)?.closest?.(TAP_SELECTOR) as HTMLButtonElement | null;
      if (!el || el.disabled || el.getAttribute("aria-disabled") === "true") return;
      haptic.tap();
    },
    { passive: true },
  );
}
