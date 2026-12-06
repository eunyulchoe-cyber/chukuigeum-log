// Unit tests for the 영상 이용권 rules: server gate + Play purchase evaluation (supabase/functions/_shared/pass.ts)
// and the client-side rules (src/lib/passLogic.ts). Usage: node scripts/pass-logic-test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = "/tmp/majirok-pass-test";
function build(entry, name) {
  const r = spawnSync("npx", ["--yes", "esbuild", path.join(root, entry), "--bundle", "--format=esm", "--platform=neutral", `--outfile=${out}/${name}.mjs`], { encoding: "utf8", cwd: root });
  if (r.status !== 0) throw new Error(`esbuild failed: ${r.stderr || r.stdout}`);
  return import(`${out}/${name}.mjs`);
}
const server = await build("supabase/functions/_shared/pass.ts", "pass-server");
const client = await build("src/lib/passLogic.ts", "pass-client");

// ---- feature flag: default OFF means video stays free exactly as before
for (const v of [undefined, null, "", "0", "off", "false", "no", " "]) assert.equal(server.isVideoPassRequired(v), false, `flag ${v}`);
for (const v of ["1", "true", "ON", " yes "]) assert.equal(server.isVideoPassRequired(v), true, `flag ${v}`);

// ---- gate decision
assert.deepEqual(server.videoGate(false, false), { allowed: true }, "flag off: free video, no pass");
assert.deepEqual(server.videoGate(false, true), { allowed: true });
assert.deepEqual(server.videoGate(true, true), { allowed: true }, "flag on + pass: allowed");
const blocked = server.videoGate(true, false);
assert.equal(blocked.allowed, false);
assert.equal(blocked.code, "pass_required");
assert.match(blocked.message, /이용권/);

// ---- validators
assert.equal(server.isValidEventId("0b9c1f5e-6c1a-4a53-9f3e-3f5c0d2f7b11"), true);
assert.equal(server.isValidEventId("short"), false);
assert.equal(server.isValidEventId("a b c d e f g h"), false);
assert.equal(server.isValidPurchaseToken("abcdefghijklmnop.AO-J1Oy_zzzz"), true);
assert.equal(server.isValidPurchaseToken("short"), false);
assert.equal(server.isValidPurchaseToken("has space has space"), false);
assert.equal(server.isValidPurchaseToken("../../etc/passwd/../x"), false);
assert.equal(server.isValidPurchaseToken(123), false);

// ---- Play purchase evaluation
const EV = "0b9c1f5e-6c1a-4a53-9f3e-3f5c0d2f7b11";
const good = (over = {}) => ({
  productLineItem: [{ productId: "video_pass_event", productOfferDetails: { consumptionState: "CONSUMPTION_STATE_YET_TO_BE_CONSUMED", quantity: 1 } }],
  purchaseStateContext: { purchaseState: "PURCHASED" },
  orderId: "GPA.1234-5678-9012-34567",
  obfuscatedExternalAccountId: EV,
  purchaseCompletionTime: "2026-12-06T03:00:00Z",
  acknowledgementState: "ACKNOWLEDGEMENT_STATE_PENDING",
  ...over,
});
const expect = { productId: "video_pass_event", eventId: EV };
let r = server.evaluatePlayPurchase(good(), expect);
assert.equal(r.ok, true);
assert.equal(r.orderId, "GPA.1234-5678-9012-34567");
assert.equal(r.consumed, false);
assert.equal(r.testPurchase, false);
r = server.evaluatePlayPurchase(good({ testPurchaseContext: { fopType: "TEST" } }), expect);
assert.equal(r.ok && r.testPurchase, true, "license-tester purchases are accepted and flagged");
r = server.evaluatePlayPurchase(good({ productLineItem: [{ productId: "video_pass_event", productOfferDetails: { consumptionState: "CONSUMPTION_STATE_CONSUMED" } }] }), expect);
assert.equal(r.ok && r.consumed, true);
for (const [resp, code] of [
  [good({ productLineItem: [{ productId: "other_product" }] }), "wrong_product"],
  [good({ productLineItem: [] }), "wrong_product"],
  [null, "wrong_product"],
  [good({ purchaseStateContext: { purchaseState: "PENDING" } }), "pending"],
  [good({ purchaseStateContext: { purchaseState: "CANCELLED" } }), "cancelled"],
  [good({ purchaseStateContext: {} }), "not_purchased"],
  [good({ obfuscatedExternalAccountId: "some-other-event-id" }), "event_mismatch"],
  [good({ obfuscatedExternalAccountId: undefined }), "event_mismatch"],
]) {
  const x = server.evaluatePlayPurchase(resp, expect);
  assert.equal(x.ok, false);
  assert.equal(x.code, code);
}

// ---- client rules
assert.equal(client.isVideoLocked(null), false, "unknown state never blocks video");
assert.equal(client.isVideoLocked({ required: false, entitled: false }), false, "flag off => free video (today's behaviour)");
assert.equal(client.isVideoLocked({ required: true, entitled: true }), false);
assert.equal(client.isVideoLocked({ required: true, entitled: false }), true);
const lockedS = { required: true, entitled: false };
assert.equal(client.passUiMode({ required: false, entitled: false }, { native: true, productReady: true }), "hidden");
assert.equal(client.passUiMode({ required: true, entitled: true }, { native: true, productReady: true }), "hidden");
assert.equal(client.passUiMode(lockedS, { native: true, productReady: true }), "buy");
assert.equal(client.passUiMode(lockedS, { native: true, productReady: false }), "unavailable");
assert.equal(client.passUiMode(lockedS, { native: false, productReady: true }), "app-only", "web can't pay");
assert.equal(client.isUserCancel({ code: "USER_CANCELED" }), true);
assert.equal(client.isUserCancel(new Error("Purchase cancelled by user")), true);
assert.equal(client.isUserCancel(new Error("network down")), false);
assert.equal(client.isPermanentVerifyError("invalid_purchase"), true);
assert.equal(client.isPermanentVerifyError("play_unavailable"), false, "502 from Play is retried");
assert.equal(client.isPermanentVerifyError("server_unreachable"), false);
assert.equal(client.isPermanentVerifyError("play_not_configured"), false);
let list = [];
list = client.addPending(list, { eventId: "e1", token: "t1" });
list = client.addPending(list, { eventId: "e1", token: "t1" });
list = client.addPending(list, { eventId: "e2", token: "t2" });
assert.equal(list.length, 2);
assert.deepEqual(client.removePending(list, "t1"), [{ eventId: "e2", token: "t2" }]);
assert.deepEqual(client.parsePending("not json"), []);
assert.deepEqual(client.parsePending('[{"eventId":"a","token":"b"},{"x":1}]'), [{ eventId: "a", token: "b" }]);
assert.equal(client.priceLabel("₩4,900"), "₩4,900");
assert.equal(client.priceLabel(""), "4,900원");
assert.equal(client.priceLabel(null), "4,900원");
assert.equal(client.formatWonLabel(9900), "9,900원");
assert.equal(client.LIST_PRICE_WON, 9900);
assert.equal(client.LAUNCH_PRICE_WON, 4900);
assert.equal(client.VIDEO_PASS_PRODUCT_ID, server.VIDEO_PASS_PRODUCT_ID, "client and server agree on the product id");
assert.deepEqual(client.parseCachedState('{"required":true,"entitled":false}'), { required: true, entitled: false });
assert.equal(client.parseCachedState("{}"), null);

console.log("pass-logic-test: all passed");
