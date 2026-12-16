// ---------- shared page components ----------
function pageHead({ ic, title, desc, actions, legend }) {
  return h(
    "div",
    { class: "page-head" },
    h("div", {}, h("h1", { class: "page-title" }, ic ? icon(ic) : null, title), desc ? h("p", { class: "page-desc" }, desc) : null),
    actions || legend ? h("div", { class: "head-actions" }, legend, actions) : null,
  );
}
function card({ title, sub, ic, actions, body, foot, dashed, cls, bodyCls, style }) {
  return h(
    "section",
    { class: `card${dashed ? " dashed" : ""}${cls ? ` ${cls}` : ""}`, style },
    title || actions
      ? h(
          "div",
          { class: "card-head" },
          h("div", {}, title ? h("h2", { class: "card-title" }, ic ? icon(ic) : null, title) : null, sub ? h("p", { class: "card-sub" }, sub) : null),
          actions ? h("div", { class: "row" }, actions) : null,
        )
      : null,
    h("div", { class: `card-body${bodyCls ? ` ${bodyCls}` : ""}` }, body),
    foot ? h("div", { class: "card-foot" }, foot) : null,
  );
}
function kpiTile(label, ic, { dashed = true } = {}) {
  const v = h("div", { class: "v num skeleton", text: "000" });
  const sub = h("div", { class: "s", text: " " });
  const sparkSlot = h("span");
  const el = h("div", { class: `card kpi${dashed ? " dashed" : ""}` }, h("div", { class: "k" }, h("span", { text: label }), icon(ic)), v, sub, sparkSlot);
  return {
    el,
    set(value, subText, spark) {
      v.classList.remove("skeleton");
      v.textContent = value;
      sub.textContent = subText ?? "";
      if (spark) fill(sparkSlot, sparkline(spark.values, spark.color));
    },
  };
}
function rangeSeg(onChange) {
  const opts = [
    ["30m", "30m"],
    ["1h", "1h"],
    ["6h", "6h"],
    ["24h", "24h"],
  ];
  const seg = h("div", { class: "seg", role: "group", "aria-label": "Time range" });
  const paint = () => {
    for (const b of seg.children) b.setAttribute("aria-pressed", String(b.dataset.v === S.range));
  };
  for (const [v, label] of opts) {
    seg.append(
      h("button", {
        type: "button",
        "data-v": v,
        text: label,
        onclick: () => {
          S.range = v;
          PREF.set("range", v);
          paint();
          onChange?.();
          refresh();
        },
      }),
    );
  }
  paint();
  return seg;
}
const RANGE_TEXT = { "30m": "last 30 minutes", "1h": "last hour", "6h": "last 6 hours", "24h": "last 24 hours" };
function statusGate(slot) {
  if (S.status === "auth") {
    fill(
      slot,
      h(
        "div",
        { class: "card", style: { maxWidth: "560px", margin: "40px auto" } },
        h(
          "div",
          { class: "empty" },
          h("div", { style: { marginBottom: "12px" } }, icon("lock")),
          h("b", { text: "Sign in to this node" }),
          h("div", { text: S.error || "Console telemetry on this node is only visible to the admin. Use the bearer token printed in the terminal at startup." }),
          h("div", { class: "row", style: { justifyContent: "center", marginTop: "16px" } }, h("button", { class: "btn primary", type: "button", onclick: () => openSignIn(), text: "Enter admin token" })),
          h("p", { class: "small faint", style: { marginTop: "14px" } }, "Tip: the terminal also prints a signed-in console link (…/dashboard#token=…)."),
        ),
      ),
    );
    return false;
  }
  if (S.status === "forbidden") {
    fill(slot, h("div", { class: "card", style: { maxWidth: "560px", margin: "40px auto" } }, h("div", { class: "empty" }, h("b", { text: "This console is loopback-only" }), h("div", { text: "Open it from the machine running the node, or start the node with remote admin explicitly allowed." }))));
    return false;
  }
  if (!S.data) {
    if (S.status === "error") fill(slot, h("div", { class: "empty" }, h("b", { text: "Can't reach the node" }), h("div", { text: S.error })));
    return false;
  }
  if (!C()) {
    fill(
      slot,
      h(
        "div",
        { class: "banner warn" },
        icon("info"),
        h("div", { class: "b-body" }, h("div", { class: "b-title", text: "This runtime doesn't report console telemetry" }), h("div", { class: "b-text", text: "Charts, logs and geography come from the Node.js runtime (hashgate demo / run). Basic counters are shown on Overview." })),
      ),
    );
    return false;
  }
  return true;
}
// Stand-in for data pages while the node answers 401/403.
const GATE_PAGE = {
  mount(root, _params, pageId) {
    const e = navEntry(pageId);
    const slot = h("div");
    add(root, pageHead({ ic: e?.icon ?? e?.parent?.icon ?? "lock", title: e?.label ?? "Console" }), slot);
    return { update: () => statusGate(slot) };
  },
};
function lockedNote(text = "Sign in with the admin token to see this.") {
  return h("div", { class: "locked" }, icon("lock"), h("span", { class: "grow", text }), h("button", { class: "btn sm", type: "button", onclick: () => openSignIn(), text: "Sign in" }));
}
function countryCell(code) {
  return h("span", { class: "nowrap" }, h("span", { class: "cc", text: code }), countryName(code));
}
function outcomePill(o) {
  return h("span", { class: `pill ${OUTCOME_TONE[o] ?? ""}`, text: OUTCOME_LABEL[o] ?? o });
}
function statusPill(code) {
  const c = Number(code);
  const cls = c >= 500 ? "c5" : c === 402 ? "c4" : c >= 400 ? "c4x" : "c2";
  return h("span", { class: `code-pill ${cls}`, text: String(code || "—") });
}
function dismissed(key) {
  return PREF.get("dismissed", {})[key];
}
function dismiss(key) {
  const d = PREF.get("dismissed", {});
  d[key] = true;
  PREF.set("dismissed", d);
}
function banner({ key, tone = "", ic = "megaphone", title, text, actions = [] }) {
  const el = h(
    "div",
    { class: `banner ${tone}` },
    icon(ic),
    h("div", { class: "b-body" }, h("div", { class: "b-title", text: title }), h("div", { class: "b-text" }, text)),
    h(
      "div",
      { class: "b-act" },
      actions.map(([label, fn]) => h("button", { class: "b-link", type: "button", text: label, onclick: fn })),
      key ? h("button", { class: "b-link", type: "button", "aria-label": "Dismiss", onclick: () => (dismiss(key), el.remove()) }, icon("x")) : null,
    ),
  );
  return el;
}
function toggleEnforcement() {
  const cur = C()?.gate?.enforcement ?? S.data?.enforcement;
  const next = cur === "observe" ? "enforce" : "observe";
  if (!requireAdmin()) return;
  openModal({
    title: next === "observe" ? "Switch to Observe mode?" : "Turn enforcement back on?",
    desc:
      next === "observe"
        ? "Unpaid requests will pass straight to your origin and be logged as “would challenge”. WAF, access rules and rate limits keep running."
        : "Unpaid requests to protected routes will receive the HTTP 402 proof-of-work challenge again.",
    body: [],
    submitText: next === "observe" ? "Switch to Observe" : "Enforce",
    danger: next === "observe",
    onSubmit: () => admin({ enforcement: next }, next === "observe" ? "Observe mode on" : "Enforcing"),
  });
}

