package dashboard

const DashboardHTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Counterflare Local Admin Dashboard</title>
  <style>
    :root { --bg: #090d16; --panel: #111827; --line: #1f2937; --ink: #f8fafc; --muted: #94a3b8; --blue: #3b82f6; --green: #10b981; --amber: #f59e0b; --rose: #f43f5e; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--ink); padding: 28px; }
    .wrap { max-width: 1020px; margin: 0 auto; }
    .top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 22px; }
    .brand { display: flex; align-items: center; gap: 10px; font-size: 20px; font-weight: 750; }
    .badge { padding: 3px 10px; border-radius: 999px; font-size: 12px; font-weight: 700; text-transform: uppercase; }
    .badge.enforce { background: rgba(16,185,129,0.16); color: #34d399; border: 1px solid rgba(16,185,129,0.4); }
    .badge.observe { background: rgba(245,158,11,0.16); color: #fbbf24; border: 1px solid rgba(245,158,11,0.4); }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin-bottom: 20px; }
    .stat { padding: 16px; border-radius: 12px; background: var(--panel); border: 1px solid var(--line); }
    .stat .k { font-size: 12px; color: var(--muted); margin-bottom: 6px; }
    .stat .v { font-size: 24px; font-weight: 750; font-variant-numeric: tabular-nums; }
    .card { padding: 18px 20px; border-radius: 12px; background: var(--panel); border: 1px solid var(--line); margin-bottom: 16px; }
    button { cursor: pointer; padding: 8px 14px; border-radius: 8px; border: 1px solid var(--blue); background: var(--blue); color: #fff; font: 600 13px inherit; }
    button.sec { background: transparent; border-color: var(--line); color: var(--ink); }
    input { padding: 8px 12px; border-radius: 8px; border: 1px solid var(--line); background: var(--bg); color: var(--ink); font: 13px ui-monospace, monospace; width: 260px; }
    table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
    th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--line); }
    th { color: var(--muted); font-weight: 600; }
    code { font-family: ui-monospace, Menlo, monospace; color: #93c5fd; }
    .auth-msg { font-size: 12.5px; color: var(--amber); margin-top: 8px; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="top">
      <div class="brand">Counterflare Local Control <span id="mode-pill" class="badge enforce">ENFORCE</span></div>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
        <input id="admin-token" type="password" placeholder="Admin token (terminal log)" style="width:220px;" />
        <button id="toggle-mode">Switch to Observe Mode</button>
        <button class="sec" id="refresh-btn">Refresh</button>
      </div>
    </div>
    <div id="auth-status" class="auth-msg" hidden></div>

    <div class="grid" id="stats-grid"></div>

    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;">
        <div>
          <div style="font-weight:650;margin-bottom:4px;">Payout Wallet (<span id="wallet-kind">configured</span>)</div>
          <code id="wallet-addr">0x00...</code>
        </div>
        <form id="bypass-form" style="display:flex;gap:8px;align-items:center;">
          <input id="bypass-input" placeholder="/webhooks/stripe" />
          <button type="submit" class="sec">+ Add Bypass Path</button>
        </form>
      </div>
      <div id="bypasses" style="margin-top:10px;font-size:12px;color:var(--muted);"></div>
    </div>

    <div class="card">
      <div style="font-weight:650;margin-bottom:10px;">Recent Gate Decisions</div>
      <table>
        <thead><tr><th>Time</th><th>Method &amp; Path</th><th>Action</th><th>Detail</th></tr></thead>
        <tbody id="events-body"></tbody>
      </table>
    </div>
  </div>
  <script>
    let currentEnforcement = "enforce";
    const tokenInput = document.getElementById("admin-token");
    const authStatus = document.getElementById("auth-status");
    tokenInput.value = sessionStorage.getItem("x402_admin_token") || "";
    tokenInput.addEventListener("input", () => {
      sessionStorage.setItem("x402_admin_token", tokenInput.value.trim());
    });

    function authHeaders(extra) {
      const h = Object.assign({}, extra || {});
      const tok = tokenInput.value.trim();
      if (tok) h["authorization"] = "Bearer " + tok;
      return h;
    }

    function setAuthError(msg) {
      if (!msg) {
        authStatus.hidden = true;
        authStatus.textContent = "";
      } else {
        authStatus.hidden = false;
        authStatus.textContent = msg;
      }
    }

    async function refresh() {
      const res = await fetch("/__counterflare/stats", {
        cache: "no-store",
        headers: authHeaders({ accept: "application/json" }),
      });
      if (res.status === 401 || res.status === 403) {
        setAuthError("Enter the Admin Bearer Token printed at server startup to view telemetry or update policy.");
        return;
      }
      setAuthError("");
      const s = await res.json();
      currentEnforcement = s.enforcement === "observe" ? "observe" : "enforce";
      const pill = document.getElementById("mode-pill");
      pill.textContent = currentEnforcement.toUpperCase();
      pill.className = "badge " + currentEnforcement;
      document.getElementById("toggle-mode").textContent =
        currentEnforcement === "observe" ? "Enable Enforce Mode" : "Switch to Observe Mode";
      document.getElementById("wallet-addr").textContent = s.payTo || "";
      document.getElementById("wallet-kind").textContent = s.autoGeneratedWallet ? "auto-generated local wallet" : "configured payTo";
      document.getElementById("bypasses").textContent = "Bypass prefixes: " + ((s.bypassPrefixes || []).join(", ") || "(none)");

      const items = [
        ["Session Passes", s.cookiePasses ?? 0],
        ["402 Challenged", s.challengesIssued ?? 0],
        ["Proofs Settled", s.proofsSettled ?? 0],
        ["Forms Verified", s.formsVerified || 0],
        ["WAF Blocked", s.wafBlocked || 0],
        ["Waiting Room", s.waitingRoomQueued || 0],
        ["Observe Logged", s.observeWouldChallenge || 0],
        ["Difficulty Tier", "Tier " + Math.max(0, Number(s.currentTier || 0))],
      ];
      const grid = document.getElementById("stats-grid");
      grid.replaceChildren();
      for (const [k, v] of items) {
        const box = document.createElement("div");
        box.className = "stat";
        const kEl = document.createElement("div");
        kEl.className = "k";
        kEl.textContent = String(k);
        const vEl = document.createElement("div");
        vEl.className = "v";
        vEl.textContent = String(v);
        box.append(kEl, vEl);
        grid.appendChild(box);
      }

      const evs = Array.isArray(s.recentEvents) ? s.recentEvents : [];
      const tbody = document.getElementById("events-body");
      tbody.replaceChildren();
      if (!evs.length) {
        const tr = document.createElement("tr");
        const td = document.createElement("td");
        td.colSpan = 4;
        td.style.color = "#64748b";
        td.textContent = "No traffic recorded yet.";
        tr.appendChild(td);
        tbody.appendChild(tr);
        return;
      }
      for (const e of evs) {
        const tr = document.createElement("tr");
        const tdTime = document.createElement("td");
        tdTime.textContent = String(e.time || "");
        const tdPath = document.createElement("td");
        const code = document.createElement("code");
        code.textContent = String(e.method || "") + " " + String(e.path || "");
        tdPath.appendChild(code);
        const tdAct = document.createElement("td");
        tdAct.textContent = String(e.action || "");
        const tdDet = document.createElement("td");
        tdDet.textContent = String(e.detail || "");
        tr.append(tdTime, tdPath, tdAct, tdDet);
        tbody.appendChild(tr);
      }
    }

    document.getElementById("toggle-mode").onclick = async () => {
      const next = currentEnforcement === "observe" ? "enforce" : "observe";
      const res = await fetch("/__counterflare/admin", {
        method: "POST",
        headers: authHeaders({ "content-type": "application/json" }),
        body: JSON.stringify({ enforcement: next }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setAuthError("Admin update rejected (" + res.status + "): " + (err.error || "check admin token"));
        return;
      }
      refresh();
    };
    document.getElementById("bypass-form").onsubmit = async (ev) => {
      ev.preventDefault();
      const val = document.getElementById("bypass-input").value.trim();
      if (!val) return;
      const res = await fetch("/__counterflare/admin", {
        method: "POST",
        headers: authHeaders({ "content-type": "application/json" }),
        body: JSON.stringify({ addBypass: val }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setAuthError("Bypass update rejected (" + res.status + "): " + (err.error || "invalid prefix or token"));
        return;
      }
      document.getElementById("bypass-input").value = "";
      refresh();
    };
    document.getElementById("refresh-btn").onclick = refresh;
    refresh();
    setInterval(refresh, 3000);
  </script>
</body>
</html>`
