// ---------- Traffic, Earn, Network, Manage ----------
function addBypassModal() {
  if (!requireAdmin()) return;
  const input = h("input", { class: "input mono", placeholder: "/webhooks/stripe", "aria-label": "Path" });
  openModal({
    title: "Add a bypass rule",
    desc: "Requests matching this path skip the 402 challenge (the WAF still runs). Use it for webhooks, health checks and public assets.",
    body: [
      h("label", { class: "field" }, h("span", { text: "Path prefix" }), input, h("small", {}, "A prefix like ", h("code", { text: "/webhooks/" }), " matches everything below it; ", h("code", { text: "=/healthz" }), " matches that exact path only.")),
    ],
    submitText: "Add rule",
    onSubmit: async () => {
      const v = input.value.trim();
      if (!v) return false;
      return Boolean(await admin({ addBypass: v }, `Bypass added: ${v}`));
    },
  });
}
function setLocationModal() {
  if (!requireAdmin()) return;
  const cur = C()?.node.location;
  const lat = h("input", { class: "input num", type: "number", step: "0.01", min: -90, max: 90, value: cur?.lat ?? "", "aria-label": "Latitude" });
  const lon = h("input", { class: "input num", type: "number", step: "0.01", min: -180, max: 180, value: cur?.lon ?? "", "aria-label": "Longitude" });
  const label = h("input", { class: "input", maxlength: 60, value: cur?.label ?? "", placeholder: "Frankfurt", "aria-label": "Label" });
  const geoBtn = h("button", {
    class: "btn sm",
    type: "button",
    onclick: () => {
      if (!navigator.geolocation) return toast("Geolocation isn't available in this browser", true);
      geoBtn.disabled = true;
      navigator.geolocation.getCurrentPosition(
        (p) => {
          lat.value = p.coords.latitude.toFixed(2);
          lon.value = p.coords.longitude.toFixed(2);
          geoBtn.disabled = false;
        },
        () => {
          toast("Location permission denied", true);
          geoBtn.disabled = false;
        },
        { timeout: 8000 },
      );
    },
  }, icon("pin"), "Use this browser's location");
  openModal({
    title: "Pin this node on the map",
    desc: "Where this point of presence runs. It's only used to draw the node on the globe and it isn't persisted across restarts. Use --location or PROOFPASS_LOCATION for that.",
    body: [h("div", { class: "grid g2" }, h("label", { class: "field" }, h("span", { text: "Latitude" }), lat), h("label", { class: "field" }, h("span", { text: "Longitude" }), lon)), h("label", { class: "field" }, h("span", { text: "Label" }), label), h("div", {}, geoBtn)],
    actions: cur ? [h("button", { class: "btn danger", type: "button", text: "Clear", onclick: async () => (await admin({ location: null }, "Location cleared")) && closeOverlay() })] : [],
    submitText: "Pin node",
    onSubmit: async () => Boolean(await admin({ location: { lat: Number(lat.value), lon: Number(lon.value), label: label.value } }, "Node pinned")),
  });
}
function meterRow(label, used, limit, color = "var(--data)") {
  const pct = limit ? Math.min(100, (100 * used) / limit) : 0;
  return h(
    "div",
    { style: { marginBottom: "16px" } },
    h("div", { class: "row between small" }, h("span", { class: "b", text: label }), h("span", { class: "num muted", text: `${fmtInt(used)} / ${fmtInt(limit)}` })),
    h("div", { class: "meter", style: { marginTop: "6px" } }, h("i", { style: { width: `${pct}%`, background: color } })),
  );
}

