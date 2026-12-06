import { getPassStatus, registerEvent, verifyVideoPass } from "./cloud";
import { hasVideoPassLocal, markVideoPass } from "./entitlement";
import { ensureHost, loadHost } from "./host";
import {
  addPending,
  isPermanentVerifyError,
  isUserCancel,
  parseCachedState,
  parsePending,
  removePending,
  VIDEO_PASS_PRODUCT_ID,
  type PassState,
} from "./passLogic";
import { isNative, nativePlugin, type NativePurchasesPlugin, type PlayProduct } from "./platform";
import type { EventRecord } from "./types";

const STATE_KEY = (eventId: string) => `majirok:pass-state:${eventId}`;
const PENDING_KEY = "majirok:pass-pending";

function readPending() {
  try {
    return parsePending(localStorage.getItem(PENDING_KEY));
  } catch {
    return [];
  }
}
function writePending(list: ReturnType<typeof readPending>) {
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify(list));
  } catch {
    /* ignore */
  }
}

export function hasPendingPasses(): boolean {
  return readPending().length > 0;
}

export function cachedPassState(eventId: string): PassState | null {
  try {
    const cached = parseCachedState(localStorage.getItem(STATE_KEY(eventId)));
    if (cached) return cached;
  } catch {
    /* ignore */
  }
  // A pass confirmed earlier on this device wins even if the cache entry is gone.
  return hasVideoPassLocal(eventId) ? { required: true, entitled: true } : null;
}

function cacheState(eventId: string, state: PassState) {
  try {
    localStorage.setItem(STATE_KEY(eventId), JSON.stringify(state));
  } catch {
    /* ignore */
  }
  if (state.entitled) markVideoPass(eventId);
}

/**
 * Ask the server whether this event needs a pass and has one. Never throws and never blocks video by accident:
 * - no host account yet (nothing was ever sent to the cloud) -> not required
 * - function not deployed / flag off -> not required
 * - offline -> last known state, else not required (token-issue is enforced by the server anyway)
 */
export async function fetchPassState(eventId: string, opts: { createHost?: boolean } = {}): Promise<PassState> {
  const cached = cachedPassState(eventId);
  try {
    // Admin screens may create the host account (they already do for the Drive card); reception only uses an existing one.
    const host = opts.createHost ? await ensureHost() : await loadHost();
    if (!host?.hostSecret) return cached ?? { required: false, entitled: false };
    const r = await getPassStatus(host.hostSecret, eventId);
    const state = { required: Boolean(r.required), entitled: Boolean(r.entitled) };
    cacheState(eventId, state);
    return state;
  } catch (e) {
    const status = (e as { status?: number })?.status;
    if (status === 404) return { required: false, entitled: false };
    return cached ?? { required: false, entitled: false };
  }
}

// ---- Google Play ----

let configured = false;
function plugin(): NativePurchasesPlugin | null {
  const p = nativePlugin<NativePurchasesPlugin>("NativePurchases");
  if (p && !configured) {
    configured = true;
    // Keep purchases unacknowledged until OUR server verified and consumed them, so a failed verification is retried.
    try {
      void Promise.resolve(p.configure({ autoFinishTransactions: false })).catch(() => undefined);
    } catch {
      /* plugin missing in this build */
    }
  }
  return p;
}

/** Price shown on the paywall (Play's localized string, e.g. "₩4,900"), or null when Play can't supply it. */
export async function loadPassProduct(): Promise<PlayProduct | null> {
  const p = plugin();
  if (!p) return null;
  try {
    const sup = await p.isBillingSupported();
    if (!sup.isBillingSupported) return null;
    const { products } = await p.getProducts({ productIdentifiers: [VIDEO_PASS_PRODUCT_ID], productType: "inapp" });
    return products.find((x) => x.identifier === VIDEO_PASS_PRODUCT_ID) ?? null;
  } catch {
    return null;
  }
}

export type PassOutcome = "entitled" | "verify-later" | "cancelled";

/** Verify with the server, then make sure the purchase is consumed so the next event can buy again. */
async function verifyAndFinish(eventId: string, token: string): Promise<boolean> {
  const host = await ensureHost();
  writePending(addPending(readPending(), { eventId, token }));
  try {
    const r = await verifyVideoPass(host.hostSecret, eventId, token, VIDEO_PASS_PRODUCT_ID);
    if (!r.consumed) await plugin()?.consumePurchase({ purchaseToken: token }).catch(() => undefined);
    writePending(removePending(readPending(), token));
    cacheState(eventId, { required: true, entitled: r.entitled });
    return r.entitled;
  } catch (e) {
    const code = (e as { code?: string })?.code;
    if (isPermanentVerifyError(code)) writePending(removePending(readPending(), token));
    if (code === "already_entitled") {
      cacheState(eventId, { required: true, entitled: true });
      return true;
    }
    throw e;
  }
}

/** Buy the pass for ONE event. The event id travels as Play's obfuscated account id so the token can't be reused elsewhere. */
export async function buyVideoPass(event: Pick<EventRecord, "id" | "date" | "name">): Promise<PassOutcome> {
  const p = plugin();
  if (!p) throw new Error("이 기기에서는 결제를 사용할 수 없습니다. Android 앱에서 이용해 주세요.");
  const host = await ensureHost();
  await registerEvent(host.hostSecret, { id: event.id, date: event.date, name: event.name });
  let tx;
  try {
    tx = await p.purchaseProduct({
      productIdentifier: VIDEO_PASS_PRODUCT_ID,
      productType: "inapp",
      quantity: 1,
      appAccountToken: event.id,
      isConsumable: false,
      autoAcknowledgePurchases: false,
    });
  } catch (e) {
    if (isUserCancel(e)) return "cancelled";
    throw e;
  }
  if (!tx.purchaseToken) throw new Error("결제 정보를 받지 못했습니다. 잠시 후 '구매 복원'을 눌러 주세요.");
  try {
    return (await verifyAndFinish(event.id, tx.purchaseToken)) ? "entitled" : "verify-later";
  } catch (e) {
    if (isPermanentVerifyError((e as { code?: string })?.code)) throw e;
    return "verify-later"; // paid, but the server was unreachable: token stays pending and is retried on next start / restore
  }
}

/**
 * Retry anything that was paid but not yet confirmed: tokens we remembered locally, plus unfinished Play purchases
 * (their obfuscated account id is the event id). Returns how many events were (re)confirmed.
 */
export async function restorePasses(): Promise<number> {
  if (!isNative()) return 0;
  const p = plugin();
  const todo = readPending();
  try {
    const { transactions } = (await p?.getUnfinishedTransactions()) ?? { transactions: [] };
    for (const t of transactions) {
      if (t.productIdentifier === VIDEO_PASS_PRODUCT_ID && t.purchaseToken && t.appAccountToken) {
        todo.push({ eventId: t.appAccountToken, token: t.purchaseToken });
      }
    }
  } catch {
    /* Play unavailable: still retry local pending */
  }
  let done = 0;
  const seen = new Set<string>();
  for (const item of todo) {
    if (seen.has(item.token)) continue;
    seen.add(item.token);
    try {
      if (await verifyAndFinish(item.eventId, item.token)) done += 1;
    } catch {
      /* stays pending */
    }
  }
  return done;
}
