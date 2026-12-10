import assert from "node:assert/strict";
import { createHash, randomBytes, scryptSync } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { compileSolverWasm } from "./compile-wasm.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const embedded = path.join(root, "embedded");
mkdirSync(embedded, { recursive: true });
mkdirSync(path.join(root, "packages", "fetch"), { recursive: true });
mkdirSync(path.join(root, "packages", "widget"), { recursive: true });

// 1. Compile & cryptographically self-test solver.wasm against node:crypto
const wasmBytes = compileSolverWasm();
const { instance } = await WebAssembly.instantiate(wasmBytes);
const { memory, header_ptr, target_ptr, digest_ptr, hash_header, solve_work_batch } = instance.exports;
const mem = new Uint8Array(memory.buffer);
const hPtr = header_ptr();
const tPtr = target_ptr();
const dPtr = digest_ptr();

const sha256dNode = (buf) =>
  createHash("sha256").update(createHash("sha256").update(buf).digest()).digest();

for (let t = 0; t < 25; t++) {
  const sample = t === 0 ? Buffer.alloc(80, 0) : randomBytes(80);
  mem.set(sample, hPtr);

  hash_header(0);
  assert.deepEqual(Buffer.from(mem.subarray(dPtr, dPtr + 32)), sha256dNode(sample), `SHA-256d vector #${t}`);

  hash_header(1);
  assert.deepEqual(
    Buffer.from(mem.subarray(dPtr, dPtr + 32)),
    scryptSync(sample, sample, 32, { N: 1024, r: 1, p: 1 }),
    `Scrypt vector #${t}`,
  );
}

const testHeader = randomBytes(80);
mem.set(testHeader, hPtr);
const targetBig = (1n << 256n) / 16n - 1n;
for (let i = 0; i < 32; i++) mem[tPtr + i] = Number((targetBig >> BigInt(i * 8)) & 0xffn);
const hit = solve_work_batch(1, 0x12340000, 512);
assert.notEqual(hit, 0n, "WASM solve_work_batch must find Scrypt solution");

writeFileSync(path.join(embedded, "solver.wasm"), wasmBytes);
const wasmBase64 = Buffer.from(wasmBytes).toString("base64");

