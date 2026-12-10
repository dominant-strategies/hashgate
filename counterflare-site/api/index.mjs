import { createSiteHandler } from "../src/server.mjs";

// Disable Vercel's automatic JSON body consumption so Counterflare enforces its own byte-limited raw payload checks & WAF inspection.
export const config = {
  api: {
    bodyParser: false,
  },
};

const site = createSiteHandler();

/**
 * Restores the original browser request URL (`pathname + raw query string`) when routed
 * through Vercel's `vercel.json` catch-all rewrite (`/api/index?__cf_path=/$1`), preserving
 * exact raw query bytes (critical for WAF SQLi/XSS/LFI test vectors and ticket parameters)
 * while preventing `%3F` / `%23` in paths from smuggling query parameters.
 */
export function restoreVercelRequestUrl(rawUrl) {
  const url = String(rawUrl ?? "/");
  const qIdx = url.indexOf("?");
  if (qIdx === -1) return url;
  const pathname = url.slice(0, qIdx);
  const rawQuery = url.slice(qIdx + 1);
  if (!rawQuery.includes("__cf_path=")) return url;

  let extractedPath = "";
  const keptParts = [];
  for (const part of rawQuery.split("&")) {
    if (!part) continue;
    if (part.startsWith("__cf_path=")) {
      const rawVal = part.slice("__cf_path=".length);
      let decoded = rawVal;
      if (/%2[fF]/.test(rawVal) || /%25/.test(rawVal)) {
        try {
          decoded = decodeURIComponent(rawVal);
        } catch {
          decoded = rawVal;
        }
      }
      extractedPath = decoded.replace(/\?/g, "%3F").replace(/#/g, "%23");
    } else {
      keptParts.push(part);
    }
  }

  if (!extractedPath) {
    extractedPath = pathname.startsWith("/api") ? "/" : pathname;
  }
  if (!extractedPath.startsWith("/")) extractedPath = "/" + extractedPath;
  if (extractedPath.startsWith("//")) extractedPath = "/" + extractedPath.replace(/^\/+/, "");
  return keptParts.length > 0 ? `${extractedPath}?${keptParts.join("&")}` : extractedPath;
}

export default async function vercelSiteHandler(req, res) {
  req.url = restoreVercelRequestUrl(req.url);
  if (req.headers["x-forwarded-host"]) {
    req.headers.host = String(req.headers["x-forwarded-host"]).split(",")[0].trim();
  }
  return site.handler(req, res);
}