PAGES["traffic/waiting-room"] = simplePage({
  ic: "hourglass",
  title: "Waiting Room",
  desc: "During a genuine origin surge, overflow browsers queue in a fair first-in, first-out line instead of solving harder puzzles. Hardware-pass holders can skip the line.",
  build(root) {
    const ks = [kpiTile("In queue", "users", { dashed: false }), kpiTile("Now serving", "hourglass", { dashed: false }), kpiTile("Origin slots in use", "server", { dashed: false }), kpiTile("Queued responses", "clock", { dashed: false })];
    const pools = h("div");
    const chart = h("div");
    const cfg = h("div");
    add(
      root,
      h("div", { class: "grid g4" }, ks.map((k) => k.el)),
      h("div", { class: "grid g2 mt" }, card({ title: "Capacity pools", sub: "Slots are taken before a proof is settled, and pools never starve each other", body: pools }), card({ title: "Queue configuration", body: cfg })),
      card({ title: "Queued responses over time", body: chart, cls: "mt", actions: rangeSeg() }),
    );
    return {
      update() {
        const c = C();
        const w = c.waitingRoom;
        const t = T();
        ks[0].set(fmtInt(w.queueDepth), w.queueDepth ? "browsers holding a ticket" : "nobody waiting");
        ks[1].set(`#${w.servingSeq}`, `next ticket #${w.nextSeq}`);
        ks[2].set(`${fmtInt(c.node.activeOriginSlots)} / ${fmtInt(c.node.maxOriginConcurrent)}`, `${fmtPct(c.node.activeOriginSlots, c.node.maxOriginConcurrent, 0)} of concurrency`);
        ks[3].set(fmtInt(t.totals.queued), RANGE_TEXT[t.range]);
        fill(
          pools,
          meterRow("Shared standard pool", w.pools.shared.used, w.pools.shared.limit),
          meterRow("Express reserve", w.pools.express.used, w.pools.express.limit, "var(--s-settled)"),
          meterRow("Trusted reserve (app sessions, pre-surge visitors)", w.pools.trusted.used, w.pools.trusted.limit, "var(--s-passed)"),
          h("p", { class: "small muted", style: { margin: 0 } }, `${fmtInt(S.data.expressQueueBypasses ?? 0)} express holders have cut the line since start.`),
        );
        fill(
          cfg,
          kvGrid([
            ["Surge policy", h("code", { text: w.surgePolicy })],
            ["Surge active", w.surgeSince ? `since ${fmtClock(w.surgeSince * 1000)}` : "no"],
            ["Ticket lifetime", fmtDur(w.queueTicketTtlSec)],
            ["Abandoned after", `${(w.queueAbandonMs / 1000).toFixed(0)}s without polling`],
            ["Admission", "Strict FIFO · one-time ticket ids · head-of-line eviction"],
          ]),
        );
        lineChart(chart, { t: t.series.t, values: t.series.queued, label: "Queued", color: "var(--s-challenged)", height: 180, bucketSec: t.series.bucketSec });
      },
    };
  },
});

PAGES["traffic/routes"] = simplePage({
  ic: "route",
  title: "Routes & bypass",
  desc: "Every path is classified before the gate decides. Interactive pages earn a session, metered APIs pay per call, and bypassed paths go straight through.",
  build(root) {
    const origin = h("div");
    const classes = h("div");
    const bypass = h("div");
    const testIn = h("input", { class: "input mono grow", placeholder: "/api/search?q=shoes", "aria-label": "Path to classify" });
    const testOut = h("div");
    add(
      root,
      h("div", { class: "grid g2" }, card({ title: "Origin", body: origin }), card({
        title: "Route tester",
        sub: "Ask the node how it would classify a path",
        body: [
          h(
            "form",
            {
              class: "row",
              onsubmit: async (e) => {
                e.preventDefault();
                if (!requireAdmin()) return;
                const r = await api("/__proofpass/admin", { method: "POST", body: { classifyPath: testIn.value || "/" } });
                if (!r.ok) return toast(ERROR_TEXT[r.json.error] ?? "Couldn't classify", true);
                const k = r.json.classify;
                fill(testOut, h("div", { class: "row mt" }, h("code", { text: k.path }), icon("chevR"), h("span", { class: "pill info", text: ROUTE_TEXT[k.routeClass]?.[0] ?? k.routeClass }), k.bypass ? h("span", { class: "small muted" }, "via bypass ", h("code", { text: k.bypass })) : null));
              },
            },
            testIn,
            h("button", { class: "btn", type: "submit", text: "Classify" }),
          ),
          testOut,
        ],
      })),
      card({ title: "Route classes", body: classes, cls: "mt", bodyCls: "flush" }),
      card({ title: "Bypass rules", sub: "Skip the 402 for these paths (the WAF still runs)", actions: h("button", { class: "btn sm", type: "button", onclick: addBypassModal }, icon("plus"), "Add rule"), body: bypass, cls: "mt", bodyCls: "flush" }),
    );
    return {
      update() {
        const c = C();
        const r = c.routes;
        const t = T();
        if (changed(origin, r.origin)) {
          const o = r.origin;
          const upstream =
            o.kind === "url" ? h("code", { text: o.url ?? o.host }) :
            o.kind === "socket" ? (o.socket ? h("code", { text: o.socket }) : "Private origin socket") :
            o.kind === "custom" ? "Custom handler (embedded app)" : "Built-in demo page";
          const forwarding =
            o.kind === "url" ? "Reverse proxy with hop-by-hop headers stripped and redirects passed through" :
            o.kind === "socket" ? "HTTP reverse proxy over a Unix socket" : "Served in-process";
          fill(
            origin,
            kvGrid([
              ["Upstream", upstream],
              ["Forwarding", forwarding],
            ]),
            o.kind === "demo" ? h("p", { class: "small muted", style: { margin: "12px 0 0" } }, "Protect your app with ", h("code", { text: "node bin/proofpass.mjs run --origin http://127.0.0.1:3000" }), ".") : null,
          );
        }
        fill(
          classes,
          h(
            "table",
            { class: "tbl" },
            h("thead", {}, h("tr", {}, ["Class", "Matches", "Behavior", "Requests"].map((x, i) => h("th", { class: i === 3 ? "r" : "", text: x })))),
            h(
              "tbody",
              {},
              [
                ["interactive_app", r.interactiveApiPrefixes.length ? `Everything else, plus ${r.interactiveApiPrefixes.join(", ")}` : "Everything not matched below"],
                ["metered_api", r.meteredApiPrefixes.join(", ") || "—"],
                ["public_static", `${r.bypassCount} bypass rule${r.bypassCount === 1 ? "" : "s"}, /favicon.ico, /robots.txt`],
              ].map(([k, m]) => h("tr", {}, h("td", {}, h("div", { class: "b", text: ROUTE_TEXT[k][0] }), h("div", { class: "sub mono", text: k })), h("td", { class: "mono small", text: m }), h("td", { class: "muted", text: ROUTE_TEXT[k][1] }), h("td", { class: "r num", text: fmtInt(t.routes[k] ?? 0) }))),
            ),
          ),
        );
        if (!changed(bypass, [r.bypassPrefixes ?? null, r.bypassCount])) return;
        if (!r.bypassPrefixes) return fill(bypass, h("div", { style: { padding: "12px 16px" } }, lockedNote(`${r.bypassCount} rule${r.bypassCount === 1 ? "" : "s"} configured. Sign in to view and edit them.`)));
        fill(
          bypass,
          r.bypassPrefixes.length
            ? h(
                "table",
                { class: "tbl" },
                h("tbody", {}, r.bypassPrefixes.map((p) => h("tr", {}, h("td", { class: "mono", text: p }), h("td", { class: "muted small", text: p.startsWith("=") ? "Exact path" : "Prefix" }), h("td", { class: "r" }, h("button", { class: "icon-btn", type: "button", title: "Remove", "aria-label": `Remove ${p}`, onclick: () => admin({ removeBypass: p }, `Removed ${p}`) }, icon("trash")))))),
              )
            : h("div", { class: "empty" }, h("b", { text: "No bypass rules" }), "Add webhook endpoints and health checks so they never see a 402."),
        );
      },
    };
  },
});
const ROUTE_TEXT = {
  interactive_app: ["Interactive app", "402 interstitial → WASM proof → paced x402_access session cookie"],
  metered_api: ["Metered API", "Every call carries its own proof or voucher (PAYMENT-SIGNATURE); JSON bodies validated"],
  public_static: ["Bypass", "No challenge; still passes the post-gate WAF"],
};

