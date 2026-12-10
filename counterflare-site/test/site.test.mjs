import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SITE_PAGES } from "../src/pages.mjs";
import { parseSiteCliArgs, startSiteServer } from "../src/server.mjs";

function loadPlaywright() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    import.meta.url,
    process.env.PLAYWRIGHT_PKG_PATH,
    path.resolve(here, "../../../app/package.json"),
    path.resolve(here, "../../app/package.json"),
  ].filter(Boolean);
  for (const candidate of candidates) {
    try {
      if (typeof candidate === "string" && !candidate.startsWith("file:") && !existsSync(candidate)) continue;
      return createRequire(candidate)("playwright");
    } catch {
      // try next candidate
    }
  }
  throw new Error("playwright is required to run browser E2E tests (npm i -D playwright)");
}

const { chromium } = loadPlaywright();

function detectChromiumExecutable() {
  if (process.env.CHROME_BIN && existsSync(process.env.CHROME_BIN)) return process.env.CHROME_BIN;
  const cacheDir = path.join(os.homedir(), ".cache", "ms-playwright");
  if (!existsSync(cacheDir)) return undefined;
  for (const d of readdirSync(cacheDir).sort().reverse()) {
    if (d.startsWith("chromium_headless_shell-")) {
      const p = path.join(cacheDir, d, "chrome-headless-shell-linux64", "chrome-headless-shell");
      if (existsSync(p)) return p;
    }
  }
  return undefined;
}

test("parseSiteCliArgs accepts positional port (`npm start --p 8001`), `-p`, `--port`, and `PORT` env", () => {
  assert.deepEqual(parseSiteCliArgs(["8001"], {}), { host: "127.0.0.1", port: 8001, explicitPort: true });
  assert.deepEqual(parseSiteCliArgs(["-p", "8002"], {}), { host: "127.0.0.1", port: 8002, explicitPort: true });
  assert.deepEqual(parseSiteCliArgs(["--p", "8003"], {}), { host: "127.0.0.1", port: 8003, explicitPort: true });
  assert.deepEqual(parseSiteCliArgs(["--port=8004", "--host", "0.0.0.0"], {}), { host: "0.0.0.0", port: 8004, explicitPort: true });
  assert.deepEqual(parseSiteCliArgs([], { PORT: "8005" }), { host: "127.0.0.1", port: 8005, explicitPort: true });
  assert.deepEqual(parseSiteCliArgs([], {}), { host: "127.0.0.1", port: 4020, explicitPort: false });
});

