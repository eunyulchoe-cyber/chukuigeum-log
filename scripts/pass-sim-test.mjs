// Simulates the Android WebView with a mocked Google Play (NativePurchases) and mocked Edge Functions to verify the
// 영상 이용권 paywall UX end to end, and writes PNG screenshots. Usage: npm run build && node scripts/pass-sim-test.mjs [outDir]
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const shots = process.argv[2] || "/workspace/majirok-play/billing";
mkdirSync(shots, { recursive: true });
const dist = path.join(root, "dist");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json", ".json": "application/json" };
const server = createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  let f = path.join(dist, p);
  if (!existsSync(f) || statSync(f).isDirectory()) f = path.join(dist, "index.html");
  res.writeHead(200, { "content-type": types[path.extname(f)] || "application/octet-stream" });
  res.end(readFileSync(f));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const BASE = `http://127.0.0.1:${server.address().port}/`;
const capacitorRuntime = readFileSync(path.join(root, "native/node_modules/@capacitor/core/dist/capacitor.js"), "utf8");
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox", "--disable-dev-shm-usage"] });

const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
const j = (o, status = 200) => ({ status, contentType: "application/json", headers: CORS, body: JSON.stringify(o) });

/** One simulated phone/tablet. `native` mocks the Capacitor bridge + Google Play; server state is shared via `srv`. */
async function makeApp({ native, viewport, srv }) {
  const ctx = await browser.newContext({ viewport, locale: "ko-KR", timezoneId: "Asia/Seoul", deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  page.on("pageerror", (e) => console.log("pageerror", e.message));
  if (native) {
    await page.addInitScript(() => {
      window.__calls = [];
      window.__play = { products: sessionStorage.getItem("noProducts") ? [] : [{ identifier: "video_pass_event", title: "영상 이용권", price: 4900, priceString: "₩4,900", currencyCode: "KRW" }], purchase: "ok", unfinished: [], billing: true };
      window.androidBridge = { postMessage() {} };
      const hdr = (name, ...ms) => ({ name, methods: ms.map((m) => ({ name: m, rtype: "promise" })).concat([{ name: "addListener", rtype: "callback" }, { name: "removeListener", rtype: "promise" }]) });
      window.Capacitor = {
        PluginHeaders: [
          hdr("NativePurchases", "configure", "isBillingSupported", "getProducts", "purchaseProduct", "getUnfinishedTransactions", "consumePurchase"),
          hdr("AdMob", "initialize", "requestConsentInfo", "showConsentForm", "showBanner", "removeBanner", "prepareInterstitial", "showInterstitial"),
          hdr("Share", "share"), hdr("Filesystem", "writeFile"), hdr("Browser", "open", "close"), hdr("App", "getLaunchUrl"),
        ],
        nativePromise(plugin, method, opts) {
          window.__calls.push({ plugin, method, opts: JSON.parse(JSON.stringify(opts ?? {})) });
          const P = window.__play;
          if (plugin === "NativePurchases") {
            if (method === "isBillingSupported") return Promise.resolve({ isBillingSupported: P.billing });
            if (method === "getProducts") return Promise.resolve({ products: P.products });
            if (method === "getUnfinishedTransactions") return Promise.resolve({ transactions: P.unfinished });
            if (method === "purchaseProduct") {
              if (P.purchase === "cancel") return Promise.reject(Object.assign(new Error("Purchase is not purchased"), { code: "USER_CANCELED" }));
              return Promise.resolve({ transactionId: "tok-" + opts.appAccountToken + "-aaaaaaaaaaaaaaaa", purchaseToken: "tok-" + opts.appAccountToken + "-aaaaaaaaaaaaaaaa", orderId: "GPA.1", productIdentifier: opts.productIdentifier, appAccountToken: opts.appAccountToken });
            }
            return Promise.resolve({});
          }
          if (method === "requestConsentInfo") return Promise.resolve({ status: "NOT_REQUIRED", canRequestAds: true });
          if (method === "getLaunchUrl") return Promise.resolve({});
          return Promise.resolve({});
        },
        nativeCallback() { return "cb" + Math.random(); },
      };
    });
    await page.addInitScript(readFileSync(path.join(root, "native/node_modules/@capacitor/core/dist/capacitor.js"), "utf8"));
  }
  // mocked Edge Functions
  await page.route("**/functions/v1/**", async (r) => {
    const req = r.request();
    const name = new URL(req.url()).pathname.split("/").pop();
    if (req.method() === "OPTIONS") return r.fulfill({ status: 204, headers: CORS });
    const body = req.postData() ? JSON.parse(req.postData()) : {};
    srv.log.push({ name, body });
    if (name === "host-bootstrap") return r.fulfill(j({ ok: true, hostId: "h1", hostSecret: "chg_host_test", reused: false, googleConnected: srv.googleConnected, googleEmail: srv.googleConnected ? "host@example.com" : null }));
    if (name === "drive-status") return r.fulfill(j({ ok: true, googleConnected: srv.googleConnected, googleEmail: null, googleConfigured: true, oauthRedirectUri: null }));
    if (name === "event-register") return r.fulfill(j({ ok: true, eventId: body.eventId, folderReady: true, googleConnected: srv.googleConnected }));
    if (name === "pass-status") {
      if (srv.passStatusHttp) return r.fulfill(j({ ok: false, error: "not found" }, srv.passStatusHttp));
      return r.fulfill(j({ ok: true, required: srv.required, entitled: srv.entitled.has(body.eventId), productId: "video_pass_event" }));
    }
    if (name === "pass-verify") {
      if (srv.verifyFail) return r.fulfill(j({ ok: false, error: "x", code: srv.verifyFail.code }, srv.verifyFail.status));
      srv.entitled.add(body.eventId);
      return r.fulfill(j({ ok: true, entitled: true, consumed: srv.consumed }));
    }
    if (name === "token-issue") return r.fulfill(j({ ok: true, token: "chg_up_x", uploadUrl: "https://example.com/#/u/chg_up_x", expiresAt: new Date().toISOString() }));
    if (name === "event-videos") return r.fulfill(j({ ok: true, videos: [] }));
    return r.fulfill(j({ ok: true }));
  });
  return { ctx, page };
}

const calls = (page, plugin, method) => page.evaluate(([a, b]) => window.__calls.filter((c) => c.plugin === a && (!b || c.method === b)), [plugin, method]);
async function pin(page, d) { for (const k of d) await page.locator(".key", { hasText: new RegExp(`^${k}$`) }).click(); }
async function seed(page, id, type, date, name) {
  await page.evaluate(async ([id, type, date, name]) => {
    const enc = new TextEncoder().encode(`chukuigeum:v1:${id}:1234`);
    const buf = await crypto.subtle.digest("SHA-256", enc);
    const pinHash = [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
    const now = new Date().toISOString();
    await new Promise((res, rej) => {
      const r = indexedDB.open("chukuigeum", 2);
      r.onsuccess = () => {
        const db = r.result;
        const tx = db.transaction(["events", "guests"], "readwrite");
        tx.objectStore("events").put({ id, name, type, date, amountButtons: [50000], relationButtons: ["친구"], pinHash, createdAt: now, updatedAt: now });
        tx.objectStore("guests").put({ id: id + "-g1", eventId: id, name: "홍길동", relation: "친구", amount: 50000, memo: "", createdAt: now, updatedAt: now, history: [], hasVideo: false });
        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error);
      };
      r.onerror = () => rej(r.error);
    });
  }, [id, type, date, name]);
}
async function openAdmin(page, id) {
  await page.goto(`${BASE}#/e/${id}/admin`);
  await page.reload();
  await page.locator(".key, :text('엑셀 내려받기')").first().waitFor();
  if (await page.locator(".key").count()) await pin(page, "1234");
  await page.getByText("엑셀 내려받기").waitFor();
  await page.waitForTimeout(900);
}
const newSrv = (over = {}) => ({ log: [], required: true, entitled: new Set(), googleConnected: true, consumed: true, ...over });
const logOf = (srv, name) => srv.log.filter((l) => l.name === name);
async function boot(app) {
  await app.page.goto(BASE + "#/");
  await app.page.waitForTimeout(2500);
}
const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" });

// ======================= A) Android app, flag ON =======================
{
  const srv = newSrv();
  const app = await makeApp({ native: true, viewport: { width: 1024, height: 768 }, srv });
  const page = app.page;
  await boot(app);
  await seed(page, "wed-pass-01", "결혼", "2020-05-01", "김민준 · 김서연 결혼식");
  await seed(page, "fun-pass-01", "부의", "2020-05-01", "고 김민준 님 장례");

  await openAdmin(page, "wed-pass-01");
  const card = page.locator(".pass-card");
  await card.waitFor();
  assert.match(await card.innerText(), /영상 이용권/);
  assert.equal(await page.locator(".pass-was").innerText(), "9,900원");
  assert.equal(await page.locator(".pass-now").innerText(), "₩4,900", "price string comes from Play product details");
  assert.match(await card.innerText(), /출시 기념가/);
  assert.match(await card.innerText(), /광고 제거/);
  assert.equal(await page.getByRole("button", { name: "구매 복원" }).count(), 1);
  assert.equal(await page.getByText("구글 드라이브 연결").count(), 0, "Drive card is replaced by the paywall while locked");
  assert.ok(await page.locator(".pass-was").evaluate((el) => getComputedStyle(el).textDecorationLine.includes("line-through")), "list price is crossed out");
  console.log("ok  admin: paywall shows 9,900원 crossed, Play price, what's included, restore");
  await page.screenshot({ path: path.join(shots, "paywall-admin-tablet.png"), fullPage: false });
  await card.screenshot({ path: path.join(shots, "paywall-card-wedding.png") });

  // cancel => silent, still locked
  await page.evaluate(() => (window.__play.purchase = "cancel"));
  await page.getByRole("button", { name: /이용권 구매/ }).click();
  await page.waitForTimeout(600);
  assert.equal(await page.locator(".pass-card .callout.warn").count(), 0, "user cancel shows no error");
  assert.equal(logOf(srv, "pass-verify").length, 0);
  console.log("ok  cancelling the Play sheet is silent and verifies nothing");

  // server unreachable after payment => pending + calm message; restore finishes it
  await page.evaluate(() => (window.__play.purchase = "ok"));
  srv.verifyFail = { status: 502, code: "play_unavailable" };
  srv.consumed = false; // make the server answer "not consumed" so the client fallback consume is exercised
  await page.getByRole("button", { name: /이용권 구매/ }).click();
  await page.locator(".pass-card .callout.warn").waitFor();
  assert.match(await page.locator(".pass-card .callout.warn").innerText(), /결제는 완료/);
  const buyCall = (await calls(page, "NativePurchases", "purchaseProduct")).at(-1);
  assert.equal(buyCall.opts.productIdentifier, "video_pass_event");
  assert.equal(buyCall.opts.productType, "inapp");
  assert.equal(buyCall.opts.appAccountToken, "wed-pass-01", "event id bound to the purchase (obfuscated account id)");
  assert.equal(buyCall.opts.autoAcknowledgePurchases, false, "not acknowledged until the server verified");
  assert.equal(await page.evaluate(() => localStorage.getItem("majirok:adfree:wed-pass-01")), null);
  assert.match(await page.evaluate(() => localStorage.getItem("majirok:pass-pending")), /wed-pass-01/);
  console.log("ok  paid but server down: token kept pending, host told to restore, no entitlement yet");
  await page.screenshot({ path: path.join(shots, "paywall-pending.png") });

  srv.verifyFail = null;
  await page.getByRole("button", { name: "구매 복원" }).click();
  await page.getByText("영상 이용권 사용 중").waitFor();
  assert.equal(await page.locator(".pass-card").count(), 0);
  assert.equal(await page.evaluate(() => localStorage.getItem("majirok:pass-pending")), "[]");
  assert.equal(await page.evaluate(() => localStorage.getItem("majirok:adfree:wed-pass-01")), "1", "pass also removes ads for this event");
  assert.equal(await page.evaluate(() => localStorage.getItem("majirok:videopass:wed-pass-01")), "1");
  assert.ok((await calls(page, "NativePurchases", "consumePurchase")).length >= 1, "client consumes when the server could not");
  assert.ok(await page.getByText("구글 드라이브 연결").count() >= 1, "Drive card is back once entitled");
  console.log("ok  restore: verified, pending cleared, ad-free + video unlocked, Drive card returns");
  await page.screenshot({ path: path.join(shots, "after-purchase-admin.png") });

  // reception on a locked event: no QR / filming, no paywall, quiet note only
  await page.goto(`${BASE}#/e/fun-pass-01`);
  await page.waitForTimeout(1500);
  assert.equal(await page.locator(".pass-card").count(), 0, "no paywall on reception");
  assert.equal(await page.getByRole("button", { name: "태블릿으로 촬영" }).count(), 0, "no tablet filming while locked");
  assert.equal(await page.getByText("손님에게 보여 주기").count(), 0);
  assert.ok(await page.getByText("영상 받기는 관리자 화면에서 켤 수 있습니다.").count() >= 1);
  assert.equal(logOf(srv, "token-issue").length, 0, "no upload token requested for a locked event");
  assert.ok(!(await page.content()).includes("4,900"), "no price on reception");
  console.log("ok  reception (locked): no QR, no filming, no price, just a quiet note; no token-issue call");
  await page.screenshot({ path: path.join(shots, "reception-locked.png") });

  // entitled event shows QR again on reception
  await page.goto(`${BASE}#/e/wed-pass-01`);
  await page.waitForTimeout(1800);
  assert.ok(await page.getByRole("button", { name: "태블릿으로 촬영" }).count() >= 1, "entitled event: tablet filming available");
  assert.ok(logOf(srv, "token-issue").length >= 1);
  console.log("ok  reception (entitled): QR + tablet filming available");

  // 조사 wording
  await openAdmin(page, "fun-pass-01");
  await page.locator(".pass-card").waitFor();
  const mt = await page.locator(".pass-card").innerText();
  assert.match(mt, /조문 영상 받기/);
  assert.doesNotMatch(mt, /축하|기념/);
  console.log("ok  조사 event: calm wording (no 축하/기념)");
  await page.screenshot({ path: path.join(shots, "paywall-admin-mourning-tablet.png") });
  await app.ctx.close();
}

// ======================= B) phone screenshots =======================
{
  const srv = newSrv();
  const app = await makeApp({ native: true, viewport: { width: 390, height: 844 }, srv });
  await boot(app);
  await seed(app.page, "wed-pass-02", "결혼", "2020-05-01", "김민준 · 김서연 결혼식");
  await seed(app.page, "fun-pass-02", "부의", "2020-05-01", "고 김민준 님 장례");
  await openAdmin(app.page, "wed-pass-02");
  await app.page.locator(".pass-card").scrollIntoViewIfNeeded();
  await app.page.locator(".pass-card").screenshot({ path: path.join(shots, "paywall-phone-wedding.png") });
  await openAdmin(app.page, "fun-pass-02");
  await app.page.locator(".pass-card").scrollIntoViewIfNeeded();
  await app.page.locator(".pass-card").screenshot({ path: path.join(shots, "paywall-phone-mourning.png") });
  // Play can't supply the product (not created yet / offline): disabled-style retry, no buy button
  await app.page.evaluate(() => sessionStorage.setItem("noProducts", "1"));
  await openAdmin(app.page, "wed-pass-02");
  await app.page.locator(".pass-card .callout.warn").waitFor();
  assert.equal(await app.page.getByRole("button", { name: /이용권 구매/ }).count(), 0);
  console.log("ok  Play product missing: no buy button, retry offered");
  await app.page.locator(".pass-card").screenshot({ path: path.join(shots, "paywall-phone-unavailable.png") });
  await app.ctx.close();
}

// ======================= C) flag OFF (default) = today's behaviour =======================
{
  const srv = newSrv({ required: false });
  const app = await makeApp({ native: true, viewport: { width: 1024, height: 768 }, srv });
  await boot(app);
  await seed(app.page, "wed-free-01", "결혼", "2020-05-01", "무료 결혼식");
  await openAdmin(app.page, "wed-free-01");
  assert.equal(await app.page.locator(".pass-card").count(), 0);
  assert.ok(await app.page.getByText("구글 드라이브 연결").count() >= 1);
  assert.equal(await app.page.getByText("영상 이용권 사용 중").count(), 0);
  await app.page.goto(`${BASE}#/e/wed-free-01`);
  await app.page.waitForTimeout(1500);
  assert.ok(await app.page.getByRole("button", { name: "태블릿으로 촬영" }).count() >= 1, "flag off: filming available");
  assert.equal(await app.page.evaluate(() => localStorage.getItem("majirok:adfree:wed-free-01")), null, "flag off: no accidental ad-free");
  console.log("ok  flag OFF: no paywall, Drive card + QR + filming exactly as before");
  await app.ctx.close();
}
// C2) function not deployed yet (404) behaves like flag off
{
  const srv = newSrv({ passStatusHttp: 404 });
  const app = await makeApp({ native: true, viewport: { width: 1024, height: 768 }, srv });
  await boot(app);
  await seed(app.page, "wed-free-02", "결혼", "2020-05-01", "미배포 결혼식");
  await openAdmin(app.page, "wed-free-02");
  assert.equal(await app.page.locator(".pass-card").count(), 0);
  console.log("ok  pass-status 404 (not deployed): treated as flag off");
  await app.ctx.close();
}

// ======================= D) web / PWA, flag ON =======================
{
  const srv = newSrv();
  const app = await makeApp({ native: false, viewport: { width: 1024, height: 768 }, srv });
  await boot(app);
  await seed(app.page, "wed-web-001", "결혼", "2020-05-01", "웹 결혼식");
  await openAdmin(app.page, "wed-web-001");
  await app.page.locator(".pass-card").waitFor();
  assert.match(await app.page.locator(".pass-card").innerText(), /Android 앱/);
  assert.equal(await app.page.getByRole("button", { name: /이용권 구매/ }).count(), 0, "web cannot pay");
  console.log("ok  web with flag on: tells the host to buy in the Android app, no buy button");
  await app.page.screenshot({ path: path.join(shots, "paywall-web-app-only.png") });
  await app.ctx.close();
}

await browser.close();
server.close();
console.log("pass-sim-test: all passed");
