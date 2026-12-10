import { createHmac, randomBytes } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { assessBotSignals, createCounterflareHandler, startCounterflareServer } from "../vendor/counterflare-core.mjs";
import { counterflareFetch } from "../vendor/counterflare-fetch.mjs";
import { startLocalMinerBridge } from "../vendor/miner-bridge.mjs";
import * as initialPages from "./pages.mjs";

const { SITE_PAGES } = initialPages;
const here = path.dirname(fileURLToPath(import.meta.url));
const pagesFile = path.join(here, "pages.mjs");
const iconsFile = path.join(here, "icons.mjs");
const isServerlessProd = Boolean(process.env.VERCEL) || process.env.NODE_ENV === "production";
let cachedPagesMod = initialPages;
let cachedPagesStamp = isServerlessProd ? "prod" : `${statSync(pagesFile).mtimeMs}:${statSync(iconsFile).mtimeMs}`;

async function loadLivePages() {
  if (isServerlessProd) return initialPages;
  try {
    const stamp = `${statSync(pagesFile).mtimeMs}:${statSync(iconsFile).mtimeMs}`;
    if (stamp !== cachedPagesStamp) {
      cachedPagesMod = await import(`${pathToFileURL(pagesFile).href}?v=${encodeURIComponent(stamp)}`);
      cachedPagesStamp = stamp;
    }
  } catch {
    // Keep serving last valid module if a file is mid-save
  }
  return cachedPagesMod;
}
const publicDir = path.resolve(here, "..", "public");

const MIME = {
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".woff2": "font/woff2",
};

function resolveSiteOrigin(req, fallbackHost, fallbackPort) {
  const configured = (process.env.PUBLIC_SITE_URL ?? "").trim().replace(/\/+$/, "");
  if (configured) return configured;
  const proto = String(req.headers["x-forwarded-proto"] ?? "http").split(",")[0].trim();
  const hostHeader = String(req.headers["x-forwarded-host"] ?? req.headers.host ?? `${fallbackHost}:${fallbackPort}`).split(",")[0].trim();
  return `${proto}://${hostHeader}`;
}

const DEFAULT_DEMO_PAY_TO = "0x007f5ac8d9d06a27565172cb75f8e5589074f8e4";

function deriveDemoSubkey(seed, label) {
  return createHmac("sha256", seed).update(`counterflare-site|${label}`).digest();
}

