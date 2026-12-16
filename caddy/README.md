# HashGate Caddy v2 Module (`http.handlers.hashgate`)

Pair Caddy v2's automatic Let's Encrypt TLS 1.3 and HTTP/3 stack with HashGate's HTTP 402 browser work gate, FIFO Waiting Room, post-admission OWASP Lite filter, and TLS 1.3 `425 Too Early` 0-RTT replay guard.

- Documentation & guide: https://hashgate.org/guides/caddy-proof-of-work
- Full reference: https://hashgate.org/docs

## Build with `xcaddy`

From the root of the HashGate checkout:

```sh
xcaddy build \
  --with github.com/dominant-strategies/hashgate/caddy=./caddy \
  --with github.com/dominant-strategies/hashgate=.
```

Or build the multi-stage container image included at the repository root:

```sh
docker build -t hashgate:local .
```

## Example `Caddyfile`

Start in `observe` mode on day one to review admission telemetry in `/__hashgate/dashboard` before enabling `enforce`:

```caddyfile
{
  order hashgate before reverse_proxy
}

app.example.com {
  encode zstd gzip
  hashgate {
    network quai:9
    wallet_file /var/lib/caddy/.hashgate-wallet.json
    profile quai/scrypt-v1
    base_amount 1024
    mode always
    enforcement observe
    max_origin_concurrent 256
    ai_prefixes /api/ai,/api/chat,/v1/chat/completions,/v1/responses,/v1/messages,/v1/embeddings
    ai_cost_usd 0
  }
  reverse_proxy 127.0.0.1:3000
}
```

The example above explicitly selects Observe. The bundled Docker Caddyfile enforces by default. Work pricing follows the [gateway policy](../README.md#how-work-changes-with-activity). Set `ai_cost_usd` to your average cost per call to show an estimate for rejected AI POSTs. Zero disables the dollar estimate. `ai_prefixes` replaces the metered AI path list. The Docker example also reads `HASHGATE_AI_COST_USD` and `HASHGATE_AI_PREFIXES`.

Set `HASHGATE_ADMIN_TOKEN` to a private value in the service environment to access Overview and `/__hashgate/stats` from the gateway's loopback interface. In Docker, loopback is local to the container. Keep the token out of the Caddyfile and source tree.

## Security Notes

- **TLS 1.3 0-RTT Replay Guard:** Requests carrying `Early-Data: 1` alongside `PAYMENT-SIGNATURE` or state-mutating HTTP methods receive `425 Too Early` so captured early-data handshakes cannot replay work proofs.
- **L3/L4 Volumetric Floods:** Self-hosted HashGate protects application concurrency slots and post-gate CPU; retain upstream network DDoS filtering on your hosting provider for volumetric bandwidth floods.
