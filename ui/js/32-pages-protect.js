// ---------- Protect: gate, WAF, rate limits, bots, access rules ----------
function segControl(options, current, onPick, { disabled = false, label = "" } = {}) {
  return h(
    "div",
    { class: "seg", role: "group", "aria-label": label },
    options.map(([v, l]) => h("button", { type: "button", "aria-pressed": String(v === current), disabled: disabled ? true : null, text: l, onclick: () => v !== current && onPick(v) })),
  );
}
function switchEl(checked, onChange, { disabled = false, label = "" } = {}) {
  const input = h("input", { type: "checkbox", role: "switch", "aria-label": label, checked: checked ? true : null, disabled: disabled ? true : null });
  input.addEventListener("change", () => {
    if (!requireAdmin()) {
      input.checked = !input.checked;
      return;
    }
    onChange(input.checked);
  });
  return h("label", { class: "switch" }, input, h("span"));
}
// Re-render a slot only when its data changed, so polling never steals focus from a control.
function changed(slot, data) {
  const k = JSON.stringify(data);
  if (slot._k === k) return false;
  slot._k = k;
  return true;
}
function kvGrid(pairs) {
  return h(
    "div",
    { class: "kv" },
    pairs.map(([k, v]) => [h("div", { class: "k", text: k }), h("div", { class: "v" }, v)]),
  );
}
function simplePage({ ic, title, desc, build }) {
  return {
    mount(root, params) {
      const gate = h("div");
      const body = h("div");
      add(root, pageHead({ ic, title, desc }), gate, body);
      const view = build(body, params);
      return {
        update() {
          if (!statusGate(gate)) return;
          gate.replaceChildren();
          view.update?.();
        },
        unmount: () => view.unmount?.(),
        onParams: view.onParams,
      };
    },
  };
}

