# x402-edge-net

**Status:** Planned component scaffold (Milestone 4).

L3/L4 `eBPF/XDP` volumetric scrubbing, Multi-ASN BGP Anycast (`RFC 6811` MOAS), and Delegated RPKI / GeoDNS automation for bare-metal Edge PoPs.

## Layout

- `xdp/` — Native-driver `eBPF/XDP` programs (wire-speed drop for non-80/443 UDP/amplification floods, XDP SYN cookies, and shared `BPF_MAP_TYPE_LRU_HASH` ban map populated by [`../x402-shield`](../x402-shield)).
- `bgp/` — `BIRD` / `FRR` templates + **L7 synthetic health-watchdog** (probes local `x402-shield` HTTPS end-to-end and withdraws `/24` IPv4 and `/48` IPv6 announcements on L7 error, latency breach, or NIC saturation).
- `rpki/` — NLnet Labs `Krill` Delegated RPKI (`RFC 6492`) ROA manager, RIPE/ARIN IRR `route:`/`route6:` sync, and LOA generator.
- `geodns/` — Multi-pool authoritative DNS distribution following **`RFC 8901` Model 1 (Multi-Provider Offline-Signed DNSSEC)** and **`RFC 9103` (`XoT` — DNS Zone Transfer over TLS)** so operators serve pre-signed regional `RRset` variants using standard **`NSD`**, **`Knot DNS`**, or **`CoreDNS`** daemons.

## Distinct Failover & Eviction Targets (Measured Separately)

1. **Connection Failure / Clean BGP Withdrawal:** BGP reconverges in ~5–30 s; `RFC 8305` Happy Eyeballs shifts *new* dual-pool connection attempts in ~250 ms only when the primary pool fails TCP/QUIC handshake establishment.
2. **Broken HTTP on Working TCP/TLS:** `RFC 8305` **cannot** recover an established connection serving `5xx` or stalled HTTP. Recovery relies on `bgp/`'s local L7 self-probe forcing immediate BGP route withdrawal + socket teardown (target: `< 10 s`), backed by external GeoDNS health eviction.
3. **Hostile / Non-Cooperating Operator Eviction:** Removing a pool from 60s-TTL GeoDNS drains new sessions over **1–15+ minutes** (bounded by recursive resolver TTL floors, `RFC 8767` serve-stale, and browser H2/H3 persistent sockets), while `Krill` ROA revocation takes **30–60 minutes** on RPKI-enforcing Tier-1s and **4–24 hours** on IRR-filtered carriers. Immediate (`< 5 s`) protection against a hostile operator relies on the origin revoking that operator's Keyless TLS signing permission and cookie `iss` key.