PAGES["traffic/apis"] = simplePage({
  ic: "plug",
  title: "Paid APIs",
  desc: "Metered routes turn every API call into a payment: agents and scripts solve a proof per request (or present a voucher), and humans never see a key or an account.",
  build(root) {
    const ks = [kpiTile("API requests", "plug", { dashed: false }), kpiTile("Rejected by API Shield", "shieldX", { dashed: false }), kpiTile("Proofs settled", "check", { dashed: false }), kpiTile("Vouchers settled", "wallet", { dashed: false })];
    const cfg = h("div");
    const recent = h("div");
    const snippet = `import { proofPassFetch } from "@proofpass/fetch";

// Solves the node's 402 proof automatically, then retries with PAYMENT-SIGNATURE.
const res = await proofPassFetch("${location.origin}/api/pay-per-call", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ query: "hello" }),
});
console.log(res.status, await res.json());`;
    add(
      root,
      h("div", { class: "grid g4" }, ks.map((k) => k.el)),
      h(
        "div",
        { class: "grid g2 mt" },
        card({ title: "Configuration", body: cfg }),
        card({ title: "Call it from code", body: h("div", { class: "codebox" }, h("pre", { class: "code", text: snippet }), h("button", { class: "btn sm", type: "button", onclick: () => copyText(snippet, "Snippet copied") }, icon("copy"), "Copy")) }),
      ),
      card({ title: "Recent API calls", body: recent, cls: "mt", bodyCls: "flush", actions: h("a", { class: "btn sm ghost", href: "#/logs/access?q=%2Fapi%2F" }, "All", icon("chevR")) }),
    );
    let last = 0;
    async function loadRecent() {
      if (Date.now() - last < 4000) return;
      last = Date.now();
      const r = await api("/__proofpass/logs?type=access&q=%2Fapi%2F&limit=8");
      if (!r.ok) return fill(recent, h("div", { style: { padding: "12px 16px" } }, lockedNote()));
      const es = r.json.entries ?? [];
      fill(
        recent,
        es.length
          ? h("table", { class: "tbl" }, h("tbody", {}, es.map((e) => h("tr", { class: "click", onclick: () => openEntry(e) }, h("td", { class: "nowrap num muted", text: fmtClock(e.ts) }), h("td", { class: "mono", text: `${e.method} ${e.path}` }), h("td", {}, statusPill(e.status)), h("td", {}, outcomePill(e.outcome)), h("td", { class: "muted small trunc", text: e.ua })))))
          : h("div", { class: "empty", text: "No API calls yet" }),
      );
    }
    return {
      update() {
        const c = C();
        const t = T();
        ks[0].set(fmtInt(t.routes.metered_api ?? 0), RANGE_TEXT[t.range]);
        ks[1].set(fmtInt(t.security["API Shield"] ?? 0), "invalid JSON bodies");
        ks[2].set(fmtInt(S.data.proofsSettled), `${fmtHashes(c.payouts.hashesSettled)} of work since start`);
        ks[3].set(fmtInt(c.payouts.vouchersSettled), "local-hmac simulation");
        if (changed(cfg, c.routes))
          fill(
            cfg,
            kvGrid([
              ["Metered prefixes", h("span", { class: "row" }, c.routes.meteredApiPrefixes.map((p) => h("code", { text: p })))],
              ["SPA JSON routes", c.routes.interactiveApiPrefixes.length ? h("span", { class: "row" }, c.routes.interactiveApiPrefixes.map((p) => h("code", { text: p }))) : "none (they ride the browser session)"],
              ["Express-only API", c.routes.expressOnlyApi ? "yes — hardware pass or voucher required" : "no — standard proofs accepted"],
              ["Body validation", "POST/PUT JSON must parse (API Shield)"],
              ["Discovery", h("a", { href: "/.well-known/x402", target: "_blank", rel: "noopener" }, "/.well-known/x402")],
            ]),
          );
        loadRecent();
      },
    };
  },
});