PAGES["security/gate"] = simplePage({
  ic: "cpu",
  title: "Proof-of-work gate",
  desc: "Unpaid requests get an HTTP 402 menu and clear it by solving a small WebAssembly proof, using a hardware pass, or presenting a voucher. Work adjusts with recent activity.",
  build(root) {
    const enfSlot = h("div");
    const modeSlot = h("div");
    const tiers = h("div");
    const express = h("div");
    const lanes = h("div");
    const session = h("div");
    const testOut = h("div");
    add(
      root,
      h(
        "div",
        { class: "grid g2" },
        card({ title: "Enforcement", sub: "Observe logs what would be challenged without challenging it", body: enfSlot }),
        card({ title: "Policy", sub: "When unpaid visitors are challenged", body: modeSlot }),
      ),
      h(
        "div",
        { class: "grid g2 mt" },
        card({ title: "Standard lane difficulty", sub: "Recent activity raises work for this source. Quiet periods let it fall.", body: tiers }),
        card({ title: "Express lane pricing", sub: "Rises with express demand per epoch (EIP-1559 style), so ASICs bid against ASICs, not phones", body: express }),
      ),
      card({ title: "Payment lanes advertised in every 402", body: lanes, cls: "mt", bodyCls: "flush" }),
      h(
        "div",
        { class: "grid g2 mt" },
        card({ title: "Sessions", sub: "What a solved proof buys a browser", body: session }),
        card({
          title: "Try the challenge",
          sub: "Fetch a live 402 from this node and decode its accepts menu",
          actions: h("button", { class: "btn sm", type: "button", onclick: runTest }, icon("zap"), "Request a 402"),
          body: testOut,
        }),
      ),
    );
    fill(testOut, h("div", { class: "muted small", text: "Sends GET /__hashgate/challenge with Accept: application/json (it shows up in your access logs)." }));
    async function runTest() {
      fill(testOut, h("div", { class: "muted", text: "Requesting…" }));
      let res;
      try {
        res = await fetch("/__hashgate/challenge", { headers: { accept: "application/json" }, cache: "no-store" });
      } catch {
        fill(testOut, h("div", { class: "bad-t", text: "Request failed" }));
        return;
      }
      let body = {};
      try {
        body = await res.json();
      } catch {}
      const acc = Array.isArray(body.accepts) ? body.accepts : [];
      fill(
        testOut,
        h("div", { class: "row" }, statusPill(res.status), h("span", { class: "small muted", text: res.status === 402 ? `${acc.length} payment options` : body.error ?? "" })),
        acc.length
          ? h(
              "div",
              { class: "tbl-wrap mt" },
              h(
                "table",
                { class: "tbl" },
                h("thead", {}, h("tr", {}, ["Scheme", "Lane", "Amount", "Network / profile"].map((x) => h("th", { text: x })))),
                h(
                  "tbody",
                  {},
                  acc.map((a) =>
                    h(
                      "tr",
                      {},
                      h("td", { class: "mono", text: a.scheme }),
                      h("td", { text: a.extra?.lane ?? (a.scheme === "channel" ? "express" : "standard") }),
                      h("td", { class: "num mono", text: a.scheme === "work" ? fmtHashes(a.amount) : `${a.amount} ${a.asset ?? ""}` }),
                      h("td", { class: "mono small", text: a.extra?.profile ?? a.network ?? "" }),
                    ),
                  ),
                ),
              ),
            )
          : null,
        h("details", { class: "mt" }, h("summary", { class: "small muted", text: "Raw response" }), h("pre", { class: "code mt", text: JSON.stringify(body, null, 2).slice(0, 6000) })),
      );
    }
    return {
      update() {
        const c = C();
        const g = c.gate;
        const canEdit = authed();
        if (changed(enfSlot, [g.enforcement, g.mode, canEdit, S.data.observeWouldChallenge])) {
        fill(
          enfSlot,
          h("div", { class: "row between" }, segControl([["enforce", "Enforce"], ["observe", "Observe"]], g.enforcement, () => toggleEnforcement(), { label: "Enforcement" }), h("span", { class: `pill ${g.enforcement === "observe" ? "warn" : "ok"}`, text: g.enforcement === "observe" ? "Logging only" : "Challenging" })),
          h("p", { class: "small muted", style: { marginBottom: 0 }, text: g.enforcement === "observe" ? `${fmtInt(S.data.observeWouldChallenge ?? 0)} requests passed that would have been challenged.` : "Unpaid requests to protected routes receive a 402." }),
        );
        fill(
          modeSlot,
          segControl(
            [
              ["always", "Always (everyone pays)"],
              ["adaptive", "Adaptive"],
            ],
            g.mode,
            (v) => admin({ mode: v }, v === "adaptive" ? "Adaptive policy on" : "Everyone pays"),
            { disabled: !canEdit, label: "Policy" },
          ),
          h(
            "p",
            { class: "small muted", style: { marginBottom: 0 } },
            g.mode === "adaptive"
              ? `Up to ${g.passThroughLimit} low-risk interactive requests per ${g.epochSec}s epoch can pass free. Metered APIs still require proof.`
              : "Every unauthenticated request to a protected route is challenged. Sessions and bypass rules still pass.",
          ),
          canEdit ? null : h("p", { class: "small faint", text: "Sign in to change policy." }),
        );
        }
        const [t0] = g.standardTiers;
        fill(
          tiers,
          h(
            "table",
            { class: "tbl tier-table" },
            h("thead", {}, h("tr", {}, h("th", { text: "Multiplier" }), h("th", { text: "Applies to" }), h("th", { class: "r", text: "Work per proof" }))),
            h(
              "tbody",
              {},
              g.standardTiers.map((amt, tier) => h("tr", {}, h("td", { class: "b", text: `${2 ** tier}×` }), h("td", { text: tier <= 2 ? "Browser and API" : "Metered API" }), h("td", { class: "r num mono", text: fmtHashes(amt) }))),
            ),
          ),
          h("p", { class: "small muted", style: { margin: "12px 0 0" } }, "Profile ", h("code", { text: g.profile }), ` on ${g.network}. Repeated failures, replays and bursts raise work. Browser prices ignore overall traffic. API prices also consider request and network signals.`),
        );
        const gauge = h(
          "div",
          { class: "gauge", role: "img", "aria-label": `Express tier ${g.expressTier} of ${g.maxExpressTier}` },
          Array.from({ length: g.maxExpressTier }, (_, i) => h("i", { class: i < g.expressTier ? (i >= g.maxExpressTier - 2 ? "hot" : "on") : "" })),
        );
        const epochPct = Math.min(100, (100 * g.epochExpressSettled) / Math.max(1, g.targetExpressPerEpoch));
        fill(
          express,
          h("div", { class: "row between" }, h("span", { class: "b", text: `Tier ${g.expressTier} of ${g.maxExpressTier}` }), h("span", { class: "num mono", text: fmtHashes(g.expressAmount) })),
          h("div", { class: "mt" }, gauge),
          kvGrid([
            ["Base work", fmtHashes(g.expressBaseAmount)],
            ["Voucher price", h("span", { title: `${g.channelAmountWei} wei` }, `${fmtQuai(g.channelAmountWei)} per voucher (local-hmac)`)],
            ["This epoch", h("span", {}, `${g.epochExpressSettled} / ${g.targetExpressPerEpoch} target settlements`, h("div", { class: "meter", style: { marginTop: "6px" } }, h("i", { style: { width: `${epochPct}%`, background: "var(--data)" } })))],
            ["Epoch length", `${g.epochSec}s · #${g.currentEpoch}`],
          ]),
        );
        const laneRows = [
          ["Standard browser lane", "work", `Starts at ${fmtHashes(t0)} with ${g.profile}. Issues a short x402_access pass.`, ["ok", "Built · v1"]],
          ["Express hardware pass", "work", `${fmtHashes(g.expressAmount)} share-grade work from a desk miner or paired local bridge; skips the waiting room`, ["ok", "Built · v1"]],
          ["Express voucher", "channel", "Local-HMAC voucher simulation (QUAI-LOCAL-VOUCHER); funded on-chain QUAI / Qi escrow is on the roadmap", ["warn", "Simulation"]],
        ];
        fill(
          lanes,
          h(
            "table",
            { class: "tbl" },
            h("thead", {}, h("tr", {}, ["Lane", "Scheme", "What it costs the client", "Status"].map((x) => h("th", { text: x })))),
            h(
              "tbody",
              {},
              laneRows.map(([n, sch, what, [tone, label]]) => h("tr", {}, h("td", { class: "b nowrap", text: n }), h("td", { class: "mono", text: sch }), h("td", { class: "muted", text: what }), h("td", {}, h("span", { class: `pill ${tone}`, text: label })))),
            ),
          ),
        );
        fill(
          session,
          kvGrid([
            ["Initial pass", fmtDur(Math.min(120, g.sessionTtlSec, g.maxGrantTtlSec))],
            ["Elevated risk", "Up to 60 seconds"],
            ["Renewal after 3 uses", fmtDur(Math.min(g.sessionTtlSec, g.maxGrantTtlSec))],
            ["Max grant lifetime", fmtDur(g.maxGrantTtlSec)],
            ["Navigations per grant", fmtInt(g.maxNavigationsPerGrant)],
            ["Session passes", fmtInt(S.data.cookiePasses)],
            ["Proofs settled", `${fmtInt(S.data.proofsSettled)} (${fmtInt(S.data.expressSettled)} express)`],
            ["Replays blocked", fmtInt(S.data.replaysBlocked)],
          ]),
        );
      },
    };
  },
});

