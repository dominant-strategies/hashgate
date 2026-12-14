// ---------- DOM helpers (all untrusted data goes through textContent, never innerHTML) ----------
const SVGNS = "http://www.w3.org/2000/svg";
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  setAttrs(el, attrs);
  add(el, kids);
  return el;
}
function s(tag, attrs, ...kids) {
  const el = document.createElementNS(SVGNS, tag);
  setAttrs(el, attrs);
  add(el, kids);
  return el;
}
function setAttrs(el, attrs) {
  if (!attrs) return;
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") el.setAttribute("class", v);
    else if (k === "text") el.textContent = v;
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else if (k === "ref" && typeof v === "function") v(el);
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, String(v));
  }
}
function add(el, ...kids) {
  for (const k of kids.flat(Infinity)) {
    if (k === null || k === undefined || k === false) continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
  return el;
}
function fill(el, ...kids) {
  el.replaceChildren();
  add(el, kids);
  return el;
}
const $ = (sel, root = document) => root.querySelector(sel);
const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

// ---------- icons (trusted constant markup) ----------
const ICONS = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>',
  grid: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
  activity: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  chart: '<path d="M3 3v18h18"/><path d="M18 17V9M13 17V5M8 17v-3"/>',
  logs: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h6"/>',
  cpu: '<rect x="5" y="5" width="14" height="14" rx="2"/><rect x="9" y="9" width="6" height="6" rx="1"/><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  shieldCheck: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
  shieldX: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m14.5 9.5-5 5M9.5 9.5l5 5"/>',
  gauge: '<path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/>',
  bot: '<rect x="4" y="8" width="16" height="12" rx="2"/><path d="M12 8V4M8 4h8M2 14h2M20 14h2M9 13v2M15 13v2"/>',
  ban: '<circle cx="12" cy="12" r="9"/><path d="m5.7 5.7 12.6 12.6"/>',
  hourglass: '<path d="M5 22h14M5 2h14M17 22v-4.2a2 2 0 0 0-.6-1.4L12 12l-4.4 4.4a2 2 0 0 0-.6 1.4V22M7 2v4.2a2 2 0 0 0 .6 1.4L12 12l4.4-4.4a2 2 0 0 0 .6-1.4V2"/>',
  route: '<circle cx="6" cy="19" r="3"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/><circle cx="18" cy="5" r="3"/>',
  plug: '<path d="M12 22v-5M9 8V2M15 8V2M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8z"/>',
  wallet: '<path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/>',
  server: '<rect x="3" y="3" width="18" height="8" rx="2"/><rect x="3" y="13" width="18" height="8" rx="2"/><path d="M7 7h.01M7 17h.01"/>',
  tunnel: '<path d="m16 3 4 4-4 4M20 7H4M8 21l-4-4 4-4M4 17h16"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  code: '<path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/>',
  settings: '<path d="M21 4h-7M10 4H3M21 12h-9M8 12H3M21 20h-5M12 20H3M14 2v4M8 10v4M16 18v4"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  chevR: '<path d="m9 18 6-6-6-6"/>',
  chevD: '<path d="m6 9 6 6 6-6"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  external: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M6.3 17.7l-1.4 1.4M19.1 4.9l-1.4 1.4"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  map: '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14"/>',
  stack: '<rect x="3" y="4" width="18" height="7" rx="1.5"/><rect x="3" y="13" width="18" height="7" rx="1.5"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 8v4M12 16h.01"/>',
  zap: '<path d="M13 2 3 14h9l-1 8 10-12h-9z"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  unlock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.9-1"/>',
  filter: '<path d="M22 3H2l8 9.5V19l4 2v-8.5z"/>',
  pause: '<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>',
  play: '<path d="m6 3 14 9-14 9z"/>',
  pin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="3"/>',
  key: '<circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6M15.5 7.5l3 3L22 7l-3-3"/>',
  sparkles: '<path d="m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 16v5M16.5 18.5h5"/>',
  rocket: '<path d="M4.5 16.5c-1.5 1.3-2 5-2 5s3.7-.5 5-2c.7-.8.7-2.1-.1-2.9a2.2 2.2 0 0 0-2.9-.1zM12 15l-3-3a22 22 0 0 1 2-4A12.9 12.9 0 0 1 22 2c0 2.7-.8 7.5-6 11a22.4 22.4 0 0 1-4 2z"/><path d="M9 12H4s.6-3 2-4c1.6-1.1 5 0 5 0M12 15v5s3-.6 4-2c1.1-1.6 0-5 0-5"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l4 2"/>',
  layers: '<path d="m12 2 10 5-10 5L2 7z"/><path d="m2 17 10 5 10-5M2 12l10 5 10-5"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  hash: '<path d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  terminal: '<path d="m4 17 6-6-6-6M12 19h8"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  signout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  flag: '<path d="M4 22V4a1 1 0 0 1 1-1h12l-2 4 2 4H5"/>',
  megaphone: '<path d="m3 11 15-6v14L3 13zM11.6 16.8a3 3 0 1 1-5.8-1.6"/>',
};
function icon(name, cls = "i") {
  const el = document.createElementNS(SVGNS, "svg");
  el.setAttribute("class", cls);
  el.setAttribute("viewBox", "0 0 24 24");
  el.setAttribute("aria-hidden", "true");
  el.innerHTML = ICONS[name] ?? ICONS.info;
  return el;
}