PAGES["earn/payouts"] = simplePage({
  ic: "wallet",
  title: "Payouts",
  desc: "Proofs are paid for in work. Share-grade work goes live to Quai StratumX and credits this node's wallet.",
  build(root) {
    const wallet = h("div");
    const ks = [kpiTile("Work received", "hash", { dashed: false }), kpiTile("Proofs settled", "check", { dashed: false }), kpiTile("Shares accepted", "layers", { dashed: false }), kpiTile("Vouchers", "wallet", { dashed: false })];
    const chart = h("div");
    const stratum = h("div");
    add(
      root,
      card({ body: wallet }),
      h("div", { class: "grid g4 mt" }, ks.map((k) => k.el)),
      h("div", { class: "grid g2 mt" }, card({ title: "Settled proofs over time", body: chart, actions: rangeSeg() }), card({ title: "Quai StratumX", body: stratum })),
    );
    return {
      update() {
        const c = C();
        const p = c.payouts;
        const t = T();
        if (changed(wallet, [p.payTo, p.autoGeneratedWallet, p.walletPath ?? ""]))
          fill(
            wallet,
            h(
              "div",
              { class: "row between" },
              h(
                "div",
                { style: { minWidth: 0 } },
                h("div", { class: "small muted", text: "Payout wallet (Cyprus-1)" }),
                h("div", { class: "copy-line", style: { marginTop: "4px" } }, h("code", { style: { fontSize: "15px" }, text: p.payTo }), copyBtn(p.payTo, "Address copied")),
                p.walletPath ? h("div", { class: "small muted", style: { marginTop: "4px" } }, "Keyfile ", h("code", { text: p.walletPath }), " (0600)") : null,
              ),
              h("span", { class: `pill ${p.autoGeneratedWallet ? "warn" : "ok"}`, text: p.autoGeneratedWallet ? "Auto-generated" : "Configured" }),
            ),
            p.autoGeneratedWallet ? h("p", { class: "small muted", style: { margin: "12px 0 0" } }, "Back up the keyfile, or restart with ", h("code", { text: "--pay-to 0x00…" }), " to pay out to a wallet you already control.") : null,
          );
        ks[0].set(fmtHashes(p.hashesSettled), "verified at the gate since start");
        ks[1].set(fmtInt(p.proofsSettled), `${fmtInt(p.expressSettled)} express`);
        ks[2].set(fmtInt(p.sharesAccepted), `${fmtInt(p.sharesQueued)} submitted`);
        ks[3].set(fmtInt(p.vouchersSettled), "local-hmac simulation");
        lineChart(chart, { t: t.series.t, values: t.series.settled, color: "var(--s-settled)", label: "Proofs settled", height: 190, bucketSec: t.series.bucketSec });
        const s2 = c.stratum;
        if (changed(stratum, s2))
          fill(
            stratum,
            kvGrid([
              ["Status", s2.configured ? (s2.connected ? h("span", { class: "status" }, h("span", { class: "dot ok" }), "Connected") : h("span", { class: "status" }, h("span", { class: "dot bad" }), "Disconnected")) : h("span", { class: "status" }, h("span", { class: "dot" }), "Not configured")],
              ["Pool", s2.url ? h("code", { text: s2.url }) : s2.configured ? "hidden (sign in)" : "—"],
              ["Live job", s2.hasLiveJob ? "receiving mining.notify" : "local job template"],
              ["Share threshold", s2.liveShareAmount ? fmtHashes(s2.liveShareAmount) : "express base"],
            ]),
            s2.configured ? null : h("p", { class: "small muted", style: { margin: "12px 0 0" } }, "Start the node with ", h("code", { text: "--stratum tcp://pool:3334" }), " to submit qualifying express shares live."),
          );
      },
    };
  },
});

