// Synthetic demo traffic for `counterflare demo`.
//
// A worker thread drives real HTTP requests through the running gate so the admin console has
// something to show: browsers that solve the WASM proof and keep browsing on their session,
// AI agents paying per API call, datacenter scraper floods that never pay (402 -> 429), a few
// clients that pay once and then probe the WAF, replayed proofs, and AI crawlers. Every request
// carries the per-run synthetic token, so the gate trusts its X-Forwarded-For / CF-IPCountry
// headers (loopback only) and the console labels it "synthetic".

import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";

const here = path.dirname(fileURLToPath(import.meta.url));

export function startDemoTraffic({ baseUrl, token, rate = 3, mintVoucher = null } = {}) {
  const worker = new Worker(fileURLToPath(import.meta.url), { workerData: { baseUrl, token, rate } });
  worker.on("message", (msg) => {
    if (msg?.type === "voucher" && typeof mintVoucher === "function") {
      try {
        worker.postMessage({ type: "voucher", id: msg.id, voucher: mintVoucher(msg.channelId, msg.cumAmount) });
      } catch {
        worker.postMessage({ type: "voucher", id: msg.id, voucher: null });
      }
    }
  });
  worker.on("error", (err) => console.error(`demo traffic stopped: ${err?.message ?? err}`));
  worker.unref();
  return { stop: () => worker.terminate() };
}

if (!isMainThread && workerData?.baseUrl) {
  const fetchDir = existsSync(path.join(here, "counterflare-fetch.mjs")) ? here : path.resolve(here, "..", "embedded");
  const { decodeBase64Json, encodeBase64Json, selectWorkOffer, solveWorkOffer } = await import(
    pathToFileURL(path.join(fetchDir, "counterflare-fetch.mjs")).href
  );
  runTraffic({ ...workerData, decodeBase64Json, encodeBase64Json, selectWorkOffer, solveWorkOffer });
}

