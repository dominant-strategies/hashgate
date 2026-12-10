# Cloudflare Migration Parity, Decentralized DNS/CDN, IP Hiding & Quai On-Chain Design

Updated 2026-12-09 (rev 6 — flipped default admission policy to `policy: always` ["Everyone Pays": zero-wallet browser WASM `work` + `Qi`/`QUAI` fast-lane, with `adaptive` strictly opt-in], alongside Counterflare PDF & Shield review findings 1–6).  
Companion specification to [`DECENTRALIZED-CLOUDFLARE.md`](DECENTRALIZED-CLOUDFLARE.md) and [`COUNTERFLARE-IEEE-7-LAYER-SPEC.pdf`](COUNTERFLARE-IEEE-7-LAYER-SPEC.pdf).

---

## 1. Zero-Install Browser PoW: Webpage `quai/scrypt-v1` vs. RandomX & SHA-256d

### 1.1 First-Party `402` Interstitial Flow (Current Local Prototype)

Browsers render HTML and execute JavaScript on an `HTTP 402` response identically to an `HTTP 200` response. The local prototype in [`../x402-shield`](../x402-shield) and [`../x402-solver`](../x402-solver) implements a **first-party `402` interstitial** (distinct from an embedded `<form>` widget, which requires a separate widget + backend token-verification endpoint):

1. **Unpaid `GET` → `HTTP 402` HTML + `PAYMENT-REQUIRED` Header:** Eligible browser navigations receive [`interstitial.html`](../x402-solver/dist/interstitial.html) (~22.8 KB raw / ~8.3 KB gzipped) embedding the `x402Version: 2` offer JSON and the 3.1 KB [`solver.wasm`](../x402-solver/dist/solver.wasm) module. *(The current local Shield demo issues synthetic jobs and keeps replay state in memory; live StratumX issuance and durable replay state are launch work.)*
2. **Parallel Web Worker Solving:** Parallel Web Workers run `quai/scrypt-v1` (`2^64` randomized `(extraNonce2, startNonce)` starting space) and pause on `visibilitychange`.
3. **Same-Origin Paid Retry & Cookie:** On finding a valid nonce, the page retries via `fetch(location.href, { headers: { "PAYMENT-SIGNATURE": ... }, credentials: "same-origin" })`, receives an `HttpOnly; SameSite=Lax` session cookie, and reloads. Cooperating SPAs can call [`x402-fetch.mjs`](../x402-solver/dist/x402-fetch.mjs) (`x402Fetch()`) for replayable API subrequests.

### 1.2 Algorithm Tradeoffs for Browser Gates

