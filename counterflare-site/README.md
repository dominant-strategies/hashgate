# Counterflare Website (`counterflare-site`)

Standalone product website, live interactive v1 sandbox, economics modeler, network architecture schematics, 60-second config generator, and developer documentation for **Counterflare**.

Every module and architecture page carries explicit **`Built · v1`**, **`Built · v1 Lite`**, or **`Roadmap`** status labels matching the audited `counterflare` runtime (including HMAC-verified app sessions, `local-hmac` voucher simulation labeling, atomic 3-pool slot leases before settlement, expiring one-time `x402_queue` FIFO tickets, and opt-in explicitly paired `127.0.0.1:8402` Hardware Pass support).

## Run Locally

```sh
npm start
# Live at http://127.0.0.1:4020 (auto-picks next free port if 4020 is busy)

# Or run on a specific port:
npm start -- -p 8080
```

## Deploy to Vercel (Zero-Config)

`counterflare-site` runs out of the box on **Vercel Static Edge CDN + Node.js Serverless Functions** with zero external database or writable disk dependencies:

- **Option A — Import the monorepo root (`.`):** Import `0xalank/antiflare` in Vercel with default settings (`Root Directory: .`). Root [`vercel.json`](../vercel.json) and [`api/index.mjs`](../api/index.mjs) serve static assets from `counterflare-site/public/` at the edge and route dynamic pages, SEO feeds, and live HTTP `402` `/sandbox/*` + `/__counterflare/*` endpoints through the serverless handler.
- **Option B — Set `Root Directory` to `counterflare-site`:** Set Vercel Project `Root Directory` to `counterflare-site` (or run `npx vercel --prod` inside `counterflare-site/`). [`counterflare-site/vercel.json`](vercel.json) and [`counterflare-site/api/index.mjs`](api/index.mjs) configure everything automatically.

### Optional Vercel Environment Variables

| Variable | Purpose |
|---|---|
| `COUNTERFLARE_SECRET` | Seed used to derive deterministic HMAC keys (`cookieSecret`, `offerSecret`, `formTokenSecret`, `queueSecret`, `fastLaneSecret`) across serverless instances (defaults to `VERCEL_GIT_COMMIT_SHA` or demo seed). |
| `COUNTERFLARE_PAY_TO` | Quai Cyprus-1 `0x00...` payout address advertised in sandbox `402` challenges (defaults to a public Cyprus-1 demo address). |
| `PUBLIC_SITE_URL` | Canonical origin (e.g. `https://counterflare.dev`) used in `<link rel="canonical">`, OpenGraph URLs, `/robots.txt`, and `/sitemap.xml` (auto-detected from `x-forwarded-proto` + `x-forwarded-host` if unset). |

## Run Browser & Serverless E2E Tests

```sh
npm test
```

## What's Inside

- `src/server.mjs` — Standalone Node server hosting the multi-page site (`/`, `/products/*`, `/how-it-works`, `/network`, `/economics`, `/sandbox`, `/deploy`, `/docs`) and live `/sandbox/*` + `/__counterflare/*` endpoints backed by the hardened Counterflare engine (`vendor/counterflare-core.mjs`).
- `src/pages.mjs` — Server-rendered HTML with `Built · v0.1` / `Preview` / `Roadmap` status badges, honest comparison matrix, request lifecycle visualizer, and `x402_access` / `x402_verify` documentation.
- `public/app.js` & `public/styles.css` — Client controllers, interactive `#globe` and `#trust-stage` visualizers, live WASM sandbox runners, economics calculator, and config generator (requiring `COUNTERFLARE_COOKIE_SECRET` on serverless adapters).
- `public/fonts/` & `public/images/` — Self-hosted SIL OFL fonts (Archivo variable + IBM Plex Mono), WebP architectural schematics (`arch-*.webp`), lane cards (`lane-*.webp`), and `1200×630` OpenGraph card (`og-card.jpg`).
- `src/quai-logo.mjs` — Quai Network logo for the homepage "Powered by Quai Network" link and the OpenGraph card. Rebuild `og-card.jpg` from `assets/og-card-base.jpg` with `CHROME_BIN=/path/to/chrome node scripts/render-og.mjs` (needs Playwright).
- `vendor/` — Synced copy of hardened `counterflare` core (`counterflare-core.mjs`), `3.1 KB` `solver.wasm`, `<24 KB` `interstitial.html`, `widget.js`, `counterflare-fetch.mjs`, and `dashboard.html`.