PAGES["network/nodes"] = simplePage({
  ic: "server",
  title: "Nodes",
  desc: "Points of presence running ProofPass. This console manages the node it's served from.",
  build(root) {
    const table = h("div");
    add(
      root,
      card({
        title: "Fleet",
        actions: [h("button", { class: "btn sm", type: "button", onclick: setLocationModal }, icon("pin"), "Pin location"), h("button", { class: "btn sm primary", type: "button", onclick: addNodeModal }, icon("plus"), "Add node")],
        body: table,
        bodyCls: "flush",
        foot: [h("span", { text: "Multi-node fleet view (signed node heartbeats over the anycast mesh) is on the roadmap." }), h("a", { href: "#/network/dns" }, "Roadmap")],
      }),
    );
    return {
      update() {
        const c = C();
        const n = c.node;
        const tone = { healthy: "ok", under_load: "warn", unhealthy: "bad" }[n.health];
        const label = { healthy: "Healthy", under_load: "Under load", unhealthy: "Unhealthy" }[n.health];
        const t = T();
        const lastMin = t.series.total.at(-1) ?? 0;
        fill(
          table,
          h(
            "div",
            { class: "tbl-wrap" },
            h(
              "table",
              { class: "tbl" },
              h("thead", {}, h("tr", {}, ["Node", "Status", "Location", "Listening on", "Runtime", "Uptime", "Load", "Memory"].map((x) => h("th", { text: x })))),
              h(
                "tbody",
                {},
                h(
                  "tr",
                  {},
                  h("td", {}, h("div", { class: "b", text: n.ownerId }), h("div", { class: "sub", text: "this console" })),
                  h("td", {}, h("span", { class: "status" }, h("span", { class: `dot ${tone}` }), label)),
                  h("td", {}, n.location ? n.location.label || `${n.location.lat}, ${n.location.lon}` : h("button", { class: "btn sm ghost", type: "button", onclick: setLocationModal }, icon("pin"), "Pin")),
                  h("td", { class: "mono", text: n.listen }),
                  h("td", {}, h("div", { text: c.runtime }), h("div", { class: "sub", text: n.platform ?? `ProofPass ${c.version}` })),
                  h("td", { class: "nowrap", text: fmtDur(n.uptimeSec) }),
                  h("td", { style: { minWidth: "140px" } }, h("div", { class: "small num", text: `${n.activeOriginSlots}/${n.maxOriginConcurrent} slots · ${fmtInt(lastMin)} req/min` }), h("div", { class: "meter", style: { marginTop: "5px" } }, h("i", { style: { width: `${Math.max(1, n.load * 100)}%`, background: `var(--${tone === "ok" ? "ok" : tone === "warn" ? "warn" : "bad"})` } }))),
                  h("td", { class: "nowrap", text: n.memory ? fmtBytes(n.memory.rss) : "—" }),
                ),
              ),
            ),
          ),
        );
      },
    };
  },
});
function addNodeModal() {
  const cmd = `node bin/proofpass.mjs run \\
  --origin http://127.0.0.1:3000 \\
  --pay-to ${C()?.payouts.payTo ?? "0x00…"} \\
  --location "50.11,8.68,Frankfurt"`;
  openModal({
    title: "Add a node",
    desc: "Run ProofPass in front of any origin. Each node has its own console at /__proofpass/dashboard; pointing several at one wallet pools their payouts.",
    body: [h("div", { class: "codebox" }, h("pre", { class: "code", text: cmd }), h("button", { class: "btn sm", type: "button", onclick: () => copyText(cmd, "Command copied") }, icon("copy"), "Copy")), h("p", { class: "small muted", style: { margin: 0 } }, "Docker: ", h("code", { text: "docker build -t proofpass ./proofpass" }), " — the Caddy build adds automatic TLS and HTTP/3.")],
  });
}

