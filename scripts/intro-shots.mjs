// Launch-experience checks + screenshots (splash, onboarding, home). Usage: BASE_URL=http://127.0.0.1:8890 node scripts/intro-shots.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const BASE = (process.env.BASE_URL || "http://127.0.0.1:8890").replace(/\/$/, "");
const shots = "/workspace/chukuigeum-app/shots";
fs.mkdirSync(shots, { recursive: true });

const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome",
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});

const DEVICES = {
  m: { viewport: { width: 430, height: 932 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  t: { viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2 },
};

async function ctx(kind, { splashSeen = false, onboarded = false, reduced = false } = {}) {
  const context = await browser.newContext({
    ...DEVICES[kind],
    locale: "ko-KR",
    timezoneId: "Asia/Seoul",
    reducedMotion: reduced ? "reduce" : "no-preference",
  });
  await context.addInitScript(
    ([s, o]) => {
      if (s) sessionStorage.setItem("maum:splash-seen", "1");
      if (o) localStorage.setItem("maum:onboarded", "1");
    },
    [splashSeen, onboarded],
  );
  return context;
}

async function shot(page, name) {
  const dest = path.join(shots, name);
  await page.screenshot({ path: dest, type: "png" });
  console.log("shot", name, fs.statSync(dest).size);
}

async function freeze(page, ms) {
  await page.evaluate((t) => {
    document.getAnimations().forEach((a) => {
      a.pause();
      a.currentTime = t;
    });
  }, ms);
}

async function clickPin(page, digits) {
  for (const d of digits.split("")) await page.locator(".key", { hasText: new RegExp(`^${d}$`) }).click();
}

async function createEvent(page, { name, type, placeholder, date }) {
  await page.goto(`${BASE}/#/new`);
  await page.getByRole("button", { name: type, exact: true }).click();
  await page.getByPlaceholder(placeholder).fill(name);
  if (date) await page.locator('input[type="date"]').fill(date);
  await page.getByRole("button", { name: "다음, 관리자 비밀번호" }).click();
  await page.getByText("관리자 비밀번호를 정하세요").waitFor();
  await clickPin(page, "1234");
  await page.getByRole("button", { name: "다음", exact: true }).click();
  await page.getByText("한 번 더 입력해 주세요").waitFor();
  await clickPin(page, "1234");
  await page.getByRole("button", { name: "행사 만들기", exact: true }).click();
  await page.getByPlaceholder("손님 이름").waitFor();
}

// ---- 1) Splash frames (line-draw -> heart -> wordmark) ----
for (const kind of ["m", "t"]) {
  const c = await ctx(kind);
  const page = await c.newPage();
  await page.goto(`${BASE}/`);
  await page.locator(".splash").waitFor();
  await freeze(page, 380);
  await shot(page, `intro-${kind}-splash-1.png`);
  await freeze(page, 900);
  await shot(page, `intro-${kind}-splash-2.png`);
  await freeze(page, 1450);
  await shot(page, `intro-${kind}-splash-3.png`);
  await c.close();
}

// ---- 2) Splash behaviour: auto-dismiss, tap-to-skip, once per session, reduced motion ----
{
  const c = await ctx("m");
  const page = await c.newPage();
  const t0 = Date.now();
  await page.goto(`${BASE}/`);
  await page.locator(".splash").waitFor();
  await page.locator(".splash").waitFor({ state: "detached", timeout: 5000 });
  const dur = Date.now() - t0;
  console.log("splash auto-dismiss ms", dur);
  assert.ok(dur >= 1200 && dur <= 3000, `splash duration ${dur}`);
  await page.reload();
  await page.waitForTimeout(500);
  assert.equal(await page.locator(".splash").count(), 0, "splash must show once per session");
  await c.close();
}
{
  const c = await ctx("m");
  const page = await c.newPage();
  await page.goto(`${BASE}/`);
  await page.locator(".splash").waitFor();
  await page.waitForTimeout(250);
  await page.locator(".splash").click();
  await page.locator(".splash").waitFor({ state: "detached", timeout: 1500 });
  console.log("tap-to-skip ok");
  await c.close();
}
{
  const c = await ctx("m", { reduced: true });
  const page = await c.newPage();
  await page.goto(`${BASE}/`);
  await page.locator(".splash").waitFor();
  const op = await page.evaluate(() => getComputedStyle(document.querySelector(".bm-heart")).opacity);
  const anims = await page.evaluate(() => document.querySelectorAll(".splash").length && document.getAnimations().filter((a) => a.effect?.target?.closest?.(".splash")).length);
  assert.equal(op, "1", "reduced motion: heart visible immediately");
  assert.equal(anims, 0, "reduced motion: no splash animations");
  await page.locator(".splash").waitFor({ state: "detached", timeout: 2500 });
  console.log("reduced-motion ok");
  await c.close();
}
{
  // guest QR routes skip the splash
  const c = await ctx("m");
  const page = await c.newPage();
  await page.goto(`${BASE}/#/u/test-token`);
  await page.waitForTimeout(300);
  assert.equal(await page.locator(".splash").count(), 0, "guest route has no splash");
  await c.close();
}

// ---- 3) Onboarding + home ----
for (const kind of ["m", "t"]) {
  const c = await ctx(kind, { splashSeen: true });
  const page = await c.newPage();
  page.setDefaultTimeout(20000);
  await page.goto(`${BASE}/`);
  await page.locator(".onb").waitFor();
  await page.evaluate(() => document.fonts && document.fonts.ready);
  await page.waitForTimeout(450);
  await shot(page, `intro-${kind}-onboarding-1.png`);
  await page.getByRole("button", { name: "다음", exact: true }).click();
  await page.waitForTimeout(700);
  await shot(page, `intro-${kind}-onboarding-2.png`);
  await page.getByRole("button", { name: "다음", exact: true }).click();
  await page.waitForTimeout(700);
  await page.getByRole("button", { name: "행사 만들기" }).waitFor({ state: "visible" });
  await shot(page, `intro-${kind}-onboarding-3.png`);
  await page.getByRole("button", { name: "나중에 할게요" }).click();
  await page.locator(".onb").waitFor({ state: "detached" });
  await page.getByText("첫 행사를 만들어 볼까요").waitFor();
  await page.waitForTimeout(900);
  await shot(page, `intro-${kind}-home-empty.png`);
  await page.reload();
  await page.getByText("첫 행사를 만들어 볼까요").waitFor();
  await page.waitForTimeout(400);
  assert.equal(await page.locator(".onb").count(), 0, "onboarding never shows again");

  if (kind === "m") {
    // CTA path: replay guide via "사용 방법 보기", finish with 행사 만들기
    await page.getByRole("button", { name: "사용 방법 보기" }).click();
    await page.locator(".onb").waitFor();
    await page.getByRole("button", { name: "건너뛰기" }).click();
    await page.locator(".onb").waitFor({ state: "detached" });
  }

  await createEvent(page, { name: "김민준 · 김서연 결혼식", type: "결혼", placeholder: "예: 김민준 · 김서연 결혼식" });
  await createEvent(page, { name: "고 김영수 님 장례", type: "장례/부의", placeholder: "예: 고 김민준 님 장례" });
  await createEvent(page, { name: "박하준 돌잔치", type: "돌", placeholder: /돌|예:/, date: "2026-11-07" });
  await page.goto(`${BASE}/#/`);
  await page.locator(".event-card").first().waitFor();
  await page.evaluate(() => document.fonts && document.fonts.ready);
  await page.waitForTimeout(700);
  assert.equal(await page.locator(".event-card").count(), 3);
  await shot(page, `intro-${kind}-home-events.png`);

  // button press feedback + modal motion sanity: .btn:active transform is defined
  const hasActive = await page.evaluate(() => [...document.styleSheets].some((s) => [...s.cssRules].some((r) => r.selectorText?.includes(".btn:active"))));
  assert.ok(hasActive, "press feedback css present");
  await c.close();
}

// ---- 4) Onboarding CTA goes to event creation ----
{
  const c = await ctx("m", { splashSeen: true });
  const page = await c.newPage();
  await page.goto(`${BASE}/`);
  await page.locator(".onb").waitFor();
  await page.getByRole("button", { name: "다음", exact: true }).click();
  await page.waitForTimeout(600);
  await page.getByRole("button", { name: "다음", exact: true }).click();
  await page.waitForTimeout(600);
  await page.getByRole("button", { name: "행사 만들기" }).click();
  await page.waitForURL(/#\/new/);
  console.log("onboarding CTA -> /new ok");
  await c.close();
}

await browser.close();
console.log("intro-shots: PASS");