// 2. Shared solver + fetch runtime (@counterflare/fetch)
const SHARED_SOLVER_JS = `
const WASM_B64 = "${wasmBase64}";
const SUPPORTED_PROFILES = ["quai/scrypt-v1", "quai/sha256d-v1"];
const DEFAULT_MAX_PRICE = { "quai/scrypt-v1": 65536, "quai/sha256d-v1": 4194304 };

function b64ToBytes(b64) {
  const bin = atob(b64.trim());
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function decodeBase64Json(b64) {
  return JSON.parse(new TextDecoder().decode(b64ToBytes(b64)));
}

export function encodeBase64Json(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function hexToBytes(hex, expectedLen) {
  const clean = String(hex).replace(/^0x/i, "");
  if (clean.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(clean)) throw new Error("Invalid hex field");
  if (expectedLen !== undefined && clean.length !== expectedLen * 2) throw new Error("Unexpected hex length");
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function bytesToHex(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += bytes[i].toString(16).padStart(2, "0");
  return s;
}

function concatBytes(...arrays) {
  const total = arrays.reduce((acc, a) => acc + a.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const a of arrays) { out.set(a, off); off += a.length; }
  return out;
}

function le32Bytes(hexStr) {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, parseInt(String(hexStr).replace(/^0x/i, ""), 16) >>> 0, true);
  return b;
}

export function targetBytesLE(amountStr) {
  if (typeof amountStr !== "string" || !/^[1-9]\\d{0,77}$/.test(amountStr)) {
    throw new Error("Invalid work amount");
  }
  const target = (1n << 256n) / BigInt(amountStr) - 1n;
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) out[i] = Number((target >> BigInt(i * 8)) & 0xffn);
  return out;
}

async function sha256dSubtle(data) {
  const h1 = await crypto.subtle.digest("SHA-256", data);
  return new Uint8Array(await crypto.subtle.digest("SHA-256", h1));
}

export async function buildWorkHeader(work, extraNonce2Hex) {
  if (work.extraNonce2Size !== 4 || !Array.isArray(work.merkleBranches) || work.merkleBranches.length > 64) {
    throw new Error("Unsupported work job template");
  }
  const coinbase = concatBytes(
    hexToBytes(work.coinbase1),
    hexToBytes(work.extraNonce1, 4),
    hexToBytes(extraNonce2Hex, 4),
    hexToBytes(work.coinbase2),
  );
  let merkle = await sha256dSubtle(coinbase);
  for (const branch of work.merkleBranches) {
    merkle = await sha256dSubtle(concatBytes(merkle, hexToBytes(branch, 32)));
  }
  const prev = hexToBytes(work.previousBlockHash, 32);
  for (let i = 0; i < 32; i += 4) {
    const t0 = prev[i], t1 = prev[i + 1];
    prev[i] = prev[i + 3]; prev[i + 1] = prev[i + 2];
    prev[i + 2] = t1; prev[i + 3] = t0;
  }
  return concatBytes(
    le32Bytes(work.version),
    prev,
    merkle,
    le32Bytes(work.time),
    le32Bytes(work.bits),
    new Uint8Array(4),
  );
}

export function selectWorkOffer(required, maxPrice = DEFAULT_MAX_PRICE, preferredLane = "standard") {
  if (!required || required.x402Version !== 2 || !Array.isArray(required.accepts)) {
    throw new Error("Invalid x402 v2 challenge");
  }
  const nowMs = Date.now();
  const lanes = preferredLane === "express" ? ["express", "standard"] : ["standard", "express"];
  for (const lane of lanes) {
    for (const profile of SUPPORTED_PROFILES) {
      const candidate = required.accepts.find(
        (a) =>
          a?.scheme === "work" &&
          a?.asset === "hash" &&
          a?.extra?.name === "x402-work" &&
          a?.extra?.version === "1" &&
          a?.extra?.profile === profile &&
          (a?.extra?.lane ?? "standard") === lane,
      );
      if (!candidate) continue;
      if (candidate.network.startsWith("quai:") && !/^0x00[0-9a-fA-F]{38}$/.test(candidate.payTo)) {
        throw new Error("Invalid Cyprus-1 payTo address in 402 challenge");
      }
      const cap = typeof maxPrice === "number" ? maxPrice : (maxPrice[profile] ?? DEFAULT_MAX_PRICE[profile] ?? 0);
      const price = Number(candidate.amount);
      if (!Number.isFinite(price) || price < 1 || price > cap) continue;
      const job = candidate.extra.job;
      if (!job?.work || !Number.isSafeInteger(job.expiresAt) || job.expiresAt * 1000 <= nowMs) {
        throw new Error("Work challenge job expired");
      }
      return candidate;
    }
  }
  throw new Error("No work offer within allowed client budget");
}

export async function solveViaLocalMiner(offer, localMinerUrl = "http://127.0.0.1:8402", fetchImpl = globalThis.fetch, minerToken = "") {
  const base = String(localMinerUrl).replace(/[/]+$/, "");
  const headers = { "content-type": "application/json" };
  if (minerToken) headers["authorization"] = "Bearer " + minerToken;
  const res = await fetchImpl(base + "/solve", {
    method: "POST",
    headers,
    body: JSON.stringify({ offer }),
    targetAddressSpace: "loopback",
  });
  const data = await res.json();
  if (!res.ok || !data?.solution) {
    throw new Error(data?.error || ("Local miner HTTP " + res.status));
  }
  return { solution: data.solution, guesses: data.guesses ?? 0, device: data.device };
}

const WORKER_SCRIPT = \`
let wasmPromise;
function getWasm(b64) {
  if (!wasmPromise) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    wasmPromise = WebAssembly.instantiate(bytes).then((r) => r.instance.exports);
  }
  return wasmPromise;
}
self.onmessage = async (ev) => {
  try {
    const { wasmB64, algo, header, target, startNonce, maxHashes, deadlineMs, extraNonce2, timeHex } = ev.data;
    const exp = await getWasm(wasmB64);
    const mem = new Uint8Array(exp.memory.buffer);
    mem.set(header, exp.header_ptr());
    mem.set(target, exp.target_ptr());
    const step = algo === 1 ? 128 : 8192;
    let done = 0;
    while (done < maxHashes && Date.now() < deadlineMs) {
      const batch = Math.min(step, maxHashes - done);
      const cur = (startNonce + done) >>> 0;
      const res = exp.solve_work_batch(algo, cur, batch);
      done += batch;
      if (res !== 0n) {
        const nonce = Number(res & 0xffffffffn) >>> 0;
        self.postMessage({
          found: true,
          guesses: done,
          solution: {
            extraNonce2,
            time: timeHex,
            nonce: "0x" + nonce.toString(16).padStart(8, "0"),
          },
        });
        return;
      }
      self.postMessage({ progress: batch });
    }
    self.postMessage({ found: false, guesses: done });
  } catch (err) {
    self.postMessage({ error: err instanceof Error ? err.message : String(err) });
  }
};
\`;

async function solveInCurrentThread(algo, header, target, startNonce, maxHashes, deadlineMs, extraNonce2, timeHex, onProgress, signal) {
  const { instance } = await WebAssembly.instantiate(b64ToBytes(WASM_B64));
  const exp = instance.exports;
  const mem = new Uint8Array(exp.memory.buffer);
  mem.set(header, exp.header_ptr());
  mem.set(target, exp.target_ptr());
  const step = algo === 1 ? 128 : 8192;
  let done = 0;
  while (done < maxHashes && Date.now() < deadlineMs) {
    if (signal?.aborted) throw new Error("Aborted");
    const batch = Math.min(step, maxHashes - done);
    const res = exp.solve_work_batch(algo, (startNonce + done) >>> 0, batch);
    done += batch;
    onProgress?.(done);
    if (res !== 0n) {
      const nonce = Number(res & 0xffffffffn) >>> 0;
      return {
        guesses: done,
        solution: { extraNonce2, time: timeHex, nonce: "0x" + nonce.toString(16).padStart(8, "0") },
      };
    }
    await new Promise((r) => setTimeout(r, 0));
  }
  throw new Error("Work deadline or budget reached before solution");
}

export async function solveWorkOffer(offer, { maxMilliseconds = 15000, workers, onProgress, signal, externalSolver } = {}) {
  if (typeof externalSolver === "function") {
    return externalSolver(offer);
  }
  const profile = offer.extra.profile;
  const algo = profile === "quai/scrypt-v1" ? 1 : 0;
  const job = offer.extra.job;
  const target = targetBytesLE(offer.amount);
  const deadlineMs = Math.min(
    Date.now() + maxMilliseconds,
    (job.refreshAfter ?? job.expiresAt) * 1000,
    job.expiresAt * 1000,
  );
  if (deadlineMs <= Date.now()) throw new Error("Work job already at refresh/expiry deadline");

  const totalMaxHashes = Math.min(25_000_000, Math.max(4096, Number(offer.amount) * 12));
  const timeHex = "0x" + String(job.work.time).replace(/^0x/i, "").toLowerCase();
  const hasWorkers = typeof Worker === "function" && typeof Blob === "function" && typeof URL?.createObjectURL === "function";
  const workerCount = hasWorkers
    ? Math.max(1, Math.min(4, workers ?? (typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 2 : 2)))
    : 0;

  if (workerCount === 0) {
    const en2Bytes = crypto.getRandomValues(new Uint8Array(4));
    const startArr = crypto.getRandomValues(new Uint32Array(1));
    const extraNonce2 = "0x" + bytesToHex(en2Bytes);
    const header = await buildWorkHeader(job.work, extraNonce2);
    return solveInCurrentThread(algo, header, target, startArr[0], totalMaxHashes, deadlineMs, extraNonce2, timeHex, onProgress, signal);
  }

  const perWorkerHashes = Math.ceil(totalMaxHashes / workerCount);
  const workerInputs = await Promise.all(
    Array.from({ length: workerCount }, async () => {
      const en2Bytes = crypto.getRandomValues(new Uint8Array(4));
      const startArr = crypto.getRandomValues(new Uint32Array(1));
      const extraNonce2 = "0x" + bytesToHex(en2Bytes);
      const header = await buildWorkHeader(job.work, extraNonce2);
      return { extraNonce2, startNonce: startArr[0], header };
    }),
  );

  const blobUrl = URL.createObjectURL(new Blob([WORKER_SCRIPT], { type: "text/javascript" }));
  return new Promise((resolve, reject) => {
    const pool = [];
    let totalProgress = 0;
    let finishedCount = 0;
    let settled = false;

    const cleanup = () => {
      settled = true;
      for (const w of pool) w.terminate();
      URL.revokeObjectURL(blobUrl);
      signal?.removeEventListener("abort", onAbort);
    };
    const onAbort = () => {
      if (settled) return;
      cleanup();
      reject(new Error("Work aborted"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });

    for (const inp of workerInputs) {
      const w = new Worker(blobUrl);
      pool.push(w);
      w.onmessage = (ev) => {
        if (settled) return;
        const m = ev.data;
        if (m.error) { cleanup(); reject(new Error(m.error)); return; }
        if (m.progress) { totalProgress += m.progress; onProgress?.(totalProgress); return; }
        if (m.found) {
          totalProgress += m.guesses;
          cleanup();
          resolve({ solution: m.solution, guesses: totalProgress });
          return;
        }
        finishedCount++;
        if (finishedCount === pool.length) {
          cleanup();
          reject(new Error("Work deadline or budget reached without finding solution"));
        }
      };
      w.onerror = () => { if (!settled) { cleanup(); reject(new Error("Web Worker failed to start")); } };
      w.postMessage({
        wasmB64: WASM_B64,
        algo,
        header: inp.header,
        target,
        startNonce: inp.startNonce,
        maxHashes: perWorkerHashes,
        deadlineMs,
        extraNonce2: inp.extraNonce2,
        timeHex,
      });
    }
  });
}

export async function counterflareFetch(input, init = {}, options = {}) {
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const first = await fetchImpl(input, init);
  if (first.status !== 402) return first;
  const header = first.headers.get("payment-required");
  if (!header) return first;

  const required = decodeBase64Json(header);
  const started = Date.now();

  // Optional Qi / QUAI channel fast-lane voucher if provided by caller
  if (options.fastLaneVoucher) {
    const fastOffer = required.accepts?.find((a) => a?.scheme === "channel" || a?.scheme === "exact");
    if (fastOffer) {
      const paymentSignature = encodeBase64Json({
        x402Version: 2,
        ...(required.resource ? { resource: required.resource } : {}),
        accepted: fastOffer,
        payload: { voucher: options.fastLaneVoucher },
      });
      const headers = new Headers(init.headers ?? {});
      headers.set("PAYMENT-SIGNATURE", paymentSignature);
      const paid = await fetchImpl(input, { ...init, headers });
      options.onSettled?.({
        scheme: fastOffer.scheme,
        asset: fastOffer.asset,
        amount: fastOffer.amount,
        guesses: 0,
        elapsedMs: Date.now() - started,
      });
      return paid;
    }
  }

  const wantExpress = Boolean(options.preferExpress || options.localMinerUrl);
  const effectiveMaxPrice =
    options.maxPrice ??
    (wantExpress ? { "quai/scrypt-v1": 16_777_216, "quai/sha256d-v1": 1_073_741_824 } : DEFAULT_MAX_PRICE);
  const offer = selectWorkOffer(required, effectiveMaxPrice, wantExpress ? "express" : "standard");
  const { solution, guesses } = options.localMinerUrl
    ? await solveViaLocalMiner(offer, options.localMinerUrl, fetchImpl, options.localMinerToken || "")
    : await solveWorkOffer(offer, {
        maxMilliseconds: options.maxMilliseconds ?? 15000,
        workers: options.workers,
        onProgress: options.onProgress,
        signal: init.signal,
        externalSolver: options.externalSolver,
      });

  const paymentSignature = encodeBase64Json({
    x402Version: 2,
    ...(required.resource ? { resource: required.resource } : {}),
    accepted: offer,
    payload: { solution },
  });

  const headers = new Headers(init.headers ?? {});
  headers.set("PAYMENT-SIGNATURE", paymentSignature);
  const paid = await fetchImpl(input, { ...init, headers });
  options.onSettled?.({
    scheme: "work",
    lane: offer.extra.lane ?? "standard",
    profile: offer.extra.profile,
    amount: Number(offer.amount),
    guesses,
    elapsedMs: Date.now() - started,
  });
  return paid;
}

export const x402Fetch = counterflareFetch;
`.trim();

