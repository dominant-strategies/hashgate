// Admin console backend: console view, telemetry, logs (auth + redaction), access rules,
// admin command validation, the synthetic-traffic token, and the built console page itself.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startDemoTraffic } from "../src/demo-traffic.mjs";
import { parseAccessRuleTarget, parseLocationString, startHashGateServer } from "../src/server.mjs";
import { createTelemetry, redactIp } from "../src/telemetry.mjs";

const ADMIN = "test-admin-token";
const SYNTH = "test-synthetic-token";
const here = path.dirname(fileURLToPath(import.meta.url));

async function boot(t, opts = {}) {
  const cf = await startHashGateServer({ port: 0, baseAmount: 128n, mode: "always", adminToken: ADMIN, ...opts });
  t.after(() => cf.close());
  const get = (p, headers = {}) => fetch(`${cf.url}${p}`, { headers: { accept: "application/json", ...headers }, redirect: "manual" });
  const authed = (p) => get(p, { authorization: `Bearer ${ADMIN}` });
  const admin = async (body) => {
    const r = await fetch(`${cf.url}/__hashgate/admin`, {
      method: "POST",
      headers: { authorization: `Bearer ${ADMIN}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return { status: r.status, json: await r.json() };
  };
  const logs = async (q) => (await (await authed(`/__hashgate/logs?${new URLSearchParams(q)}`)).json()).entries;
  return { cf, get, authed, admin, logs };
}

test("target and location parsers", () => {
  assert.deepEqual(parseAccessRuleTarget("de"), { kind: "country", value: "DE", label: "DE" });
  assert.equal(parseAccessRuleTarget("198.51.100.7/24").kind, "cidr");
  assert.equal(parseAccessRuleTarget("198.51.100.7/24").label, "198.51.100.0/24");
  assert.equal(parseAccessRuleTarget("10.0.0.0/4"), null, "ranges wider than /8 are refused");
  assert.equal(parseAccessRuleTarget("2001:db8::1").kind, "ip");
  assert.equal(parseAccessRuleTarget("not-an-ip"), null);
  assert.deepEqual(parseLocationString("50.11,8.68,Frankfurt"), { lat: 50.11, lon: 8.68, label: "Frankfurt" });
  assert.equal(parseLocationString("91,0"), null);
  assert.equal(redactIp("203.0.113.77"), "203.0.x.x");
});

test("telemetry: HyperLogLog unique IPs, outcome series and bounded logs", () => {
  let now = Date.UTC(2026, 0, 1, 12, 0, 0);
  const tel = createTelemetry({ nowFn: () => now, logSize: 50 });
  for (let i = 0; i < 2000; i++) {
    const ctx = tel.begin({ ip: `10.${(i >> 8) & 255}.${i & 255}.1`, country: "US", method: "GET", host: "h", path: "/", query: "", ua: "x", bot: { class: "likely_human", signals: [] } });
    tel.tag(ctx, i % 4 === 0 ? "challenge_402" : "settled_standard", "");
    tel.finish(ctx, i % 4 === 0 ? 402 : 200);
    if (i % 100 === 0) now += 1000;
  }
  const snap = tel.snapshot({ range: "1h", includePrivate: true });
  assert.equal(snap.series.t.length, 60);
  assert.equal(snap.totals.total, 2000);
  assert.equal(snap.totals.challenged, 500);
  assert.equal(snap.totals.settled, 1500);
  assert.ok(Math.abs(snap.totals.uniqueIps - 2000) / 2000 < 0.1, `HLL estimate ${snap.totals.uniqueIps}`);
  assert.equal(tel.logs({ type: "access", limit: 500 }).total, 50, "access log ring is bounded");
});

test("synthetic traffic count uses the same cutoff as the request totals", () => {
  let now = Date.UTC(2026, 0, 1, 11, 30);
  const tel = createTelemetry({ nowFn: () => now });
  tel.finish(tel.begin({ synthetic: true }), 200);
  now += 31 * 60_000;
  tel.finish(tel.begin({ synthetic: true }), 200);
  const snap = tel.snapshot({ range: "30m" });
  assert.equal(snap.totals.total, 1);
  assert.equal(snap.synthetic, 1);
});

test("console view, logs auth, synthetic token and geo trust", async (t) => {
  const { cf, get, authed, logs } = await boot(t, { syntheticTrafficToken: SYNTH, location: { lat: 50.1, lon: 8.7, label: "FRA" } });

  // Untrusted client: X-Forwarded-For / CF-IPCountry are ignored
  assert.equal((await get("/", { "x-forwarded-for": "198.18.0.9", "cf-ipcountry": "DE" })).status, 402);
  // Loopback + synthetic token: forwarded IP and geo are trusted and the request is labelled synthetic
  assert.equal((await get("/pricing", { "x-hashgate-synthetic": SYNTH, "x-forwarded-for": "198.18.0.9", "cf-ipcountry": "DE" })).status, 402);
  // Wrong token is not trusted
  await get("/wrong", { "x-hashgate-synthetic": "nope", "x-forwarded-for": "198.18.0.10", "cf-ipcountry": "FR" });

  assert.equal((await get("/__hashgate/stats?view=console")).status, 401, "stats stay private by default");
  assert.equal((await get("/__hashgate/logs?type=access")).status, 401, "logs need the admin token");

  const stats = await (await authed("/__hashgate/stats?view=console&range=30m")).json();
  const c = stats.console;
  assert.equal(c.auth.authenticated, true);
  assert.equal(c.runtime.startsWith("node"), true);
  assert.deepEqual(c.node.location, { lat: 50.1, lon: 8.7, label: "FRA" });
  assert.equal(c.telemetry.range, "30m");
  assert.equal(c.telemetry.series.t.length, 30);
  assert.ok(c.telemetry.totals.challenged >= 3);
  assert.equal(c.telemetry.synthetic, 1);
  assert.ok(Array.isArray(c.waf.rules) && c.waf.rules.length === 5);
  assert.ok(Array.isArray(c.accessRules));

  const entries = await logs({ type: "access", limit: "20" });
  const byPath = Object.fromEntries(entries.map((e) => [e.path, e]));
  assert.equal(byPath["/"].ip, "127.0.0.1");
  assert.equal(byPath["/"].country, "LAN");
  assert.equal(byPath["/"].synthetic, false);
  assert.equal(byPath["/pricing"].ip, "198.18.0.9");
  assert.equal(byPath["/pricing"].country, "DE");
  assert.equal(byPath["/pricing"].synthetic, true);
  assert.equal(byPath["/wrong"].ip, "127.0.0.1");
  assert.equal(byPath["/wrong"].synthetic, false);
  assert.equal(byPath["/pricing"].outcome, "challenged");

  // Filters and paging
  assert.ok((await logs({ type: "access", synthetic: "hide" })).every((e) => !e.synthetic));
  assert.deepEqual((await logs({ type: "access", country: "DE" })).map((e) => e.path), ["/pricing"]);
  const newest = entries[0].id;
  assert.equal((await logs({ type: "access", after: String(newest) })).length, 0);

  // Console endpoints themselves are not recorded as traffic
  assert.ok(!entries.some((e) => e.path.startsWith("/__hashgate/stats")));
  assert.ok(cf.url);
});

test("access rules: validation, block/allow, audit trail and exemption for console paths", async (t) => {
  const { get, authed, admin, logs } = await boot(t);

  assert.equal((await admin({ addAccessRule: { target: "999.1.1.1", action: "block" } })).json.error, "invalid_access_rule_target");
  assert.equal((await admin({ addAccessRule: { target: "127.0.0.1", action: "nuke" } })).status, 400);
  assert.equal((await admin({ maxReqPerMin: 2 })).json.error, "invalid_max_req_per_min");
  assert.equal((await admin({ location: { lat: 123, lon: 0 } })).json.error, "invalid_location");

  const added = await admin({ addAccessRule: { target: "127.0.0.0/24", action: "block", note: "test" } });
  assert.equal(added.status, 200);
  const rule = added.json.accessRules.find((r) => r.target === "127.0.0.0/24");
  assert.ok(rule);
  assert.equal((await admin({ addAccessRule: { target: "127.0.0.0/24", action: "block" } })).json.error, "access_rule_exists");

  const blocked = await get("/");
  assert.equal(blocked.status, 403);
  assert.equal((await blocked.json()).error, "blocked_by_access_rule");
  // The console keeps working for the admin even when their own network is blocked
  assert.equal((await authed("/__hashgate/stats?view=console")).status, 200);
  const sec = await logs({ type: "security" });
  assert.ok(sec.some((e) => e.action === "access_rule_block" && e.severity === "high"));

  assert.equal((await admin({ removeAccessRule: rule.id })).status, 200);
  assert.equal((await get("/")).status, 402);

  // Allow rule skips the proof
  const allow = await admin({ addAccessRule: { target: "127.0.0.1", action: "allow" } });
  assert.equal(allow.status, 200);
  assert.equal((await get("/")).status, 200);

  // WAF rule toggle + payload tester
  assert.equal((await admin({ wafRule: { id: "OWASP-942100-SQLI", enabled: false } })).status, 200);
  const probe = (await admin({ wafTest: { url: "/q?id=1 union select 1" } })).json.wafTest;
  assert.equal(probe.matchedRule, "OWASP-942100-SQLI");
  assert.equal(probe.blocked, false, "disabled rule still reports the match but does not block");

  const audit = await logs({ type: "audit" });
  const actions = audit.map((e) => e.action);
  for (const a of ["access_rule_added", "access_rule_removed", "waf_rule"]) assert.ok(actions.includes(a), `audit has ${a}: ${actions}`);
});

test("public stats with redacted public logs", async (t) => {
  const { get } = await boot(t, { publicStats: true, publicLogs: "redacted", syntheticTrafficToken: SYNTH });
  await get("/x", { "x-hashgate-synthetic": SYNTH, "x-forwarded-for": "203.0.113.77" });
  const pub = await (await get("/__hashgate/stats?view=console")).json();
  assert.equal(pub.console.auth.authenticated, false);
  assert.equal(pub.console.accessRules, null, "rules stay private");
  assert.equal(pub.console.telemetry.top.ips, undefined, "client IPs stay private");
  const r = await get("/__hashgate/logs?type=access");
  assert.equal(r.status, 200);
  const body = await r.json();
  assert.equal(body.redacted, true);
  assert.ok(body.entries.length > 0);
  assert.ok(body.entries.every((e) => !/203\.0\.113\.77/.test(JSON.stringify(e))));
  assert.equal((await get("/__hashgate/logs?type=audit")).status, 401, "audit trail is never public");
});

test("built console page is self-contained and CSP-compatible", () => {
  const html = readFileSync(path.join(here, "..", "embedded", "dashboard.html"), "utf8");
  assert.ok(html.length > 50_000);
  // Strip the inline bundle (its code samples mention <script src=...>) and check the real markup.
  const markup = html.replace(/<script>[\s\S]*<\/script>/i, "").replace(/<style>[\s\S]*<\/style>/i, "");
  assert.ok(!/<script/i.test(markup), "no external scripts");
  assert.ok(!/<link[^>]+stylesheet/i.test(markup), "no external stylesheets");
  assert.ok(!/https?:\/\//.test(markup.replace(/<a\b[^>]*>/gi, "")), "no external assets in the shell");
  assert.ok(!/GEO:BEGIN\*\/null/.test(html), "geo raster is embedded");
  assert.equal((html.match(/<\/script>/gi) ?? []).length, 1);
  const go = readFileSync(path.join(here, "..", "internal", "dashboard", "console.html"), "utf8");
  assert.equal(go, html, "Go embed copy matches the Node copy (run node scripts/build-console.mjs)");
});

function loadPlaywrightOptional() {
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
    } catch {}
  }
  return null;
}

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

test("Console UI & Demo Origin E2E in Chromium: #token sign-in, Home summary, Overview globe, command palette, WAF probe, and Fresh token widget", async (t) => {
  const pw = loadPlaywrightOptional();
  if (!pw) {
    t.skip("playwright not installed in test search path");
    return;
  }

  const cf = await startHashGateServer({
    port: 0,
    baseAmount: 64n,
    mode: "always",
    adminToken: ADMIN,
    syntheticTrafficToken: SYNTH,
    demoTraffic: true,
    location: { lat: 50.11, lon: 8.68, label: "Frankfurt" },
  });
  const traffic = startDemoTraffic({
    baseUrl: cf.url,
    token: SYNTH,
    rate: 12,
    mintVoucher: cf.mintFastLaneVoucher,
  });
  t.after(async () => {
    await traffic.stop();
    await cf.close();
  });

  const browser = await pw.chromium.launch({
    executablePath: detectChromiumExecutable(),
    args: ["--no-sandbox", "--disable-crash-reporter", "--disable-gpu"],
    env: { ...process.env, HOME: "/tmp" },
  });
  t.after(async () => {
    await browser.close();
  });

  const context = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));

  // 1. Open Admin Console via signed-in fragment URL: token is scrubbed from location.hash and admin state is active
  await page.goto(`${cf.url}/__hashgate/dashboard#token=${ADMIN}`, { waitUntil: "load" });
  await page.waitForFunction(() => !location.hash.includes("token=") && document.getElementById("avatar")?.classList.contains("on"));
  assert.equal(await page.evaluate(() => location.hash), "#/home");
  await page.waitForFunction(() => (document.querySelector(".hero-sub")?.textContent ?? "").includes("handled"));
  assert.equal(await page.locator('.topbar a[href="/"]').count(), 1, "topbar has quick link to protected site");

  // 2. Navigate to Overview: dotted globe renders pixels and traffic bars populate
  await page.locator('.hero-sub a[href="#/overview"]').click();
  await page.getByRole("heading", { name: "Proof verification" }).waitFor();
  await page.getByRole("heading", { name: "AI request costs" }).waitFor();
  await page.waitForFunction(() => {
    const c = document.querySelector(".globe-wrap canvas");
    if (!c || !c.width) return false;
    const px = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    let lit = 0;
    for (let i = 3; i < px.length; i += 4 * 97) if (px[i] > 0) lit++;
    return lit > 50;
  });

  // 3. Command palette (Ctrl+K) + dark mode toggle + Recents clear button
  await page.keyboard.press("Control+k");
  await page.waitForSelector(".cmdk");
  await page.keyboard.press("Escape");
  assert.equal(await page.locator(".cmdk").count(), 0);
  await page.click("#theme-btn");
  assert.equal(await page.getAttribute("html", "data-theme"), "dark");
  await page.click('a.nav-item[href="#/home"]');
  await page.waitForFunction(() => !document.querySelector(".col-head button.more")?.hidden);
  await page.click(".col-head button.more");
  await page.waitForFunction(() => Boolean(document.querySelector(".col-head button.more")?.hidden));

  // 4. Open Demo Origin (/): solves 402 interstitial, renders "What the gate saw", WAF probe, and Fresh token button
  await page.goto(`${cf.url}/`, { waitUntil: "load" });
  await page.waitForSelector("#unlocked-badge", { timeout: 15_000 });
  await page.waitForFunction(() => (document.getElementById("saw-ja4")?.textContent ?? "") !== "…");
  await page.waitForFunction(() => Boolean(document.querySelector('#demo-form input[name="x402_verify"]')?.value));
  await page.click("#submit-form");
  await page.waitForFunction(() => (document.getElementById("form-out")?.textContent ?? "").includes('"success": true'));
  assert.equal(await page.isVisible("#reset-form-token"), true);
  await page.click("#reset-form-token");
  await page.waitForFunction(() => (document.getElementById("form-result")?.textContent ?? "").includes("Fresh one-time token ready"));

  // WAF probe button triggers OWASP-942100-SQLI block cleanly
  await page.click('button[data-probe*="union%20select"]');
  await page.waitForFunction(() => (document.getElementById("probe-list")?.textContent ?? "").includes("OWASP-942100-SQLI"));

  assert.deepEqual(pageErrors, []);
});
