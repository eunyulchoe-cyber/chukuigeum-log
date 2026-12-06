// End-to-end test of the 영상 이용권 Edge Function logic WITHOUT deploying anything:
// the real handler.ts runs under Deno against an in-memory PostgREST emulator and a fake Google Play / OAuth server.
// Usage: deno run -A scripts/pass-edge-test.ts
import { handle } from "../supabase/functions/_shared/handler.ts";
import { sha256Hex } from "../supabase/functions/_shared/logic.ts";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error("FAIL: " + msg);
  console.log("ok  " + msg);
}

// ---- fake service account (real RSA key so the RS256 JWT signing path is exercised) ----
const kp = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", kp.privateKey));
let b64 = ""; for (const b of pkcs8) b64 += String.fromCharCode(b);
const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(b64).match(/.{1,64}/g)!.join("\n")}\n-----END PRIVATE KEY-----\n`;
const SA = JSON.stringify({ client_email: "play-verifier@majirok.iam.gserviceaccount.com", private_key: pem, token_uri: "https://oauth2.googleapis.com/token" });

Deno.env.set("SUPABASE_URL", "http://fake.supabase");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "service-role-test");
Deno.env.set("DRIVE_TOKEN_KEY", "test-key-test-key-test-key-test-key");

// ---- in-memory tables ----
type Row = Record<string, unknown>;
const tables: Record<string, Row[]> = { hosts: [], events: [], upload_tokens: [], videos: [], video_passes: [], oauth_states: [] };
const log: string[] = [];
function matches(row: Row, params: URLSearchParams): boolean {
  for (const [k, v] of params) {
    if (["select", "on_conflict", "order", "limit", "columns"].includes(k)) continue;
    const [op, ...rest] = v.split(".");
    const val = rest.join(".");
    if (op === "eq" && String(row[k]) !== val) return false;
    if (op === "is" && val === "null" && row[k] != null) return false;
  }
  return true;
}
function uniqueViolation(table: string, row: Row): boolean {
  if (table === "video_passes") {
    return tables.video_passes.some((r) => r.purchase_token_hash === row.purchase_token_hash || (r.status === "active" && row.status === "active" && r.event_id === row.event_id));
  }
  return false;
}

// ---- fake Google Play state ----
const play = {
  purchases: new Map<string, Record<string, unknown>>(),
  consumed: [] as string[],
  tokenCalls: 0,
};
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: Request | URL | string, init?: RequestInit) => {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
  const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  const json = (data: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", ...headers } });

  if (url.host === "oauth2.googleapis.com" && url.pathname === "/token") {
    play.tokenCalls++;
    const body = new URLSearchParams(String(init?.body));
    const [h, c, s] = body.get("assertion")!.split(".");
    const sig = Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (ch) => ch.charCodeAt(0));
    const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", kp.publicKey, sig, new TextEncoder().encode(`${h}.${c}`));
    const claim = JSON.parse(atob(c.replace(/-/g, "+").replace(/_/g, "/")));
    if (!ok || claim.scope !== "https://www.googleapis.com/auth/androidpublisher" || claim.iss !== "play-verifier@majirok.iam.gserviceaccount.com") return json({ error: "bad jwt" }, 400);
    return json({ access_token: "play-at", expires_in: 3600 });
  }
  if (url.host === "androidpublisher.googleapis.com") {
    if (init?.headers && (init.headers as Record<string, string>).Authorization !== "Bearer play-at") return json({}, 401);
    const getM = url.pathname.match(/\/applications\/([^/]+)\/purchases\/productsv2\/tokens\/(.+)$/);
    if (getM && method === "GET") {
      if (getM[1] !== "com.majirok.app") return json({ error: "pkg" }, 404);
      const p = play.purchases.get(decodeURIComponent(getM[2]));
      return p ? json(p) : json({ error: { message: "purchase not found" } }, 400);
    }
    const conM = url.pathname.match(/\/applications\/([^/]+)\/purchases\/products\/([^/]+)\/tokens\/(.+):consume$/);
    if (conM && method === "POST") {
      play.consumed.push(decodeURIComponent(conM[3]));
      return json({});
    }
    return json({}, 404);
  }
  if (url.host === "fake.supabase") {
    const rpc = url.pathname.match(/^\/rest\/v1\/rpc\/(.+)$/);
    if (rpc) return rpc[1] === "bump_rate_limit" ? json([{ allowed: true, count: 1 }]) : new Response(null, { status: 204 });
    const t = url.pathname.match(/^\/rest\/v1\/(.+)$/)?.[1] ?? "";
    const rows = tables[t];
    if (!rows) return json({ message: "no table " + t }, 404);
    const single = (new Headers(init?.headers).get("accept") ?? "").includes("vnd.pgrst.object");
    const prefer = new Headers(init?.headers).get("prefer") ?? "";
    const wantRows = prefer.includes("return=representation");
    const reply = (list: Row[]) => {
      if (single) return list.length === 1 ? json(list[0]) : json({ code: "PGRST116", message: "no rows" }, 406);
      return json(list);
    };
    if (method === "GET") return reply(rows.filter((r) => matches(r, url.searchParams)));
    if (method === "POST") {
      const bodyRows = ([] as Row[]).concat(JSON.parse(String(init?.body)));
      const inserted: Row[] = [];
      for (const b of bodyRows) {
        const row = { id: crypto.randomUUID(), status: "active", created_at: new Date().toISOString(), ...b } as Row;
        if (prefer.includes("merge-duplicates") && row.id && rows.some((r) => r.id === b.id && b.id)) {
          Object.assign(rows.find((r) => r.id === b.id)!, b);
          inserted.push(rows.find((r) => r.id === b.id)!);
          continue;
        }
        if (uniqueViolation(t, row)) return json({ code: "23505", message: "duplicate key" }, 409);
        rows.push(row);
        inserted.push(row);
      }
      log.push(`insert ${t}`);
      return wantRows ? reply(inserted) : new Response(null, { status: 201 });
    }
    if (method === "PATCH") {
      const hit = rows.filter((r) => matches(r, url.searchParams));
      for (const r of hit) Object.assign(r, JSON.parse(String(init?.body)));
      return wantRows ? reply(hit) : new Response(null, { status: 204 });
    }
    if (method === "DELETE") {
      for (let i = rows.length - 1; i >= 0; i--) if (matches(rows[i], url.searchParams)) rows.splice(i, 1);
      return new Response(null, { status: 204 });
    }
  }
  return realFetch(input as string, init);
}) as typeof fetch;

// ---- seed ----
const HOST_SECRET = "chg_host_" + "a".repeat(40);
const hostId = crypto.randomUUID();
tables.hosts.push({ id: hostId, secret_hash: await sha256Hex(HOST_SECRET), google_refresh_enc: "x", google_email: "h@example.com" });
const EV1 = crypto.randomUUID();
const EV2 = crypto.randomUUID();
const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" });
for (const id of [EV1, EV2]) tables.events.push({ id, host_id: hostId, event_date: today, folder_label: "t", drive_folder_id: "folder1" });

async function call(action: string, body: unknown, opts: { host?: boolean } = { host: true }) {
  const headers: Record<string, string> = { "content-type": "application/json", origin: "https://localhost" };
  if (opts.host !== false) headers["x-host-key"] = HOST_SECRET;
  const res = await handle(new Request(`http://fake.supabase/functions/v1/${action}`, { method: "POST", headers, body: JSON.stringify(body) }), action);
  return { status: res.status, body: await res.json().catch(() => ({})) as Record<string, any> };
}
const goodPurchase = (eventId: string, over: Record<string, unknown> = {}) => ({
  productLineItem: [{ productId: "video_pass_event", productOfferDetails: { consumptionState: "CONSUMPTION_STATE_YET_TO_BE_CONSUMED", quantity: 1 } }],
  purchaseStateContext: { purchaseState: "PURCHASED" },
  orderId: "GPA.0000-1111-2222-33333",
  obfuscatedExternalAccountId: eventId,
  purchaseCompletionTime: "2026-12-06T03:00:00Z",
  ...over,
});