// ---------- Home (account-home layout) ----------
PAGES.home = {
  narrow: true,
  open: true,
  mount(root) {
    const bannerSlot = h("div");
    const pillText = h("span", { text: "Connecting to your node…" });
    const heroTitle = h("h1", { text: greeting() });
    const summary = h("span");
    const admissionLink = h("a", { href: "#/overview", text: "Review proof verification and AI costs", hidden: true, style: { display: "block", marginTop: "6px" } });
    const heroSub = h("p", { class: "hero-sub" }, summary, admissionLink);
    const hostsList = h("div", { class: "list" });
    const hostsCount = h("span", { class: "count-badge", text: "0" });
    const routesList = h("div", { class: "list" });
    const recentsList = h("div", { class: "list" });
    const clearRecBtn = h("button", {
      class: "more",
      type: "button",
      hidden: true,
      text: "Clear",
      onclick: () => {
        PREF.set("recents", []);
        paintRecents();
      },
    });
    const checklist = h("div");
    const gate = h("div");
    const colHead = (label, extra, to, rightEl = null) =>
      h(
        "div",
        { class: "col-head" },
        to ? h("a", { href: `#/${to}`, style: { color: "inherit" } }, label) : h("span", { text: label }),
        extra,
        to ? icon("chevR") : null,
        rightEl,
      );
    function paintRecents() {
      const rec = PREF.get("recents", []).map(navEntry).filter(Boolean);
      clearRecBtn.hidden = rec.length === 0;
      fill(
        recentsList,
        rec.length
          ? rec.slice(0, 5).map((e) =>
              h(
                "a",
                { class: "list-row", href: `#/${e.id}` },
                icon("history"),
                h("span", { class: "lr-main" }, h("span", { class: "lr-dim", text: `${e.parent?.label ?? sectionOf(e.id)} / ` }), e.label),
                icon("chevR"),
              ),
            )
          : h("div", { class: "empty-box", style: { cursor: "default" } }, "Pages you open show up here"),
      );
    }
    const columns = h(
      "div",
      { class: "grid g3 mt2 collapse-md", hidden: true },
      h("div", {}, colHead("Hosts", hostsCount, "analytics"), hostsList),
      h("div", {}, colHead("Routes", null, "traffic/routes"), routesList),
      h("div", {}, colHead("Recents", null, null, clearRecBtn), recentsList),
    );
    const checklistCard = card({ title: "Get this edge production-ready", sub: "Each step is checked against the running node.", body: checklist, cls: "mt2" });
    checklistCard.hidden = true;
    add(
      root,
      bannerSlot,
      h(
        "div",
        { class: "hero" },
        h(
          "a",
          { class: "hero-pill", href: "#/network/nodes", style: { textDecoration: "none" } },
          h("span", { class: "dot ok pulse" }),
          pillText,
          h("span", { class: "row", style: { gap: "3px" } }, ["#25D488", "#F45CA5", "#4E8DFF", "#B56BFF"].map((c) => h("i", { style: { width: "9px", height: "9px", borderRadius: "2px", background: c, display: "inline-block" } }))),
        ),
        heroTitle,
        heroSub,
        h("div", { class: "bigsearch" }, h("button", { type: "button", onclick: () => openPalette() }, icon("search"), h("span", { class: "ph", text: "Search pages, settings, IPs, paths…" }), h("span", { class: "kbd", text: IS_MAC ? "⌘" : "Ctrl" }), h("span", { class: "kbd", text: "K" }))),
      ),
      gate,
      columns,
      checklistCard,
    );
    return {
      update() {
        const c = C();
        const t = T();
        // Nothing to list until the node reports telemetry (signed out, offline, or a basic runtime).
        columns.hidden = checklistCard.hidden = !t;
        if (S.status === "auth") pillText.textContent = "Sign in to manage this node";
        else if (c) pillText.textContent = `Protecting ${c.node.listen} · HashGate ${c.version}`;
        heroTitle.textContent = greeting();
        summary.textContent = homeSummary();
        admissionLink.hidden = !S.data?.admission;
        // banners: show the most relevant one
        const bs = [];
        if (c?.gate.enforcement === "observe") {
          bs.push(banner({ tone: "warn", ic: "eye", title: "Observe mode is on", text: "Requests that would be challenged are logged and passed through to your origin. WAF, rate limits and access rules still apply.", actions: [["Turn on enforcement", toggleEnforcement]] }));
        } else if (c?.demoTraffic && !dismissed("demo")) {
          bs.push(
            banner({
              key: "demo",
              title: "Synthetic demo traffic is flowing through this gate",
              text: "Simulated browsers, paying AI agents, scraper floods and WAF probes from ~50 countries hit the real gate. Each one is tagged “synthetic” in the logs. Start the demo with --no-traffic to turn it off.",
              actions: [["Watch it live", () => navTo("logs/access")]],
            }),
          );
        } else if (c && !authed() && !dismissed("readonly")) {
          bs.push(banner({ key: "readonly", ic: "lock", title: "You're viewing a public, read-only console", text: "Aggregates are public on this node; IPs in logs are redacted and changes need the admin token.", actions: [["Sign in", () => openSignIn()]] }));
        } else if (c?.payouts.autoGeneratedWallet && !dismissed("wallet")) {
          bs.push(banner({ key: "wallet", ic: "wallet", title: "Payouts go to an auto-generated wallet", text: "HashGate minted a local Cyprus-1 keypair for this node. Back up the keyfile or set --pay-to to your own Quai address.", actions: [["Review payouts", () => navTo("earn/payouts")]] }));
        }
        fill(bannerSlot, bs);
        if (!statusGate(gate)) {
          if (!S.data) return;
        } else gate.replaceChildren();
        if (!t) return;
        const hosts = t.top.hosts;
        hostsCount.textContent = String(hosts.length);
        fill(
          hostsList,
          hosts.length
            ? hosts.slice(0, 5).map((x) =>
                h(
                  "button",
                  { class: "list-row", type: "button", onclick: () => navTo("logs/access", { q: x.key }) },
                  icon("globe"),
                  h("span", { class: "lr-main", text: x.key || "(no host header)" }),
                  h("span", { class: "lr-meta num", text: fmtCompact(x.n) }),
                  icon("chevR"),
                ),
              )
            : h("a", { class: "empty-box", href: "/", target: "_blank", rel: "noopener" }, icon("external"), "Open protected site to send a request"),
        );
        const routes = t.routes ?? {};
        const rc = c.routes;
        fill(
          routesList,
          [
            ["route", "Interactive app", "/* → 402 → session", routes.interactive_app ?? 0],
            ["plug", "Metered API", `${rc.meteredApiPrefixes.join(", ") || "none"} · pay per call`, routes.metered_api ?? 0],
            ["zap", "Bypass", `${rc.bypassCount} rule${rc.bypassCount === 1 ? "" : "s"} · no challenge`, routes.public_static ?? 0],
          ].map(([ic, name, dim, n]) =>
            h(
              "button",
              { class: "list-row", type: "button", onclick: () => navTo("traffic/routes") },
              icon(ic),
              h("span", { class: "lr-main" }, name, h("span", { class: "lr-dim small", text: `  ${dim}` })),
              h("span", { class: "lr-meta num", text: fmtCompact(n) }),
              icon("chevR"),
            ),
          ),
          h("div", { style: { marginTop: "12px" } }, h("button", { class: "empty-box", type: "button", onclick: () => addBypassModal() }, icon("rocket"), "Add a bypass rule")),
        );
        paintRecents();
        const steps = [
          [c.routes.origin.kind !== "demo", "Point the gate at your origin", ["Run ", h("code", { text: "hashgate run --origin https://app.internal" }), " (the demo serves a built-in page)."], "traffic/routes"],
          [!c.payouts.autoGeneratedWallet, "Use your own payout wallet", ["Pass ", h("code", { text: "--pay-to 0x00…" }), " so settled work and shares credit your Quai address."], "earn/payouts"],
          [c.routes.bypassCount > 0, "Bypass webhooks and health checks", "Add paths like /webhooks/stripe that must never see a 402.", "traffic/routes"],
          [Boolean(c.node.location), "Pin this node on the map", "Show where this point of presence runs on the Overview globe.", "network/nodes"],
          [c.stratum.connected, "Connect to Quai StratumX", ["Start with ", h("code", { text: "--stratum tcp://host:3334" }), " to submit qualifying shares live."], "earn/payouts"],
          [(S.data.formsVerified ?? 0) > 0, "Protect a form with the widget", ["Drop ", h("code", { text: "<hashgate-verify>" }), " into a form and verify the token server-side."], "manage/integrations"],
        ];
        fill(
          checklist,
          steps.map(([done, title, text, to]) =>
            h(
              "div",
              { class: "check" },
              h("span", { class: `tick${done ? " done" : ""}` }, done ? icon("check") : null),
              h("div", { class: "grow" }, h("div", { class: "c-title", text: title }), h("div", { class: "c-text" }, text)),
              h("a", { class: "btn sm ghost", href: `#/${to}` }, done ? "Review" : "Set up", icon("chevR")),
            ),
          ),
        );
      },
    };
  },
};
function greeting() {
  const hr = new Date().getHours();
  return hr < 5 ? "Working late" : hr < 12 ? "Good morning" : hr < 18 ? "Good afternoon" : "Good evening";
}
// One plain sentence about the node: what it handled in the last 24 hours, or why there's nothing to show.
function homeSummary() {
  if (S.status === "auth" || S.status === "forbidden") return "Sign in to see what this node has been handling.";
  if (S.status === "error") return "The node isn't responding right now.";
  const c = C();
  const day = T()?.day;
  if (!c || !day) return S.data ? "This runtime reports basic counters only. See Overview." : "Connecting to your node…";
  const name = c.node.ownerId;
  if (!day.total) return `${name} hasn't seen any requests yet. Open ${c.node.listen} in another tab to send the first one.`;
  const mitigated = day.blocked + day.rate_limited;
  const parts = [`${fmtInt(day.challenged)} challenged`];
  if (day.settled) parts.push(`${fmtInt(day.settled)} paid with a fresh proof`);
  if (mitigated) parts.push(`${fmtInt(mitigated)} blocked or rate limited`);
  return `${name} handled ${fmtInt(day.total)} request${day.total === 1 ? "" : "s"} in the last 24 hours: ${parts.join(", ")}.`;
}
function sectionOf(id) {
  const idx = NAV.findIndex((n) => n.id === id);
  for (let i = idx; i >= 0; i--) if (NAV[i].section) return NAV[i].section;
  return "Console";
}

