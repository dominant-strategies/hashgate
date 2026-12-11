import { BRAND_MARK_SVG, ICONS, STACK_LOGOS } from "./icons.mjs";
import { QUAI_LOGO_SVG } from "./quai-logo.mjs";

const I = ICONS;
const GITHUB_URL = process.env.COUNTERFLARE_GITHUB_URL ?? "https://github.com/0xalank/antiflare";

// Single source of truth for the seven perimeter modules across nav, rail, product pages, sandbox, and footer.
const PRODUCTS = [
  {
    slug: "form-verify",
    tab: "pg-turnstile",
    icon: "shield",
    name: "Form verify",
    status: "Built · v1",
    statusTone: "tag-proof",
    scope: "Sign-ups, logins & checkouts",
    headline: "Silent form checks, with zero puzzles.",
    blurb: "Drop one web component into any form. It clears a background WebAssembly proof and hands your server a single-use token.",
    lede: "Protect sign-up, login, and checkout endpoints with a first-party WebAssembly element served from your own domain—no third-party trackers, ad-blocker breakage, or image grids.",
    menu: "Silent form checks via <code>&lt;counterflare-verify&gt;</code>",
    features: [
      ["First-party delivery", "Served directly from /__counterflare/widget.js on your own origin, so strict privacy browsers and ad blockers never break your forms."],
      ["Single-use redemption", "Each x402_verify token binds to an atomic work fingerprint and expires after one POST to /__counterflare/verify."],
      ["Off-thread Web Worker", "Runs quai/scrypt-v1 inside a background Web Worker while visitors type (requires WebAssembly; scales with device CPU)."],
    ],
  },
  {
    slug: "bot-scoring",
    tab: "pg-bot",
    icon: "bot",
    name: "Traffic cost-shaping",
    status: "Built · v1",
    statusTone: "tag-proof",
    scope: "Self-selection & cohort isolation",
    headline: "Self-selecting offers that never lock out phones.",
    blurb: "Unpaid floods isolate to their own /24 subnet (capped at 4×) with 0 server RAM, while Express callers bid separately via EIP-1559.",
    lede: "Instead of guessing who is human or letting floods freeze mobile tabs on impossible puzzles, Counterflare isolates unpaid bursts by subnet and separates Standard browser access from the Express hardware/QUAI lane.",
    menu: "Self-selecting 402 offers &amp; subnet isolation",
    features: [
      ["Zero phone lockouts", "Unpaid 402 bounces allocate 0 server RAM (stateless HMAC offers) and isolate to the caller's /24 subnet within a 4× ceiling—leaving other visitors at 1×."],
      ["Trusted-proxy JA4 & ASN support", "Scores passive UA and header signals out of the box, and ingests X-JA4-Fingerprint / X-ASN-Type only when trustProxyHeaders is enabled."],
      ["EIP-1559 Express scaling", "Heavy ASIC and API demand scales only the Express Lane price—ASICs bid against ASICs, never against mobile browsers."],
    ],
  },
  {
    slug: "paid-apis",
    tab: "pg-api",
    icon: "api",
    name: "Paid APIs",
    status: "Built · v1",
    statusTone: "tag-proof",
    scope: "Keyless agent & API billing",
    headline: "Charge per call, with zero API keys.",
    blurb: "Monetize any endpoint over HTTP 402 without accounts or card minimums. Accept Standard work, paired Express desk-miner shares, or local-HMAC preview vouchers.",
    lede: "Turn any JSON route into a pay-per-request endpoint over standard HTTP 402, with configurable route classes so your SPA's own JSON routes keep working seamlessly.",
    menu: "Keyless HTTP 402 work, Hardware Pass &amp; vouchers",
    features: [
      ["Configurable route classes", "Separate public_static, interactive_app (HTML + SPA JSON routes), and metered_api endpoints so single-page apps never break."],
      ["Paired Hardware Pass & StratumX", "Pair @counterflare/fetch or an approved HTTPS origin with npx counterflare miner (127.0.0.1:8402) to clear Express shares submitted live to StratumX."],
      ["Atomic slot-reserved vouchers (Local-HMAC)", "Acquires an Express concurrency slot atomically before settling cumulative local-HMAC vouchers (onChainFunded: false; funded on-chain QUAI escrow on roadmap)."],
    ],
  },
  {
    slug: "post-gate-waf",
    tab: "pg-waf",
    icon: "waf",
    name: "Post-gate WAF (Lite)",
    status: "Built · v1 Lite",
    statusTone: "tag-proof",
    scope: "Core SQLi, XSS & traversal filter",
    headline: "Post-admission OWASP pattern filtering shielded from unpaid floods.",
    blurb: "Runs normalized SQLi, XSS, LFI, RCE, and SSRF pattern checks strictly after 402 admission so unpaid floods burn zero regex CPU.",
    lede: "Traditional proxies run regex inspection on every unauthenticated packet. Counterflare requires a valid session or 402 proof in RAM first, then runs a lightweight OWASP pattern filter on admitted traffic.",
    menu: "Post-gate SQLi, XSS, LFI, RCE &amp; SSRF filter",
    features: [
      ["Cheapest-first pipeline", "Unpaid L7 flood requests hit a lightweight RAM 402 challenge before pattern normalization or body inspection runs."],
      ["Normalized core ruleset", "Decodes multi-pass URL/HTML encoding and strips SQL block comments across 5 core SQLi, XSS, LFI, RCE, and SSRF signatures (lightweight filter, not a full CRS engine)."],
      ["Observe or enforce", "Audit rule matches silently in Observe mode via the loopback admin console before enabling active 403 blocking."],
    ],
  },
  {
    slug: "rate-limiting",
    tab: "pg-wait",
    icon: "rate",
    name: "Rate limiting",
    status: "Built · v1",
    statusTone: "tag-proof",
    scope: "Session grants & /24 subnet caps",
    headline: "Session rate grants paired with subnet abuse floors.",
    blurb: "Signed x402_access grant IDs step difficulty up on session spikes while per-/24 subnet budgets stop cookie-drop floods.",
    lede: "Counterflare meters each authenticated x402_access grant ID across renewals while enforcing a per-/24 IPv4 (and /56 IPv6) floor so attackers cannot reset limits by dropping cookies.",
    menu: "Signed x402_access grants + /24 subnet caps",
    features: [
      ["Immutable grant IDs (gid)", "Every settled proof mints a bounded request budget tied to an HMAC-signed x402_access grant ID preserved across renewals."],
      ["Cookie-drop protection", "Per-/24 IPv4 and /56 IPv6 request budgets step up difficulty and enforce 429 ceilings even when callers omit or discard cookies."],
      ["Economic throttling", "Exceeding a grant's per-minute quota invalidates the session and issues a fresh 402 challenge at a stepped-up tier."],
    ],
  },
  {
    slug: "auto-tls",
    tab: "pg-tls",
    icon: "tls",
    name: "Auto-TLS (Caddy)",
    status: "Built · Caddy v2",
    statusTone: "tag-proof",
    scope: "Caddy TLS 1.3, HTTP/3 & 0-RTT guard",
    headline: "Automated TLS 1.3 and HTTP/3 via Caddy v2, plus 0-RTT replay defense.",
    blurb: "Ships as a Caddy v2 HTTP module and Docker image for automatic Let's Encrypt TLS 1.3/HTTP/3, plus 425 early-data protection.",
    lede: "Deploy Counterflare inside Caddy v2 (or behind your existing reverse proxy) for automatic ACME certificates and HTTP/3 while rejecting replayed TLS 1.3 0-RTT early data on payment routes.",
    menu: "Caddy v2 ACME TLS 1.3, HTTP/3 &amp; 0-RTT guard",
    features: [
      ["Caddy v2 module & Dockerfile", "caddy/go.mod builds directly with xcaddy to pair Counterflare's gate with Caddy's automatic Let's Encrypt TLS 1.3 and HTTP/3."],
      ["425 Too Early guard", "Both Node and Go handlers reject TLS 1.3 0-RTT early data (Early-Data: 1) on any request carrying PAYMENT-SIGNATURE or mutating state."],
      ["Loopback admin console", "Inspect live counters and toggle Observe/Enforce at /__counterflare/dashboard, protected by loopback binding and a Bearer admin token."],
    ],
  },
  {
    slug: "waiting-room",
    tab: "pg-wait",
    icon: "waiting",
    name: "Waiting room & Express",
    status: "Built · v1",
    statusTone: "tag-proof",
    scope: "FIFO queue + Hardware Pass bypass",
    headline: "Hold traffic surges in a FIFO queue—or cut the line with a desk miner.",
    blurb: "Separates trusted session and Express reserves, enforces expiring one-time FIFO tickets, and lets explicitly paired local desk miners (127.0.0.1:8402) skip the line.",
    lede: "When viral traffic saturates your origin, Counterflare never freezes mobile phones on impossible hash puzzles. Browsers hold a one-time expiring FIFO ticket while verified app sessions and paired Hardware Pass users enter dedicated reserve pools.",
    menu: "Priority FIFO queue + Hardware Pass Express Lane",
    features: [
      ["Verified session & pre-surge reserve", "HMAC-verified app sessions (or trusted upstream assertions) and pre-surge x402_access grants hold a dedicated reserve pool isolated from paid Express load."],
      ["One-time expiring FIFO tickets", "Overflow browsers receive an expiring x402_queue ticket (jti + exp) with abandoned head-of-line eviction and strict single-use admission."],
      ["⚡ Paired Hardware Pass (127.0.0.1:8402)", "Opt-in user-paired origins connect via Chrome Local Network Access + terminal pairing token to solve Express shares under a global compute budget."],
    ],
  },
];

export const SITE_PAGES = [
  "/",
  "/products",
  ...PRODUCTS.map((p) => `/products/${p.slug}`),
  "/how-it-works",
  "/network",
  "/economics",
  "/sandbox",
  "/deploy",
  "/docs",
];

// Four Swiss technical schematics on /network
const ARCH_VIEWS = [
  {
    base: "arch-network",
    title: "Target edge & hidden origin (Roadmap)",
    sub: "Roadmap design: Anycast PoPs in front, a 2-hop blinded tunnel behind, and zero open origin ports.",
    alt: "Technical schematic of Counterflare target architecture: client traffic entering an Anycast Edge PoP, crossing two separated blinded tunnel relays, and reaching a sealed hidden origin server.",
    steps: [
      ["01 HTTP 402 gate (v1)", "Stateless HMAC 402 challenges in RAM; verified traffic enters."],
      ["02 Edge PoP (Roadmap)", "Verifies 402 proofs, serves signed cache, and runs post-gate filters."],
      ["03 2-hop tunnel (Roadmap)", "Hop 2 knows domain only; Hop 1 sees origin IP only."],
      ["04 Sealed origin", "Self-host on one VPS today; multi-hop relays on roadmap."],
    ],
  },
  {
    base: "arch-lanes",
    title: "Three self-selecting paths (v1)",
    sub: "Every caller sees the same HTTP 402 menu—browsers, desk miners, and AI agents self-select.",
    alt: "Technical schematic showing three client paths—web browser WebAssembly, local desktop hardware, and signed QUAI vouchers—clearing the Counterflare HTTP 402 gate.",
    steps: [
      ["01 Standard browser (v1)", "Fixed 1,024 H WASM lotto check -> paced x402_access + one-time FIFO queue."],
      ["02 Paired Hardware Pass (v1)", "Opt-in paired 127.0.0.1:8402 desk miner clears Express shares to skip the queue."],
      ["03 Local-HMAC vouchers (v1)", "Single-node local-HMAC channel preview (funded on-chain QUAI escrow on roadmap)."],
      ["04 Dedicated reserves", "Separate Standard, Express, and Verified-Session pools prevent cross-lane starvation."],
    ],
  },
  {
    base: "arch-dns",
    title: "Multi-operator Anycast DNS (Roadmap)",
    sub: "Roadmap design: Multi-ASN BGP Anycast paired with offline-signed multi-provider DNSSEC.",
    alt: "Global routing schematic showing five independent Anycast PoP nodes across continents with automatic BGP failover and offline DNSSEC signing.",
    steps: [
      ["01 Offline DNSSEC", "Publisher signs zone records offline for multi-operator serving."],
      ["02 Multi-ASN BGP", "Roadmap: staked operators announce shared Anycast prefixes."],
      ["03 Route failover", "Roadmap: BGP withdraws offline PoPs; self-host DNS today."],
      ["04 Zero lock-in", "Keep your own registrar, DNS keys, and TLS certificates."],
    ],
  },
  {
    base: "arch-flywheel",
    title: "Workshare & bandwidth settlement",
    sub: "v1 live StratumX share submission today, plus roadmap BandwidthEscrow operator payouts.",
    alt: "Protocol settlement schematic showing incoming hash proofs and vouchers verified at the edge and settling into publisher wallets and node-operator payouts.",
    steps: [
      ["01 Work & API proofs", "Callers attach quai/scrypt-v1 work proofs or channel vouchers."],
      ["02 Local verification", "Proxy verifies proofs in RAM with 0 ms blockchain wait."],
      ["03 Publisher wallet", "StratumX submits qualifying shares to your Cyprus-1 payTo key."],
      ["04 Escrow (Roadmap)", "Planned BandwidthEscrow contract for multi-operator CDN payouts."],
    ],
  },
];

