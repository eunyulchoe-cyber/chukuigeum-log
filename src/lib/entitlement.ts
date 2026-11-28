/**
 * Per-event "광고 제거" pass (planned 19,900원 per event).
 *
 * TODO(billing): until Google Play Billing is wired, this only reads a local flag so the ad code
 * has exactly one place to ask "is this event ad-free?". When the in-app purchase ships, call
 * `markAdFree(eventId)` after a verified purchase (and restore on reinstall via Play purchase history).
 */
const KEY = (eventId: string) => `majirok:adfree:${eventId}`;

export function isAdFree(eventId: string): boolean {
  try {
    return localStorage.getItem(KEY(eventId)) === "1";
  } catch {
    return false;
  }
}

export function markAdFree(eventId: string): void {
  try {
    localStorage.setItem(KEY(eventId), "1");
  } catch {
    /* ignore */
  }
}
