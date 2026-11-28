import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const BASE = (process.env.BASE_URL || "http://127.0.0.1:8891").replace(/\/$/, "");
const shots = "/workspace/chukuigeum-app/shots";
fs.mkdirSync(shots, { recursive: true });

const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome",
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const context = await browser.newContext({
  viewport: { width: 430, height: 932 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  locale: "ko-KR",
  timezoneId: "Asia/Seoul",
  serviceWorkers: "block",
});
const page = await context.newPage();
page.setDefaultTimeout(20000);

async function shot(name) {
  const dest = path.join(shots, name);
  await page.screenshot({ path: dest, type: "png" });
  console.log("shot", name, fs.statSync(dest).size);
}

await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
await page.locator(".splash").waitFor();
await page.evaluate((t) => {
  document.getAnimations().forEach((a) => {
    a.pause();
    a.currentTime = t;
  });
}, 1450);
await page.evaluate(() => document.fonts && document.fonts.ready);
await page.waitForTimeout(200);
await shot("rename-splash.png");
await page.locator(".splash").click();
await page.locator(".splash").waitFor({ state: "detached" });
await page.locator(".onb").waitFor();
await page.waitForTimeout(500);
await shot("rename-onboarding-1.png");
await page.getByRole("button", { name: "건너뛰기" }).click();
await page.getByText("첫 행사를 만들어 볼까요").waitFor();
await page.waitForTimeout(800);
await shot("rename-home-empty.png");

await context.addInitScript(() => {
  sessionStorage.setItem("maum:splash-seen", "1");
  localStorage.setItem("maum:onboarded", "1");
});
await page.goto(`${BASE}/#/privacy`);
await page.getByRole("heading", { name: "개인정보 처리방침" }).waitFor();
await page.getByText("맞이록").first().waitFor();
await page.evaluate(() => document.fonts && document.fonts.ready);
await page.waitForTimeout(400);
await shot("rename-privacy.png");

await browser.close();
console.log("rename-shots: done");
