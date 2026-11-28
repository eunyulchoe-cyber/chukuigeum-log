// Generates PWA icons + iOS startup images from the 마음장부 mark.
// Usage: node scripts/make-brand-assets.mjs   (needs playwright-core + system Chrome)
// Outputs to public/ and scripts/assets-b64/ (CI restores binaries from the .b64 payloads).
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pub = path.join(root, "public");
const b64 = path.join(root, "scripts/assets-b64");
const tmp = path.join(root, ".tmp-brand");
fs.mkdirSync(tmp, { recursive: true });

const INK = "#111111";
const PAPER = "#f3f3f1";
const WINE = "#6c1d2c";

const LEFT = "M256 176 C222 156 168 152 120 168 L120 352 C168 336 222 340 256 362 Z";
const RIGHT = "M256 176 C290 156 344 152 392 168 L392 352 C344 336 290 340 256 362 Z";
const HEART = "M324 288 C294 266 288 240 304 228 C315 220 324 226 324 236 C324 226 333 220 344 228 C360 240 354 266 324 288 Z";

// App icon: ink tile, off-white open ledger, burgundy heart. `round` = rounded tile (any), else full-bleed (maskable / apple-touch).
function iconSvg(round) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" ${round ? 'rx="112"' : ""} fill="${INK}"/>
  <path d="${LEFT}" fill="${PAPER}"/>
  <path d="${RIGHT}" fill="${PAPER}"/>
  <path d="M256 176 V362" stroke="${INK}" stroke-width="9" stroke-linecap="round"/>
  <g stroke="${INK}" stroke-width="9" stroke-linecap="round" opacity="0.28">
    <path d="M150 222 H226"/><path d="M150 254 H226"/><path d="M150 286 H200"/>
  </g>
  <path d="${HEART}" fill="${WINE}"/>
</svg>`;
}

// Line mark for splash images (on off-white).
function markSvg(size) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="96 132 320 256" width="${size}" height="${size * 0.8}">
  <g fill="none" stroke="${INK}" stroke-width="9" stroke-linejoin="round" stroke-linecap="round">
    <path d="${LEFT}"/><path d="${RIGHT}"/>
    <g opacity="0.28"><path d="M150 222 H226"/><path d="M150 254 H226"/><path d="M150 286 H200"/></g>
  </g>
  <path d="${HEART}" fill="${WINE}"/>
</svg>`;
}

fs.writeFileSync(path.join(pub, "icons/icon.svg"), iconSvg(true));

const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome",
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});

async function render(html, w, h, out) {
  const file = path.join(tmp, "r.html");
  fs.writeFileSync(file, html);
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.goto("file://" + file);
  await page.evaluate(() => document.fonts && document.fonts.ready);
  await page.screenshot({ path: out, type: "png", omitBackground: false });
  await ctx.close();
  console.log("wrote", path.relative(root, out), fs.statSync(out).size);
}

const iconHtml = (svg, size) =>
  `<!doctype html><html><body style="margin:0;background:transparent">${svg.replace("<svg ", `<svg width="${size}" height="${size}" style="display:block" `)}</body></html>`;

async function renderIcon(round, size, out) {
  const file = path.join(tmp, "i.html");
  fs.writeFileSync(file, iconHtml(iconSvg(round), size));
  const ctx = await browser.newContext({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.goto("file://" + file);
  await page.screenshot({ path: out, type: "png", omitBackground: true });
  await ctx.close();
  console.log("wrote", path.relative(root, out), fs.statSync(out).size);
}

await renderIcon(true, 192, path.join(pub, "icons/icon-192.png"));
await renderIcon(true, 512, path.join(pub, "icons/icon-512.png"));
await renderIcon(false, 512, path.join(pub, "icons/icon-maskable-512.png"));
await renderIcon(false, 180, path.join(pub, "icons/icon-180.png"));

// iOS startup images (portrait). [cssW, cssH, dpr]
const devices = [
  [440, 956, 3], [430, 932, 3], [428, 926, 3], [402, 874, 3], [393, 852, 3], [390, 844, 3],
  [375, 812, 3], [414, 896, 2], [375, 667, 2],
  [820, 1180, 2], [834, 1194, 2], [1024, 1366, 2],
];
fs.mkdirSync(path.join(pub, "splash"), { recursive: true });
const fontUrl = "file://" + path.join(pub, "fonts/PretendardVariable.woff2");
for (const [cw, ch, dpr] of devices) {
  const w = cw * dpr, h = ch * dpr;
  const markW = Math.round(Math.min(cw, ch) * 0.34 * dpr);
  const html = `<!doctype html><html><head><style>
    @font-face{font-family:P;src:url("${fontUrl}") format("woff2");font-weight:45 920}
    html,body{margin:0;width:${w}px;height:${h}px;background:${PAPER};font-family:P,sans-serif}
    .c{position:absolute;left:0;right:0;top:44%;transform:translateY(-50%);display:flex;flex-direction:column;align-items:center}
    .w{margin-top:${Math.round(markW * 0.12)}px;font-size:${Math.round(markW * 0.2)}px;font-weight:750;letter-spacing:.06em;color:${INK};padding-left:.06em}
    .t{margin-top:${Math.round(markW * 0.06)}px;font-size:${Math.round(markW * 0.075)}px;font-weight:600;letter-spacing:.2em;color:#646461;padding-left:.2em}
  </style></head><body><div class="c">${markSvg(markW)}<div class="w">마음장부</div><div class="t">경조사 접수 기록</div></div></body></html>`;
  await render(html, w, h, path.join(pub, `splash/splash-${w}x${h}.png`));
}
await browser.close();

// Quantize splash PNGs (flat colours) and write b64 payloads for CI.
import { spawnSync } from "node:child_process";
const py = `
from PIL import Image
import sys, glob
for f in glob.glob("${path.join(pub, "splash")}/*.png"):
    im = Image.open(f).convert("RGB").quantize(colors=24, method=Image.Quantize.MEDIANCUT).convert("RGB")
    im.save(f, optimize=True)
`;
const q = spawnSync("python3", ["-c", py], { encoding: "utf8" });
if (q.status !== 0) console.error(q.stderr);

import { Buffer } from "node:buffer";
const payload = [
  "icons/icon-192.png", "icons/icon-512.png", "icons/icon-180.png", "icons/icon-maskable-512.png",
  ...fs.readdirSync(path.join(pub, "splash")).map((f) => "splash/" + f),
];
for (const rel of payload) {
  const dest = path.join(b64, rel + ".b64");
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, Buffer.from(fs.readFileSync(path.join(pub, rel))).toString("base64"));
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log("brand assets: done");
