// ---------- Logs: access, attacks (security events), audit trail ----------
const SEVERITY_TONE = { high: "bad", medium: "warn", low: "" };

function logsPage(type) {
  const isSec = type === "security";
  const isAudit = type === "audit";
  return {
    mount(root, params) {
      const f = {
        q: params.get("q") ?? "",
        outcome: params.get("outcome") ?? "",
        status: params.get("status") ?? "",
        country: params.get("country") ?? "",
        severity: params.get("severity") ?? "",
        synthetic: params.get("synthetic") ?? PREF.get("synthFilter", ""),
      };
      const st = { rows: [], live: true, loading: false, hasMore: false, redacted: false, locked: false, error: "" };
      const title = isAudit ? "Audit trail" : isSec ? "Attack logs" : "Access logs";
      const desc = isAudit
        ? "Every policy change made through the admin API on this node."
        : isSec
          ? "Requests the gate blocked, rate limited or flagged: WAF matches, access rules, replayed or invalid proofs, and automated clients that were challenged."
          : "Every request the gate decided on, newest first. Click a row for details and one-click access rules.";
      const searchIn = h("input", { class: "input grow", type: "search", placeholder: isAudit ? "Filter changes…" : "Search IP, path, user agent, rule, country…", value: f.q, "aria-label": "Search logs", style: { minWidth: "0" } });
      const sel = (label, key, opts) => {
        const el = h(
          "select",
          { class: "input", "aria-label": label },
          opts.map(([v, l]) => h("option", { value: v, text: l, selected: f[key] === v ? true : null })),
        );
        el.addEventListener("change", () => {
          f[key] = el.value;
          if (key === "synthetic") PREF.set("synthFilter", el.value);
          reload();
        });
        return el;
      };
      const countrySel = h("select", { class: "input", "aria-label": "Country" }, h("option", { value: "", text: "All countries" }));
      countrySel.addEventListener("change", () => {
        f.country = countrySel.value;
        reload();
      });
      const liveBtn = h("button", { class: "btn sm", type: "button", onclick: () => setLive(!st.live) });
      const count = h("span", { class: "small muted" });
      const notice = h("div");
      const tbody = h("tbody");
      const tableWrap = h("div", { class: "tbl-wrap" });
      const moreBtn = h("button", { class: "btn sm", type: "button", text: "Load older entries", onclick: () => load("older") });
      const synthSel = sel("Synthetic traffic", "synthetic", [
        ["", "All traffic"],
        ["hide", "Hide synthetic"],
        ["only", "Only synthetic"],
      ]);
      const toolbar = h(
        "div",
        { class: "row", style: { padding: "12px 16px", borderBottom: "1px solid var(--line)" } },
        h("div", { class: "row grow", style: { minWidth: "240px", flexWrap: "nowrap" } }, icon("search"), searchIn),
        isAudit
          ? null
          : [
              isSec
                ? sel("Severity", "severity", [
                    ["", "Any severity"],
                    ["high", "High"],
                    ["medium", "Medium"],
                    ["low", "Low"],
                  ])
                : [
                    sel("Outcome", "outcome", [["", "Any outcome"], ...Object.entries(OUTCOME_LABEL)]),
                    sel("Status", "status", [
                      ["", "Any status"],
                      ["2", "2xx"],
                      ["3", "3xx"],
                      ["4", "4xx"],
                      ["5", "5xx"],
                    ]),
                  ],
              countrySel,
              synthSel,
            ],
        liveBtn,
        h("button", { class: "btn sm ghost", type: "button", onclick: () => exportRows("csv") }, icon("download"), "CSV"),
        h("button", { class: "btn sm ghost", type: "button", onclick: () => exportRows("json") }, icon("download"), "JSON"),
      );
      const COLS = isAudit
        ? ["Time", "Change", "Detail", "From"]
        : isSec
          ? ["Time", "Severity", "Event", "Detail", "Client", "Request", "Status"]
          : ["Time", "Country", "Client", "Request", "Status", "Outcome", "Lane", "Time (ms)"];
      tableWrap.append(h("table", { class: "tbl" }, h("thead", {}, h("tr", {}, COLS.map((c, i) => h("th", { class: c === "Time (ms)" ? "r" : "", text: c })))), tbody));
      add(
        root,
        pageHead({ ic: isAudit ? "history" : isSec ? "shieldX" : "logs", title, desc }),
        notice,
        h("section", { class: "card" }, toolbar, tableWrap, h("div", { class: "card-foot" }, count, moreBtn)),
      );
      let debounce = 0;
      searchIn.addEventListener("input", () => {
        clearTimeout(debounce);
        debounce = setTimeout(() => {
          f.q = searchIn.value.trim();
          reload();
        }, 280);
      });
      function setLive(on) {
        st.live = on;
        fill(liveBtn, icon(on ? "pause" : "play"), on ? "Live" : "Paused");
        liveBtn.title = on ? "Pause live tail" : "Resume live tail";
      }
      setLive(true);
      function query(extra) {
        const q = new URLSearchParams({ type, limit: "100" });
        for (const [k, v] of Object.entries(f)) if (v) q.set(k, v);
        for (const [k, v] of Object.entries(extra ?? {})) q.set(k, String(v));
        return `/__counterflare/logs?${q}`;
      }
      async function load(mode) {
        if (st.loading) return;
        st.loading = true;
        const extra = mode === "newer" && st.rows.length ? { after: st.rows[0].id } : mode === "older" && st.rows.length ? { before: st.rows[st.rows.length - 1].id } : {};
        const r = await api(query(extra));
        st.loading = false;
        if (r.status === 401 || r.status === 403) {
          st.locked = true;
          renderNotice();
          tbody.replaceChildren();
          fill(tbody, h("tr", {}, h("td", { colspan: COLS.length }, lockedNote(isAudit ? "The audit trail is only visible to the admin." : "Request logs on this node are only visible to the admin."))));
          moreBtn.hidden = true;
          return;
        }
        if (!r.ok) return;
        st.locked = false;
        st.redacted = r.json.redacted;
        const entries = r.json.entries ?? [];
        if (mode === "newer") {
          if (!entries.length) return;
          st.rows = [...entries, ...st.rows].slice(0, 500);
          const frag = entries.map((e) => rowEl(e, true));
          if (tbody.firstChild?.dataset?.empty) tbody.replaceChildren();
          tbody.prepend(...frag);
          while (tbody.children.length > 500) tbody.lastChild.remove();
        } else if (mode === "older") {
          st.rows = [...st.rows, ...entries];
          tbody.append(...entries.map((e) => rowEl(e, false)));
          st.hasMore = r.json.hasMore;
        } else {
          st.rows = entries;
          st.hasMore = r.json.hasMore;
          fill(tbody, entries.length ? entries.map((e) => rowEl(e, false)) : h("tr", { "data-empty": "1" }, h("td", { colspan: COLS.length }, h("div", { class: "empty" }, h("b", { text: "Nothing matches" }), "Requests appear here as soon as the gate decides on them."))));
        }
        moreBtn.hidden = !st.hasMore;
        count.textContent = `${fmtInt(st.rows.length)} shown · ${fmtInt(r.json.total)} in the node's ring buffer`;
        renderNotice();
      }
      function reload() {
        st.rows = [];
        const q = new URLSearchParams();
        for (const [k, v] of Object.entries(f)) if (v && k !== "synthetic") q.set(k, v);
        history.replaceState(null, "", `#/${S.route.id}${q.size ? `?${q}` : ""}`);
        load("reset");
      }
      function renderNotice() {
        fill(
          notice,
          st.redacted ? banner({ ic: "eye", title: "Public view: client IPs are redacted", text: "This node publishes its logs read-only with IPs truncated to /16. Sign in with the admin token for full detail.", actions: [["Sign in", () => openSignIn()]] }) : null,
        );
      }
      function rowEl(e, fresh) {
        const tr = h("tr", { class: `click${fresh ? " fresh" : ""}`, onclick: () => (isAudit ? null : openEntry(e)) });
        if (isAudit) {
          add(tr, h("td", { class: "nowrap num", title: fmtDateTime(e.ts), text: fmtDateTime(e.ts) }), h("td", {}, h("span", { class: "pill", text: e.action.replace(/_/g, " ") })), h("td", { text: e.detail }), h("td", { class: "mono", text: e.actor }));
          return tr;
        }
        const req = h("td", { class: "trunc mono", title: `${e.method} ${e.path}${e.query}` }, h("span", { class: "muted", text: `${e.method} ` }), `${e.path}${e.query}`);
        const client = h("td", { class: "nowrap mono" }, e.ip || "—", e.synthetic ? h("span", { class: "pill syn", style: { marginLeft: "6px" }, text: "synthetic" }) : null);
        if (isSec) {
          add(
            tr,
            h("td", { class: "nowrap num", title: fmtDateTime(e.ts), text: fmtClock(e.ts) }),
            h("td", {}, h("span", { class: `pill ${SEVERITY_TONE[e.severity]}`, text: e.severity })),
            h("td", { class: "nowrap b", text: e.category }),
            h("td", { class: "trunc", title: e.rule || e.detail, text: e.rule || e.detail }),
            client,
            req,
            h("td", {}, statusPill(e.status)),
          );
        } else {
          add(
            tr,
            h("td", { class: "nowrap num", title: fmtDateTime(e.ts), text: fmtClock(e.ts) }),
            h("td", {}, countryCell(e.country)),
            client,
            req,
            h("td", {}, statusPill(e.status)),
            h("td", {}, outcomePill(e.outcome)),
            h("td", { class: "nowrap muted", text: LANE_LABEL[e.lane] ?? (e.lane || "—") }),
            h("td", { class: "r num", text: e.ms.toFixed(1) }),
          );
        }
        return tr;
      }
      function exportRows(fmt) {
        if (!st.rows.length) return toast("Nothing to export", true);
        const stamp = new Date().toISOString().replace(/[:.]/g, "-");
        if (fmt === "json") return download(`counterflare-${type}-${stamp}.json`, JSON.stringify(st.rows, null, 2));
        const cols = isAudit ? ["id", "ts", "action", "detail", "actor"] : ["id", "ts", "ip", "country", "method", "host", "path", "query", "status", "outcome", "action", "detail", "lane", "route", "ms", "bot", "ua", "synthetic", ...(isSec ? ["category", "severity", "rule"] : [])];
        const cell = (v) => {
          let x = Array.isArray(v) ? v.join(" ") : String(v ?? "");
          if (/^[=+\-@\t\r]/.test(x)) x = `'${x}`; // keep spreadsheets from evaluating log data
          return /[",\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x;
        };
        const lines = [cols.join(","), ...st.rows.map((r) => cols.map((c) => cell(c === "ts" ? new Date(r.ts).toISOString() : r[c])).join(","))];
        download(`counterflare-${type}-${stamp}.csv`, lines.join("\n"), "text/csv");
      }
      reload();
      return {
        update() {
          const t = T();
          if (t) {
            const have = new Set([...countrySel.options].map((o) => o.value));
            for (const c of t.countries) {
              if (!have.has(c.code)) countrySel.append(h("option", { value: c.code, text: countryName(c.code) }));
            }
            countrySel.value = f.country;
            synthSel.hidden = !(t.synthetic || C()?.demoTraffic);
          }
          if (st.locked && authed()) {
            st.locked = false;
            load("reset");
          } else if (st.live && !st.locked) load(st.rows.length ? "newer" : "reset");
        },
        onParams(p) {
          f.q = p.get("q") ?? "";
          f.country = p.get("country") ?? "";
          searchIn.value = f.q;
          load("reset");
        },
      };
    },
  };
}
PAGES["logs/access"] = logsPage("access");
PAGES["logs/attacks"] = logsPage("security");
PAGES["logs/audit"] = logsPage("audit");

function ipv4Prefix24(ip) {
  const m = String(ip).match(/^(\d+)\.(\d+)\.(\d+)\.\d+$/);
  return m ? `${m[1]}.${m[2]}.${m[3]}.0/24` : "";
}
function openEntry(e) {
  const redacted = /x\.x$|…$|^redacted$/.test(e.ip);
  const kv = (pairs) =>
    h(
      "div",
      { class: "kv" },
      pairs.filter(([, v]) => v !== undefined && v !== null && v !== "").map(([k, v]) => [h("div", { class: "k", text: k }), h("div", { class: "v" }, v)]),
    );
  const block = (target, action, label) =>
    h(
      "button",
      {
        class: `btn sm${action === "block" ? " danger" : ""}`,
        type: "button",
        disabled: redacted || !target ? true : null,
        onclick: async () => {
          const ok = await admin({ addAccessRule: { target, action, note: `from request #${e.id}` } }, `${action === "block" ? "Blocked" : "Allowlisted"} ${target}`);
          if (ok) closeOverlay();
        },
      },
      icon(action === "block" ? "ban" : "check"),
      label,
    );
  const pfx = ipv4Prefix24(e.ip);
  openDrawer(
    `${e.method} ${e.path}`,
    [
      h("div", { class: "row" }, statusPill(e.status), outcomePill(e.outcome), e.category ? h("span", { class: `pill ${SEVERITY_TONE[e.severity]}`, text: `${e.category} · ${e.severity}` }) : null, e.synthetic ? h("span", { class: "pill syn", text: "synthetic" }) : null),
      h("h4", { text: "Decision" }),
      kv([
        ["Time", fmtDateTime(e.ts)],
        ["Gate action", h("code", { text: e.action || "—" })],
        ["Detail", e.detail],
        ["Rule", e.rule],
        ["Lane", LANE_LABEL[e.lane] ?? e.lane],
        ["Route class", e.route],
        ["Time at gate", `${e.ms.toFixed(1)} ms`],
      ]),
      h("h4", { text: "Request" }),
      kv([
        ["Host", h("code", { text: e.host })],
        ["Path", h("code", { text: e.path })],
        ["Query", e.query ? h("code", { text: e.query }) : ""],
        ["User agent", e.ua || h("span", { class: "muted", text: "(none sent)" })],
      ]),
      h("h4", { text: "Client" }),
      kv([
        ["IP", h("span", { class: "copy-line" }, h("code", { text: e.ip }), redacted ? null : copyBtn(e.ip, "IP copied"))],
        ["Country", countryCell(e.country)],
        ["Bot assessment", BOT_LABEL[e.bot] ?? e.bot],
        ["Signals", e.signals?.length ? h("span", { class: "row" }, e.signals.map((x) => h("span", { class: "pill", text: x }))) : "none"],
        ["JA4", e.ja4 ? h("code", { text: e.ja4 }) : ""],
      ]),
      h("h4", { text: "Actions" }),
      h(
        "div",
        { class: "row" },
        h("button", { class: "btn sm", type: "button", disabled: redacted ? true : null, onclick: () => (closeOverlay(), navTo("logs/access", { q: e.ip })) }, icon("filter"), "Requests from this IP"),
        block(e.ip, "block", "Block IP"),
        pfx ? block(pfx, "block", `Block ${pfx}`) : null,
        /^[A-Z]{2}$/.test(e.country) ? block(e.country, "block", `Block ${countryName(e.country)}`) : null,
        block(e.ip, "allow", "Allowlist IP"),
      ),
      redacted ? h("p", { class: "small muted", text: "Actions need the full IP — sign in with the admin token." }) : null,
      h("h4", { text: "Raw" }),
      h("pre", { class: "code", text: JSON.stringify(e, null, 2) }),
    ],
  );
}