PAGES["security/waf"] = simplePage({
  ic: "shield",
  title: "WAF",
  desc: "A normalized OWASP pattern filter that runs after admission, so attackers pay for every probe before it's inspected.",
  build(root) {
    const head = h("div");
    const rules = h("div");
    const recent = h("div");
    const url = h("input", { class: "input mono grow", value: "/search?q=1' union select password from users-- ", "aria-label": "URL to test" });
    const ua = h("input", { class: "input mono grow", value: "Mozilla/5.0", "aria-label": "User agent" });
    const bodyIn = h("textarea", { class: "input", rows: 3, placeholder: "Optional request body", "aria-label": "Body" });
    const result = h("div");
    add(
      root,
      card({ body: head }),
      card({ title: "Managed rules", sub: "Hits in the selected range", body: rules, cls: "mt", bodyCls: "flush" }),
      h(
        "div",
        { class: "grid g2 mt" },
        card({
          title: "Test a payload",
          sub: "Runs the node's real matcher without sending traffic",
          body: [
            h("label", { class: "field" }, h("span", { text: "Path and query" }), url),
            h("label", { class: "field mt" }, h("span", { text: "User agent" }), ua),
            h("label", { class: "field mt" }, h("span", { text: "Body" }), bodyIn),
            h("div", { class: "row mt" }, h("button", { class: "btn primary", type: "button", onclick: test }, icon("zap"), "Test"), result),
          ],
        }),
        card({ title: "Recent WAF blocks", body: recent, actions: h("a", { class: "btn sm ghost", href: "#/logs/attacks?q=waf_block" }, "All", icon("chevR")), bodyCls: "flush" }),
      ),
    );
    async function test() {
      if (!requireAdmin()) return;
      const r = await api("/__hashgate/admin", { method: "POST", body: { wafTest: { url: url.value, ua: ua.value, body: bodyIn.value } } });
      if (!r.ok) return toast(ERROR_TEXT[r.json.error] ?? "Test failed", true);
      const w = r.json.wafTest;
      fill(
        result,
        w.matchedRule
          ? h("span", { class: `pill ${w.blocked ? "bad" : "warn"}`, text: w.blocked ? `Blocked by ${w.matchedRule}` : `Matches ${w.matchedRule} (rule or WAF disabled)` })
          : h("span", { class: "pill ok", text: "Allowed: no rule matched" }),
      );
    }
    let lastFetch = 0;
    async function loadRecent() {
      if (Date.now() - lastFetch < 5000) return;
      lastFetch = Date.now();
      const r = await api("/__hashgate/logs?type=security&q=waf_block&limit=8");
      if (r.status === 401 || r.status === 403) return fill(recent, h("div", { style: { padding: "12px 16px" } }, lockedNote()));
      const es = r.json.entries ?? [];
      fill(
        recent,
        es.length
          ? h(
              "table",
              { class: "tbl" },
              h(
                "tbody",
                {},
                es.map((e) => h("tr", { class: "click", onclick: () => openEntry(e) }, h("td", { class: "nowrap num muted", text: fmtClock(e.ts) }), h("td", { class: "nowrap mono small", text: e.rule }), h("td", { class: "trunc mono", text: `${e.path}${e.query}` }))),
              ),
            )
          : h("div", { class: "empty", text: "No WAF blocks yet" }),
      );
    }
    return {
      update() {
        const w = C().waf;
        if (!changed(rules, [w, S.data.wafBlocked, authed()])) return loadRecent();
        fill(
          head,
          h(
            "div",
            { class: "row between" },
            h("div", {}, h("div", { class: "b", text: w.enabled ? "WAF is on" : "WAF is off" }), h("div", { class: "small muted", text: `${fmtInt(S.data.wafBlocked)} requests blocked since start · ${w.rules.filter((r) => r.enabled).length} of ${w.rules.length} rules enabled` })),
            switchEl(w.enabled, (on) => admin({ wafEnabled: on }, on ? "WAF enabled" : "WAF disabled"), { label: "WAF enabled" }),
          ),
        );
        fill(
          rules,
          h(
            "table",
            { class: "tbl" },
            h("thead", {}, h("tr", {}, ["Rule", "Category", "Matches", "Hits", "Enabled"].map((x, i) => h("th", { class: i >= 3 ? "r" : "", text: x })))),
            h(
              "tbody",
              {},
              w.rules.map((r) =>
                h(
                  "tr",
                  {},
                  h("td", { class: "mono nowrap", text: r.id }),
                  h("td", { class: "b nowrap", text: r.category }),
                  h("td", { class: "muted", text: r.description }),
                  h("td", { class: "r num", text: fmtInt(r.hits) }),
                  h("td", { class: "r" }, switchEl(r.enabled, (on) => admin({ wafRule: { id: r.id, enabled: on } }, `${r.id} ${on ? "enabled" : "disabled"}`), { label: `${r.id} enabled`, disabled: !w.enabled })),
                ),
              ),
            ),
          ),
        );
        loadRecent();
      },
    };
  },
});

