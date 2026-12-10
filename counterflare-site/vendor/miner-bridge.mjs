import http from "node:http";
import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { buildQuaiHeader } from "./counterflare-core.mjs";

const sha256 = (b) => createHash("sha256").update(b).digest();
const sha256d = (b) => sha256(sha256(b));

function isEligibleBrowserOrigin(rawOrigin) {
  try {
    const u = new URL(String(rawOrigin));
    if (u.origin.toLowerCase() !== String(rawOrigin).toLowerCase()) return false;
    if (u.protocol === "https:") return true;
    // Chrome Local Network Access requires HTTPS for public origins; allow localhost/loopback HTTP for local dev
    if (u.protocol === "http:" && (u.hostname === "127.0.0.1" || u.hostname === "localhost" || u.hostname === "[::1]")) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function constantTimeMatch(got, expected) {
  const a = Buffer.from(String(got ?? ""));
  const b = Buffer.from(String(expected ?? ""));
  return a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
}

/**
 * Opt-in, explicitly paired Local Hardware Pass / Desk-Miner Bridge (`http://127.0.0.1:8402`).
 * - Never uses wildcard CORS (`*`).
 * - Requires user-approved origins (`allowedOrigins` or explicit `/pair` handshake with terminal pairingToken).
 * - Enforces single-flight execution and a hard global compute budget across all paired origins combined.
 */
export async function startLocalMinerBridge({
  host = "127.0.0.1",
  port = 8402,
  allowNonLoopback = false,
  deviceName = "Counterflare Local Hardware Pass",
  pairingToken = process.env.COUNTERFLARE_MINER_TOKEN ?? "",
  allowedOrigins = [],
  maxAmountScrypt = 1_048_576n,
  maxAmountSha256d = 67_108_864n,
  maxSolvesPerOriginPerMin = 10,
  maxGlobalSolvesPerMin = 20,
  maxGlobalHashesPerMin = 4_194_304,
  maxConcurrentSolves = 1,
  externalHardwareSolver = null,
  nowFn = () => Date.now(),
} = {}) {
  if (!allowNonLoopback && host !== "127.0.0.1" && host !== "::1" && host !== "localhost") {
    throw new Error("Local miner bridge must bind to loopback (127.0.0.1 / ::1)");
  }

  const resolvedPairingToken = String(pairingToken ?? "").trim() || randomBytes(16).toString("hex");
  const grantSecret = randomBytes(32);
  const approvedOrigins = new Set();
  for (const orig of allowedOrigins) {
    if (isEligibleBrowserOrigin(orig)) approvedOrigins.add(new URL(orig).origin.toLowerCase());
  }

  const originBuckets = new Map();
  let globalWindowStartSec = 0;
  let globalSolvesInWindow = 0;
  let globalHashesInWindow = 0;
  let pairFailWindowSec = 0;
  let pairFailsInWindow = 0;
  let activeSolves = 0;
  let totalSolved = 0;
  let totalHashes = 0;

  function mintOriginGrant(normOrigin) {
    return createHmac("sha256", grantSecret).update(`miner-grant|${normOrigin}`).digest("base64url");
  }

  function extractBearer(req) {
    const auth = String(req.headers.authorization ?? "");
    if (auth.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim();
    return String(req.headers["x-counterflare-miner-token"] ?? "").trim();
  }

  function corsHeadersForOrigin(normOrigin) {
    if (!normOrigin) return { "cache-control": "no-store" };
    return {
      "access-control-allow-origin": normOrigin,
      "access-control-allow-methods": "GET, POST, OPTIONS",
      "access-control-allow-headers": "Content-Type, Authorization, X-Counterflare-Miner-Token",
      "access-control-allow-private-network": "true",
      vary: "Origin",
      "cache-control": "no-store",
    };
  }

  function verifyCallerAuthorization(req) {
    const rawOrigin = req.headers.origin;
    const token = extractBearer(req);
    if (rawOrigin !== undefined) {
      if (!isEligibleBrowserOrigin(rawOrigin)) {
        return { ok: false, status: 403, error: "https_origin_required_for_local_network_access", corsOrigin: "" };
      }
      const normOrigin = new URL(String(rawOrigin)).origin.toLowerCase();
      if (!approvedOrigins.has(normOrigin)) {
        return { ok: false, status: 403, error: "origin_not_paired", corsOrigin: "" };
      }
      const validGrant = constantTimeMatch(token, mintOriginGrant(normOrigin)) || constantTimeMatch(token, resolvedPairingToken);
      if (!validGrant) {
        return { ok: false, status: 401, error: "invalid_miner_token", corsOrigin: normOrigin };
      }
      return { ok: true, status: 200, error: "", corsOrigin: normOrigin, bucketKey: normOrigin };
    }
    // Non-browser caller (e.g. Node.js @counterflare/fetch): reject browser Sec-Fetch-Site requests missing Origin, and require pairingToken
    if (req.headers["sec-fetch-site"] && req.headers["sec-fetch-site"] !== "none") {
      return { ok: false, status: 403, error: "browser_origin_header_required", corsOrigin: "" };
    }
    if (!constantTimeMatch(token, resolvedPairingToken)) {
      return { ok: false, status: 401, error: "miner_pairing_token_required", corsOrigin: "" };
    }
    return { ok: true, status: 200, error: "", corsOrigin: "", bucketKey: "cli-local" };
  }

  function reserveComputeBudget(bucketKey, estimatedHashes) {
    const nowSec = Math.floor(nowFn() / 1000);
    if (nowSec - globalWindowStartSec >= 60) {
      globalWindowStartSec = nowSec;
      globalSolvesInWindow = 0;
      globalHashesInWindow = 0;
    }
    if (globalSolvesInWindow >= maxGlobalSolvesPerMin || globalHashesInWindow + estimatedHashes > maxGlobalHashesPerMin) {
      return { ok: false, error: "global_miner_budget_exceeded" };
    }
    let b = originBuckets.get(bucketKey);
    if (!b || nowSec - b.windowStart >= 60) {
      b = { count: 0, windowStart: nowSec };
    }
    if (b.count >= maxSolvesPerOriginPerMin) {
      return { ok: false, error: "origin_miner_quota_exceeded" };
    }
    b.count++;
    originBuckets.set(bucketKey, b);
    globalSolvesInWindow++;
    return { ok: true, error: "" };
  }

  function recordActualHashes(guesses) {
    globalHashesInWindow += guesses;
    totalHashes += guesses;
  }

  function solveNative(offer, remainingGlobalHashBudget) {
    const profile = offer?.extra?.profile;
    const job = offer?.extra?.job;
    if (!job?.work || (profile !== "quai/scrypt-v1" && profile !== "quai/sha256d-v1")) {
      throw new Error("Unsupported work profile");
    }
    const amt = BigInt(offer.amount);
    const cap = profile === "quai/scrypt-v1" ? maxAmountScrypt : maxAmountSha256d;
    if (amt <= 0n || amt > cap) {
      throw new Error(`Offer amount ${amt} exceeds local hardware guardrail (${cap})`);
    }
    const target = (1n << 256n) / amt - 1n;
    const extraNonce2 = "0x" + randomBytes(4).toString("hex");
    const timeHex = "0x" + String(job.work.time).replace(/^0x/i, "").toLowerCase();
    const startNonce = randomBytes(4).readUInt32LE(0);
    const baseHeader = buildQuaiHeader(job.work, {
      extraNonce2,
      time: timeHex,
      nonce: "0x00000000",
    });

    const maxTries = Math.min(remainingGlobalHashBudget, 2_000_000, Math.max(8192, Number(amt) * 10));
    if (maxTries <= 0) throw new Error("global_miner_budget_exceeded");
    const started = nowFn();
    for (let i = 0; i < maxTries; i++) {
      const nonce = (startNonce + i) >>> 0;
      baseHeader.writeUInt32LE(nonce, 76);
      const digest =
        profile === "quai/sha256d-v1"
          ? sha256d(baseHeader)
          : scryptSync(baseHeader, baseHeader, 32, { N: 1024, r: 1, p: 1 });
      const score = BigInt("0x" + Buffer.from(digest).reverse().toString("hex"));
      if (score <= target) {
        totalSolved++;
        recordActualHashes(i + 1);
        return {
          guesses: i + 1,
          elapsedMs: nowFn() - started,
          device: deviceName,
          solution: {
            extraNonce2,
            time: timeHex,
            nonce: "0x" + nonce.toString(16).padStart(8, "0"),
          },
        };
      }
    }
    recordActualHashes(maxTries);
    throw new Error("Hardware solver budget reached without hit; retry");
  }

  async function readJsonLimited(req, maxBytes = 65536) {
    const chunks = [];
    let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size > maxBytes) {
        const err = new Error("payload_too_large");
        err.statusCode = 413;
        throw err;
      }
      chunks.push(c);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  }

  const server = http.createServer(async (req, res) => {
    req.on("error", () => {});
    res.on("error", () => {});

    try {
      const rawOrigin = req.headers.origin;
      const eligibleOrigin = rawOrigin && isEligibleBrowserOrigin(rawOrigin) ? new URL(String(rawOrigin)).origin.toLowerCase() : "";

      if (req.method === "OPTIONS") {
        // Only echo CORS preflight headers for /pair (on eligible HTTPS/loopback origins) or already-paired origins
        if (req.url === "/pair" && eligibleOrigin) {
          res.writeHead(204, corsHeadersForOrigin(eligibleOrigin));
          res.end();
          return;
        }
        if (eligibleOrigin && approvedOrigins.has(eligibleOrigin)) {
          res.writeHead(204, corsHeadersForOrigin(eligibleOrigin));
          res.end();
          return;
        }
        res.writeHead(403, { "cache-control": "no-store" });
        res.end();
        return;
      }

      if (req.method === "POST" && req.url === "/pair") {
        if (!eligibleOrigin) {
          res.writeHead(403, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
          res.end(JSON.stringify({ ok: false, error: "https_origin_required_for_pairing" }));
          return;
        }
        const nowSec = Math.floor(nowFn() / 1000);
        if (nowSec - pairFailWindowSec >= 60) {
          pairFailWindowSec = nowSec;
          pairFailsInWindow = 0;
        }
        if (pairFailsInWindow >= 5) {
          res.writeHead(429, { ...corsHeadersForOrigin(eligibleOrigin), "content-type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, error: "pairing_rate_limited" }));
          return;
        }
        const body = await readJsonLimited(req, 4096);
        const submittedCode = String(body?.pairingToken ?? "").trim();
        if (!constantTimeMatch(submittedCode, resolvedPairingToken)) {
          pairFailsInWindow++;
          res.writeHead(401, { ...corsHeadersForOrigin(eligibleOrigin), "content-type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, error: "invalid_pairing_token" }));
          return;
        }
        approvedOrigins.add(eligibleOrigin);
        const originToken = mintOriginGrant(eligibleOrigin);
        res.writeHead(200, { ...corsHeadersForOrigin(eligibleOrigin), "content-type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, origin: eligibleOrigin, originToken }));
        return;
      }

      const auth = verifyCallerAuthorization(req);
      if (!auth.ok) {
        res.writeHead(auth.status, {
          ...corsHeadersForOrigin(auth.corsOrigin),
          "content-type": "application/json; charset=utf-8",
        });
        res.end(JSON.stringify({ ok: false, error: auth.error }));
        return;
      }

      if (req.method === "GET" && (req.url === "/status" || req.url === "/")) {
        res.writeHead(200, { ...corsHeadersForOrigin(auth.corsOrigin), "content-type": "application/json; charset=utf-8" });
        res.end(
          JSON.stringify({
            ok: true,
            device: deviceName,
            profiles: ["quai/scrypt-v1", "quai/sha256d-v1"],
            pairedOrigins: [...approvedOrigins],
            maxGlobalHashesPerMin,
            globalHashesUsedInWindow: globalHashesInWindow,
            totalSolved,
            totalHashes,
          }),
        );
        return;
      }

      if (req.method === "POST" && req.url === "/solve") {
        if (activeSolves >= maxConcurrentSolves) {
          res.writeHead(429, { ...corsHeadersForOrigin(auth.corsOrigin), "content-type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, error: "miner_busy" }));
          return;
        }
        const body = await readJsonLimited(req, 65536);
        const offer = body?.offer ?? body;
        const estHashes = Math.max(1, Number(offer?.amount ?? 0));
        if (!Number.isFinite(estHashes)) {
          res.writeHead(400, { ...corsHeadersForOrigin(auth.corsOrigin), "content-type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, error: "invalid_offer_amount" }));
          return;
        }
        const budget = reserveComputeBudget(auth.bucketKey, estHashes);
        if (!budget.ok) {
          res.writeHead(429, { ...corsHeadersForOrigin(auth.corsOrigin), "content-type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, error: budget.error }));
          return;
        }

        activeSolves++;
        try {
          const remainingBudget = Math.max(0, maxGlobalHashesPerMin - globalHashesInWindow);
          const result =
            typeof externalHardwareSolver === "function"
              ? await externalHardwareSolver(offer)
              : solveNative(offer, remainingBudget);
          if (typeof externalHardwareSolver === "function") {
            totalSolved++;
            recordActualHashes(Number(result?.guesses ?? estHashes));
          }
          res.writeHead(200, { ...corsHeadersForOrigin(auth.corsOrigin), "content-type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: true, ...result }));
        } catch (err) {
          res.writeHead(400, { ...corsHeadersForOrigin(auth.corsOrigin), "content-type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }));
        } finally {
          activeSolves--;
        }
        return;
      }

      res.writeHead(404, { ...corsHeadersForOrigin(auth.corsOrigin), "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: "not_found" }));
    } catch (err) {
      const code = err?.statusCode === 413 ? 413 : 400;
      res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      res.end(JSON.stringify({ ok: false, error: code === 413 ? "payload_too_large" : "bad_request" }));
    }
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, resolve);
  });
  const addr = server.address();
  const actualPort = typeof addr === "object" && addr ? addr.port : port;
  return {
    url: `http://${host}:${actualPort}`,
    port: actualPort,
    pairingToken: resolvedPairingToken,
    approveOrigin(orig) {
      if (!isEligibleBrowserOrigin(orig)) throw new Error(`Ineligible browser origin: ${orig}`);
      const norm = new URL(orig).origin.toLowerCase();
      approvedOrigins.add(norm);
      return mintOriginGrant(norm);
    },
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}