const FAQ_ITEMS = [
  {
    q: "Do normal visitors ever need an ASIC or wallet, even during a massive traffic surge?",
    a: "No. Standard browser difficulty stays capped so mobile phones never freeze on impossible puzzles. When real admitted traffic saturates your origin, overflow Standard browsers enter a priority FIFO Waiting Room with expiring one-time tickets and abandoned head-of-line recovery—while visitors who opt in and explicitly pair a $99 desk miner (npx counterflare miner on 127.0.0.1:8402 via Chrome Local Network Access) can choose the Express Lane to skip the line and submit StratumX shares to your wallet. Browsers without WebAssembly (iOS Lockdown Mode) automatically fall back to a low-rate 3-second delayed ticket.",
  },
  {
    q: "What is built and shipping in Counterflare v1 today versus on the decentralized roadmap?",
    a: "Built & shipping in v1 (Node.js & Go + Caddy v2): stateless HMAC 402 offers (0 RAM per unpaid 402), 3-offer self-selection (Standard 1,024 H lotto session, Express share-grade work + explicitly paired 127.0.0.1:8402 Hardware Pass bridge with global compute budget, and local-HMAC simulation channel vouchers), atomic slot acquisition before settlement across 3 separate budgets (Standard, Express, and HMAC-verified Trusted App Sessions), expiring one-time FIFO Waiting Room tickets with abandoned head-of-line eviction, configurable route classes (public_static, interactive_app, metered_api), <counterflare-verify> form widget, 5-rule post-gate OWASP filter, FCrDNS verified search-bot pass-through + OpenGraph 402 meta preservation, live StratumX share client, and spendable Cyprus-1 keypair generation. Roadmap (architecture spec, not yet deployed): funded on-chain QUAI/Qi escrow & voucher redemption, multi-ASN BGP Anycast, 2-hop blinded origin tunnels, and slashable CDN caching.",
  },
  {
    q: "How will origin IP privacy work in self-hosted v1 versus the roadmap tunnel network?",
    a: "In v1, Counterflare runs as a reverse proxy on your own server, VPS, or edge worker—so if you run it on the same box as your origin, that VPS IP is public (place it on a separate front VPS or WireGuard hop to shield your backend IP today). Our roadmap x402-tunnel design automates a 2-hop split-trust relay so neither hop sees both your domain and origin IP.",
  },
  {
    q: "Do I need specialized hardware or an existing Quai wallet to deploy Counterflare?",
    a: "No. Run npx counterflare demo or deploy via Docker, Caddy, Next.js, Cloudflare Workers, or Express on your own server. If you omit payTo, Counterflare grinds a real spendable secp256k1 Cyprus-1 keypair and saves it to .counterflare-wallet.json (chmod 0600).",
  },
];

// Illustrations for the product rail and product detail headers, in PRODUCTS order.
const PRODUCT_ART = [
  `<div class="art-card art-widget">
    <span class="art-check">${I.check}</span>
    <div><strong>Verified</strong><small>92 ms · 128 hashes</small></div>
    <span class="art-brand">Counterflare</span>
  </div>
  <div class="art-chip mono">x402_verify=<b>9f2c…e1</b></div>`,
  `<div class="art-card art-rows">
    <div class="art-row"><span>Firefox · home ISP</span><i class="art-meter"><b style="--mw:12%"></b></i><span class="mono proof">×1</span></div>
    <div class="art-row"><span>curl · VPN</span><i class="art-meter"><b style="--mw:30%"></b></i><span class="mono">×4</span></div>
    <div class="art-row"><span>GPTBot · AWS</span><i class="art-meter hot"><b style="--mw:92%"></b></i><span class="mono flare">×16</span></div>
  </div>`,
  `<div class="art-card art-log mono">
    <div><span>POST /v1/search</span><span class="flare">402</span><span>4 ms</span></div>
    <div><span>QUAI voucher</span><span class="voucher">0 H</span><span>—</span></div>
    <div><span>POST /v1/search</span><span class="proof">200</span><span>11 ms</span></div>
  </div>`,
  `<div class="art-card art-funnel">
    <div><span>Incoming flood</span><span class="mono">50,000/s</span></div><i class="art-meter hot"><b style="--mw:100%"></b></i>
    <div><span>Stopped in RAM</span><span class="mono">99.4%</span></div><i class="art-meter"><b style="--mw:94%"></b></i>
    <div><span>OWASP inspected</span><span class="mono proof">0.6%</span></div><i class="art-meter ok"><b style="--mw:9%"></b></i>
  </div>`,
  `<div class="art-card art-steps">
    <svg viewBox="0 0 220 84" aria-hidden="true"><path class="step-line" d="M4 72H56V58H108V40H160V14H216" fill="none" stroke="currentColor" stroke-width="2"/><g class="art-dots"><circle cx="56" cy="72" r="3"/><circle cx="108" cy="58" r="3"/><circle cx="160" cy="40" r="3"/><circle class="dot-top" cx="216" cy="14" r="3.5"/></g></svg>
    <div class="art-axis mono"><span>256 H</span><span>gid 7c1e</span><span class="flare">4,096 H</span></div>
  </div>`,
  `<div class="art-card art-cert">
    <div class="art-cert-head">${I.tls}<strong>app.example.com</strong></div>
    <div class="art-kv mono"><span>Protocol</span><span>TLS 1.3 · h3</span></div>
    <div class="art-kv mono"><span>Issuer</span><span>Let's Encrypt</span></div>
    <div class="art-kv mono"><span>0-RTT replay</span><span class="flare">425 Blocked</span></div>
  </div>`,
  `<div class="art-card art-queue">
    <div class="art-slots"><span class="slot on">slot 1 · active</span><span class="slot on">slot 2 · active</span></div>
    <div class="art-waiting"><span>#3</span><span>#4</span><span>#5</span><small>queued · retry 3s</small></div>
  </div>`,
];

