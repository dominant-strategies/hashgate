# `quai/arxtree-v1` — Prototype & Empirical Benchmark Report

**WASM-Native Non-Linear ARX Collision Tree Proof-of-Work** (`D = 19`, `524,288` leaves, `27-byte` canonical proof) for experimental HTTP `402` browser admission and Quai workshare research.

## 1. Specification (`quai/arxtree-v1`)

1. **Canonical Wire Proof (`27 bytes`, exact 216-bit bijection, 0 slack bits):**
   - Bytes `0..8`: `attemptNonce` (`uint64` little-endian).
   - Bytes `8..27`: `leaves[0..8]` packed as `8 × 19-bit` (`152 bits = 19 bytes`) unsigned integers in little-endian bit order.
2. **Canonical Tree Ordering & Distinctness (`O(1)` early pre-check):**
   - Every leaf $x_k < 524,288$ (`2^19`), all 28 pairs $x_i \neq x_j$, and strict binary-tree canonical orientation:
     $$x_0 < x_1,\quad x_2 < x_3,\quad x_4 < x_5,\quad x_6 < x_7,\quad x_0 < x_2,\quad x_4 < x_6,\quad x_0 < x_4$$
3. **Single-Input Target Binding (Identical Across Rust, WASM, JS, and Solidity/EVM):**
   $$\text{workHash} = \text{Keccak256}(\text{headerHash32} \parallel \text{packedProof27}) \quad (59\text{ raw bytes})$$
   Requires `uint256(workHash) <= target` (big-endian unsigned 256-bit integer). At `difficulty = 1` (browser admission), `target = 2^256 - 1`; at `difficulty = D` (workshare/block target), `target = floor((2^256 - 1) / D)`.
4. **Keyed `128 KiB` L1 Table (`16,384 × u64`, `24` `mix64` rounds/slot) + 3-Level Non-Linear Tree:**
   - Key schedule expands `(headerHash32, attemptNonce)` into `(k0, k1, k2, k3)`.
   - `l1_entry(k0, k1, idx)` runs `24` chained `mix64` rounds per table slot (`128 KiB` total; precomputed once per graph in `~0.55 ms` by solvers, or evaluated inline with `0 B` RAM for the $\le 48$ slots touched by the verifier).
   - `leaf(x)` runs `6` data-dependent lookups into the `128 KiB` L1 table interleaved with 64-bit `mul + add + rotl + xor`.
   - Internal nodes combine via 3-round non-linear Davies-Meyer `arx_mix128`:
     - Level 1: four `18-bit` leaf collisions (`& 0x3ffff`).
     - Level 2: two `18-bit` pair collisions (`& 0x3ffff`).
     - Level 3: one `36-bit` quad root collision (`& 0x0fffffffff`, $\mathbb{E} \approx 2.0$ valid trees/graph).

---

## 2. Measured Memory-vs-Time Tradeoff Across Solvers (`Intel Core i9-13900KF`, Single Core)

The **Reference Solver** (used in both [`src/lib.rs`](./src/lib.rs) and [`arxtree.wasm`](./wasm/compile-arxtree-wasm.mjs)) is the **`13.13 MiB` Index-Only Solver** (incorporating the compact index-only representation so zero cached 128-bit hash buffers exist to strip). Sub-memory resistance is measured against a **lossless multi-pass radix bucket-slicing solver** (`BucketSlicedWorkspace`, zero dropped leaves, 100% identical graph outcomes):

| Solver Strategy | Working RAM | `ms / graph` | Graph Agreement | Memory Ratio | Time Ratio | **`Memory × Time` (vs. Ref)** |
|---|---|---|---|---|---|---|
| **Reference Index-Only (`src/lib.rs` & `arxtree.wasm`)** | **`13.13 MiB`** | **`83.32 ms`** | `49/60` solved (ref) | `1.00×` | `1.00×` | **`1.00×` (optimal MT)** |
| **Value-Cached Fast (`ValueCachedWorkspace`)** | `38.13 MiB` | `32.79 ms` | `60/60` (`49` solved) | `2.90×` | `0.39×` | `1.14×` *(trades `2.9×` RAM for `2.54×` speed)* |
| **Lossless Bucket-Sliced (`S = 2`)** | `10.48 MiB` | `212.42 ms` | `20/20` (`16` solved) | `0.80×` | `2.55×` | **`2.03×` worse** |
| **Lossless Bucket-Sliced (`S = 4`)** | `5.30 MiB` | `788.79 ms` | `6/6` (`5` solved) | `0.40×` | `9.47×` | **`3.82×` worse** |
| **No-L1-Table GPU Register Mode (`use_l1_table = false`)** | `13.00 MiB` | `1,042.67 ms` | `5/5` | `0.99×` | **`12.51×`** | **`12.39×` worse** |

