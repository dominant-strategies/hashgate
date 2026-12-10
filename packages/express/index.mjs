import { ensurePayToWallet, inspectWaf, verifyWorkProof } from "../../src/server.mjs";
import { randomBytes } from "node:crypto";

/**
 * In-process Express / Connect middleware enforcing Counterflare HTTP 402 work admission and post-gate WAF.
 */
export function counterflareExpress({
  payTo = "",
  walletPath = "",
  profile = "quai/scrypt-v1",
  amount = "1024",
  waf = true,
} = {}) {
  const wallet = ensurePayToWallet(payTo, { walletPath });
  const extraNonce1 = randomBytes(4).toString("hex");
  const jobs = new Map();
  const spent = new Map();

  function prune(nowSec) {
    for (const [id, job] of jobs) {
      if (job.expiresAt <= nowSec) jobs.delete(id);
    }
    for (const [fp, exp] of spent) {
      if (exp <= nowSec) spent.delete(fp);
    }
  }

  function issueJob() {
    const nowSec = Math.floor(Date.now() / 1000);
    prune(nowSec);
    const id = `express:${nowSec}:${randomBytes(3).toString("hex")}`;
    const addrHex = wallet.address.slice(2);
    const job = {
      id,
      expiresAt: nowSec + 20,
      refreshAfter: nowSec + 12,
      work: {
        extraNonce1,
        extraNonce2Size: 4,
        previousBlockHash: "000000000019d6689c085ae165831e934ff763ae46a2a6c172b3f1b60a8ce26f",
        coinbase1: "01000000010000000000000000000000000000000000000000000000000000000000000000ffffffff08",
        coinbase2: `ffffffff0100f2052a010000001976a914${addrHex}88ac00000000`,
        merkleBranches: [],
        version: "20000000",
        bits: "1d00ffff",
        time: (nowSec >>> 0).toString(16).padStart(8, "0"),
      },
    };
    jobs.set(id, job);
    return job;
  }

  return function middleware(req, res, next) {
    const nowSec = Math.floor(Date.now() / 1000);
    const sig = req.headers["payment-signature"];
    if (typeof sig === "string" && sig.length > 0 && sig.length <= 32768) {
      try {
        prune(nowSec);
        const parsed = JSON.parse(Buffer.from(sig, "base64").toString("utf8"));
        const job = jobs.get(parsed?.accepted?.extra?.job?.id);
        if (!job || job.expiresAt <= nowSec) throw new Error("invalid_work_stale");
        if (String(parsed?.accepted?.amount) !== String(amount) || String(parsed?.accepted?.payTo ?? "").toLowerCase() !== wallet.address) {
          throw new Error("invalid_work_payload");
        }
        const { fingerprint } = verifyWorkProof(profile, "quai:9", String(amount), job.work, parsed.payload?.solution ?? {});
        if (spent.has(fingerprint)) throw new Error("invalid_work_settled");
        spent.set(fingerprint, job.expiresAt + 30);
        res.setHeader(
          "PAYMENT-RESPONSE",
          Buffer.from(JSON.stringify({ success: true, transaction: fingerprint, network: "quai:9", amount: String(amount) })).toString("base64"),
        );
        if (waf) {
          const check = inspectWaf(req.url ?? "/", String(req.headers["user-agent"] ?? ""));
          if (check.blocked) {
            res.statusCode = 403;
            res.setHeader("content-type", "application/json");
            res.end(JSON.stringify({ error: "waf_blocked", rule: check.ruleId }));
            return;
          }
        }
        next();
        return;
      } catch (err) {
        const job = issueJob();
        const reqObj = {
          x402Version: 2,
          error: err instanceof Error && err.message.startsWith("invalid_") ? err.message : "invalid_work_payload",
          resource: { url: req.url ?? "/" },
          accepts: [{ scheme: "work", network: "quai:9", asset: "hash", amount: String(amount), payTo: wallet.address, maxTimeoutSeconds: 30, extra: { name: "x402-work", version: "1", profile, job } }],
        };
        res.statusCode = 402;
        res.setHeader("content-type", "application/json");
        res.setHeader("payment-required", Buffer.from(JSON.stringify(reqObj)).toString("base64"));
        res.end(JSON.stringify(reqObj));
        return;
      }
    }

    const job = issueJob();
    const reqObj = {
      x402Version: 2,
      resource: { url: req.url ?? "/" },
      accepts: [{ scheme: "work", network: "quai:9", asset: "hash", amount: String(amount), payTo: wallet.address, maxTimeoutSeconds: 30, extra: { name: "x402-work", version: "1", profile, job } }],
    };
    res.statusCode = 402;
    res.setHeader("content-type", "application/json");
    res.setHeader("payment-required", Buffer.from(JSON.stringify(reqObj)).toString("base64"));
    res.end(JSON.stringify(reqObj));
  };
}