PAGES["security/rate-limits"] = simplePage({
  ic: "gauge",
  title: "Rate limiting",
  desc: "Unpaid requests are counted per network prefix. Past the limit the prefix gets 429 for the rest of the minute. Paid sessions and proofs aren't counted.",
  build(root) {
    const limitIn = h("input", { class: "input num", type: "number", min: 4, max: 1000000, step: 1, style: { width: "140px" }, "aria-label": "Unpaid requests per minute" });
    const save = h("button", { class: "btn primary", type: "button", text: "Save" });
    const chart = h("div");
    const prefixes = h("div");
    const info = h("div");
    let dirty = false;
    limitIn.addEventListener("input", () => (dirty = true));
    save.addEventListener("click", async () => {
      const n = Number(limitIn.value);
      if (await admin({ maxReqPerMin: n }, `Limit set to ${fmtInt(n)} unpaid requests/min`)) dirty = false;
    });
    add(
      root,
      h(
        "div",
        { class: "grid g2" },
        card({
          title: "Prefix limit",
          sub: "Unpaid requests per minute from one /24 (IPv4) or /64 (IPv6)",
          body: [h("div", { class: "row" }, limitIn, h("span", { class: "muted", text: "requests / minute" }), save), info],
        }),
        card({ title: "Rate-limited requests", sub: "429 responses over time", body: chart, actions: rangeSeg() }),
      ),
      card({ title: "Busiest prefixes right now", sub: "Current 60-second window", body: prefixes, cls: "mt", bodyCls: "flush" }),
    );
    return {
      update() {
        const c = C();
        const rl = c.rateLimit;
        if (!dirty && document.activeElement !== limitIn) limitIn.value = rl.maxReqPerMin;
        limitIn.disabled = !authed();
        save.disabled = !authed();
        fill(
          info,
          h(
            "p",
            { class: "small muted", style: { marginBottom: 0 } },
            `Before the hard limit, difficulty steps up: tier 1 above ${c.gate.subnetTierThresholds[0]} and tier 2 above ${c.gate.subnetTierThresholds[1]} unpaid requests/min. ${fmtInt(rl.activeBuckets)} prefixes tracked · ${fmtInt(S.data.rateLimited)} requests limited since start.`,
          ),
        );
        const t = T();
        lineChart(chart, { t: t.series.t, values: t.series.rate_limited, color: "var(--s-mitigated)", label: "Rate limited", height: 170, bucketSec: t.series.bucketSec });
        if (!changed(prefixes, rl.topPrefixes ?? null)) return;
        if (!rl.topPrefixes) return fill(prefixes, h("div", { style: { padding: "12px 16px" } }, lockedNote("Client prefixes are only shown to the admin.")));
        fill(
          prefixes,
          rl.topPrefixes.length
            ? h(
                "table",
                { class: "tbl" },
                h("thead", {}, h("tr", {}, ["Prefix", "Requests", "Unpaid", "Tier", "Status", ""].map((x, i) => h("th", { class: i && i < 4 ? "r" : "", text: x })))),
                h(
                  "tbody",
                  {},
                  rl.topPrefixes.map((p) =>
                    h(
                      "tr",
                      {},
                      h("td", { class: "mono", text: p.prefix }),
                      h("td", { class: "r num", text: fmtInt(p.requests) }),
                      h("td", { class: "r num", text: fmtInt(p.unpaid) }),
                      h("td", { class: "r num", text: String(p.tier) }),
                      h("td", {}, p.limited ? h("span", { class: "pill bad", text: "429" }) : h("span", { class: "pill", text: "OK" })),
                      h(
                        "td",
                        { class: "r" },
                        /\/24$/.test(p.prefix) ? h("button", { class: "btn sm ghost danger", type: "button", onclick: () => admin({ addAccessRule: { target: p.prefix, action: "block", note: "from rate limiting" } }, `Blocked ${p.prefix}`) }, icon("ban"), "Block") : null,
                      ),
                    ),
                  ),
                ),
              )
            : h("div", { class: "empty", text: "No prefixes active in the last minute" }),
        );
      },
    };
  },
});

