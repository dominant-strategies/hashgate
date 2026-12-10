// ---------- command palette ----------
const ACTIONS = [
  { label: "Toggle dark mode", icon: "moon", run: () => setTheme(themeNow() === "dark" ? "light" : "dark") },
  { label: "Switch enforcement (Enforce / Observe)", icon: "shield", run: () => toggleEnforcement() },
  { label: "Add a bypass rule", icon: "route", run: () => addBypassModal() },
  { label: "Block an IP, range or country", icon: "ban", run: () => navTo("security/access-rules") },
  { label: "Pin this node on the map", icon: "pin", run: () => setLocationModal() },
  { label: "Request a test 402 challenge", icon: "zap", run: () => navTo("security/gate") },
  { label: "Export running config", icon: "download", run: () => exportConfig() },
  { label: "Copy payout wallet address", icon: "wallet", run: () => C() && copyText(C().payouts.payTo, "Address copied") },
  { label: "Sign in with admin token", icon: "key", when: () => !authed(), run: () => openSignIn() },
  { label: "Sign out", icon: "signout", when: () => authed(), run: () => signOut() },
];
const PALETTE_DEFAULTS = ["overview", "analytics", "logs/access", "logs/attacks", "security/gate", "security/waf", "security/access-rules"];
function openPalette() {
  if (document.querySelector(".cmdk")) return;
  const input = h("input", { type: "text", placeholder: "Search pages and actions, or type an IP / path to search logs…", "aria-label": "Command search", autocomplete: "off", spellcheck: "false" });
  const list = h("div", { class: "cmdk-list", role: "listbox" });
  const panel = h(
    "div",
    { class: "cmdk", role: "dialog", "aria-modal": "true", "aria-label": "Command palette" },
    h("div", { class: "cmdk-in" }, icon("search"), input, h("span", { class: "kbd", text: "Esc" })),
    list,
    h("div", { class: "cmdk-foot" }, h("span", {}, h("span", { class: "kbd", text: "↑↓" }), " navigate"), h("span", {}, h("span", { class: "kbd", text: "↵" }), " open"), h("span", {}, h("span", { class: "kbd", text: "Esc" }), " close")),
  );
  let items = [];
  let sel = 0;
  const score = (text, q) => {
    const t = text.toLowerCase();
    if (!q) return 1;
    if (t.startsWith(q)) return 3;
    if (t.includes(q)) return 2;
    // loose subsequence match
    let i = 0;
    for (const ch of t) if (ch === q[i]) i++;
    return i === q.length ? 1 : 0;
  };
  function build() {
    const q = input.value.trim().toLowerCase();
    const pages = NAV_FLAT.filter((n) => q || PALETTE_DEFAULTS.includes(n.id)).map((n) => ({ kind: "Pages", label: n.parent ? `${n.parent.label} › ${n.label}` : n.label, icon: n.icon ?? n.parent?.icon ?? "chevR", hint: sectionOf(n.id), run: () => navTo(n.id), s: Math.max(score(n.label, q), score(`${n.parent?.label ?? ""} ${n.label} ${sectionOf(n.id)}`, q)) }));
    const acts = ACTIONS.filter((a) => !a.when || a.when()).map((a) => ({ kind: "Actions", label: a.label, icon: a.icon, run: a.run, s: score(a.label, q) }));
    let out = [...pages, ...acts].filter((x) => x.s > 0).sort((a, b) => (a.kind === b.kind ? b.s - a.s : a.kind === "Pages" ? -1 : 1));
    if (!q) out.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "Pages" ? -1 : 1));
    if (q.length >= 2) {
      const raw = input.value.trim();
      out.push({ kind: "Logs", label: `Search access logs for “${raw}”`, icon: "logs", run: () => navTo("logs/access", { q: raw }), s: 1 });
      if (/^[A-Za-z]{2}$/.test(raw)) out.push({ kind: "Logs", label: `Requests from ${countryName(raw.toUpperCase())}`, icon: "globe", run: () => navTo("logs/access", { country: raw.toUpperCase() }), s: 1 });
    }
    items = out.slice(0, 14);
    sel = Math.min(sel, Math.max(0, items.length - 1));
    paint();
  }
  function paint() {
    const kids = [];
    let lastKind = "";
    items.forEach((it, i) => {
      if (it.kind !== lastKind) {
        kids.push(h("div", { class: "cmdk-sec", text: it.kind }));
        lastKind = it.kind;
      }
      kids.push(
        h(
          "button",
          {
            class: `cmdk-item${i === sel ? " sel" : ""}`,
            type: "button",
            role: "option",
            "aria-selected": String(i === sel),
            onmousemove: () => {
              if (sel !== i) {
                sel = i;
                paint();
              }
            },
            onclick: () => choose(i),
          },
          icon(it.icon),
          h("span", { text: it.label }),
          it.hint ? h("span", { class: "hint", text: it.hint }) : null,
        ),
      );
    });
    if (!items.length) kids.push(h("div", { class: "empty", text: "No matches" }));
    fill(list, kids);
    list.querySelector(".sel")?.scrollIntoView({ block: "nearest" });
  }
  function choose(i) {
    const it = items[i];
    if (!it) return;
    closeOverlay();
    it.run();
  }
  input.addEventListener("input", () => {
    sel = 0;
    build();
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      sel = (sel + 1) % Math.max(1, items.length);
      paint();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      sel = (sel - 1 + items.length) % Math.max(1, items.length);
      paint();
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(sel);
    }
  });
  openOverlay(panel);
  build();
  input.focus();
}

