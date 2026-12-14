// ProofPass console telemetry: bounded-memory traffic analytics for the admin console.
//
// Everything here is fixed-size so a flood of unique IPs, paths or hosts can never grow memory:
//   - a 24h ring of per-minute counters (time series),
//   - a 24h ring of 10-minute dimension buckets (countries, lanes, routes, status codes, bot
//     classes, signals) with a HyperLogLog sketch per bucket for unique IPs,
//   - Space-Saving top-K counters for paths, hosts, user agents, IPs and /24 prefixes,
//   - ring buffers for the access log, security events and the admin audit trail.

import { createHash } from "node:crypto";

const MINUTES = 1440;
const SLICE_SEC = 600;
const SLICES = 144;

export const OUTCOMES = ["passed", "settled", "observed", "challenged", "queued", "rate_limited", "blocked", "error"];
const SERIES_FIELDS = [...OUTCOMES, "total", "s2", "s3", "s4", "s5", "latSum", "latN", "latMax", "synthetic"];

export const RANGES = { "30m": 30, "1h": 60, "6h": 360, "24h": 1440 };

// ---------- HyperLogLog (p = 10, 1024 registers, ~3% standard error) ----------
const HLL_P = 10;
const HLL_M = 1 << HLL_P;
function hash32(s) {
  return createHash("sha1").update(s).digest().readUInt32BE(0);
}
function hllAdd(reg, h) {
  const idx = h >>> (32 - HLL_P);
  const rest = (h << HLL_P) >>> 0;
  const rank = rest === 0 ? 32 - HLL_P + 1 : Math.clz32(rest) + 1;
  if (rank > reg[idx]) reg[idx] = rank;
}
function hllCount(reg) {
  let sum = 0;
  let zeros = 0;
  for (let i = 0; i < HLL_M; i++) {
    sum += 2 ** -reg[i];
    if (reg[i] === 0) zeros++;
  }
  const alpha = 0.7213 / (1 + 1.079 / HLL_M);
  const est = (alpha * HLL_M * HLL_M) / sum;
  if (est <= 2.5 * HLL_M && zeros > 0) return Math.round(HLL_M * Math.log(HLL_M / zeros));
  return Math.round(est);
}

// ---------- Space-Saving top-K ----------
class TopK {
  constructor(capacity) {
    this.capacity = capacity;
    this.items = new Map();
  }
  add(key, n = 1, meta) {
    if (!key) return;
    const cur = this.items.get(key);
    if (cur) {
      cur.n += n;
      if (meta) cur.meta = meta;
      return;
    }
    if (this.items.size < this.capacity) {
      this.items.set(key, { n, err: 0, meta });
      return;
    }
    let minKey = null;
    let minVal = Infinity;
    for (const [k, v] of this.items) {
      if (v.n < minVal) {
        minVal = v.n;
        minKey = k;
      }
    }
    this.items.delete(minKey);
    this.items.set(key, { n: minVal + n, err: minVal, meta });
  }
  top(limit) {
    return [...this.items]
      .sort((a, b) => b[1].n - a[1].n)
      .slice(0, limit)
      .map(([key, v]) => ({ key, n: v.n, ...(v.err ? { approx: true } : {}), ...(v.meta ? { meta: v.meta } : {}) }));
  }
  clear() {
    this.items.clear();
  }
}

// ---------- helpers ----------
const PRIVATE_V4 = [
  [10, 0, 8],
  [127, 0, 8],
  [169, 254, 16],
  [172, 16, 12],
  [192, 168, 16],
  [100, 64, 10],
];
export function isPrivateAddress(ip) {
  const s = String(ip ?? "");
  if (s === "::1" || s === "" || s === "0.0.0.0") return true;
  if (/^(fc|fd|fe80)/i.test(s)) return true;
  const m = s.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  const v = (a << 8) | b;
  return PRIVATE_V4.some(([pa, pb, bits]) => {
    const want = (pa << 8) | pb;
    const shift = 16 - Math.min(16, bits);
    return v >> shift === want >> shift;
  });
}