function runTraffic({ baseUrl, token, rate, decodeBase64Json, encodeBase64Json, selectWorkOffer, solveWorkOffer }) {
  const rnd = Math.random;
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const weighted = (pairs) => {
    const total = pairs.reduce((a, [, w]) => a + w, 0);
    let x = rnd() * total;
    for (const [v, w] of pairs) if ((x -= w) <= 0) return v;
    return pairs[pairs.length - 1][0];
  };

  const COUNTRIES = [
    ["US", 30], ["DE", 8], ["GB", 7], ["JP", 6], ["IN", 6], ["BR", 5], ["FR", 5], ["CA", 4], ["NL", 3], ["SG", 3],
    ["AU", 3], ["KR", 3], ["MX", 2], ["ES", 2], ["IT", 2], ["PL", 2], ["SE", 2], ["ID", 2], ["CH", 1.5], ["HK", 1.5],
    ["TR", 1.5], ["VN", 1.5], ["TW", 1.5], ["RU", 1.5], ["CN", 1.5], ["ZA", 1], ["NG", 1], ["AR", 1], ["BE", 1],
    ["IE", 1], ["UA", 1], ["PH", 1], ["CO", 1], ["TH", 1], ["MY", 1], ["EG", 0.5], ["CL", 0.5], ["NZ", 0.5],
    ["FI", 0.5], ["NO", 0.5], ["DK", 0.5], ["PT", 0.5], ["IL", 0.5], ["AE", 0.5], ["SA", 0.5], ["PK", 0.5],
    ["BD", 0.5], ["KE", 0.3], ["KZ", 0.3], ["PE", 0.3],
  ];
  const DATACENTER_COUNTRIES = [["US", 4], ["DE", 2], ["NL", 2], ["SG", 2], ["CN", 2], ["RU", 1], ["FR", 1]];
  const BROWSER_UAS = [
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_6) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
    "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
  ];
  const LANGS = ["en-US,en;q=0.9", "de-DE,de;q=0.9,en;q=0.8", "ja-JP,ja;q=0.9", "fr-FR,fr;q=0.9", "pt-BR,pt;q=0.9", "en-GB,en;q=0.9"];
  const SCRAPER_UAS = ["python-requests/2.32.3", "Scrapy/2.11.2 (+https://scrapy.org)", "Go-http-client/1.1", "curl/8.7.1", "aiohttp/3.10.5", ""];
  const AI_CRAWLER_UAS = [
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)",
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)",
    "CCBot/2.0 (https://commoncrawl.org/faq/)",
    "Mozilla/5.0 (compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)",
  ];
  const AGENT_UAS = ["acme-agent/1.4 (+https://agents.example)", "node-fetch/3.3 shop-assistant", "undici/6 research-agent", "httpx/0.27.2"];
  const PAGES = ["/", "/", "/pricing", "/docs", "/docs/getting-started", "/blog", "/blog/edge-without-captchas", "/about", "/products", "/products/widget", "/login", "/careers", "/changelog"];
  const SCRAPE_PATHS = () => pick([`/products/${1000 + Math.floor(rnd() * 9000)}`, `/search?q=${pick(["shoes", "gpu", "laptop", "price"])}&page=${1 + Math.floor(rnd() * 40)}`, `/blog/${Math.floor(rnd() * 500)}`, "/sitemap.xml", "/api/catalog"]);
  const WAF_PROBES = [
    "/search?q=1%27%20union%20select%20username,password%20from%20users--%20",
    "/login?next=javascript:alert(document.cookie)",
    "/download?file=../../../../etc/passwd",
    "/search?q=%3Cscript%3Efetch(%27//x.example%27)%3C/script%3E",
    "/api/export?cmd=;cat%20/etc/shadow%20",
    "/proxy?url=http://169.254.169.254/latest/meta-data/",
    "/item?id=1%20or%201=1",
    "/static/..%2f..%2f..%2fproc/self/environ",
  ];

  const ipFor = (subnet) => `${subnet}.${2 + Math.floor(rnd() * 250)}`;
  const newSubnet = () => `198.${18 + Math.floor(rnd() * 2)}.${Math.floor(rnd() * 256)}`;

  let inflightSolves = 0;
  const MAX_SOLVES = 2;
  const pendingVoucher = new Map();
  let voucherSeq = 0;
  parentPort.on("message", (m) => {
    if (m?.type === "voucher") {
      pendingVoucher.get(m.id)?.(m.voucher);
      pendingVoucher.delete(m.id);
    }
  });
  const requestVoucher = (channelId, cumAmount) =>
    new Promise((resolve) => {
      const id = ++voucherSeq;
      pendingVoucher.set(id, resolve);
      parentPort.postMessage({ type: "voucher", id, channelId, cumAmount });
      setTimeout(() => {
        if (pendingVoucher.has(id)) {
          pendingVoucher.delete(id);
          resolve(null);
        }
      }, 2000);
    });

  function headersFor(v, extra = {}) {
    const h = {
      "x-counterflare-synthetic": token,
      "x-forwarded-for": v.ip,
      "cf-ipcountry": v.country,
      ...(v.ua ? { "user-agent": v.ua } : { "user-agent": "" }),
      ...(v.datacenter ? { "x-asn-type": "datacenter" } : {}),
      ...(v.lang ? { "accept-language": v.lang } : {}),
      ...(v.cookie ? { cookie: v.cookie } : {}),
      ...extra,
    };
    return h;
  }

  async function send(v, pathName, { method = "GET", accept = "text/html,application/xhtml+xml", body, signature } = {}) {
    const res = await fetch(baseUrl + pathName, {
      method,
      headers: headersFor(v, {
        accept,
        ...(body ? { "content-type": "application/json" } : {}),
        ...(signature ? { "payment-signature": signature } : {}),
      }),
      body,
      redirect: "manual",
    });
    const cookies = res.headers.getSetCookie?.() ?? [];
    for (const c of cookies) {
      const m = c.match(/^x402_access=([^;]*)/);
      if (m) v.cookie = m[1] ? `x402_access=${m[1]}` : "";
    }
    await res.arrayBuffer().catch(() => {});
    return res;
  }

  async function solveFor(res) {
    const header = res.headers.get("payment-required");
    if (!header || inflightSolves >= MAX_SOLVES) return null;
    inflightSolves++;
    try {
      const required = decodeBase64Json(header);
      const offer = selectWorkOffer(required, undefined, "standard");
      const { solution } = await solveWorkOffer(offer, { maxMilliseconds: 12000 });
      return encodeBase64Json({ x402Version: 2, ...(required.resource ? { resource: required.resource } : {}), accepted: offer, payload: { solution } });
    } catch {
      return null;
    } finally {
      inflightSolves--;
    }
  }

  function visitor(kind) {
    const datacenter = kind === "scraper" || (kind === "crawler" && rnd() < 0.8);
    const country = weighted(datacenter ? DATACENTER_COUNTRIES : COUNTRIES);
    const subnet = newSubnet();
    return {
      kind,
      country,
      subnet,
      ip: ipFor(subnet),
      datacenter,
      ua:
        kind === "browser" || kind === "attacker" || kind === "replayer"
          ? pick(BROWSER_UAS)
          : kind === "agent"
            ? pick(AGENT_UAS)
            : kind === "crawler"
              ? pick(AI_CRAWLER_UAS)
              : pick(SCRAPER_UAS),
      lang: kind === "browser" || kind === "attacker" || kind === "replayer" ? pick(LANGS) : "",
      cookie: "",
    };
  }

  async function browse(v) {
    const first = pick(PAGES);
    const r = await send(v, first);
    if (r.status !== 402) return;
    if (rnd() < 0.12) return; // bounced at the interstitial
    const sig = await solveFor(r);
    if (!sig) return;
    await send(v, first, { signature: sig });
    const views = 1 + Math.floor(rnd() * 6);
    for (let i = 0; i < views && v.cookie; i++) {
      await sleep(800 + rnd() * 6000);
      await send(v, pick(PAGES));
      if (rnd() < 0.3) await send(v, "/favicon.ico", { accept: "image/avif,image/webp,*/*" });
    }
  }

  async function agentCalls(v) {
    const calls = 1 + Math.floor(rnd() * 4);
    for (let i = 0; i < calls; i++) {
      const body = JSON.stringify({ query: pick(["weather", "quote", "summarize", "translate"]), n: i });
      const r = await send(v, "/api/pay-per-call", { method: "POST", accept: "application/json", body });
      if (r.status === 402) {
        if (rnd() < 0.25) {
          const channelId = `demo-agent-${v.subnet.replace(/\./g, "-")}-${Date.now().toString(36)}`;
          const required = decodeBase64Json(r.headers.get("payment-required") ?? "");
          const fastOffer = required?.accepts?.find((a) => a?.scheme === "channel");
          const voucher = fastOffer ? await requestVoucher(channelId, String(fastOffer.amount)) : null;
          if (voucher && fastOffer) {
            const sig = encodeBase64Json({ x402Version: 2, ...(required.resource ? { resource: required.resource } : {}), accepted: fastOffer, payload: { voucher } });
            await send(v, "/api/pay-per-call", { method: "POST", accept: "application/json", body, signature: sig });
            await sleep(500 + rnd() * 2500);
            continue;
          }
        }
        const sig = await solveFor(r);
        if (sig) await send(v, "/api/pay-per-call", { method: "POST", accept: "application/json", body, signature: sig });
      }
      await sleep(500 + rnd() * 2500);
    }
  }

  async function scrape(v, count, gapMs) {
    for (let i = 0; i < count; i++) {
      v.ip = ipFor(v.subnet);
      const r = await send(v, SCRAPE_PATHS(), { accept: rnd() < 0.5 ? "*/*" : "text/html" });
      if (r.status === 429 && rnd() < 0.5) await sleep(gapMs * 4);
      await sleep(gapMs * (0.5 + rnd()));
    }
  }

  async function attack(v) {
    const r = await send(v, "/account");
    if (r.status !== 402) return;
    const sig = await solveFor(r);
    if (!sig) return;
    await send(v, "/account", { signature: sig });
    const probes = 1 + Math.floor(rnd() * 3);
    for (let i = 0; i < probes && v.cookie; i++) {
      await sleep(400 + rnd() * 1500);
      await send(v, pick(WAF_PROBES));
    }
  }

  async function replay(v) {
    const target = pick(PAGES);
    const r = await send(v, target, { accept: "application/json" });
    if (r.status !== 402) return;
    const sig = await solveFor(r);
    if (!sig) return;
    await send(v, target, { accept: "application/json", signature: sig });
    await sleep(300 + rnd() * 1000);
    const twin = visitor("replayer");
    await send(twin, rnd() < 0.5 ? target : pick(PAGES), { accept: "application/json", signature: sig });
  }

  async function crawl(v) {
    const n = 2 + Math.floor(rnd() * 6);
    for (let i = 0; i < n; i++) {
      const p = pick(PAGES);
      const r = await send(v, p, { accept: "text/html" });
      if (r.status === 402 && rnd() < 0.35) {
        const sig = await solveFor(r);
        if (sig) await send(v, p, { signature: sig });
      }
      await sleep(600 + rnd() * 2000);
    }
  }

  const live = new Set();
  const spawn = (fn) => {
    if (live.size > 80) return;
    const p = fn().catch(() => {}).finally(() => live.delete(p));
    live.add(p);
  };

  const t0 = Date.now();
  let nextBurstAt = t0 + 45_000 + rnd() * 60_000;
  const tick = 500;
  setInterval(() => {
    const elapsed = (Date.now() - t0) / 1000;
    const wave = 1 + 0.45 * Math.sin((2 * Math.PI * elapsed) / 900) + 0.2 * Math.sin((2 * Math.PI * elapsed) / 170);
    const arrivals = (rate / 4) * wave * (tick / 1000);
    let n = Math.floor(arrivals) + (rnd() < arrivals % 1 ? 1 : 0);
    while (n-- > 0) {
      const kind = weighted([["browser", 56], ["agent", 12], ["scraper", 14], ["crawler", 9], ["attacker", 6], ["replayer", 3]]);
      const v = visitor(kind);
      if (kind === "browser") spawn(() => browse(v));
      else if (kind === "agent") spawn(() => agentCalls(v));
      else if (kind === "scraper") spawn(() => scrape(v, 3 + Math.floor(rnd() * 10), 700));
      else if (kind === "crawler") spawn(() => crawl(v));
      else if (kind === "attacker") spawn(() => attack(v));
      else spawn(() => replay(v));
    }
    if (Date.now() >= nextBurstAt) {
      // A scraper fleet hammers from one datacenter /24 until the prefix cap answers 429.
      nextBurstAt = Date.now() + 120_000 + rnd() * 180_000;
      const fleet = visitor("scraper");
      for (let w = 0; w < 6; w++) spawn(() => scrape({ ...fleet }, 60, 120));
    }
  }, tick);
}