// ---------- alerts (bell) ----------
const ALERT_SEEN_KEY = "alertSeen";
let alertBusy = false;
let alertLastFetch = 0;
async function checkAlerts() {
  if (!authed()) {
    $("#bell-count").hidden = true;
    S.alerts = [];
    return;
  }
  if (alertBusy || Date.now() - alertLastFetch < 8000) return;
  const t = T();
  if (!t) return;
  alertBusy = true;
  alertLastFetch = Date.now();
  try {
    const seen = PREF.get(ALERT_SEEN_KEY, 0);
    if (t.lastSecurityId <= seen && S.alerts.length) return;
    const r = await api("/__counterflare/logs?type=security&severity=high&limit=20");
    if (!r.ok) return;
    S.alerts = r.json.entries ?? [];
    const unseen = S.alerts.filter((e) => e.id > seen).length;
    const badge = $("#bell-count");
    badge.hidden = unseen === 0;
    badge.textContent = unseen > 9 ? "9+" : String(unseen);
    $("#bell").setAttribute("aria-label", unseen ? `${unseen} new high-severity security events` : "Security alerts");
  } finally {
    alertBusy = false;
  }
}
function openPopover(anchor, panel) {
  const r = anchor.getBoundingClientRect();
  panel.style.top = `${r.bottom + 8}px`;
  panel.style.right = `${Math.max(12, window.innerWidth - r.right)}px`;
  const entry = openOverlay(panel);
  entry[0].style.background = "transparent";
  return entry;
}
function openBell() {
  if (!authed()) return openSignIn("Security alerts are only visible to the admin.");
  const top = S.alerts[0]?.id ?? 0;
  const panel = h(
    "div",
    { class: "popover", role: "dialog", "aria-label": "Security alerts" },
    h("div", { class: "popover-head" }, h("span", { text: "High-severity events" }), h("a", { class: "small", href: "#/logs/attacks?severity=high", onclick: () => closeOverlay(), text: "View all" })),
    S.alerts.length
      ? S.alerts.slice(0, 8).map((e) =>
          h(
            "div",
            {
              class: "pop-row",
              tabindex: "0",
              onclick: () => {
                closeOverlay();
                openEntry(e);
              },
            },
            h("span", { class: "dot bad", style: { marginTop: "6px" } }),
            h("div", { class: "m" }, h("div", { class: "b", text: `${e.category} · ${e.ip}` }), h("div", { text: `${relTime(e.ts)} · ${e.rule || e.detail} · ${e.method} ${e.path}` })),
          ),
        )
      : h("div", { class: "empty", text: "No high-severity events. Replays, WAF matches and access-rule blocks show up here." }),
  );
  openPopover($("#bell"), panel);
  PREF.set(ALERT_SEEN_KEY, Math.max(PREF.get(ALERT_SEEN_KEY, 0), top));
  $("#bell-count").hidden = true;
}
function openAcct() {
  const c = C();
  const panel = h(
    "div",
    { class: "popover", role: "dialog", "aria-label": "Node", style: { left: "12px", right: "auto", width: "300px" } },
    h("div", { class: "popover-head" }, h("span", { text: "Nodes" }), h("a", { class: "small", href: "#/network/nodes", onclick: () => closeOverlay(), text: "Manage" })),
    h(
      "div",
      { class: "pop-row", onclick: () => (closeOverlay(), navTo("network/nodes")) },
      h("span", { class: `dot ${c ? { healthy: "ok", under_load: "warn", unhealthy: "bad" }[c.node.health] : ""}`, style: { marginTop: "6px" } }),
      h("div", { class: "m" }, h("div", { class: "b", text: c?.node.ownerId ?? "This node" }), h("div", { text: c ? `${c.node.listen} · ${c.runtime}` : location.host })),
      icon("check"),
    ),
    h("div", { class: "pop-row", onclick: () => (closeOverlay(), window.open("/", "_blank", "noopener")) }, icon("external"), h("div", { class: "m" }, h("div", { text: "Open protected site" }), h("div", { text: "Test the 402 gate in a new tab" }))),
    h("div", { class: "pop-row", onclick: () => (closeOverlay(), addNodeModal()) }, icon("plus"), h("div", { class: "m" }, h("div", { text: "Add a node" }), h("div", { text: "Run another Counterflare edge" }))),
  );
  const r = $("#acct-btn").getBoundingClientRect();
  panel.style.top = `${r.bottom + 6}px`;
  panel.style.left = `${r.left}px`;
  const entry = openOverlay(panel);
  entry[0].style.background = "transparent";
}
function openAvatar() {
  if (!authed()) return openSignIn();
  const panel = h(
    "div",
    { class: "popover", role: "dialog", "aria-label": "Admin", style: { width: "260px" } },
    h("div", { class: "popover-head" }, h("span", { text: "Admin" }), h("span", { class: "pill ok", text: "Signed in" })),
    h("div", { class: "pop-row", onclick: () => (closeOverlay(), navTo("manage/settings")) }, icon("settings"), h("div", { class: "m" }, h("div", { text: "Settings" }))),
    h("div", { class: "pop-row", onclick: () => (closeOverlay(), navTo("logs/audit")) }, icon("history"), h("div", { class: "m" }, h("div", { text: "Audit trail" }))),
    h("div", { class: "pop-row", onclick: () => (closeOverlay(), signOut()) }, icon("signout"), h("div", { class: "m" }, h("div", { text: "Sign out" }))),
  );
  openPopover($("#avatar"), panel);
}