function roadmapPage({ ic, title, milestone, lead, points, spec, diagram }) {
  return {
    narrow: true,
    open: true,
    mount(root) {
      add(
        root,
        pageHead({ ic, title, desc: lead }),
        h(
          "div",
          { class: "road-hero" },
          h(
            "div",
            {},
            h("span", { class: "pill road", text: `Roadmap · ${milestone}` }),
            h("h2", { text: "Not in v1 yet" }),
            h("p", { text: "This is where the feature will live in the console. Here's what's planned and specified so far:" }),
            h("ul", {}, points.map((p) => h("li", { text: p }))),
            h("div", { class: "row mt" }, h("a", { class: "btn", href: spec, target: "_blank", rel: "noopener noreferrer" }, icon("external"), "Read the spec")),
          ),
          diagram(),
        ),
      );
      return {};
    },
  };
}
PAGES["network/tunnels"] = roadmapPage({
  ic: "tunnel",
  title: "Tunnels",
  milestone: "Milestone 3",
  lead: "Expose an origin with no open inbound ports. The origin dials out to a rendezvous node and its TLS key never leaves your machine.",
  points: ["2-hop rendezvous: origin → relay → edge, so no single relay knows both ends", "Keyless TLS 1.3: edge nodes ask your origin's signer, never hold the private key", "Per-tunnel health checks feeding the node status on this console", "Scaffolded in x402-tunnel/"],
  spec: "https://github.com/dominant-strategies/proofpass-spec",
  diagram: () =>
    s(
      "svg",
      { class: "dia", viewBox: "0 0 360 200", role: "img", "aria-label": "Origin dials out through a relay to edge nodes" },
      s("rect", { class: "box", x: 10, y: 80, width: 90, height: 44, rx: 10 }),
      s("text", { x: 55, y: 106, "text-anchor": "middle" }, "Your origin"),
      s("rect", { class: "box", x: 135, y: 80, width: 90, height: 44, rx: 10 }),
      s("text", { x: 180, y: 106, "text-anchor": "middle" }, "Relay"),
      s("rect", { class: "box", x: 260, y: 30, width: 90, height: 40, rx: 10 }),
      s("text", { x: 305, y: 54, "text-anchor": "middle" }, "Edge A"),
      s("rect", { class: "box", x: 260, y: 134, width: 90, height: 40, rx: 10 }),
      s("text", { x: 305, y: 158, "text-anchor": "middle" }, "Edge B"),
      s("path", { class: "live", d: "M100 102H135" }),
      s("path", { class: "wire", d: "M225 96C245 96 240 50 260 50M225 108C245 108 240 154 260 154" }),
      s("text", { x: 118, y: 140, "text-anchor": "middle", style: "font-weight:500" }, "outbound only"),
    ),
});
PAGES["network/dns"] = roadmapPage({
  ic: "globe",
  title: "DNS & Anycast",
  milestone: "Milestones 4–5",
  lead: "Authoritative GeoDNS and a multi-ASN anycast edge, so traffic reaches the nearest healthy ProofPass node.",
  points: ["Port-53 authoritative GeoDNS steering by node health", "BIRD + L7 health watchdog withdraws unhealthy routes", "Krill RPKI ROAs across multiple ASNs", "eBPF/XDP L3/L4 scrubbing ahead of the 402 gate", "Scaffolded in x402-edge-net/"],
  spec: "https://github.com/dominant-strategies/proofpass-spec",
  diagram: () =>
    s(
      "svg",
      { class: "dia", viewBox: "0 0 360 200", role: "img", "aria-label": "One anycast address announced from three nodes" },
      s("circle", { cx: 180, cy: 100, r: 34, class: "box" }),
      s("text", { x: 180, y: 97, "text-anchor": "middle" }, "203.0.113.1"),
      s("text", { x: 180, y: 112, "text-anchor": "middle", style: "font-weight:500" }, "anycast"),
      ...[
        [50, 40, "AS 64500"],
        [310, 40, "AS 64501"],
        [50, 160, "AS 64502"],
        [310, 160, "AS 64503"],
      ].flatMap(([x, y, l]) => [s("rect", { class: "box", x: x - 42, y: y - 18, width: 84, height: 36, rx: 9 }), s("text", { x, y: y + 4, "text-anchor": "middle" }, l), s("path", { class: "wire", d: `M${x} ${y}L180 100` })]),
    ),
});