function escapeAttr(s) {
  return String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

function crumbsHtml(trail) {
  const parts = [`<span class="kicker-sq" aria-hidden="true"></span><a href="/">Counterflare</a>`];
  for (let i = 0; i < trail.length; i++) {
    const [label, href] = trail[i];
    parts.push(`<span class="crumb-sep" aria-hidden="true">/</span>`);
    if (href && i < trail.length - 1) parts.push(`<a href="${href}">${label}</a>`);
    else parts.push(`<span aria-current="page">${label}</span>`);
  }
  return `<nav class="crumbs mono" aria-label="Breadcrumb">${parts.join("")}</nav>`;
}

function marqueeItemsHtml() {
  return STACK_LOGOS.map(
    (item) => `<li class="stack-item"><span class="stack-svg">${item.svg}</span><span>${item.name}</span></li>`,
  ).join("");
}

function megaItem({ href, icon, title, text, jumpTab, jumpViz, external }) {
  const data = jumpTab ? ` data-jump-tab="${jumpTab}"` : jumpViz !== undefined ? ` data-jump-viz="${jumpViz}"` : "";
  const target = external ? ` target="_blank" rel="noopener"` : "";
  return `<a class="mega-item" href="${href}"${data}${target}>
    <span class="mega-icon">${I[icon]}</span>
    <span class="mega-text"><strong>${title}${external ? ` ${I.external}` : ""}</strong><small>${text}</small></span>
  </a>`;
}

function headerHtml(activePath = "/") {
  const isProducts = activePath === "/products" || activePath.startsWith("/products/");
  const isNetwork = activePath === "/network";
  const isHow = activePath === "/how-it-works";
  const isDocs = activePath === "/docs" || activePath === "/deploy";
  const isEcon = activePath === "/economics";

  const productItems = PRODUCTS.map((p) =>
    megaItem({ href: `/products/${p.slug}`, icon: p.icon, title: p.name, text: p.menu }),
  );

  return `<a class="skip" href="#main">Skip to content</a>
<div class="announce">
  <div class="announce-in">
    <span>Counterflare v1 · Open-source HTTP 402 gate, FIFO Waiting Room &amp; Hardware Pass Express Lane (Apache-2.0) — $0 software license.</span>
    <a href="/docs#status">See what's built vs. roadmap →</a>
  </div>
</div>

<header class="site-header" id="site-header">
  <div class="header-in">
    <a href="/" class="brand" aria-label="Counterflare home">
      <span class="brand-mark">${BRAND_MARK_SVG}</span>
      <span class="brand-word">Counterflare</span>
    </a>

    <nav class="nav-links" aria-label="Primary">
      <div class="nav-dropdown" data-dropdown>
        <button class="nav-trigger${isProducts ? " active" : ""}" type="button" aria-expanded="false">Products <span class="chev">${I.chevron}</span></button>
        <div class="mega mega-wide">
          <div class="mega-cols">
            <div class="mega-list">${productItems.slice(0, 4).join("")}</div>
            <div class="mega-list">
              ${productItems.slice(4).join("")}
              <a class="mega-all" href="/products">View all 7 modules ${I.arrowRight}</a>
            </div>
            <div class="mega-spot">
              <p class="mega-spot-title">Try Counterflare locally</p>
              <p>Live WebAssembly Scrypt proofs and post-gate OWASP checks on your machine.</p>
              <div class="mega-cmd mono"><span>$</span> npx counterflare demo</div>
              <a class="btn btn-flare btn-sm" href="/sandbox">Open live sandbox</a>
            </div>
          </div>
        </div>
      </div>

      <div class="nav-dropdown" data-dropdown>
        <button class="nav-trigger${isNetwork ? " active" : ""}" type="button" aria-expanded="false">Network <span class="chev">${I.chevron}</span></button>
        <div class="mega">
          <div class="mega-grid">
            ${megaItem({ href: "/network", icon: "dns", title: "Multi-ASN Anycast DNS", text: "Offline RFC 8901 DNSSEC across staked operators", jumpViz: 2 })}
            ${megaItem({ href: "/network", icon: "cdn", title: "Verified edge CDN", text: "RAM/NVMe cache with slashable receipt proofs", jumpViz: 0 })}
            ${megaItem({ href: "/network", icon: "tunnel", title: "2-hop blinded tunnels", text: "Zero open ports; neither hop sees IP + domain", jumpViz: 0 })}
            ${megaItem({ href: "/network", icon: "quai", title: "Quai settlement", text: "Async workshares &amp; bandwidth escrow payouts", jumpViz: 3 })}
          </div>
        </div>
      </div>

      <div class="nav-dropdown" data-dropdown>
        <button class="nav-trigger${isHow ? " active" : ""}" type="button" aria-expanded="false">How it works <span class="chev">${I.chevron}</span></button>
        <div class="mega">
          <div class="mega-grid">
            ${megaItem({ href: "/how-it-works", icon: "bolt", title: "Request lifecycle", text: "Step through a request arriving at the perimeter" })}
            ${megaItem({ href: "/#trust", icon: "tunnel", title: "Trust-minimized edge", text: "No single-vendor MITM, DNS lock-in, or kill switch" })}
            ${megaItem({ href: "/#everyone-pays", icon: "shield", title: "DDoS &amp; bot protection", text: "Filter floods &amp; meter bots with zero intermediaries" })}
            ${megaItem({ href: "/how-it-works#compare", icon: "waf", title: "Side-by-side comparison", text: "Feature &amp; trust comparison vs. centralized CDNs" })}
          </div>
        </div>
      </div>

      <div class="nav-dropdown" data-dropdown>
        <button class="nav-trigger${isDocs ? " active" : ""}" type="button" aria-expanded="false">Developers <span class="chev">${I.chevron}</span></button>
        <div class="mega mega-narrow">
          <div class="mega-list">
            ${megaItem({ href: "/docs", icon: "book", title: "Documentation", text: "Quickstart, CLI, Caddyfile, widget &amp; paid APIs" })}
            ${megaItem({ href: "/deploy", icon: "terminal", title: "Config generator", text: "Copy-paste Docker, Caddy, Next.js &amp; Worker configs" })}
            ${megaItem({ href: GITHUB_URL, icon: "github", title: "GitHub repository", text: "Apache-2.0 source code, issues &amp; releases", external: true })}
            ${megaItem({ href: "/__counterflare/dashboard", icon: "rate", title: "Observe console", text: "Live local admin UI inside this server", external: true })}
            ${megaItem({ href: "/.well-known/x402", icon: "api", title: "/.well-known/x402", text: "Live x402 payment discovery manifest", external: true })}
          </div>
        </div>
      </div>

      <a class="nav-direct${isEcon ? " active" : ""}" href="/economics"${isEcon ? ' aria-current="page"' : ""}>Economics</a>
      <a class="nav-direct${activePath === "/docs" ? " active" : ""}" href="/docs"${activePath === "/docs" ? ' aria-current="page"' : ""}>Docs</a>
    </nav>

    <div class="nav-actions">
      <a class="nav-text" href="/sandbox">Live sandbox</a>
      <a class="nav-gh" href="${GITHUB_URL}" target="_blank" rel="noopener" aria-label="View Counterflare on GitHub" title="Open-source on GitHub">${I.github}</a>
      <a class="btn btn-flare btn-sm" href="/deploy">Deploy in 60s</a>
      <button class="menu-btn" id="menu-btn" type="button" aria-expanded="false" aria-controls="mobile-nav" aria-label="Open menu">
        <span class="menu-open">${I.menu}</span><span class="menu-close">${I.close}</span>
      </button>
    </div>
  </div>

  <nav class="mobile-nav" id="mobile-nav" aria-label="Mobile" hidden>
    <div class="mobile-group">
      <p>Products</p>
      <a href="/products">All 7 modules</a>
      ${PRODUCTS.map((p) => `<a href="/products/${p.slug}">${p.name}</a>`).join("")}
    </div>
    <div class="mobile-group">
      <p>Explore</p>
      <a href="/how-it-works">How it works</a>
      <a href="/network">Network &amp; FAQ</a>
      <a href="/economics">Economics</a>
      <a href="/sandbox">Live sandbox</a>
      <a href="/deploy">Deploy</a>
      <a href="/docs">Docs</a>
      <a href="${GITHUB_URL}" target="_blank" rel="noopener">GitHub (Apache-2.0)</a>
    </div>
    <div class="mobile-ctas">
      <a class="btn btn-line" href="/sandbox">Live sandbox</a>
      <a class="btn btn-flare" href="/deploy">Deploy in 60s</a>
    </div>
  </nav>
</header>`;
}

function footerHtml() {
  return `<footer class="site-footer">
  <div class="footer-top">
    <div class="footer-brand">
      <a href="/" class="brand" aria-label="Counterflare home">
        <span class="brand-mark">${BRAND_MARK_SVG}</span>
        <span class="brand-word">Counterflare</span>
      </a>
      <p>Open-source HTTP 402 perimeter proxy: silent browser verification, dynamic bot pricing, OWASP WAF, and keyless paid APIs.</p>
      <a class="status-link" href="/__counterflare/stats" target="_blank" rel="noopener"><span class="live-dot"></span>Sandbox node active</a>
    </div>
    <nav class="footer-cols" aria-label="Footer">
      <div class="footer-col">
        <p class="footer-h">Products</p>
        ${PRODUCTS.map((p) => `<a href="/products/${p.slug}">${p.name}</a>`).join("")}
      </div>
      <div class="footer-col">
        <p class="footer-h">Network</p>
        <a href="/how-it-works">Request lifecycle</a>
        <a href="/#everyone-pays">Client paths</a>
        <a href="/network">Anycast &amp; 2-hop privacy</a>
        <a href="/economics">Economics &amp; node yield</a>
        <a href="/how-it-works#compare">Comparison</a>
      </div>
      <div class="footer-col">
        <p class="footer-h">Developers</p>
        <a href="/docs">Documentation</a>
        <a href="/deploy">Config generator</a>
        <a href="/sandbox">Live sandbox</a>
        <a href="${GITHUB_URL}" target="_blank" rel="noopener">GitHub repository</a>
        <a href="/__counterflare/dashboard" target="_blank" rel="noopener">Observe console</a>
        <a href="/.well-known/x402" target="_blank" rel="noopener">/.well-known/x402</a>
      </div>
    </nav>
  </div>
  <div class="footer-bottom">
    <p>© 2026 Counterflare · Apache-2.0 · Built on x402 <code>work</code> &amp; <code>channel</code>.</p>
    <p>Zero tracking cookies. Zero CAPTCHA puzzles. Zero lock-in.</p>
  </div>
</footer>`;
}

function headHtml({ title, description, pathname = "/", siteOrigin = "https://counterflare.dev", ogType = "website", jsonLd }) {
  const canonical = `${siteOrigin}${pathname}`;
  const ogImage = `${siteOrigin}/images/og-card.jpg`;
  const keywords = "Counterflare, HTTP 402 proxy, x402 work, open source bot protection, CAPTCHA alternative, self-hosted OWASP WAF, keyless paid APIs, AI crawler monetization, Quai Network, DDoS protection";
  return `<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeAttr(title)}</title>
  <meta name="description" content="${escapeAttr(description)}" />
  <meta name="keywords" content="${escapeAttr(keywords)}" />
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1" />
  <meta name="author" content="Counterflare" />
  <meta name="theme-color" content="#ffffff" />
  <link rel="canonical" href="${escapeAttr(canonical)}" />
  <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
  <link rel="manifest" href="/manifest.webmanifest" />

  <meta property="og:type" content="${ogType}" />
  <meta property="og:site_name" content="Counterflare" />
  <meta property="og:locale" content="en_US" />
  <meta property="og:url" content="${escapeAttr(canonical)}" />
  <meta property="og:title" content="${escapeAttr(title)}" />
  <meta property="og:description" content="${escapeAttr(description)}" />
  <meta property="og:image" content="${escapeAttr(ogImage)}" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:image:alt" content="Counterflare — Web &amp; DDoS protection that pays you." />

  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeAttr(title)}" />
  <meta name="twitter:description" content="${escapeAttr(description)}" />
  <meta name="twitter:image" content="${escapeAttr(ogImage)}" />
  <meta name="twitter:image:alt" content="Counterflare — Web &amp; DDoS protection that pays you." />

  <link rel="preload" href="/fonts/archivo-var.woff2" as="font" type="font/woff2" crossorigin />
  <link rel="stylesheet" href="/styles.css" />
  ${jsonLd ? `<script type="application/ld+json">${JSON.stringify(jsonLd)}</script>` : ""}
</head>`;
}

function shellHtml({ title, description, pathname, siteOrigin, ogType, jsonLd, bodyClass = "", mainClass = "", body, extraScripts = "" }) {
  return `<!doctype html>
<html lang="en">
${headHtml({ title, description, pathname, siteOrigin, ogType, jsonLd })}
<body${bodyClass ? ` class="${bodyClass}"` : ""}>
${headerHtml(pathname)}

<div class="frame">
<main id="main"${mainClass ? ` class="${mainClass}"` : ""}>
${body}
</main>

${footerHtml()}
</div>

${extraScripts}
<script type="module" src="/app.js"></script>
</body>
</html>`;
}

function consoleHtml(label, id, placeholder, extraClass = "") {
  return `<div class="console ${extraClass}">
    <div class="console-bar"><span class="console-dots" aria-hidden="true"><i></i><i></i><i></i></span><span class="console-label">${label}</span></div>
    <pre class="console-out" id="${id}" aria-live="polite">${placeholder}</pre>
  </div>`;
}

function productCardHtml(p, i) {
  return `<li class="pcard">
    <a class="pcard-link" href="/products/${p.slug}">
      <div class="pcard-art" aria-hidden="true">${PRODUCT_ART[i]}</div>
      <div class="pcard-body">
        <div class="pcard-title"><span class="pcard-icon">${I[p.icon]}</span><h3>${p.name}</h3><span class="pcard-go">${I.arrowRight}</span></div>
        <p>${p.blurb}</p>
        <div class="pcard-meta"><p class="pcard-scope mono">${p.scope}</p><span class="tag tag-sm ${p.statusTone}">${p.status}</span></div>
      </div>
    </a>
  </li>`;
}

function compareSectionHtml() {
  return `<section class="band" id="compare" aria-labelledby="compare-title">
    <div class="band-in">
      <div class="head-center">
        <h2 id="compare-title">How Counterflare stacks up.</h2>
        <p>Honest comparison of Counterflare v1's self-hosted HTTP 402 gate &amp; Express Lane (plus decentralized network roadmap) against centralized cloud CDNs and hash-burn PoW proxies.</p>
      </div>
    </div>
    <div class="table-wrap">
      <table class="cmp">
        <thead>
          <tr>
            <th scope="col">Capability</th>
            <th scope="col" class="hl">Counterflare (v1 + Roadmap)</th>
            <th scope="col">Cloudflare Pro / Business / Ent</th>
            <th scope="col">Hash-burn PoW (e.g. Anubis)</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Software license &amp; hosting</th>
            <td class="hl"><span class="mark yes">${I.check}</span>$0 Apache-2.0 software (you pay your own VPS/host)</td>
            <td><span class="mark part">$</span>$20–$5,000+/mo plans (includes global Anycast CDN)</td>
            <td><span class="mark yes">${I.check}</span>$0 open-source PoW proxy (you pay your own VPS)</td>
          </tr>
          <tr>
            <th scope="row">Traffic &amp; surge monetization</th>
            <td class="hl"><span class="mark yes">${I.check}</span>Built (v1): StratumX lotto headers + paired Hardware Pass (local-HMAC vouchers in v1; on-chain QUAI escrow on roadmap)</td>
            <td><span class="mark part">~</span>Pay Per Crawl (closed beta) / paid add-ons</td>
            <td><span class="mark no">${I.cross}</span>Hashes burned with $0 return to publisher</td>
          </tr>
          <tr>
            <th scope="row">Form &amp; browser verification</th>
            <td class="hl"><span class="mark yes">${I.check}</span>Built (v1): &lt;24 KB 402 page + <code>&lt;counterflare-verify&gt;</code> + no-WASM fallback</td>
            <td><span class="mark yes">${I.check}</span>Turnstile widget + managed challenges</td>
            <td><span class="mark part">~</span>Full-page interstitial only (no form widget)</td>
          </tr>
          <tr>
            <th scope="row">Traffic surges &amp; bot steering</th>
            <td class="hl"><span class="mark yes">${I.check}</span>Built (v1): Fixed phone puzzle + FIFO queue + Express skip-the-line</td>
            <td><span class="mark yes">${I.check}</span>ML + TLS JA4 + paid Waiting Room add-on</td>
            <td><span class="mark part">~</span>High difficulty locks out mobile phones</td>
          </tr>
          <tr>
            <th scope="row">WAF, TLS &amp; route classes</th>
            <td class="hl"><span class="mark part">~</span>Built (v1): 5-rule post-gate filter, Caddy TLS, SPA route classes</td>
            <td><span class="mark yes">${I.check}</span>Full managed CRS WAF &amp; L3/L4 DDoS</td>
            <td><span class="mark no">${I.cross}</span>Not included</td>
          </tr>
          <tr>
            <th scope="row">Origin IP &amp; TLS privacy</th>
            <td class="hl"><span class="mark part">~</span>Self-host TLS today · 2-hop blinded tunnel is <b>Roadmap</b></td>
            <td><span class="mark part">~</span>Hides origin IP from public, but vendor sees plaintext</td>
            <td><span class="mark no">${I.cross}</span>Proxy VPS IP is public</td>
          </tr>
          <tr>
            <th scope="row">Global Anycast &amp; L3/L4 DDoS</th>
            <td class="hl"><span class="mark part">~</span><b>Roadmap</b> (v1 relies on your host's upstream bandwidth)</td>
            <td><span class="mark yes">${I.check}</span>300+ city Anycast network &amp; Tbps L3/L4 scrubbing</td>
            <td><span class="mark no">${I.cross}</span>Single-server / upstream host capacity</td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>`;
}

function closingCtaHtml() {
  return `<section class="band cta" aria-labelledby="cta-title">
    <div class="band-in head-center">
      <h2 id="cta-title">Try Counterflare for free.</h2>
      <p>$0 open-source software under Apache-2.0. No vendor account, no subscriptions, and no feature paywalls—run it on your laptop or VPS in 60 seconds.</p>
      <div class="cmd">
        <span class="cmd-prompt" aria-hidden="true">$</span>
        <code>npx counterflare demo</code>
        <button class="copy-btn" type="button" data-copy="npx counterflare demo" aria-label="Copy command">${I.copy}<span>Copy</span></button>
      </div>
      <div class="cta-btns">
        <a class="btn btn-flare btn-lg" href="/deploy">Deploy for free</a>
        <a class="btn btn-line btn-lg" href="/docs">Read the docs</a>
      </div>
    </div>
  </section>`;
}

// Shared playground panes used both on /sandbox and on individual /products/:slug pages.
function playgroundPaneHtml(tab, active = false) {
  const cls = `tab-pane${active ? " active" : ""}`;
  switch (tab) {
    case "pg-turnstile":
      return `<div class="${cls}" id="pg-turnstile" role="tabpanel">
        <div class="pg-explain">
          <p class="pg-kicker mono">First-party Web Component</p>
          <h3>Silent form verification</h3>
          <p>Drop <code>&lt;counterflare-verify&gt;</code> into login, sign-up, or checkout forms. Hosted from your own domain, ad-blocker safe, and redeemed once on your server.</p>
          <form class="pg-form" id="pg-signup-form">
            <label class="field"><span>Work email</span>
              <input type="email" name="email" value="founder@acme.dev" required />
            </label>
            <counterflare-verify id="pg-widget"></counterflare-verify>
            <button class="btn btn-ink" type="submit" id="pg-form-submit">Create account</button>
          </form>
        </div>
        ${consoleHtml("POST /__counterflare/verify", "pg-form-out", "Widget clears a background check and injects x402_verify. Submit to verify on the server.", "tall")}
      </div>`;
    case "pg-bot":
      return `<div class="${cls}" id="pg-bot" role="tabpanel">
        <div class="pg-explain">
          <p class="pg-kicker mono">Passive Signals + Trusted Proxy</p>
          <h3>Traffic cost-shaping</h3>
          <p>Scores passive User-Agent and header signals out of the box (plus upstream <code>JA4</code>/<code>ASN</code> headers when <code>trustProxyHeaders</code> is enabled) to step work cost up <code>4×–64×</code>.</p>
          <div class="btn-row">
            <button class="btn btn-ink" id="btn-inspect-me" type="button">Score my browser</button>
            <button class="btn btn-line" id="btn-inspect-scraper" type="button">Simulate proxy-tagged GPTBot</button>
          </div>
        </div>
        ${consoleHtml("GET /__counterflare/bot-inspect", "pg-bot-out", "Compare your direct browser assessment against a simulated trusted-proxy crawler.", "tall")}
      </div>`;
    case "pg-api":
      return `<div class="${cls}" id="pg-api" role="tabpanel">
        <div class="pg-explain">
          <p class="pg-kicker mono">HTTP 402 Micropayments</p>
          <h3>Keyless paid APIs</h3>
          <p>Bill AI agents and external callers per request without API keys, OAuth accounts, or card minimums while enforcing JSON payload rules.</p>
          <div class="btn-row">
            <button class="btn btn-ink" id="btn-api-work" type="button">Pay with browser work</button>
            <button class="btn btn-line" id="btn-api-fast" type="button">Pay with local-HMAC voucher (preview)</button>
          </div>
          <p class="note">v1 <code>channel</code> vouchers use a single-node local-HMAC simulation (<code>QUAI-LOCAL-VOUCHER</code>); funded on-chain QUAI escrow is on the roadmap.</p>
        </div>
        ${consoleHtml("POST /sandbox/api/search", "pg-api-out", "Call POST /sandbox/api/search using browser Scrypt work or a zero-hash local-HMAC preview voucher.", "tall")}
      </div>`;
    case "pg-waf":
      return `<div class="${cls}" id="pg-waf" role="tabpanel">
        <div class="pg-explain">
          <p class="pg-kicker mono">Post-Admission OWASP Engine</p>
          <h3>Flood-shielded application firewall</h3>
          <p>SQLi, XSS, path-traversal, RCE, and SSRF rules run strictly after 402 admission—keeping firewall CPU untouched during unauthenticated floods.</p>
          <div class="btn-row">
            <button class="btn btn-line btn-sm" data-waf="clean" type="button">Clean query</button>
            <button class="btn btn-line btn-sm" data-waf="sqli" type="button">SQL injection</button>
            <button class="btn btn-line btn-sm" data-waf="xss" type="button">XSS</button>
            <button class="btn btn-line btn-sm" data-waf="lfi" type="button">Path traversal</button>
          </div>
        </div>
        ${consoleHtml("GET /sandbox/waf-test", "pg-waf-out", "Pick a payload preset to clear 402 admission and test OWASP inspection.", "tall")}
      </div>`;
    case "pg-wait":
      return `<div class="${cls}" id="pg-wait" role="tabpanel">
        <div class="pg-explain">
          <p class="pg-kicker mono">FIFO Waiting Room + Hardware Pass</p>
          <h3>Queue overflow—or cut the line</h3>
          <p>When Standard slots fill up, Browser #3 receives a signed <code>x402_queue</code> FIFO ticket instead of an impossible puzzle—while Desk Miner #4 (<code>127.0.0.1:8402</code>) solves an Express share to skip straight in.</p>
          <button class="btn btn-ink" id="btn-wait-burst" type="button">Simulate surge + Hardware Pass bypass</button>
        </div>
        ${consoleHtml("POST /sandbox/waiting-room-test", "pg-wait-out", "Fills 2 Standard slots, queues Browser #3 in FIFO, and cuts the line with an Express Hardware Pass.", "tall")}
      </div>`;
    case "pg-tls":
      return `<div class="${cls}" id="pg-tls" role="tabpanel">
        <div class="pg-explain">
          <p class="pg-kicker mono">ACME TLS 1.3 &amp; Live Telemetry</p>
          <h3>Auto-TLS, 0-RTT guard &amp; observe UI</h3>
          <p>Automated Let's Encrypt TLS 1.3, HTTP/3, and <code>425</code> 0-RTT replay defense. Roll out safely in observe mode, then flip to enforce in one click.</p>
          <a class="btn btn-ink" href="/__counterflare/dashboard" target="_blank" rel="noopener">Open observe console ${I.external}</a>
        </div>
        ${consoleHtml("GET /__counterflare/stats", "pg-stats-out", "Loading live node telemetry…", "tall")}
      </div>`;
    default:
      return "";
  }
}

// ----------------------------------------------------------------------------
// Trust: the same three scenes played on a single CDN vendor (left) and on
// Counterflare's independent edges (right). public/app.js animates packets
// along the [data-p] paths and flips data-scene / data-phase on the stage.
// ----------------------------------------------------------------------------
const TRUST_SCENES = [
  {
    id: "uptime",
    icon: "dns",
    title: "Nameservers &amp; uptime",
    old: "Vendor-locked nameservers and one control plane: a single bad config push takes every site offline at once.",
    new: "Self-host with your own DNS today; target roadmap adds multi-ASN BGP Anycast so traffic reroutes around failed PoPs.",
  },
  {
    id: "privacy",
    icon: "tunnel",
    title: "Origin IP &amp; TLS privacy",
    old: "The vendor terminates TLS, so one company sees your plaintext traffic and your origin IP.",
    new: "Terminate TLS on your own host today; target roadmap adds 2-hop blinded relays so no single relay node sees both IP and domain.",
  },
  {
    id: "billing",
    icon: "quai",
    title: "Integrity &amp; billing",
    old: "An opaque bot score lets scrapers through, blocks VPN users, and bills you for the bandwidth.",
    new: "Open Apache-2.0 code verifies an HTTP 402 proof or voucher per session/call, crediting workshares to your wallet.",
  },
];

const TR_GLYPH = {
  browser: '<rect x="2.5" y="4" width="15" height="12" rx="2.2"/><path d="M2.5 7.8H17.5M5.2 5.9H5.21M7.4 5.9H7.41"/>',
  phone: '<rect x="5.5" y="2.5" width="9" height="15" rx="2.2"/><path d="M9 14.5H11"/>',
  bot: '<rect x="3.5" y="6.2" width="13" height="10" rx="2.6"/><path d="M10 3V6.2M7.5 10.4H7.51M12.5 10.4H12.51M7.3 13.5H12.7"/>',
  agent: '<rect x="2.8" y="3.8" width="14.4" height="12.4" rx="2.3"/><path d="M6.2 8L8.8 10.2L6.2 12.4M10.4 12.5H13.8"/>',
  cloud: '<path d="M6.2 15.5H14.4A3.3 3.3 0 0 0 14.9 8.9A5 5 0 0 0 5.3 9.8A2.9 2.9 0 0 0 6.2 15.5Z"/>',
  server: '<rect x="3.5" y="3.5" width="13" height="5.6" rx="1.6"/><rect x="3.5" y="10.9" width="13" height="5.6" rx="1.6"/><path d="M6.6 6.3H6.61M6.6 13.7H6.61"/>',
  relay: '<circle cx="4.6" cy="10" r="2.2"/><circle cx="15.4" cy="10" r="2.2"/><path d="M6.8 10H13.2" stroke-dasharray="2 2"/>',
  lock: '<rect x="4.2" y="9" width="11.6" height="8" rx="2.2"/><path d="M6.8 9V6.4A3.2 3.2 0 0 1 13.2 6.4V9"/>',
  eye: '<path d="M2.5 10C4.4 6.7 7 5 10 5S15.6 6.7 17.5 10C15.6 13.3 13 15 10 15S4.4 13.3 2.5 10Z"/><circle cx="10" cy="10" r="2.3"/>',
  cross: '<path d="M6 6L14 14M14 6L6 14"/>',
  score: '<path d="M7.4 7.6A2.6 2.6 0 1 1 10.9 10C10.2 10.4 10 10.9 10 11.7"/><path d="M10 14.6H10.01"/>',
};

function trGlyph(name, x, y, size, attrs = "") {
  const k = size / 20;
  return `<g class="tr-g" transform="translate(${x - size / 2} ${y - size / 2}) scale(${k})" stroke-width="${(1.65 / k).toFixed(2)}"${attrs}>${TR_GLYPH[name]}</g>`;
}

// A column label; `scene` limits it to one scene, `tone` colours it, and
// `short` swaps in a narrower label on phones where the diagram shrinks.
function trHead(x, text, scene = "", tone = "", short = "") {
  const label = (cls, t) => `<text class="tr-h${tone ? ` ${tone}` : ""}${cls}" x="${x}" y="28"${scene ? ` data-for="${scene}"` : ""}>${t}</text>`;
  return short ? label(" tr-long", text) + label(" tr-short", short) : label("", text);
}

const TR_ROWS = [80, 140, 200, 260];
const TR_CLIENTS = ["browser", "phone", "bot", "agent"];
const TR_CLIENT_TAGS = ["Web", "VPN", "Bot", "Agent"];
const TR_CLIENT_NAMES = ["Web browser", "VPN / privacy browser", "Unpaid scraper flood", "AI agent / API client"];

function trClients() {
  return TR_ROWS.map(
    (y, i) => `<g class="tr-node tr-client tr-client-${i}" data-node="c${i}"><title>${TR_CLIENT_NAMES[i]}</title><rect x="12" y="${y - 18}" width="76" height="36" rx="10"/>${trGlyph(TR_CLIENTS[i], 29, y, 16)}<text class="tr-cl" x="42" y="${y + 4}">${TR_CLIENT_TAGS[i]}</text></g>`,
  ).join("");
}

function trustOldSvg() {
  const paths = TR_ROWS.map((y, i) => {
    const ey = 170 + (i - 1.5) * 14;
    return `<path class="tr-ln" data-p="c${i}" d="M88 ${y}C156 ${y} 166 ${ey} 226 ${ey}"/>`;
  }).join("");
  return `<svg class="tr-svg" viewBox="0 0 560 300" aria-hidden="true" focusable="false">
          ${trHead(50, "callers")}
          ${trHead(290, "one control plane", "uptime")}${trHead(290, "decrypts TLS in RAM", "privacy", "bad")}${trHead(290, "guesses IP bot score", "billing", "bad")}
          ${trHead(496, "your origin", "uptime")}${trHead(496, "IP known to vendor", "privacy", "bad", "IP known")}${trHead(496, "pays overage bill", "billing", "bad", "billed")}
          <g class="tr-lines">${paths}<path class="tr-ln tr-ln-out" data-p="h" d="M354 170H464"/></g>
          <circle class="tr-pulse-ring bad" cx="290" cy="170" r="56" data-for="uptime" data-when="event"/>
          <circle class="tr-pulse-ring bad" cx="494" cy="170" r="34" data-for="privacy"/>
          <g class="tr-packets"></g>
          ${trClients()}
          <g class="tr-node tr-hub" data-node="hub">
            <rect x="226" y="114" width="128" height="112" rx="18"/>
            <line class="tr-scan" x1="236" y1="126" x2="344" y2="126" data-for="privacy"/>
            ${trGlyph("cloud", 290, 152, 32)}
            <text class="tr-nl" x="290" y="190">CDN vendor</text>
            <text class="tr-sub" x="290" y="210" data-for="uptime" data-when="calm">single choke point</text>
            <text class="tr-sub bad" x="290" y="210" data-for="uptime" data-when="event">502 CONFIG FAULT</text>
            <text class="tr-sub bad" x="290" y="210" data-for="privacy">plaintext visible</text>
            <text class="tr-sub bad" x="290" y="210" data-for="billing">VPN 403 · bots pass</text>
          </g>
          <g class="tr-badge" data-badge="hub">
            <circle cx="352" cy="116" r="13"/>
            ${trGlyph("lock", 352, 116, 15, ' data-for="uptime" data-when="calm"')}${trGlyph("cross", 352, 116, 15, ' data-for="uptime" data-when="event"')}${trGlyph("eye", 352, 116, 16, ' data-for="privacy"')}${trGlyph("score", 352, 116, 16, ' data-for="billing"')}
          </g>
          <g class="tr-node tr-origin" data-node="origin">
            <rect x="464" y="140" width="60" height="60" rx="14"/>
            ${trGlyph("server", 494, 170, 26)}
            <text class="tr-ip" x="494" y="224">203.0.113.7</text>
          </g>
          <g class="tr-fx"></g>
        </svg>`;
}

function trustNewSvg() {
  const codes = ["AMS", "SFO", "SIN", "GRU"];
  const relayY = [110, 230];
  const lines = TR_ROWS.map((y, i) => `<path class="tr-ln" data-p="c${i}" d="M88 ${y}H198"/>`).join("")
    + `<path class="tr-ln tr-alt" data-p="a1" d="M88 140C138 140 150 80 198 80"/>`
    + `<path class="tr-ln tr-alt" data-p="a2" d="M88 140C138 140 150 200 198 200"/>`
    + TR_ROWS.map((y, i) => {
      const ry = relayY[i < 2 ? 0 : 1];
      return `<path class="tr-ln" data-p="e${i}" d="M276 ${y}C308 ${y} 312 ${ry} 342 ${ry}"/>`;
    }).join("")
    + relayY.map((ry, j) => `<path class="tr-ln" data-p="r${j}" d="M406 ${ry}C434 ${ry} 442 170 468 170"/>`).join("");
  const edges = TR_ROWS.map((y, i) => `<g class="tr-node tr-edge" data-node="e${i}"><rect x="198" y="${y - 19}" width="78" height="38" rx="11"/><circle class="tr-dot" cx="216" cy="${y}" r="4"/><text class="tr-nl" x="245" y="${y + 4}">${codes[i]}</text></g>`).join("");
  const relays = relayY.map((ry, j) => `<g class="tr-node tr-relay" data-node="r${j}"><rect x="342" y="${ry - 19}" width="64" height="38" rx="11"/>${trGlyph("relay", 374, ry, 24)}</g>`).join("");
  return `<svg class="tr-svg" viewBox="0 0 560 300" aria-hidden="true" focusable="false">
          ${trHead(50, "callers")}
          ${trHead(237, "4 independent ASNs", "uptime", "good")}${trHead(237, "hop 1 · domain only", "privacy", "good", "domain only")}${trHead(237, "verifies proof / pay", "billing", "good", "verifies")}
          ${trHead(374, "blinded relay", "uptime")}${trHead(374, "hop 2 · IP only", "privacy", "good", "IP only")}${trHead(374, "blinded relay", "billing")}
          ${trHead(498, "your origin", "uptime")}${trHead(498, "sealed vault", "privacy", "good", "sealed")}${trHead(498, "paid directly", "billing", "good", "gets paid")}
          <g class="tr-zones" data-for="privacy">
            <rect class="tr-zone" x="190" y="52" width="94" height="236" rx="14"/>
            <rect class="tr-zone" x="334" y="80" width="80" height="180" rx="14"/>
          </g>
          <g class="tr-lines">${lines}</g>
          <g class="tr-packets"></g>
          ${trClients()}
          ${edges}
          ${relays}
          <g class="tr-node tr-origin tr-hidden" data-node="origin">
            <rect x="468" y="140" width="60" height="60" rx="14"/>
            ${trGlyph("server", 498, 170, 26)}
            <text class="tr-ip" x="498" y="224">IP hidden</text>
          </g>
          <g class="tr-badge good" data-for="privacy">
            <circle cx="526" cy="142" r="13"/>
            ${trGlyph("lock", 526, 142, 15)}
          </g>
          <g class="tr-fx"></g>
        </svg>`;
}

function trustStageHtml() {
  const tabs = TRUST_SCENES.map((s, i) => `<button class="trust-tab" type="button" role="tab" id="trust-tab-${s.id}" aria-controls="trust-panels" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}" data-trust-tab="${s.id}"><span class="trust-tab-bar" aria-hidden="true"><i></i></span>${I[s.icon]}<span>${s.title}</span></button>`).join("");
  const say = (side) => TRUST_SCENES.map((s) => `<p class="trust-say" data-for="${s.id}">${s[side]}</p>`).join("");
  return `<div class="trust-stage" id="trust-stage" data-scene="uptime" data-phase="calm">
      <div class="trust-tabs" role="tablist" aria-label="Centralized CDN compared with Counterflare">${tabs}</div>
      <div class="trust-panels" id="trust-panels" role="tabpanel" aria-labelledby="trust-tab-uptime">
        <figure class="trust-side trust-side-old" data-trust-side="old">
          <figcaption class="trust-side-head">
            <span class="trust-side-name">${I.cdn}Centralized CDN</span>
            <span class="trust-pill" data-for="uptime" data-when="calm">Single vendor choke point</span>
            <span class="trust-pill bad" data-for="uptime" data-when="event">Global 502 outage</span>
            <span class="trust-pill bad" data-for="privacy">Plaintext &amp; IP exposed</span>
            <span class="trust-pill bad" data-for="billing">Overage bill <b data-meter>$0</b></span>
          </figcaption>
          ${trustOldSvg()}
          ${say("old")}
        </figure>
        <figure class="trust-side trust-side-new" data-trust-side="new">
          <figcaption class="trust-side-head">
            <span class="trust-side-name">${BRAND_MARK_SVG}Counterflare <small class="mono" style="font-weight:500;opacity:0.75;">(Target Edge)</small></span>
            <span class="trust-pill good" data-for="uptime" data-when="calm">Roadmap · Multi-ASN</span>
            <span class="trust-pill good" data-for="uptime" data-when="event">Simulated BGP reroute</span>
            <span class="trust-pill good" data-for="privacy">Roadmap · 2-hop split</span>
            <span class="trust-pill good" data-for="billing">v1 Gate <b data-meter>0.0000 QUAI</b></span>
          </figcaption>
          ${trustNewSvg()}
          ${say("new")}
        </figure>
      </div>
    </div>`;
}

export function renderHomePage({ siteOrigin = "https://counterflare.dev" } = {}) {
  const marquee = marqueeItemsHtml();
  const homeJsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        name: "Counterflare",
        url: `${siteOrigin}/`,
        description: "Open-source HTTP 402 web perimeter: silent browser verification, dynamic bot pricing, OWASP WAF, and keyless paid APIs.",
      },
      {
        "@type": "SoftwareApplication",
        name: "Counterflare",
        applicationCategory: "SecurityApplication",
        operatingSystem: "Linux, Docker, macOS, Windows, Edge Workers",
        license: "https://www.apache.org/licenses/LICENSE-2.0",
        url: `${siteOrigin}/`,
        image: `${siteOrigin}/images/og-card.jpg`,
        offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
        featureList: PRODUCTS.map((p) => `${p.name} — ${p.scope}`),
      },
    ],
  };

  const body = `
  <section class="hero-band" aria-labelledby="hero-title">
    <div class="hero-panel">
      <div class="hero-copy">
        <h1 class="hero-title" id="hero-title">
          <span class="line" style="--i:0">Web &amp; DDoS</span>
          <span class="line" style="--i:1">protection that</span>
          <span class="line" style="--i:2">pays you.</span>
        </h1>
        <p class="hero-lede">
          An open-source alternative for DDoS protection, WAF, and APIs—with no central middleman holding your traffic or keys.
          Stop floods at the edge, and get paid directly when bots and AI agents hit your site.
        </p>
        <div class="hero-ctas">
          <a class="btn btn-flare btn-lg" href="/deploy">Deploy for free</a>
          <a class="btn btn-ghost btn-lg" href="/sandbox">Try the live sandbox</a>
        </div>
        <div class="cmd cmd-dark">
          <span class="cmd-prompt" aria-hidden="true">$</span>
          <code>npx counterflare demo</code>
          <button class="copy-btn" type="button" data-copy="npx counterflare demo" aria-label="Copy command">${I.copy}<span>Copy</span></button>
        </div>
        <a class="powered-quai" href="https://qu.ai" rel="noopener" aria-label="Powered by Quai Network"><span>Powered by</span>${QUAI_LOGO_SVG}</a>
      </div>
      <canvas class="hero-globe" id="globe" width="760" height="760" aria-hidden="true"></canvas>
    </div>
  </section>

  <section class="stack-strip" aria-label="Supported runtimes and protocols">
    <p class="stack-label">Drops into your stack</p>
    <div class="marquee">
      <ul class="marquee-track">${marquee}</ul>
      <ul class="marquee-track" aria-hidden="true">${marquee}</ul>
    </div>
  </section>

  <section class="band" id="why" aria-labelledby="why-title">
    <div class="band-in">
      <div class="head-center">
        <h2 id="why-title">~20% of the web sits behind one choke point.</h2>
        <p>Centralized CDNs create global outages, decrypt every user session, and still let residential-IP scrapers slip through.</p>
      </div>
    </div>

    <ul class="why-pillars">
      <li>
        <span class="why-num mono">01 · Self-Hosted Today</span>
        <h3>No single-vendor kill switch</h3>
        <p>One vendor config push shouldn't take healthy origins dark. Run Counterflare v1 as a standalone Node, Go, or Caddy binary today—with multi-ASN Anycast on our open roadmap.</p>
      </li>
      <li>
        <span class="why-num mono">02 · Privacy</span>
        <h3>Keep TLS keys on your box</h3>
        <p>Centralized proxies decrypt every user session in third-party RAM. Self-host TLS termination directly on your perimeter today, with <strong>2-hop blinded origin relays</strong> in our network spec.</p>
      </li>
      <li>
        <span class="why-num mono">03 · $0 License</span>
        <h3>Cost-shape floods. Monetize APIs.</h3>
        <p>Apache-2.0 open source with $0 subscription fees. Require verifiable <code>quai/scrypt-v1</code> work or HTTP 402 vouchers on unauthenticated traffic and credit workshares to your wallet.</p>
      </li>
    </ul>

    <div class="band-in why-timeline-wrap">
      <figure class="timeline">
        <div class="tl-bar">
          <span class="console-dots" aria-hidden="true"><i></i><i></i><i></i></span>
          <span class="tl-url mono">${I.tls}<span>https://app.yourdomain.com/dashboard</span></span>
          <span class="tag tag-proof">200 OK · Desktop sample</span>
        </div>
        <ol class="tl-rows">
          <li><span class="tl-label">1. Page request</span><span class="tl-track"><span class="tl-seg flare" style="--w:14%">402</span></span><span class="tl-ms mono">RAM</span></li>
          <li><span class="tl-label">2. Background proof</span><span class="tl-track"><span class="tl-seg ink" style="--w:62%">solver.wasm · 3.1 KB</span></span><span class="tl-ms mono">WASM</span></li>
          <li><span class="tl-label">3. Unlocked (200 OK)</span><span class="tl-track"><span class="tl-seg proof" style="--w:100%">x402_access cookie · 0% CPU for 10 min</span></span><span class="tl-ms mono">0 ms</span></li>
        </ol>
        <figcaption>Sub-second on modern desktops at baseline difficulty (scales with device CPU &amp; active tier; requires WebAssembly).</figcaption>
      </figure>
    </div>

    <dl class="stats" id="stats">
      <div class="stat"><dt>Built-in WASM verifier size</dt><dd><span data-count-to="3.1" data-decimals="1">3.1</span><small>KB</small></dd></div>
      <div class="stat"><dt>Self-contained 402 HTML</dt><dd><span data-count-to="24" data-prefix="<">&lt;24</span><small>KB</small></dd></div>
      <div class="stat"><dt>Default baseline work</dt><dd><span data-count-to="1024">1024</span><small>H</small></dd></div>
      <div class="stat"><dt>Software license (Apache-2.0)</dt><dd><span data-fixed>$0</span></dd></div>
    </dl>
  </section>

  <section class="band" id="trust" aria-labelledby="trust-title">
    <div class="band-in">
      <div class="head-center">
        <h2 id="trust-title">Don't trust a vendor. Verify the edge.</h2>
        <p>Self-host the v1 HTTP 402 gate on a single route in Observe mode today—and inspect our target decentralized Multi-ASN &amp; 2-hop relay architecture.</p>
        <a class="text-link" href="/network">Inspect v1 vs. target network roadmap ${I.arrowRight}</a>
      </div>
    </div>

    ${trustStageHtml()}

    <div class="trust-migrate">
      <span class="trust-migrate-k mono">Zero-risk switch</span>
      <ol class="trust-steps">
        <li><b>1. Observe (60s):</b> Log traffic on <code>/api</code> or <code>/docs</code></li>
        <li><b>2. Enforce:</b> Agents pay per call; VPN users pass clean</li>
        <li><b>3. Cutover:</b> Move DNS &amp; TLS when ready</li>
      </ol>
      <a class="btn btn-ink btn-sm" href="/deploy">Start in 60s ${I.arrowRight}</a>
    </div>
  </section>

  <section class="band" id="products" aria-labelledby="products-title">
    <div class="band-in">
      <div class="head-center">
        <h2 id="products-title">Your entire web perimeter, in one binary.</h2>
        <p>DDoS &amp; bot defense, form verification, keyless paid APIs, an OWASP firewall, rate limits, TLS, and a waiting room—100% free forever under Apache-2.0, with zero Pro or Enterprise paywalls.</p>
        <div class="rail-nav">
          <a class="text-link" href="/products">Explore all 7 modules ${I.arrowRight}</a>
          <span class="rail-btns">
            <button class="icon-btn" type="button" data-rail="prev" aria-label="Previous products" disabled>${I.arrowLeft}</button>
            <button class="icon-btn" type="button" data-rail="next" aria-label="Next products">${I.arrowRight}</button>
          </span>
        </div>
      </div>
    </div>
    <ul class="rail" id="product-rail" aria-label="Counterflare modules">
      ${PRODUCTS.map((p, i) => productCardHtml(p, i)).join("")}
    </ul>
  </section>

  <section class="band band-inset" id="everyone-pays" aria-labelledby="pays-title">
    <div class="pays">
      <canvas class="pays-grid" id="hash-grid" aria-hidden="true"></canvas>
      <div class="pays-in">
        <span class="pays-mark" aria-hidden="true">${BRAND_MARK_SVG}</span>
        <h2 id="pays-title">Stop DDoS. Monetize traffic.<br />No middleman required.</h2>
        <p>Instead of routing your domain through a central cloud vendor to scrub DDoS and bot traffic, Counterflare verifies every incoming request directly at the edge:</p>
        <ul class="lanes">
          <li>
            <div class="lane-art"><img src="/images/lane-browser.webp" width="960" height="540" loading="lazy" decoding="async" alt="Minimal browser window with an emerald verification check floating over a deep emerald and sky-blue aurora glow" /></div>
            <div class="lane-body">
              <span class="lane-badge proof">${I.shield} Standard · Fixed 1,024 H</span>
              <h3>Web browsers (never locked out)</h3>
              <p>Phones &amp; laptops clear a fixed 3.1 KB WASM lotto hash into a paced <code>x402_access</code> session—entering a FIFO Waiting Room on surges instead of harder puzzles.</p>
            </div>
          </li>
          <li>
            <div class="lane-art"><img src="/images/lane-hardware.webp" width="960" height="540" loading="lazy" decoding="async" alt="Minimalist desktop compute core illuminated by a warm rose-magenta and violet aurora rim glow" /></div>
            <div class="lane-body">
              <span class="lane-badge flare">${I.bolt} Express · Paired Hardware Pass</span>
              <h3>Desk miners cut the line</h3>
              <p>Opt in and pair a $99 desk miner running <code>npx counterflare miner</code> (<code>127.0.0.1:8402</code>) to clear share-grade Express proofs under a global compute budget.</p>
            </div>
          </li>
          <li>
            <div class="lane-art"><img src="/images/lane-voucher.webp" width="960" height="540" loading="lazy" decoding="async" alt="Translucent signed API stream tokens gliding through an aperture into an emerald-lit stream" /></div>
            <div class="lane-body">
              <span class="lane-badge voucher">${I.api} Express · 0-Hash Voucher (Preview)</span>
              <h3>Agents, crawlers &amp; APIs</h3>
              <p>Agents attach atomic slot-reserved channel vouchers (<code>local-hmac</code> simulation in v1; funded on-chain QUAI escrow on roadmap) to skip pacing with zero hashes.</p>
            </div>
          </li>
        </ul>
        <div class="pays-ctas">
          <a class="btn btn-paper" href="/sandbox">Run live benchmark</a>
          <a class="btn btn-ghost" href="/docs#apishield">Read payment docs</a>
        </div>
      </div>
    </div>
  </section>

  ${compareSectionHtml()}

  ${closingCtaHtml()}`;

  return shellHtml({
    title: "Counterflare — Web & DDoS Protection That Pays You",
    description:
      "Decentralized open-source alternative to Cloudflare for DDoS protection, WAF, DNS, and paid APIs—stop floods at the edge and get paid when bots and AI agents hit your site.",
    pathname: "/",
    siteOrigin,
    jsonLd: homeJsonLd,
    body,
  });
}