test("counterflare-site E2E: every page, globe hero, menus, arena, playground, product demos, calculator, architecture, SEO, mobile", async (t) => {
  const site = await startSiteServer({ port: 0 });
  t.after(async () => {
    await site.close();
  });

  const browser = await chromium.launch({
    executablePath: detectChromiumExecutable(),
    args: ["--no-sandbox", "--disable-crash-reporter", "--disable-gpu"],
    env: { ...process.env, HOME: "/tmp" },
  });
  t.after(async () => {
    await browser.close();
  });

  const context = await browser.newContext({ viewport: { width: 1360, height: 920 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));
  const shot = async (name) => {
    if (!process.env.SCREENSHOT_DIR) return;
    mkdirSync(process.env.SCREENSHOT_DIR, { recursive: true });
    await page.waitForTimeout(180);
    await page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR, `${name}.png`) });
  };

  // 0. Every site page is public (never behind the 402 gate), and unknown products 404
  for (const p of SITE_PAGES) {
    const res = await fetch(`${site.url}${p}`, { headers: { accept: "text/html" } });
    assert.equal(res.status, 200, `${p} should be served without a 402`);
    assert.match(await res.text(), /<h1/, `${p} should render a page`);
  }
  assert.equal((await fetch(`${site.url}/products/not-a-module`)).status, 404);
  // the sandbox endpoints themselves must stay behind the gate
  assert.equal((await fetch(`${site.url}/sandbox/protected-page`, { headers: { accept: "application/json" } })).status, 402);

  // 1. Home: globe hero, no leftovers from the old edge canvas, short page
  await page.goto(`${site.url}/`, { waitUntil: "load" });
  assert.match(await page.title(), /Counterflare/);
  assert.match((await page.getAttribute(".nav-actions .nav-gh", "href")) ?? "", /github\.com/);
  assert.equal(await page.locator("#edge-globe-canvas, [data-netmode], #pow, .redact").count(), 0);
  await page.waitForFunction(() => {
    const c = document.getElementById("globe");
    if (!c || !c.width) return false;
    const px = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    let lit = 0;
    for (let i = 3; i < px.length; i += 4 * 97) if (px[i] > 0) lit++;
    return lit > 200;
  });
  assert.deepEqual(
    await page.locator("main > section").evaluateAll((els) => els.map((e) => e.id || e.className)),
    ["hero-band", "stack-strip", "why", "trust", "products", "everyone-pays", "compare", "band cta"],
  );
  assert.equal(await page.locator("#compare table.cmp").count(), 1);

  // trust diagrams: packets flow, tabs (click and arrow keys) switch the scene on both sides
  await page.locator("#trust-stage").scrollIntoViewIfNeeded();
  await page.waitForFunction(() => document.querySelectorAll("#trust-stage .tr-pk").length >= 4);
  assert.equal(await page.getAttribute("#trust-stage", "data-scene"), "uptime");
  await page.click("#trust-tab-billing");
  assert.equal(await page.getAttribute("#trust-stage", "data-scene"), "billing");
  assert.equal(await page.getAttribute("#trust-tab-billing", "aria-selected"), "true");
  await page.waitForFunction(() => document.querySelector('[data-trust-side="new"] [data-meter]')?.textContent !== "0.0000 QUAI");
  await page.keyboard.press("ArrowLeft");
  assert.equal(await page.getAttribute("#trust-stage", "data-scene"), "privacy");
  assert.equal(await page.getAttribute("#trust-panels", "aria-labelledby"), "trust-tab-privacy");
  await shot("v4-home");

  // mega menu opens, closes on Escape, and links to product pages
  const firstDropdownTrigger = page.locator("[data-dropdown] .nav-trigger").first();
  await firstDropdownTrigger.click();
  assert.equal(await firstDropdownTrigger.getAttribute("aria-expanded"), "true");
  assert.equal(await page.locator('.mega a[href="/products/form-verify"]').count(), 1);
  await shot("v4-mega");
  await page.keyboard.press("Escape");
  assert.equal(await firstDropdownTrigger.getAttribute("aria-expanded"), "false");

  // SEO: canonical, Open Graph, Twitter card, JSON-LD, robots, sitemap with every page, og image
  assert.ok(await page.getAttribute('link[rel="canonical"]', "href"));
  assert.match((await page.getAttribute('meta[property="og:image"]', "content")) ?? "", /\/images\/og-card\.jpg$/);
  assert.equal(await page.getAttribute('meta[name="twitter:card"]', "content"), "summary_large_image");
  const ldJson = JSON.parse((await page.textContent('script[type="application/ld+json"]')) ?? "{}");
  assert.ok(Array.isArray(ldJson["@graph"]) && ldJson["@graph"].some((n) => n["@type"] === "SoftwareApplication"));
  const robotsRes = await fetch(`${site.url}/robots.txt`);
  assert.equal(robotsRes.status, 200);
  assert.match(await robotsRes.text(), /Sitemap:.*\/sitemap\.xml/);
  const sitemap = await (await fetch(`${site.url}/sitemap.xml`)).text();
  for (const p of SITE_PAGES) assert.ok(sitemap.includes(`${p}</loc>`), `sitemap lists ${p}`);
  assert.equal((await fetch(`${site.url}/images/og-card.jpg`)).status, 200);

  // the "Everyone pays" renders load
  await page.locator("#everyone-pays").scrollIntoViewIfNeeded();
  await page.waitForFunction(() =>
    Array.from(document.querySelectorAll("#everyone-pays .lane-art img")).every((im) => im.complete && im.naturalWidth > 400),
  );

  // a product card goes to its own page
  await page.click('#product-rail a[href="/products/paid-apis"]');
  await page.waitForURL(/\/products\/paid-apis$/);

  // 2. Product page: header, features and a working demo (QUAI voucher, zero hashes)
  assert.match((await page.textContent("h1")) ?? "", /Charge per call/);
  assert.equal(await page.locator(".features li").count(), 3);
  await page.click("#btn-api-fast");
  await page.waitForFunction(() => (document.getElementById("pg-api-out")?.textContent ?? "").includes('"guesses": 0'));
  await shot("v4-product-paid-apis");

  // the form-verify page loads the widget and redeems its token
  await page.goto(`${site.url}/products/form-verify`, { waitUntil: "load" });
  await page.waitForFunction(() => Boolean(document.querySelector('#pg-signup-form input[name="x402_verify"]')?.value));
  await page.click("#pg-form-submit");
  await page.waitForFunction(() => (document.getElementById("pg-form-out")?.textContent ?? "").includes('"success": true'));

  // the auto-tls page loads live stats without a tab click
  await page.goto(`${site.url}/products/auto-tls`, { waitUntil: "load" });
  await page.waitForFunction(() => (document.getElementById("pg-stats-out")?.textContent ?? "").trim().startsWith("{"));

  // 3. How it works: request explainer toggle and comparison
  await page.goto(`${site.url}/how-it-works`, { waitUntil: "load" });
  await page.click('[data-flow="legacy"]');
  assert.ok(await page.locator("#flow-legacy.active").isVisible());
  await page.click('[data-flow="counterflare"]');
  assert.ok(await page.locator("#flow-counterflare.active").isVisible());
  assert.equal(await page.locator("#compare table.cmp").count(), 1);

  // 4. Sandbox: arena (real WASM unlock + scraper flood) and every playground tab
  await page.goto(`${site.url}/sandbox`, { waitUntil: "load" });
  await page.click("#btn-human-unlock");
  await page.waitForFunction(() => (document.getElementById("human-receipt")?.textContent ?? "").includes('"httpStatus": 200'), null, { timeout: 15_000 });
  assert.equal(await page.textContent("#human-status-pill"), "200 OK, verified");
  await page.click("#btn-bot-flood");
  await page.waitForFunction(() => (document.getElementById("bot-log")?.textContent ?? "").includes('"originHits": 0'), null, { timeout: 15_000 });
  const floodOut = JSON.parse((await page.textContent("#bot-log")) ?? "{}");
  assert.equal(floodOut.originHits, 0);
  assert.ok(Number(floodOut.finalAmount) > 512);
  await shot("v4-sandbox-arena");

  await page.click('[data-tab="pg-waf"]');
  await page.click('[data-waf="sqli"]');
  await page.waitForFunction(() => (document.getElementById("pg-waf-out")?.textContent ?? "").includes("OWASP-942100-SQLI"), null, { timeout: 15_000 });
  await page.click('[data-tab="pg-wait"]');
  await page.click("#btn-wait-burst");
  await page.waitForFunction(() => (document.getElementById("pg-wait-out")?.textContent ?? "").includes("express_cut_the_line"), null, { timeout: 15_000 });
  assert.match((await page.textContent("#pg-wait-out")) ?? "", /waiting_room_active/);

  // a hash deep link opens that tab
  await page.goto(`${site.url}/sandbox#pg-bot`, { waitUntil: "load" });
  assert.ok(await page.locator("#pg-bot.active").isVisible());

  // 5. Economics: calculator modes, and #operator deep link
  await page.goto(`${site.url}/economics`, { waitUntil: "load" });
  await page.click('[data-calcmode="operator"]');
  assert.match((await page.textContent("#op-net")) ?? "", /net/);
  assert.equal(await page.isVisible("#calc-site"), false);
  await page.goto(`${site.url}/economics#operator`, { waitUntil: "load" });
  assert.ok(await page.isVisible("#calc-operator"));

  // 6. Deploy: the Docker snippet stays one valid shell command; stack tabs switch
  await page.goto(`${site.url}/deploy`, { waitUntil: "load" });
  const docker = (await page.textContent("#wizard-code")) ?? "";
  assert.ok(!/#[^\n]*\\\n/.test(docker), "comment lines must not end in a line continuation");
  await page.fill("#w-wallet", "0x00abc");
  assert.match((await page.textContent("#wizard-code")) ?? "", /COUNTERFLARE_PAY_TO=0x00abc/);
  await page.click('#wizard-tabs [data-stack="next"]');
  assert.match((await page.textContent("#wizard-code")) ?? "", /@counterflare\/next/);

  // 7. Network: WebP architecture views with step legends, and the FAQ with its structured data
  await page.goto(`${site.url}/network`, { waitUntil: "load" });
  assert.match((await page.getAttribute("#arch-viz-img", "src")) ?? "", /\/images\/arch-network\.webp$/);
  await page.click('#viz-tabs [data-viz-base="arch-dns"]');
  assert.match((await page.getAttribute("#arch-viz-img", "src")) ?? "", /\/images\/arch-dns\.webp$/);
  assert.match((await page.textContent("#arch-legend")) ?? "", /Offline DNSSEC/);
  await page.waitForFunction(() => {
    const im = document.getElementById("arch-viz-img");
    return Boolean(im && im.complete && im.naturalWidth > 800);
  });
  const networkLd = JSON.parse((await page.textContent('script[type="application/ld+json"]')) ?? "{}");
  assert.ok(networkLd["@graph"].some((n) => n["@type"] === "FAQPage"));
  assert.equal(await page.locator("#faq .faq-item").count(), 4);
  await shot("v4-network");

  // 8. Mobile: no horizontal scroll on any page, and the menu sheet opens and closes
  await page.setViewportSize({ width: 390, height: 844 });
  for (const p of SITE_PAGES) {
    await page.goto(`${site.url}${p}`, { waitUntil: "load" });
    assert.ok((await page.evaluate(() => document.documentElement.scrollWidth)) <= 390, `no horizontal overflow at 390px on ${p}`);
    assert.equal(await page.locator(".kicker, .head-split").count(), 0, `section labels removed and headings centered on ${p}`);
  }
  await page.goto(`${site.url}/`, { waitUntil: "load" });
  await page.click("#menu-btn");
  assert.ok(await page.isVisible("#mobile-nav"));
  await page.keyboard.press("Escape");
  assert.equal(await page.isVisible("#mobile-nav"), false);
  await page.setViewportSize({ width: 1360, height: 920 });

  // 9. Docs
  await page.goto(`${site.url}/docs`, { waitUntil: "domcontentloaded" });
  assert.match((await page.textContent("h1")) ?? "", /Counterflare documentation/);
  assert.deepEqual(pageErrors, []);
});
