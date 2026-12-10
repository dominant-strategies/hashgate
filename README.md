# Counterflare (v1)

**Open-source HTTP `402` self-selecting proof-of-work gate, priority FIFO Waiting Room with Hardware Pass Express bypass, first-party form verifier, and paid-API reverse proxy (Apache-2.0).**

Counterflare v1 gives every unauthenticated arrival the same HTTP `402` `accepts` menu—no IP guessing, no CAPTCHAs, and zero phone lockouts:
1. **Standard Browser Lane (`lane: "standard"`):** Fixed `1,024` H `quai/scrypt-v1` WASM proof (`3.1 KB` solver, `<24 KB` HTML) on a live Quai StratumX block header → mints a paced `x402_access` session. Unpaid floods allocate **0 bytes** of server RAM (stateless HMAC offers) and isolate strictly to the caller's `/24` subnet within a `4×` cap. During genuine origin surges, overflow browsers enter a **priority FIFO Waiting Room** rather than freezing mobile phones on harder puzzles.
2. **Express Hardware Pass Lane (`lane: "express"`):** Share-grade `quai/scrypt-v1` / `quai/sha256d-v1` work solved via a `$99` desk miner or opt-in, explicitly paired local bridge (`npx counterflare miner` on `http://127.0.0.1:8402` with terminal `pairingToken`, no wildcard CORS, Chrome Local Network Access support, and a global compute budget) → **skips the Waiting Room and session pacing**, submits qualifying shares live to Quai StratumX, and scales dynamically via EIP-1559 utilization so ASICs bid against ASICs, never against phones.
3. **Express Local-HMAC Voucher Simulation Lane (`scheme: "channel"`, `network: "local-hmac"`, `asset: "QUAI-LOCAL-VOUCHER"`):** Single-process local-HMAC voucher simulation (`settlementMode: "local-hmac-simulation"`, `onChainFunded: false`) with atomic slot acquisition before settlement for testing pricing and replay; funded on-chain `QUAI` / `Qi` escrow and redemption is **Roadmap**.

---

## Implementation Status (v1 Built vs. Roadmap)

| Module / Capability | Status | What Ships in v1 vs. Scope Notes |
|---|---|---|
| **Stateless HTTP `402` Gate & `<24 KB` Interstitial** | **Built (v1)** | Node.js (`src/server.mjs`) & Go (`internal/proxy`), `0 B` server RAM per unpaid `402` (HMAC offer tokens), `3,104 B` WASM solver, OpenGraph `<meta>` preservation on `402` HTML, and iOS Lockdown Mode / no-WASM delayed-ticket fallback (`/__counterflare/no-wasm`). |
| **Atomic 3-Pool Capacity & Verified App Sessions** | **Built (v1)** | Origin slots are acquired atomically *before* proof/voucher settlement and held through forwarding across 3 separate pools (`standard`, `express`, and `trusted`). App-session priority requires an HMAC-verified `appSessionCookie` (`appSessionSecret` &ge; 32 bytes checking `sub`, `aud`, `exp`) or trusted upstream `X-Counterflare-Verified-Session`. |
| **Priority FIFO Waiting Room + Express Cut-the-Line** | **Built (v1)** | Server-enforced `x402_queue` ticket TTL (`iat`/`exp`), one-time admission (`jti` replay set + cookie clear + strict `seq === servingCursor`), abandoned head-of-line eviction, `Permissions-Policy: local-network-access=(self)`, and opt-in paired `127.0.0.1:8402` Hardware Pass bypass UI. |
| **Local Hardware Pass Bridge (`npx counterflare miner`)** | **Built (v1)** | Opt-in `http://127.0.0.1:8402` daemon (`src/miner-bridge.mjs`): no wildcard CORS, requires explicit HTTPS/loopback origin pairing via terminal `pairingToken` (`POST /pair`) or `--allow-origin`, single-flight lock, and global compute budget (`maxGlobalHashesPerMin` / `maxGlobalSolvesPerMin`). |
| **Live Quai StratumX Client & Cyprus-1 Keygen** | **Built (v1)** | Full TCP `mining.subscribe` / `authorize` / `set_difficulty` / `set_target` / `notify` / `submit` in both Node and Go, plus spendable `secp256k1` + `Keccak-256` Cyprus-1 keypair persistence (`.counterflare-wallet.json`, `0600`). |
| **Configurable Route Classes & Paid APIs** | **Built (v1)** | `public_static`, `interactive_app` (HTML + SPA JSON routes), and `metered_api` (`/api/*`) + `@counterflare/fetch` SDK + FCrDNS verified search-bot pass-through. |
| **Form Widget (`<counterflare-verify>`)** | **Built (v1)** | First-party Web Component (`@counterflare/widget`) minting atomic single-use `x402_verify` tokens. |
| **Post-Gate Pattern Filter (WAF Lite)** | **Built (v1 Lite)** | 5 normalized SQLi, XSS, LFI, RCE, and SSRF rules running strictly *after* `402` admission (lightweight filter, not full Coraza CRS). |
| **Fast-Lane `channel` Vouchers** | **Built (v1 Local-HMAC Sim)** | Public offers explicitly advertise `network: "local-hmac"`, `asset: "QUAI-LOCAL-VOUCHER"`, `settlementMode: "local-hmac-simulation"`, `onChainFunded: false`. Funded on-chain `BandwidthEscrow` / `Qi` redemption is **Roadmap**. |
| **Auto-TLS & HTTP/3 (`caddy/`)** | **Built (Caddy v2)** | Standalone `caddy/go.mod` submodule + multi-stage `Dockerfile` (`xcaddy`) with Let's Encrypt TLS 1.3, HTTP/3, and `425` `0-RTT` replay guard. |
| **Multi-ASN Anycast, 2-Hop Tunnels & Slashable CDN** | **Roadmap** | Architectural specification (`DECENTRALIZED-CLOUDFLARE.md`); not yet deployed. L3/L4 volumetric capacity in v1 depends on your host's upstream network. |

---

## Quickstart

```sh
npm run build
npm run demo
# Protected demo site:   http://127.0.0.1:8788/
# Loopback admin UI:     http://127.0.0.1:8788/__counterflare/dashboard (Bearer token printed in terminal)

# Optional — run the local Hardware Pass / desk-miner bridge on 127.0.0.1:8402:
node ./bin/counterflare.mjs miner
```

## License

Apache-2.0 (`LICENSE`).