PAGES["security/bots"] = simplePage({
  ic: "bot",
  title: "Bot management",
  desc: "Passive signals raise the proof difficulty for automated clients. Nobody gets a CAPTCHA and nobody is guessed into a block, so bots simply pay more.",
  build(root) {
    const mix = h("div");
    const signals = h("div");
    const settings = h("div");
    const inspect = h("div");
    add(
      root,
      card({ title: "Who is knocking", sub: "Heuristic class of every request in range", body: mix, actions: rangeSeg() }),
      h(
        "div",
        { class: "grid g2 mt" },
        card({ title: "Signals seen", sub: "Each signal adds proof difficulty", body: signals }),
        card({ title: "Detection settings", body: settings }),
      ),
      card({
        title: "Inspect my request",
        sub: "What the node sees in your browser's request",
        actions: h("button", { class: "btn sm", type: "button", onclick: runInspect }, icon("eye"), "Inspect"),
        body: inspect,
        cls: "mt",
      }),
    );
    async function runInspect() {
      try {
        const r = await fetch("/__hashgate/bot-inspect", { cache: "no-store" });
        const j = await r.json();
        fill(inspect, kvGrid([["JA4", h("code", { text: j.ja4 })], ["ASN class", j.asnClass], ["Signals", j.signals.length ? j.signals.join(", ") : "none"], ["Difficulty offset", `+${j.tierOffset} tier${j.tierOffset === 1 ? "" : "s"}`]]));
      } catch {
        fill(inspect, h("span", { class: "bad-t", text: "Inspect failed" }));
      }
    }
    fill(inspect, h("span", { class: "muted small", text: "Calls GET /__hashgate/bot-inspect." }));
    return {
      update() {
        const t = T();
        const c = C();
        const b = t.bots;
        const parts = [
          { label: "Likely human", value: b.likely_human ?? 0, color: "var(--s-settled)" },
          { label: "Suspicious", value: b.suspicious ?? 0, color: "var(--s-challenged)" },
          { label: "Automated", value: b.automated ?? 0, color: "var(--s-mitigated)" },
          { label: "Verified crawler", value: b.verified_crawler ?? 0, color: "var(--s-passed)" },
        ];
        const tot = parts.reduce((a, p) => a + p.value, 0);
        fill(mix, mixBar(parts), h("div", { class: "mt" }, legendEl(parts.map((p) => ({ ...p, value: `${fmtInt(p.value)} · ${fmtPct(p.value, tot, 1)}` })))));
        fill(signals, hbarList(t.signals.slice(0, 10).map((x) => ({ label: h("code", { text: x.name }), value: x.n })), { compact: true, empty: "No bot signals in range" }));
        fill(
          settings,
          kvGrid([
            ["Verified search crawlers", c.bots.verifyGoodBots ? h("span", { class: "pill ok", text: "FCrDNS on" }) : h("span", { class: "pill", text: "Off" })],
            ["Proxy headers (JA4, ASN)", c.bots.trustProxyHeaders ? h("span", { class: "pill ok", text: "Trusted" }) : h("span", { class: "pill", text: "Not trusted (direct)" })],
            ["Automation markers", h("span", { class: "row" }, c.bots.uaMarkers.map((m) => h("span", { class: "pill", text: m })))],
          ]),
          h("p", { class: "small muted", style: { margin: "12px 0 0" }, text: "Enable trusted proxy headers only behind a CDN or load balancer that sets X-Forwarded-For, X-JA4-Fingerprint and X-ASN-Type itself." }),
        );
      },
    };
  },
});