*Tradeoff note:* Going *below* `13.13 MiB` via lossless multi-pass bucket slicing worsens `Memory × Time` (`2.03×` at `10.5 MiB`, `3.82×` at `5.3 MiB`), and omitting the `128 KiB` L1 table costs **`12.51×` compute**. Conversely, a caller with `38.13 MiB` (`2.90×` RAM) can cache 128-bit intermediate values to run `2.54×` faster (`32.79 ms/graph`, `MT = 1.14`).

---

## 3. Cross-Runtime Solve, Verifier & Executed EVM Bytecode Benchmarks

Raw output: [`dist/benchmark-results.json`](./dist/benchmark-results.json) · Cross-runtime vectors: [`dist/test-vectors.json`](./dist/test-vectors.json).

| Metric | **`quai/arxtree-v1` (Measured)** | **`quai/scrypt-v1` (`1,024 H`, Same Host)** |
|---|---|---|
| **WASM Binary Size (incl. Keccak-256)** | **`4,659 B` raw (`1,945 B` gzip)** | `3,104 B` raw (`1,534 B` gzip) |
| **WASM Linear Memory (1 Worker)** | **`13.25 MiB`** (`212` WASM pages, `0.60 ms` cold init) | `0.19 MiB` (`3` WASM pages) |
| **Native Solve (`d = 1`, 80 runs)** | **`96.00 ms` mean** (`p50: 82.3 ms`, `p95: 166.7 ms`, `p95/mean: 1.74×`) | `155.63 ms` mean *(OpenSSL C `scryptSync`: `151.98 µs/H`)* |
| **Chromium Worker WASM (`d = 1`, 60 runs)** | **`112.30 ms` mean** (`p50: 97.6 ms`, `p95: 196.9 ms`, `p95/mean: 1.75×`) | `349.74 ms` mean (`p50: 222.5 ms`, `p95: 1,036.1 ms`, `p95/mean: 2.96×`) |
| **Browser WASM vs. Native Ratio** | **`1.17×` (`97.65 ms` vs. `83.32 ms` / graph)** | `2.25×` *(vs. OpenSSL C `scryptSync`)* |
| **Chromium Worker WASM (`d = 4` target, 25 runs)** | `312.56 ms` mean (`p50: 195.7 ms`, `p95: 1,076.2 ms`, `p95/mean: 3.44×`) | Scales geometrically with difficulty |
| **Native Verify — Random `27B` Junk Flood** | **`19.8 ns` · `0 B` RAM (`50.5M`/s/core)** *(order pre-check)* | `151,978 ns` · `128 KiB` (`6.58k`/s/core, OpenSSL C) |
| **Native Verify — Sorted Fake Witness** | **`930.9 ns` · `0 B` RAM (`1.07M`/s/core)** *(1st leaf-pair reject)* | `151,978 ns` (`6.58k`/s/core) |
| **Native Verify — Valid Full Tree + Keccak** | **`3,050.9 ns` (`3.05 µs`) · `0 B` RAM (`327.8k`/s/core)** | `151,978 ns` (`152.0 µs`, `6.58k`/s/core) |
| **Pure-JS (`BigInt`) Verify (`0 B` RAM)** | `269.3 µs` valid / `114.3 µs` sorted-fake / `0.69 µs` random-junk | Needs WASM/native |
| **Executed 256-Bit EVM Gas (`164B` ABI calldata)** | **`224,399` exec gas** (`247,135` full tx; `1,233` non-canon; `2,288` target-miss) | `~4,800,000+` gas |

---

## 4. Scope & Remaining Pre-Consensus Gates

- **EVM gas methodology:** Measured by executing assembled 256-bit EVM runtime bytecode ([`bench/evm-vm.mjs`](./bench/evm-vm.mjs), `65,823` executed EVM instructions on `164-byte` Solidity ABI calldata) matching [`contracts/QuaiArxTreeVerifier.sol`](./contracts/QuaiArxTreeVerifier.sol). Because `solc` is not installed on this host, `solc --optimize` output on Go-Quai should be measured before locking gas constants.
- **Hardware & cryptographic review gates before consensus use:**
  1. Benchmark on physical **iPhone Safari** and **mid-range Android Chrome** devices (desktop Chromium Web Workers run unthrottled on host cores).
  2. Write and benchmark a **CUDA / WebGPU solver** (testing both `13.1 MiB` index-only and `38.1 MiB` value-cached kernels inside GPU L2/VRAM) to measure real `graphs/sec/$` and `graphs/sec/Watt`.
  3. External cryptographic review of `arx_mix128` differential properties and multi-level Wagner/TMTO bounds.

## 5. Reproduce Everything

```sh
cargo test --release --manifest-path ./Cargo.toml
node ./bench/full-benchmark.mjs
```