// 1) flag OFF (default): video stays free, exactly as today
Deno.env.delete("VIDEO_PASS_REQUIRED");
let r = await call("token-issue", { eventId: EV1, guestId: "guest-00000001" });
assert(r.status === 200 && r.body.token?.startsWith("chg_up_"), "flag off: token-issue works without a pass (current behaviour)");
let st = await call("pass-status", { eventId: EV1 });
assert(st.body.required === false && st.body.entitled === false, "flag off: pass-status says not required");
const upTok = r.body.token as string;
r = await call("upload-init", { token: upTok, mime: "video/webm", size: 1000 }, { host: false });
assert(r.status !== 402, "flag off: upload-init is not gated");

// 2) flag ON, no pass
Deno.env.set("VIDEO_PASS_REQUIRED", "1");
r = await call("token-issue", { eventId: EV1, guestId: "guest-00000002" });
assert(r.status === 402 && r.body.code === "pass_required", "flag on, no pass: token-issue -> 402 pass_required");
r = await call("upload-init", { token: upTok, mime: "video/webm", size: 1000 }, { host: false });
assert(r.status === 402 && r.body.code === "pass_required", "flag on, no pass: upload-init -> 402 pass_required (old QR stops working politely)");
st = await call("pass-status", { eventId: EV1 });
assert(st.body.required === true && st.body.entitled === false, "flag on: pass-status required, not entitled");
r = await call("pass-status", { eventId: EV1 }, { host: false });
assert(r.status === 401, "pass-status needs the host key");

