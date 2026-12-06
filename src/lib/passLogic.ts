/**
 * 영상 이용권 (per-event video pass) client rules. Pure functions only (no Capacitor / DOM) so scripts/pass-logic-test.mjs
 * can exercise them in Node. The server enforces the same rules (supabase/functions/_shared/pass.ts).
 */

export const VIDEO_PASS_PRODUCT_ID = "video_pass_event";
export const LIST_PRICE_WON = 9900;
export const LAUNCH_PRICE_WON = 4900;

/** What the server told us about one event. `required` is the server feature flag (default off = video is free). */
export type PassState = { required: boolean; entitled: boolean };

/** Open until the server says otherwise: no state (offline, flag off, function not deployed) never blocks video. */
export function isVideoLocked(state: PassState | null | undefined): boolean {
  return Boolean(state && state.required && !state.entitled);
}

export type PassUiMode = "hidden" | "buy" | "app-only" | "unavailable";

/**
 * "buy"         native app, Play can sell it  -> show the buy button
 * "unavailable" native app, but Play could not return the product (not set up yet / offline) -> disabled button + retry
 * "app-only"    web / PWA: cannot pay there  -> tell the host the pass is bought in the Android app
 * "hidden"      nothing to sell (flag off or already unlocked)
 */
export function passUiMode(state: PassState | null | undefined, env: { native: boolean; productReady: boolean }): PassUiMode {
  if (!isVideoLocked(state)) return "hidden";
  if (!env.native) return "app-only";
  return env.productReady ? "buy" : "unavailable";
}

/** Play cancel / back-button during the purchase sheet: not an error worth showing. */
export function isUserCancel(err: unknown): boolean {
  const e = err as { code?: string; message?: string } | null;
  const code = String(e?.code ?? "").toUpperCase();
  return code === "USER_CANCELED" || code === "USER_CANCELLED" || /cancel/i.test(String(e?.message ?? ""));
}

/** Server verdicts that will never turn into success: drop the pending token instead of retrying forever. */
const PERMANENT = new Set(["invalid_purchase", "event_mismatch", "token_used", "cancelled", "wrong_product", "not_purchased", "already_entitled", "event_not_registered"]);
export function isPermanentVerifyError(code: string | undefined | null): boolean {
  return PERMANENT.has(String(code ?? ""));
}

export type PendingPass = { eventId: string; token: string };

export function addPending(list: PendingPass[], p: PendingPass): PendingPass[] {
  return list.some((x) => x.token === p.token) ? list : [...list, p];
}

export function removePending(list: PendingPass[], token: string): PendingPass[] {
  return list.filter((x) => x.token !== token);
}

export function parsePending(raw: string | null | undefined): PendingPass[] {
  try {
    const v = JSON.parse(raw ?? "[]") as unknown;
    if (!Array.isArray(v)) return [];
    return v.filter((x): x is PendingPass => Boolean(x) && typeof (x as PendingPass).eventId === "string" && typeof (x as PendingPass).token === "string");
  } catch {
    return [];
  }
}

export function formatWonLabel(won: number): string {
  return `${won.toLocaleString("ko-KR")}원`;
}

/** Price text shown on the button. The real value comes from Play product details; this is only the fallback. */
export function priceLabel(playPriceString: string | null | undefined): string {
  const p = (playPriceString ?? "").trim();
  return p || formatWonLabel(LAUNCH_PRICE_WON);
}

export function parseCachedState(raw: string | null | undefined): PassState | null {
  try {
    const v = JSON.parse(raw ?? "null") as Partial<PassState> | null;
    if (v && typeof v.required === "boolean" && typeof v.entitled === "boolean") return { required: v.required, entitled: v.entitled };
  } catch {
    /* fall through */
  }
  return null;
}
