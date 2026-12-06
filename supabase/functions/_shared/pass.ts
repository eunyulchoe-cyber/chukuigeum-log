/**
 * 영상 이용권 (per-event video pass) rules. Pure functions only (no Deno APIs) so they can be unit tested in Node.
 * See docs/play-billing-setup-ko.md for how the Play side is configured.
 */

export const VIDEO_PASS_PRODUCT_ID = "video_pass_event";
export const PLAY_PACKAGE_NAME = "com.majirok.app";
export const LIST_PRICE_WON = 9900;
export const LAUNCH_PRICE_WON = 4900;

/** Server feature flag. Unset / "0" / "off" => video stays free (today's behaviour). */
export function isVideoPassRequired(flag: string | null | undefined): boolean {
  const v = (flag ?? "").trim().toLowerCase();
  return v === "1" || v === "true" || v === "on" || v === "yes";
}

export type VideoGate = { allowed: true } | { allowed: false; code: "pass_required"; message: string };

/** Single decision point used by token-issue and upload-init. */
export function videoGate(required: boolean, entitled: boolean): VideoGate {
  if (!required || entitled) return { allowed: true };
  return {
    allowed: false,
    code: "pass_required",
    message: "이 행사는 아직 영상 이용권이 없습니다. 주최자가 앱의 관리자 화면에서 이용권을 사용해야 영상을 받을 수 있습니다.",
  };
}

export function isValidPurchaseToken(token: unknown): token is string {
  return typeof token === "string" && /^[A-Za-z0-9._\-]{16,1024}$/.test(token);
}

export function isValidEventId(id: unknown): id is string {
  return typeof id === "string" && /^[A-Za-z0-9_-]{8,80}$/.test(id);
}

/** Subset of Google Play `purchases.productsv2.getproductpurchasev2` (ProductPurchaseV2) that we read. */
export type PlayProductPurchaseV2 = {
  productLineItem?: Array<{
    productId?: string;
    productOfferDetails?: { consumptionState?: string; quantity?: number };
  }>;
  purchaseStateContext?: { purchaseState?: string };
  testPurchaseContext?: { fopType?: string };
  orderId?: string;
  obfuscatedExternalAccountId?: string;
  purchaseCompletionTime?: string;
  acknowledgementState?: string;
};

export type PlayCheck =
  | { ok: true; orderId: string | null; testPurchase: boolean; consumed: boolean; purchasedAt: string | null }
  | { ok: false; code: "wrong_product" | "pending" | "cancelled" | "event_mismatch" | "not_purchased"; message: string };

/**
 * Decide whether a Play purchase record grants a pass for `expect.eventId`.
 * The client passes the event id as the Play "obfuscated account id" when it starts the purchase, so a token bought
 * for event A can never be redeemed for event B.
 */
export function evaluatePlayPurchase(
  resp: PlayProductPurchaseV2 | null | undefined,
  expect: { productId: string; eventId: string },
): PlayCheck {
  const item = resp?.productLineItem?.[0];
  if (!resp || !item || item.productId !== expect.productId) {
    return { ok: false, code: "wrong_product", message: "구매 정보를 확인할 수 없습니다." };
  }
  const state = resp.purchaseStateContext?.purchaseState;
  if (state === "PENDING") return { ok: false, code: "pending", message: "결제가 아직 완료되지 않았습니다. 완료되면 자동으로 적용됩니다." };
  if (state === "CANCELLED") return { ok: false, code: "cancelled", message: "취소된 결제입니다." };
  if (state !== "PURCHASED") return { ok: false, code: "not_purchased", message: "결제가 확인되지 않았습니다." };
  if (resp.obfuscatedExternalAccountId !== expect.eventId) {
    return { ok: false, code: "event_mismatch", message: "다른 행사용으로 결제된 이용권입니다." };
  }
  return {
    ok: true,
    orderId: resp.orderId ?? null,
    testPurchase: Boolean(resp.testPurchaseContext),
    consumed: item.productOfferDetails?.consumptionState === "CONSUMPTION_STATE_CONSUMED",
    purchasedAt: resp.purchaseCompletionTime ?? null,
  };
}