function renderProductsIndexPage({ siteOrigin }) {
  const body = `
  <section class="page-head">
    <div class="band-in">
      ${crumbsHtml([["Products"]])}
      <h1>Your entire web perimeter, in one binary.</h1>
      <p class="page-lede">Seven open-source modules—DDoS &amp; bot defense, form verification, keyless paid APIs, a flood-shielded OWASP firewall, NAT-safe rate grants, automated TLS 1.3, and an origin waiting room—100% free forever under Apache-2.0, with zero plan tiers or add-on fees.</p>
      <div class="page-ctas">
        <a class="btn btn-flare btn-lg" href="/deploy">Deploy for free</a>
        <a class="btn btn-line btn-lg" href="/sandbox">Test all 7 modules live</a>
      </div>
    </div>
  </section>

  <section class="band band-flush" aria-label="All perimeter modules">
    <ul class="pgrid">
      ${PRODUCTS.map((p, i) => productCardHtml(p, i)).join("")}
    </ul>
  </section>

  ${closingCtaHtml()}`;

  return shellHtml({
    title: "Products — Seven HTTP 402 Perimeter Modules | Counterflare",
    description: "Explore Counterflare's seven open-source modules: silent form verification, dynamic bot pricing, keyless paid APIs, post-gate OWASP WAF, rate grants, auto-TLS, and waiting room.",
    pathname: "/products",
    siteOrigin,
    body,
  });
}

