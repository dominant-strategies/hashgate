import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes, scryptSync } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { compileArxTreeWasm } from "../wasm/compile-arxtree-wasm.mjs";
import {
  MAX_TARGET_BYTES,
  packProof27,
  targetForDifficulty,
  unpackProof27,
  verifyPackedArxTreeProof,
} from "../js/arxtree.mjs";
import {
  assembleQuaiArxTreeVerifierBytecode,
  calldataEip2028Gas,
  encodeVerifyCalldata,
  executeEvmBytecode,
} from "./evm-vm.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const distDir = path.join(root, "dist");
mkdirSync(distDir, { recursive: true });

function loadPlaywright() {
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
  throw new Error("playwright is required to run browser benchmarks (npm i -D playwright)");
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

const fromHex = (h) => Uint8Array.from(Buffer.from(h, "hex"));
const toHex = (u) => Buffer.from(u).toString("hex");

function percentile(sorted, p) {
  const idx = Math.min(sorted.length - 1, Math.round((sorted.length - 1) * p));
  return sorted[idx];
}

const cargoBin = process.env.CARGO && existsSync(process.env.CARGO)
  ? process.env.CARGO
  : existsSync(path.join(os.homedir(), ".cargo", "bin", "cargo"))
    ? path.join(os.homedir(), ".cargo", "bin", "cargo")
    : "cargo";

// 1. Rebuild & run Rust release benchmark + shared vector generator
execFileSync(
  cargoBin,
  ["build", "--release", "--manifest-path", path.join(root, "Cargo.toml"), "--bin", "bench"],
  { stdio: "inherit" },
);
const rustBench = JSON.parse(
  execFileSync(path.join(root, "target", "release", "bench"), [], { encoding: "utf8" }),
);

// 2. Compile upgraded Index-Only + Keccak256 `arxtree.wasm` (212 pages = 13.25 MiB)
const wasmBytes = compileArxTreeWasm();
const wasmGzip = gzipSync(wasmBytes);
writeFileSync(path.join(distDir, "arxtree.wasm"), wasmBytes);

const scryptWasmBytes = readFileSync(path.resolve(root, "..", "counterflare", "embedded", "solver.wasm"));
const scryptWasmGzip = gzipSync(scryptWasmBytes);

// 3. Assemble & execute real 256-bit EVM runtime bytecode for `QuaiArxTreeVerifier.verifyArxTree(bytes32,bytes,uint256)`
const evmCode = assembleQuaiArxTreeVerifierBytecode();
writeFileSync(path.join(distDir, "QuaiArxTreeVerifier.evm.bin"), Buffer.from(evmCode).toString("hex"));

function decodeEvmReturn(retBytes) {
  assert.equal(retBytes.length, 64, "expected 64-byte ABI (bool, bytes32) return");
  const valid = retBytes[31] === 1 && retBytes.subarray(0, 31).every((b) => b === 0);
  const workHashHex = toHex(retBytes.subarray(32, 64));
  return { valid, workHashHex };
}

// 4. Cross-verify shared Rust test vectors across JS verifier, WASM solver, and Executed EVM Bytecode!
for (const vec of rustBench.sharedVectors) {
  const hdr = fromHex(vec.headerHashHex);
  const tgt = fromHex(vec.targetHex);
  const prf27 = fromHex(vec.packedProof27Hex);

  // (a) JS Stateless Verifier
  const jsWh = verifyPackedArxTreeProof(hdr, prf27, tgt);
  assert.ok(jsWh !== null, `JS verifier must accept Rust vector ${vec.name}`);
  assert.equal(toHex(jsWh), vec.expectedWorkHashHex, `JS workHash must match Rust on ${vec.name}`);
  const unpacked = unpackProof27(prf27);
  assert.equal(Number(unpacked.attemptNonce), vec.attemptNonce);
  assert.deepEqual(unpacked.leaves, vec.leaves);

  // (b) Executed 256-bit EVM Bytecode (164-byte Solidity ABI calldata)
  const calldata = encodeVerifyCalldata(hdr, prf27, tgt);
  assert.equal(calldata.length, 164, "Solidity ABI calldata for (bytes32, bytes(27), uint256) must be 164 bytes");
  const evmRes = executeEvmBytecode(evmCode, calldata);
  assert.equal(evmRes.reverted, false);
  const decoded = decodeEvmReturn(evmRes.returnData);
  assert.equal(decoded.valid, true, `EVM bytecode must accept ${vec.name}`);
  assert.equal(decoded.workHashHex, vec.expectedWorkHashHex, `EVM workHash must match Rust on ${vec.name}`);
}

// Verify WASM solver produces identical packedProof27 & workHash on shared vectors and difficulty=4 solves!
const { instance } = await WebAssembly.instantiate(wasmBytes);
const { memory, seed_ptr, target_ptr, proof27_ptr, work_hash_ptr, leaves_ptr, solve_once } = instance.exports;
const memU8 = new Uint8Array(memory.buffer);
const memView = new DataView(memory.buffer);
const sPtr = seed_ptr();
const tPtr = target_ptr();
const p27Ptr = proof27_ptr();
const whPtr = work_hash_ptr();
const lvPtr = leaves_ptr();

for (const vec of rustBench.sharedVectors) {
  memU8.set(fromHex(vec.headerHashHex), sPtr);
  memU8.set(fromHex(vec.targetHex), tPtr);
  memView.setBigUint64(sPtr + 32, BigInt(vec.attemptNonce), true);
  const hit = solve_once();
  assert.equal(hit, 1, `WASM solve_once must find solution on ${vec.name} at nonce ${vec.attemptNonce}`);
  const wasmProofHex = toHex(memU8.subarray(p27Ptr, p27Ptr + 27));
  const wasmWhHex = toHex(memU8.subarray(whPtr, whPtr + 32));
  assert.equal(wasmProofHex, vec.packedProof27Hex, `WASM 27-byte proof must match Rust bit-for-bit on ${vec.name}`);
  assert.equal(wasmWhHex, vec.expectedWorkHashHex, `WASM Keccak256 workHash must match Rust bit-for-bit on ${vec.name}`);
}

// Negative / Adversarial Proof-Binding Tests on Both JS and Executed EVM Bytecode!
const baseVec = rustBench.sharedVectors[0];
const baseHdr = fromHex(baseVec.headerHashHex);
const basePrf = fromHex(baseVec.packedProof27Hex);
const baseWh = fromHex(baseVec.expectedWorkHashHex);

// Attack 1: Tamper 1 bit of proof27 (regression test for the old unbound packedProof27 bug!)
const tamperedPrf = new Uint8Array(basePrf);
tamperedPrf[26] ^= 0x01;
assert.equal(verifyPackedArxTreeProof(baseHdr, tamperedPrf, MAX_TARGET_BYTES), null);
const evmTampered = executeEvmBytecode(evmCode, encodeVerifyCalldata(baseHdr, tamperedPrf, MAX_TARGET_BYTES));
assert.equal(decodeEvmReturn(evmTampered.returnData).valid, false, "EVM must reject tampered proof27 byte");

// Attack 2: Target stricter by 1 than workHash -> early target reject
const stricterTarget = new Uint8Array(baseWh);
for (let i = 31; i >= 0; i--) {
  if (stricterTarget[i] > 0) {
    stricterTarget[i]--;
    break;
  }
}
assert.equal(verifyPackedArxTreeProof(baseHdr, basePrf, stricterTarget), null);
const evmTargetMiss = executeEvmBytecode(evmCode, encodeVerifyCalldata(baseHdr, basePrf, stricterTarget));
assert.equal(decodeEvmReturn(evmTargetMiss.returnData).valid, false, "EVM must reject proof exceeding target");

// Attack 3: Non-canonical leaf order (swap leaves[0] and leaves[1] of a real valid tree)
const swappedLeaves = [...baseVec.leaves];
[swappedLeaves[0], swappedLeaves[1]] = [swappedLeaves[1], swappedLeaves[0]];
const nonCanonicalPrf = packProof27(BigInt(baseVec.attemptNonce), swappedLeaves);
assert.equal(verifyPackedArxTreeProof(baseHdr, nonCanonicalPrf, MAX_TARGET_BYTES), null);
const evmNonCanon = executeEvmBytecode(evmCode, encodeVerifyCalldata(baseHdr, nonCanonicalPrf, MAX_TARGET_BYTES));
assert.equal(decodeEvmReturn(evmNonCanon.returnData).valid, false, "EVM must reject non-canonical leaf order");

// Attack 4: Trailing dirty padding byte in 164-byte ABI calldata (smuggling extra entropy)
const dirtyPadCalldata = encodeVerifyCalldata(baseHdr, basePrf, MAX_TARGET_BYTES);
dirtyPadCalldata[163] = 0x7f;
const evmDirtyPad = executeEvmBytecode(evmCode, dirtyPadCalldata);
assert.equal(decodeEvmReturn(evmDirtyPad.returnData).valid, false, "EVM must reject non-zero calldata padding");

// Measure exact executed EVM gas across valid, target-miss, non-canonical, and tampered cases
const validCalldata = encodeVerifyCalldata(baseHdr, basePrf, MAX_TARGET_BYTES);
const evmValidExec = executeEvmBytecode(evmCode, validCalldata);
const validCalldataGas = calldataEip2028Gas(validCalldata);

// Save shared cross-runtime test vectors (positive + negative)
writeFileSync(
  path.join(distDir, "test-vectors.json"),
  JSON.stringify(
    {
      spec: "quai/arxtree-v1",
      positiveVectors: rustBench.sharedVectors,
      negativeVectors: [
        { name: "tampered_proof_bit", headerHashHex: baseVec.headerHashHex, packedProof27Hex: toHex(tamperedPrf), targetHex: toHex(MAX_TARGET_BYTES) },
        { name: "stricter_target_miss", headerHashHex: baseVec.headerHashHex, packedProof27Hex: baseVec.packedProof27Hex, targetHex: toHex(stricterTarget) },
        { name: "non_canonical_leaf_swap", headerHashHex: baseVec.headerHashHex, packedProof27Hex: toHex(nonCanonicalPrf), targetHex: toHex(MAX_TARGET_BYTES) },
      ],
    },
    null,
    2,
  ),
);

// 5. Optimized Native C/OpenSSL Scrypt Baseline (`node:crypto` `scryptSync` N=1024, r=1, p=1)
const scryptSample = randomBytes(80);
for (let w = 0; w < 200; w++) scryptSync(scryptSample, scryptSample, 32, { N: 1024, r: 1, p: 1 });
const openSslIters = 10_000;
const tOpenSsl = performance.now();
for (let i = 0; i < openSslIters; i++) {
  scryptSample[0] = i & 0xff;
  scryptSample[1] = (i >>> 8) & 0xff;
  scryptSync(scryptSample, scryptSample, 32, { N: 1024, r: 1, p: 1 });
}
const openSslScryptUs = ((performance.now() - tOpenSsl) * 1000) / openSslIters;

// 6. Pure-JS BigInt Edge Verifier Benchmark (Valid, Fake Canonically-Ordered, and Random 27B Junk)
const jsIters = 5_000;
const tJsValid = performance.now();
for (let i = 0; i < jsIters; i++) {
  if (!verifyPackedArxTreeProof(baseHdr, basePrf, MAX_TARGET_BYTES)) throw new Error("fail");
}
const jsValidUs = ((performance.now() - tJsValid) * 1000) / jsIters;

const fakeCanonPrf = packProof27(77n, [10, 25, 40, 99, 120, 300, 700, 1500]);
const tJsFakeCanon = performance.now();
for (let i = 0; i < jsIters; i++) {
  if (verifyPackedArxTreeProof(baseHdr, fakeCanonPrf, MAX_TARGET_BYTES)) throw new Error("fail");
}
const jsFakeCanonUs = ((performance.now() - tJsFakeCanon) * 1000) / jsIters;

const randJunkPrf = randomBytes(27);
randJunkPrf[8] = 0xff;
randJunkPrf[9] = 0xff;
randJunkPrf[10] = 0xff; // guarantees x[0] > x[1] so order check triggers
const tJsJunk = performance.now();
for (let i = 0; i < 50_000; i++) {
  if (verifyPackedArxTreeProof(baseHdr, randJunkPrf, MAX_TARGET_BYTES)) throw new Error("fail");
}
const jsJunkUs = ((performance.now() - tJsJunk) * 1000) / 50_000;

// 7. Real Headless Chromium Browser Web Worker Benchmark (60 warm runs at d=1, 25 runs at d=4, and 60 runs Scrypt 1024 H)
const arxWasmB64 = Buffer.from(wasmBytes).toString("base64");
const scryptWasmB64 = Buffer.from(scryptWasmBytes).toString("base64");

const BENCH_HTML = `<!doctype html>
<html><head><meta charset="utf-8"><title>ARXTree v1 Browser WASM Bench</title></head>
<body>
<script type="module">
const ARX_B64 = "${arxWasmB64}";
const SCRYPT_B64 = "${scryptWasmB64}";

const WORKER_CODE = \`
function b64Bytes(b64) {
  const bin = atob(b64);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}
let arxExp = null;
let arxColdInitMs = 0;
let scryptExp = null;

function targetBytesForDiff(diff) {
  const d = BigInt(diff);
  if (d <= 1n) return new Uint8Array(32).fill(0xff);
  let cur = ((1n << 256n) - 1n) / d;
  const out = new Uint8Array(32);
  for (let i = 31; i >= 0; i--) {
    out[i] = Number(cur & 0xffn);
    cur >>= 8n;
  }
  return out;
}

self.onmessage = async (ev) => {
  const { kind, wasmB64, runs, difficulty } = ev.data;
  if (kind === "arxtree") {
    if (!arxExp) {
      const tInit = performance.now();
      const mod = await WebAssembly.instantiate(b64Bytes(wasmB64));
      arxExp = mod.instance.exports;
      arxColdInitMs = performance.now() - tInit;
    }
    const memU8 = new Uint8Array(arxExp.memory.buffer);
    const view = new DataView(arxExp.memory.buffer);
    const sPtr = arxExp.seed_ptr();
    const tPtr = arxExp.target_ptr();
    memU8.set(targetBytesForDiff(difficulty), tPtr);

    // 2 JIT warmup graphs
    for (let w = 0; w < 2; w++) {
      crypto.getRandomValues(memU8.subarray(sPtr, sPtr + 32));
      view.setBigUint64(sPtr + 32, 0n, true);
      arxExp.solve_once();
    }

    const times = [];
    const triesList = [];
    const singleGraphTimes = [];
    for (let r = 0; r < runs; r++) {
      const hdr = new Uint8Array(32);
      crypto.getRandomValues(hdr);
      memU8.set(hdr, sPtr);
      const t0 = performance.now();
      let tries = 0;
      for (let nonce = 0n; nonce < 128n; nonce++) {
        tries++;
        view.setBigUint64(sPtr + 32, nonce, true);
        const tg0 = performance.now();
        const hit = arxExp.solve_once();
        singleGraphTimes.push(performance.now() - tg0);
        if (hit === 1) break;
      }
      times.push(performance.now() - t0);
      triesList.push(tries);
    }
    self.postMessage({
      coldInitMs: arxColdInitMs,
      memoryMiB: arxExp.memory.buffer.byteLength / (1024 * 1024),
      times,
      triesList,
      singleGraphTimes,
    });
  } else if (kind === "scrypt") {
    if (!scryptExp) {
      const mod = await WebAssembly.instantiate(b64Bytes(wasmB64));
      scryptExp = mod.instance.exports;
    }
    const memU8 = new Uint8Array(scryptExp.memory.buffer);
    const hPtr = scryptExp.header_ptr();
    const tPtr = scryptExp.target_ptr();
    memU8.set(targetBytesForDiff(difficulty).reverse(), tPtr); // solver.wasm uses LE target

    crypto.getRandomValues(memU8.subarray(hPtr, hPtr + 80));
    scryptExp.solve_work_batch(1, 0, 128);

    const times = [];
    for (let r = 0; r < runs; r++) {
      crypto.getRandomValues(memU8.subarray(hPtr, hPtr + 80));
      const startNonce = new Uint32Array(1);
      crypto.getRandomValues(startNonce);
      const t0 = performance.now();
      let done = 0;
      while (done < difficulty * 25) {
        const res = scryptExp.solve_work_batch(1, (startNonce[0] + done) >>> 0, 128);
        done += 128;
        if (res !== 0n) break;
      }
      times.push(performance.now() - t0);
    }
    self.postMessage({ times });
  }
};
\`;

window.runWorkerBench = (payload) => new Promise((resolve, reject) => {
  const w = new Worker(URL.createObjectURL(new Blob([WORKER_CODE], { type: "text/javascript" })));
  w.onmessage = (ev) => { w.terminate(); resolve(ev.data); };
  w.onerror = (err) => { w.terminate(); reject(err); };
  w.postMessage({ ...payload, wasmB64: payload.kind === "arxtree" ? ARX_B64 : SCRYPT_B64 });
});
</script>
</body></html>`;

const srv = http.createServer((_req, res) => {
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(BENCH_HTML);
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const port = srv.address().port;

const browser = await chromium.launch({
  executablePath: detectChromiumExecutable(),
  args: ["--no-sandbox", "--disable-crash-reporter", "--disable-gpu"],
  env: { ...process.env, HOME: "/tmp" },
});

function summarize(times) {
  const s = [...times].sort((a, b) => a - b);
  const mean = s.reduce((acc, v) => acc + v, 0) / s.length;
  const p50 = percentile(s, 0.5);
  const p95 = percentile(s, 0.95);
  return {
    samples: s.length,
    meanMs: Number(mean.toFixed(2)),
    p50Ms: Number(p50.toFixed(2)),
    p95Ms: Number(p95.toFixed(2)),
    maxMs: Number(s[s.length - 1].toFixed(2)),
    p95OverMeanRatio: Number((p95 / mean).toFixed(2)),
  };
}

let browserBench;
try {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "load" });

  const arxD1 = await page.evaluate(() => window.runWorkerBench({ kind: "arxtree", runs: 60, difficulty: 1 }));
  const arxD4 = await page.evaluate(() => window.runWorkerBench({ kind: "arxtree", runs: 25, difficulty: 4 }));
  const scrypt1024 = await page.evaluate(() => window.runWorkerBench({ kind: "scrypt", runs: 60, difficulty: 1024 }));

  const singleGraphWasmMs = summarize(arxD1.singleGraphTimes).meanMs;
  browserBench = {
    note: "Measured on single dedicated Web Worker thread on host desktop CPU (real Android/iOS Safari device testing required separately; CDP main-thread throttling does not throttle dedicated Workers).",
    arxtreeDifficulty1BrowserGate60Runs: {
      coldInitAndAllocMs: Number(arxD1.coldInitMs.toFixed(2)),
      memoryMiB: Number(arxD1.memoryMiB.toFixed(2)),
      singleGraphMeanMs: singleGraphWasmMs,
      ...summarize(arxD1.times),
      wasmOverNativeRustSingleGraphRatio: Number(
        (singleGraphWasmMs / rustBench.solvers60Graphs.referenceIndexOnly.msPerGraph).toFixed(2),
      ),
      wasmOverNativeRustSolveRatio: Number(
        (summarize(arxD1.times).meanMs / rustBench.solveDistribution.difficulty1BrowserAdmission80Runs.meanMs).toFixed(2),
      ),
    },
    arxtreeDifficulty4TargetShare25Runs: summarize(arxD4.times),
    scrypt1024Hashes60Runs: {
      ...summarize(scrypt1024.times),
      wasmOverOpenSslNativeRatio: Number(
        (summarize(scrypt1024.times).meanMs / ((openSslScryptUs * 1024) / 1000)).toFixed(2),
      ),
    },
  };
} finally {
  await browser.close();
  srv.closeAllConnections?.();
  await new Promise((r) => srv.close(r));
}

const fullReport = {
  timestamp: new Date().toISOString(),
  cpuHost: "13th Gen Intel Core i9-13900KF (x86_64 Linux)",
  binaries: {
    arxtreeWasmRawBytes: wasmBytes.byteLength,
    arxtreeWasmGzipBytes: wasmGzip.byteLength,
    arxtreeWasmLinearMemoryMiB: 13.25,
    scryptSolverWasmRawBytes: scryptWasmBytes.byteLength,
    scryptSolverWasmGzipBytes: scryptWasmGzip.byteLength,
    proofWireBytes: 27,
    solidityAbiCalldataBytes: 164,
  },
  rustNativeAndMemoryTradeoffs: rustBench,
  openSslNativeScryptBaseline: {
    implementation: "Node.js node:crypto OpenSSL C scryptSync (N=1024, r=1, p=1)",
    singleHashUs: Number(openSslScryptUs.toFixed(2)),
    singleVerifyNs: Math.round(openSslScryptUs * 1000),
    verifiesPerCorePerSec: Math.round(1e6 / openSslScryptUs),
    expected1024HashesMeanMs: Number(((openSslScryptUs * 1024) / 1000).toFixed(2)),
  },
  nodeJsStatelessVerifier0Ram: {
    validFullKeccakAndTreeUs: Number(jsValidUs.toFixed(2)),
    validPerCorePerSec: Math.round(1e6 / jsValidUs),
    fakeCanonicalOrderedEarlyLeafRejectUs: Number(jsFakeCanonUs.toFixed(2)),
    fakeCanonicalPerCorePerSec: Math.round(1e6 / jsFakeCanonUs),
    random27ByteJunkOrderRejectUs: Number(jsJunkUs.toFixed(3)),
    randomJunkPerCorePerSec: Math.round(1e6 / jsJunkUs),
  },
  chromiumWebWorkerWasm: browserBench,
  executedEvmBytecodeVerification: {
    note: "Measured by executing assembled 256-bit EVM runtime bytecode (bench/evm-vm.mjs) on 164-byte ABI calldata against sharedVectors; solc is not installed on this host, so solc optimizer output may vary ~10-25%.",
    runtimeBytecodeBytes: evmCode.length,
    abiCalldataBytes: validCalldata.length,
    eip2028CalldataGas: validCalldataGas,
    validProofExecutionGas: evmValidExec.executionGas,
    validProofEvmInstructionsExecuted: evmValidExec.steps,
    validProofEvmMemoryBytes: evmValidExec.memBytes,
    validProofStandaloneTxTotalGas: 21_000 + validCalldataGas + evmValidExec.executionGas,
    earlyRejectTargetMissExecutionGas: evmTargetMiss.executionGas,
    earlyRejectNonCanonicalOrderExecutionGas: evmNonCanon.executionGas,
    earlyRejectTamperedProofLeaf01ExecutionGas: evmTampered.executionGas,
  },
};

writeFileSync(path.join(distDir, "benchmark-results.json"), JSON.stringify(fullReport, null, 2));
console.log(JSON.stringify(fullReport, null, 2));
