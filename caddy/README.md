# ProofPass Caddy v2 Module (`http.handlers.proofpass`)

Pair Caddy v2's automatic Let's Encrypt TLS 1.3 and HTTP/3 stack with ProofPass's stateless HTTP 402 browser work gate, FIFO Waiting Room, post-admission OWASP Lite filter, and TLS 1.3 `425 Too Early` 0-RTT replay guard.

- Documentation & guide: https://proofpass.org/guides/caddy-proof-of-work
- Full reference: https://proofpass.org/docs

## Build with `xcaddy`

From the root of the ProofPass checkout:

```sh
xcaddy build \
  --with github.com/dominant-strategies/proofpass/caddy=./caddy \
  --with github.com/dominant-strategies/proofpass=.
```

Or build the multi-stage container image included at the repository root:

```sh
docker build -t proofpass:local .
```

## Example `Caddyfile`

Start in `observe` mode on day one to review admission telemetry in `/__proofpass/dashboard` before enabling `enforce`:

```caddyfile
{
  order proofpass before reverse_proxy
}

app.example.com {
  encode zstd gzip
  proofpass {
    network quai:9
    wallet_file /var/lib/caddy/.proofpass-wallet.json
    profile quai/scrypt-v1
    base_amount 1024
    mode always
    enforcement observe
    max_origin_concurrent 256
    bypass /robots.txt /sitemap.xml /llms.txt /webhooks/*
  }
  reverse_proxy 127.0.0.1:3000
}
```

## Security Notes

- **TLS 1.3 0-RTT Replay Guard:** Requests carrying `Early-Data: 1` alongside `PAYMENT-SIGNATURE` or state-mutating HTTP methods receive `425 Too Early` so captured early-data handshakes cannot replay work proofs.
- **L3/L4 Volumetric Floods:** Self-hosted ProofPass protects application concurrency slots and post-gate CPU; retain upstream network DDoS filtering on your hosting provider for volumetric bandwidth floods.