function renderProductDetailPage(product, index, { siteOrigin }) {
  const needsWidget = product.tab === "pg-turnstile";
  const body = `
  <section class="product-head">
    <div class="product-head-in">
      <div class="product-copy">
        ${crumbsHtml([["Products", "/products"], [product.name]])}
        <h1>${product.headline}</h1>
        <p class="page-lede">${product.lede}</p>
        <p class="replaces-tag"><span class="pcard-icon">${I[product.icon]}</span><span>${product.scope}</span><span class="tag tag-sm ${product.statusTone}">${product.status}</span></p>
        <div class="page-ctas">
          <a class="btn btn-flare btn-lg" href="#live-demo">Try live demo</a>
          <a class="btn btn-line btn-lg" href="/deploy">Deploy in 60s</a>
        </div>
      </div>
      <div class="product-art" aria-hidden="true">${PRODUCT_ART[index]}</div>
    </div>
  </section>

  <section class="band band-flush" aria-label="Key capabilities">
    <ul class="features">
      ${product.features
        .map(
          ([title, desc]) => `<li>
        <span class="feature-sq" aria-hidden="true"></span>
        <h3>${title}</h3>
        <p>${desc}</p>
      </li>`,
        )
        .join("")}
    </ul>
  </section>

  <section class="band" id="live-demo" aria-labelledby="demo-title">
    <div class="band-in">
      <div class="head-center">
        <h2 id="demo-title">Test ${product.name} live.</h2>
        <p>This interactive demo runs directly against the live Counterflare instance serving this site.</p>
        <a class="text-link" href="/sandbox">Open full 7-module sandbox ${I.arrowRight}</a>
      </div>
    </div>
    <div class="pg">
      ${playgroundPaneHtml(product.tab, true)}
    </div>
  </section>

  ${closingCtaHtml()}`;

  return shellHtml({
    title: `${product.name} — ${product.headline} | Counterflare`,
    description: product.lede,
    pathname: `/products/${product.slug}`,
    siteOrigin,
    body,
    extraScripts: needsWidget ? `<script type="module" src="/__counterflare/widget.js"></script>` : "",
  });
}

