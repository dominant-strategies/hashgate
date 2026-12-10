# x402-protocol

**Status:** Planned component scaffold (Milestones 3–5).

Signed `_x402` domain policy schemas, Quai L1 operator/escrow contracts, economic payout rules, and EVM-feasible Watchtower fraud proofs.

## Layout

- `schemas/` — Canonical `secp256k1`-signed `ShieldConfig` schema (anchored in `_x402-owner.<domain>` DNS TXT + Quai L1): monotonic `policyVersion`, `expiresAt`, `authorizedIssuers`, `revokedIssuers`, `perIssuerRateLimit`, `profiles`, `publisherPayTo`, `baseAmount`, `maxTier`, route/cache rules, relay endpoints, and Keyless TLS public keys.
- `contracts/` — Quai Cyprus-1 EVM smart contracts:
  - `OperatorRegistry` — Operator `QUAI` stake, ASN/PoP metadata, `secp256k1` signing addresses (`ecrecover`-compatible for `iss` cookies, signed `402` offers, and `X-Edge-Receipt` cache headers), and gas-bounded slashing (`<100k gas`).
  - `ZoneAndShieldRegistry` — DNS-anchored domain authority (`_x402-owner.<domain>` TXT verification prevents domain squatting), cold owner + hot origin-signer key rotation, `dnssecZoneHash`, `shieldConfigHash`, and monotonic `cacheGeneration`.
  - `BandwidthEscrow` — Publisher-authorized, monotonically-nonced, cap-bounded **`QUAI` (EVM) payment vouchers** settling verified Edge PoP bandwidth and DNS delivery (native `Qi` lives on Quai's UTXO ledger and requires a separate UTXO/bridge design).
- `watchtower/` — Synthetic probe verifier and cryptographic fraud-proof submitter.

## Economic & EVM-Feasible Slashing Invariants

1. **Verifiable Payout Allocation, Non-Inflationary Rewards & Upstream Yield Reality:**
   - Low-difficulty browser proofs (`512`–`2,048` Scrypt guesses) carry ~$10^{-7} USD expected mining value and usually settle with `sourceAccepted: false`. **Edge PoP operating costs are funded strictly by real publisher demand via `BandwidthEscrow` (`QUAI` EVM vouchers / SaaS retainers)**—never uncapped inflationary "Proof-of-Uptime" emissions—while standard `ShieldConfig` mandates **`100% publisherPayTo`** on every `402` offer (bound to `_x402-owner.<domain>` DNS TXT so XSS injections cannot hijack `payTo`).
   - Following OpenFlare's single-config ergonomics and ICP's certified responses, `ShieldConfig` drives DNS, TLS, cache, WAF, `x402`, and tunnel settings from one declarative schema and commits **one `secp256k1`-signed Merkle asset manifest root per `cacheGeneration` deploy** covering all static cached representations.
2. **Precompile-Feasible On-Chain Slashing (`ecrecover` + `sha256`/`keccak256` Only):**
   - Go-Quai's EVM provides `ecrecover` (`secp256k1`) and `sha256`, **not** `Ed25519` or `Scrypt(1024,1,1)` precompiles.
   - **v1 On-Chain Slashing** targets gas-bounded (`<100k gas`), self-verifying `secp256k1` proofs:
     1. **Signed Offer Policy Violation:** An operator-signed `402` offer `(domainHash, policyVersion, routeHash, payTo, amount, profile)` contradicting the publisher's active `ShieldConfig` Merkle leaf;
     2. **Signed Cache Receipt Violation (`X-Edge-Receipt`):** An operator-signed `(path, bodySha256, cacheGeneration)` contradicting the publisher's signed asset manifest;
     3. **Duplicate-Fingerprint Cookie Double-Mint:** Two distinct operator-signed roaming cookies (`jti_1 ≠ jti_2`) committing to the same `powFingerprintHash`.
   - Actual `Scrypt` `pow_witness` hashing stays **off-chain** (~60 µs in peer PoPs and `x402-origin`, triggering immediate cookie rejection and `iss` revocation).