// ---------- formatting ----------
const NF = new Intl.NumberFormat("en-US");
const fmtInt = (n) => NF.format(Math.round(Number(n) || 0));
function fmtCompact(n) {
  const v = Number(n) || 0;
  if (Math.abs(v) < 10000) return fmtInt(v);
  return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(v);
}
function fmtPct(a, b, digits = 2) {
  if (!b) return "0%";
  return `${((100 * a) / b).toFixed(digits)}%`;
}
function fmtHashes(n) {
  let v = Number(n) || 0;
  const units = ["H", "kH", "MH", "GH", "TH", "PH"];
  let i = 0;
  while (v >= 1000 && i < units.length - 1) {
    v /= 1000;
    i++;
  }
  return `${i ? v.toFixed(v < 10 ? 2 : v < 100 ? 1 : 0) : fmtInt(v)} ${units[i]}`;
}
function fmtQuai(wei) {
  try {
    const b = BigInt(wei);
    const unit = 10n ** 18n;
    const frac = (b % unit).toString().padStart(18, "0").replace(/0+$/, "");
    return `${b / unit}${frac ? `.${frac}` : ""} QUAI`;
  } catch {
    return `${wei} wei`;
  }
}
function fmtBytes(n) {
  let v = Number(n) || 0;
  const units = ["B", "KB", "MB", "GB"];
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(i ? 1 : 0)} ${units[i]}`;
}
function fmtDur(sec) {
  const v = Math.max(0, Math.floor(Number(sec) || 0));
  const d = Math.floor(v / 86400);
  const hh = Math.floor((v % 86400) / 3600);
  const m = Math.floor((v % 3600) / 60);
  const ss = v % 60;
  if (d) return `${d}d ${hh}h`;
  if (hh) return `${hh}h ${m}m`;
  if (m) return `${m}m ${ss}s`;
  return `${ss}s`;
}
const pad2 = (n) => String(n).padStart(2, "0");
function fmtClock(ts, withSec = true) {
  const d = new Date(ts);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}${withSec ? `:${pad2(d.getSeconds())}` : ""}`;
}
function fmtDateTime(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${fmtClock(ts)}`;
}
function relTime(ts) {
  const sec = Math.round((Date.now() - ts) / 1000);
  if (sec < 5) return "just now";
  if (sec < 60) return `${sec}s ago`;
  if (sec < 3600) return `${Math.floor(sec / 60)}m ago`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}h ago`;
  return `${Math.floor(sec / 86400)}d ago`;
}
let regionNames = null;
try {
  regionNames = new Intl.DisplayNames(["en"], { type: "region" });
} catch {}
const SPECIAL_REGIONS = { LAN: "Local network", ZZ: "Unknown", T1: "Tor network", XK: "Kosovo", EU: "Europe" };
function countryName(code) {
  if (SPECIAL_REGIONS[code]) return SPECIAL_REGIONS[code];
  try {
    return regionNames?.of(code) ?? code;
  } catch {
    return code;
  }
}
const OUTCOME_LABEL = {
  passed: "Passed",
  settled: "Proof settled",
  observed: "Observed",
  challenged: "Challenged",
  queued: "Queued",
  rate_limited: "Rate limited",
  blocked: "Blocked",
  error: "Error",
};
const OUTCOME_TONE = { passed: "", settled: "ok", observed: "info", challenged: "warn", queued: "warn", rate_limited: "bad", blocked: "bad", error: "bad" };
const LANE_LABEL = {
  standard: "Standard proof",
  express: "Express",
  session: "Session",
  trusted: "Trusted session",
  bypass: "Bypass",
  crawler: "Verified crawler",
  allowlisted: "Allowlisted",
  observe: "Observe pass",
  adaptive: "Adaptive pass",
};
const BOT_LABEL = { likely_human: "Likely human", suspicious: "Suspicious", automated: "Automated", verified_crawler: "Verified crawler" };

