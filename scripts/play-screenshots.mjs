// Play Store screenshots (phone / 7" tablet / 10" tablet) from the built web app with demo data.
// Usage: npm run build && node scripts/play-screenshots.mjs [outDir=/workspace/majirok-play/screenshots]
import { chromium } from "playwright-core";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const out = process.argv[2] || "/workspace/majirok-play/screenshots";
mkdirSync(out, { recursive: true });
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json" };
const server = createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  let f = path.join(dist, p);
  if (!existsSync(f) || statSync(f).isDirectory()) f = path.join(dist, "index.html");
  res.writeHead(200, { "content-type": types[path.extname(f)] || "application/octet-stream" });
  res.end(readFileSync(f));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const BASE = `http://127.0.0.1:${server.address().port}/`;

const profiles = {
  phone: { viewport: { width: 360, height: 640 }, dpr: 3, w: 1080, h: 1920 },
  tablet7: { viewport: { width: 600, height: 960 }, dpr: 2, w: 1200, h: 1920 },
  tablet10: { viewport: { width: 1280, height: 800 }, dpr: 2, w: 2560, h: 1600 },
};
const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" });
const NAMES = [["김하준", "친구", 100000], ["이서연", "직장", 50000], ["박지훈", "친척", 300000], ["최유진", "친구", 100000], ["정민재", "이웃", 50000], ["강다은", "직장", 100000], ["윤서진", "친구", 200000], ["한도윤", "친척", 500000], ["오지민", "직장", 50000], ["신예린", "친구", 100000]];

async function pinHash(id) {
  const crypto = await import("node:crypto");
  return crypto.createHash("sha256").update(`chukuigeum:v1:${id}:1234`).digest("hex");
}
async function seed(page, ev, guests) {
  const pinHashV = await pinHash(ev.id);
  await page.evaluate(async ([ev, guests, pinHashV]) => {
    const now = Date.now();
    await new Promise((res, rej) => {
      const r = indexedDB.open("chukuigeum", 2);
      r.onsuccess = () => {
        const db = r.result;
        const tx = db.transaction(["events", "guests"], "readwrite");
        tx.objectStore("events").put({ ...ev, amountButtons: ev.type === "부의" ? [30000, 50000, 100000] : [50000, 100000, 200000, 300000, 500000], relationButtons: ["친구", "직장", "친척", "이웃", "기타"], pinHash: pinHashV, createdAt: new Date(now).toISOString(), updatedAt: new Date(now).toISOString() });
        guests.forEach(([name, relation, amount], i) => {
          const t = new Date(now - (guests.length - i) * 4 * 60000).toISOString();
          tx.objectStore("guests").put({ id: `${ev.id}-g${i}`, eventId: ev.id, name, relation, amount, memo: "", createdAt: t, updatedAt: t, history: [], hasVideo: i % 3 === 0 });
        });
        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error);
      };
      r.onerror = () => rej(r.error);
    });
  }, [ev, guests, pinHashV]);
}

const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox", "--disable-dev-shm-usage"] });
for (const [name, pr] of Object.entries(profiles)) {
  const ctx = await browser.newContext({ viewport: pr.viewport, deviceScaleFactor: pr.dpr, locale: "ko-KR", timezoneId: "Asia/Seoul", isMobile: name === "phone", hasTouch: name !== "tablet10" });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  const shot = async (n) => { await page.waitForTimeout(700); await page.screenshot({ path: path.join(out, `${name}-${n}.png`) }); console.log("wrote", `${name}-${n}.png`); };

  await page.goto(BASE + "#/");
  await page.waitForTimeout(3200); // splash
  await page.waitForTimeout(500);
  await shot("1-onboarding");
  // skip the onboarding, show empty Home
  const skip = page.getByRole("button", { name: /건너뛰기|나중에|시작/ }).first();
  if (await skip.count()) await skip.click().catch(() => undefined);

  await seed(page, { id: "demo-wed", name: "김민준 · 김서연 결혼식", type: "결혼", date: today }, NAMES);
  await seed(page, { id: "demo-dol", name: "도윤이 돌잔치", type: "돌", date: "2026-10-18" }, NAMES.slice(0, 6));
  await seed(page, { id: "demo-fun", name: "故 이정수 님 장례", type: "부의", date: "2026-09-02" }, NAMES.slice(0, 7));
  await page.goto(BASE + "#/");
  await page.reload();
  await page.waitForTimeout(800);
  await shot("2-home");

  await page.goto(BASE + "#/e/demo-wed");
  await page.waitForTimeout(600);
  await page.getByPlaceholder("손님 이름").fill("윤하늘");
  await page.locator(".pad-grid").nth(0).locator("button").nth(1).click();
  await page.locator(".pad-grid").nth(1).locator("button").nth(1).click();
  await shot("3-reception");

  await page.evaluate(() => sessionStorage.setItem("chukuigeum-admin:demo-wed", "1"));
  await page.goto(BASE + "#/e/demo-wed/admin");
  await page.reload();
  await page.waitForTimeout(900);
  await shot("4-ledger");

  await page.goto(BASE + "#/e/demo-fun");
  await page.waitForTimeout(600);
  await page.getByPlaceholder("손님 이름").fill("김도현");
  await page.locator(".pad-grid").nth(0).locator("button").nth(0).click();
  await page.locator(".pad-grid").nth(1).locator("button").nth(1).click();
  await shot("5-funeral");
  await ctx.close();
}
await browser.close();
server.close();