PAGES["manage/integrations"] = {
  open: true,
  mount(root) {
    const tabs = h("div", { class: "tabs", role: "tablist" });
    const body = h("div");
    add(root, pageHead({ ic: "code", title: "Integrations", desc: "Run ProofPass as a reverse proxy, or drop the gate into the stack you already have." }), tabs, body);
    const payTo = () => C()?.payouts.payTo ?? "0x00…";
    const TABS = [
      ["proxy", "Reverse proxy", () => `# In front of any origin (Node 22+)
node bin/proofpass.mjs run \\
  --origin http://127.0.0.1:3000 \\
  --pay-to ${payTo()} \\
  --admin-token "$PROOFPASS_ADMIN_TOKEN"

# Behind a CDN or load balancer that sets X-Forwarded-For / CF-IPCountry
node bin/proofpass.mjs run --origin http://127.0.0.1:3000 --trust-proxy-headers`, "The full gate: sessions, waiting room, WAF, access rules, telemetry and this console."],
      ["next", "Next.js", () => `// middleware.ts
import { createProofPassNextMiddleware } from "@proofpass/next";

const gate = createProofPassNextMiddleware({
  payTo: "${payTo()}",
  cookieSecret: process.env.PROOFPASS_COOKIE_SECRET, // >= 32 chars
  bypassPrefixes: ["/_next/", "/favicon.ico", "/robots.txt", "/.well-known/", "/api/webhooks/"],
});

export default async function middleware(request) {
  const decision = await gate(request);
  if (decision instanceof Response) return decision; // 402 / 403
}`, "Edge middleware: 402 interstitial and session cookies verified with WebCrypto."],
      ["express", "Express", () => `import express from "express";
import { proofPassExpress } from "@proofpass/express";

const app = express();
app.use(proofPassExpress({ payTo: "${payTo()}", waf: true }));
app.get("/", (req, res) => res.send("protected"));
app.listen(3000);`, "Middleware for an existing Express app."],
      ["worker", "Cloudflare Worker", () => `import { createProofPassWorker } from "@proofpass/cloudflare";

export default createProofPassWorker({
  payTo: "${payTo()}",
  cookieSecret: PROOFPASS_COOKIE_SECRET, // Worker secret, >= 32 chars
});`, "Run the gate in a Worker in front of your origin."],
      ["widget", "Form widget", () => `<!-- In the form you want to protect -->
<form method="post" action="/signup">
  <input name="email" type="email" required />
  <proofpass-verify></proofpass-verify>
  <button>Sign up</button>
</form>
<script type="module" src="/__proofpass/widget.js"><\/script>

// Server side: redeem the single-use token once
const r = await fetch("${location.origin}/__proofpass/verify", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ token: form.get("x402_verify") }),
});
const { success } = await r.json();`, "A Turnstile-style form check with no CAPTCHA: the browser solves a proof and gets a one-time token."],
      ["fetch", "Fetch client", () => `import { proofPassFetch } from "@proofpass/fetch";

// Works in browsers, Node 22+, Deno and Bun
const res = await proofPassFetch("${location.origin}/api/pay-per-call", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ hello: "world" }),
}, { onSettled: (s) => console.log("paid", s.amount, "hashes in", s.elapsedMs, "ms") });`, "For agents and scripts calling metered APIs."],
      ["caddy", "Caddy", () => `# Caddyfile (build with xcaddy — see proofpass/caddy/)
example.com {
  proofpass {
    pay_to ${payTo()}
  }
  reverse_proxy 127.0.0.1:3000
}`, "Automatic TLS 1.3, HTTP/3 and a 425 Too Early guard against 0-RTT replays."],
    ];
    let cur = "proxy";
    function paint() {
      fill(tabs, TABS.map(([id, label]) => h("button", { type: "button", role: "tab", "aria-selected": String(id === cur), text: label, onclick: () => ((cur = id), paint()) })));
      const [, label, code, note] = TABS.find((x) => x[0] === cur);
      const text = code();
      fill(body, card({ title: label, sub: note, body: h("div", { class: "codebox" }, h("pre", { class: "code", text }), h("button", { class: "btn sm", type: "button", onclick: () => copyText(text, "Copied") }, icon("copy"), "Copy")) }));
    }
    paint();
    return { update() {} };
  },
};