| Property | `quai/scrypt-v1` (`N=1024, r=1, p=1`) | `monero/randomx-v1` | `quai/sha256d-v1` |
| --- | --- | --- | --- |
| **Client Memory & Cold Start** | **128 KiB RAM**, `<1 ms` WASM startup; mobile-tab safe. | **256 MiB cache** / **2 GiB dataset** Argon2d warm-up before hash #1; stalls or crashes mobile tabs. | `<1 KiB RAM`, `<1 ms` startup. |
| **Hardware Asymmetry** | Litecoin's Scrypt parameters have dedicated ASIC support. An L9's 16 GH/s nominal throughput is roughly 500,000–2,000,000× the illustrative 8–30 kH/s browser range. That is a hash-rate comparison. [Parameters](https://litecoin.com/learningcenter#proof-of-work) · [L9 specifications](https://support.bitmain.com/hc/en-us/articles/33850555425305-L9-Specifications) | The native implementation benefits from JIT and CPU features that are difficult to match in browser WASM. | Commodity SHA-256d ASICs make browser-scale difficulty unsuitable for pricing hardware clients. |
| **Server Verification Cost** |Target `<100 µs/verify` with pooled 128 KiB scratchpads (to be load-benchmarked). | ~15 ms/verify + 256 MiB RAM ([`merchant-work.ts`](https://github.com/0xalank/x402-work/blob/main/src/merchant-work.ts) caps at 16 in-flight); bogus-proof DoS risk. | `<1 µs/verify`. |
| **Upstream Payout Path** | Quai StratumX (`:3334`) to Cyprus-1 `0x00…` `payTo` *(only shares meeting upstream `sourceTarget` qualify)*. | External Monero pool sessions with IP caps and payout minimums. | Quai StratumX (`:3333`). |

---

## 2. How Do We Hide the Customer's Real Origin IP From Everyone?

Leaving an origin IP exposed allows attackers to bypass any edge DDoS/PoW gate and flood the origin directly. In an open operator network, **Edge PoP operators are untrusted third parties**, so giving them the origin IP would leak it immediately.

Protecting the origin IP requires closing **four distinct leak vectors**:

### 2.1 Never Publish the Origin IP & Close All Inbound Ports
1. **Zero Inbound Ports (`ufw` / Security Group Default-Deny):** Close **all** public inbound ports (`80`, `443`, SSH from `0.0.0.0/0`). Daily IPv4 scanners (Censys, Shodan) see a silent IP with no TLS certificates exposed.
2. **One-Time IP Rotation at Migration:** If the origin IP ever appeared in historical DNS before migration (indexed permanently by SecurityTrails/ViewDNS), rotate the origin VM's public IP once *after* closing inbound ports so historical records point to a dead IP.

### 2.2 Six Origin-Hiding Topologies (Including Five Zero-VPS Options)

The origin daemon (`x402-origin`) dials **outbound-only** encrypted WireGuard/QUIC connections (using user-space WireGuard/QUIC so no root kernel modules or inbound firewall holes are required):

| Option | User Ops | Added Latency | De-Anonymization / Collusion Boundary | Best Fit |
| --- | --- | --- | --- | --- |
| **A. Publisher-Owned `$4` Relay VPS** | 1 disposable VPS | **+5–15 ms** (1 hop) | **None externally**—Edge PoPs see only your Relay IP; Relay drops all packets not signed by authorized PoPs. | Dynamic apps wanting 1-hop speed and zero third-party relay trust. |
| **B. 2-Hop Staked Operator Circuit (`Pinned Guard 1 → Hop 2`)** | **Zero VPS** | **+15–35 ms** (2 hops) | Guard 1 sees origin IP (`34.201.88.12`) without knowing the domain; Hop 2 & PoPs know the domain without seeing `34.201.88.12`. Safe unless Guard 1 and Hop 2 collude. **Must pin Guard 1 for months** (rapid Guard rotation eventually samples an attacker-controlled Sybil pair). | Zero-config dynamic servers and home/NAT origins. |
| **C. Hybrid "BYO WireGuard VPN" Guard + Staked Hop 2** | **Zero VPS** (paste 5-line Mullvad/IVPN `wg.conf`) | **+15–30 ms** (2 hops) | `x402-origin` dials out in user-space through an external privacy-audited commercial WireGuard exit (Hop 1) to a staked Rendezvous Relay (Hop 2). **Defeats intra-protocol Sybil collusion** because Hop 1 and Hop 2 belong to completely separate economic worlds. | High-privacy dynamic origins that don't want to manage a VPS or trust crypto-operator Sybil resistance alone. |
| **D. Multi-Tenant Cloud / Serverless VPC Bridge** | **Zero VPS** (stateless Cloud Run / Fly / ALB bridge) | **+5–15 ms** (1 hop) | Edge PoPs hit a stateless 50-line verifier on a shared cloud ingress IP (shared by 100k+ tenants on AWS/GCP/Fly) connected privately into your VPC. Only your existing cloud host knows your backend. | Teams already running backends on AWS, GCP, or Fly.io. |
| **E. Single-Hop Hardware-Attested TEE Relay (`SEV-SNP` / `TDX`)** | **Zero VPS** | **+5–15 ms** (1 hop) | Enclave RAM is hardware-encrypted and attested before `x402-origin` connects—**however, the bare-metal host still controls the physical NIC** and can correlate packet timing/bandwidth spikes if tenant traffic volume is distinctive. | Low-latency 1-hop protection against casual operator memory snooping *(insufficient alone against host-NIC traffic analysis)*. |
| **F. Originless Signed Static Push (Ephemeral CI → Cache/Bucket)** | **Zero 24/7 Origin Server** | **0 ms** (served from PoP cache) | **No live origin IP exists.** Ephemeral GitHub Actions / laptop CI signs the asset manifest (`X-Origin-Sig` + `SRI`), pushes to private object storage or directly to Edge PoP caches, and terminates. | Docs, marketing sites, blogs, downloads, and static SPA frontends. |

### 2.3 Control-Plane & Application Egress Hygiene (Preventing Self-Doxxing)
Even behind a perfect tunnel, an origin will leak its own IP if it makes direct unproxied outbound connections tied to its domain:
1. **Tunnel All Gossip & Chain Broadcasts:** `x402-origin` **must** route all `PurgeEvent` gossip, zone/config bundle uploads, and Quai `ZoneAndShieldRegistry` transactions **through its outbound Relay tunnel**—never directly from the origin's raw NIC, which would let P2P peers correlate domain updates to the origin IP.
2. **Application Egress Isolation:** Never send direct SMTP mail from the origin host (which leaks the host IP in `Received:` headers; use separate mail relays/APIs), and route any user-triggered outbound URL fetches (webhooks, OpenGraph previews, avatar imports / SSRF vectors) through an isolated egress proxy IP.

---

## 3. Breaking the Nameserver Dependency & Staged DNS Migration

### 3.1 Breaking Both Nameserver Dependencies
1. **No Mandatory Nameserver Switch (`CNAME` / `A` Direct Mode):** Publishers do **not** have to move their authoritative DNS to use `x402-shield`. They can keep Route53, Porkbun, Namecheap, or BIND and point a subdomain `CNAME` (or apex `A`/`AAAA` records) at authorized Edge Anycast Pool IPs.
2. **Zero Single-Company `ns1.company.com` Chokepoint (When Delegating Full DNS):**
   - Publishers who *do* want to close their Cloudflare DNS account set **in-bailiwick glue records under their own domain** (`ns1..ns4.customer.com`)—or delegate across 4–6 independent operator domains (`ns1.op-a.net`, `ns1.op-b.org`, etc.)—pointing to **disjoint Anycast `/24` pools on separate ASNs**. There is zero runtime dependency on `qu.ai` or any single operator's parent domain.
   - *(Root Boundary:* Traditional `.com`/`.org`/`.ai` domains still depend on ICANN/TLD registries and the customer's domain registrar for top-level `NS` and `DS` delegation. `DNSSEC` authenticates signed records so rogue operators cannot forge `A` or `MX` answers, while availability and failover speed still depend on surviving operators and recursive resolver retry behavior.)

### 3.2 Separate Procedures: Reversible Hostname Trial vs. Full `NS`/`DS` Cutover

| Procedure | Scope & What Imports Cleanly | Step-by-Step Transition & Rollback |
| --- | --- | --- |
| **A. Reversible Hostname Trial (`CNAME` / Single Subdomain)** | Single route/subdomain (`docs.example.com` or `api.example.com`). Zero impact on apex DNS or `MX` mail. | 1. Configure upstream + route policy in `observe` mode.<br>2. Provision TLS (`HTTP-01` or delegated `_acme-challenge` CNAME).<br>3. Lower existing record TTL to 60s, point `CNAME` to Shield hostname, verify traffic, then enable `enforce`.<br>4. **Rollback:** Revert `CNAME` at existing DNS host (drains as old TTL expires). |
| **B. Full Authoritative `NS` + `DNSSEC` Cutover** | Imports standard DNS records from BIND export or Cloudflare DNS API. *(Note: Cloudflare Redirect Rules, Page Rules, and WAF rules are separate products—they are **not** in a BIND file and must be imported via Cloudflare Rulesets API or recreated explicitly in `ShieldConfig`.)* | 1. Audit child delegations, `MX`/SPF/DKIM mail records, and active registrar `DNSSEC DS` records.<br>2. **If `DNSSEC` is active on Cloudflare:** Perform an `RFC 6781` / `RFC 8901` pre-publish key rollover (or remove old `DS` and wait for parent `DS` TTL expiry *before* switching `NS`) so resolvers never `SERVFAIL`.<br>3. Pre-load signed zone snapshots across all target `NS` pools and verify identical SOA/record answers via direct `dig @pool_ip`.<br>4. Update `NS` (and new `DS` once old caches expire); keep previous DNS provider answering during the old parent `NS` TTL window (24–48h) for clean rollback. |

### 3.3 Standard Multi-Provider DNSSEC (`RFC 8901`) & Snapshot Distribution (`RFC 9103`)
- Rather than inventing a bespoke DNS sync wire format, zone distribution follows **`RFC 8901` Model 1 (Single-Signer, Multi-Provider Offline DNSSEC)** paired with **`RFC 9103` (`XoT` — DNS Zone Transfer over TLS)** and content-addressed snapshot fallback, allowing Edge Operators to run battle-tested authoritative daemons (**`NSD`**, **`Knot DNS`**, or **`CoreDNS`**) on Port 53 with zero custom packet-signing code.
- Because `x402-origin` holds the `DNSSEC` Zone-Signing Key (`ZSK`) offline from Port-53 operators, operators cannot dynamically invent unsigned regional answers. Instead, `x402-origin` pre-signs **explicit regional `RRset` variants** (e.g., `pool_set_na`, `pool_set_eu`, `pool_set_apac`, plus a `global_fallback` multi-pool `RRset`), each with a valid `RRSIG` (e.g., 7-day signature validity, refreshed every 24 hours).
- Each PoP serves the pre-signed regional `RRset` matching the query's GeoIP/subnet (or `global_fallback` if its regional pool is degraded). If `x402-origin` goes temporarily offline, PoPs continue serving the valid pre-signed `global_fallback` snapshot until `RRSIG` expiration.

### 3.4 Zero-Master-Server Discovery: How Browsers & PoPs Know Who to Talk To

#### A. How an Ordinary Browser Finds a PoP (Zero Extension, Zero Master Lookup Server)
Browsers use standard **TLD Glue Records** and **BGP Anycast** with no awareness of Quai or a server list:

```text
1. Browser asks ISP resolver (1.1.1.1 / Comcast / mobile carrier) for "yoursite.com"
        │
        ▼
2. TLD Root Registry (e.g., Verisign .com) returns registrar glue IPs:
     • ns1.yoursite.com = 198.51.100.53  (Anycast Pool A — 5 independent staked ASNs)
     • ns2.yoursite.com = 203.0.113.53  (Anycast Pool B — 5 different staked ASNs)
        │
        ▼
3. Internet BGP Routers (no central load balancer!)
   Route 198.51.100.53 to whichever staked operator's PoP is fewest network hops away
   (e.g., Frankfurt for Germany, Tokyo for Japan).
        │
        ▼
4. Nearest Port-53 DNS PoP answers from RAM (<1 ms) with DNSSEC-signed Web Anycast IPs:
     • A: 198.51.100.80 (Pool A)   • A: 203.0.113.80 (Pool B)
        │
        ▼
5. Browser opens HTTPS directly to 198.51.100.80 (BGP-routed to nearest HTTP PoP);
   if Pool A is unreachable, browser Happy Eyeballs (RFC 8305) races 203.0.113.80 in ~250 ms.
```

#### B. How Origins & PoPs Discover the Server Roster Without a Central API
- **On-Chain Roster (`OperatorRegistry`):** Staked operators publish their `secp256k1` signing key, RPKI-authorized Anycast `/24` + `/48` pool membership, geographic region, and `libp2p`/QUIC endpoint (`IP:port`) directly in `OperatorRegistry` on Quai.
- **Direct Peer-to-Peer Mesh:** `x402-origin` and newly booted PoPs read the active staked roster from a local Quai node (or multiple independent RPCs) and dial peers directly over encrypted QUIC to join the GossipSub mesh for config/DNS snapshot sync and cache purges—with no `api.company.com` coordinator server in the middle.
- **Real-World Internet Anchors:** (1) Traditional `.com`/`.org`/`.ai` domains still rely on ICANN/TLD registries for top-level `NS`/`DS` delegation; (2) each Anycast `/24` block has an RIR allocation holder signing its `RFC 6811` RPKI ROAs, which is why domains pair **2–3 disjoint Anycast `/24` pools controlled by independent operator guilds**.

---

## 4. Decentralized Edge HTTP Cache: Authorization, Attributable Integrity & IPFS Comparison

### 4.1 Strict Cache Authorization & Shared-Cache Exclusion Rules (`RFC 9111`)

Serving cached content without running `x402` authorization on protected routes would let unpaid scrapers read gated content from the cache. `x402-shield` enforces strict ordering:

1. **Public Unprotected Routes Only (`policy: bypass`):** Only routes explicitly marked `bypass` in `ShieldConfig` *and* carrying explicit public cacheability (`Cache-Control: public` / `s-maxage`) are served directly from cache ahead of the `x402` gate.
2. **Protected Routes (`policy: adaptive` or `always`):** `x402-shield` **must** validate the session cookie or settle `PAYMENT-SIGNATURE` **before** serving any fresh, stale (`stale-while-revalidate` / `stale-if-error`), or partial (`206 Range`) cache hit.
3. **Never Stored in Shared Cache:** Responses with status `402`, `PAYMENT-REQUIRED` or `PAYMENT-RESPONSE` headers, `Set-Cookie`, `Cache-Control: private` or `no-store`, or `Authorization`-dependent bodies (unless explicitly opted in with `public`) are strictly excluded from shared PoP caches.

### 4.2 Closing the Terminating-Edge Integrity Gap & Attributable Cache Slashing

1. **Where `SRI` Helps—and Where It Does Not:**
   - Browser Subresource Integrity (`<script integrity="sha256-...">`) prevents **untrusted secondary bandwidth/CDN nodes** (e.g. serving `cdn.example.com/app.js`) from tampering with static JS/CSS *when the top-level HTML arrived intact*.
   - **Trust Boundary:** In Mode A (Keyless TLS), the TLS-terminating Edge PoP serves the top-level HTML itself and could strip or rewrite `SRI` attributes in transit. Protecting top-level HTML from a malicious terminating PoP requires Watchtower auditing + slashing (below), Mode B (`SEV-SNP` TEE), or Mode C (L4 TLS Passthrough).
2. **Certified Merkle Asset Trees & Canonical Operator Receipts (`X-Edge-Receipt`):**
   - Inspired by Internet Computer (`ICP`) certified HTTP responses, each deploy (`cacheGeneration`) commits **one origin-signed (`secp256k1`) `ManifestRootAttestation`**: `(domainHash, policyVersion, cacheGeneration, merkleRoot, activatedAt, maxStaleLeaseSeconds, prevGenValidUntil)` over a binary Merkle tree of depth `d <= 20` (`<= 1,048,576` representations; witness size `32 * d <= 640 bytes`, ~256–384 bytes for typical 256–4,096-asset sites).
   - **Exact Response Canonicalization:** Each Merkle leaf is keyed by `lookupKey = keccak256(method || "\0" || rawPath || "\0" || canonicalRawQuery || "\0" || contentEncoding || "\0" || rangeSpec)` and commits to `valueHash = keccak256(statusCode || "\0" || securityHeadersHash || "\0" || representationSha256)`:
     - `canonicalRawQuery` binds exact raw query bytes (distinguishing `/items?page=1` from `/items?page=2`);
     - `contentEncoding` (`br` | `gzip` | `identity`) and `representationSha256` bind the exact encoded wire bytes delivered;
     - `securityHeadersHash` digests canonicalized lowercase ordered values of `content-type`, `content-encoding`, `cache-control`, `content-security-policy`, `strict-transport-security`, `x-content-type-options`, `x-frame-options`, and `location`;
     - `206 Partial Content` responses are excluded from single-object manifest receipts (`rangeSpec = "full"` only) unless verified against fixed-chunk sub-tree leaves (`rangeSpec = "bytes=start-end/total"`).
   - **Attributable Receipt & Applicable Generation Proof:** PoPs attach `X-Edge-Receipt`, an operator `secp256k1` signature over `(domainHash, lookupKey, statusCode, securityHeadersHash, representationSha256, policyVersion, cacheGeneration, recentQuaiBlockHash, timestamp)` (echoing `X-Watchtower-Challenge: <recentQuaiBlockHash>` when present so an operator cannot backdate `timestamp`). A Watchtower submits `(ManifestRootAttestation_sig, X_Edge_Receipt_sig, merkleWitness)` to prove either:
     1. **Manifest Contradiction:** The receipt claims `cacheGeneration = G` for `lookupKey`, and `G`'s signed Merkle tree maps `lookupKey` to a different `valueHash` (or proves sorted-leaf non-membership); or
     2. **Expired Generation Past Lease:** The receipt claims `cacheGeneration < G_new` while anchoring a `recentQuaiBlockHash` whose on-chain block timestamp exceeds `G_new.prevGenValidUntil` (`G_new.activatedAt + maxStaleLeaseSeconds`).
   - *(Gas & Size Note: Proof size is bounded to `<= 1.1 KB` for `d <= 20`; target verification cost `<150k–200k gas` via `ecrecover` + `keccak256` is an **unverified design target** to be benchmarked on Go-Quai EVM before deploying slashing.)*
3. **Measured Gossip Purge & Missed-Purge Fallback:**
   - GossipSub `PurgeEvent` propagation (`<500 ms` target) is an operational measurement, not a hard consensus guarantee.
   - Every origin-signed cache entry carries a bounded **`maxStaleLease`** (e.g., 5–15 minutes, independent of long `max-age`). A partitioned PoP that misses a gossip `PurgeEvent` must revalidate `cacheGeneration` before renewing a lease, bounding worst-case stale delivery and forcing fail-closed revalidation if isolated.

### 4.3 Why an Edge HTTP CDN ≠ IPFS

| Dimension | IPFS | Edge HTTP CDN (`x402-shield` + `Souin`) |
| --- | --- | --- |
| **Cold Lookup Path** | Multi-hop Kademlia DHT + Bitswap (often 500–4,000+ ms cold). | 1-hop BGP Anycast HTTPS into PoP RAM/NVMe (target: 10–30 ms regional RTT). |
| **Live App & API Support** | Immutable static CIDs only; cannot proxy `POST`, WebSockets, or dynamic backends. | Full HTTP/2 & HTTP/3 reverse proxy with `RFC 9111` TTLs, revalidation, and live origin tunneling. |
| **Invalidation** | Edits change CID (`bafy…`); no global purge guarantee. | Stable URLs + gossip `PurgeEvent` + bounded `maxStaleLease`. |
| **Role in Our Stack** | Content-addressed blobs used **only in background** to distribute ~5–50 KB signed config/DNS snapshots between PoPs. | Serves all visitor and API HTTP traffic. |

---

## 5. Quai On-Chain Architecture: Authority, EVM Precompile Feasibility & Payment Separation

**Golden Rule (Zero Chain Calls on Live Traffic):** Live Port-53 DNS queries and Port-443 HTTP requests **never** wait on blockchain RPCs. Every DNS answer, cache hit, cookie check, and `402` Scrypt verification executes out of local PoP RAM in microseconds. *(In Stage 1 self-hosted deployments, no smart contracts are needed—only Quai mining templates. Smart contracts enter in Stages 3–4 to replace Cloudflare's central corporate control plane, trust team, and billing database across independent third-party PoP operators.)*

### 5.0 Four Background Chain Loops vs. PoP RAM Data Plane

| Plane | Background Quai L1 Interaction | Live Traffic Execution (PoP RAM) | Why the Chain Is Required |
| --- | --- | --- | --- |
| **1. Config & DNS Truth**<br>`ZoneAndShieldRegistry` | Publisher commits 32-byte hashes + monotonic `policyVersion`: `(dnsZoneHash, shieldConfigHash, assetMerkleRoot, authorizedOperators[])`. | PoP pulls ~10–50 KB signed bundle over P2P/`XoT`, verifies hash + `DNSSEC`/`secp256k1` sig, and serves Port 53 & Port 443 from RAM. | P2P gossip alone cannot prove which version is latest or whether an operator was just revoked; chain provides one canonical version with no master server SPOF. |
| **2. `402` Work Templates**<br>Quai Node / StratumX | PoP subscribes to live Quai block headers every few seconds and submits qualifying `mining.submit` workshares asynchronously. | PoP stamps each domain's `payTo` into coinbase templates in RAM (`0 ms` I/O on `402`) and verifies `Scrypt` locally (~60 µs). | Can credit native mining rewards to the configured recipient when the upstream payout rules are met. |
| **3. Slashing & Honesty**<br>`OperatorRegistry` | Operators stake `QUAI` bound to a `secp256k1` key (`iss`); deterministic signed violations trigger `slash(...)` (`ecrecover` in `<100k gas`). | `DNSSEC` authenticates Port 53; on Port 443, PoPs sign `402` offers, roaming cookies, and `X-Edge-Receipt` cache headers. | `DNSSEC` does not protect HTTP—staked keys + slashing stop rogue PoPs from swapping `402` `payTo` addresses, forging free botnet cookies, or serving tampered cached JS. |
| **4. Bandwidth & DNS Settlement**<br>`BandwidthEscrow` | Publisher deposits `QUAI`; operators batch-claim cumulative off-chain vouchers hourly/daily. | `x402-origin` (cross-checked by Watchtower probes) signs cumulative `secp256k1` vouchers off-chain (0 gas per request). | Compensates bare-metal operators for 10G–100G CDN & DNS delivery to walletless human visitors whose sub-second browser PoW yields tiny raw hash value. |

### 5.1 `ZoneAndShieldRegistry.sol`: Domain Authority, Reorgs & Offline Behavior
1. **Preventing On-Chain Domain Squatting (DNS-Anchored Authority):** Anyone cannot simply claim `example.com` in a smart contract. PoPs recognize an on-chain `DomainRecord` for `example.com` **only** when `example.com`'s live DNS (authenticated via `DNSSEC` where enabled) publishes `_x402-owner.example.com TXT "quai:9:<ownerAddress>"`.
2. **Key Rotation & Recovery:** `DomainRecord` separates a cold `ownerAddress` (which can rotate keys) from the hot `secp256k1` `originVerifyAddress` used by `x402-origin` for config/cache signing. Even if both keys are lost, updating the `_x402-owner` DNS TXT record at the domain's DNS host recovers authority to a new `ownerAddress`.
3. **Reorg Safety & Monotonic Versions:** Every config bundle carries a strictly increasing `policyVersion` and `expiresAt`. Routine on-chain updates activate after `K` Quai block confirmations; urgent `observe`/revocation updates signed directly by `originVerifyAddress` with `policyVersion > activeVersion` apply immediately over gossip.
4. **Bundle Retrieval & Degraded Offline Behavior:** PoPs fetch bundles by `shieldConfigHash` from P2P gossip or fallback HTTPS mirror URLs listed in `DomainRecord` (via the publisher's Relay). If a PoP loses Quai RPC connectivity or `x402-origin` goes offline, the PoP continues serving the **last-known-good verified bundle** strictly until `min(bundle.expiresAt, RRSIG.expiration, maxOfflineGrace)`, after which protected routes fail closed (`503` / BGP withdrawal) rather than serving unverified state.

### 5.2 Contract-Feasible Slashing (`secp256k1` `ecrecover` + `SHA-256` / `Keccak-256`)
- **Go-Quai EVM Precompile Reality:** Go-Quai's EVM provides standard `ecrecover` (`secp256k1`) and `sha256` precompiles—it does **not** expose `Ed25519` or `Scrypt(1024,1,1)` EVM precompiles. Executing `Ed25519` or 128 KiB `Scrypt` inside Solidity would exceed practical gas budgets.
- **Key & Proof Design Aligned to EVM Precompiles:**
  1. **Use `secp256k1` (`ecrecover`, ~3,000 gas) for all slashable operator and publisher signatures** (operator `iss` keys, signed `402` offers, `X-Edge-Receipt`, and `ShieldConfig` roots).
  2. **v1 On-Chain Slashing Scope (Single Gas-Bounded Offense, `<100k gas`):** Launch `OperatorRegistry.slashOfferViolation(...)` verifying one clean, deterministic fraud proof: an operator-signed (`secp256k1`) `402` offer `(domainHash, policyVersion, routeHash, payTo, amount, profile)` that contradicts the publisher's committed `ShieldConfig` Merkle leaf (`keccak256` + `ecrecover` only).
  3. **Duplicate-Grant Cookie Slashing (Excluding Lawful Renewals):** Settling one proof mints one immutable admission-grant ID `gid` with hard ceiling `gexp <= settledAt + maxPolicyGrantTTL` and renewal counter `seq`. `slashDuplicateGrant` penalizes two operator-signed cookies referencing the same `powFingerprintHash` **only when `gid_1 ≠ gid_2`, `aud_1 ≠ aud_2`, or `exp > settledAt + maxPolicyGrantTTL`** (two `ecrecover` calls, target `<120k gas` to be measured on Go-Quai EVM)—never penalizing lawful sliding `seq` renewals of the same `gid`. Actual `Scrypt` `pow_witness` hashing remains off-chain in receiving PoPs and `x402-origin`.

### 5.3 Economic Model: "Everyone Pays" (`policy: always`) — Browser WASM `work` + `Qi`/`QUAI` Fast-Lane & `BandwidthEscrow`

#### A. Why "Everyone Pays" Is the Default—and Why Sub-Second Browser PoW Pairs With `Qi`/`QUAI` & `BandwidthEscrow`
On protected routes, **`policy: always`** requires a valid grant or payment regardless of residential IP or browser-like TLS fingerprint. Browser `work` adds a computational cost to admission. ASIC-backed clients can still solve it within the browser price ceiling, so request rate, concurrency, and egress limits apply independently of proof or payment. See [Admission Policy and Abuse Limits](DECENTRALIZED-CLOUDFLARE.md#24-admission-policy-and-abuse-limits).

- **Path 1 — Walletless Human Browsers (`work` in WASM, Default):** Every visitor without a wallet solves **~4,096–16,384 Scrypt hashes** (~150–400 ms target, `0%` CPU after unlock) on session entry (or per protected route), receiving a scoped `x402_access` grant and fetching **20–40 page/asset files (~3–5 MB)**. *(Opt-in `policy: adaptive` pass-through exists only for publishers who explicitly configure it.)*
- **Why walletless browser PoW still pairs with `Qi`/`QUAI` fast-lanes or `BandwidthEscrow` for heavy CDN bytes:**
  - At an average of 16,384 hashes per solve, 100 million successful browser challenges represent about 1.64 trillion hashes, or about 102 seconds of raw throughput on a rated 16 GH/s ASIC. The same traffic at 5 MB per visit uses 500 TB of egress. Size transit for the bytes delivered and measure the credited payout independently. [L9 specifications](https://support.bitmain.com/hc/en-us/articles/33850555425305-L9-Specifications)
- **Path 2 — Human `Qi` / `QUAI` Wallet or Voucher Fast-Lane (`Pelagus` / Pre-Funded Pass):** Visitors with a Quai wallet skip hashing (`0` hashes, instant unlock) by paying **`$0.001–$0.05` in `Qi` / `QUAI`**. Because `5 MB` of CDN bandwidth at `$6/TB` costs only **`$0.00003`**, a single **`$0.001` human fast-lane payment covers that visitor's CDN bandwidth `33×` over**, leaving ~97% net revenue for the publisher and unlocking ad-free articles, downloads, and premium routes with zero accounts.
- **Path 3 — AI Crawlers and API Clients:** Publishers can offer metered API access with a fixed monetary charge in `QUAI` or `Qi`. Separate routes can accept hardware-priced `work` as a compute toll. Track any credited native payout separately from API revenue and enforce the same capacity budgets on paying clients.

#### B. Two-Tier Publisher Plans (Pairing Universal `x402` Admission With `BandwidthEscrow`)

| Publisher Plan | Authorized `402` `payTo` Recipient | How PoP Operators Are Paid | Target Workload |
| --- | --- | --- | --- |
| **Option A: "Work-Funded" Free Tier**<br>*(Bounded monthly bandwidth cap)* | **Serving PoP Operator** (`ShieldConfig` authorizes `payTo = operatorWallet` on `402` offers) | Operators keep **100% of `x402` workshares & fast-lane fees** paid by visitors, AI crawlers, and bots hitting the domain. | Indie blogs, docs, and open-source sites with light human bandwidth and steady crawler/API traffic. |
| **Option B: Guaranteed CDN Tier**<br>(`BandwidthEscrow`) | **100% Publisher** (`payTo = publisherWallet` — site keeps all human fast-lane, crawler & API revenue) | Publisher pays **~$5–$7/TB** (+ ~$0.25/1M reqs) in `QUAI` via `BandwidthEscrow` (~90% to serving operators, ~5% Watchtowers, ~5% protocol). | High-traffic SaaS, media/asset sites, and apps pushing 10–1,000+ TB/mo across global Anycast PoPs. |

#### Payment Path Technical Separation (`QUAI` EVM Escrow, Billable Attestation & Counterflare `channel` Proposal)
1. **v1 `BandwidthEscrow.sol` — Billable Scope, Cache/DNS Attestation & `QUAI` Denominations:**
   - Native `Qi` lives on Quai's **UTXO ledger** rather than EVM `msg.value`, so `BandwidthEscrow.sol` v1 settles in **`QUAI` on Cyprus-1 EVM** under a publisher-deposited hard cap `M_max` (denominated directly in `QUAI` wei inside signed `ShieldConfig.billingTerms`: `quaiPerTunnelGB`, `quaiPerCacheGB`, `quaiPerMillionReqs`, and `quaiDnsEpochRetainer`, updated periodically by `x402-origin` so the contract requires no on-chain price oracle; cumulative claims across all operators satisfy `sum_i U_i <= M_max`).
   - **Billable vs. Non-Billable Traffic:** Dropped L2–L4 XDP packets, unpaid `HTTP 402` challenge responses, invalid `PAYMENT-SIGNATURE` retries, and Watchtower probes are **non-billable**. Because `x402-origin` tunnel counters only directly observe uncached dynamic misses, the three billable classes are attested separately:
     1. *Dynamic origin-tunnel bytes & requests:* Directly metered by `x402-origin`.
     2. *Edge-cached HTTP hits (`Souin`):* Attested by combining PoP-signed epoch summaries with sampled client session telemetry (`X-Edge-Receipt` digests echoed during sliding cookie renewal / origin calls) and **capped per active admission grant at the Anycast pool's median cache-bytes-per-grant ratio** (preventing unilateral PoP byte inflation).
     3. *Port-53 authoritative DNS:* Paid via a **capped per-epoch `QUAI` DNS retainer split across healthy authorized `NS` operators by Watchtower Anycast probe uptime/latency share** (never per raw self-reported UDP query, which an operator could wash-farm for free).
   - **Voucher Replay & Dispute Closure:** `x402-origin` signs cumulative, monotonically-nonced vouchers `(escrowId, operatorAddr, epoch, cumulativeQuaiWei, M_max, nonce)`; `BandwidthEscrow.sol` pays `min(M_max - totalClaimed, cumulativeQuaiWei - opClaimed)` after a dispute challenge window.
2. **Separating Synchronous Fast-Lane Unlocks From L1 `@x402/quai` `exact` Inclusion:**
   - In [`quai-exact.ts`](https://github.com/0xalank/x402-work/blob/main/src/quai-exact.ts), raw L1 `QUAI` and `Qi` `exact` settlement **waits for on-chain block inclusion (up to ~120–150 seconds)** to guarantee finality and prevent double-spends. It is **not** a chain-free `<10 ms` synchronous HTTP unlock.
   - **Three Distinct Crypto Modes & `0-RTT` Replay Rules:**
     - **L1 `@x402/quai` `exact` (`QUAI` or `Qi`):** Used for higher-value asynchronous API jobs or **one-time session/credit funding** (wait once for inclusion to mint a multi-hour session or prepaid balance). *Privacy note:* While `Qi` omits `payer` from the `x402` HTTP receipt and uses fixed UTXO denominations + fresh addresses, its inputs and outputs remain visible on the public UTXO ledger.
     - **Batched API micropayments (`channel` — Milestone 2+, Counterflare proposal):** API callers pre-fund a native `QUAI` channel and sign cumulative vouchers `(channelId, authorizedPopId, cumulativeQuaiWei, expiry, nonce)` for paid requests. Accepting a voucher for a new request requires **(a) confirmed on-chain deposit (`K` confirmations) with withdrawal lock `unlockAt > expiry + settlementBuffer`, (b) one single authoritative channel-home PoP (`authorizedPopId`) holding the channel's live balance state, and (c) atomic monotonic debit (`cumulativeQuaiWei - reservedQuaiWei >= requestPriceQuai` and `cumulativeQuaiWei <= confirmedDepositQuai`)**. Upstream x402 describes this use case in its `batch-settlement` scheme; its EVM binding uses ERC-20 funding, so native `QUAI` requires a Quai-specific binding and compatibility check. [x402 `batch-settlement` use cases](https://github.com/x402-foundation/x402/blob/main/specs/schemes/batch-settlement/scheme_batch_settlement.md#use-cases) · [Upstream EVM binding](https://github.com/x402-foundation/x402/blob/main/specs/schemes/batch-settlement/scheme_batch_settlement_evm.md#channel-creation-and-deposits)
     - **Single-response streaming (proposed transport profile):** The caller authorizes an initial token, time, or byte budget. The service pauses at that ceiling until it accepts a signed top-up, then charges for measured usage within the authorized budget. [Counterflare spec, §II-B](COUNTERFLARE-IEEE-7-LAYER-SPEC.pdf) · [Upstream `metered-session` proposal](https://github.com/x402-foundation/x402/issues/2273)
     - **TLS 1.3 `0-RTT` Prohibition (`RFC 8470`):** Any request carrying `PAYMENT-SIGNATURE` (`work`, `exact`, or `channel`) or mutating state **must reject TLS 1.3 `0-RTT` early data with `HTTP 425 Too Early`**. ("0 origin-tunnel RTT" refers strictly to 1-RTT client-to-PoP TLS PSK resumption skipping the cold Keyless origin RPC, never `0-RTT` HTTP early data on payment consumption.)

---

## 6. Open-Source Licensing & Grounded Comparison With Cloudflare

### 6.1 100% Open-Source Stack
- **`Apache-2.0`** across `x402-solver`, `x402-shield`, `x402-tunnel`, `x402-protocol`, and client SDKs: unlike proprietary bot detection (which relies on obfuscated browser-fingerprinting scripts that break if open-sourced), `Scrypt` PoW and `secp256k1` / `DNSSEC` signatures remain secure with 100% public source code, and auditable code is mandatory for operators staking `QUAI` and publishers running `x402-origin`.
- **`Dual BSD/GPL`** on kernel-space `eBPF/XDP` C programs in `x402-edge-net/xdp/` (required for Linux kernel BPF helper compatibility).

### 6.2 Accurate Product Comparison Matrix (Design Targets vs. Cloudflare)

*(Note on current status and Cloudflare capabilities: Cloudflare already offers partial `CNAME` DNS setups on Business/Enterprise plans and Keyless SSL on Enterprise plans. Our differentiation is **open-source software, multi-operator decentralization without Enterprise lock-in, 2-hop origin IP hiding from edge operators, and native `x402` PoW/`QUAI` economics**. In our current workspace, the `402` WASM interstitial and single-node Shield gate run locally with synthetic templates; items marked **[Target]** below are planned engineering milestones whose latency and reward numbers are validation targets.)*

| Capability | Cloudflare Approach | x402 Work Shield Architecture & Targets |
| --- | --- | --- |
| **CDN** | Single-vendor PoP cache *(SSD, bandwidth)* | **[Target]** `Souin` (`RFC 9111` Go/Caddy cache) with strict gate-before-cache auth on protected routes, operator-signed `X-Edge-Receipt` (`secp256k1`), `SRI` on secondary asset caches, and bounded-lease GossipSub purge (`<500 ms` target). |
| **DNS** | `ns.cloudflare.com` (or Business/Enterprise partial `CNAME`) *(CPU, RAM)* | **[Target]** Optional `CNAME`/`A` no-NS-switch mode, or multi-operator `NS` / in-bailiwick glue (`ns1..ns4.customer.com`) serving pre-signed regional `DNSSEC` snapshots from RAM (`miekg/dns`). |
| **DDoS Protection** | Single-ASN (`AS13335`) BGP Anycast + proprietary scrubbing *(Bandwidth, CPU, NIC)* | **[Target]** Multi-ASN RPKI Anycast (`BIRD`) + NIC-level `eBPF/XDP` UDP/SYN filtering + RAM-cached `402` L7 gate *(subject to per-PoP uplink capacity)*. |
| **WAF** | Proprietary + OWASP rules inspected at edge *(CPU)* | **[Target]** Open `Coraza` OWASP WAF + signed `ShieldConfig` rules executed *after* session/`402` admission to protect WAF CPU. |
| **Bot Management** | Proprietary fingerprinting & ML scoring *(CPU, ML accelerators)* | **[Prototype + Target]** Economic admission (`x402` `quai/scrypt-v1` + verified automation exemptions + independent capacity limits); zero ML accelerators. |
| **Rate Limiting** | Sliding counters returning `429` *(CPU, RAM)* | **[Target]** Per-grant and aggregate budgets, with `429` at client quota and `503` at overload. |
| **Load Balancing** | Health-checked origin steering *(CPU, RAM)* | **[Target]** GeoDNS pool steering + Caddy multi-tunnel health checks across multiple outbound `x402-origin` replicas. |
| **Smart Routing** | Argo private backbone routing *(Network, CPU)* | **[Target]** Local PoP TLS termination + persistent multiplexed QUIC/WireGuard tunnels via publisher-selected or 2-hop relays. |
| **SSL/TLS** | Cloudflare-held keys (or Enterprise Keyless SSL) *(CPU)* | **[Target]** Caddy Auto-ACME + Keyless TLS 1.3 (terminating PoP still sees HTTP plaintext), `SEV-SNP` TEE mode, or L4 TLS Passthrough (end-to-end origin encryption). |
| **API Shield** | Schema validation, API keys/JWT, mTLS *(CPU)* | **[Prototype + Target]** Keyless `x402 work` and payload size/schema checks, with planned L1 `exact` in `QUAI` or `Qi` and batched API vouchers in native `QUAI`. |
| **Challenges / Turnstile** | Centralized Turnstile widget & interstitials *(CPU)* | **[Prototype Built]** `<23 KB` self-contained first-party `402` WASM interstitial (`~100–400 ms` desktop/mobile target; embedded `<form>` widget is separate future work). |
| **Waiting Room** | Virtual FIFO queue during traffic spikes *(CPU, RAM)* | **[Target]** Bounded edge queue for anonymous traffic, with reserved capacity for eligible sessions. |

### 6.3 Stage-1 Zero-Hardware Software Wedge (Items 1–7) & Standalone 2-Repo Packaging

Of the 12 capabilities above, **7 require $0 hardware run by us** (running directly on the customer's server, Docker host, Vercel/Next.js app, or Cloudflare Worker + visitor browser CPU), while **5 require distributed Anycast PoP hardware** (Stages 2–4):

- **Ship Out-of-the-Box in Pure Software (Items 1–7):** (1) **Turnstile** (`<23 KB` `402` interstitial + `<brand-verify>` form widget + `x402Fetch()`), (2) **Bot Management** (`fixed work admission + verified automation exemptions), (3) **API Shield** (keyless `work` + Quai `exact`, JSON schema/size limits, mTLS), (4) **WAF** (`Coraza` OWASP CRS post-gate), (5) **Rate Limiting** (per-grant and origin budgets), (6) **SSL/TLS** (Caddy Auto-ACME TLS 1.3, HTTP/2, HTTP/3), and (7) **Waiting Room** (bounded edge queue and public capacity share)—plus a built-in local `/__.../dashboard` (`Observe ↔ Enforce`) and zero-node `x402.qu.ai/v1/facilitator` default fallback.
- **Require Distributed Edge PoPs (Items 8–12, Stages 2–4):** (8) Global Edge CDN, (9) Global Authoritative Port-53 DNS, (10) L3/L4 Volumetric DDoS Scrubbing, (11) Multi-Region Global Load Balancing, and (12) Smart Backbone/Relay Routing.
- **Standalone Brand & 2-Repo Public Git Topology (Separate From `x402.qu.ai` `app/`):**
  1. **`<brand>/`** *(working candidates: `flareproof` [recommended] or `counterflare`)* — single flagship open-source product repo (`go.mod` at root for `go install` & `xcaddy`, `Dockerfile`, `internal/` for 1–7, `crates/` Rust WASM solver embedded into Go, and `packages/*` publishing `@<brand>/widget`, `@<brand>/fetch`, `@<brand>/next`, `@<brand>/cloudflare`, `@<brand>/express`).
  2. **`<brand>-site/`** — standalone marketing website, live "Human vs. Bot Flood" demo backend, 1–7 interactive playground, 60-second zero-account config generator, and developer docs.

---

## 7. Infrastructure Cost & Scaling Model (`1K` → `10M` Req/s) & Tradeoffs

### 7.1 Workload & Capacity Assumptions (Unverified Analytical Model — Benchmark Targets)
*(Verification Status: Only the `3.1 KB` WASM solver, `22.9 KB` `interstitial.html`, and single-node Shield E2E flow are measured in local code today; all per-core RPS, Scrypt server latency, gossip purge latency, Go-Quai EVM gas figures, and carrier transit/colocation prices below are **analytical design estimates** requiring hardware and mainnet validation.)*
- **Wire payload:** `25 KB` (`200 Kbit`) average compressed response size, with **`2.5×` peak-to-average network-wide bandwidth headroom** (heavy video streaming excluded).
- **Request mix:** `80%` Edge CDN cache hits (0 relay hops), `15%` dynamic origin tunnel requests (cookie fast-path + `Coraza` WAF), and `5%` fresh `402` `quai/scrypt-v1` proof verifications.
- **Estimated compute target (AMD EPYC Zen 4/5):** ~15,000 Scrypt verifications/sec/core (`~65 µs` target) and ~18,000 TLS + cache/cookie hits/sec/core → **~8,000–10,000 blended HTTP req/s per physical core** (target, including 30%+ CPU headroom).

### 7.2 Monthly Infrastructure Cost Model (All Bandwidth Figures = Network-Wide Aggregate Totals)

*(From `100K+` RPS upward, staked independent operators supply most PoPs and earn from publisher `BandwidthEscrow`.)*

| Network-Wide RPS | Aggregate Monthly Traffic & Peak BW | Global PoP Footprint & Aggregate Network Egress Capacity | Est. Monthly Infra Cost | Est. Unit Cost (per 1M reqs) | Primary Cost Driver |
| --- | --- | --- | --- | --- | --- |
| **1,000 req/s** | 2.6B req/mo · ~65 TB/mo<br>*(0.2 Gbps avg / **0.5 Gbps peak**)* | **3 regions** (Fly.io Anycast *or* 3 × 8c BGP bare-metal @ 1G/PoP = **3 Gbps aggregate egress**) + 2 leased `/24`s. | **$400–$650/mo** *(Fly.io)*<br>**$900–$1,100/mo** *(own BGP)* | ~$0.20–$0.42 | Minimum 3-region footprint + `/24` IPv4 leases (~$250/mo). |
| **10,000 req/s** | 26B req/mo · ~650 TB/mo<br>*(2 Gbps avg / **5 Gbps peak**)* | **6 bare-metal BGP PoPs** (16c EPYC, 64 GB RAM, 2 TB NVMe, 10G NIC/PoP = **60 Gbps aggregate egress**) + 3 `/24`s + 1G aggregate relays. | **$3,200–$4,800/mo** | ~$0.15 | Bare-metal base commits + bandwidth above 100 TB/server tiers. |
| **100,000 req/s** | 260B req/mo · ~6.5 PB/mo<br>*(20 Gbps avg / **50 Gbps peak**)* | **12 bare-metal PoPs** (24–32c EPYC, 128 GB RAM, 2×4 TB NVMe, unmetered 10G–25G/PoP = **150 Gbps aggregate egress**) + 10G aggregate relays. | **$18,000–$25,000/mo** | ~$0.08 | Unmetered 10G transit commits (~$1,100–$1,400/PoP/mo). |
| **1,000,000 req/s** | 2.6T req/mo · ~65 PB/mo<br>*(200 Gbps avg / **500 Gbps peak**)* | **35 dual-100G servers across 15 colo PoPs** (~2,200 cores) + **`6 × 100G` IXP ports (`600 Gbps` aggregate IXP capacity; ~120G avg / 300G peak @ 60% offload) + `300 Gbps` aggregate IP transit commit (~80G avg / 200G peak) = `900 Gbps` aggregate egress capacity** + 80G aggregate relays. | **$160,000–$220,000/mo** | ~$0.07 | Wholesale IP transit (~$0.40/Mbps on 300G commit) + colo racks + 6 × 100G IXP ports. |
| **10,000,000 req/s** | 26T req/mo · ~650 PB/mo<br>*(2.0 Tbps avg / **5.0 Tbps peak**)* | **300 dual-100G/400G servers across 50 PoPs** (>20,000 cores) + **`6.0 Tbps` aggregate ISP PNIs/IXPs (~1.6T avg / 4.0T peak @ 80% offload) + `2.0 Tbps` aggregate Tier-1 transit (~0.4T avg / 1.0T peak) = `8.0 Tbps` aggregate egress capacity**. | **$900,000–$1,400,000/mo** | **~$0.04–$0.05** *(~$0.0015/GB)* | Multi-Tbps Tier-1 transit (@ ~$0.18/Mbps) + global carrier-hotel power/racks. |

### 7.3 Who the Staked BGP Anycast Operators Are & Realistic Monthly Earnings

#### A. Physical BGP Requirements & Real-World Operator Profiles
Residential home Wi-Fi cannot announce BGP `/24` prefixes. Announcing a shared Anycast IP (e.g., `198.51.100.53`) requires **(1) an RIR ASN** (~$50–$600/yr), **(2) a BGP-enabled data-center bare-metal server** (Latitude.sh, Vultr Bare Metal, DataPacket, xTom, Cherry Servers, or Equinix colocation), and **(3) an `RFC 6811` RPKI ROA** from the pool's `/24` holder. A typical 5-operator Anycast pool comprises:
1. **Launch Team Seed Node** (e.g., Ashburn, VA 10G) guaranteeing day-1 baseline uptime.
2. **Crypto Validator / Quai RPC & Mining Shops** (e.g., Frankfurt 10G) monetizing existing RIPE ASNs and spare colocation bandwidth commits.
3. **Regional Indie VPS / Game-Server / VPN Hosts** (e.g., Tokyo / Singapore 10G) selling unused wholesale transit capacity at higher CDN margins.
4. **Independent Network Engineers / DePIN Operators** (e.g., Los Angeles 10G) running personal-LLC ASNs on bare-metal/colo racks.
5. **Emerging-Market Regional Infra Operators** (e.g., São Paulo 10G) capturing 1.5×–2× bandwidth rates where local edge capacity is scarce.

#### B. Monthly Operator Cost vs. Net Profit (Priced 75–85% Below CloudFront / Vercel)
Assuming publishers pay **~$5–$7/TB + ~$0.25/1M requests** (vs. CloudFront/Vercel's $50–$150/TB, saving customers 80%+ while sharing one multi-region pool across 50–100+ sites) and operators receive **90%** of `BandwidthEscrow`:

| Operator Role / Hardware Tier | Monthly Server Cost | Early Fill (~10% Pipe) Net Profit | Steady Fill (~30–40% Pipe) Net Profit | Competitive Maturity Net Profit* |
| --- | --- | --- | --- | --- |
| **Production 10G Unmetered PoP**<br>*(16–24c EPYC, 64–128 GB RAM, NVMe, BGP + stake)* | **$900 – $1,300/mo** | **+$700 – $1,300/mo**<br>*(~300 TB/mo)* | **+$4,000 – $5,500/mo**<br>*(~950 TB/mo; ~3G avg / 7.5G peak)* | **+$1,200 – $2,000/mo**<br>*(~$2.50–$3.50/TB equilibrium)* |
| **Starter Regional PoP**<br>*(8–16c bare metal, 80–150 TB commit, BGP + stake)* | **$250 – $450/mo** | **+$100 – $250/mo** | **+$400 – $800/mo** | **+$200 – $400/mo** |
| **Carrier 25G/100G Colo PoP**<br>*(Equinix/Interxion + DE-CIX/AMS-IX peering)* | **$4,000 – $7,000/mo** | **+$2,000 – $4,000/mo** | **+$10,000 – $18,000+/mo** | **+$5,000 – $9,000/mo** |
| **Blinded 2-Hop Relay Node**<br>*(1G–10G VPS/server; **no BGP or ASN required**)* | **$40 – $150/mo** | **+$20 – $60/mo** | **+$80 – $250/mo** | **+$50 – $150/mo** |
| **Watchtower Auditor Node**<br>*(Lightweight VPS; **no BGP or ASN required**)* | **$15 – $30/mo** | **+$30 – $80/mo** | **+$100 – $250/mo** *(+ 10–20% slash bounties)* | **+$50 – $150/mo** |

*\*Cold-start & dilution discipline:* Because payouts come strictly from real customer `BandwidthEscrow` + opt-in Free-Tier crawler `x402` work (never inflationary token emissions), active pool slots are **utilization-gated** (starting with 5 seed PoPs and opening new regional slots only once existing PoPs exceed ~35–40% target load), recruiting operators who already hold paid spare 10G commits first.

### 7.4 Three Scaling Engineering Transitions
1. **1,000+ Protected Domains (Local Coinbase Construction):** Replace 1-socket-per-`payTo` upstream Stratum sessions with a local `go-quai` template builder per PoP that substitutes each domain's 20-byte `publisherPayTo` script locally in RAM (1 node connection per PoP serves 1,000,000+ domains).
2. **250K–1M+ RPS (L7 Proxy Core Efficiency):** Pair `Katran` eBPF L4 ECMP load balancing with zero-alloc listeners or a Rust (`Pingora`/`Hyper`) L7 fast-path on dual-100G nodes.
3. **1M+ RPS (Relay Bandwidth Optimization):** High-volume enterprise origins prefer 1-hop dedicated or cloud-VPC relays (Options A/D) over 2-hop community relays (Option B) to halve dynamic cache-miss relay bandwidth and save ~20 ms RTT.

### 7.5 Honest Head-to-Head: Better vs. Worse Than Cloudflare
- **Where Better:** (1) 50–80% lower bandwidth/WAF unit cost + turns AI crawlers and keyless APIs into direct `x402` revenue; (2) no single corporate config outage or de-platforming switch; (3) origin TLS/DNSSEC keys stay on the origin and 2-hop relays hide the origin IP even from Edge PoPs; (4) zero cross-site Turnstile tracking and 100% `Apache-2.0` open source.
- **Where Worse:** (1) L3/L4 volumetric ceiling is bounded by aggregate PoP uplinks (`60–200 Gbps` at `10K–100K` RPS vs. Cloudflare's `300+ Tbps` across 330+ cities), requiring upstream carrier Flowspec/blackholing against multi-Tbps floods until Tier 4–5 scale; (2) 2-hop hidden-origin relays add `+15–35 ms` on uncached dynamic misses; (3) active browser challenges add ~100–400 ms on the first session request (and embedded `<form>` widgets are not yet built); (4) routing-layer BGP/DNS eviction of a hostile non-withdrawing operator takes 1–60 minutes (though origin TLS/`iss` cutoff is `<5 s`), and full-stack serverless products (Workers/R2/D1) are out of scope.

---

## 8. Design Rules Adopted From Prior Art & Adjacent Networks

1. **Anubis & Coinhive (Anti-Blocklist & Anti-Cryptojacking Rules):**
   - *Why Coinhive failed:* Continuous background mining while reading, a single central third-party script domain (`coinhive.com`) trivially killed by ad-blockers, and unrestricted attacker payout keys injected into hacked sites.
   - *Enforced rules:* (a) Strictly **one-shot sub-second** worker execution that terminates completely once the session cookie is set (`0%` CPU while reading); (b) **first-party serving only** from the protected hostname (never a central `cdn.x402.qu.ai` script URL); (c) `_x402-owner` DNS-bound `payTo` verification so XSS injections cannot redirect PoW rewards; and (d) **`policy: always` default** on protected routes, paired with explicit route or verified-client `bypass` rules for legitimate automation such as certificate validation and signed webhooks.
2. **Cloudflare (`Pay Per Crawl` & `x402` Monetization Gateway):**
   - Cloudflare's adoption of HTTP `402` and `x402` validates the market while leaving an immediate gap: stablecoin-only `exact` offers and registered crawler accounts block walletless scripts, ephemeral AI agents, and ordinary browsers.
   - *Wedge:* Keep our `work` scheme (`quai/scrypt-v1`, `quai/sha256d-v1`) 100% plug-and-play as a remote/middleware `x402` facilitator so developers *already* using Cloudflare's `x402` Gateway or Vercel can add walletless `work` payments in 5 minutes before migrating their full stack.
3. **Edge Network (`Edge Shield`):**
   - *Brand boundary:* Avoid the name `"Edge Shield"` (already operated commercially by Edge Network); use **`x402 Work Shield`**.
   - *Fixed browser work and bounded service:* Set browser work per policy revision, with optional adaptive activation. Give eligible return sessions, new browser sessions, and paid APIs separate capacity budgets. Fund operators from publisher fees and credited payments. See [Admission Policy and Abuse Limits](DECENTRALIZED-CLOUDFLARE.md#24-admission-policy-and-abuse-limits).
4. **Internet Computer (`ICP`) & `RFC 8901` / `RFC 9103`:**
   - Adopt ICP's **single-signature-per-deploy Merkle asset manifest** (§4.2) and **`RFC 8901` + `RFC 9103` (`XoT`)** standard zone distribution to off-the-shelf `NSD` / `Knot DNS` / `CoreDNS` servers (§3.3).
5. **OpenFlare:**
   - Match OpenFlare's cohesive **"single domain config" self-hosted ergonomics** (driving DNS, TLS, `Souin` cache, `Coraza` WAF, `x402` gate, and tunnel from one declarative schema) while replacing its centralized master control plane and waste-only PoW with origin-held keys and `x402` (`work` + `QUAI`/`Qi`).

---

## 9. Complete Participant Economic Ledger: Cost vs. Cloudflare, Mining Rebates, Visitors & Glue Nodes

### 9.1 Bridging Non-Crypto Cloudflare Switchers ("Zero-Wallet Day 1")
- Developers migrating off Cloudflare do not need a wallet to deploy: if `payTo` is omitted on first boot, the binary auto-generates a local receive-only Cyprus-1 `0x00…` keypair (saved locally on the server with zero third-party custody).
- Site owners install the shield purely to stop scrapers, replace CAPTCHAs, or cut CDN/WAF bills; once their local dashboard logs blocked floods and won Quai workshares, they can sweep accumulated `QUAI` to any external wallet at will.

### 9.2 Site Owners: Monthly Cost vs. Cloudflare & Net Bill After `x402` Earnings

These are illustrative scenarios. Model unpaid traffic as zero mining revenue even when the edge incurs mitigation costs. The proposed `BandwidthEscrow` excludes rejected challenges. Count direct payments at their contracted price and value proof of work at measured, credited yield.

| Website / App Profile | Typical Cloudflare / Cloud CDN Bill | Gross Cost on Our Stack | Est. Monthly `x402` Earnings Made Back | **Net Monthly Outcome** |
| --- | --- | --- | --- | --- |
| **1. Self-Hosted Software (Items 1–7)**<br>*(Own VPS, Docker, or Vercel app)* | **$20 – $250+/mo**<br>*(CF Pro/Business + Turnstile/WAF/Waiting Room limits)* | **$0/mo** *(100% open-source software on existing server)* | **+$0 to +$500+/mo**<br>*(100% of any paid crawler/API `402` workshares)* | **$0 bill + 100% of bot/API upside** |
| **2. Small Indie Site / Blog**<br>*(`<1 TB/mo` humans, junk bots bounce)* | **$0 – $25/mo**<br>*(CF Free/Pro; no Bot Mgmt or API Shield on Free)* | **$0/mo**<br>*(Option A: Crawler-Funded Free Edge Tier)* | **$0/mo** *(serving PoP keeps `402` `payTo` to fund free CDN)* | **$0/mo** *(full WAF + PoW gate + CDN for free)* |
| **3. AI-Scraped Docs / News / Forum**<br>*(`15 TB/mo`, `1M` humans + `10M` AI crawlers)* | **$250 – $600/mo** *(CF Business)*<br>**$1,200 – $2,200/mo** *(Vercel / CloudFront + WAF)* | **~$95 – $115/mo**<br>*(`BandwidthEscrow` @ ~$6/TB + reqs)* | **$2,000/mo** if 20% of 10M crawls make a `$0.001` payment | **~$1,885–$1,905/mo** after modeled delivery cost, before other expenses |
| **4. Keyless Public AI / Data API**<br>*(`25M` agent calls/mo, light bandwidth)* | **$200 – $1,500/mo** *(CF API Shield + Stripe can't bill `$0.001` calls)* | **~$40 – $120/mo** | **$12,500–$50,000/mo** if all calls settle direct payments at `$0.0005–$0.002` each | **~$12,380–$49,960/mo** after modeled delivery cost, before other expenses |
| **5. High-Scale SaaS / Media App**<br>*(`200 TB/mo` human assets, few crawlers)* | **$3,500 – $12,000+/mo** *(CF Enterprise)*<br>**$7,000 – $18,000/mo** *(CloudFront + Shield Adv.)* | **~$1,100 – $1,400/mo**<br>*(`BandwidthEscrow`)* | **+$50 – $2,000+/mo** *(24/7 human WASM lotto tickets + optional `Qi`/`QUAI` ad-free fast-lane)* | **70–90%+ lower net infra bill (or net positive with `Qi`/`QUAI` pass)** |

### 9.3 Browser WASM vs. GPUs vs. `$99` Desk "Lotto Miners" (Bitaxe / Mini-ASICs)

For a uniformly distributed first valid hash on a live job, the chance of also meeting the upstream target is approximately `min(1, amountHTTP / amountSource)`. This describes eligibility; actual payouts depend on submission, upstream acceptance, and crediting. Unsolved floods generate zero mining rewards, and credited revenue can be smaller than the edge and origin costs of serving paid traffic. Use zero mining revenue in capacity and funding plans, then apply verified payouts as rebates to the configured `payTo`. The revenue figures in this model are scenarios and require measured conversion and payout data.

| Caller Hardware | Real Hashrate | Where Allowed & How Priced | Security & User Economics |
| --- | --- | --- | --- |
| **Browser Tab (WASM)** | `quai/scrypt-v1`: illustrative **8–30 kH/s**, to be measured on representative clients | Browser-only difficulty ceiling set by mobile completion and expiry targets | Per-grant and site-wide capacity limits remain in force for every successful solve. |
| **Dedicated GPU** | Profile and device dependent | Optional `quai/kawpow-v1` on explicitly configured machine routes | Validate compute pricing per profile and account for eligible native shares separately. |
| **Mining ASIC** | Scrypt L9 rated **16 GH/s** | Hardware-backed callers can solve browser-priced Scrypt. Publishers can price machine routes separately or require funded payment. | Keep hard route and origin limits even when every request carries valid work. [L9 specifications](https://support.bitmain.com/hc/en-us/articles/33850555425305-L9-Specifications) |

### 9.4 Complete Cost & Payment Table: Visitors, Callers & "Glue Nodes"

| Participant / Node Type | What They Pay Out of Pocket | What They Receive / Earn | Notes |
| --- | --- | --- | --- |
| **Human Browser Visitor**<br>*(`policy: always`)* | Bounded browser work or an optional monetary payment where offered. | First-party admission without a CAPTCHA or extension. | Native rewards depend on upstream eligibility, acceptance, and crediting. |
| **Power User (`$99` Bitaxe / Local GPU)** | **`$0.00` wallet spend**<br>*(~$0.00005–$0.0005 home electricity per paid API call)* | `<100 ms` account-free, KYC-free access to paid APIs and machine routes. | Turns existing hobbyist Bitaxe lotto miners & gaming GPUs into universal web/API passes. |
| **AI Crawler / Commercial Scraper** | Publisher-set price per request on metered routes. | Machine access within the route's capacity limits and verifiable `PAYMENT-RESPONSE` receipts. | Model funded payments and credited mining rebates separately. |
| **Registrar Glue Setup (Site Owner)**<br>*(`ns1..ns2.yoursite.com` TLD glue)* | **`$0.00` extra**<br>*(included free with standard ~$10/yr domain registration)* | Zero dependency on `ns.cloudflare.com` or any single operator's parent domain. | Supported out of the box at Porkbun, Namecheap, Route53, Cloudflare Registrar, etc. |
| **Glue Nodes (Type A): Port-53 DNS Anycast Nodes**<br>*(Serving `ns1..ns2` glue IPs)* | • **Co-hosted on 10G Edge PoP (standard):** **`$0` extra server** (`<1%` CPU / `<256 MB` RAM) + **`~$25–$30/mo`** share of 5-operator `/24` IPv4 lease (`~$125–$150/mo` split 5 ways) + **`~$5–$40/mo`** amortized RIR ASN fee + refundable `QUAI` stake.<br>• **Standalone DNS-Only BGP Node:** **`~$70–$180/mo` all-in** (`$40–$120` small BGP host + `/24` share + ASN). | **`~$0.15 – $0.30` per 1M DNS queries** from `BandwidthEscrow` *(50% cheaper for sites than Route53's `$0.40–$0.60/1M`)*, netting **+$100–$400/mo** standalone or pure margin when co-hosted on an HTTP PoP. | Pre-signed `RFC 8901` `DNSSEC` snapshots served from RAM via `NSD` / `Knot DNS`. |
| **Glue Nodes (Type B): Origin-Hiding Relay / Bridge Nodes**<br>*(Connecting hidden origins to PoPs)* | • **Private 1-Hop Relay (Option A):** Site owner pays **`$4–$6/mo`** for 1 tiny VPS (`$0` protocol fee).<br>• **Staked 2-Hop Community Relay (Option B — Guard 1 / Hop 2):** Operator pays **`$40–$150/mo`** for a 1G–10G VPS/server (**`$0` BGP, `$0` `/24` lease, `$0` ASN needed**) + refundable `QUAI` stake. | Community 2-hop relay operators earn from dynamic origin-tunnel bandwidth shares, netting **+$80 – $250/mo profit** per relay node at steady fill. | Lowest-barrier entry node for indie operators who do not own a BGP ASN. |