export function redactIp(ip) {
  const s = String(ip ?? "");
  const m = s.match(/^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
  if (m) return `${m[1]}.${m[2]}.x.x`;
  if (s.includes(":")) return s.split(":").slice(0, 2).join(":") + ":…";
  return "redacted";
}

const SECURITY = {
  waf_block: ["WAF", "high"],
  access_rule_block: ["Access rule", "high"],
  replay_blocked: ["Replay", "high"],
  rate_limit_429: ["Rate limit", "medium"],
  proof_rejected: ["Invalid proof", "medium"],
  api_shield_reject: ["API Shield", "medium"],
  payload_too_large: ["Oversized body", "medium"],
  early_data_rejected: ["0-RTT guard", "medium"],
  malformed_request: ["Malformed request", "low"],
  bot_challenge: ["Bot challenge", "low"],
};

function classifyOutcome(ctx, status) {
  if (ctx.outcome) return ctx.outcome;
  // A fresh proof that was accepted counts as settled even when the gate answers itself (form widget tokens).
  if (ctx.settled && status > 0 && status < 400) return "settled";
  if (ctx.forwarded) return ctx.settled ? "settled" : ctx.observed ? "observed" : "passed";
  if (status === 402) return "challenged";
  if (status === 429) return "rate_limited";
  if (status === 503) return "queued";
  if (status === 403 || status === 413 || status === 425) return "blocked";
  if (status >= 200 && status < 400) return "passed";
  return "error";
}

function securityAction(ctx, status) {
  if (ctx.action && SECURITY[ctx.action]) return ctx.action;
  if (status === 429) return "rate_limit_429";
  if (status === 413) return "payload_too_large";
  if (status === 425) return "early_data_rejected";
  if (status === 400 && !ctx.forwarded && ctx.action !== "api_shield_reject") return "malformed_request";
  if (status === 402 && ctx.bot?.class === "automated") return "bot_challenge";
  return "";
}

function emptySlice(start) {
  return {
    start,
    hll: null,
    countries: new Map(),
    lanes: Object.create(null),
    routes: Object.create(null),
    status: Object.create(null),
    bots: Object.create(null),
    signals: Object.create(null),
    security: Object.create(null),
    rules: Object.create(null),
  };
}

function bump(obj, key, n = 1) {
  obj[key] = (obj[key] ?? 0) + n;
}

export function createTelemetry({ nowFn = () => Date.now(), logSize = 2000, securityLogSize = 1000, auditSize = 200, geoPointCap = 400, onLog } = {}) {
  const startedAt = nowFn();
  const series = Object.fromEntries(SERIES_FIELDS.map((f) => [f, new Float64Array(MINUTES)]));
  const minuteStamp = new Int32Array(MINUTES).fill(-1);
  const slices = new Array(SLICES).fill(null);
  const top = {
    paths: new TopK(256),
    hosts: new TopK(64),
    uas: new TopK(128),
    ips: new TopK(256),
    prefixes: new TopK(128),
  };
  const lifetime = Object.fromEntries([...OUTCOMES, "total"].map((k) => [k, 0]));
  const accessLog = [];
  const securityLog = [];
  const auditLog = [];
  const geoPoints = new Map();
  let nextId = 1;
  let nextAuditId = 1;

  function minuteSlot(min) {
    const i = ((min % MINUTES) + MINUTES) % MINUTES;
    if (minuteStamp[i] !== min) {
      for (const f of SERIES_FIELDS) series[f][i] = 0;
      minuteStamp[i] = min;
    }
    return i;
  }

  function sliceFor(sec) {
    const sliceIdx = Math.floor(sec / SLICE_SEC);
    const i = ((sliceIdx % SLICES) + SLICES) % SLICES;
    if (!slices[i] || slices[i].start !== sliceIdx * SLICE_SEC) slices[i] = emptySlice(sliceIdx * SLICE_SEC);
    return slices[i];
  }

  function pushRing(ring, rec, cap) {
    ring.push(rec);
    if (ring.length > cap) ring.splice(0, ring.length - cap);
  }

  function begin(info) {
    return {
      t0: performance.now(),
      ts: nowFn(),
      action: "",
      detail: "",
      outcome: "",
      lane: "",
      routeClass: "",
      forwarded: false,
      settled: false,
      observed: false,
      ...info,
    };
  }

  function tag(ctx, action, detail = "") {
    if (!ctx) return;
    ctx.action = String(action ?? "");
    ctx.detail = String(detail ?? "");
    if (action === "waf_block" || action === "access_rule_block" || action === "api_shield_reject") ctx.outcome = "blocked";
    else if (action === "rate_limit_429") ctx.outcome = "rate_limited";
    else if (action === "waiting_room") ctx.outcome = "queued";
    else if (action === "upstream_error") ctx.outcome = "error";
    else if (action === "observe_pass") ctx.observed = true;
    else if (String(action).startsWith("settled_")) {
      ctx.settled = true;
      ctx.lane = String(action).slice(8);
    }
  }

  function finish(ctx, statusCode) {
    if (!ctx || ctx.done) return;
    ctx.done = true;
    const status = Number(statusCode) || 0;
    const ms = Math.max(0, performance.now() - ctx.t0);
    const outcome = classifyOutcome(ctx, status);
    const ts = ctx.ts;
    const sec = Math.floor(ts / 1000);
    const min = Math.floor(sec / 60);

    const mi = minuteSlot(min);
    series.total[mi]++;
    if (ctx.synthetic) series.synthetic[mi]++;
    series[outcome][mi]++;
    const sc = status >= 500 ? "s5" : status >= 400 ? "s4" : status >= 300 ? "s3" : "s2";
    series[sc][mi]++;
    series.latSum[mi] += ms;
    series.latN[mi]++;
    if (ms > series.latMax[mi]) series.latMax[mi] = ms;
    lifetime.total++;
    lifetime[outcome]++;

    const sl = sliceFor(sec);
    if (!sl.hll) sl.hll = new Uint8Array(HLL_M);
    if (ctx.ip) hllAdd(sl.hll, hash32(ctx.ip));
    const cc = ctx.country || "ZZ";
    let c = sl.countries.get(cc);
    if (!c) {
      c = { n: 0, challenged: 0, mitigated: 0, settled: 0 };
      sl.countries.set(cc, c);
    }
    c.n++;
    if (outcome === "challenged") c.challenged++;
    if (outcome === "blocked" || outcome === "rate_limited") c.mitigated++;
    if (outcome === "settled") c.settled++;
    const lane = ctx.lane || (ctx.forwarded ? "session" : "");
    if (ctx.forwarded || ctx.settled) bump(sl.lanes, lane || "standard");
    if (ctx.routeClass) bump(sl.routes, ctx.routeClass);
    bump(sl.status, String(status || 0));
    if (ctx.bot) {
      bump(sl.bots, ctx.bot.class);
      for (const s of ctx.bot.signals ?? []) bump(sl.signals, s);
    }

    top.paths.add(ctx.path);
    top.hosts.add(ctx.host);
    if (ctx.ua) top.uas.add(ctx.ua.slice(0, 160));
    if (ctx.ip) top.ips.add(ctx.ip, 1, ctx.country || "ZZ");
    if (ctx.prefix) top.prefixes.add(ctx.prefix, 1, ctx.country || "ZZ");

    if (Number.isFinite(ctx.lat) && Number.isFinite(ctx.lon)) {
      const key = `${ctx.lat.toFixed(1)},${ctx.lon.toFixed(1)}`;
      const prev = geoPoints.get(key);
      geoPoints.delete(key);
      geoPoints.set(key, {
        lat: Number(ctx.lat.toFixed(1)),
        lon: Number(ctx.lon.toFixed(1)),
        n: (prev?.n ?? 0) + 1,
        country: cc,
        city: ctx.city || prev?.city || "",
        last: ts,
      });
      if (geoPoints.size > geoPointCap) geoPoints.delete(geoPoints.keys().next().value);
    }

    const rec = {
      id: nextId++,
      ts,
      ip: ctx.ip || "",
      country: cc,
      method: ctx.method || "GET",
      host: ctx.host || "",
      path: ctx.path || "/",
      query: ctx.query || "",
      status,
      outcome,
      action: ctx.action || "",
      detail: ctx.detail || "",
      lane: lane || "",
      route: ctx.routeClass || "",
      ua: (ctx.ua || "").slice(0, 200),
      ms: Math.round(ms * 10) / 10,
      bot: ctx.bot?.class || "",
      signals: ctx.bot?.signals ?? [],
      ja4: ctx.bot?.ja4 || "",
      synthetic: Boolean(ctx.synthetic),
    };
    pushRing(accessLog, rec, logSize);
    onLog?.("access", rec);

    const sec2 = securityAction(ctx, status);
    if (sec2) {
      const [category, severity] = SECURITY[sec2];
      bump(sl.security, category);
      const rule = sec2 === "waf_block" || sec2 === "access_rule_block" ? ctx.detail : "";
      if (rule) bump(sl.rules, rule);
      const event = { ...rec, category, severity, rule, kind: sec2 };
      pushRing(securityLog, event, securityLogSize);
      onLog?.("security", event);
    }
  }

  function audit({ action, detail = "", actor = "" }) {
    const event = { id: nextAuditId++, ts: nowFn(), action: String(action).slice(0, 60), detail: String(detail).slice(0, 300), actor: String(actor).slice(0, 64) };
    pushRing(auditLog, event, auditSize);
    onLog?.("audit", event);
  }

  function aggregate(rangeKey) {
    const minutes = RANGES[rangeKey] ?? RANGES["24h"];
    const nowMin = Math.floor(nowFn() / 60000);
    const points = minutes <= 60 ? minutes : minutes <= 360 ? 72 : 96;
    const per = Math.max(1, Math.round(minutes / points));
    const n = Math.ceil(minutes / per);
    const out = { bucketSec: per * 60, t: [], ...Object.fromEntries(SERIES_FIELDS.map((f) => [f, []])) };
    const totals = Object.fromEntries(SERIES_FIELDS.map((f) => [f, 0]));
    const firstMin = nowMin - n * per + 1;
    for (let b = 0; b < n; b++) {
      const startMin = firstMin + b * per;
      out.t.push(startMin * 60000);
      const acc = Object.fromEntries(SERIES_FIELDS.map((f) => [f, 0]));
      for (let m = startMin; m < startMin + per; m++) {
        const i = ((m % MINUTES) + MINUTES) % MINUTES;
        if (minuteStamp[i] !== m) continue;
        for (const f of SERIES_FIELDS) {
          if (f === "latMax") acc[f] = Math.max(acc[f], series[f][i]);
          else acc[f] += series[f][i];
        }
      }
      for (const f of SERIES_FIELDS) {
        out[f].push(f === "latSum" ? Math.round(acc[f]) : acc[f]);
        if (f === "latMax") totals[f] = Math.max(totals[f], acc[f]);
        else totals[f] += acc[f];
      }
    }
    out.latAvg = out.latSum.map((s, i) => (out.latN[i] ? Math.round((s / out.latN[i]) * 10) / 10 : 0));
    delete out.latSum;
    delete out.latN;
    delete out.synthetic;
    const { synthetic, ...reportedTotals } = totals;
    return { series: out, totals: reportedTotals, synthetic, minutes };
  }

  function dimensions(minutes) {
    const nowSec = Math.floor(nowFn() / 1000);
    const fromSec = nowSec - minutes * 60;
    const merged = new Uint8Array(HLL_M);
    const countries = new Map();
    const lanes = Object.create(null);
    const routes = Object.create(null);
    const status = Object.create(null);
    const bots = Object.create(null);
    const signals = Object.create(null);
    const security = Object.create(null);
    const rules = Object.create(null);
    let any = false;
    for (const sl of slices) {
      if (!sl || sl.start + SLICE_SEC <= fromSec || sl.start > nowSec) continue;
      if (sl.hll) {
        any = true;
        for (let i = 0; i < HLL_M; i++) if (sl.hll[i] > merged[i]) merged[i] = sl.hll[i];
      }
      for (const [cc, v] of sl.countries) {
        const c = countries.get(cc) ?? { n: 0, challenged: 0, mitigated: 0, settled: 0 };
        c.n += v.n;
        c.challenged += v.challenged;
        c.mitigated += v.mitigated;
        c.settled += v.settled;
        countries.set(cc, c);
      }
      for (const [dst, src] of [
        [lanes, sl.lanes],
        [routes, sl.routes],
        [status, sl.status],
        [bots, sl.bots],
        [signals, sl.signals],
        [security, sl.security],
        [rules, sl.rules],
      ]) {
        for (const k in src) bump(dst, k, src[k]);
      }
    }
    return {
      uniqueIps: any ? hllCount(merged) : 0,
      countries: [...countries]
        .map(([code, v]) => ({ code, ...v }))
        .sort((a, b) => b.n - a.n)
        .slice(0, 60),
      lanes,
      routes,
      statusCodes: Object.entries(status)
        .map(([code, n]) => ({ code: Number(code), n }))
        .sort((a, b) => b.n - a.n),
      bots,
      signals: Object.entries(signals)
        .map(([name, n]) => ({ name, n }))
        .sort((a, b) => b.n - a.n),
      security,
      rules,
    };
  }

  function latencyPercentiles(minutes) {
    const from = nowFn() - minutes * 60000;
    const v = [];
    for (let i = accessLog.length - 1; i >= 0 && accessLog[i].ts >= from; i--) v.push(accessLog[i].ms);
    if (!v.length) return { p50: 0, p95: 0, p99: 0, sample: 0 };
    v.sort((a, b) => a - b);
    const q = (p) => v[Math.min(v.length - 1, Math.floor(p * v.length))];
    return { p50: q(0.5), p95: q(0.95), p99: q(0.99), sample: v.length };
  }

  function snapshot({ range = "24h", includePrivate = false } = {}) {
    const rangeKey = RANGES[range] ? range : "24h";
    const { series: s, totals, synthetic, minutes } = aggregate(rangeKey);
    const dims = dimensions(minutes);
    const day = rangeKey === "24h" ? null : aggregate("24h");
    const dayDims = rangeKey === "24h" ? dims : dimensions(RANGES["24h"]);
    const activeSec = Math.max(1, Math.min(minutes * 60, (nowFn() - startedAt) / 1000));
    return {
      range: rangeKey,
      startedAt,
      series: s,
      totals: {
        ...totals,
        uniqueIps: dims.uniqueIps,
        avgQps: Math.round((totals.total / activeSec) * 100) / 100,
        latency: latencyPercentiles(minutes),
      },
      day: {
        total: (day?.totals ?? totals).total,
        challenged: (day?.totals ?? totals).challenged,
        blocked: (day?.totals ?? totals).blocked,
        rate_limited: (day?.totals ?? totals).rate_limited,
        settled: (day?.totals ?? totals).settled,
        uniqueIps: dayDims.uniqueIps,
        avgQps: Math.round(((day?.totals ?? totals).total / Math.max(1, Math.min(86400, (nowFn() - startedAt) / 1000))) * 100) / 100,
      },
      lifetime: { ...lifetime },
      countries: dims.countries,
      lanes: dims.lanes,
      routes: dims.routes,
      statusCodes: dims.statusCodes,
      bots: dims.bots,
      signals: dims.signals,
      security: dims.security,
      rules: dims.rules,
      synthetic,
      geoPoints: [...geoPoints.values()]
        .slice(-200)
        .map((p) => (includePrivate ? p : { lat: Math.round(p.lat), lon: Math.round(p.lon), n: p.n, country: p.country })),
      top: {
        paths: top.paths.top(15),
        hosts: top.hosts.top(10),
        uas: top.uas.top(12),
        ...(includePrivate ? { ips: top.ips.top(15), prefixes: top.prefixes.top(15) } : {}),
      },
      logCounts: { access: accessLog.length, security: securityLog.length, audit: auditLog.length },
      lastLogId: accessLog.length ? accessLog[accessLog.length - 1].id : 0,
      lastSecurityId: securityLog.length ? securityLog[securityLog.length - 1].id : 0,
    };
  }

  function logs({ type = "access", limit = 100, before = 0, after = 0, q = "", outcome = "", country = "", status = "", severity = "", synthetic = "", redact = false } = {}) {
    const ring = type === "security" ? securityLog : type === "audit" ? auditLog : accessLog;
    const lim = Math.max(1, Math.min(500, Number(limit) || 100));
    const needle = String(q ?? "").toLowerCase().slice(0, 200);
    const out = [];
    let scanned = 0;
    for (let i = ring.length - 1; i >= 0 && out.length < lim; i--) {
      const r = ring[i];
      scanned++;
      if (before && r.id >= before) continue;
      if (after && r.id <= after) break;
      if (type !== "audit") {
        if (outcome && r.outcome !== outcome) continue;
        if (country && r.country !== country) continue;
        if (status && String(r.status)[0] !== String(status)[0]) continue;
        if (severity && r.severity !== severity) continue;
        if (synthetic === "hide" && r.synthetic) continue;
        if (synthetic === "only" && !r.synthetic) continue;
      }
      if (needle) {
        const hay = (
          type === "audit"
            ? `${r.action} ${r.detail} ${r.actor}`
            : `${r.ip} ${r.country} ${r.method} ${r.host}${r.path}${r.query} ${r.status} ${r.outcome} ${r.action} ${r.detail} ${r.ua} ${r.rule ?? ""} ${r.category ?? ""}`
        ).toLowerCase();
        if (!hay.includes(needle)) continue;
      }
      out.push(redact && type !== "audit" ? { ...r, ip: redactIp(r.ip), ja4: "" } : r);
    }
    const oldest = out.length ? out[out.length - 1].id : 0;
    return { type, entries: out, hasMore: oldest > (ring[0]?.id ?? 0) && out.length === lim, scanned, total: ring.length };
  }

  function reset() {
    for (const f of SERIES_FIELDS) series[f].fill(0);
    minuteStamp.fill(-1);
    slices.fill(null);
    for (const t of Object.values(top)) t.clear();
    for (const k of Object.keys(lifetime)) lifetime[k] = 0;
    accessLog.length = 0;
    securityLog.length = 0;
    geoPoints.clear();
  }

  return { begin, tag, finish, audit, snapshot, logs, reset, startedAt };
}
