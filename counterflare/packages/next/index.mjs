/**
 * Next.js / Vercel Web-Fetch Middleware for Counterflare (`middleware.ts`).
 * Delegates job issuance and atomic proof consumption to an authenticated Counterflare
 * or x402.qu.ai facilitator backend while issuing host-only HttpOnly `x402_access` session grants.
 */
export function createCounterflareNextMiddleware({
  payTo,
  amount = "1024",
  profile = "quai/scrypt-v1",
  facilitatorUrl = "https://x402.qu.ai/v1/facilitator",
  enforcement = "enforce",
  protectedPrefixes = ["/"],
  bypassPrefixes = ["/_next/", "/favicon.ico", "/robots.txt", "/.well-known/"],
  cookieSecret = typeof process !== "undefined" ? process.env?.COUNTERFLARE_COOKIE_SECRET : undefined,
  fetchImpl = globalThis.fetch,
} = {}) {
  if (
    typeof cookieSecret !== "string" ||
    cookieSecret.length < 32 ||
    cookieSecret === "change-me-32-byte-secret"
  ) {
    throw new Error(
      "counterflare: cookieSecret (>= 32 chars, or COUNTERFLARE_COOKIE_SECRET env var) is required and must not use a placeholder secret",
    );
  }

  function constantTimeEqual(a, b) {
    if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
  }

  async function hmacSign(text) {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey("raw", enc.encode(cookieSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(text)));
    let bin = "";
    for (const b of sig) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function normalizePathname(rawPathname) {
    const parts = [];
    for (const seg of String(rawPathname || "/").replace(/\\/g, "/").split("/")) {
      if (!seg || seg === ".") continue;
      if (seg === "..") parts.pop();
      else parts.push(seg);
    }
    return "/" + parts.join("/");
  }

  return async function counterflareMiddleware(request) {
    const url = new URL(request.url);
    const cleanPath = normalizePathname(url.pathname);
    if (bypassPrefixes.some((p) => cleanPath.startsWith(p))) return null;
    if (!protectedPrefixes.some((p) => cleanPath.startsWith(p))) return null;

    const perRequestApi = cleanPath.startsWith("/api/") || cleanPath.includes("/api/");
    if (!perRequestApi) {
      const cookieHdr = request.headers.get("cookie") ?? "";
      const m = cookieHdr.match(/(?:^|;\s*)x402_access=([^;]+)/);
      if (m) {
        const [raw, sig] = m[1].split(".");
        if (raw && sig && constantTimeEqual(sig, await hmacSign(raw))) {
          try {
            const claims = JSON.parse(atob(raw.replace(/-/g, "+").replace(/_/g, "/")));
            if (claims.exp > Math.floor(Date.now() / 1000) && claims.aud === url.host) {
              return null; // Valid session -> continue to Next.js route
            }
          } catch {}
        }
      }
    }

    if (enforcement === "observe") {
      return null;
    }

    const paymentSig = request.headers.get("payment-signature");
    if (paymentSig) {
      if (request.headers.get("early-data") === "1") {
        return new Response(JSON.stringify({ error: "too_early_0rtt_rejected" }), { status: 425 });
      }
      const settleRes = await fetchImpl(`${facilitatorUrl}/settle`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ paymentSignature: paymentSig, resourceUrl: url.origin + cleanPath, payTo, amount, profile }),
      });
      if (settleRes.ok) {
        const settled = await settleRes.json();
        const nowSec = Math.floor(Date.now() / 1000);
        const claimsB64 = btoa(JSON.stringify({ aud: url.host, iat: nowSec, exp: nowSec + 600, gid: settled.transaction ?? "grant" }))
          .replace(/\+/g, "-")
          .replace(/\//g, "_")
          .replace(/=+$/, "");
        const sig = await hmacSign(claimsB64);
        return {
          authorized: true,
          headers: {
            "payment-response": btoa(JSON.stringify(settled)),
            ...(!perRequestApi ? { "set-cookie": `x402_access=${claimsB64}.${sig}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600` } : {}),
          },
        };
      }
    }

    const offerRes = await fetchImpl(`${facilitatorUrl}/challenge`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ resourceUrl: url.origin + cleanPath, payTo, amount, profile }),
    });
    const reqObj = await offerRes.json();
    const b64Req = btoa(JSON.stringify(reqObj));
    return new Response(JSON.stringify(reqObj), {
      status: 402,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "payment-required": b64Req,
        "cache-control": "private, no-store",
      },
    });
  };
}
