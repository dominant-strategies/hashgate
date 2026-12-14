const WASM_B64 = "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";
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
  if (typeof amountStr !== "string" || !/^[1-9]\d{0,77}$/.test(amountStr)) {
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

const WORKER_SCRIPT = `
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
`;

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

export async function proofPassFetch(input, init = {}, options = {}) {
  // A queued browser may receive a grant on a 503. A metered 503 may spend nothing.
  function hasReceipt(response, offer) {
    try {
      const receipt = decodeBase64Json(response.headers.get("payment-response"));
      if (receipt?.success !== true || typeof receipt.transaction !== "string" || !receipt.transaction ||
          receipt.network !== offer.network || String(receipt.amount) !== String(offer.amount) ||
          receipt.extra?.lane !== (offer.extra.lane ?? "standard")) return false;
      return offer.scheme === "channel"
        ? receipt.asset === offer.asset && receipt.extra.scheme === "channel" &&
          receipt.extra.ownerId === offer.extra.authorizedPopId
        : receipt.extra.profile === offer.extra.profile && receipt.extra.jobId === offer.extra.job.id;
    } catch {
      return false;
    }
  }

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
      if (hasReceipt(paid, fastOffer)) options.onSettled?.({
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
  if (hasReceipt(paid, offer)) options.onSettled?.({
    scheme: "work",
    lane: offer.extra.lane ?? "standard",
    profile: offer.extra.profile,
    amount: Number(offer.amount),
    guesses,
    elapsedMs: Date.now() - started,
  });
  return paid;
}

export const x402Fetch = proofPassFetch;

export class ProofPassVerifyElement extends (typeof HTMLElement !== "undefined" ? HTMLElement : class {}) {
  static get observedAttributes() {
    return ["challenge-url", "field-name", "auto", "attribution"];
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
    return this.getAttribute("challenge-url") || "/__proofpass/challenge";
  }

  ensureHiddenInput(val) {
    let inp = this.querySelector(`input[type="hidden"][name="${this.fieldName}"]`);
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
        "display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 14px;border-radius:10px;border:1px solid var(--line-2,#cbd5e1);background:var(--panel-2,#f8fafc);color:var(--ink,#0f172a);font:500 13px/1.35 system-ui,-apple-system,sans-serif;max-width:340px;user-select:none;";
      this.prepend(this._box);
    }
    const icon =
      state === "verified"
        ? '<span style="display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:50%;background:var(--ok,#059669);color:#fff;font-size:12px;font-weight:700;">✓</span>'
        : state === "solving"
          ? '<span style="display:inline-block;width:18px;height:18px;border:2px solid var(--line-2,#cbd5e1);border-top-color:var(--focus,#2563eb);border-radius:50%;animation:cfwspin 0.7s linear infinite;"></span>'
          : state === "error"
            ? '<span style="display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:50%;background:var(--bad,#e11d48);color:#fff;font-size:12px;font-weight:700;">!</span>'
            : '<span style="display:inline-block;width:18px;height:18px;border-radius:5px;border:1.8px solid var(--muted,#64748b);cursor:pointer;"></span>';
    const label =
      state === "verified"
        ? `<div><div style="font-weight:650;color:var(--ok-ink,#059669);">Verified</div><div style="font-size:11px;color:var(--muted,#64748b);">${detail || "Zero-CAPTCHA proof complete"}</div></div>`
        : state === "solving"
          ? `<div><div style="font-weight:600;">Checking connection…</div><div style="font-size:11px;color:var(--muted,#64748b);">${detail || "Running WebAssembly proof"}</div></div>`
          : state === "error"
            ? `<div><div style="font-weight:600;color:var(--bad-ink,#e11d48);">Check paused</div><div style="font-size:11px;color:var(--muted,#64748b);">Click to retry</div></div>`
            : `<div><div style="font-weight:600;">Verify you're human</div><div style="font-size:11px;color:var(--muted,#64748b);">Click for zero-puzzle check</div></div>`;

    const brandHtml =
      this.getAttribute("attribution") === "true"
        ? '<a href="https://proofpass.org" target="_blank" rel="noopener" style="font-size:10px;font-weight:700;letter-spacing:0.03em;color:var(--focus,#2563eb);text-decoration:none;">PROOFPASS</a>'
        : '<div style="font-size:10px;font-weight:700;letter-spacing:0.03em;color:var(--focus,#2563eb);">PROOFPASS</div>';

    this._box.innerHTML = `
      <style>@keyframes cfwspin{to{transform:rotate(360deg)}}</style>
      <div style="display:flex;align-items:center;gap:10px;">${icon}${label}</div>
      <div style="text-align:right;line-height:1.15;">
        ${brandHtml}
        <div style="font-size:9.5px;color:var(--faint,#94a3b8);">No tracking</div>
      </div>
    `;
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
      this.render("verified", `Solved in ${ms} ms (${guesses.toLocaleString()} hashes)`);
      this.dispatchEvent(new CustomEvent("proofpass:verified", { detail: { token: data.token, elapsedMs: ms, guesses }, bubbles: true }));
      return data.token;
    } catch (err) {
      this.render("error", err instanceof Error ? err.message : String(err));
      throw err;
    } finally {
      this._solving = false;
    }
  }
}

if (typeof customElements !== "undefined" && !customElements.get("proofpass-verify")) {
  customElements.define("proofpass-verify", ProofPassVerifyElement);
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
