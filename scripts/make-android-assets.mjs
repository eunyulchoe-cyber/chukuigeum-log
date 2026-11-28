// Android launcher icon + splash sources, and Play Store icon/feature graphic, from the 맞이록 mark.
// Usage: node scripts/make-android-assets.mjs [outDir=/workspace/majirok-play]
// Writes assets/*.png (inputs for `npx capacitor-assets generate --android`) and <outDir>/*.png.
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = process.argv[2] || "/workspace/majirok-play";
fs.mkdirSync(path.join(root, "assets"), { recursive: true });
fs.mkdirSync(outDir, { recursive: true });
const INK = "#111111", PAPER = "#f3f3f1", WINE = "#6c1d2c";
const LEFT = "M256 176 C222 156 168 152 120 168 L120 352 C168 336 222 340 256 362 Z";
const RIGHT = "M256 176 C290 156 344 152 392 168 L392 352 C344 336 290 340 256 362 Z";
const HEART = "M324 288 C294 266 288 240 304 228 C315 220 324 226 324 236 C324 226 333 220 344 228 C360 240 354 266 324 288 Z";
const LINES = `<g stroke="${INK}" stroke-width="9" stroke-linecap="round" opacity="0.28"><path d="M150 222 H226"/><path d="M150 254 H226"/><path d="M150 286 H200"/></g>`;
const ledger = `<path d="${LEFT}" fill="${PAPER}"/><path d="${RIGHT}" fill="${PAPER}"/><path d="M256 176 V362" stroke="${INK}" stroke-width="9" stroke-linecap="round"/>${LINES}<path d="${HEART}" fill="${WINE}"/>`;
const lineMark = `<g fill="none" stroke="${INK}" stroke-width="9" stroke-linejoin="round" stroke-linecap="round"><path d="${LEFT}"/><path d="${RIGHT}"/><g opacity="0.28"><path d="M150 222 H226"/><path d="M150 254 H226"/><path d="M150 286 H200"/></g></g><path d="${HEART}" fill="${WINE}"/>`;
const svg = (inner, size, bg) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="${size}" height="${size}" style="display:block">${bg ? `<rect width="512" height="512" fill="${bg}"/>` : ""}${inner}</svg>`;
const scaled = (inner, s) => `<g transform="translate(256 258) scale(${s}) translate(-256 -258)">${inner}</g>`;

const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox", "--disable-dev-shm-usage"] });
async function shot(html, w, h, out, transparent = false) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.setContent(`<!doctype html><html><head><style>@font-face{font-family:P;src:url("file://${root}/public/fonts/PretendardVariable.woff2");font-weight:45 920}html,body{margin:0;background:${transparent ? "transparent" : "#fff"};font-family:P,sans-serif}</style></head><body>${html}</body></html>`);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: out, omitBackground: transparent });
  await ctx.close();
  console.log("wrote", path.relative("/workspace", out));
}
const a = (n) => path.join(root, "assets", n);

// Capacitor-assets inputs
await shot(svg(ledger, 1024, INK), 1024, 1024, a("icon-only.png"));
await shot(svg(scaled(ledger, 0.8), 1024), 1024, 1024, a("icon-foreground.png"), true);
await shot(svg("", 1024, INK), 1024, 1024, a("icon-background.png"));
await shot(`<div style="width:2732px;height:2732px;background:${PAPER};display:flex;align-items:center;justify-content:center">${svg(scaled(lineMark, 1), 900)}</div>`, 2732, 2732, a("splash.png"));
await shot(`<div style="width:2732px;height:2732px;background:${PAPER};display:flex;align-items:center;justify-content:center">${svg(scaled(lineMark, 1), 900)}</div>`, 2732, 2732, a("splash-dark.png"));
// Android 12+ system splash icon (transparent, inside the 2/3 safe circle)
await shot(svg(scaled(lineMark, 1.15), 960), 960, 960, path.join(root, "android-res-src-splash_icon.png"), true);

// Play Store listing
await shot(svg(ledger, 512, INK), 512, 512, path.join(outDir, "icon-512.png"));
await shot(`<div style="width:1024px;height:500px;background:${INK};position:relative;overflow:hidden;color:${PAPER}">
  <div style="position:absolute;left:72px;top:0;bottom:0;display:flex;align-items:center;gap:44px">
    <div style="border-radius:44px;overflow:hidden;width:168px;height:168px;box-shadow:0 0 0 1px rgba(243,243,241,.16)">${svg(ledger, 168, INK)}</div>
    <div>
      <div style="font-size:96px;font-weight:780;letter-spacing:.04em;line-height:1">맞이록</div>
      <div style="margin-top:20px;font-size:30px;font-weight:500;letter-spacing:.02em;color:#cfcfca">경조사 축의금·부의금, 차분하게 기록</div>
    </div>
  </div>
  <div style="position:absolute;right:-90px;bottom:-150px;width:300px;height:300px;border-radius:50%;background:${WINE};opacity:.95"></div>
  <div style="position:absolute;right:70px;top:64px;font-size:26px;font-weight:600;letter-spacing:.18em;color:#e9d9dc">MAJIROK</div>
</div>`, 1024, 500, path.join(outDir, "feature-graphic-1024x500.png"));
await browser.close();
fs.renameSync(path.join(root, "android-res-src-splash_icon.png"), a("splash_icon.png"));
// Android 12+ system splash icon lives outside what capacitor-assets generates.
const nodpi = path.join(root, "native/android/app/src/main/res/drawable-nodpi");
if (fs.existsSync(path.join(root, "native/android"))) {
  fs.mkdirSync(nodpi, { recursive: true });
  fs.copyFileSync(a("splash_icon.png"), path.join(nodpi, "splash_icon.png"));
}