function renderHowItWorksPage({ siteOrigin }) {
  const body = `
  <section class="page-head">
    <div class="band-in">
      ${crumbsHtml([["How it works"]])}
      <h1>What happens when a request arrives.</h1>
      <p class="page-lede">Step through how Counterflare admits legitimate traffic in RAM and filters attacks—compared against a traditional IP-scoring cloud proxy.</p>
      <div class="seg" role="group" aria-label="Compare request handling">
        <button class="seg-btn active" data-flow="counterflare" type="button" aria-pressed="true">Counterflare</button>
        <button class="seg-btn" data-flow="legacy" type="button" aria-pressed="false">IP-scoring cloud proxy</button>
      </div>
    </div>
  </section>

  <section class="band band-flush" aria-label="Request lifecycle">
    <div class="flow-pane active" id="flow-counterflare">
      <div class="flow-wire" aria-hidden="true"><span class="flow-packet"></span></div>
      <ol class="flow">
        <li class="flow-step" style="--s:0">
          <span class="flow-n mono">01 Arrival</span>
          <span class="flow-icon">${I.dns}</span>
          <h3>Direct edge response</h3>
          <p>Anycast or your own Docker/Vercel edge answers from RAM. Zero third-party scripts load.</p>
          <span class="tag tag-proof">0 ms RAM lookup</span>
        </li>
        <li class="flow-step is-key" style="--s:1">
          <span class="flow-n mono">02 Self-Selection</span>
          <span class="flow-icon">${I.bolt}</span>
          <h3>Standard or Express</h3>
          <p>Browsers solve fixed <code>1,024 H</code> WASM. Desk miners (<code>:8402</code>) &amp; agents pick Express.</p>
          <span class="tag tag-proof">Built · v1</span>
        </li>
        <li class="flow-step" style="--s:2">
          <span class="flow-n mono">03 Post-gate &amp; Queue</span>
          <span class="flow-icon">${I.waf}</span>
          <h3>FIFO queue or Express</h3>
          <p>Pre-surge &amp; Express callers enter first; overflow queues cleanly in FIFO.</p>
          <span class="tag tag-proof">Zero phone lockout</span>
        </li>
        <li class="flow-step" style="--s:3">
          <span class="flow-n mono">04 Origin &amp; yield</span>
          <span class="flow-icon">${I.quai}</span>
          <h3>Origin proxy &amp; StratumX</h3>
          <p>Forwards clean traffic to your origin today (2-hop relays on roadmap) while StratumX credits qualifying shares.</p>
          <span class="tag tag-flare">v1 + Roadmap</span>
        </li>
      </ol>
    </div>

    <div class="flow-pane legacy" id="flow-legacy">
      <div class="flow-wire" aria-hidden="true"><span class="flow-packet"></span></div>
      <ol class="flow">
        <li class="flow-step" style="--s:0">
          <span class="flow-n mono">01 Central proxy</span>
          <span class="flow-icon">${I.dns}</span>
          <h3>Nameserver handoff</h3>
          <p>A single vendor controls your DNS and terminates every visitor's TLS session in plaintext.</p>
          <span class="tag tag-flare">Single point of outage</span>
        </li>
        <li class="flow-step is-key" style="--s:1">
          <span class="flow-n mono">02 Bot guessing</span>
          <span class="flow-icon">${I.bot}</span>
          <h3>VPNs blocked, bots slip in</h3>
          <p>Firefox and VPN users hit puzzle loops while scrapers rent residential IPs to score human.</p>
          <span class="tag tag-flare">Home-IP loophole</span>
        </li>
        <li class="flow-step" style="--s:2">
          <span class="flow-n mono">03 Pre-gate WAF</span>
          <span class="flow-icon">${I.waf}</span>
          <h3>WAF burns on junk</h3>
          <p>Every unpaid flood packet triggers regex WAF and ML scoring, driving enterprise tier overages.</p>
          <span class="tag tag-flare">Surprise invoices</span>
        </li>
        <li class="flow-step" style="--s:3">
          <span class="flow-n mono">04 Sunk cost</span>
          <span class="flow-icon">${I.waiting}</span>
          <h3>$0 earned from crawlers</h3>
          <p>AI scrapers harvest your docs and APIs while you pay <code>$200–$5,000+/mo</code> to filter them.</p>
          <span class="tag tag-flare">$0 publisher return</span>
        </li>
      </ol>
    </div>
  </section>

  ${compareSectionHtml()}

  ${closingCtaHtml()}`;

  return shellHtml({
    title: "How It Works — HTTP 402 Request Lifecycle & Comparison | Counterflare",
    description: "Follow an incoming HTTP request through Counterflare's 0 ms RAM gate, silent WebAssembly check, and post-gate OWASP WAF.",
    pathname: "/how-it-works",
    siteOrigin,
    body,
  });
}

function renderSandboxPage({ siteOrigin }) {
  const body = `
  <section class="page-head">
    <div class="band-in">
      ${crumbsHtml([["Live sandbox"]])}
      <h1>Try Counterflare live in your browser.</h1>
      <p class="page-lede">Execute a real WebAssembly Scrypt browser solve, blast 220 scraper arrivals at the difficulty controller, and test every module against this live node.</p>
    </div>
  </section>

  <section class="band" id="arena" aria-labelledby="arena-title">
    <div class="band-in">
      <div class="head-center">
        <h2 id="arena-title">Browser unlock vs. scraper surge.</h2>
        <p>Trigger a real WebAssembly browser unlock on the left. Fire a 220-request scraper burst into the epoch difficulty controller on the right.</p>
      </div>
    </div>

    <div class="arena">
      <article class="arena-col">
        <div class="arena-head">
          <span class="icon-tile proof">${I.shield}</span>
          <div class="arena-name">
            <h3>Human browser</h3>
            <p class="mono">quai/scrypt-v1 · Web Worker</p>
          </div>
          <span class="status" id="human-status-pill" data-state="idle">Ready</span>
        </div>
        <p class="arena-desc">Fetches a live 402 challenge from <code>/sandbox/protected-page</code>, clears Scrypt in a worker, and receives an <code>HttpOnly</code> session cookie.</p>
        <div class="arena-action">
          <button class="btn btn-ink" id="btn-human-unlock" type="button">Run browser unlock</button>
          <div class="progress" aria-hidden="true"><div class="progress-fill proof" id="human-bar"></div></div>
        </div>
        <dl class="readouts">
          <div><dt>Solve time</dt><dd id="human-ms" class="proof">—</dd></div>
          <div><dt>Hashes tried</dt><dd id="human-hashes">—</dd></div>
          <div><dt>Idle CPU after</dt><dd id="human-cpu">0%</dd></div>
        </dl>
        ${consoleHtml("GET /sandbox/protected-page", "human-receipt", "Press “Run browser unlock” to execute a live WASM check.")}
      </article>

      <article class="arena-col">
        <div class="arena-head">
          <span class="icon-tile flare">${I.bot}</span>
          <div class="arena-name">
            <h3>Scraper swarm</h3>
            <p class="mono">epoch difficulty controller</p>
          </div>
          <span class="status" id="bot-status-pill" data-state="idle">220-request burst</span>
        </div>
        <p class="arena-desc">Blasts 220 unpaid requests at an isolated Counterflare instance. Difficulty doubles per tier while origin hits stay at zero.</p>
        <div class="arena-action">
          <button class="btn btn-meter" id="btn-bot-flood" type="button">Simulate 220-bot flood</button>
          <div class="progress" aria-hidden="true"><div class="progress-fill flare" id="bot-bar"></div></div>
        </div>
        <dl class="readouts">
          <div><dt>Stepped price</dt><dd id="bot-price" class="flare">512 H</dd></div>
          <div><dt>Origin hits</dt><dd id="bot-origin" class="proof">0</dd></div>
          <div><dt>Flood egress bill</dt><dd id="bot-bill" class="proof">$0.00</dd></div>
        </dl>
        ${consoleHtml("POST /sandbox/simulate-flood", "bot-log", "Press “Simulate 220-bot flood” to watch difficulty scale up.")}
      </article>
    </div>
  </section>

  <section class="band" id="playground" aria-labelledby="playground-title">
    <div class="band-in">
      <div class="head-center">
        <h2 id="playground-title">Test each module against this server.</h2>
        <p>Every tab below executes live against the Counterflare engine hosting this site.</p>
      </div>
    </div>

    <div class="tabbar" role="tablist" aria-label="Modules">
      <button class="tab-btn active" data-tab="pg-turnstile" type="button" role="tab" aria-selected="true">${I.shield}<span>Form verify</span></button>
      <button class="tab-btn" data-tab="pg-bot" type="button" role="tab" aria-selected="false">${I.bot}<span>Bot pricing</span></button>
      <button class="tab-btn" data-tab="pg-api" type="button" role="tab" aria-selected="false">${I.api}<span>Paid APIs</span></button>
      <button class="tab-btn" data-tab="pg-waf" type="button" role="tab" aria-selected="false">${I.waf}<span>Post-gate WAF</span></button>
      <button class="tab-btn" data-tab="pg-wait" type="button" role="tab" aria-selected="false">${I.waiting}<span>Rate limit &amp; queue</span></button>
      <button class="tab-btn" data-tab="pg-tls" type="button" role="tab" aria-selected="false">${I.tls}<span>Auto-TLS &amp; observe</span></button>
    </div>

    <div class="pg">
      ${playgroundPaneHtml("pg-turnstile", true)}
      ${playgroundPaneHtml("pg-bot", false)}
      ${playgroundPaneHtml("pg-api", false)}
      ${playgroundPaneHtml("pg-waf", false)}
      ${playgroundPaneHtml("pg-wait", false)}
      ${playgroundPaneHtml("pg-tls", false)}
    </div>
  </section>

  ${closingCtaHtml()}`;

  return shellHtml({
    title: "Live Sandbox — Test Browser WASM Proofs, WAF & Paid APIs | Counterflare",
    description: "Run live WebAssembly Scrypt proofs, simulate a 220-request scraper surge, and test Counterflare's form verifier, OWASP WAF, and QUAI vouchers.",
    pathname: "/sandbox",
    siteOrigin,
    body,
    extraScripts: `<script type="module" src="/__counterflare/widget.js"></script>`,
  });
}

