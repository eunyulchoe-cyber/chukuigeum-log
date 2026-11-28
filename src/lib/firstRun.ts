const SPLASH_KEY = "maum:splash-seen";
const ONBOARD_KEY = "maum:onboarded";

// Guest / auth-return screens should open straight to the task.
function isDirectRoute(hash: string): boolean {
  return /^#\/(u|g)\//.test(hash) || /^#\/(privacy|drive-callback)/.test(hash);
}

export function shouldShowSplash(): boolean {
  try {
    if (isDirectRoute(window.location.hash)) return false;
    if (sessionStorage.getItem(SPLASH_KEY)) return false;
    sessionStorage.setItem(SPLASH_KEY, "1");
    return true;
  } catch {
    return false;
  }
}

export function isOnboarded(): boolean {
  try {
    return localStorage.getItem(ONBOARD_KEY) === "1";
  } catch {
    return true;
  }
}

export function setOnboarded() {
  try {
    localStorage.setItem(ONBOARD_KEY, "1");
  } catch {
    /* ignore */
  }
}

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