// ---------- persistent prefs ----------
const PREF = {
  get(k, d) {
    try {
      const v = localStorage.getItem(`pp_${k}`);
      return v === null ? d : JSON.parse(v);
    } catch {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(`pp_${k}`, JSON.stringify(v));
    } catch {}
  },
};

// ---------- store & API ----------
const S = {
  token: "",
  data: null,
  status: "connecting", // connecting | live | error | auth | forbidden
  error: "",
  range: PREF.get("range", "1h"),
  refreshMs: PREF.get("refreshMs", 3000),
  lastOk: 0,
  page: null,
  route: { id: "", params: new URLSearchParams() },
  alerts: [],
  pollTimer: 0,
};
function loadToken() {
  try {
    S.token = sessionStorage.getItem("x402_admin_token") || localStorage.getItem("x402_admin_token") || "";
  } catch {
    S.token = "";
  }
}
function saveToken(tok, remember) {
  S.token = tok;
  try {
    sessionStorage.setItem("x402_admin_token", tok);
    if (remember) localStorage.setItem("x402_admin_token", tok);
    else localStorage.removeItem("x402_admin_token");
  } catch {}
}
function clearToken() {
  S.token = "";
  try {
    sessionStorage.removeItem("x402_admin_token");
    localStorage.removeItem("x402_admin_token");
  } catch {}
}
async function api(pathname, { method = "GET", body } = {}) {
  const headers = { accept: "application/json" };
  if (S.token) headers.authorization = `Bearer ${S.token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  let res;
  try {
    res = await fetch(pathname, { method, headers, cache: "no-store", body: body === undefined ? undefined : JSON.stringify(body) });
  } catch (err) {
    return { ok: false, status: 0, json: { error: "network_error" } };
  }
  let json = null;
  try {
    json = await res.json();
  } catch {}
  return { ok: res.ok, status: res.status, json: json ?? {} };
}

const C = () => S.data?.console ?? null;
const T = () => S.data?.console?.telemetry ?? null;
const authed = () => Boolean(S.data?.console?.auth?.authenticated || (S.data && !S.data.console && S.data.recentEvents));

async function refresh() {
  clearTimeout(S.pollTimer);
  const r = await api(`/__proofpass/stats?view=console&range=${encodeURIComponent(S.range)}`);
  if (r.ok) {
    S.data = r.json;
    S.status = "live";
    S.error = "";
    S.lastOk = Date.now();
    if (S.data.console?.auth && !S.data.console.auth.authenticated && S.token) {
      // public node but the stored token was rejected
      S.tokenRejected = true;
    } else S.tokenRejected = false;
  } else if (r.status === 401) {
    S.status = "auth";
    S.data = null;
    S.error = S.token ? "That admin token was rejected." : "";
  } else if (r.status === 403) {
    S.status = "forbidden";
    S.data = null;
    S.error = r.json.error || "forbidden";
  } else {
    S.status = "error";
    S.error = r.json.error || `HTTP ${r.status || "offline"}`;
  }
  renderChrome();
  // Pages that need node data are swapped for a sign-in card while the node refuses us, and remounted after.
  if (S.gated !== needsGate(S.route.id)) {
    S.page = null;
    route();
  }
  try {
    S.page?.update?.();
  } catch (err) {
    console.error(err);
  }
  checkAlerts();
  if (S.refreshMs > 0 && !document.hidden) S.pollTimer = setTimeout(refresh, S.refreshMs);
}
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) refresh();
  else clearTimeout(S.pollTimer);
});

const ERROR_TEXT = {
  admin_unauthorized: "The admin token was rejected.",
  admin_loopback_only: "Changes are only accepted from the machine running the node.",
  cross_origin_admin_rejected: "Cross-origin admin request rejected.",
  invalid_bypass_prefix: "Bypass paths must start with / (or =/ for an exact match).",
  root_or_traversal_bypass_forbidden: "You can't bypass the whole site (/) or use ../ in a bypass path.",
  bypass_not_found: "That bypass rule no longer exists.",
  invalid_access_rule_target: "Use an IPv4/IPv6 address, an IPv4 CIDR from /8 to /32, or a two-letter country code.",
  access_rule_exists: "An identical rule already exists.",
  access_rule_not_found: "That rule no longer exists.",
  too_many_access_rules: "The node holds at most 500 access rules.",
  invalid_max_req_per_min: "Use a whole number between 4 and 1,000,000.",
  fleet_managed_policy: "This setting is managed by the signed fleet policy.",
  invalid_location: "Latitude must be within ±90 and longitude within ±180.",
  json_content_type_required: "The node expects JSON.",
  network_error: "Couldn't reach the node.",
};
async function admin(cmd, okText) {
  if (!requireAdmin()) return null;
  const r = await api("/__proofpass/admin", { method: "POST", body: cmd });
  if (!r.ok) {
    toast(ERROR_TEXT[r.json.error] ?? `Request failed (${r.json.error || r.status})`, true);
    return null;
  }
  if (okText) toast(okText);
  refresh();
  return r.json;
}
function requireAdmin() {
  if (authed()) return true;
  openSignIn("Sign in with the admin token to change settings on this node.");
  return false;
}

// ---------- router ----------
const NAV = [
  { id: "home", label: "Home", icon: "home" },
  { id: "overview", label: "Overview", icon: "grid" },
  { id: "analytics", label: "Analytics", icon: "chart" },
  {
    id: "logs",
    label: "Logs",
    icon: "logs",
    children: [
      { id: "logs/access", label: "Access logs" },
      { id: "logs/attacks", label: "Attack logs" },
      { id: "logs/audit", label: "Audit trail" },
    ],
  },
  { section: "Protect" },
  { id: "security/gate", label: "Proof-of-work gate", icon: "cpu" },
  { id: "security/waf", label: "WAF", icon: "shield" },
  { id: "security/rate-limits", label: "Rate limiting", icon: "gauge" },
  { id: "security/bots", label: "Bot management", icon: "bot" },
  { id: "security/access-rules", label: "IP access rules", icon: "ban" },
  { section: "Traffic" },
  { id: "traffic/waiting-room", label: "Waiting Room", icon: "hourglass" },
  { id: "traffic/routes", label: "Routes & bypass", icon: "route" },
  { id: "traffic/apis", label: "Paid APIs", icon: "plug" },
  { section: "Earn" },
  { id: "earn/payouts", label: "Payouts", icon: "wallet", pill: "New" },
  { section: "Network" },
  { id: "network/nodes", label: "Nodes", icon: "server" },
  { id: "network/tunnels", label: "Tunnels", icon: "tunnel", pill: "Roadmap", road: true },
  { id: "network/dns", label: "DNS & Anycast", icon: "globe", pill: "Roadmap", road: true },
  { section: "Manage" },
  { id: "manage/integrations", label: "Integrations", icon: "code" },
  { id: "manage/settings", label: "Settings", icon: "settings" },
];
const NAV_FLAT = NAV.flatMap((n) => (n.children ? n.children.map((c) => ({ ...c, parent: n })) : n.section ? [] : [n]));
const PAGES = {};
function navTo(id, params) {
  const q = params ? `?${new URLSearchParams(params).toString()}` : "";
  const next = `#/${id}${q}`;
  if (location.hash === next) route();
  else location.hash = next;
}
function parseHash() {
  const raw = location.hash.replace(/^#\/?/, "");
  const [path, query = ""] = raw.split("?");
  return { id: path || "home", params: new URLSearchParams(query) };
}
const needsGate = (id) => (S.status === "auth" || S.status === "forbidden") && !PAGES[id]?.open;
function route() {
  const { id, params } = parseHash();
  const pageId = PAGES[id] ? id : "home";
  const gated = needsGate(pageId);
  const same = S.route.id === pageId && S.page && S.gated === gated;
  S.route = { id: pageId, params };
  $("#app").classList.remove("nav-open");
  if (same && S.page.onParams) {
    S.page.onParams(params);
  } else {
    try {
      S.page?.unmount?.();
    } catch {}
    const view = $("#view");
    view.replaceChildren();
    view.className = `view${PAGES[pageId].narrow ? " narrow" : ""}`;
    S.gated = gated;
    S.page = (gated ? GATE_PAGE : PAGES[pageId]).mount(view, params, pageId) ?? {};
    try {
      S.page.update?.();
    } catch (err) {
      console.error(err);
    }
    view.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
  rememberRecent(pageId);
  renderNav();
  renderCrumbs();
}
function rememberRecent(id) {
  if (id === "home") return;
  const list = PREF.get("recents", []).filter((r) => r !== id);
  list.unshift(id);
  PREF.set("recents", list.slice(0, 6));
}
function navEntry(id) {
  return NAV_FLAT.find((n) => n.id === id);
}

// ---------- shell ----------
function renderNav() {
  const nav = $("#nav");
  const open = PREF.get("navOpen", { logs: true });
  const cur = S.route.id;
  const items = [];
  for (const n of NAV) {
    if (n.section) {
      items.push(h("div", { class: "nav-sec", text: n.section }));
      continue;
    }
    if (n.children) {
      const isOpen = open[n.id] ?? cur.startsWith(`${n.id}/`);
      items.push(
        h(
          "button",
          {
            class: `nav-item${cur.startsWith(`${n.id}/`) && !isOpen ? " active" : ""}`,
            type: "button",
            "aria-expanded": String(Boolean(isOpen)),
            title: n.label,
            onclick: () => {
              open[n.id] = !isOpen;
              PREF.set("navOpen", open);
              if ($("#app").classList.contains("collapsed")) navTo(n.children[0].id);
              else renderNav();
            },
          },
          icon(n.icon),
          h("span", { class: "lbl", text: n.label }),
          icon("chevR", "i chev"),
        ),
      );
      if (isOpen) {
        items.push(
          h(
            "div",
            { class: "nav-sub" },
            n.children.map((c) =>
              h("a", { class: `nav-item${cur === c.id ? " active" : ""}`, href: `#/${c.id}`, "aria-current": cur === c.id ? "page" : null }, h("span", { class: "lbl", text: c.label })),
            ),
          ),
        );
      }
      continue;
    }
    items.push(
      h(
        "a",
        { class: `nav-item${cur === n.id ? " active" : ""}`, href: `#/${n.id}`, title: n.label, "aria-current": cur === n.id ? "page" : null },
        icon(n.icon),
        h("span", { class: "lbl", text: n.label }),
        n.pill ? h("span", { class: `pill${n.road ? " road" : ""}`, text: n.pill }) : null,
      ),
    );
  }
  fill(nav, items);
}
function renderCrumbs() {
  const e = navEntry(S.route.id);
  const parts = ["ProofPass"];
  if (e?.parent) parts.push(e.parent.label);
  else {
    const idx = NAV.indexOf(NAV.find((n) => n.id === S.route.id));
    for (let i = idx; i >= 0; i--) {
      if (NAV[i].section) {
        parts.push(NAV[i].section);
        break;
      }
    }
  }
  const crumbs = $("#crumbs");
  fill(
    crumbs,
    parts.map((p) => [h("span", { text: p }), h("span", { class: "sep", text: "/" })]),
    h("b", { text: e?.label ?? "Home" }),
  );
  document.title = `${e?.label ?? "Home"} · ProofPass Console`;
}
function renderChrome() {
  const c = C();
  const live = $("#live");
  const tone = S.status === "live" ? "ok pulse" : S.status === "error" ? "bad" : "warn";
  const label =
    S.status === "live"
      ? S.refreshMs > 0
        ? `Live · ${S.refreshMs / 1000}s`
        : "Paused"
      : S.status === "auth"
        ? "Sign-in required"
        : S.status === "forbidden"
          ? "Loopback only"
          : S.status === "error"
            ? "Offline"
            : "Connecting";
  fill(live, h("span", { class: `dot ${tone}` }), h("span", { text: label }));
  const mode = c?.gate?.enforcement ?? S.data?.enforcement;
  const pill = $("#mode-pill");
  pill.hidden = !mode;
  if (mode) {
    pill.textContent = mode === "observe" ? "Observe mode" : "Enforcing";
    pill.className = `pill mode-pill hide-sm ${mode === "observe" ? "warn" : "ok"}`;
  }
  const av = $("#avatar");
  av.textContent = authed() ? "A" : "?";
  av.className = `avatar${authed() ? " on" : ""}`;
  av.title = authed() ? "Signed in as admin" : "Read-only — sign in";
  const node = c?.node;
  $("#acct-sub").textContent = node
    ? `${node.ownerId} · ${node.listen}`
    : S.data
      ? S.data.ownerId ?? location.host
      : S.status === "auth" || S.status === "forbidden"
        ? `${location.host} · read-only`
        : S.status === "error"
          ? `${location.host} · offline`
          : "Connecting…";
  const foot = $("#side-foot");
  if (c) {
    fill(
      foot,
      h("div", {}, "Version ", h("b", { text: c.version }), " · ", h("span", { text: c.runtime })),
      h("div", {}, "Up ", h("b", { text: fmtDur(c.node.uptimeSec) }), c.demoTraffic ? " · demo traffic" : ""),
    );
  } else if (S.data) {
    fill(foot, h("div", {}, "Runtime without console telemetry"));
  }
}

// theme
function applyTheme(t) {
  const sys = window.matchMedia?.("(prefers-color-scheme: dark)").matches;
  const actual = t === "system" ? (sys ? "dark" : "light") : t;
  document.documentElement.dataset.theme = actual;
  fill($("#theme-btn"), icon(actual === "dark" ? "sun" : "moon"));
  $("#theme-btn").setAttribute("aria-label", actual === "dark" ? "Switch to light mode" : "Switch to dark mode");
  window.dispatchEvent(new Event("pp-theme"));
}
function setTheme(t) {
  PREF.set("theme", t);
  applyTheme(t);
}
const themeNow = () => document.documentElement.dataset.theme;

// toasts
function toast(text, err = false) {
  const el = h("div", { class: `toast${err ? " err" : ""}` }, icon(err ? "alert" : "check"), h("span", { text }));
  $("#toasts").append(el);
  setTimeout(() => el.remove(), err ? 6000 : 3200);
}
async function copyText(text, label = "Copied") {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      toast(label);
      return;
    }
  } catch {}
  try {
    const ta = h("textarea", { value: text, style: { position: "fixed", opacity: "0", pointerEvents: "none" } });
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    if (ok) {
      toast(label);
      return;
    }
  } catch {}
  toast("Copy failed — select and copy manually", true);
}
function copyBtn(getText, label) {
  return h("button", { class: "icon-btn", type: "button", title: "Copy", "aria-label": "Copy", onclick: () => copyText(typeof getText === "function" ? getText() : getText, label) }, icon("copy"));
}
function download(name, text, type = "application/json") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h("a", { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// overlays
let overlayStack = [];
function closeOverlay() {
  const top = overlayStack.pop();
  top?.forEach((el) => el.remove());
  top?.onClose?.();
}
function openOverlay(panel, { onClose } = {}) {
  const scrim = h("div", { class: "scrim", onclick: closeOverlay });
  const entry = [scrim, panel];
  entry.onClose = onClose;
  overlayStack.push(entry);
  document.body.append(scrim, panel);
  return entry;
}
function openModal({ title, desc, body, actions = [], onSubmit, submitText = "Save", danger = false }) {
  const form = h("form", {
    class: "modal",
    role: "dialog",
    "aria-modal": "true",
    onsubmit: async (e) => {
      e.preventDefault();
      if (onSubmit) {
        const keep = await onSubmit();
        if (keep !== false) closeOverlay();
      }
    },
  });
  add(
    form,
    h("div", { class: "modal-head" }, h("h3", { text: title }), desc ? h("p", {}, desc) : null),
    h("div", { class: "modal-body" }, body),
    h(
      "div",
      { class: "modal-foot" },
      actions,
      h("button", { class: "btn", type: "button", onclick: closeOverlay, text: "Cancel" }),
      onSubmit ? h("button", { class: `btn ${danger ? "danger" : "primary"}`, type: "submit", text: submitText }) : null,
    ),
  );
  openOverlay(form);
  setTimeout(() => form.querySelector("input, select, textarea, button[type=submit]")?.focus(), 30);
  return form;
}
function openDrawer(title, bodyKids, headExtra) {
  const panel = h(
    "aside",
    { class: "drawer", role: "dialog", "aria-modal": "true", "aria-label": title },
    h("div", { class: "drawer-head" }, headExtra, h("h3", { text: title }), h("button", { class: "icon-btn", type: "button", "aria-label": "Close", onclick: closeOverlay }, icon("x"))),
    h("div", { class: "drawer-body" }, bodyKids),
  );
  openOverlay(panel);
  panel.querySelector(".drawer-head .icon-btn")?.focus();
}
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (overlayStack.length) {
      e.preventDefault();
      closeOverlay();
      return;
    }
    if ($("#app")?.classList.contains("nav-open")) {
      e.preventDefault();
      $("#app").classList.remove("nav-open");
      $("#menu-btn")?.setAttribute("aria-expanded", "false");
      return;
    }
  }
  if ((e.key === "k" || e.key === "K") && (e.metaKey || e.ctrlKey)) {
    e.preventDefault();
    openPalette();
  }
  if (e.key === "/" && !overlayStack.length && !/input|textarea|select/i.test(document.activeElement?.tagName ?? "")) {
    e.preventDefault();
    openPalette();
  }
});

