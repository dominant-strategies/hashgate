# x402 Work Shield: Decentralized Cloudflare Architecture & Anycast Playbook

Updated 2026-12-09. Design proposal, launch specification, and Anycast playbook.

---

## 1. Product and First Release

**x402 Work Shield is an open HTTP shield for websites and APIs.** Site owners install Shield beside an existing origin or connect a hosted project. Protected routes use `policy: always` by default. Visitors without a valid grant solve a bounded first-party WASM challenge in their browser without installing software. API and crawler routes return a machine-readable x402 offer. Milestone 2 adds direct `Qi` or `QUAI` payment. Publishers can keep explicit `bypass` rules for public assets, ACME validation, or webhooks, or opt selected routes into `observe` or `adaptive` mode.

Ship one single-operator Go/Caddy package with `quai/scrypt-v1`, a bundled WASM interstitial, route policies, atomic proof consumption, and a local demo. Start in observe mode and let publishers enable protection on selected routes. Measure visitor completion, origin load, verifier capacity, and payout yield on a real site.

The first release protects HTTP routes against automated abuse. Proof of work raises the cost of a request. Login, signup, and checkout still rely on the application's own abuse controls. An embedded form challenge requires a separate widget and server-side verification. Volumetric L3/L4 protection requires upstream capacity where traffic enters the network. Managed WAF rules, CDN caching and purge, production origin tunnels, and independently operated Anycast are later work. [Cloudflare challenge types](https://developers.cloudflare.com/cloudflare-challenges/concepts/how-challenges-work/) · [Cloudflare DDoS protection](https://developers.cloudflare.com/ddos-protection/)

