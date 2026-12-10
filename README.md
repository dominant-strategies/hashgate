# Counterflare

**Open-source HTTP `402` proof-of-work gate, priority FIFO Waiting Room with Hardware Pass Express bypass, first-party form verifier, and paid-API reverse proxy (Apache-2.0).**

Counterflare protects websites and APIs without CAPTCHAs, IP blocklists, or handing TLS termination and DNS over to a central proxy vendor. Every unauthenticated request receives the same stateless HTTP `402` `accepts` menu (`0 B` server RAM per unpaid arrival) and self-selects how to clear admission:

1. **Standard Browser Lane (`lane: "standard"`):** Fixed `1,024` H `quai/scrypt-v1` WASM proof (`3.1 KB` solver, `<24 KB` HTML) on a live Quai StratumX block header → mints a paced `x402_access` session. Unpaid floods stay isolated to the caller's `/24` subnet within a `4×` cap; during genuine origin surges, overflow browsers enter a **priority FIFO Waiting Room** rather than freezing mobile phones on escalated puzzles.
2. **Express Hardware Pass Lane (`lane: "express"`):** Share-grade `quai/scrypt-v1` / `quai/sha256d-v1` work solved via a desk miner or opt-in, explicitly paired local bridge (`npx counterflare miner` on `127.0.0.1:8402` with terminal `pairingToken`) → **skips the Waiting Room and session pacing**, submits qualifying shares live to Quai StratumX (`payTo` Cyprus-1 wallet), and scales dynamically via EIP-1559 utilization so ASICs bid against ASICs, never against phones.
3. **Express Local-HMAC Voucher Simulation Lane (`scheme: "channel"`, `network: "local-hmac"`):** Single-process `QUAI-LOCAL-VOUCHER` simulation (`settlementMode: "local-hmac-simulation"`, `onChainFunded: false`) with atomic slot acquisition before settlement for testing pricing and replay; funded on-chain `QUAI` / `Qi` escrow is on the roadmap.

---

## Repository Structure

| Directory | Description |
|---|---|
| [`counterflare/`](counterflare/README.md) | **Core Counterflare v1 runtime & SDK suite** — Node.js (`src/server.mjs`, `src/miner-bridge.mjs`) and Go (`cmd/counterflare`, `internal/*`, `issuer/`) reverse proxies, Caddy v2 Auto-TLS module (`caddy/`), Rust/WASM solver (`crates/`), `<3.1 KB` `embedded/solver.wasm` + `<24 KB` `interstitial.html`, CLI (`bin/counterflare.mjs`), and `@counterflare/{fetch,widget,express,next,cloudflare}` packages. |
| [`counterflare-site/`](counterflare-site/README.md) | **Standalone Counterflare product website & live sandbox** — Multi-page site, live WASM vs. scraper swarm arena, 7-module interactive playground, economics calculator, network schematics, 60-second deploy config generator, and Playwright E2E suite. |
| [`specs/`](specs/README.md) | **Architecture & protocol specifications** — [Visual Explainer](specs/COUNTERFLARE-VISUAL-EXPLAINER.md) ([PDF](specs/COUNTERFLARE-VISUAL-EXPLAINER.pdf)), [Launch & Multi-ASN Anycast Spec](specs/DECENTRALIZED-CLOUDFLARE.md), [Cloudflare Parity & On-Chain Economics](specs/CLOUDFLARE-PARITY-AND-ONCHAIN.md), [7-Layer Technical Specification](specs/COUNTERFLARE-IEEE-7-LAYER-SPEC.pdf) ([LaTeX](specs/COUNTERFLARE-IEEE-7-LAYER-SPEC.tex)), and Milestone 3–5 decentralized edge scaffolds (`specs/roadmap/`). |
| [`arxtree-prototype/`](arxtree-prototype/README.md) | **`quai/arxtree-v1` PoW research prototype** — WASM-native Non-Linear ARX Collision Tree (`13.13 MiB` index-only Rust solver achieving `1.17×` Chromium WASM-to-native parity, lossless bucket-slicing memory-time attacker benchmark, `4.6 KB` WASM + Keccak-256 compiler, stateless JS verifier (`~148 ns`), `QuaiArxTreeVerifier.sol`, and 256-bit EVM bytecode VM gas harness). |

---

## Quickstart

### 1. Run the Counterflare v1 Gate & Demo Origin

```sh
cd counterflare
npm run build
npm run demo
# Protected demo site:    http://127.0.0.1:8788/
# Admin console:          http://127.0.0.1:8788/__counterflare/dashboard (loopback only)
# Signed-in console link: printed in the terminal (…/dashboard#token=<admin token>)
# Synthetic demo traffic flows through the gate so the console has data; pass --no-traffic to turn it off.

# Optional — run the opt-in paired Hardware Pass / desk-miner bridge on 127.0.0.1:8402:
node ./bin/counterflare.mjs miner
```

