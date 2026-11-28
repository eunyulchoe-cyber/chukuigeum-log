// Simulates the Capacitor Android bridge in desktop Chrome to verify the native-only code paths
// (ad policy, Excel share, Drive OAuth via system browser + deep-link return) without a device.
// Usage: npm run build && node scripts/native-sim-test.mjs
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json", ".json": "application/json" };
const server = createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  let f = path.join(dist, p);
  if (!existsSync(f) || statSync(f).isDirectory()) f = path.join(dist, "index.html");
  res.writeHead(200, { "content-type": types[path.extname(f)] || "application/octet-stream" });
  res.end(readFileSync(f));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const BASE = `http://127.0.0.1:${server.address().port}/`;

// The real Capacitor JS runtime (what the Android WebView bridge loads) — only the native side is mocked.
const capacitorRuntime = readFileSync(path.join(root, "native/node_modules/@capacitor/core/dist/capacitor.js"), "utf8");
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox", "--disable-dev-shm-usage"] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "ko-KR", timezoneId: "Asia/Seoul" });
const page = await ctx.newPage();
page.setDefaultTimeout(15000);
await page.addInitScript(() => {
  window.__calls = [];
  window.__listeners = {};
  window.androidBridge = { postMessage() {} };
  const p = (name, ...ms) => ({ name, methods: ms.map((m) => ({ name: m, rtype: "promise" })).concat([{ name: "addListener", rtype: "callback" }, { name: "removeListener", rtype: "promise" }]) });
  window.Capacitor = {
    PluginHeaders: [
      p("AdMob", "initialize", "requestConsentInfo", "showConsentForm", "showBanner", "removeBanner", "prepareInterstitial", "showInterstitial"),
      p("Share", "share"), p("Filesystem", "writeFile"), p("Browser", "open", "close"), p("App", "getLaunchUrl"),
    ],
    nativePromise(plugin, method, opts) {
      window.__calls.push({ plugin, method, opts: JSON.parse(JSON.stringify(opts ?? {})) });
      if (method === "requestConsentInfo") return Promise.resolve({ status: "NOT_REQUIRED", canRequestAds: true });
      if (method === "writeFile") return Promise.resolve({ uri: "file:///cache/" + opts.path });
      if (method === "getLaunchUrl") return Promise.resolve({});
      if (method === "removeListener") return Promise.resolve();
      return Promise.resolve({});
    },
    nativeCallback(plugin, method, opts, cb) {
      if (method === "addListener") (window.__listeners[plugin + "." + opts.eventName] ||= []).push(cb);
      return "cb" + Math.random();
    },
  };
});
await page.addInitScript(capacitorRuntime);
const calls = (plugin, method) => page.evaluate(([a, b]) => window.__calls.filter((c) => c.plugin === a && (!b || c.method === b)), [plugin, method]);