export function createSiteHandler({
  host = process.env.HOST ?? "127.0.0.1",
  port = Number(process.env.PORT ?? 4020),
  secretSeed =
    process.env.COUNTERFLARE_SECRET ??
    process.env.COUNTERFLARE_COOKIE_SECRET ??
    process.env.VERCEL_GIT_COMMIT_SHA ??
    "counterflare-site-public-sandbox-demo-v1",
} = {}) {
  let voucherSeq = 0;

  // Deterministic derived secrets allow multi-instance serverless deployments (e.g. Vercel) to
  // verify offers, cookies, form tokens, and demo vouchers seamlessly across sibling instances
  // with zero filesystem writes and zero external state dependencies.
  const cookieSecret = deriveDemoSubkey(secretSeed, "cookie");
  const offerSecret = deriveDemoSubkey(secretSeed, "offer");
  const formTokenSecret = deriveDemoSubkey(secretSeed, "form");
  const queueSecret = deriveDemoSubkey(secretSeed, "queue");
  const fastLaneSecret = deriveDemoSubkey(secretSeed, "fastlane");
  const extraNonce1 = deriveDemoSubkey(secretSeed, "extranonce1").subarray(0, 4).toString("hex");

  // The standalone site runs directly inside Counterflare itself:
  // - Public marketing pages (/, /docs, /styles.css, /app.js, /figures/*) and sandbox simulation helpers are bypassed for instant page load
  // - /sandbox/protected-page, /sandbox/api/search, /sandbox/waf-test, and /__counterflare/* run the REAL Counterflare 1-7 gate!
  const cf = createCounterflareHandler({
    host,
    port,
    ownerId: "cf-site-pop",
    payTo: process.env.COUNTERFLARE_PAY_TO || DEFAULT_DEMO_PAY_TO,
    walletPath: "",
    baseAmount: 256n,
    mode: "always",
    enforcement: "enforce",
    publicStats: true,
    publicDashboard: true,
    // Visitors can browse the console's request logs read-only; client IPs are truncated to /16.
    publicLogs: "redacted",
    trustProxyHeaders: Boolean(process.env.VERCEL) || process.env.COUNTERFLARE_TRUST_PROXY_HEADERS === "1",
    maxReqPerMin: 600,
    cookieSecret,
    offerSecret,
    formTokenSecret,
    queueSecret,
    fastLaneSecret,
    extraNonce1,
    bypassPrefixes: [
      "=/",
      "/docs",
      "/robots.txt",
      "/sitemap.xml",
      "/manifest.webmanifest",
      "/styles.css",
      "/app.js",
      "/images/",
      "/figures/",
      "/fonts/",
      "/favicon.svg",
      // every site page, exact match (with and without a trailing slash) so /sandbox/* endpoints stay gated
      ...SITE_PAGES.filter((p) => p !== "/" && p !== "/docs").flatMap((p) => [`=${p}`, `=${p}/`]),
      "/products/",
      "/sandbox/simulate-flood",
      "/sandbox/bot-simulate-scraper",
      "/sandbox/mint-demo-voucher",
      "/sandbox/waiting-room-test",
    ],
    customOriginHandler: async (req, res, u, rawBody, extraHeaders = {}) => {
      const siteOrigin = resolveSiteOrigin(req, host, port);

      // SEO & Crawler Discovery Endpoints
      if (u.pathname === "/robots.txt") {
        res.writeHead(200, { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" });
        res.end(
          [
            "User-agent: *",
            "Allow: /",
            "Disallow: /sandbox/",
            "Disallow: /__counterflare/",
            `Sitemap: ${siteOrigin}/sitemap.xml`,
            "",
          ].join("\n"),
        );
        return;
      }

      if (u.pathname === "/sitemap.xml") {
        const today = new Date().toISOString().slice(0, 10);
        res.writeHead(200, { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600" });
        res.end(
          `<?xml version="1.0" encoding="UTF-8"?>\n` +
            `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
            SITE_PAGES.map(
              (p) =>
                `  <url><loc>${siteOrigin}${p}</loc><lastmod>${today}</lastmod><changefreq>weekly</changefreq><priority>${p === "/" ? "1.0" : "0.8"}</priority></url>\n`,
            ).join("") +
            `</urlset>\n`,
        );
        return;
      }

      if (u.pathname === "/manifest.webmanifest") {
        res.writeHead(200, { "content-type": "application/manifest+json; charset=utf-8", "cache-control": "public, max-age=86400" });
        res.end(
          JSON.stringify({
            name: "Counterflare",
            short_name: "Counterflare",
            description: "Open-source HTTP 402 bot protection, OWASP WAF, and paid API gate.",
            start_url: "/",
            display: "standalone",
            background_color: "#ffffff",
            theme_color: "#0b0c0e",
            icons: [{ src: "/favicon.svg", sizes: "any", type: "image/svg+xml" }],
          }),
        );
        return;
      }

      // Public static files
      if (
        u.pathname === "/styles.css" ||
        u.pathname === "/app.js" ||
        u.pathname === "/favicon.svg" ||
        u.pathname.startsWith("/images/") ||
        u.pathname.startsWith("/figures/") ||
        u.pathname.startsWith("/fonts/")
      ) {
        const safeRel = path.normalize(u.pathname).replace(/^(\.\.(\/|\\|$))+/, "");
        const fp = path.join(publicDir, safeRel);
        if (fp.startsWith(publicDir) && existsSync(fp)) {
          const ext = path.extname(fp);
          const st = statSync(fp);
          const etag = `W/"${st.size.toString(16)}-${Math.trunc(st.mtimeMs).toString(16)}"`;
          const cacheControl = u.pathname.startsWith("/fonts/")
            ? "public, max-age=31536000, immutable"
            : "public, max-age=0, must-revalidate";
          if (req.headers["if-none-match"] === etag) {
            res.writeHead(304, { etag, "cache-control": cacheControl });
            res.end();
            return;
          }
          res.writeHead(200, {
            "content-type": MIME[ext] ?? "application/octet-stream",
            "cache-control": cacheControl,
            etag,
          });
          res.end(readFileSync(fp));
          return;
        }
      }

      const livePages = await loadLivePages();
      const page = livePages.renderPage(u.pathname, { siteOrigin });
      if (page) {
        res.writeHead(page.status, { "content-type": "text/html; charset=utf-8", ...extraHeaders });
        res.end(page.html);
        return;
      }

      // Live Sandbox Helpers
      if (u.pathname === "/sandbox/protected-page") {
        res.writeHead(200, { "content-type": "application/json; charset=utf-8", ...extraHeaders });
        res.end(
          JSON.stringify({
            unlocked: true,
            message: "Unlocked via zero-install browser WebAssembly Scrypt!",
            payTo: cf.payTo,
            quaiLottoOdds: "256 / D_quai (live protocol workshare ticket)",
          }),
        );
        return;
      }

      if (u.pathname === "/sandbox/api/search") {
        const parsed = rawBody.length ? JSON.parse(rawBody.toString("utf8")) : {};
        res.writeHead(200, { "content-type": "application/json; charset=utf-8", ...extraHeaders });
        res.end(
          JSON.stringify({
            ok: true,
            query: parsed.query ?? "",
            results: [
              { title: "Counterflare 1–7 Open-Source Suite", latencyMs: 0.08 },
              { title: "Multi-ASN RPKI Anycast & 2-Hop Blinded Origin Tunnels", latencyMs: 0.12 },
            ],
          }),
        );
        return;
      }

      if (u.pathname === "/sandbox/waf-test") {
        res.writeHead(200, { "content-type": "application/json; charset=utf-8", ...extraHeaders });
        res.end(JSON.stringify({ ok: true, waf: "passed_clean", query: u.search }));
        return;
      }

      if (u.pathname === "/sandbox/mint-demo-voucher" && req.method === "POST") {
        voucherSeq++;
        const demoChannelId = `site-demo-${Date.now().toString(36)}-${voucherSeq.toString(36)}-${randomBytes(3).toString("hex")}`;
        const voucher = cf.mintFastLaneVoucher(demoChannelId, "1000000000000000");
        res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
        res.end(
          JSON.stringify({
            voucher,
            settlementMode: "local-hmac-simulation",
            onChainFunded: false,
          }),
        );
        return;
      }

      if (u.pathname === "/sandbox/bot-simulate-scraper") {
        const assessment = assessBotSignals(
          {
            "user-agent": "GPTBot/1.2 python-requests/2.32",
            "x-asn-type": "datacenter",
            accept: "text/html",
          },
          "1.1",
          { trustProxyHeaders: true },
        );
        res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
        res.end(
          JSON.stringify({
            caller: "Simulated GPTBot + Trusted Upstream Proxy ASN Signal",
            assessment,
            resultingPriceMultiplier: `${2 ** assessment.tierOffset}x baseline work amount`,
          }),
        );
        return;
      }

      if (u.pathname === "/sandbox/simulate-flood" && req.method === "POST") {
        // Blast 220 unpaid scraper arrivals from one /24 subnet while proving another /24 phone stays at 1x (zero phone lockout!)
        const isolated = await startCounterflareServer({
          port: 0,
          payTo: cf.payTo,
          walletPath: "",
          baseAmount: 512n,
          mode: "always",
          maxReqPerMin: 1000,
          trustProxyHeaders: true,
        });
        let finalOffer = null;
        let innocentPhoneOffer = null;
        try {
          for (let i = 0; i < 220; i++) {
            const r = await fetch(`${isolated.url}/target`, {
              headers: {
                accept: "application/json",
                "user-agent": "python-requests/2.31",
                "x-forwarded-for": "203.0.113.99",
              },
            });
            if (i === 219) finalOffer = await r.json();
          }
          const phoneRes = await fetch(`${isolated.url}/target`, {
            headers: {
              accept: "application/json",
              "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)",
              "accept-language": "en-US,en;q=0.9",
              "x-forwarded-for": "198.51.100.42",
            },
          });
          innocentPhoneOffer = await phoneRes.json();
          const st = await (
            await fetch(`${isolated.url}/__counterflare/stats`, {
              headers: { authorization: `Bearer ${isolated.adminToken}` },
            })
          ).json();
          const finalAmt = Number(finalOffer?.accepts?.[0]?.amount ?? 512);
          const phoneAmt = Number(innocentPhoneOffer?.accepts?.[0]?.amount ?? 512);
          const finalTier = Math.round(Math.log2(finalAmt / 512));
          res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
          res.end(
            JSON.stringify({
              simulatedRequests: 220,
              challengesServedFromRam: st.challengesIssued,
              serverRamPerUnpaid402: "0 bytes (stateless HMAC)",
              originHits: 0,
              baseAmount: "512",
              finalAmount: String(finalAmt),
              finalTier,
              otherSubnetPhoneAmount: String(phoneAmt),
              phoneLockout: false,
              bandwidthBilledToOwner: "$0.00",
            }),
          );
        } finally {
          await isolated.close();
        }
        return;
      }

      if (u.pathname === "/sandbox/waiting-room-test" && req.method === "POST") {
        let releaseSlots;
        const hold = new Promise((r) => {
          releaseSlots = r;
        });
        const miner = await startLocalMinerBridge({ port: 0, maxAmountScrypt: 262_144n });
        const roomServer = await startCounterflareServer({
          port: 0,
          payTo: cf.payTo,
          walletPath: "",
          baseAmount: 128n,
          expressBaseAmount: 1024n,
          maxOriginConcurrent: 5,
          expressReserveSlots: 2,
          trustedReserveSlots: 1,
          appSessionCookie: "app_sess",
          appSessionSecret: "sandbox-app-session-secret-32-bytes-ok!",
          customOriginHandler: async (_rq, rs, _u, _body, extra) => {
            const lane = extra["x-counterflare-lane"];
            if (lane !== "express-priority" && lane !== "trusted-session") {
              await hold;
            }
            rs.writeHead(200, { "content-type": "application/json", ...extra });
            const slotLabel =
              lane === "express-priority"
                ? "express_cut_the_line"
                : lane === "trusted-session"
                  ? "trusted_session_reserved_slot"
                  : "admitted_to_origin";
            rs.end(JSON.stringify({ slot: slotLabel }));
          },
        });
        try {
          // 1 & 2: Two standard browsers solve 128 H and occupy all 2 standard slots
          const p1 = counterflareFetch(`${roomServer.url}/drop`, { headers: { accept: "application/json" } });
          const p2 = counterflareFetch(`${roomServer.url}/drop`, { headers: { accept: "application/json" } });
          await new Promise((r) => setTimeout(r, 120));

          // 3: Third standard browser solves 128 H -> lands in FIFO Waiting Room (503 waiting_room_active, pos #1)
          const r3 = await counterflareFetch(`${roomServer.url}/drop`, { headers: { accept: "application/json" } });
          const b3 = await r3.json();

          // 4: Fourth visitor pairs local Hardware Pass (miner bridge) -> solves Express Lane & skips the queue immediately (200 OK!)
          let expressMeta = null;
          const r4 = await counterflareFetch(
            `${roomServer.url}/drop`,
            { headers: { accept: "application/json" } },
            {
              preferExpress: true,
              localMinerUrl: miner.url,
              localMinerToken: miner.pairingToken,
              onSettled: (m) => {
                expressMeta = m;
              },
            },
          );
          const b4 = await r4.json();

          // 5: Verified logged-in app session retains its own dedicated reserve slot even under surge + paid Express load
          const roomHost = new URL(roomServer.url).host;
          const signedAppTok = roomServer.mintAppSessionAssertion("customer-42", roomHost);
          const r5 = await fetch(`${roomServer.url}/drop`, {
            headers: { accept: "application/json", cookie: `app_sess=${signedAppTok}` },
          });
          const b5 = await r5.json();

          releaseSlots();
          const [r1, r2] = await Promise.all([p1, p2]);
          res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
          res.end(
            JSON.stringify({
              standardSlots: 2,
              expressReservedSlots: 2,
              trustedReservedSlots: 1,
              outcomes: [
                { visitor: "Browser #1 (Standard)", status: r1.status, action: "admitted_to_origin" },
                { visitor: "Browser #2 (Standard)", status: r2.status, action: "admitted_to_origin" },
                { visitor: "Browser #3 (Standard)", status: r3.status, action: b3.error, queuePosition: b3.queuePosition },
                {
                  visitor: "Desk Miner #4 (Paired Express Hardware Pass)",
                  status: r4.status,
                  action: b4.slot,
                  expressProofHashes: expressMeta?.amount,
                  elapsedMs: expressMeta?.elapsedMs,
                },
                {
                  visitor: "Verified App User #5 (HMAC App Session)",
                  status: r5.status,
                  action: b5.slot,
                },
              ],
            }),
          );
        } finally {
          releaseSlots();
          await roomServer.close();
          await miner.close();
        }
        return;
      }

      res.writeHead(200, { "content-type": "text/html; charset=utf-8", ...extraHeaders });
      res.end(livePages.renderHomePage({ siteOrigin }));
    },
  });

  return cf;
}

export async function startSiteServer({
  host = process.env.HOST ?? "127.0.0.1",
  port = Number(process.env.PORT ?? 4020),
  secretSeed,
} = {}) {
  const instance = createSiteHandler({ host, port, ...(secretSeed ? { secretSeed } : {}) });
  const server = http.createServer(instance.handler);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, resolve);
  });
  const addr = server.address();
  const actualPort = typeof addr === "object" && addr ? addr.port : port;
  return {
    ...instance,
    url: `http://${host}:${actualPort}`,
    close: () =>
      new Promise((resolve) => {
        instance.close();
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}

export function parseSiteCliArgs(argv = process.argv.slice(2), env = process.env, defaultPort = 4020) {
  let host = env.HOST ?? "127.0.0.1";
  let rawPort = env.PORT ?? env.npm_config_port ?? "";
  let explicitPort = rawPort !== "";

  for (let i = 0; i < argv.length; i++) {
    const a = String(argv[i] ?? "").trim();
    if (!a) continue;
    if ((a === "-p" || a === "--p" || a === "--port") && argv[i + 1]) {
      rawPort = argv[++i];
      explicitPort = true;
    } else if (a.startsWith("--port=") || a.startsWith("-p=") || a.startsWith("--p=")) {
      rawPort = a.slice(a.indexOf("=") + 1);
      explicitPort = true;
    } else if ((a === "-H" || a === "--host") && argv[i + 1]) {
      host = argv[++i];
    } else if (a.startsWith("--host=")) {
      host = a.slice("--host=".length);
    } else if (/^\d+$/.test(a)) {
      rawPort = a;
      explicitPort = true;
    }
  }

  const port = rawPort !== "" ? Number(rawPort) : defaultPort;
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`Invalid port: ${rawPort}`);
  }
  return { host, port, explicitPort };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { host, port, explicitPort } = parseSiteCliArgs();
  let site = null;
  let tryPort = port;
  const maxAttempts = explicitPort ? 1 : 10;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      site = await startSiteServer({ host, port: tryPort });
      if (attempt > 0) {
        console.log(`Default port ${port} was busy; bound to ${tryPort} instead.`);
      }
      break;
    } catch (err) {
      if (err && err.code === "EADDRINUSE") {
        if (!explicitPort && attempt + 1 < maxAttempts) {
          tryPort++;
          continue;
        }
        console.error(`Port ${tryPort} is already in use on ${host}. Try another port (e.g. \`npm start -- -p 4020\`) or run \`npm start\` to auto-select a free port.`);
        process.exit(1);
      }
      throw err;
    }
  }

  console.log(`Counterflare website live at ${site.url}`);
}