// ---------- Overview (dashboard layout) ----------
PAGES.overview = {
  mount(root) {
    const gate = h("div");
    const k1 = kpiTile("24h requests", "activity");
    const k2 = kpiTile("Unique IPs", "users");
    const k3 = kpiTile("402 challenges", "alert");
    const k4 = kpiTile("Mitigated", "shieldX");
    const globeWrap = h("div", { class: "globe-wrap" });
    const tip = h("div", { class: "tip globe-tip", hidden: true });
    const note = h("div", { class: "globe-note" });
    const countries = h("div");
    const mapBtn = h("button", { class: "icon-btn", type: "button", "aria-pressed": "false", title: "Flat map", "aria-label": "Toggle flat map" }, icon("map"));
    const trafficChart = h("div");
    const trafficLegend = h("div");
    const subEl = h("span");
    const lanes = h("div");
    const sec = h("div");
    const nodeBox = h("div");
    const legacy = h("div");
    const decisions = h("div", { class: "grid g2 mt" });
    function updateAdmission() {
      const a = S.data?.admission;
      if (!changed(decisions, a ?? null)) return;
      decisions.hidden = !a;
      if (!a) return decisions.replaceChildren();
      const usd = (v) => v.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 6 });
      fill(decisions,
        card({
          title: "Proof verification",
          sub: "Protected routes since startup",
          body: kvGrid([
            ["Failed verifications", fmtInt(a.verificationFailures)],
            ["Invalid submissions", fmtInt(a.invalidProofs)],
            ["Stale or unmatched offers", fmtInt(a.staleOffers)],
            ["Replays", fmtInt(a.replays)],
            ["API proofs repriced before settlement", fmtInt(a.stepUps)],
            ["Higher work offers", `${fmtInt(a.browserEscalations)} browser · ${fmtInt(a.apiEscalations)} API`],
            ["Browser passes", `${fmtInt(a.shortPasses)} issued · ${fmtInt(a.earnedRenewals)} renewed`],
          ]),
        }),
        card({
          title: "AI request costs",
          sub: "Enforced POST requests since startup",
          body: [
            kvGrid([
              ["Denied attempts", fmtInt(a.aiDenied)],
              ["Assumed cost per call", a.aiCostUsd == null ? "Unset" : usd(a.aiCostUsd)],
              ["Estimated cost avoided", a.estimatedAvoidedUsd == null ? "—" : usd(a.estimatedAvoidedUsd)],
            ]),
            h("p", { class: "small muted", text: a.aiCostUsd == null
              ? "Set HASHGATE_AI_COST_USD to your average cost per call to enable estimates."
              : "Assumes one billable call per denied attempt. Retries can inflate this estimate." }),
            h("p", { class: "small muted", text: "Counts rejected proofs and rate limits. Excludes initial challenges, expired offers, queue waits and synthetic traffic." }),
            h("details", { open: decisions.querySelector("details")?.open || null },
              h("summary", { class: "small", text: `Metered AI paths (${a.aiPrefixes.length})` }),
              h("div", { class: "small mono", style: { overflowWrap: "anywhere" }, text: a.aiPrefixes.join(", ") || "None configured" })),
          ],
        }),
      );
    }
    const legend = h(
      "div",
      { class: "legend-pill" },
      h("span", {}, h("i", { class: "dot src" }), "Source"),
      h("span", {}, h("i", { class: "dot ok" }), "Healthy"),
      h("span", {}, h("i", { class: "dot warn" }), "Under load"),
      h("span", {}, h("i", { class: "dot bad" }), "Unhealthy"),
    );
    globeWrap.append(tip, note);
    add(
      root,
      pageHead({ ic: "grid", title: "Overview", legend }),
      gate,
      legacy,
      h(
        "div",
        { class: "frame" },
        h("div", { class: "grid g4" }, k1.el, k2.el, k3.el, k4.el),
        h(
          "div",
          { class: "grid mt", style: { gridTemplateColumns: "minmax(0, 2.5fr) minmax(260px, 1fr)" }, ref: (el) => el.classList.add("ov-geo") },
          card({ title: "Geo location", dashed: true, cls: "globe-card", actions: mapBtn, body: globeWrap, bodyCls: "flush", style: { display: "flex", flexDirection: "column" } }),
          card({ title: "Top source countries", dashed: true, actions: h("a", { class: "icon-btn", href: "#/analytics?tab=geo", title: "All countries", "aria-label": "All countries" }, icon("stack")), body: countries }),
        ),
      ),
      decisions,
      card({
        title: "Traffic",
        sub: subEl,
        actions: rangeSeg(),
        body: [trafficLegend, h("div", { class: "mt" }, trafficChart)],
        cls: "mt2",
      }),
      h(
        "div",
        { class: "grid g3 mt collapse-md" },
        card({ title: "How requests got in", sub: "Admission lane for requests that reached the origin", body: lanes, actions: h("a", { class: "btn sm ghost", href: "#/security/gate" }, "Gate", icon("chevR")) }),
        card({ title: "Security events", sub: "Mitigations and suspicious requests", body: sec, actions: h("a", { class: "btn sm ghost", href: "#/logs/attacks" }, "Attack logs", icon("chevR")) }),
        card({ title: "This node", body: nodeBox, actions: h("a", { class: "btn sm ghost", href: "#/network/nodes" }, "Nodes", icon("chevR")) }),
      ),
    );
    // responsive geo grid
    const geoGrid = root.querySelector(".ov-geo");
    const mq = window.matchMedia("(max-width: 980px)");
    const applyMq = () => (geoGrid.style.gridTemplateColumns = mq.matches ? "minmax(0,1fr)" : "minmax(0, 2.5fr) minmax(260px, 1fr)");
    applyMq();
    mq.addEventListener("change", applyMq);
    const globe = createGlobe(globeWrap, {
      onHover: (hv) => {
        if (!hv) {
          tip.hidden = true;
          return;
        }
        const row = T()?.countries.find((x) => x.code === hv.code);
        fill(
          tip,
          h("div", { class: "t", text: countryName(hv.code) }),
          h("div", { class: "r" }, h("span", { text: "Requests" }), h("b", { text: fmtInt(row?.n ?? 0) })),
          row ? h("div", { class: "r" }, h("span", { text: "Challenged" }), h("b", { text: fmtInt(row.challenged) })) : null,
          row ? h("div", { class: "r" }, h("span", { text: "Mitigated" }), h("b", { text: fmtInt(row.mitigated) })) : null,
        );
        tip.hidden = false;
        tip.style.left = `${Math.min(globeWrap.clientWidth - 180, hv.x + 14)}px`;
        tip.style.top = `${Math.max(0, hv.y - 30)}px`;
      },
    });
    mapBtn.addEventListener("click", () => {
      const flat = globe.mode !== "flat";
      globe.setMode(flat ? "flat" : "globe");
      mapBtn.setAttribute("aria-pressed", String(flat));
      mapBtn.title = flat ? "Globe" : "Flat map";
    });
    let lastW = 0;
    const ro = new ResizeObserver(() => {
      if (Math.abs(trafficChart.clientWidth - lastW) > 4) {
        lastW = trafficChart.clientWidth;
        drawTraffic();
      }
    });
    ro.observe(trafficChart);
    function drawTraffic() {
      const t = T();
      if (!t) return;
      const series = seriesFromTelemetry(t);
      fill(trafficLegend, legendEl(series.map((sr) => ({ label: sr.label, color: sr.color, value: fmtCompact(sr.values.reduce((a, b) => a + b, 0)) }))));
      stackedBars(trafficChart, { t: t.series.t, bucketSec: t.series.bucketSec, series });
      subEl.textContent = `Requests by outcome, ${RANGE_TEXT[t.range]} · ${t.series.bucketSec >= 120 ? `${t.series.bucketSec / 60}-minute` : "1-minute"} buckets`;
    }
    return {
      update() {
        updateAdmission();
        if (S.data && !C()) {
          // legacy runtime: basic counters only
          statusGate(legacy);
          const d = S.data;
          k1.set(fmtInt((d.cookiePasses ?? 0) + (d.challengesIssued ?? 0) + (d.proofsSettled ?? 0)), "Since start · passes, challenges, proofs");
          fill(countries, h("div", { class: "empty", text: "Not reported by this runtime" }));
          k2.set("—", "Not reported by this runtime");
          k3.set(fmtInt(d.challengesIssued ?? 0), "Since start");
          k4.set(fmtInt((d.wafBlocked ?? 0) + (d.rateLimited ?? 0)), "WAF blocks + rate limits");
          return;
        }
        if (!statusGate(gate)) return;
        gate.replaceChildren();
        const c = C();
        const t = T();
        const day = t.day;
        k1.set(fmtInt(day.total), `Average QPS ${day.avgQps.toFixed(2)}`);
        k2.set(fmtInt(day.uniqueIps), "Last 24 hours · deduplicated (±3%)");
        k3.set(fmtInt(day.challenged), `${fmtPct(day.challenged, day.total)} of all requests`);
        const mit = day.blocked + day.rate_limited;
        k4.set(fmtInt(mit), `${fmtPct(mit, day.total)} · WAF, rate limits & rules`);
        const top = t.countries.filter((x) => x.code !== "ZZ" || t.countries.length === 1).slice(0, 7);
        fill(
          countries,
          hbarList(
            top.map((x) => ({ label: countryName(x.code), value: x.n, code: x.code, color: "var(--geo)", title: `${fmtInt(x.challenged)} challenged · ${fmtInt(x.mitigated)} mitigated` })),
            { empty: "No requests yet", onClick: (r) => globe.focus(r.code) },
          ),
        );
        const loc = c.node.location;
        globe.setData({
          countries: t.countries,
          nodes: loc ? [{ ...loc, health: c.node.health }] : [],
          points: t.geoPoints,
        });
        const synth = t.synthetic ? ` · ${fmtPct(t.synthetic, t.totals.total, 0)} synthetic` : "";
        fill(
          note,
          loc ? null : h("button", { class: "btn sm", type: "button", onclick: () => setLocationModal() }, icon("pin"), "Pin this node"),
          h("span", { text: `${t.countries.length} countries · ${RANGE_TEXT[t.range]}${synth}` }),
        );
        drawTraffic();
        const laneRows = Object.entries(t.lanes)
          .map(([k, n]) => ({ label: LANE_LABEL[k] ?? k, value: n }))
          .sort((a, b) => b.value - a.value);
        fill(lanes, hbarList(laneRows.slice(0, 6), { compact: true, empty: "Nothing admitted yet" }));
        const secRows = Object.entries(t.security)
          .map(([k, n]) => ({ label: k, value: n, color: "var(--s-mitigated)" }))
          .sort((a, b) => b.value - a.value);
        fill(sec, hbarList(secRows.slice(0, 6), { compact: true, empty: "No security events in range" }));
        const nd = c.node;
        const healthLabel = { healthy: "Healthy", under_load: "Under load", unhealthy: "Unhealthy" }[nd.health];
        const tone = { healthy: "ok", under_load: "warn", unhealthy: "bad" }[nd.health];
        fill(
          nodeBox,
          h("div", { class: "row between" }, h("span", { class: "status" }, h("span", { class: `dot ${tone}` }), healthLabel), h("span", { class: "small muted", text: nd.ownerId })),
          h("div", { class: "kv mt" }, [
            h("div", { class: "k", text: "Origin slots" }),
            h("div", { class: "v num", text: `${nd.activeOriginSlots} / ${nd.maxOriginConcurrent}` }),
            h("div", { class: "k", text: "Waiting room" }),
            h("div", { class: "v num", text: `${c.waitingRoom.queueDepth} queued` }),
            h("div", { class: "k", text: "Express tier" }),
            h("div", { class: "v num", text: `${c.gate.expressTier} / ${c.gate.maxExpressTier}` }),
            h("div", { class: "k", text: "Uptime" }),
            h("div", { class: "v", text: fmtDur(nd.uptimeSec) }),
            h("div", { class: "k", text: "Location" }),
            h("div", { class: "v", text: nd.location ? nd.location.label || `${nd.location.lat}, ${nd.location.lon}` : "Not pinned" }),
          ]),
        );
      },
      unmount() {
        globe.destroy();
        ro.disconnect();
        mq.removeEventListener("change", applyMq);
      },
    };
  },
};