writeFileSync(path.join(embedded, "counterflare-fetch.mjs"), SHARED_SOLVER_JS + "\n");
writeFileSync(path.join(root, "packages", "fetch", "index.mjs"), SHARED_SOLVER_JS + "\n");
writeFileSync(
  path.join(root, "packages", "fetch", "package.json"),
  JSON.stringify(
    {
      name: "@counterflare/fetch",
      version: "0.1.0",
      description: "Auto-paying HTTP 402 fetch() client for Counterflare (browser WASM work, Bitaxe/GPU external solvers, and Qi/QUAI fast-lane vouchers).",
      license: "Apache-2.0",
      type: "module",
      main: "./index.mjs",
      exports: { ".": "./index.mjs" },
    },
    null,
    2,
  ) + "\n",
);

// 3. Build self-contained <23 KB HTML 402 interstitial (embedded/interstitial.html)
const INTERSTITIAL_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Verifying connection · Counterflare</title>
  <!--__X402_OG_META__-->
  <style>
    :root {
      --bg: #ffffff; --surface: #f7f8fa; --line: #e2e8f0; --ink: #0f172a; --muted: #64748b;
      --accent: #2563eb; --green: #059669; --red: #e11d48;
      color-scheme: light dark;
    }
    @media (prefers-color-scheme: dark) {
      :root { --bg: #090d16; --surface: #111827; --line: #1f2937; --ink: #f8fafc; --muted: #94a3b8; --accent: #60a5fa; --green: #34d399; --red: #fb7185; }
    }
    * { box-sizing: border-box; }
    body {
      margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
      padding: 24px; background: var(--bg); color: var(--ink);
      font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    }
    .card {
      width: 100%; max-width: 410px; padding: 24px; border-radius: 14px;
      background: var(--surface); border: 1px solid var(--line);
    }
    .top { display: flex; align-items: center; justify-content: space-between; margin-bottom: 16px; }
    .brand { display: inline-flex; align-items: center; gap: 8px; font-weight: 700; font-size: 14px; letter-spacing: -0.01em; }
    .mark {
      padding: 2px 6px; border: 1.75px solid var(--accent); color: var(--accent); border-radius: 5px;
      font: 700 11px ui-monospace, SFMono-Regular, Menlo, monospace;
    }
    .spinner {
      width: 16px; height: 16px; border: 2px solid var(--line); border-top-color: var(--accent);
      border-radius: 50%; animation: spin 0.7s linear infinite;
    }
    .spinner.done { border-color: var(--green); animation: none; background: var(--green); }
    .spinner.err { border-color: var(--red); animation: none; }
    @keyframes spin { to { transform: rotate(360deg); } }
    h1 { margin: 0 0 6px; font-size: 17px; font-weight: 650; letter-spacing: -0.015em; }
    p { margin: 0; font-size: 13.5px; line-height: 1.5; color: var(--muted); }
    .bar { height: 4px; margin-top: 16px; border-radius: 999px; background: var(--line); overflow: hidden; }
    .fill { height: 100%; width: 12%; background: var(--accent); transition: width 120ms ease, background 150ms ease; }
    .meta { margin-top: 10px; font: 11.5px ui-monospace, SFMono-Regular, Menlo, monospace; color: var(--muted); display: flex; justify-content: space-between; }
    button {
      margin-top: 14px; cursor: pointer; padding: 7px 14px; border-radius: 8px;
      border: 1px solid var(--ink); background: var(--ink); color: var(--bg); font: 600 12.5px inherit;
    }
  </style>
</head>
<body>
  <main class="card" role="status" aria-live="polite">
    <div class="top">
      <span class="brand"><span class="mark">402</span>Counterflare</span>
      <span id="spin" class="spinner"></span>
    </div>
    <h1 id="title">Verifying your connection…</h1>
    <p id="desc">Completing an automatic proof-of-work check—no CAPTCHA, account, or tracking cookies.</p>
    <div class="bar"><div id="fill" class="fill"></div></div>
    <div class="meta">
      <span id="meta-left">Starting WebAssembly worker…</span>
      <span id="meta-right"></span>
    </div>
    <button id="retry-btn" hidden>Try again</button>
    <noscript><p style="margin-top:12px;"><a href="/__counterflare/no-wasm">Continue via low-rate queue (no JS/WASM) →</a></p></noscript>
  </main>
  <script id="x402-challenge" type="application/json">__X402_CHALLENGE_JSON__</script>
  <script type="module">
${SHARED_SOLVER_JS.replace(/^export /gm, "").replace(/^[ \t]+/gm, "").replace(/\n{2,}/g, "\n")}

const $ = (id) => document.getElementById(id);

async function loadChallenge() {
  const inline = $("x402-challenge")?.textContent?.trim();
  if (inline && !inline.startsWith("__X402_")) return JSON.parse(inline);
  const res = await fetch(location.href, {
    method: "GET",
    headers: { accept: "application/json" },
    credentials: "same-origin",
  });
  const hdr = res.headers.get("payment-required");
  if (hdr) return decodeBase64Json(hdr);
  throw new Error("Missing PAYMENT-REQUIRED challenge");
}

async function runUnlock(attempt = 1) {
  if (typeof WebAssembly === "undefined") {
    $("spin").className = "spinner";
    $("title").textContent = "WebAssembly disabled";
    $("desc").textContent = "Entering low-rate browser queue (Lockdown / no-WASM fallback)…";
    location.replace("/__counterflare/no-wasm?return=" + encodeURIComponent(location.pathname + location.search));
    return;
  }
  $("retry-btn").hidden = true;
  $("spin").className = "spinner";
  $("title").textContent = "Verifying your connection…";
  $("fill").style.width = "15%";

  try {
    const required = await loadChallenge();
    const offer = selectWorkOffer(required);
    const expected = Number(offer.amount);
    const started = performance.now();
    $("meta-left").textContent = offer.extra.profile;

    const controller = new AbortController();
    const onVis = () => { if (document.hidden) controller.abort(); };
    document.addEventListener("visibilitychange", onVis);

    let solved;
    try {
      solved = await solveWorkOffer(offer, {
        signal: controller.signal,
        onProgress: (hashes) => {
          const pct = Math.min(92, 15 + Math.round((1 - Math.exp(-hashes / expected)) * 77));
          $("fill").style.width = pct + "%";
          $("meta-right").textContent = hashes.toLocaleString() + " hashes";
        },
      });
    } finally {
      document.removeEventListener("visibilitychange", onVis);
    }

    $("fill").style.width = "96%";
    $("meta-left").textContent = "Confirming access…";

    const paymentSignature = encodeBase64Json({
      x402Version: 2,
      ...(required.resource ? { resource: required.resource } : {}),
      accepted: offer,
      payload: { solution: solved.solution },
    });

    const paid = await fetch(location.href, {
      method: "GET",
      headers: { "PAYMENT-SIGNATURE": paymentSignature, accept: "application/json" },
      credentials: "same-origin",
    });

    if (paid.status === 402 && attempt < 2) {
      const freshHdr = paid.headers.get("payment-required");
      if (freshHdr && $("x402-challenge")) {
        $("x402-challenge").textContent = JSON.stringify(decodeBase64Json(freshHdr));
      }
      return runUnlock(attempt + 1);
    }
    if (!paid.ok && !(paid.status === 503 && paid.headers.get("payment-required"))) {
      throw new Error("Verification returned HTTP " + paid.status);
    }

    const ms = Math.round(performance.now() - started);
    $("fill").style.width = "100%";
    $("fill").style.background = "var(--green)";
    $("spin").className = "spinner done";
    $("title").textContent = "Verified";
    $("desc").textContent = "Opening page…";
    $("meta-left").textContent = "Unlocked in " + ms + " ms";
    location.replace(location.href);
  } catch (err) {
    if (document.hidden) {
      $("title").textContent = "Paused in background";
      $("desc").textContent = "Return to this tab to finish unlocking.";
      document.addEventListener("visibilitychange", () => { if (!document.hidden) runUnlock(1); }, { once: true });
      return;
    }
    $("spin").className = "spinner err";
    $("title").textContent = "Verification paused";
    $("desc").textContent = err instanceof Error ? err.message : String(err);
    $("retry-btn").hidden = false;
  }
}

$("retry-btn").addEventListener("click", () => runUnlock(1));
runUnlock(1);
  </script>
</body>
</html>
`;

const COMPACT_INTERSTITIAL_HTML = INTERSTITIAL_HTML.replace(/^[ \t]+/gm, "").replace(/\n{2,}/g, "\n");
writeFileSync(path.join(embedded, "interstitial.html"), COMPACT_INTERSTITIAL_HTML);

// 4. Build Embeddable Turnstile Form Widget (<counterflare-verify> — @counterflare/widget)
const WIDGET_JS = `
${SHARED_SOLVER_JS}

export class CounterflareVerifyElement extends (typeof HTMLElement !== "undefined" ? HTMLElement : class {}) {
  static get observedAttributes() {
    return ["challenge-url", "field-name", "auto"];
  }

  connectedCallback() {
    this._token = "";
    this._solving = false;
    this.render("idle");
    if (this.getAttribute("auto") !== "false") {
      this.verify();
    }
  }

  get token() {
    return this._token;
  }

  get fieldName() {
    return this.getAttribute("field-name") || "x402_verify";
  }

  get challengeUrl() {
    return this.getAttribute("challenge-url") || "/__counterflare/challenge";
  }

  ensureHiddenInput(val) {
    let inp = this.querySelector(\`input[type="hidden"][name="\${this.fieldName}"]\`);
    if (!inp) {
      inp = document.createElement("input");
      inp.type = "hidden";
      inp.name = this.fieldName;
      this.appendChild(inp);
    }
    inp.value = val;
  }

  render(state, detail = "") {
    if (!this._box) {
      this._box = document.createElement("div");
      this._box.style.cssText =
        "display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 14px;border-radius:10px;border:1px solid #cbd5e1;background:#f8fafc;color:#0f172a;font:500 13px/1.35 system-ui,-apple-system,sans-serif;max-width:340px;user-select:none;";
      this.prepend(this._box);
    }
    const icon =
      state === "verified"
        ? '<span style="display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:50%;background:#059669;color:#fff;font-size:12px;font-weight:700;">✓</span>'
        : state === "solving"
          ? '<span style="display:inline-block;width:18px;height:18px;border:2px solid #cbd5e1;border-top-color:#2563eb;border-radius:50%;animation:cfwspin 0.7s linear infinite;"></span>'
          : state === "error"
            ? '<span style="display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:50%;background:#e11d48;color:#fff;font-size:12px;font-weight:700;">!</span>'
            : '<span style="display:inline-block;width:18px;height:18px;border-radius:5px;border:1.8px solid #64748b;cursor:pointer;"></span>';
    const label =
      state === "verified"
        ? \`<div><div style="font-weight:650;color:#059669;">Verified</div><div style="font-size:11px;color:#64748b;">\${detail || "Zero-CAPTCHA proof complete"}</div></div>\`
        : state === "solving"
          ? \`<div><div style="font-weight:600;">Checking connection…</div><div style="font-size:11px;color:#64748b;">\${detail || "Running WebAssembly proof"}</div></div>\`
          : state === "error"
            ? \`<div><div style="font-weight:600;color:#e11d48;">Check paused</div><div style="font-size:11px;color:#64748b;">Click to retry</div></div>\`
            : \`<div><div style="font-weight:600;">Verify you're human</div><div style="font-size:11px;color:#64748b;">Click for zero-puzzle check</div></div>\`;

    this._box.innerHTML = \`
      <style>@keyframes cfwspin{to{transform:rotate(360deg)}}</style>
      <div style="display:flex;align-items:center;gap:10px;">\${icon}\${label}</div>
      <div style="text-align:right;line-height:1.15;">
        <div style="font-size:10px;font-weight:700;letter-spacing:0.03em;color:#2563eb;">COUNTERFLARE</div>
        <div style="font-size:9.5px;color:#94a3b8;">No tracking</div>
      </div>
    \`;
    this._box.onclick = () => {
      if (!this._solving && state !== "verified") this.verify();
    };
  }

  async verify() {
    if (this._solving) return this._token;
    this._solving = true;
    this.render("solving");
    try {
      const started = performance.now();
      const chRes = await fetch(this.challengeUrl, {
        method: "POST",
        headers: { accept: "application/json" },
        credentials: "same-origin",
      });
      const hdr = chRes.headers.get("payment-required");
      const required = hdr ? decodeBase64Json(hdr) : await chRes.json();
      const offer = selectWorkOffer(required);
      const { solution, guesses } = await solveWorkOffer(offer);
      const paymentSignature = encodeBase64Json({
        x402Version: 2,
        ...(required.resource ? { resource: required.resource } : {}),
        accepted: offer,
        payload: { solution },
      });
      const issueRes = await fetch(this.challengeUrl, {
        method: "POST",
        headers: { "PAYMENT-SIGNATURE": paymentSignature, accept: "application/json" },
        credentials: "same-origin",
      });
      if (!issueRes.ok) throw new Error("HTTP " + issueRes.status);
      const data = await issueRes.json();
      this._token = data.token;
      this.ensureHiddenInput(data.token);
      const ms = Math.round(performance.now() - started);
      this.render("verified", \`Solved in \${ms} ms (\${guesses.toLocaleString()} hashes)\`);
      this.dispatchEvent(new CustomEvent("counterflare:verified", { detail: { token: data.token, elapsedMs: ms, guesses }, bubbles: true }));
      return data.token;
    } catch (err) {
      this.render("error", err instanceof Error ? err.message : String(err));
      throw err;
    } finally {
      this._solving = false;
    }
  }
}

if (typeof customElements !== "undefined" && !customElements.get("counterflare-verify")) {
  customElements.define("counterflare-verify", CounterflareVerifyElement);
}

export async function verifyFormToken(verifyEndpoint, token) {
  const res = await fetch(verifyEndpoint, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ token }),
  });
  if (!res.ok) return { success: false, status: res.status };
  return res.json();
}
`.trim();

writeFileSync(path.join(embedded, "widget.js"), WIDGET_JS + "\n");
writeFileSync(path.join(root, "packages", "widget", "index.mjs"), WIDGET_JS + "\n");
writeFileSync(
  path.join(root, "packages", "widget", "package.json"),
  JSON.stringify(
    {
      name: "@counterflare/widget",
      version: "0.1.0",
      description: "First-party <counterflare-verify> Turnstile replacement form widget + server token verification helper.",
      license: "Apache-2.0",
      type: "module",
      main: "./index.mjs",
      exports: { ".": "./index.mjs" },
    },
    null,
    2,
  ) + "\n",
);

const rawBytes = Buffer.byteLength(COMPACT_INTERSTITIAL_HTML);
const gzBytes = gzipSync(COMPACT_INTERSTITIAL_HTML).byteLength;
assert.ok(rawBytes < 24 * 1000, `interstitial.html must be <24 KB raw (got ${rawBytes} B)`);

const uiGoPath = path.join(root, "internal", "dashboard", "ui.go");
const uiSrc = readFileSync(uiGoPath, "utf8");
const marker = "const DashboardHTML = `";
const startIdx = uiSrc.indexOf(marker);
const endIdx = uiSrc.lastIndexOf("`");
assert.ok(startIdx !== -1 && endIdx > startIdx, "internal/dashboard/ui.go must define DashboardHTML");
writeFileSync(path.join(embedded, "dashboard.html"), uiSrc.slice(startIdx + marker.length, endIdx) + "\n");

console.log(`Built Counterflare embedded & client artifacts:`);
console.log(`  • solver.wasm:            ${wasmBytes.byteLength.toLocaleString()} bytes`);
console.log(`  • counterflare-fetch.mjs: ${Buffer.byteLength(SHARED_SOLVER_JS).toLocaleString()} bytes`);
console.log(`  • widget.js:              ${Buffer.byteLength(WIDGET_JS).toLocaleString()} bytes`);
console.log(`  • interstitial.html:      ${rawBytes.toLocaleString()} bytes raw (${gzBytes.toLocaleString()} bytes gzipped)`);