function renderEconomicsPage({ siteOrigin }) {
  const body = `
  <section class="page-head">
    <div class="band-in">
      ${crumbsHtml([["Economics"]])}
      <h1>Estimate your cost and crawler revenue.</h1>
      <p class="page-lede">Model monthly bandwidth cost and AI crawler workshare revenue as a site owner—or switch to node operator mode to model running an edge PoP, DNS glue server, or 2-hop relay.</p>
      <div class="seg" role="group" aria-label="Calculator mode">
        <button class="seg-btn active" data-calcmode="site" type="button" aria-pressed="true">Site owner</button>
        <button class="seg-btn" data-calcmode="operator" type="button" aria-pressed="false">Node operator</button>
      </div>
    </div>
  </section>

  <section class="band band-flush" id="calculator" aria-label="Economics calculator">
    <div class="calc" id="calc-site">
      <div class="calc-inputs">
        <label class="field"><span>Deployment</span>
          <select id="c-deploy">
            <option value="edge">Staked edge network (CDN, DNS, DDoS &amp; all 7 modules)</option>
            <option value="self">Self-hosted on your own VPS or Vercel ($0 fee)</option>
            <option value="free">Work-funded free tier (&lt;1 TB/mo)</option>
          </select>
        </label>
        <label class="field"><span>Human CDN bandwidth <output id="v-bw">15 TB/mo</output></span>
          <input type="range" id="c-bw" min="1" max="300" value="15" />
        </label>
        <label class="field"><span>AI crawler &amp; scraper hits <output id="v-bots">10.0M req/mo</output></span>
          <input type="range" id="c-bots" min="0" max="50" value="10" />
        </label>
        <label class="field"><span>Crawlers paying $0.001/req <output id="v-paypct">20%</output></span>
          <input type="range" id="c-paypct" min="0" max="60" value="20" />
        </label>
        <label class="field"><span>Paid API calls ($0.001/call) <output id="v-api">1.0M calls/mo</output></span>
          <input type="range" id="c-api" min="0" max="40" value="1" />
        </label>
      </div>
      <div class="calc-results">
        <div class="res"><span class="res-k">Typical cloud CDN + WAF + bot bill</span><span class="res-v flare" id="out-cf-bill">$1,150/mo</span><span class="res-bar"><b class="flare" id="bar-cf-bill" style="width:45%"></b></span></div>
        <div class="res"><span class="res-k">Counterflare bandwidth cost</span><span class="res-v" id="out-gross">$90/mo</span><span class="res-bar"><b id="bar-cf-gross" style="width:8%"></b></span></div>
        <div class="res"><span class="res-k">Crawler &amp; API revenue earned</span><span class="res-v proof" id="out-rebate">+$3,000/mo</span><span class="res-bar"><b class="proof" id="bar-cf-rebate" style="width:72%"></b></span></div>
        <div class="res"><span class="res-k">Unpaid bot flood egress billed</span><span class="res-v proof">$0</span><span class="res-bar"><b class="proof" style="width:0%"></b></span></div>
        <div class="res res-net">
          <span class="res-k">Net monthly outcome with Counterflare</span>
          <span class="res-big" id="out-net">+$2,910/mo</span>
          <span class="res-note" id="out-net-note">net revenue, $4,060/mo better than the cloud bill</span>
        </div>
      </div>
    </div>

    <div class="calc" id="calc-operator" hidden>
      <div class="calc-inputs">
        <label class="field"><span>Node role</span>
          <select id="op-role">
            <option value="pop10g">10G bare-metal edge PoP (BGP ASN + QUAI stake)</option>
            <option value="starter">Starter regional PoP (80–150 TB commit + BGP)</option>
            <option value="carrier">Carrier 25G/100G colocation PoP (+ IXP peering)</option>
            <option value="dns">Port-53 DNS glue node (standalone BGP slice)</option>
            <option value="relay">2-hop privacy relay (no BGP or ASN needed)</option>
            <option value="watch">Watchtower auditor VPS (no BGP or ASN needed)</option>
          </select>
        </label>
        <label class="field"><span>Pipe utilization <output id="v-opfill">35%</output></span>
          <input type="range" id="op-fill" min="10" max="60" step="5" value="35" />
        </label>
        <p class="note">Operators earn 90% of verified <code>BandwidthEscrow</code> payouts in QUAI plus 100% of free-tier 402 workshares. Relays and watchtowers require zero BGP setup.</p>
      </div>
      <div class="calc-results">
        <div class="res"><span class="res-k">Server, IP &amp; ASN cost</span><span class="res-v" id="op-cost">$1,100/mo</span></div>
        <div class="res"><span class="res-k">Gross protocol payout</span><span class="res-v voucher" id="op-gross">$5,670/mo</span></div>
        <div class="res res-net">
          <span class="res-k">Estimated monthly operator profit</span>
          <span class="res-big" id="op-net">+$4,570/mo net</span>
          <span class="res-note">Analytical model, not an earnings guarantee.</span>
        </div>
      </div>
    </div>
  </section>

  ${closingCtaHtml()}`;

  return shellHtml({
    title: "Economics — Bandwidth Cost, Crawler Revenue & Node Yield | Counterflare",
    description: "Model monthly CDN bandwidth costs, AI scraper workshare revenue, and staked Anycast node operator payouts.",
    pathname: "/economics",
    siteOrigin,
    body,
  });
}

function renderDeployPage({ siteOrigin }) {
  const body = `
  <section class="page-head">
    <div class="band-in">
      ${crumbsHtml([["Deploy"]])}
      <h1>Deploy for free in 60 seconds.</h1>
      <p class="page-lede">No account, no credit card, and $0 monthly bills. Generate a ready-to-run config for Docker, Caddy, Next.js, Cloudflare Workers, or Express—and roll out safely in observe mode first.</p>
    </div>
  </section>

  <section class="band" aria-label="Rollout steps">
    <ol class="steps">
      <li>
        <span class="steps-n mono">1</span>
        <h3>Boot in observe mode</h3>
        <p>100% of traffic passes untouched while Counterflare records bot multipliers, WAF matches, and route stats.</p>
      </li>
      <li>
        <span class="steps-n mono">2</span>
        <h3>Whitelist webhooks</h3>
        <p>Confirm Stripe, GitHub, or healthcheck bypass prefixes in <code>/__counterflare/dashboard</code> with zero guesswork.</p>
      </li>
      <li>
        <span class="steps-n mono">3</span>
        <h3>Flip to enforce</h3>
        <p>Enable HTTP 402 admission and post-gate OWASP filtering in one click. Omit <code>payTo</code> to auto-create a local Quai wallet.</p>
      </li>
    </ol>
  </section>

  <section class="band band-flush" id="install" aria-label="Configuration generator">
    <div class="install">
      <form class="install-form" autocomplete="off">
        <label class="field"><span>Public domain</span>
          <input type="text" id="w-domain" value="app.example.com" spellcheck="false" />
        </label>
        <label class="field"><span>Private origin</span>
          <input type="text" id="w-origin" value="http://127.0.0.1:3000" spellcheck="false" />
        </label>
        <label class="field"><span>Quai payout wallet (optional)</span>
          <input type="text" id="w-wallet" placeholder="Leave empty to auto-generate local wallet" spellcheck="false" />
        </label>
        <label class="field"><span>Rollout mode</span>
          <select id="w-mode">
            <option value="observe">Observe: log only, block nothing (day 1)</option>
            <option value="enforce">Enforce: HTTP 402 admission + post-gate WAF</option>
          </select>
        </label>
      </form>

      <div class="terminal">
        <div class="terminal-bar">
          <div class="terminal-tabs" id="wizard-tabs" role="tablist" aria-label="Stack">
            <button class="tab-btn active" data-stack="docker" type="button" role="tab" aria-selected="true">Docker</button>
            <button class="tab-btn" data-stack="caddy" type="button" role="tab" aria-selected="false">Caddyfile</button>
            <button class="tab-btn" data-stack="next" type="button" role="tab" aria-selected="false">Next.js</button>
            <button class="tab-btn" data-stack="worker" type="button" role="tab" aria-selected="false">Worker</button>
            <button class="tab-btn" data-stack="express" type="button" role="tab" aria-selected="false">Express</button>
          </div>
          <button class="copy-btn" id="btn-copy-wizard" type="button">${I.copy}<span>Copy</span></button>
        </div>
        <pre class="terminal-code" id="wizard-code"></pre>
        <div class="terminal-foot">
          <span>Built-in admin UI at <code>/__counterflare/dashboard</code></span>
          <a href="/docs">Full setup guide →</a>
        </div>
      </div>
    </div>
  </section>

  ${closingCtaHtml()}`;

  return shellHtml({
    title: "Deploy in 60 Seconds — Docker, Caddy, Next.js & Workers | Counterflare",
    description: "Generate copy-paste Counterflare configs for Docker, Caddyfile, Next.js middleware, Cloudflare Workers, and Express.",
    pathname: "/deploy",
    siteOrigin,
    body,
  });
}

function renderNetworkPage({ siteOrigin }) {
  const firstArch = ARCH_VIEWS[0];
  const networkJsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "TechArticle",
        headline: "Counterflare Decentralized Anycast Edge & 2-Hop Blinded Origin Tunnels",
        description: "Multi-ASN RPKI Anycast DNS, offline RFC 8901 DNSSEC, 2-hop blinded origin tunnels, and Quai workshare settlement.",
        url: `${siteOrigin}/network`,
        image: `${siteOrigin}/images/og-card.jpg`,
      },
      {
        "@type": "FAQPage",
        mainEntity: FAQ_ITEMS.map((item) => ({
          "@type": "Question",
          name: item.q,
          acceptedAnswer: { "@type": "Answer", text: item.a },
        })),
      },
    ],
  };

  const body = `
  <section class="page-head">
    <div class="band-in">
      ${crumbsHtml([["Network"]])}
      <h1>How the network fits together.</h1>
      <p class="page-lede">Counterflare v1 ships the standalone HTTP 402 self-selecting gate, Hardware Pass Express Lane, FIFO Waiting Room, and reverse proxy today. The schematics below illustrate both v1 client lanes and our target decentralized Multi-ASN Anycast &amp; 2-hop tunnel roadmap.</p>
    </div>
  </section>

  <section class="band band-flush" id="architecture" aria-label="Network schematics and FAQ">
    <div class="arch">
      <div class="arch-tabs" id="viz-tabs" role="tablist" aria-label="Architecture views">
        ${ARCH_VIEWS.map(
          (v, idx) => `<button class="arch-tab${idx === 0 ? " active" : ""}" data-viz-base="${v.base}" data-viz-idx="${idx}" type="button" role="tab" aria-selected="${idx === 0}">
          <strong>${v.title}</strong>
          <span>${v.sub}</span>
        </button>`,
        ).join("")}
      </div>
      <figure class="arch-figure">
        <div class="arch-stage">
          <img id="arch-viz-img" src="/images/${firstArch.base}.webp" data-active-base="${firstArch.base}" width="1440" height="810" decoding="async" alt="${escapeAttr(firstArch.alt)}" />
        </div>
        <ol class="arch-legend" id="arch-legend">
          ${firstArch.steps
            .map(([head, bodyText]) => `<li><strong class="mono">${head}</strong><span>${bodyText}</span></li>`)
            .join("")}
        </ol>
      </figure>
    </div>

    <div class="faq" id="faq">
      <div class="faq-head">
        <h3>FAQ</h3>
        <p>Latency, DNS independence, hidden origins, and workshare economics.</p>
      </div>
      <div class="faq-list">
        ${FAQ_ITEMS.map(
          (item, i) => `<details class="faq-item"${i === 0 ? " open" : ""}>
          <summary><span>${item.q}</span><span class="faq-plus">${I.plus}</span></summary>
          <div class="faq-a">${item.a}</div>
        </details>`,
        ).join("")}
      </div>
    </div>
  </section>

  ${closingCtaHtml()}`;

  return shellHtml({
    title: "Network Architecture — Multi-ASN Anycast & 2-Hop Tunnels | Counterflare",
    description: "Inspect how Counterflare combines multi-ASN RPKI Anycast DNS, offline RFC 8901 DNSSEC, 2-hop blinded origin tunnels, and Quai workshare payouts.",
    pathname: "/network",
    siteOrigin,
    ogType: "article",
    jsonLd: networkJsonLd,
    body,
    extraScripts: `<script id="arch-views-data" type="application/json">${JSON.stringify(ARCH_VIEWS)}</script>`,
  });
}