// 3) verify: not configured / bad input
r = await call("pass-verify", { eventId: EV1, purchaseToken: "tok-evt1-aaaaaaaaaaaaaaaa", productId: "video_pass_event" });
assert(r.status === 503 && r.body.code === "play_not_configured", "no service account yet -> 503 play_not_configured (client keeps the token pending)");
Deno.env.set("GOOGLE_PLAY_SA_JSON", SA);
r = await call("pass-verify", { eventId: EV1, purchaseToken: "x", productId: "video_pass_event" });
assert(r.status === 400, "malformed token rejected");
r = await call("pass-verify", { eventId: EV1, purchaseToken: "tok-evt1-aaaaaaaaaaaaaaaa", productId: "other" });
assert(r.status === 400, "wrong product id rejected");
r = await call("pass-verify", { eventId: EV1, purchaseToken: "tok-evt1-aaaaaaaaaaaaaaaa", productId: "video_pass_event" }, { host: false });
assert(r.status === 401, "pass-verify needs the host key");
r = await call("pass-verify", { eventId: crypto.randomUUID(), purchaseToken: "tok-evt1-aaaaaaaaaaaaaaaa", productId: "video_pass_event" });
assert(r.status === 400 && r.body.code === "event_not_registered", "unregistered event rejected");
r = await call("pass-verify", { eventId: EV1, purchaseToken: "tok-unknown-aaaaaaaaaaaaaaaa", productId: "video_pass_event" });
assert(r.status === 400 && r.body.code === "invalid_purchase", "token Google does not know -> invalid_purchase");

// 4) pending / mismatch / cancelled
play.purchases.set("tok-pending-aaaaaaaaaaaaaaaa", goodPurchase(EV1, { purchaseStateContext: { purchaseState: "PENDING" } }));
r = await call("pass-verify", { eventId: EV1, purchaseToken: "tok-pending-aaaaaaaaaaaaaaaa", productId: "video_pass_event" });
assert(r.body.code === "pending" && tables.video_passes.length === 0, "pending payment grants nothing");
play.purchases.set("tok-forEV2-aaaaaaaaaaaaaaaa", goodPurchase(EV2));
r = await call("pass-verify", { eventId: EV1, purchaseToken: "tok-forEV2-aaaaaaaaaaaaaaaa", productId: "video_pass_event" });
assert(r.status === 400 && r.body.code === "event_mismatch" && tables.video_passes.length === 0, "token bought for event 2 cannot unlock event 1");
assert(play.consumed.length === 0, "nothing consumed for rejected purchases");

