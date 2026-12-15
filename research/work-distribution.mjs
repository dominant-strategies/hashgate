// Offline compute experiment. Independent synthetic jobs, one warm WASM instance.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { cpus } from "node:os";
import { verifyWorkProof } from "../../hashgate/src/server.mjs";
import { buildWorkHeader, targetBytesLE } from "../../hashgate/embedded/hashgate-fetch.mjs";

const solver = readFileSync(new URL("../../hashgate/embedded/solver.wasm", import.meta.url));
const { instance } = await WebAssembly.instantiate(solver);
const wasm = instance.exports;
const memory = new Uint8Array(wasm.memory.buffer);
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const samples = 128;
const meanWork = 1024;
const bound = 16 * meanWork;

async function trial(index, parts) {
  const amount = String(meanWork / parts);
  const jobs = [];
  for (let part = 0; part < parts; part++) {
    const work = {
      version: "20000000", bits: "1d00ffff", time: "60000000",
      previousBlockHash: hash(`work-distribution-v1/${index}/${parts}/${part}`),
      extraNonce1: "00000000", extraNonce2Size: 4,
      coinbase1: "01000000", coinbase2: "ffffffff", merkleBranches: [],
    };
    jobs.push({ work, header: await buildWorkHeader(work, "00000000") });
  }
  const target = targetBytesLE(amount);
  let attempts = 0;
  const started = performance.now();
  for (const job of jobs) {
    memory.set(job.header, wasm.header_ptr());
    memory.set(target, wasm.target_ptr());
    const value = wasm.solve_work_batch(1, 0, bound);
    assert.notEqual(value, 0n, "trial exceeded its search bound");
    const nonce = Number(value & 0xffffffffn);
    attempts += nonce + 1;
    job.solution = { extraNonce2: "0x00000000", time: "0x" + job.work.time, nonce: "0x" + nonce.toString(16).padStart(8, "0") };
  }
  const solved = performance.now();
  for (const job of jobs) verifyWorkProof("quai/scrypt-v1", "quai:9", amount, job.work, job.solution);
  return { attempts, solveMs: solved - started, checkUs: (performance.now() - solved) * 1000 };
}

// The sum of k geometric searches is the trial index of the kth success.
function quantile(parts, probability) {
  const p = parts / meanWork;
  let mass = p ** parts;
  let cdf = mass;
  let n = parts;
  while (cdf < probability) {
    mass *= n / (n + 1 - parts) * (1 - p);
    cdf += mass;
    n++;
  }
  return n;
}
const runs = { 1: [], 4: [] };
for (let i = -2; i < samples; i++) {
  for (const parts of (i % 2 === 0 ? [1, 4] : [4, 1])) {
    const result = await trial(i, parts);
    if (i >= 0) runs[parts].push(result);
  }
}
const summary = {};
for (const parts of [1, 4]) {
  const trials = runs[parts];
  const mean = key => trials.reduce((sum, x) => sum + x[key], 0) / samples;
  const p95 = key => trials.map(x => x[key]).sort((a, b) => a - b)[Math.ceil(samples * 0.95) - 1];
  summary[parts] = {
    modelP95Attempts: quantile(parts, 0.95), modelP99Attempts: quantile(parts, 0.99),
    meanAttempts: mean("attempts"), p95Attempts: p95("attempts"),
    meanSolveMs: mean("solveMs"), p95SolveMs: p95("solveMs"), meanCheckUs: mean("checkUs"),
  };
}
console.log(JSON.stringify({
  cpu: cpus()[0]?.model, node: process.version, wasmSha256: hash(solver),
  meanWork, samples, boundPerPart: bound, summary, runs,
}, null, 2));
