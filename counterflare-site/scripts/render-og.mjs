// Renders public/images/og-card.jpg (1200×630): the card art in assets/og-card-base.jpg
// plus "Powered by" and the Quai Network logo (src/quai-logo.mjs).
// Usage: CHROME_BIN=/path/to/chrome node scripts/render-og.mjs [outFile] [right|left]
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { QUAI_LOGO_SVG } from "../src/quai-logo.mjs";

const root = new URL("../", import.meta.url);
const out = process.argv[2] ?? fileURLToPath(new URL("public/images/og-card.jpg", root));
const corner = process.argv[3] ?? "right";

async function loadPlaywright() {
  try {
    return await import("playwright");
  } catch {}
  for (const pkg of [process.env.PLAYWRIGHT_PKG_PATH, fileURLToPath(new URL("../../app/package.json", root)), fileURLToPath(new URL("../app/package.json", root))]) {
    if (pkg && existsSync(pkg)) return createRequire(pkg)("playwright");
  }
  throw new Error("playwright is required (npm i -D playwright, or set PLAYWRIGHT_PKG_PATH)");
}

const dataUrl = async (rel, type) => `data:${type};base64,${(await readFile(new URL(rel, root))).toString("base64")}`;
const base = await dataUrl("assets/og-card-base.jpg", "image/jpeg");
const mono = await dataUrl("public/fonts/plexmono-500.woff2", "font/woff2");
const place = corner === "right" ? "right:72px" : "left:76px";

const { chromium } = await loadPlaywright();
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || undefined, args: ["--no-sandbox"] });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  await page.setContent(`<style>
    @font-face { font-family: "Plex Mono"; src: url(${mono}) format("woff2"); font-weight: 500; }
    * { box-sizing: border-box; }
    body { margin: 0; width: 1200px; height: 630px; overflow: hidden; background: #050a08 url(${base}) 0 0 / 1200px 630px no-repeat; }
    .powered { position: absolute; ${place}; bottom: 56px; display: flex; align-items: center; gap: 16px; color: rgba(255, 255, 255, 0.62); font: 500 15px "Plex Mono", ui-monospace, monospace; letter-spacing: 0.14em; }
    .powered svg { display: block; width: auto; height: 32px; color: #fff; }
  </style><div class="powered">POWERED BY ${QUAI_LOGO_SVG}</div>`);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: out, type: "jpeg", quality: 90 });
} finally {
  await browser.close();
}
console.log(`Wrote ${out}`);