// 5) happy path
play.purchases.set("tok-evt1-aaaaaaaaaaaaaaaa", goodPurchase(EV1));
r = await call("pass-verify", { eventId: EV1, purchaseToken: "tok-evt1-aaaaaaaaaaaaaaaa", productId: "video_pass_event" });
assert(r.status === 200 && r.body.entitled === true && r.body.consumed === true, "valid purchase -> entitled and consumed server-side");
assert(play.consumed.includes("tok-evt1-aaaaaaaaaaaaaaaa"), "server consumed the token with Google Play");
assert(tables.video_passes.length === 1 && tables.video_passes[0].purchase_token_hash === await sha256Hex("tok-evt1-aaaaaaaaaaaaaaaa"), "row stored with token HASH only");
assert(!JSON.stringify(tables.video_passes).includes("tok-evt1-aaaaaaaaaaaaaaaa"), "raw purchase token is never stored");
assert(tables.video_passes[0].order_id === "GPA.0000-1111-2222-33333" && tables.video_passes[0].consumed === true, "order id + consumed recorded");
st = await call("pass-status", { eventId: EV1 });
assert(st.body.required === true && st.body.entitled === true, "pass-status: entitled");
r = await call("token-issue", { eventId: EV1, guestId: "guest-00000003" });
assert(r.status === 200 && r.body.token, "flag on + pass: token-issue allowed");
r = await call("upload-init", { token: r.body.token, mime: "video/webm", size: 1000 }, { host: false });
assert(r.status !== 402, "flag on + pass: upload-init not gated");
r = await call("token-issue", { eventId: EV2, guestId: "guest-00000004" });
assert(r.status === 402, "pass is per event: event 2 still locked");

// 6) idempotency / replay / duplicates
const before = play.consumed.length;
r = await call("pass-verify", { eventId: EV1, purchaseToken: "tok-evt1-aaaaaaaaaaaaaaaa", productId: "video_pass_event" });
assert(r.status === 200 && r.body.already === true && tables.video_passes.length === 1 && play.consumed.length === before, "replaying the same token is idempotent");
r = await call("pass-verify", { eventId: EV2, purchaseToken: "tok-evt1-aaaaaaaaaaaaaaaa", productId: "video_pass_event" });
assert(r.status === 409 && r.body.code === "token_used", "same token cannot unlock a different event");
play.purchases.set("tok-dup-aaaaaaaaaaaaaaaaaaa", goodPurchase(EV1, { orderId: "GPA.dup" }));
r = await call("pass-verify", { eventId: EV1, purchaseToken: "tok-dup-aaaaaaaaaaaaaaaaaaa", productId: "video_pass_event" });
assert(r.status === 409 && r.body.code === "already_entitled" && !play.consumed.includes("tok-dup-aaaaaaaaaaaaaaaaaaa"), "duplicate purchase for an entitled event is NOT consumed (Play auto-refunds in 3 days)");

// 7) second event, second purchase (consumable => buyable again)
play.purchases.set("tok-evt2-aaaaaaaaaaaaaaaa", goodPurchase(EV2, { orderId: "GPA.second" }));
r = await call("pass-verify", { eventId: EV2, purchaseToken: "tok-evt2-aaaaaaaaaaaaaaaa", productId: "video_pass_event" });
assert(r.status === 200 && r.body.entitled && tables.video_passes.length === 2, "second event gets its own pass");

// 8) another host cannot see or use someone else's pass
const OTHER = "chg_host_" + "b".repeat(40);
tables.hosts.push({ id: crypto.randomUUID(), secret_hash: await sha256Hex(OTHER), google_refresh_enc: null });
const res = await handle(new Request("http://fake.supabase/functions/v1/pass-status", { method: "POST", headers: { "content-type": "application/json", "x-host-key": OTHER, origin: "https://localhost" }, body: JSON.stringify({ eventId: EV1 }) }), "pass-status");
const body = await res.json();
assert(body.entitled === false, "another host does not inherit an event's entitlement");

// 9) Play API outage is retryable (502), not a permanent failure
play.purchases.set("tok-boom-aaaaaaaaaaaaaaaaa", goodPurchase(EV1));
tables.video_passes.length = 0; // fresh event state for this check
const origFetch = globalThis.fetch;
globalThis.fetch = (async (i: any, init?: any) => {
  const u = new URL(typeof i === "string" ? i : i instanceof URL ? i.href : i.url);
  if (u.host === "androidpublisher.googleapis.com") return new Response("upstream down", { status: 503 });
  return origFetch(i, init);
}) as typeof fetch;
r = await call("pass-verify", { eventId: EV1, purchaseToken: "tok-boom-aaaaaaaaaaaaaaaaa", productId: "video_pass_event" });
assert(r.status === 502 && r.body.code === "play_unavailable", "Play outage -> 502 play_unavailable (client retries later)");
globalThis.fetch = origFetch;

console.log("pass-edge-test: all passed");
