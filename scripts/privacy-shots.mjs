import { chromium } from "playwright-core";
import fs from "fs";
import path from "path";

const BASE = process.env.BASE_URL || "http://127.0.0.1:8892";
const shots = "/workspace/chukuigeum-app/shots";
fs.mkdirSync(shots, { recursive: true });

const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome",
  args: [
    "--no-sandbox",
    "--disable-dev-shm-usage",
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
  ],
});

const context = await browser.newContext({
  viewport: { width: 430, height: 932 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  locale: "ko-KR",
  timezoneId: "Asia/Seoul",
  serviceWorkers: "block",
  permissions: ["camera"],
});
await context.addInitScript(() => {
  try {
    sessionStorage.setItem("maum:splash-seen", "1");
    localStorage.setItem("maum:onboarded", "1");
  } catch {}
});

const page = await context.newPage();

async function clickPin(digits) {
  for (const d of digits.split("")) {
    await page.locator(".key", { hasText: new RegExp(`^${d}$`) }).click();
  }
}

function assertNoAmounts(label, text) {
  if (/[0-9],000원/.test(text) || /[0-9]+만/.test(text) || text.includes("축의금") || text.includes("부의금")) {
    throw new Error(`${label} leaked amount: ${text.slice(0, 400)}`);
  }
}

await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
await page.getByText("맞이록").first().waitFor();
await page.getByRole("link", { name: /행사 만들기|첫 행사 만들기/ }).first().click();
await page.getByRole("button", { name: "결혼", exact: true }).click();
await page.getByPlaceholder("예: 김민준 · 김서연 결혼식").fill("김민준 · 김서연 결혼식");
await page.getByRole("button", { name: "다음, 관리자 비밀번호" }).click();
await page.getByText("관리자 비밀번호를 정하세요").waitFor();
await clickPin("1234");
await page.getByRole("button", { name: "다음", exact: true }).click();
await page.getByText("한 번 더 입력해 주세요").waitFor();
await clickPin("1234");
await page.getByRole("button", { name: "행사 만들기" }).click();
await page.getByPlaceholder("손님 이름").waitFor();

await page.getByPlaceholder("손님 이름").fill("이서준");
await page.locator("section.card button.pad", { hasText: /^친구$/ }).click();
await page.locator("section.card button.pad", { hasText: /^50만$/ }).click();
await page.locator("button.confirm").click();
await page.getByText("1건").waitFor();
await page.getByText("이서준 님 축하 영상 QR").waitFor();

// Guest-facing QR (opaque full screen: name + 축하 영상 + code only)
await page.getByRole("button", { name: "손님에게 보여 주기" }).click();
await page.locator(".qr-present").waitFor();
await page.evaluate(() => document.fonts && document.fonts.ready);
await page.waitForTimeout(250);
const qrText = await page.locator(".modal-back.is-cover").innerText();
assertNoAmounts("qr cover", qrText);
await page.screenshot({ path: path.join(shots, "privacy-qr-card.png") });
console.log("shot privacy-qr-card.png");

await page.getByRole("button", { name: "닫기" }).click();
await page.locator(".qr-present").waitFor({ state: "detached" });

// Tablet filming modal
await page.getByRole("button", { name: "태블릿으로 촬영" }).click();
await page.locator(".record-modal").waitFor();
await page.getByRole("heading", { name: "이서준 님 축하 영상" }).waitFor();
await page.evaluate(() => document.fonts && document.fonts.ready);
await page.waitForTimeout(400);
const recText = await page.locator(".modal-back.is-cover").innerText();
assertNoAmounts("filming modal", recText);
if (!recText.includes("이서준") || !recText.includes("축하 영상")) {
  throw new Error("filming modal missing name/wording: " + recText);
}
await page.screenshot({ path: path.join(shots, "privacy-filming.png") });
console.log("shot privacy-filming.png");
await page.getByRole("button", { name: "닫기" }).click();

// Guest recording page via #/g/ link (same device would have IDB; data is stripped)
const guestHref = await page.locator(".qr-card").evaluate(() => {
  const img = document.querySelector(".qr-card img");
  return img?.alt || "";
});
// Open the fallback guest route from the last saved path in the QR caption isn't a URL.
// Reconstruct from the reception URL.
const recUrl = page.url();
const evMatch = recUrl.match(/#\/e\/([^/?]+)/);
if (!evMatch) throw new Error("no event id in " + recUrl);
// Need guest id — navigate using a page evaluation against IndexedDB is heavy.
// Click is not available. Read QR canvas? Easier: use locator not. Parse from generated qr is image.
// Look up guest id from indexedDB in the page.
const guestId = await page.evaluate(async (eventId) => {
  const dbp = indexedDB.open("chukuigeum");
  // app db name may differ; try listing
  return eventId;
}, evMatch[1]);

const dbNameGuess = await page.evaluate(async () => {
  if (!indexedDB.databases) return [];
  return (await indexedDB.databases()).map((d) => d.name);
});
console.log("idb", dbNameGuess);
const ids = await page.evaluate(async () => {
  const dbs = indexedDB.databases ? await indexedDB.databases() : [];
  const names = dbs.map((d) => d.name).filter(Boolean);
  const tryNames = names.length ? names : ["chukuigeum", "chukuigeum-app", "maum", "맞이록"];
  for (const name of tryNames) {
    const rows = await new Promise((resolve) => {
      const req = indexedDB.open(name);
      req.onerror = () => resolve(null);
      req.onsuccess = () => {
        const db = req.result;
        const storeNames = [...db.objectStoreNames];
        const store = storeNames.find((s) => /guest/i.test(s)) || storeNames[0];
        if (!store) { db.close(); resolve(null); return; }
        const tx = db.transaction(store, "readonly");
        const getAll = tx.objectStore(store).getAll();
        getAll.onsuccess = () => { const v = getAll.result; db.close(); resolve({ store, storeNames, v }); };
        getAll.onerror = () => { db.close(); resolve(null); };
      };
    });
    if (rows) return rows;
  }
  return null;
});
console.log("guests store", ids && ids.store, ids && ids.storeNames, ids && ids.v && ids.v.map((g) => ({ id: g.id, name: g.name, amount: g.amount })));
const eventId = evMatch[1];
const guest = ids?.v?.find((g) => g.name === "이서준") || ids?.v?.[0];
if (!guest) throw new Error("guest not in idb");
await page.goto(`${BASE}/#/g/${eventId}/${guest.id}`, { waitUntil: "networkidle" });
await page.getByText("축하").first().waitFor();
await page.evaluate(() => document.fonts && document.fonts.ready);
await page.waitForTimeout(400);
const guestText = await page.locator("body").innerText();
assertNoAmounts("guest page", guestText);
if (guestText.includes("친구")) throw new Error("guest page leaked relation");
await page.screenshot({ path: path.join(shots, "privacy-guest-record.png") });
console.log("shot privacy-guest-record.png");

await browser.close();
console.log("privacy-shots: done");