// ---------- Analytics ----------
PAGES.analytics = {
  mount(root, params) {
    let tab = params.get("tab") || "traffic";
    const gate = h("div");
    const tabs = h("div", { class: "tabs", role: "tablist" });
    const body = h("div");
    add(root, pageHead({ ic: "chart", title: "Analytics", desc: "Every request measured at the gate: outcomes, geography and latency.", actions: rangeSeg() }), gate, tabs, body);
    const TABS = [
      ["traffic", "Traffic"],
      ["geo", "Geography"],
      ["perf", "Performance"],
    ];
    let view = null;
    function paintTabs() {
      fill(
        tabs,
        TABS.map(([id, label]) =>
          h("button", {
            type: "button",
            role: "tab",
            "aria-selected": String(id === tab),
            text: label,
            onclick: () => {
              tab = id;
              history.replaceState(null, "", `#/analytics?tab=${id}`);
              mountTab();
            },
          }),
        ),
      );
    }
    function mountTab() {
      paintTabs();
      view?.unmount?.();
      body.replaceChildren();
      view = (tab === "geo" ? analyticsGeo : tab === "perf" ? analyticsPerf : analyticsTraffic)(body);
      view.update?.();
    }
    mountTab();
    return {
      update() {
        if (!statusGate(gate)) return;
        gate.replaceChildren();
        view?.update?.();
      },
      onParams(p) {
        tab = p.get("tab") || "traffic";
        mountTab();
      },
      unmount() {
        view?.unmount?.();
      },
    };
  },
};
function analyticsTraffic(root) {
  const ks = [kpiTile("Requests", "activity", { dashed: false }), kpiTile("Served", "check", { dashed: false }), kpiTile("Challenged", "alert", { dashed: false }), kpiTile("Mitigated", "shieldX", { dashed: false }), kpiTile("Unique IPs", "users", { dashed: false })];
  const chart = h("div");
  const legend = h("div");
  const status = h("div");
  const routes = h("div");
  const paths = h("div");
  const hosts = h("div");
  const uas = h("div");
  const ips = h("div");
  const ipsTitle = h("span", { text: "Top client IPs" });
  add(
    root,
    h("div", { class: "grid g5" }, ks.map((k) => k.el)),
    card({ title: "Requests by outcome", body: [legend, h("div", { class: "mt" }, chart)], cls: "mt" }),
    h("div", { class: "grid g2 mt" }, card({ title: "Status codes", body: status }), card({ title: "Route classes", sub: "How each path is classified at the gate", body: routes })),
    h("div", { class: "grid g2 mt" }, card({ title: "Top paths", sub: "Since node start", body: paths }), card({ title: "Top hosts", sub: "Since node start", body: hosts })),
    h("div", { class: "grid g2 mt" }, card({ title: "Top user agents", sub: "Since node start", body: uas }), card({ title: ipsTitle, sub: "Since node start · click to inspect", body: ips })),
  );
  let lastW = 0;
  const ro = new ResizeObserver(() => {
    if (Math.abs(chart.clientWidth - lastW) > 4) {
      lastW = chart.clientWidth;
      draw();
    }
  });
  ro.observe(chart);
  function draw() {
    const t = T();
    if (!t) return;
    const series = seriesFromTelemetry(t);
    fill(legend, legendEl(series.map((sr) => ({ label: sr.label, color: sr.color, value: fmtCompact(sr.values.reduce((a, b) => a + b, 0)) }))));
    stackedBars(chart, { t: t.series.t, bucketSec: t.series.bucketSec, series, height: 260 });
  }
  return {
    update() {
      const t = T();
      if (!t) return;
      const tot = t.totals;
      const sr = t.series;
      const served = tot.passed + tot.settled + tot.observed;
      const mit = tot.blocked + tot.rate_limited;
      ks[0].set(fmtInt(tot.total), `${tot.avgQps.toFixed(2)} req/s average`, { values: sr.total });
      ks[1].set(fmtInt(served), `${fmtPct(served, tot.total, 1)} · ${fmtInt(tot.settled)} with a fresh proof`, { values: sr.total.map((_, i) => sr.passed[i] + sr.settled[i] + sr.observed[i]), color: "var(--s-settled)" });
      ks[2].set(fmtInt(tot.challenged), `${fmtPct(tot.challenged, tot.total, 1)} answered with 402`, { values: sr.challenged, color: "var(--s-challenged)" });
      ks[3].set(fmtInt(mit), `${fmtInt(tot.blocked)} blocked · ${fmtInt(tot.rate_limited)} rate limited`, { values: sr.total.map((_, i) => sr.blocked[i] + sr.rate_limited[i]), color: "var(--s-mitigated)" });
      ks[4].set(fmtInt(tot.uniqueIps), `${RANGE_TEXT[t.range]} · ±3%`);
      draw();
      fill(
        status,
        hbarList(
          t.statusCodes.slice(0, 8).map((x) => ({ label: h("span", {}, statusPill(x.code), " ", h("span", { class: "muted small", text: STATUS_TEXT[x.code] ?? "" })), value: x.n })),
          { compact: true },
        ),
      );
      const ROUTE_LABEL = { interactive_app: "Interactive app", metered_api: "Metered API", public_static: "Bypass / static" };
      fill(routes, hbarList(Object.entries(t.routes).map(([k, n]) => ({ label: ROUTE_LABEL[k] ?? k, value: n })).sort((a, b) => b.value - a.value), { compact: true }));
      fill(paths, topTable(t.top.paths, "Path", (r) => navTo("logs/access", { q: r.key })));
      fill(hosts, topTable(t.top.hosts, "Host", (r) => navTo("logs/access", { q: r.key })));
      fill(uas, topTable(t.top.uas, "User agent", (r) => navTo("logs/access", { q: r.key })));
      if (t.top.ips) {
        ipsTitle.textContent = "Top client IPs";
        fill(ips, topTable(t.top.ips, "IP", (r) => navTo("logs/access", { q: r.key }), (r) => countryCell(r.meta ?? "ZZ")));
      } else fill(ips, lockedNote("Client IPs are only shown to the admin."));
    },
    unmount() {
      ro.disconnect();
    },
  };
}
const STATUS_TEXT = { 200: "OK", 204: "No content", 302: "Redirect", 304: "Not modified", 400: "Bad request", 401: "Unauthorized", 402: "Payment required", 403: "Forbidden", 404: "Not found", 413: "Too large", 425: "Too early", 429: "Too many requests", 499: "Client closed", 500: "Server error", 502: "Bad gateway", 503: "Unavailable" };
function topTable(rows, label, onClick, extraCell) {
  if (!rows?.length) return h("div", { class: "empty", text: "No data yet" });
  const total = rows.reduce((a, r) => a + r.n, 0);
  return h(
    "div",
    { class: "tbl-wrap" },
    h(
      "table",
      { class: "tbl" },
      h("thead", {}, h("tr", {}, h("th", { text: label }), extraCell ? h("th", { text: "Country" }) : null, h("th", { class: "r", text: "Requests" }), h("th", { class: "r", text: "Share" }))),
      h(
        "tbody",
        {},
        rows.slice(0, 10).map((r) =>
          h(
            "tr",
            { class: onClick ? "click" : "", onclick: onClick ? () => onClick(r) : null },
            h("td", { class: "trunc mono", title: r.key, text: r.key || "(empty)" }),
            extraCell ? h("td", {}, extraCell(r)) : null,
            h("td", { class: "r num", text: `${r.approx ? "≈" : ""}${fmtInt(r.n)}` }),
            h("td", { class: "r num muted", text: fmtPct(r.n, total, 1) }),
          ),
        ),
      ),
    ),
  );
}
function analyticsGeo(root) {
  const wrap = h("div", { class: "globe-wrap", style: { minHeight: "420px" } });
  const tip = h("div", { class: "tip", hidden: true });
  wrap.append(tip);
  const table = h("div");
  add(root, card({ title: "Requests by country", sub: "Countries come from trusted edge headers (CF-IPCountry, X-Vercel-IP-Country, …) or a configured geoLookup.", body: wrap, bodyCls: "flush" }), card({ title: "All countries", body: table, cls: "mt", bodyCls: "flush" }));
  const map = createGlobe(wrap, {
    onHover: (hv) => {
      if (!hv) return void (tip.hidden = true);
      fill(tip, h("div", { class: "t", text: countryName(hv.code) }), h("div", { class: "r" }, h("span", { text: "Requests" }), h("b", { text: fmtInt(hv.n) })));
      tip.hidden = false;
      tip.style.left = `${Math.min(wrap.clientWidth - 180, hv.x + 14)}px`;
      tip.style.top = `${Math.max(0, hv.y - 30)}px`;
    },
  });
  map.setMode("flat");
  return {
    update() {
      const t = T();
      const c = C();
      if (!t) return;
      map.setData({ countries: t.countries, nodes: c.node.location ? [{ ...c.node.location, health: c.node.health }] : [], points: t.geoPoints });
      const total = t.countries.reduce((a, x) => a + x.n, 0);
      fill(
        table,
        t.countries.length
          ? h(
              "div",
              { class: "tbl-wrap" },
              h(
                "table",
                { class: "tbl" },
                h("thead", {}, h("tr", {}, ["Country", "Requests", "Share", "Challenged", "Mitigated", "Proofs settled"].map((x, i) => h("th", { class: i ? "r" : "", text: x })))),
                h(
                  "tbody",
                  {},
                  t.countries.map((x) =>
                    h(
                      "tr",
                      { class: "click", onclick: () => navTo("logs/access", { country: x.code }) },
                      h("td", {}, countryCell(x.code)),
                      h("td", { class: "r num", text: fmtInt(x.n) }),
                      h("td", { class: "r num muted", text: fmtPct(x.n, total, 1) }),
                      h("td", { class: "r num", text: fmtInt(x.challenged) }),
                      h("td", { class: "r num", text: fmtInt(x.mitigated) }),
                      h("td", { class: "r num", text: fmtInt(x.settled) }),
                    ),
                  ),
                ),
              ),
            )
          : h("div", { class: "empty", text: "No requests in range" }),
      );
    },
    unmount() {
      map.destroy();
    },
  };
}
function analyticsPerf(root) {
  const ks = [kpiTile("p50 latency", "clock", { dashed: false }), kpiTile("p95 latency", "clock", { dashed: false }), kpiTile("p99 latency", "clock", { dashed: false }), kpiTile("Slowest request", "zap", { dashed: false })];
  const avg = h("div");
  const mx = h("div");
  add(
    root,
    h("div", { class: "grid g4" }, ks.map((k) => k.el)),
    card({ title: "Average time at the gate", sub: "From request arrival to the last byte sent, including origin time", body: avg, cls: "mt" }),
    card({ title: "Slowest request per bucket", body: mx, cls: "mt" }),
  );
  const ms = (v) => `${v < 10 ? Number(v).toFixed(1) : fmtInt(v)} ms`;
  let lastW = 0;
  const ro = new ResizeObserver(() => {
    if (Math.abs(avg.clientWidth - lastW) > 4) {
      lastW = avg.clientWidth;
      draw();
    }
  });
  ro.observe(avg);
  function draw() {
    const t = T();
    if (!t) return;
    lineChart(avg, { t: t.series.t, values: t.series.latAvg, format: ms, label: "Average", color: "var(--s-passed)", bucketSec: t.series.bucketSec });
    lineChart(mx, { t: t.series.t, values: t.series.latMax, format: ms, label: "Slowest", color: "var(--s-challenged)", bucketSec: t.series.bucketSec });
  }
  return {
    update() {
      const t = T();
      if (!t) return;
      const L = t.totals.latency;
      ks[0].set(ms(L.p50), `Median of ${fmtInt(L.sample)} recent requests`);
      ks[1].set(ms(L.p95), "95th percentile");
      ks[2].set(ms(L.p99), "99th percentile");
      ks[3].set(ms(t.totals.latMax), RANGE_TEXT[t.range]);
      draw();
    },
    unmount() {
      ro.disconnect();
    },
  };
}