PAGES["manage/settings"] = {
  open: true,
  narrow: true,
  mount(root) {
    const access = h("div");
    const look = h("div");
    const data = h("div");
    const node = h("div");
    const about = h("div");
    add(
      root,
      pageHead({ ic: "settings", title: "Settings" }),
      card({ title: "Admin access", body: access }),
      card({ title: "Appearance", body: look, cls: "mt" }),
      card({ title: "Console data", body: data, cls: "mt" }),
      card({ title: "Node", body: node, cls: "mt" }),
      card({ title: "About", body: about, cls: "mt" }),
    );
    function paintLocal() {
      fill(
        look,
        h(
          "div",
          { class: "row between" },
          h("div", {}, h("div", { class: "b", text: "Theme" }), h("div", { class: "small muted", text: "Stored in this browser" })),
          segControl([["light", "Light"], ["dark", "Dark"], ["system", "System"]], PREF.get("theme", "light"), (v) => (setTheme(v), paintLocal()), { label: "Theme" }),
        ),
      );
      fill(
        data,
        h(
          "div",
          { class: "row between" },
          h("div", {}, h("div", { class: "b", text: "Refresh interval" }), h("div", { class: "small muted", text: "How often the console polls the node" })),
          segControl([[2000, "2s"], [3000, "3s"], [10000, "10s"], [0, "Off"]], S.refreshMs, (v) => {
            S.refreshMs = v;
            PREF.set("refreshMs", v);
            paintLocal();
            refresh();
          }, { label: "Refresh interval" }),
        ),
        h("hr", { class: "sep" }),
        h(
          "div",
          { class: "row between" },
          h("div", {}, h("div", { class: "b", text: "Synthetic traffic in logs" }), h("div", { class: "small muted", text: "Default filter for demo-generated requests" })),
          segControl([["", "Show"], ["hide", "Hide"], ["only", "Only"]], PREF.get("synthFilter", ""), (v) => (PREF.set("synthFilter", v), paintLocal()), { label: "Synthetic filter" }),
        ),
      );
    }
    paintLocal();
    return {
      update() {
        const c = C();
        if (changed(access, [authed(), S.status]))
          fill(
            access,
            h(
              "div",
              { class: "row between" },
              h("div", {}, h("div", { class: "b", text: authed() ? "Signed in as admin" : "Read-only" }), h("div", { class: "small muted", text: authed() ? "The token lives in this tab's session storage (and local storage if you chose to remember it)." : "Sign in with the bearer token printed in the node's terminal." })),
              authed() ? h("button", { class: "btn", type: "button", onclick: signOut }, icon("signout"), "Sign out") : h("button", { class: "btn primary", type: "button", onclick: () => openSignIn() }, icon("key"), "Sign in"),
            ),
          );
        if (!c) return;
        if (changed(node, [c.node.location, authed()]))
          fill(
            node,
            h("div", { class: "row between" }, h("div", {}, h("div", { class: "b", text: "Map location" }), h("div", { class: "small muted", text: c.node.location ? `${c.node.location.label || "Unnamed"} · ${c.node.location.lat}, ${c.node.location.lon}` : "Not pinned" })), h("button", { class: "btn", type: "button", onclick: setLocationModal }, icon("pin"), c.node.location ? "Change" : "Pin")),
            h("hr", { class: "sep" }),
            h(
              "div",
              { class: "row between" },
              h("div", {}, h("div", { class: "b", text: "Export running config" }), h("div", { class: "small muted", text: "Policy changed here lives in memory. Export it to carry over to your config." })),
              h("button", { class: "btn", type: "button", onclick: exportConfig }, icon("download"), "Export JSON"),
            ),
            h("hr", { class: "sep" }),
            h(
              "div",
              { class: "row between" },
              h("div", {}, h("div", { class: "b", text: "Reset telemetry" }), h("div", { class: "small muted", text: "Clears charts, top lists and request logs. Counters and policy stay." })),
              h(
                "button",
                {
                  class: "btn danger",
                  type: "button",
                  onclick: () => {
                    if (!requireAdmin()) return;
                    openModal({ title: "Reset telemetry?", desc: "Charts, top lists, geography and the request logs on this node will be cleared. This can't be undone.", body: [], submitText: "Reset", danger: true, onSubmit: () => admin({ resetTelemetry: true }, "Telemetry reset") });
                  },
                },
                icon("trash"),
                "Reset",
              ),
            ),
          );
        const fleet = c.fleetPolicy;
        const logs = c.durableLogs;
        if (changed(about, [c.version, c.runtime, c.node.startedAt, c.flags, fleet, logs]))
          fill(
            about,
            kvGrid([
              ["Version", `ProofPass ${c.version}`],
              ["Runtime", c.runtime],
              ["Started", fmtDateTime(c.node.startedAt)],
              ["Public stats", c.flags.publicStats ? "on" : "off"],
              ["Public console", c.flags.publicDashboard ? "on" : "loopback only"],
              ["Remote admin", c.flags.allowRemoteAdmin ? "allowed" : "loopback only"],
              ["Trusted proxy headers", c.flags.trustProxyHeaders ? "yes" : "no"],
              ...(fleet ? [
                ["Fleet policy", `${fleet.fleet} · revision ${fleet.revision}`],
                ...(fleet.lastError ? [["Policy sync error", fleet.lastError]] : []),
              ] : []),
              ...(logs ? [
                ["Disk logs", `${fmtInt(logs.written)} written · ${fmtInt(logs.pending)} pending · ${fmtInt(logs.dropped)} dropped`],
                ...(logs.lastError ? [["Disk log error", logs.lastError]] : []),
              ] : []),
              ["License", "Apache-2.0"],
            ]),
          );
      },
    };
  },
};
function exportConfig() {
  const c = C();
  if (!c) return;
  const cfg = {
    exportedAt: new Date().toISOString(),
    node: { ownerId: c.node.ownerId, location: c.node.location },
    gate: { mode: c.gate.mode, enforcement: c.gate.enforcement, profile: c.gate.profile, baseAmount: c.gate.baseAmount, expressBaseAmount: c.gate.expressBaseAmount },
    waf: { enabled: c.waf.enabled, disabledRules: c.waf.rules.filter((r) => !r.enabled).map((r) => r.id) },
    rateLimit: { maxReqPerMin: c.rateLimit.maxReqPerMin },
    routes: { bypassPrefixes: c.routes.bypassPrefixes ?? `(${c.routes.bypassCount} hidden — sign in)`, meteredApiPrefixes: c.routes.meteredApiPrefixes, interactiveApiPrefixes: c.routes.interactiveApiPrefixes },
    accessRules: c.accessRules ? c.accessRules.map(({ target, action, note }) => ({ target, action, note })) : `(${c.accessRuleCount} hidden — sign in)`,
    payTo: c.payouts.payTo,
  };
  download(`proofpass-config-${c.node.ownerId}.json`, JSON.stringify(cfg, null, 2));
}