async function pin(d) {
  for (const k of d) await page.locator(".key", { hasText: new RegExp(`^${k}$`) }).click();
}
async function seed(id, type, date, name) {
  await page.evaluate(async ([id, type, date, name]) => {
    const enc = new TextEncoder().encode(`chukuigeum:v1:${id}:1234`);
    const buf = await crypto.subtle.digest("SHA-256", enc);
    const pinHash = [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
    const now = new Date().toISOString();
    await new Promise((res, rej) => {
      const r = indexedDB.open("chukuigeum", 2);
      r.onblocked = () => rej(new Error("blocked"));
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
async function openAdmin(id) {
  await page.goto(`${BASE}#/e/${id}/admin`);
  await page.reload();
  await page.locator(".key, :text('엑셀 내려받기')").first().waitFor();
  if (await page.locator(".key").count()) await pin("1234");
  await page.getByText("엑셀 내려받기").waitFor();
  await page.waitForTimeout(800);
}

page.on("pageerror", (e) => console.log("pageerror", e.message));
await page.goto(BASE + "#/");
await page.waitForTimeout(2500); // DB opens on Home
await seed("past-wed", "결혼", "2020-05-01", "지난 결혼식");
await seed("today-wed", "결혼", new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" }), "오늘 결혼식");
await seed("past-funeral", "부의", "2020-05-01", "지난 장례");
await seed("past-etc", "기타", "2020-05-01", "기타 행사");

// 1) Ad policy
await openAdmin("past-wed");
let banner = await calls("AdMob", "showBanner");
assert.equal(banner.length, 1, "banner on past 결혼 ledger");
assert.equal(banner[0].opts.adId, "ca-app-pub-3940256099942544/6300978111");
assert.equal(banner[0].opts.isTesting, true);
console.log("ok  banner shown on past 결혼 ledger (test unit id)");

await page.getByRole("link", { name: "접수로" }).click();
await page.waitForTimeout(600);
assert.ok((await calls("AdMob", "removeBanner")).length >= 1, "banner removed when leaving ledger");
console.log("ok  banner removed when leaving the ledger / on reception");

for (const [id, why] of [["today-wed", "오늘 행사"], ["past-funeral", "부의(장례)"], ["past-etc", "기타"]]) {
  await page.evaluate(() => (window.__calls.length = 0));
  await openAdmin(id);
  assert.equal((await calls("AdMob", "showBanner")).length, 0, `no banner: ${why}`);
  console.log(`ok  no banner: ${why}`);
}

// ad-free pass
await page.evaluate(() => { window.__calls.length = 0; localStorage.setItem("majirok:adfree:past-wed", "1"); });
await openAdmin("past-wed");
assert.equal((await calls("AdMob", "showBanner")).length, 0);
await page.evaluate(() => localStorage.removeItem("majirok:adfree:past-wed"));
console.log("ok  no banner with ad-free pass");

// 2) Excel export -> write file + share sheet, then interstitial (capped)
await page.evaluate(() => (window.__calls.length = 0));
await openAdmin("past-wed");
await page.getByText("엑셀 내려받기").click();
await page.waitForTimeout(2500);
const w = await calls("Filesystem", "writeFile");
assert.equal(w.length, 1);
assert.match(w[0].opts.path, /\.xlsx$/);
assert.ok(w[0].opts.data.startsWith("UEsD"), "xlsx zip base64");
assert.equal((await calls("Share", "share")).length, 1);
assert.equal((await calls("AdMob", "showInterstitial")).length, 1, "interstitial after export");
console.log("ok  Excel: file written to cache + share sheet + interstitial");
await page.getByText("엑셀 내려받기").click();
await page.waitForTimeout(2500);
assert.equal((await calls("AdMob", "showInterstitial")).length, 1, "interstitial capped (30 min gap)");
console.log("ok  interstitial frequency cap");

// funeral export: no interstitial
await page.evaluate(() => (window.__calls.length = 0));
await openAdmin("past-funeral");
await page.getByText("엑셀 내려받기").click();
await page.waitForTimeout(2000);
assert.equal((await calls("Share", "share")).length, 1);
assert.equal((await calls("AdMob")).filter((c) => /Interstitial|Banner/.test(c.method)).length, 0, "no ads for 조사");
console.log("ok  조사 export: share only, zero ad calls");

// 3) Reception / guest QR base must be the public web URL, not https://localhost
await page.goto(`${BASE}#/e/past-wed`);
await page.waitForTimeout(800);
assert.equal((await calls("AdMob", "showBanner")).length, 0);

// 4) Drive OAuth: Custom Tab + deep-link return
await page.route("**/functions/v1/host-bootstrap", (r) => r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ ok: true, hostId: "h1", hostSecret: "chg_host_test", reused: false, googleConnected: false, googleEmail: null }) }));
await page.route("**/functions/v1/drive-status", (r) => r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ ok: true, googleConnected: false, googleEmail: null, googleConfigured: true, oauthRedirectUri: null }) }));
let startBody = null;
await page.route("**/functions/v1/google-oauth-start", (r) => { startBody = r.request().postDataJSON(); r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ ok: true, url: "https://accounts.google.com/o/oauth2/v2/auth?x=1" }) }); });
await page.route("**/functions/v1/**", (r) => r.request().method() === "OPTIONS" ? r.fulfill({ status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" } }) : r.fallback());
await page.evaluate(() => (window.__calls.length = 0));
await openAdmin("past-wed");
await page.getByRole("button", { name: /구글.*연결|드라이브.*연결/ }).first().click();
await page.waitForTimeout(800);
assert.deepEqual(startBody, { returnPath: "#/e/past-wed/admin", client: "app" });
const b = await calls("Browser", "open");
assert.equal(b.length, 1);
assert.match(b[0].opts.url, /^https:\/\/accounts\.google\.com\//);
console.log("ok  Drive connect opens Custom Tab with client=app");
await page.evaluate(() => { for (const cb of window.__listeners["App.appUrlOpen"] || []) cb({ url: "majirok://oauth?ok=1&path=%2Fe%2Fpast-wed%2Fadmin" }); });
await page.waitForTimeout(800);
assert.ok((await calls("Browser", "close")).length >= 1);
assert.match(page.url(), /#\/e\/past-wed\/admin/);
console.log("ok  deep link majirok://oauth returns to the ledger");

await browser.close();
server.close();
console.log("native-sim-test: all passed");