### 2. Run or Deploy the Standalone Product Website & Live Sandbox

```sh
cd counterflare-site
npm start
# Live at http://127.0.0.1:4020 (or pass `-p 8080`)
```

**Deploy to Vercel:** Import this repository into Vercel with **zero configuration**—works whether Vercel's `Root Directory` is left at `.` (via root [`vercel.json`](vercel.json) + [`api/index.mjs`](api/index.mjs)) or set to `counterflare-site` (via [`counterflare-site/vercel.json`](counterflare-site/vercel.json)). Optional environment variables: `COUNTERFLARE_SECRET`, `COUNTERFLARE_PAY_TO`, and `PUBLIC_SITE_URL`.

### 3. Run the Test Suites

```sh
# Rust solver unit & known-answer tests
cargo test --manifest-path counterflare/Cargo.toml

# Go proxy & verifier tests
(cd counterflare && go test ./...)

# Counterflare v1 security, Waiting Room, Hardware Pass & browser E2E suite
node --test counterflare/test/counterflare.test.mjs

# Website & live sandbox browser E2E suite
node --test counterflare-site/test/site.test.mjs
```

---

## Implementation Status (v1 Built vs. Roadmap)

| Module / Capability | Status | Scope Notes |
|---|---|---|
| **Stateless HTTP `402` Gate & `<24 KB` Interstitial** | **Built (v1)** | Node.js & Go runtimes, `0 B` server RAM per unpaid `402` (HMAC offers), `3,104 B` WASM solver, OpenGraph `<meta>` preservation, and no-WASM delayed-ticket fallback (`/__counterflare/no-wasm`). |
| **Atomic 3-Pool Capacity & Verified App Sessions** | **Built (v1)** | Atomic slot acquisition *before* proof/voucher settlement across `standard`, `express`, and `trusted` pools; app-session priority requires HMAC-verified `appSessionCookie` (`sub`, `aud`, `exp`) or trusted upstream assertion. |
| **Priority FIFO Waiting Room + Express Cut-the-Line** | **Built (v1)** | Server-enforced `x402_queue` ticket TTL (`iat`/`exp`), one-time `jti` admission, strict `seq === servingCursor`, abandoned head-of-line eviction, and paired `127.0.0.1:8402` Hardware Pass bypass. |
| **Local Hardware Pass Bridge (`npx counterflare miner`)** | **Built (v1)** | Opt-in `127.0.0.1:8402` daemon with explicit `pairingToken` (`POST /pair`), zero wildcard CORS, Chrome Local Network Access headers, single-flight lock, and global compute budget. |
| **Live Quai StratumX Client & Cyprus-1 Keygen** | **Built (v1)** | TCP `mining.subscribe` / `authorize` / `set_difficulty` / `set_target` / `notify` / `submit` in Node & Go + spendable `secp256k1` Cyprus-1 keygen (`.counterflare-wallet.json`, `0600`). |
| **Configurable Route Classes, Paid APIs & Form Widget** | **Built (v1)** | `public_static`, `interactive_app`, and `metered_api` (`/api/*`), `@counterflare/fetch`, FCrDNS verified search-bot pass-through, and `<counterflare-verify>` Web Component. |
| **Post-Gate Pattern Filter (WAF Lite)** | **Built (v1 Lite)** | 5 normalized SQLi, XSS, LFI, RCE, and SSRF rules running strictly *after* `402` admission. |
| **Auto-TLS & HTTP/3 (`counterflare/caddy/`)** | **Built (Caddy v2)** | Caddy v2 module + multi-stage `Dockerfile` (`xcaddy`) with Let's Encrypt TLS 1.3, HTTP/3, and `425` `0-RTT` replay guard. |
| **Fast-Lane `channel` Vouchers** | **Built (v1 Local-HMAC Sim)** | Advertises `network: "local-hmac"`, `asset: "QUAI-LOCAL-VOUCHER"`, `onChainFunded: false`; funded on-chain `QUAI` / `Qi` channel escrow is **Roadmap**. |
| **`quai/arxtree-v1` WASM-Native PoW** | **Research Prototype** | Benchmarked across Rust, WASM, JS, and executed 256-bit EVM bytecode in [`arxtree-prototype/`](arxtree-prototype/README.md). |
| **Multi-ASN Anycast, 2-Hop Tunnels & Slashable CDN** | **Roadmap** | Specified in [`specs/DECENTRALIZED-CLOUDFLARE.md`](specs/DECENTRALIZED-CLOUDFLARE.md); L3/L4 volumetric capacity in v1 depends on your host's upstream network. |

## License

Apache-2.0 ([LICENSE](LICENSE)).
