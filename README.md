![ProofPass](brand/wordmark.svg)

# ProofPass

**Make bots work. Let visitors pass.**

[WordPress plugin](wordpress/README.md) · [Site](https://proofpass.org) · [Working paper](research/proofpass-paper.pdf) · [Release profile](docs/spec-alignment.md) · [Roadmap](docs/roadmap.md)

## Choose an installation

| Goal | Start here |
|---|---|
| Protect standard WordPress forms | Build the [plugin ZIP](wordpress/README.md). Run in Observe mode on staging. No server process, external account or DNS change is required. |
| Admit browsers before the application or meter API calls | Run the gateway demo below. Use a single authoritative gateway for each replay and capacity budget. |
| Integrate with a framework | Explore [Express](packages/express), [Next.js](packages/next), [Workers](packages/cloudflare), [fetch](packages/fetch) and [the form widget](packages/widget). These are source packages. |
| Reproduce the admission study | Run `node research/admission-check.mjs` and compare [the recorded results](research/admission-results.json). |

This is a developer preview. Browser work adds a cost to requests. It cannot establish identity or provide network bandwidth. Hosting, independent DNS and funded channels remain research and engineering work.

## Gateway

ProofPass is a self-hosted HTTP reverse proxy that uses proof of work to admit browsers and API clients. It includes a browser challenge, waiting room, opt-in Hardware Pass bridge, first-party form verifier, and an operator console.

![ProofPass Console Overview with synthetic traffic, request outcomes, and source countries](docs/console-overview.png)

[Quickstart](#quickstart) · [Protect an origin](#protect-an-origin) · [Run multiple gateways](#run-multiple-gateways) · [Console API](#console-api)

## Quickstart

With Node.js 22 or newer, run this from the directory containing this README.

```sh
npm run demo
```

Open [the protected site](http://127.0.0.1:8788/) and then open the signed-in dashboard link shown in the terminal. The dashboard lives at `/__proofpass/dashboard` and by default is served to loopback clients. Its sign-in link stores the token in that tab and removes the URL fragment after use.

The demo sends synthetic browsers, bots, and API requests through the gateway. These events carry a `synthetic` tag in the logs. Use `npm run demo -- --no-traffic` for a quiet node or `npm run demo -- --traffic-rate 1` for a lighter traffic feed. With `--location "50.11,8.68,Frankfurt"`, the node appears on the Overview globe.

<details>
<summary>View synthetic security events</summary>

![ProofPass synthetic security events](docs/console-attacks.png)

</details>

## Protect an origin

```sh
npm start -- --origin http://127.0.0.1:3000 --enforcement observe
```

**Observe** mode lets you see what the admission gate would do while forwarding those requests. **Enforce** mode requires eligible requests to clear admission. Use `--mode always` for regular gate enforcement or `--mode adaptive` to activate challenges under the configured load policy. Only use `--trust-proxy-headers` behind a proxy you control that replaces client-supplied forwarding headers.

| Capability | Where to start |
|---|---|
| Browser sessions | Serve the built-in interstitial. Browsers solve the WASM challenge and receive a paced session. A delayed ticket is available when WASM is disabled. |
| Metered APIs | Use [`@proofpass/fetch`](packages/fetch) to handle a 402 offer and retry with proof. The default metered prefix is `/api/`. |
| Hardware Pass | Run `node bin/proofpass.mjs miner` and explicitly pair the local bridge with your site. Add `--stratum tcp://host:3334` to the gateway to submit qualifying shares. |
| Forms | Use [`@proofpass/widget`](packages/widget) for a first-party challenge and verify the single-use token server-side. |
| Request filtering | Configure bypass paths, access rules, subnet rate limits, and the built-in post-admission pattern filter in the console. |
| TLS and HTTP/3 | See [the Caddy configuration](Caddyfile.example) and [the Go gateway](cmd/proofpass). |

The demo's local HMAC vouchers simulate payment-channel admission. Funded channel settlement and global anycast are specified in the [network roadmap](docs/roadmap.md).

## Local configuration

When the Node CLI creates a payout key it writes `.proofpass-wallet.json`. Keep wallet files, secrets, log files and signed policy state outside public directories and release archives. Set `--pay-to` for an existing address or `--wallet-file` to point to an existing private key file. Using a local job does not pay a mining reward.

For Docker, build from this checkout with `docker build -t proofpass:local .`. The Caddy example accepts `PROOFPASS_DOMAIN`, `PROOFPASS_ORIGIN_URL`, `PROOFPASS_PAY_TO` and `PROOFPASS_ENFORCEMENT`. Persist `/data` and point Caddy at a reachable application origin. The example starts in Observe.

## Run multiple gateways

The following options are for the Node gateway. Each gateway verifies admissions and handles queue capacity locally.

### Roll out a signed policy

Use an Ed25519 signing key and a static HTTPS publisher. Give each gateway the public key and a persistent cache file in a directory it owns.

```sh
umask 077
openssl genpkey -algorithm ED25519 -out fleet-private.pem
openssl pkey -in fleet-private.pem -pubout -out fleet-public.pem
```

Save a complete policy as `fleet.json`.

```json
{
  "fleet": "storefront",
  "revision": 1,
  "policy": {
    "enforcement": "observe",
    "mode": "always",
    "wafEnabled": true,
    "maxReqPerMin": 240,
    "bypassPrefixes": ["/assets/", "=/health"],
    "disabledWafRules": [],
    "accessRules": []
  }
}
```

An access rule has a `target` containing an IP address, CIDR, or two-letter country code, an `action` of `allow` or `block`, and an optional `note`. A bypass starting with `=` matches one path exactly. Other bypasses use a prefix.

```sh
node bin/proofpass.mjs sign-policy \
  --policy-source fleet.json --policy-private-key fleet-private.pem > policy.json
```

Publish only `policy.json` at your HTTPS URL. Start each gateway with the corresponding key and a cache path unique to that process.

```sh
mkdir -p state
npm start -- --origin http://127.0.0.1:3000 \
  --policy-url https://policy.example.net/storefront/policy.json \
  --policy-fleet storefront --policy-public-key fleet-public.pem \
  --policy-state-file ./state/policy.json
```

Nodes poll every 30 seconds and apply a complete revision at once. On a first boot the publisher must return a valid signed policy. A node with a valid cache can restart during a publisher outage. Increase `revision` whenever content changes, including when restoring older settings. Fleet-managed controls are edited in the signed policy. The remaining local console controls are available as usual.

### Keep a durable log

Add `--log-dir ./state/logs` to retain access, security, and audit events as JSON Lines. The gateway rotates up to five files of 16 MiB each. Allocate one directory per process. Raw client IPs, query strings, user agents, and JA4 values are omitted from the files. Paths and policy audit details are retained.

```sh
tail -F ./state/logs/proofpass.jsonl
```

The console continues to display its in-memory window. Console **Settings** and the authenticated stats response show the policy revision and the disk log writer's pending, written, and dropped counts.

### Connect a private origin

Run the HTTP origin on `127.0.0.1:3000` on the private host. On the gateway host, give the gateway process and the SSH tunnel account access to a private directory for the socket, such as `/run/proofpass`. The simplest setup runs both under the same dedicated user. Configure OpenSSH to permit remote Unix-socket forwarding for that account and pin the gateway host key on the origin. [OpenSSH server options](https://man.openbsd.org/sshd_config#AllowStreamLocalForwarding)

On the **origin host**, establish the outbound tunnel to the gateway.

```sh
node bin/proofpass.mjs connect-origin --ssh-host tunnel@edge.example.net \
  --origin-socket /run/proofpass/origin.sock --origin-port 3000
```

On the **gateway host**, test and use the same socket.

```sh
node bin/proofpass.mjs check --origin-socket /run/proofpass/origin.sock
npm start -- --origin-socket /run/proofpass/origin.sock
```

Run the tunnel under a service supervisor to reconnect on failure. Set `StreamLocalBindUnlink yes` for the dedicated SSH account if a stale socket at that private path should be replaced on reconnect. The gateway returns HTTP 502 when the socket is unavailable. [OpenSSH remote forwarding](https://man.openbsd.org/ssh.1#R) · [Socket replacement behavior](https://man.openbsd.org/sshd_config#StreamLocalBindUnlink)

## Console API

Use the admin bearer token printed at startup. Remote access to the console can be provided through a loopback SSH port forward.

| Endpoint | Purpose |
|---|---|
| `GET /__proofpass/stats?view=console&range=1h` | Traffic, outcomes, gate and waiting-room counters, node health, policy and logging status. Ranges are `30m`, `1h`, `6h`, and `24h`. |
| `GET /__proofpass/logs?type=security&limit=50` | Cursor-paged access, security, or audit events. Filter by country, outcome, status, severity, and synthetic traffic. |
| `POST /__proofpass/admin` | Apply local configuration, test a WAF pattern, or classify a path. Requires a loopback connection unless the handler explicitly enables remote administration. |

The Node console keeps 24 hours of rolled-up telemetry and a recent window of 2,000 access entries and 1,000 security events by default. Local console policy changes are in memory and audited. Use **Settings → Export running config** to save a JSON copy of the active settings.

Console source is in [`ui/`](ui). Run `node scripts/build-console.mjs` to embed it in the Node and Go runtimes. The Go gateway reports basic counters in the same console.

```sh
npm test
go test ./...
cargo test --workspace
```

Browser tests require Playwright and Chromium. The focused tests in `test/operations.test.mjs`, `test/receipt.test.mjs` and `test/wordpress.test.mjs` run without external services. See [WordPress checks](wordpress/README.md#acceptance-checks) for PHP and database validation.

The gateway and shared solver are [Apache-2.0](LICENSE). The WordPress plugin is [GPL-3.0-or-later](wordpress/proofpass/LICENSE).
