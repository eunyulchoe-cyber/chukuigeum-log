/**
 * Per-event "영상 이용권" (9,900원 list / 4,900원 launch). One pass also removes ads for that event.
 *
 * The server (`video_passes` table, written by the pass-verify Edge Function after Google Play verification) is the
 * source of truth. These flags are only a local cache so screens and the ad code can answer instantly and offline.
 */
const AD_KEY = (eventId: string) => `majirok:adfree:${eventId}`;
const PASS_KEY = (eventId: string) => `majirok:videopass:${eventId}`;

function get(k: string): boolean {
  try {
    return localStorage.getItem(k) === "1";
  } catch {
    return false;
  }
}

function set(k: string): void {
  try {
    localStorage.setItem(k, "1");
  } catch {
    /* ignore */
  }
}

/** Is this event ad-free? (the pass removes ads). Single place the ad code asks. */
export function isAdFree(eventId: string): boolean {
  return get(AD_KEY(eventId));
}

export function markAdFree(eventId: string): void {
  set(AD_KEY(eventId));
}

export function hasVideoPassLocal(eventId: string): boolean {
  return get(PASS_KEY(eventId));
}

/** Call after the server confirmed the pass: unlocks video and removes ads for this event. */
export function markVideoPass(eventId: string): void {
  set(PASS_KEY(eventId));
  markAdFree(eventId);
}