// ---------- boot ----------
function takeFragmentToken() {
  // #token=… (printed by `counterflare demo`) signs this tab in, then is scrubbed from the URL/history.
  const m = location.hash.match(/(?:^#|[&?])token=([^&]+)/);
  if (!m) return;
  let tok = "";
  try {
    tok = decodeURIComponent(m[1]);
  } catch {}
  if (tok) saveToken(tok, false);
  const rest = location.hash
    .replace(/^#/, "")
    .replace(/(?:^|[&?])token=[^&]+/, "")
    .replace(/^[&?]+|[&?]+$/g, "");
  const cleanHash = rest && rest.startsWith("/") ? `#${rest}` : "#/home";
  history.replaceState(null, "", `${location.pathname}${location.search}${cleanHash}`);
}
function boot() {
  takeFragmentToken();
  loadToken();
  applyTheme(PREF.get("theme", "light"));
  window.matchMedia?.("(prefers-color-scheme: dark)").addEventListener?.("change", () => PREF.get("theme", "light") === "system" && applyTheme("system"));
  $("#kbd-hint").textContent = IS_MAC ? "⌘ K" : "Ctrl K";
  $("#qsearch").addEventListener("click", openPalette);
  $("#theme-btn").addEventListener("click", () => setTheme(themeNow() === "dark" ? "light" : "dark"));
  $("#bell").addEventListener("click", openBell);
  $("#acct-btn").addEventListener("click", openAcct);
  $("#avatar").addEventListener("click", openAvatar);
  $("#mode-pill").addEventListener("click", toggleEnforcement);
  const setNavOpen = (on) => {
    $("#app").classList.toggle("nav-open", on);
    $("#menu-btn").setAttribute("aria-expanded", String(on));
  };
  $("#menu-btn").addEventListener("click", () => setNavOpen(!$("#app").classList.contains("nav-open")));
  $("#nav-scrim")?.addEventListener("click", () => setNavOpen(false));
  $("#view").addEventListener("click", () => setNavOpen(false));
  const app = $("#app");
  const setCollapsed = (on) => {
    app.classList.toggle("collapsed", on);
    $("#collapse-btn").setAttribute("aria-label", on ? "Expand sidebar" : "Collapse sidebar");
    PREF.set("collapsed", on);
  };
  setCollapsed(PREF.get("collapsed", false));
  $("#collapse-btn").addEventListener("click", () => setCollapsed(!app.classList.contains("collapsed")));
  $("#fs-btn").addEventListener("click", () => {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else document.documentElement.requestFullscreen?.().catch(() => {});
  });
  window.addEventListener("hashchange", route);
  route();
  refresh();
}
boot();