PAGES["security/access-rules"] = simplePage({
  ic: "ban",
  title: "IP access rules",
  desc: "Block or allowlist an IP, an IPv4 range or a whole country before the gate runs. Block wins over allow. Allowlisted clients skip the proof but still go through the WAF.",
  build(root) {
    const target = h("input", { class: "input mono grow", placeholder: "203.0.113.7, 198.51.100.0/24 or DE", "aria-label": "Target" });
    const action = h("select", { class: "input", "aria-label": "Action" }, h("option", { value: "block", text: "Block" }), h("option", { value: "allow", text: "Allowlist" }));
    const note = h("input", { class: "input grow", placeholder: "Note (optional)", maxlength: 80, "aria-label": "Note" });
    const list = h("div");
    const form = h(
      "form",
      {
        class: "row",
        onsubmit: async (e) => {
          e.preventDefault();
          if (!target.value.trim()) return;
          const ok = await admin({ addAccessRule: { target: target.value.trim(), action: action.value, note: note.value } }, `${action.value === "block" ? "Blocking" : "Allowlisting"} ${target.value.trim()}`);
          if (ok) {
            target.value = "";
            note.value = "";
          }
        },
      },
      target,
      action,
      note,
      h("button", { class: "btn primary", type: "submit" }, icon("plus"), "Add rule"),
    );
    add(root, card({ title: "Add a rule", body: form }), card({ title: "Rules", body: list, cls: "mt", bodyCls: "flush" }));
    return {
      update() {
        const c = C();
        if (!changed(list, [c.accessRules, c.accessRuleCount, Math.floor(Date.now() / 30000)])) return;
        if (!c.accessRules) return fill(list, h("div", { style: { padding: "12px 16px" } }, lockedNote(`${c.accessRuleCount} rule${c.accessRuleCount === 1 ? "" : "s"} configured. Sign in to view and edit them.`)));
        fill(
          list,
          c.accessRules.length
            ? h(
                "table",
                { class: "tbl" },
                h("thead", {}, h("tr", {}, ["Target", "Type", "Action", "Note", "Hits", "Last hit", ""].map((x, i) => h("th", { class: i === 4 ? "r" : "", text: x })))),
                h(
                  "tbody",
                  {},
                  c.accessRules.map((r) =>
                    h(
                      "tr",
                      {},
                      h("td", { class: "mono b" }, r.kind === "country" ? countryCell(r.target) : r.target),
                      h("td", { class: "muted", text: { ip: "IP address", cidr: "IP range", country: "Country" }[r.kind] }),
                      h("td", {}, h("span", { class: `pill ${r.action === "block" ? "bad" : "ok"}`, text: r.action === "block" ? "Block" : "Allow" })),
                      h("td", { class: "muted", text: r.note || "—" }),
                      h("td", { class: "r num", text: fmtInt(r.hits) }),
                      h("td", { class: "muted nowrap", text: r.lastHit ? relTime(r.lastHit) : "never" }),
                      h("td", { class: "r" }, h("button", { class: "icon-btn", type: "button", title: "Delete rule", "aria-label": `Delete rule ${r.target}`, onclick: () => admin({ removeAccessRule: r.id }, `Removed ${r.target}`) }, icon("trash"))),
                    ),
                  ),
                ),
              )
            : h("div", { class: "empty" }, h("b", { text: "No rules yet" }), "Block a noisy network from the Access logs drawer, or add one above."),
        );
      },
    };
  },
});