function openSignIn(reason) {
  const input = h("input", { class: "input mono", type: "password", autocomplete: "off", spellcheck: "false", placeholder: "Paste the admin bearer token", value: S.token || "" });
  const remember = h("input", { type: "checkbox" });
  openModal({
    title: "Sign in to this node",
    desc: reason || "The admin bearer token is printed in the terminal when the node starts (or set it with --admin-token / PROOFPASS_ADMIN_TOKEN).",
    body: [
      h("label", { class: "field" }, h("span", { text: "Admin token" }), input),
      h("label", { class: "row small muted" }, remember, "Remember on this device (stored in localStorage)"),
    ],
    submitText: "Sign in",
    onSubmit: async () => {
      const tok = input.value.trim();
      if (!tok) return false;
      saveToken(tok, remember.checked);
      const r = await api("/__proofpass/stats?view=console&range=30m");
      // Public-stats nodes answer 200 to anyone, so check that the token actually authenticated.
      const accepted = r.ok && (r.json.console ? r.json.console.auth?.authenticated : Boolean(r.json.recentEvents));
      if (!accepted) {
        clearToken();
        toast("That token was rejected", true);
        return false;
      }
      toast("Signed in");
      refresh();
    },
  });
}
function signOut() {
  clearToken();
  toast("Signed out");
  refresh();
}
