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
| **Admin Console** | **Built (v1)** | Single-file console at `/__counterflare/dashboard`: overview with a dotted globe of request sources, analytics, live access / attack / audit logs, WAF rule toggles + payload tester, rate limits, bot signals, IP/CIDR/country access rules, waiting room, routes & bypass, payouts, and integration snippets. Backed by bounded in-memory telemetry (1-minute buckets for 24 h, HyperLogLog unique IPs, ring-buffer logs) in the Node runtime. |
| **Multi-ASN Anycast, 2-Hop Tunnels & Slashable CDN** | **Roadmap** | Architectural specification (`DECENTRALIZED-CLOUDFLARE.md`); not yet deployed. L3/L4 volumetric capacity in v1 depends on your host's upstream network. |

---

## Quickstart

```sh
npm run build
npm run demo
# Protected demo site:    http://127.0.0.1:8788/
# Admin console:          http://127.0.0.1:8788/__counterflare/dashboard (loopback only)
# Signed-in console link: printed in the terminal (…/dashboard#token=<admin token>)

# Optional — run the local Hardware Pass / desk-miner bridge on 127.0.0.1:8402:
node ./bin/counterflare.mjs miner
```

### Admin console

Open the signed-in link the demo prints. The `#token=` fragment never reaches the server: the console moves it into this tab's session storage and removes it from the URL. You can also paste the token from **Sign in**.

The demo also starts **synthetic traffic**, so the console has something to show. A background worker sends real requests through the gate from addresses in `198.18.0.0/15` (reserved for benchmarking), labelled with ~50 countries. The mix is browsers that solve the proof and browse on a session, AI agents paying per call (some with vouchers), scrapers that never pay, AI crawlers, WAF probes, proof replays, and a burst from one /24 every few minutes. Each of these requests is tagged `synthetic` in the logs and can be filtered out. They are trusted only because they come from loopback with a per-process token. Real clients can't forge their IP or country this way.

```sh
npm run demo -- --no-traffic            # a quiet node, only your own requests
npm run demo -- --traffic-rate 1        # fewer synthetic visitors per second (default 3); they solve real proofs, so this costs CPU
npm run demo -- --location "50.11,8.68,Frankfurt"   # pin this node on the globe (or COUNTERFLARE_LOCATION)
```

Countries come only from trusted edge headers (`CF-IPCountry`, `X-Vercel-IP-Country`, `CloudFront-Viewer-Country`, …), and only with `--trust-proxy-headers`, or from a `geoLookup` you pass to `createCounterflareHandler`. Without either, traffic shows as *Local network* or *Unknown*.

Policy changes made in the console apply immediately and are recorded in the audit trail. They live in memory, so use **Settings → Export running config** to carry them into your startup flags. Telemetry and logs are also in memory and bounded: per-minute buckets for 24 hours, plus the last 2,000 requests and 1,000 security events.

The console's API is open to scripts too:

| Endpoint | Auth | Returns |
|---|---|---|
| `GET /__counterflare/stats?view=console&range=30m\|1h\|6h\|24h` | Bearer token (or `publicStats`) | Counters plus the full console view: gate, WAF, rate limits, waiting room, routes, payouts, node and telemetry |
| `GET /__counterflare/logs?type=access\|security\|audit&q=&country=&outcome=&status=&severity=&synthetic=hide\|only&before=&after=&limit=` | Bearer token (or `publicLogs: "redacted"` for access/security with IPs cut to /16) | Newest-first log entries with cursor paging |
| `POST /__counterflare/admin` | Bearer token, loopback only unless the handler is created with `allowRemoteAdmin: true` | `enforcement`, `mode`, `addBypass`/`removeBypass`, `wafEnabled`, `wafRule`, `maxReqPerMin`, `addAccessRule`/`removeAccessRule`, `location`, `resetTelemetry`, plus read-only `wafTest` and `classifyPath` |

The console source lives in `ui/` (`console.html`, `console.css`, `js/NN-*.js`). `npm run build` (or `node scripts/build-console.mjs` alone) inlines it into `embedded/dashboard.html`, which the Node runtime serves, and `internal/dashboard/console.html`, which the Go runtime embeds. The Go runtime serves the same console, but it doesn't report telemetry yet, so only basic counters are shown there. The globe's country raster comes from Natural Earth via `world-atlas` and can be regenerated with `scripts/gen-geo-dots.mjs`.

## License

Apache-2.0 (`LICENSE`).