The `x402-work` reference repository contains the [work mechanism](https://github.com/0xalank/x402-work/tree/main/packages/x402-work), [TypeScript HTTP gate](https://github.com/0xalank/x402-work/tree/main/packages/x402-work-http), and [StratumX provider](https://github.com/0xalank/x402-work/tree/main/packages/x402-work-provider). This repository ships the [Rust/WASM solver](../counterflare/crates/solver) and the [Counterflare v1 runtime](../counterflare) — including both the standalone Node.js and Go proxies, live StratumX client, Caddy v2 Auto-TLS module, and framework SDKs. The later `exact` payment option builds on [the existing Quai package](https://github.com/0xalank/x402-work/tree/main/packages/x402-quai).

---

## 2. Five Pillars of a Decentralized Edge (With Explicit Trust Boundaries)

```text
  ┌──────────────────────────────────┐ ┌────────────────────────────────────┐
  │ Any Browser (Zero Install)       │ │ Crypto Wallet / AI Agent           │
  │ (<25 KB HTML 402 + client-side   │ │ (Pelagus QUAI/Qi exact payment or  │
  │  WASM quai/scrypt-v1 Web Worker  │ │  x402-work-client / x402Fetch JS)  │
  │  + x402Fetch() for SPA APIs)     │ └─────────────────┬──────────────────┘
  └────────────────┬─────────────────┘                   │
                   └─────────────────┬───────────────────┘
                                     │ GeoDNS + Multi-ASN RPKI Anycast
                                     │ (2-3 disjoint /24 + /48 pools)
                                     ▼
  ┌─────────────────────────────────────────────────────────────────────────┐
  │            Staked Bare-Metal Edge PoP (Independent Operator ASN)        │
  │  • BIRD BGP + L7 Health Watchdog + eBPF/XDP L3/L4 Scrubber (10G-100G)   │
  │  • x402-shield (Go/Caddy): Keyless TLS / Attested TEE / L4 Passthrough  │
  │  • Profile-scoped Replay Store + Proof-Carrying Scoped Cookies          │
  └──────────────────────────────────┬──────────────────────────────────────┘
                                     │ Hop 1: Encrypted QUIC / WireGuard
                                     ▼
  ┌─────────────────────────────────────────────────────────────────────────┐
  │            Rendezvous Relay (Publisher-Operated or Non-Colluding)       │
  │  • Knows Origin IP, sees encrypted frames; Edge PoP only sees Relay IP  │
  └──────────────────────────────────┬──────────────────────────────────────┘
                                     │ Hop 2: Outbound-Only Origin Tunnel
                                     ▼
  ┌─────────────────────────────────────────────────────────────────────────┐
  │            Hidden Customer Origin (All Public Ports Closed)             │
  │  • Signs Keyless TLS handshakes (1 RTT cold; 0 RTT via PoP tickets)     │
  │  • Publishes signed ShieldConfig in DNSSEC (_x402 TXT) + Quai L1        │
  └─────────────────────────────────────────────────────────────────────────┘
```

### 2.1 TLS Modes & 2-Hop Tunnel Visibility Matrix

Keyless TLS protects long-term private keys from extraction, **not** HTTP plaintext from the TLS-terminating node; similarly, a 2-hop relay hides the origin IP from the Edge PoP **only if the Edge PoP and Relay do not collude**. Publishers choose among three explicit trust modes:

| Mode | Long-Term TLS Private Key | Plaintext HTTP & Cookies | Origin Public IP Address | L7 `x402` Scrubbing Location | Collusion / Trust Assumption |
| --- | --- | --- | --- | --- | --- |
| **Mode A: Keyless TLS + 2-Hop Relay** *(Default)* | **Origin only** (never leaves origin) | **Visible to terminating Edge PoP** (and origin); hidden from Relay | **Visible to Relay**; hidden from Edge PoP *iff* Relay ≠ Edge Operator | **At Edge PoP** (unpaid L7 floods dropped before tunnel) | Publisher should run their own Relay(s) ($5 VPSs) or pick independent non-colluding Relay operators. |
| **Mode B: Hardware-Attested TEE (`SEV-SNP`/`TDX`) + 6h ACME** | Ephemeral 6h key inside **TEE enclave RAM only** | Inside **attested TEE RAM** & origin; hidden from bare-metal host OS & Relay | **Visible to Relay**; hidden from Edge host *iff* Relay is independent | **Inside Edge TEE** | Relies on CPU vendor TEE attestation + reproducible enclave build measurement. |
| **Mode C: L4 TLS Passthrough + 2-Hop Relay** | **Origin only** | **Origin only** (end-to-end encrypted; zero edge visibility) | **Visible to Relay**; hidden from Edge PoP | **L3/L4 at Edge PoP; L7 `x402-shield` at Origin** | Zero trust in Edge PoP for confidentiality; origin tunnel still absorbs L7 handshake bandwidth. |

### 2.2 Profile-Specific Replay Isolation & Full-Offer Grace Verification

Every verifier that accepts the same hashed work must use the same authoritative replay store. Replay domains can be independent when their issued native templates isolate the hashed inputs.

1. **Isolation Rules by PoW Profile:**
   - **`quai/sha256d-v1` and `quai/scrypt-v1`** can use PoP-local stores when each replay domain uses a dedicated StratumX session with a distinct `extraNonce1` embedded in the coinbase and only serves its own templates. [StratumX candidate construction](https://github.com/0xalank/x402-work/blob/main/packages/x402-work-provider/src/stratum.ts)
   - **`quai/kawpow-v1`** hashes `headerHash`, nonce, and mix hash. A namespaced `job.id` leaves the hashed input and fingerprint unchanged. PoPs serving the same `headerHash` must use one authoritative replay store. Independently settled PoPs need distinct native templates.
   - **`monero/randomx-v1`** stays outside the browser gate. Its verification costs need a separate admission and capacity model.
2. **Full-Offer Verification Across Grace Epochs:**
   - Store the exact issued `PaymentRequirements` with host, route, allowed method, policy version, and epoch. On retry, load the trusted offer, check that it applies to the current request and to an allowed epoch under the active policy, and compare it with the full `payload.accepted` before hashing. Keep policy metadata in Shield's offer state so the payment envelope remains canonical. [Envelope validation](https://github.com/0xalank/x402-work/blob/main/packages/x402-work/src/utils.ts)
   - Apply cheap size, schema, expiry, and replay checks before proof verification. Use bounded verifier concurrency and queue depth with a per-site admission budget. Overloaded verifiers return `503` before forwarding protected requests.
3. **Single Settlement Owner, Proof Consumption, and State-Loss Recovery:**
   - Give every issued offer **one authoritative settlement owner** (`ownerId`) and bind both `job.id` (`<ownerId>:g<storeGeneration>:<ts>:<rand>`) and the stored `IssuedOffer` to `(ownerId, storeGeneration)`. Warm `402` challenge issuance and valid session-cookie checks remain PoP-local RAM operations, while a paid retry is settled **only** by `ownerId`'s authoritative replay store (a retry landing on another PoP either forwards settlement to `ownerId` or returns a fresh local `402`).
   - Consume each fingerprint atomically before forwarding and retain it until the last offer that can accept the proof has expired, plus clock skew. Because a Redis or Valkey primary with asynchronous replication can lose acknowledged writes on replica promotion, **any replay-store restart, un-replicated failover, or state loss must increment `storeGeneration` and rotate `extraNonce1`**, immediately invalidating all previously outstanding offers across that settlement owner (`invalid_work_stale` → client receives a fresh `402`). [Redis Cluster write safety](https://redis.io/docs/latest/reference/cluster-spec/#write-safety)
   - Reject TLS 1.3 `0-RTT` early data (`Early-Data: 1` or incomplete handshake) with `HTTP 425 Too Early` on any request carrying `PAYMENT-SIGNATURE` or using a non-idempotent method so network-replayed early data never consumes proofs or vouchers. [Using Early Data in HTTP (RFC 8470)](https://www.rfc-editor.org/rfc/rfc8470.html)

### 2.3 Hardened Roaming Cookies & Attributable Slashing

An operator signature on `{ iss, gid, aud }` alone proves *who* minted a cookie, not that a visitor paid—a compromised operator could mint millions of fresh grants for free. We constrain roaming cookies at four layers:

1. **Publisher-Scoped Issuer Authorization:** A cookie for `example.com` is rejected unless `iss` is explicitly listed in `example.com`'s signed `ShieldConfig.authorizedIssuers` (never a global "all staked operators" wildcard) and not in `revokedIssuers`.
2. **Immutable Admission-Grant ID (`gid`) & Proof-Carrying Witness (`pow_witness`):** Settling a proof creates **one immutable admission-grant ID** (`gid = HMAC/Hash(iss || aud || powFingerprintHash)`) with a fixed hard lifetime ceiling `gexp <= settledAt + maxPolicyGrantTTL` and a monotonic renewal sequence `seq`. Renewal preserves `gid` and its accumulated quotas. An exhausted rate or usage grant returns `429`, including during adaptive pass-through. New grants go through the applicable lane's admission limits. For `sha256d` / `scrypt`, roaming cookies embed `pow_witness` (`{ headerHex, templateSig, amount }`, ~140 bytes); any receiving PoP verifies `hash(headerHex) <= targetFor(minPolicyAmount)` once per first-seen `gid` and caches the verification locally.
3. **Per-Issuer (`iss`) Admission Budgets & Short Expiry:** Every PoP and origin enforces an aggregate token-bucket rate limit **per `iss`** (across all `gid`s combined), caps `maxPolicyGrantTTL`, and lets the origin drop an `iss` immediately via a signed revocation header.
4. **Attributable Slashing vs. Statistical Ejection:**
   - **On-chain slashing** requires **deterministic, self-verifying cryptographic fraud proofs**: (a) an operator-signed `402` response whose `payTo`, `amount`, or `profile` violates the publisher's active signed `ShieldConfig`, (b) an operator-signed roaming cookie carrying an invalid/under-target `pow_witness`, or (c) **duplicate independent admission grants**—two operator-signed cookies sharing one `powFingerprintHash` with **distinct `gid`s (`gid_1 ≠ gid_2`), conflicting `aud`/client bindings, or `exp > settledAt + maxPolicyGrantTTL`** (so lawful `seq` renewals of the same `(gid, aud)` within `gexp` never satisfy the slashing predicate).
   - **Anomalous rate/latency telemetry** triggers **publisher issuer revocation and GeoDNS weight reduction**, never unprovable stake slashing.

### 2.4 Admission Policy and Abuse Limits

- **Charge for admission.** On protected `policy: always` routes, a residential IP or familiar TLS fingerprint never exempts a request from admission on its own. The `quai/scrypt-v1` puzzle proves computation and can deter automation that declines to solve it. Treat successful solvers, including ASIC-backed clients, as potentially automated.
- **Fix browser difficulty per route and policy revision.** Set the `amount` against the mobile completion and expiry targets in §4.1. Traffic can change when the gate opens and how many requests Shield admits. It cannot change the browser `amount`. An operator can revise it through a new tested policy.
- **Make adaptive pass-through a switch.** Opt-in `adaptive` routes open pass-through while healthy and require the same fixed challenge under elevated load. Count arrivals before branching, including paid retries. Observe verifier queues, admitted work, and origin concurrency and latency independently. Settlements never reduce the load signal. Reopen only after sustained recovery under lower thresholds. Hard limits apply in both states.
- **Bound capacity for each lane.** Size per-route and site-wide request, concurrency, and egress budgets for the origin. Allocations across lanes and PoPs must fit the aggregate limit. Cap ingress and verifier queues before hashing. Return `429` when a client exceeds its quota or `503` when service capacity is exhausted. A valid proof, payment, or cookie still passes those controls and the route's WAF and application policy.

| Lane | Admission policy |
| --- | --- |
| **Reserved access** | Reserve a slice of healthy origin capacity for app-authenticated sessions. A publisher may allocate a separate, smaller share within this lane to established pre-surge grants. Grant age alone is a weak signal, so pin eligibility at the start of the surge and enforce per-grant and aggregate limits. New anonymous solves and renewals cannot promote a grant. Optional Privacy Pass tokens can supply an issuer-defined attestation signal. [Privacy Pass architecture](https://www.rfc-editor.org/rfc/rfc9576.html#section-3.5.1) |
| **Anonymous browser work** | Keep a public capacity share and the same mobile-budget challenge. Under pressure, an edge waiting room releases bounded batches of expiring tickets, ordered by arrival among eligible clients. Cap queue size, refill rate, and repeat polling. Issue challenges only when there is admission headroom, then recheck origin capacity on retry. A full queue returns `503` with `Retry-After`. |
| **Paid API access** | Use a separate API budget from capacity left after the reserved and public shares. Browser grants do not authorize these routes. Quote a monetary price at least equal to the modeled marginal cost plus margin, and bound work, response size, or duration per request. Reserve capacity before consuming a payment and release the reservation on failure or timeout. Milestone 2 proposes `exact` in `Qi` or `QUAI` and native `QUAI` channel vouchers. Hardware-priced work can be an optional compute offer with variable mining yield. Any later surge pricing applies only to new monetary API offers and stays within published bounds. |

Capacity reservations apply while the origin has usable capacity. First-time anonymous visitors may still wait or be turned away when their share is full. Payment and proof of work buy admission eligibility within the configured limits.

### 2.5 Settlement, Native Share Submission, and Funding

1. **HTTP settlement** completes when the work meets the offer target and Shield consumes the fingerprint. Track it independently of upstream results.
2. **Native submission** applies only to eligible scores. In Shield, queue them for asynchronous submission using the original native job ID and StratumX session generation. Bound the queue and record stale, dropped, rejected, and accepted submissions. Return the settlement receipt immediately and record upstream acceptance once the source replies. The current TypeScript HTTP gate awaits `submitNative`, so the asynchronous path is new implementation work. [Current HTTP gate](https://github.com/0xalank/x402-work/blob/main/packages/x402-work-http/src/http.ts) · [Native share eligibility](https://github.com/0xalank/x402-work/blob/main/packages/x402-work-provider/src/stratum.ts)
3. **Publisher rewards** are measured separately from `sourceAccepted`. Unsolved floods produce zero rewards. A valid browser proof can clear the HTTP target and still fall short of the native target. Eligible shares must be submitted before expiry, accepted, and then credited under the source's payout rules. The configured `payTo` receives any actual payout. Fund hosted service through explicit publisher fees or bandwidth retainers and treat rewards as a measured rebate. Compare credited rewards with edge and origin costs separately from HTTP settlement counts. Use a deterministic publisher `payTo` for the first release and validate it with the existing Cyprus-1 QUAI address rules. Fraud attribution in a future federation requires an operator-signed offer tied to the active publisher policy. [Existing payout-address validation](https://github.com/0xalank/x402-work/blob/main/src/merchant-work.ts)

---

## 3. Multi-ASN RPKI-Authorized Anycast (MOAS) Playbook & Honest Failover Bounds

Multi-ASN Anycast uses standard `RFC 6811` **Multi-Origin AS (MOAS)** RPKI ROAs (used in production by DNS Root Servers).

### 3.1 Lab Setup
1. **Prefix and RPKI control.** Obtain an ASN and test with authorized `/48` IPv6 and `/24` IPv4 prefixes. Confirm RPKI and IRR delegation with the prefix holder and validate transit acceptance, cost, and lead times with the providers involved. Run NLnet Labs `Krill` for programmatic ROA management.
2. **Multi-Origin Authorization:** Publish one RPKI ROA, one IRR `route:`/`route6:` object, and one signed LOA PDF per authorized operator ASN on the `/24` and `/48`.
3. **Bare-Metal `BIRD` + L7 Watchdog:** Operators run `BIRD` on BGP-capable bare-metal hosts (Vultr, Latitude.sh, xTom for starter PoPs; DataPacket, GSL, Equinix + IXPs for 10G–100G XDP scrubbing). A local watchdog **must probe local `x402-shield` L7 HTTPS health** (not just process liveness) and withdraw the BGP route immediately on L7 failure or link saturation.

### 3.2 Failover and Eviction Tests

Fly.io can host an L7 pilot on provider-operated Anycast. Control of BGP, upstream scrubbing capacity, and multi-operator failover are separate milestones. Anycast routing can concentrate traffic at one PoP, and XDP starts after packets reach the NIC. When an ingress link saturates, mitigation has to happen upstream. Measure throughput and recovery per PoP, uplink, and failure mode before publishing targets as service guarantees. [Fly.io networking](https://docs.fly.io/networking/services) · [Anycast operations](https://www.rfc-editor.org/rfc/rfc4786.html)

| Failure mode | Expected behavior to validate | What to measure | Mechanism |
| --- | --- | --- | --- |
| **PoP crash or clean BGP withdrawal** | New connections can race alternate addresses. In-flight TCP requests can fail during reconvergence, and the paid retry may reach a different PoP. | New-connection recovery, in-flight request loss, and browser and API payment recovery. | Disjoint Anycast pools, BGP withdrawal, and authoritative settlement or a fresh local offer. |
| **TLS connects but HTTP stalls or fails** | Happy Eyeballs can establish a connection to a site with broken HTTP. Recovery depends on L7 health detection and withdrawal or steering. | Time from HTTP failure to a successful request, including probe and routing delay. | Local L7 self-probes, BGP withdrawal, and external GeoDNS checks. |
| **Operator refuses to withdraw** | New DNS answers can omit the pool while existing connections and cached answers persist. Transit enforcement depends on RPKI and IRR propagation. | Origin-access cutoff separately from DNS drain and route withdrawal. | Revoke the issuer and origin tunnel access, then remove the pool from DNS and revoke ROA and IRR authorization. |

[Happy Eyeballs](https://www.rfc-editor.org/rfc/rfc8305.html) · [DNS serve-stale behavior](https://www.rfc-editor.org/rfc/rfc8767.html)

---

## 4. Browser and API Behavior

Browser visitors use the first-party interstitial without installing software. API and agent clients use standard x402 v2 headers. The optional browser extension and worker prototypes are outside the launch scope. A future extension can support top-level navigation or cooperating sites. Chrome MV3 exposes request observation to ordinary extensions, and Chrome Web Store policy covers extensions that provide mining functionality. [Chrome request API](https://developer.chrome.com/docs/extensions/reference/api/webRequest) · [Chrome store policy](https://developer.chrome.com/docs/webstore/troubleshooting#cryptocurrency-mining)

1. **Browser navigation.** Serve the bundled [WASM interstitial](../counterflare/embedded/interstitial.html) for eligible top-level HTML `GET` requests. Run `quai/scrypt-v1` in a bounded Web Worker, submit the proof with a same-origin request, and reload after receiving a host-only `Secure`, `HttpOnly`, `SameSite=Lax` session cookie. Scope the cookie to the eligible routes and make quota enforcement match the cookie's acceptance domain. Use IP prefixes and normalized JA4 as risk signals and test mobile network changes and HTTP/2 to HTTP/3 transitions.
2. **APIs and SPAs.** Return a machine-readable `402` on paid API routes, including when the client has a browser session that covers other routes. Cooperating code can call `x402Fetch()` explicitly. Mutating requests qualify for automatic retry only when Shield rejected them before forwarding or the app supplies effective idempotency, and the body must be replayable. Serve challenges and payment responses with `Cache-Control: private, no-store`. Keep asset, health, and certificate-validation exemptions explicit. [HTTP retry semantics](https://www.rfc-editor.org/rfc/rfc9110.html#section-9.2.2)
3. **Wire contract.** Use `x402Version: 2`, `scheme: "work"`, `asset: "hash"`, `extra.name: "x402-work"`, and `extra.version: "1"`. Derive `target = floor(2^256 / amount) - 1` locally. Send `PAYMENT-REQUIRED`, the exact `accepted` requirement with `payload.solution` in `PAYMENT-SIGNATURE`, and `PAYMENT-RESPONSE` on settlement. Treat `refreshAfter` as the client refresh deadline and `expiresAt` as the server's hard expiry. Obtain fresh work with an ordinary request under the same retry-safety rules. Record the tested proposal revision in the release alongside conformance vectors. [Open work-scheme proposal](https://github.com/dominant-strategies/x402/pull/3) · [Workspace work scheme](https://github.com/0xalank/x402-work/tree/main/packages/x402-work)

### 4.1 Solver and Verifier Performance Targets
Because PoW trial counts follow a geometric distribution (`mean = amount`, `p95 ≈ 3.0 × amount`, `p99 ≈ 4.6 × amount`):
- **Collision Bound:** Solvers randomize both 32-bit `extraNonce2` and initial 32-bit `nonce` (`2^64` search origin—reducing concurrent collision probability on a shared PoP job to `≈ N^2 / 2^65`, negligible rather than impossible).
- **Fixed browser offer:** `amount = baseAmount` for every challenge under the same route policy revision. Keep epoch checks for issued-offer validity and grace on retries. Surge state changes only pass-through and capacity admission.
- **Attempt & Wall-Clock Limits:** Default `maxHashes = 12 * amount` (`< 0.0007%` statistical miss rate on sufficient time), hard-aborted at `min(userMaxMs, job.refreshAfter, job.expiresAt)`.
- **Required Milestone 1 Hardware Benchmarks (Before Setting Default `baseAmount`):**
  - Measure WASM `quai/scrypt-v1` hashrate (`H/s`) and `p50` / `p95` / `p99` completion + job-expiry rates on (1) desktop laptop and (2) 4× CPU-throttled / mid-range mobile browser; choose `baseAmount` so **throttled mobile `p95 <= 1.5 s`** and **expiry rate `< 1%`** within `refreshAfter`.
  - Benchmark Go `x402-shield` `sync.Pool` Scrypt verification throughput (`verifies/sec/core`), memory allocations (`0 allocs/op` steady state), and `p99` verification latency under concurrent valid + invalid proof load.
  - Test unpaid load, already-valid paid load, and mixed traffic. Assert identical browser offer `amount`, correct adaptive gate activation and recovery, bounded verifier and origin load, and preserved reserved-lane capacity. Verify eligible anonymous clients can still obtain bounded queue tickets, renewals do not promote work grants, and paid routes cannot take the reserved or public share. Record legitimate completion, queue wait, quota drops, and credited rewards separately.

---

## 5. Phased Roadmap

Each milestone validates a hard assumption before adding the next layer of distributed complexity:

| Milestone | Duration | Scope | Exit Gate / Validation Metric |
| --- | --- | --- | --- |
| **Milestone 1: Installable Single-Operator Shield** | **3–4 weeks (estimate)** | Prebuilt Go/Caddy package and container, local demo, `quai/scrypt-v1` interstitial, observe and enforce modes, scoped cookies, atomic settlement, and separate settlement, share submission, and reward telemetry. | A site owner installs Shield and protects a real route. A browser clears the wall without an install, an API client pays with canonical x402, a duplicate proof is rejected, and unpaid protected requests stay off the origin in enforce mode. Measure mobile p95 and expiry, verifier p99 at the stated load, origin request reduction, upstream acceptance, and payouts. See [the first release acceptance flow](#61-self-hosted-package). |
| **Milestone 2: Hosted Onboarding and Additional Payments** | **Estimate after the pilot** | Managed L7 pilot, Vercel middleware adapter first, then GitHub Pages custom-hostname proxy. Qualify `x402Fetch()` packaging, machine-route SHA-256d offers, and `work` plus Quai `exact` offers. | A Vercel project enables a route without changing DNS. A public GitHub Pages site serves through a Shield hostname and records the public upstream boundary. Verify framework and runtime support, dual settlement, and per-profile cost and solve rates. |
| **Milestone 3: Blinded Origin Tunnel, Keyless TLS & Scoped Roaming Cookies** | **6–8 weeks** | `x402-tunnel` (publisher-runnable Rendezvous Relay + outbound origin daemon), Keyless TLS 1.3 over QUIC, signed `_x402` `ShieldConfig`, publisher-scoped proof-carrying roaming cookies (`pow_witness` + per-`iss` quotas). | `<5 s` origin revocation cutoff test; verified zero key leakage & proof-carrying cookie fraud-proof unit/integration suite. |
| **Milestone 4: Multi-ASN Bare-Metal Anycast Guild** | **10–12 weeks** *(incl. RIR/LOA lead times)* | `Krill` Delegated RPKI ROAs, `eBPF/XDP` L3/L4 scrubber, `BIRD` + L7 health-watchdog BGP withdrawal, multi-pool GeoDNS across 3–5 independent bare-metal ASNs. | Measured failover benchmarks across all 3 failure modes (connection drop, broken L7 HTTP, simulated hostile operator eviction). |
| **Milestone 5: Permissionless Quai Protocol & Watchtowers** | **14–20 weeks** *(incl. audits)* | Quai L1 `OperatorRegistry`, `ShieldConfigRegistry`, `@x402/quai` bandwidth payment channels, Watchtower attributable fraud-proof slashing, external security audits. | External audit sign-off; zero false-positive slashing under simulated regional ISP partitions. |

---

## 6. Install and Connect

These are proposed onboarding flows for the same Shield policy and payment protocol. The package, project adapters, and hosted service still need implementation and end-to-end validation.

### 6.1 Self-Hosted Package

Ship a prebuilt Caddy binary with Shield and the browser interstitial bundled, packaged for Linux and as a container. A local `x402-shield demo` should start a sample origin and show a challenge, a successful retry, and the decision log. Setup takes a public hostname and a reachable upstream URL, probes the origin, and tells the owner which DNS record to point at Shield. Caddy provisions HTTPS once domain validation can reach the proxy. Keep the private upstream behind the proxy, such as on loopback or a private container network. [Caddy automatic HTTPS](https://caddyserver.com/docs/automatic-https)

Start in observe mode. Show which routes would be allowed, rate-limited, challenged, or blocked, then enable enforcement on a test route. Verify a browser session unlock, a canonical API paid retry, proof reuse rejection, and browser-cookie scope. Verify that direct access to the private upstream is unavailable and that an unpaid protected request never reaches it. Provide a one-step return to observe mode. Local setup owns the session keys and replay state, and reports issuer, certificate, or origin failures explicitly.

### 6.2 Vercel

**Request path** `Visitor → Vercel Firewall → Shield routing middleware → Vercel app or static response`.

Add a small server-side adapter to an existing project's routing middleware and select routes such as `/docs/*` or `/api/*`. Use a supported runtime and compose with any existing framework middleware. Keep the project's current domain, TLS, and Vercel Firewall. The adapter applies policy before protected content is served, returns a first-party browser challenge or canonical API `402`, and continues the request only after authorization. Use an authenticated Shield backend for issuance and atomic settlement across middleware instances. Keep project credentials server-side. Verify runtime compatibility, route matching, cache behavior, and production, preview, and generated deployment hostnames for any gated content. Vercel recommends keeping its network in front and documents the traffic-visibility tradeoffs of an external reverse proxy. [Vercel routing middleware](https://vercel.com/docs/routing-middleware) · [Vercel reverse-proxy guidance](https://vercel.com/kb/guide/can-i-use-a-proxy-on-top-of-my-vercel-deployment)

### 6.3 GitHub Pages

**Request path** `Visitor → Shield custom hostname → public GitHub Pages origin`.

GitHub Pages publishes static files. For a public site, verify ownership of a subdomain such as `docs.example.com` and point its CNAME at hosted Shield. Configure the GitHub Pages HTTPS upstream separately, such as `https://owner.github.io/repository/` for a project site. Validate the upstream hostname and TLS, detect a redirect back to the Shield hostname before enabling proxying, and test home, deep-link, and asset paths. Shield enforces policy on the hostname it serves. The public `owner.github.io` URL and any other public copies remain directly readable. [GitHub Pages hosting](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages) · [GitHub Pages custom domains](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site)

For paid docs or private downloads, add a GitHub Actions publishing workflow that uploads the static build to private storage behind Shield. The protected build and its assets are served only after authorization. Before cutover, verify that the same build is unavailable on public Pages, public object URLs, and other public deployment hostnames. Already-public copies and public repository files remain outside this access boundary.
