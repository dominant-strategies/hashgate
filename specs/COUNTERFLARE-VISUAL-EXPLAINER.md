# Counterflare: How It Works — Plain-Language Visual Guide

*Visual companion to the [engineering specification](COUNTERFLARE-IEEE-7-LAYER-SPEC.pdf). Also available as [HTML](COUNTERFLARE-VISUAL-EXPLAINER.html).*

---

## 1. What Counterflare Is (in 60 Seconds)

Today, one company sits in front of roughly a fifth of the web. When it pushes one bad configuration update, millions of websites go dark at the same time. Meanwhile, AI crawlers scrape websites for free, site owners pay steep monthly firewall and bandwidth bills, and normal human visitors get stuck clicking fire hydrants and traffic lights.

**Counterflare replaces that with three simple rules:**

1. **Protected Pages Require Admission (`policy: always`).** A regular browser can solve a small puzzle without a wallet, plugin, or CAPTCHA. Operators can meter paid APIs separately.
2. **No Single Company in the Middle:** Start today by running Counterflare as free open-source software on your own server, Docker setup, or Vercel app. When you want global CDN and DDoS scale, independent bare-metal operators serve your traffic while your SSL and DNS keys stay safely on your own server.
3. **Your Real Server IP Stays Invisible:** Your origin server closes all public ports and dials *out* through a 2-hop blinded tunnel—so neither attackers nor the edge servers delivering your site ever learn your real IP address.

![Counterflare Network Overview — Cylinder Node Map](figures/plain_fig1_network.png)

> **Golden Speed Rule — Live Traffic Never Waits on the Blockchain:** Every DNS lookup, cached file, session pass, and puzzle check happens in local server RAM in microseconds. The Quai blockchain runs quietly in the background to supply live mining block templates, sync config version hashes, and settle operator payouts in hourly batches.

---

## 2. Browser Admission, Paid APIs, and Traffic Limits

Protected routes require a valid grant or payment even when a request arrives from a residential IP with a familiar TLS fingerprint. The puzzle puts a cost on opening a session. Mining hardware can solve it quickly, so every session stays subject to traffic limits.

![Browser admission, paid API access, and overload handling](figures/plain_fig2_everyone_pays.png)

- **1. Everyday Human Browsers (Zero Wallet, Zero Install):**
  On your first visit, the edge sends a small `<23 KB` self-solving webpage (`HTTP 402`). Your browser solves a bounded `Scrypt` puzzle, then stops the workers and receives a short-lived, scoped session grant. Only eligible shares submitted on live jobs can go on to earn a Quai payout.