export function renderDocsPage({ siteOrigin = "https://counterflare.dev" } = {}) {
  const code = (label, bodyText) => `<div class="console">
    <div class="console-bar"><span class="console-dots" aria-hidden="true"><i></i><i></i><i></i></span><span class="console-label">${label}</span></div>
    <pre class="console-out">${bodyText}</pre>
  </div>`;

  const docsJsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "TechArticle",
        headline: "Counterflare Documentation — Quickstart, Form Widget, WAF & Paid APIs",
        description: "Deploy Counterflare on Docker, Caddy, Next.js, Cloudflare Workers, or Express in 60 seconds.",
        url: `${siteOrigin}/docs`,
        image: `${siteOrigin}/images/og-card.jpg`,
        author: { "@type": "Organization", name: "Counterflare" },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: `${siteOrigin}/` },
          { "@type": "ListItem", position: 2, name: "Documentation", item: `${siteOrigin}/docs` },
        ],
      },
    ],
  };

  const body = `
  <aside class="docs-side">
    <nav class="docs-nav" aria-label="Documentation sections">
      <p class="docs-nav-h">Developer guide</p>
      <a href="#quickstart">Quickstart</a>
      <a href="#status">Built vs. roadmap</a>
      <a href="#suite">Perimeter modules</a>
      <a href="#turnstile">Form widget</a>
      <a href="#apishield">Paid APIs &amp; hardware</a>
      <a href="#rollout">Observe &rarr; enforce</a>
      <a href="#anycast">Decentralized roadmap</a>
    </nav>
  </aside>

  <article class="docs-body">
    <h1>Counterflare documentation</h1>
    <p class="docs-lede">Counterflare v1 is an open-source (Apache-2.0) HTTP 402 proof-of-work gate, priority FIFO Waiting Room with Hardware Pass Express bypass, first-party form verifier, and keyless paid-API reverse proxy built on <code>quai/scrypt-v1</code> and <code>quai/sha256d-v1</code>.</p>

    <h2 id="quickstart">Quickstart</h2>
    <p>Run the v1 gate locally (plus the optional local Hardware Pass daemon on <code>127.0.0.1:8402</code>):</p>
    ${code("Terminal", `npx counterflare demo
# Protected site:      http://127.0.0.1:8788/
# Loopback admin:      http://127.0.0.1:8788/__counterflare/dashboard (Bearer token in terminal)

# Optional — start local Hardware Pass / desk-miner bridge on http://127.0.0.1:8402:
npx counterflare miner`)}
    <p>Omit <code>--pay-to</code> and Counterflare grinds a real spendable secp256k1 Quai Cyprus-1 keypair (<code>0x00…</code>) and saves it to <code>.counterflare-wallet.json</code> with <code>0600</code> permissions.</p>

    <h2 id="status">Implementation status (v1 Built vs. Roadmap)</h2>
    <p>Counterflare separates what runs in production v1 code today from what is in protocol specification:</p>
    <ul>
      <li><strong>Built &amp; shipping (v1):</strong> Stateless HMAC <code>402</code> offers (<code>0 B</code> RAM per unpaid <code>402</code>), 3-offer self-selection (Standard fixed <code>1,024 H</code> browser lotto session, Express share-grade work + explicitly paired <code>npx counterflare miner</code> on <code>127.0.0.1:8402</code> with global compute budget &amp; Chrome Local Network Access, and atomic slot-reserved <code>local-hmac</code> simulation vouchers), atomic slot acquisition <em>before</em> settlement across 3 separate capacity budgets (<code>standard</code>, <code>express</code>, and HMAC-verified <code>trusted</code> app/pre-surge sessions), expiring one-time <code>x402_queue</code> FIFO Waiting Room tickets with abandoned head-of-line eviction, EIP-1559 Express-only scaling, configurable route classes (<code>public_static</code>, <code>interactive_app</code>, <code>metered_api</code>), <code>&lt;counterflare-verify&gt;</code> widget (<code>x402_verify</code>), Lockdown/no-WASM fallback queue, FCrDNS verified search-bot pass-through + OpenGraph <code>402</code> meta preservation, Caddy v2 <code>caddy/go.mod</code> directive, live StratumX share client, and spendable Cyprus-1 keypair generator.</li>
      <li><strong>Built Lite / Preview (v1):</strong> 5-rule normalized post-gate OWASP pattern filter (not full Coraza CRS) and single-node <code>local-hmac</code> simulation <code>channel</code> vouchers (<code>asset: "QUAI-LOCAL-VOUCHER"</code>, <code>onChainFunded: false</code>; confirmed on-chain QUAI escrow &amp; redemption is on the roadmap).</li>
      <li><strong>Roadmap (Architecture spec, not yet deployed):</strong> Multi-ASN RPKI BGP Anycast edge network, 2-hop blinded WireGuard/QUIC origin relays, slashable <code>X-Edge-Receipt</code> distributed CDN cache, and on-chain <code>BandwidthEscrow</code> / native <code>Qi</code> settlement contracts.</li>
    </ul>

    <h2 id="suite">Perimeter modules</h2>
    <div class="table-wrap docs-table">
      <table class="cmp">
        <thead><tr><th scope="col">Capability</th><th scope="col">Status</th><th scope="col">Mechanism</th></tr></thead>
        <tbody>
          <tr><th scope="row">Form verify</th><td><span class="tag tag-sm tag-proof">Built · v1</span></td><td><code>&lt;24 KB</code> self-solving 402 page, <code>&lt;counterflare-verify&gt;</code> element (<code>x402_verify</code>), no-WASM queue fallback, and atomic <code>/__counterflare/verify</code> API.</td></tr>
          <tr><th scope="row">Self-selecting lanes</th><td><span class="tag tag-sm tag-proof">Built · v1</span></td><td>Stateless HMAC offers: Standard (subnet-isolated &le;4&times; cap) + Express (EIP-1559 utilization scaling, never locks out phones).</td></tr>
          <tr><th scope="row">Paid APIs</th><td><span class="tag tag-sm tag-proof">Built · v1</span></td><td>Configurable route classes (<code>interactive_app</code> vs. <code>metered_api</code>), live StratumX share submission, and capacity-reserved vouchers.</td></tr>
          <tr><th scope="row">Post-gate filter</th><td><span class="tag tag-sm tag-proof">Built · v1 Lite</span></td><td>5 normalized SQLi, XSS, LFI, RCE, and SSRF rules executed strictly after 402 or session admission.</td></tr>
          <tr><th scope="row">Rate limiting</th><td><span class="tag tag-sm tag-proof">Built · v1</span></td><td>Paced <code>x402_access</code> grants + per-<code>/24</code> subnet floor so dropping cookies cannot bypass limits.</td></tr>
          <tr><th scope="row">Auto-TLS</th><td><span class="tag tag-sm tag-proof">Built · Caddy v2</span></td><td>Caddy v2 <code>caddy/</code> submodule for Let's Encrypt TLS 1.3 &amp; HTTP/3 + <code>425</code> 0-RTT replay guard.</td></tr>
          <tr><th scope="row">Waiting room &amp; Express</th><td><span class="tag tag-sm tag-proof">Built · v1</span></td><td>Pre-surge priority + signed <code>x402_queue</code> FIFO tickets + 1-click <code>127.0.0.1:8402</code> Hardware Pass line skip.</td></tr>
        </tbody>
      </table>
    </div>

    <h2 id="turnstile">Form widget</h2>
    <p>Protect sign-up, login, or checkout forms without third-party trackers:</p>
    ${code("signup.html", `&lt;script type="module" src="/__counterflare/widget.js"&gt;&lt;/script&gt;

&lt;form method="POST" action="/signup"&gt;
  &lt;input type="email" name="email" required /&gt;
  &lt;counterflare-verify field-name="x402_verify"&gt;&lt;/counterflare-verify&gt;
  &lt;button type="submit"&gt;Sign up&lt;/button&gt;
&lt;/form&gt;`)}
    <p>Redeem the one-time token on your backend via <code>POST /__counterflare/verify</code> with <code>{"token": req.body.x402_verify}</code>.</p>

    <h2 id="apishield">Paid APIs &amp; hardware</h2>
    <p>Call protected endpoints from browsers, Node, or AI agents with <code>counterflareFetch()</code>:</p>
    ${code("agent.mjs", `import { counterflareFetch } from "@counterflare/fetch";

const res = await counterflareFetch("https://api.example.com/v1/search", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ query: "decentralized edge" }),
});`)}
    <p>Pass <code>externalSolver</code> to offload high-tier proofs to a $99 desk miner or GPU (&lt;80 ms), or pass <code>fastLaneVoucher</code> for zero-hash QUAI channel settlement.</p>

    <h2 id="rollout">Observe &rarr; enforce</h2>
    <ol>
      <li>Boot with <code>--enforcement observe</code>—100% of traffic passes while Counterflare logs route decisions.</li>
      <li>Add webhook bypasses (e.g. <code>/webhooks/stripe</code>) in <code>/__counterflare/dashboard</code>.</li>
      <li>Flip to <strong>Enforce</strong> in one click once verified; revert anytime.</li>
    </ol>

    <h2 id="anycast">Decentralized edge (Roadmap)</h2>
    <p><strong>Roadmap specification (not yet deployed in v1):</strong> Multi-operator expansion adds offline-signed multi-provider DNSSEC, distributed edge caching with signed <code>X-Edge-Receipt</code> proofs, 2-hop blinded WireGuard/QUIC origin tunnels, and on-chain <code>BandwidthEscrow</code> settlement on Quai Cyprus-1.</p>
    <figure class="docs-figure">
      <img src="/images/arch-network.webp" width="1440" height="810" loading="lazy" decoding="async" alt="Counterflare Anycast edge and 2-hop blinded origin tunnel schematic" />
    </figure>
  </article>`;

  return shellHtml({
    title: "Counterflare Docs — 60s Quickstart, HTTP 402 WAF & Keyless Paid APIs",
    description:
      "Install Counterflare on Docker, Caddy, Next.js, Workers, or Express. Add silent form verification, post-gate OWASP WAF, and HTTP 402 paid APIs.",
    pathname: "/docs",
    siteOrigin,
    ogType: "article",
    jsonLd: docsJsonLd,
    bodyClass: "docs-page",
    mainClass: "docs",
    body,
  });
}

function renderNotFoundPage({ siteOrigin }) {
  const body = `
  <section class="page-head">
    <div class="band-in">
      ${crumbsHtml([["404"]])}
      <h1>Page not found.</h1>
      <p class="page-lede">That route does not match an active Counterflare module or documentation page.</p>
      <div class="page-ctas">
        <a class="btn btn-flare btn-lg" href="/products">Browse all 7 modules</a>
        <a class="btn btn-line btn-lg" href="/">Back to home</a>
      </div>
    </div>
  </section>`;

  return shellHtml({
    title: "404 — Page Not Found | Counterflare",
    description: "Page not found.",
    pathname: "/404",
    siteOrigin,
    body,
  });
}

export function renderPage(pathname, { siteOrigin = "https://counterflare.dev" } = {}) {
  const clean = pathname !== "/" ? pathname.replace(/\/+$/, "") : "/";
  if (clean === "/") return { status: 200, html: renderHomePage({ siteOrigin }) };
  if (clean === "/products") return { status: 200, html: renderProductsIndexPage({ siteOrigin }) };
  if (clean.startsWith("/products/")) {
    const slug = clean.slice("/products/".length);
    const idx = PRODUCTS.findIndex((p) => p.slug === slug);
    if (idx === -1) return { status: 404, html: renderNotFoundPage({ siteOrigin }) };
    return { status: 200, html: renderProductDetailPage(PRODUCTS[idx], idx, { siteOrigin }) };
  }
  if (clean === "/how-it-works") return { status: 200, html: renderHowItWorksPage({ siteOrigin }) };
  if (clean === "/network") return { status: 200, html: renderNetworkPage({ siteOrigin }) };
  if (clean === "/economics") return { status: 200, html: renderEconomicsPage({ siteOrigin }) };
  if (clean === "/sandbox") return { status: 200, html: renderSandboxPage({ siteOrigin }) };
  if (clean === "/deploy") return { status: 200, html: renderDeployPage({ siteOrigin }) };
  if (clean === "/docs") return { status: 200, html: renderDocsPage({ siteOrigin }) };
  return null;
}
