# x402-tunnel

**Status:** Planned component scaffold (Milestone 3).

Outbound blinded origin connectivity and Keyless TLS 1.3 origin signer decoupling L7 edge scrubbing from long-term private-key custody and origin IP exposure.

## Layout

- `origin/` — Outbound-only daemon running on the hidden origin (all public inbound ports `80/443` closed; historical public IPs rotated once at migration).
  - Dials persistent encrypted QUIC / WireGuard tunnels outbound to publisher-controlled Relays (or a 2-hop multi-operator blinded circuit).
  - Holds the domain's long-term TLS private key and `DNSSEC` Zone-Signing Key (`ZSK`) locally, answering authenticated Keyless TLS 1.3 `CertificateVerify` RPCs.
  - Routes **all** control-plane P2P gossip (`PurgeEvent`, zone/config bundles) and Quai RPC broadcasts through the outbound tunnel so P2P peers can never correlate domain updates to the origin's raw IP.
- `relay/` — Stateless Rendezvous Relay (`MASQUE CONNECT-UDP` / WireGuard forwarder) bridging Edge PoPs to `origin/`.

## Explicit Trust, Plaintext & Origin-IP Hiding Modes

1. **Plaintext Visibility:**
   - **Keyless TLS (Default):** Long-term TLS private key stays in `origin/`, **but the TLS-terminating Edge PoP holds ephemeral session keys and sees HTTP plaintext/cookies** (Relays see only encrypted tunnel frames).
   - **Confidential Plaintext Modes:** Select **Hardware-Attested TEE (`SEV-SNP`/`TDX`)** or **L4 TLS Passthrough** (where TLS and L7 `x402-shield` terminate inside `origin/`).
2. **Hiding the Origin IP From Edge PoPs & Relays (Six Topologies):**
   - **Option A — Publisher-Operated `$4/mo` Relay VPS:** `Origin ──► Publisher Relay ◄── Edge PoPs` (+5–15 ms; zero external relay trust).
   - **Option B — 2-Hop Staked Operator Blinded Circuit (Zero VPS):** `Origin ──► Pinned Guard Hop 1 ──► Rendezvous Hop 2 ◄── Edge PoPs` across independent ASNs. Guard 1 sees the origin IP without knowing the domain; Hop 2 and Edge PoPs know the domain without seeing the origin IP. **Guard 1 must be pinned for months** so frequent rotation cannot sample a colluding Sybil pair.
   - **Option C — Hybrid "BYO WireGuard VPN" Guard + Staked Hop 2 (Zero VPS, Anti-Sybil):** `x402-origin` dials out in user-space via an external commercial privacy WireGuard config (e.g. Mullvad/IVPN as Hop 1) into a staked Rendezvous Relay (Hop 2), preventing intra-protocol Sybil collusion because Hop 1 and Hop 2 are in separate economic systems.
   - **Option D — Multi-Tenant Cloud / Serverless VPC Bridge (Zero VPS):** Stateless forwarder on a shared cloud ingress IP (Cloud Run / Fly / ALB) bridging authenticated Edge PoPs into a private cloud VPC.
   - **Option E — Single-Hop Attested TEE Relay (`SEV-SNP` / `TDX`):** Hides socket-mapping state in encrypted enclave RAM at 1-hop latency, *with the explicit caveat* that the physical host still controls the NIC and can perform packet timing/volume correlation.
   - **Option F — Originless Signed Static Push (Zero Live Origin):** Ephemeral CI signs and pushes static/SPA builds so no 24/7 origin IP exists at all.
   - **Application & Control-Plane Egress Rules:** Route all P2P gossip/chain broadcasts through the tunnel, disable direct outbound SMTP from the origin host, and isolate user-triggered outbound HTTP fetches (`SSRF`/webhooks) behind an egress proxy.
