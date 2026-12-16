# HashGate release profile

The comparison baseline is [dominant-strategies/hashgate-spec at e202aee](https://github.com/dominant-strategies/hashgate-spec/tree/e202aeedb98ab7b73b9811a4deb7aa66797cedc1), identified as CF-STD-2026.12. This is a design draft. Version 0.1.0 is the software preview. The wire envelope stays at x402 version 2. We retained the upstream design identifier for traceability.

## What changed

The earlier local draft led with single-node admission and a seven-layer architecture. The upstream revision adds an explicit settlement owner, cache obligations, cross-layer byte and throughput models, managed TCP alternatives and new network schematics. The integrated draft carries those sections forward. Its first section records the smaller release profile. The paper evaluates one Node gateway at a time.

| Design area in the upstream draft | What this checkout implements | Remaining work |
|---|---|---|
| Request flows and Layer 6 | HTTP 402 with `Payment-Required`, `Payment-Signature` and `Payment-Response`. Scrypt and SHA-256d share the 80-byte header, little-endian score and profile/network-separated fingerprint. | Publish cross-language vectors for every field and negotiate limits through real proxies. |
| Ownership and failover | One node authenticates offers and accounts for spent proofs. An independently keyed node returns a fresh 402. Ed25519 fleet policy updates settings across nodes. | Distribute owner assignments and test durable generation rotation on state loss. Sharing keys alone cannot coordinate redemption. Keep one authoritative state owner per budget. |
| Browser flow and Layer 7 | The paper measured a fixed browser price. The current gateway adds per-source activity pricing with 4× browser and 16× metered caps. Express hardware work is optional. Anonymous compatibility tickets are a separate local policy. | The draft queues before issuing puzzles during surge. Today a browser can earn a grant while queued. Test ticket-first admission, full-queue behavior and mobile p95 under load. |
| Session grants and Layer 5 | The local HMAC grant starts at up to two minutes and retains its ID across earned renewals. Enforced exhausted grants get 429. Node uses Secure on TLS or explicitly trusted forwarded HTTPS. | Cross-operator witness signing, issuer authorization, issuer quotas and revocation need a separate protocol implementation. |
| Capacity and retry | The Node allocator separates slot reservation from ticket consumption. An expired metered proof retains its live ticket. SDK settlement callbacks require a matching success receipt. A browser grant can arrive on 503. | Verify the same cases in Go. Test disconnects after commitment, provide idempotent outcome lookup and avoid a second origin fetch on navigation. |
| Payments and stream top-ups | Cumulative HMAC vouchers simulate channel accounting locally. Optional upstream job submission is independent of the HTTP outcome. | Funded channels, durable reservations, metering, withdrawal locks and claims remain proposals. No payout is promised. |
| Protected cache and operator disputes | The gateway controls access to an origin and runs a post-admission pattern filter. The local proxy has no certified shared cache. | Put admission before fresh, stale and range hits. Implement signed manifests, lease expiry, receipt verification and dispute tests before enabling shared caching. |
| DNS, tunnels and lower layers | The Node gateway can use a Unix socket and an outbound SSH connection to one trusted gateway. Go has a Caddy integration. | Independent authoritative DNS, multi-ASN routing, relay separation, keyless TLS, upstream scrubbing and both TCP proposals require additional infrastructure. |
| WordPress | Separate `hashgate/wp-v1` profile verifies a short local SHA-256d challenge in PHP. No cross-site credential, account, job source or payment. | Test on live WordPress installations with realistic themes and caches. The plugin does not implement the gateway wire protocol. |

## Evidence to reproduce

From the repository root run `node research/admission-check.mjs`. [Recorded outcomes](../research/admission-results.json) include hashes of the exact server and generated client. The test uses in-process request streams and synthetic jobs. The 32 one-slot voucher races exercise 256 initial attempts, of which 224 are deferred. All 224 succeeded when retried unchanged after release.

The [working paper](../research/hashgate-paper.pdf) separates those checks from the historical timing pilots. The new HTTP/1.1 fixture counted 27,119 challenge bytes, 1,537 retry bytes, 795 receipt and grant bytes, and 330 cookie bytes. These are selected fields for one uncompressed request shape. Header compression, automatic server fields and transport framing change the result.

## Deployment decision

Start with the self-hosted gateway or a WordPress staging install. Use Observe mode first. Give each gateway its own capacity allocation and keys. Do not share an in-memory replay budget across replicas. The website sandbox is a demonstration with local simulated balances. Keep real credentials and production traffic out of it.
