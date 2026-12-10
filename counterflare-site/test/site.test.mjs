import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SITE_PAGES } from "../src/pages.mjs";
import { createSiteHandler, parseSiteCliArgs, startSiteServer } from "../src/server.mjs";
import vercelRootHandler, { config as vercelApiConfig, restoreVercelRequestUrl } from "../api/index.mjs";
import {
  counterflareFetch,
  decodeBase64Json,
  encodeBase64Json,
  selectWorkOffer,
  solveWorkOffer,
} from "../vendor/counterflare-fetch.mjs";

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

test("Vercel serverless readiness: rewrite URL restoration, WAF raw query preservation, and cross-instance stateless 402 settlement", async (t) => {
  assert.equal(vercelApiConfig?.api?.bodyParser, false);
  const monorepoRootApi = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../api/index.mjs");
  if (existsSync(monorepoRootApi)) {
    const rootMod = await import(monorepoRootApi);
    assert.equal(rootMod.default, vercelRootHandler);
    assert.equal(rootMod.restoreVercelRequestUrl, restoreVercelRequestUrl);
  }

  // 1. Unit-verify `restoreVercelRequestUrl` across root, nested routes, encoded slashes, smuggled `?`, and raw WAF payloads
  assert.equal(restoreVercelRequestUrl("/api/index?__cf_path=/"), "/");
  assert.equal(restoreVercelRequestUrl("/api/index?__cf_path=/docs"), "/docs");
  assert.equal(restoreVercelRequestUrl("/api/index?__cf_path=/products/paid-apis"), "/products/paid-apis");
  assert.equal(restoreVercelRequestUrl("/api/index?__cf_path=/products%2Fpaid-apis"), "/products/paid-apis");
  assert.equal(restoreVercelRequestUrl("/api/index?__cf_path=/foo%3Fadmin=1"), "/foo%3Fadmin=1");
  assert.equal(
    restoreVercelRequestUrl("/api/index?__cf_path=/sandbox/waf-test&id=1'%20OR%20'1'='1"),
    "/sandbox/waf-test?id=1'%20OR%20'1'='1",
  );
  assert.equal(
    restoreVercelRequestUrl("/api/index?q=%3Cscript%3Ealert(1)%3C/script%3E&__cf_path=/sandbox/waf-test"),
    "/sandbox/waf-test?q=%3Cscript%3Ealert(1)%3C/script%3E",
  );

  // 2. Simulate Vercel edge catch-all rewrite (`/(.*) -> /api/index?__cf_path=/$1`) + `x-forwarded-*` headers
  const rewriteSrv = http.createServer((req, res) => {
    const raw = req.url ?? "/";
    const q = raw.indexOf("?");
    const p = q === -1 ? raw : raw.slice(0, q);
    const qs = q === -1 ? "" : raw.slice(q + 1);
    req.url = `/api/index?__cf_path=${p}${qs ? `&${qs}` : ""}`;
    req.headers["x-forwarded-host"] = "demo.counterflare.vercel.app";
    req.headers["x-forwarded-proto"] = "https";
    vercelRootHandler(req, res);
  });
  await new Promise((resolve) => rewriteSrv.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => rewriteSrv.close(() => resolve())));
  const rewriteBase = `http://127.0.0.1:${rewriteSrv.address().port}`;

  const homeHtml = await (await fetch(`${rewriteBase}/`, { headers: { accept: "text/html" } })).text();
  assert.match(homeHtml, /https:\/\/demo\.counterflare\.vercel\.app\//);
  const sitemapXml = await (await fetch(`${rewriteBase}/sitemap.xml`)).text();
  assert.match(sitemapXml, /<loc>https:\/\/demo\.counterflare\.vercel\.app\/sandbox<\/loc>/);

  // Public read-only dashboard works on Vercel demo, while mutating admin API stays locked down
  assert.equal((await fetch(`${rewriteBase}/__counterflare/dashboard`)).status, 200);
  const adminAttempt = await fetch(`${rewriteBase}/__counterflare/admin`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ enforcement: "observe" }),
  });
  assert.ok(adminAttempt.status === 401 || adminAttempt.status === 403);

  // Raw SQLi query survives Vercel rewrite and is caught post-gate by WAF Lite
  const wafRes = await counterflareFetch(`${rewriteBase}/sandbox/waf-test?id=1'%20OR%20'1'='1`, {
    headers: { accept: "application/json" },
  });
  assert.equal(wafRes.status, 403);
  assert.equal((await wafRes.json()).rule, "OWASP-942100-SQLI");

  // 3. Multi-instance stateless serverless simulation: challenge on Instance A -> settle on Instance B -> roam back to Instance A
  const sharedHost = "serverless.counterflare.vercel.app";
  const instanceA = createSiteHandler({ secretSeed: "vercel-multi-instance-test-seed" });
  const instanceB = createSiteHandler({ secretSeed: "vercel-multi-instance-test-seed" });
  const srvA = http.createServer((req, res) => {
    req.headers.host = sharedHost;
    instanceA.handler(req, res);
  });
  const srvB = http.createServer((req, res) => {
    req.headers.host = sharedHost;
    instanceB.handler(req, res);
  });
  await Promise.all([
    new Promise((resolve) => srvA.listen(0, "127.0.0.1", resolve)),
    new Promise((resolve) => srvB.listen(0, "127.0.0.1", resolve)),
  ]);
  t.after(async () => {
    await Promise.all([
      new Promise((resolve) => srvA.close(() => resolve())),
      new Promise((resolve) => srvB.close(() => resolve())),
      instanceA.close(),
      instanceB.close(),
    ]);
  });
  const urlA = `http://127.0.0.1:${srvA.address().port}`;
  const urlB = `http://127.0.0.1:${srvB.address().port}`;

  // 3a. Work 402 minted by Instance A -> settled on sibling Instance B -> roaming `x402_access` cookie honored by Instance A
  const chalA = await fetch(`${urlA}/sandbox/protected-page`, { headers: { accept: "application/json", "user-agent": "VercelTestBrowser/1.0" } });
  assert.equal(chalA.status, 402);
  const reqObjA = decodeBase64Json(chalA.headers.get("payment-required"));
  const workOfferA = selectWorkOffer(reqObjA);
  const solvedA = await solveWorkOffer(workOfferA);
  const paySigA = encodeBase64Json({
    x402Version: 2,
    resource: reqObjA.resource,
    accepted: workOfferA,
    payload: { solution: solvedA.solution },
  });

  const settleB = await fetch(`${urlB}/sandbox/protected-page`, {
    headers: {
      accept: "application/json",
      "user-agent": "VercelTestBrowser/1.0",
      "payment-signature": paySigA,
    },
  });
  assert.equal(settleB.status, 200);
  const cookieFromB = (settleB.headers.get("set-cookie") ?? "").split(";")[0];
  assert.match(cookieFromB, /^x402_access=/);

  const roamBackToA = await fetch(`${urlA}/sandbox/protected-page`, {
    headers: {
      accept: "application/json",
      "user-agent": "VercelTestBrowser/1.0",
      cookie: cookieFromB,
    },
  });
  assert.equal(roamBackToA.status, 200);
  assert.equal((await roamBackToA.json()).unlocked, true);

  // 3b. Form challenge minted on Instance A -> solved & exchanged on Instance B -> redeemed on Instance A
  const formChalA = await fetch(`${urlA}/__counterflare/challenge`, { headers: { accept: "application/json" } });
  assert.equal(formChalA.status, 402);
  const formReqObj = decodeBase64Json(formChalA.headers.get("payment-required"));
  const formOffer = selectWorkOffer(formReqObj);
  const formSolved = await solveWorkOffer(formOffer);
  const formSettleB = await fetch(`${urlB}/__counterflare/challenge`, {
    headers: {
      accept: "application/json",
      "payment-signature": encodeBase64Json({
        x402Version: 2,
        resource: formReqObj.resource,
        accepted: formOffer,
        payload: { solution: formSolved.solution },
      }),
    },
  });
  assert.equal(formSettleB.status, 200);
  const { token: x402_verify } = await formSettleB.json();
  assert.ok(x402_verify);

  const formVerifyA = await fetch(`${urlA}/__counterflare/verify`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token: x402_verify, expectedHost: sharedHost }),
  });
  assert.equal(formVerifyA.status, 200);
  assert.equal((await formVerifyA.json()).success, true);

  // 3c. Demo voucher minted on Instance A -> spent on Instance B
  const mintA = await fetch(`${urlA}/sandbox/mint-demo-voucher`, { method: "POST" });
  assert.equal(mintA.status, 200);
  const { voucher } = await mintA.json();
  const voucherPaidB = await counterflareFetch(
    `${urlB}/sandbox/api/search`,
    {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ query: "cross-instance vercel voucher" }),
    },
    { fastLaneVoucher: voucher },
  );
  assert.equal(voucherPaidB.status, 200);
  assert.equal((await voucherPaidB.json()).ok, true);
});