- **2. The `Qi` / `QUAI` Wallet Fast-Lane (`0` Hashing):**
  Visitors with a Quai wallet—or API callers using [batched cumulative vouchers](https://github.com/x402-foundation/x402/blob/main/specs/schemes/batch-settlement/scheme_batch_settlement.md#use-cases) or [metered streaming top-ups](https://github.com/x402-foundation/x402/issues/2273)—skip the puzzle completely. Paying just **`$0.001`** covers `5 MB` of CDN bandwidth **33× over**, unlocking ad-free articles and downloads with no account or credit card.
- **3. Scraper Floods and Hardware Clients:**
  Shield caps browser difficulty and enforces request, concurrency, and egress limits even when clients solve challenges or pay. Unsolved requests earn no mining revenue. At the origin's capacity limit, Shield sheds traffic to keep the service healthy.

---

## 3. How Browsers Find You (Without Extensions or a Master Server)

*"If there's no central Cloudflare company and visitors don't install an extension, how does Safari or Chrome know which server to talk to?"*

It uses two standard features built into the Internet backbone since the 1990s: **Domain Glue Records** and **BGP Anycast**.

![Zero-Master-Server Browser Routing & Anycast Failover](figures/plain_fig3_dns_discovery.png)

1. **Glue IPs at Your Domain Registrar (`$0` extra):** Instead of pointing your domain at `ns.cloudflare.com`, you set glue records under your own domain (`ns1.yoursite.com = 198.51.100.53`, `ns2 = 203.0.113.53`) at Namecheap, Porkbun, or Route53.
2. **1 IP = 5 Cities Worldwide (BGP Anycast):** Five independent data-center operators (in Virginia, Frankfurt, Tokyo, Los Angeles, and São Paulo—the same kind of bare-metal teams that run Quai miners, ETH/Solana validators, and regional VPS hosts) all legally announce `198.51.100.0/24` over BGP. Internet fiber routers automatically send Berlin visitors to Frankfurt and Japanese visitors to Tokyo. If Pool A ever hiccups, browsers automatically switch to backup Pool B (`203.0.113.x`) in ~250 ms.
3. **How Servers Discover Each Other Without a Company API:** Just like Bitcoin or Quai nodes, every staked operator publishes its public key and sync address in `OperatorRegistry` on Quai. New servers read that list from a local Quai node and mesh peer-to-peer.
4. **How Your Real Server IP Stays Hidden From Those Operators:** Your server closes public ports `80` and `443` and dials *out* through **Hop 1 (Guard)** to **Hop 2 (Rendezvous)**. Hop 1 sees your server's IP but has no idea which website is inside the encrypted tunnel; Hop 2 and the Edge PoPs know your website name, but only ever see Hop 1's IP.

---

## 4. Who Pays Whom: Cloudflare Cost Comparison & Operator Earnings

Here is how the money and mining math works in real dollars (no inflationary token printing):

- **How We Fund Traffic.** Publisher fees, funded API usage, or bandwidth escrow cover delivery costs. Actual mining payouts are a separate rebate. A valid browser proof may earn no reward, and even paid traffic uses capacity.
- **Zero-Wallet Day 1 for Regular Web Developers:** If you deploy Counterflare without pasting a crypto wallet, it auto-generates a local receive-only Quai key on your server. You can deploy it purely to stop scrapers—and sweep won Quai rewards later whenever you want.

![Counterflare Money & Mining Flywheel](figures/plain_fig4_economics.png)

### A. Site Owners: Monthly Bill vs. Cloudflare (and What You Earn Back)

*(Unpaid/rejected `402` bot floods are dropped from RAM and **never** billed to your bandwidth.)*

| Website / App Type | Typical Cloudflare / Cloud Bill | Counterflare Gross Cost | Est. `x402` Earned Back | **Net Monthly Result** |
| --- | --- | --- | --- | --- |
| **1. Self-Hosted Software (Tools 1–7)**<br>*(Own VPS, Docker, or Vercel)* | **$20 – $250+/mo** *(CF Pro/Biz)* | **$0/mo** *(open-source software)* | **+$0 to +$500+/mo** *(100% of bot/API shares)* | **$0 bill + 100% of bot/API upside** |
| **2. Small Indie Site / Blog**<br>*(`<1 TB/mo`, light traffic)* | **$0 – $25/mo** *(no Bot Mgmt or API Shield on CF Free)* | **$0/mo** *(Work-Funded Free Edge Tier)* | **$0/mo** *(PoP keeps `402` shares to fund free CDN)* | **$0/mo** *(full CDN + WAF + bot wall)* |
| **3. AI-Scraped Docs / News Site**<br>*(`15 TB/mo` + `10M` AI crawls)* | **$250 – $600/mo** *(CF Business)*<br>**$1,200 – $2,200/mo** *(Vercel/AWS)* | **~$95 – $115/mo** *(~$6/TB `BandwidthEscrow`)* | **+$1,500 – $2,500/mo** *(if 20% of crawls pay `$0.001`)* | **+$1,400 to +$2,400/mo net profit** |
| **4. Keyless Public AI / Data API**<br>*(`25M` agent calls/mo)* | **$200 – $1,500/mo** *(Stripe can't bill `$0.001` calls)* | **~$40 – $120/mo** | **+$12,500 – $50,000/mo** *(`$0.0005–$0.002` / call)* | **+$12,400 to +$49,800/mo** *(no API keys)* |
| **5. Large SaaS / Media Platform**<br>*(`200 TB/mo` human assets)* | **$3,500 – $12,000+/mo** *(CF Ent.)*<br>**$7,000 – $18,000/mo** *(AWS)* | **~$1,100 – $1,400/mo** *(`BandwidthEscrow`)* | **+$50 – $2,000+/mo** *(lotto shares + `Qi` passes)* | **70–90%+ lower net infra bill** |

### B. What Visitors, Glue Nodes & Edge Operators Pay and Earn

| Participant / Node Role | Out-of-Pocket Cost | What They Get or Earn *(Analytical Design Estimates\*)* |
| --- | --- | --- |
| **Human Browser Visitor** | **`$0` wallet required** (~0.25s puzzle ≈ `$0.0000001` battery) *or* **`$0.001–$0.05`** `Qi`/`QUAI` instant pass | Zero CAPTCHAs, zero cross-site tracking cookies, `0%` CPU while reading, optional ad-free pages. |
| **Power User (`$99` Bitaxe / GPU)** | **`$0` wallet spend** (~`$0.0001` home electricity/call) | `<100 ms` account-free physical "Fast-Pass" across paid APIs and websites. |
| **10G Bare-Metal Edge PoP**<br>*(Data-center server + BGP ASN)* | **$900 – $1,300/mo** server rent + refundable `QUAI` stake | **+$700–$1,300/mo net** early fill (~10% pipe) → **+$4,000–$5,500/mo net** steady fill (~30% pipe; **+$1.2K–$2K/mo** long-term competitive equilibrium). |
| **Port-53 DNS Glue Node**<br>*(Serves `ns1..ns2` glue IPs)* | **`$0` extra box** on 10G PoP (+ ~$28/mo share of `/24` IP lease), or **$70–$180/mo** standalone | Earns capped DNS retainer weighted by Watchtower uptime (~`$0.15–$0.30`/1M queries, half of Route53), netting **+$100–$400/mo**. |
| **2-Hop Privacy Relay Glue Node**<br>*(No BGP or ASN needed!)* | **`$4–$6/mo`** private VPS (site-owned) or **$40–$150/mo** community relay VPS + stake | Community relay operators earn dynamic origin-tunnel bandwidth shares, netting **+$80–$250/mo profit** (easiest entry node). |
| **Watchtower Auditor Node** | **$15 – $30/mo** lightweight VPS | Shares 3–5% audit pool (**+$50–$250/mo**) + **20–30% bounty** when catching a cheating PoP's signed receipt. |

---

## 5. Rollout: Use Tools 1–7 Today With $0 Hardware, Scale to 8–12 Next

| Ships Out-of-the-Box in Pure Software ($0 Hardware Run by Us) | Added by the Global Staked Edge Network (Bare-Metal PoPs) |
| --- | --- |
| **1. Turnstile Replacement** (`<23 KB` `402` page + form widget + `x402Fetch`)<br>**2. Bot Management** (fixed work admission and verified exemptions)<br>**3. API Shield** (Keyless per-call `work`, L1 `QUAI`/`Qi`, & [batched channel vouchers](https://github.com/x402-foundation/x402/blob/main/specs/schemes/batch-settlement/scheme_batch_settlement_evm.md#channel-creation-and-deposits))<br>**4. Web Application Firewall** (Open `Coraza` OWASP rules run *after* payment)<br>**5. Smart Rate Limiting** (fixed browser work and hard capacity limits)<br>**6. Auto SSL/TLS** (Built-in Caddy Let's Encrypt TLS 1.3, HTTP/2 & HTTP/3)<br>**7. Waiting Room** (bounded waiting room for anonymous visitors) | **8. Global Edge CDN** (`Souin` RAM/NVMe cache with signed receipts)<br>**9. Decentralized Port-53 DNS** (Offline-signed `DNSSEC` across ASNs)<br>**10. L3/L4 Volumetric DDoS Scrubbing** (Wire-speed NIC `eBPF/XDP` drop)<br>**11. Multi-Region Load Balancing** (Anycast + health-checked failover)<br>**12. Blinded Smart Routing** (Multiplexed 2-hop WireGuard/QUIC relays) |

*\*Note on Current Prototype vs. Analytical Targets: The `3.1 KB` WebAssembly Scrypt solver, `22.9 KB` self-solving `402` webpage, single-owner replay protection, immutable session grants, and local proxy gate are built and browser-tested today. Global multi-ASN throughput, server verification latencies, EVM slashing gas costs, and monthly operator profit ranges are analytical design models to be benchmarked on pilot hardware and Quai Cyprus-1. For formal equations and wire formats, see [`COUNTERFLARE-IEEE-7-LAYER-SPEC.pdf`](COUNTERFLARE-IEEE-7-LAYER-SPEC.pdf).*
