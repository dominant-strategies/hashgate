import { counterflareFetch } from "/__counterflare/fetch.mjs";

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const fmt = (n) => Number(n).toLocaleString("en-US");

// Run `start` while `el` is on screen and `stop` when it leaves, so ambient animation costs nothing off-screen.
function whileVisible(el, start, stop) {
  if (!el) return;
  if (!("IntersectionObserver" in window)) {
    start();
    return;
  }
  new IntersectionObserver((entries) => {
    for (const e of entries) (e.isIntersecting ? start : stop)();
  }, { rootMargin: "80px" }).observe(el);
}

function onceVisible(el, fn, threshold = 0.35) {
  if (!el) return;
  if (!("IntersectionObserver" in window)) {
    fn();
    return;
  }
  const io = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) {
      io.disconnect();
      fn();
    }
  }, { threshold });
  io.observe(el);
}

// ============================================================================
// Navigation: mega menus (hover with grace period, click, Escape) and mobile sheet
// ============================================================================
const dropdowns = $$("[data-dropdown]");

function closeAllDropdowns(except = null) {
  for (const dd of dropdowns) {
    if (dd === except) continue;
    dd.classList.remove("open");
    $(".nav-trigger", dd)?.setAttribute("aria-expanded", "false");
  }
}

for (const dd of dropdowns) {
  let closeTimer = null;
  let openedAt = 0;
  const trigger = $(".nav-trigger", dd);
  const open = () => {
    clearTimeout(closeTimer);
    closeAllDropdowns(dd);
    if (!dd.classList.contains("open")) openedAt = performance.now();
    dd.classList.add("open");
    trigger?.setAttribute("aria-expanded", "true");
  };
  const close = () => {
    dd.classList.remove("open");
    trigger?.setAttribute("aria-expanded", "false");
  };
  dd.addEventListener("mouseenter", open);
  dd.addEventListener("mouseleave", () => {
    clearTimeout(closeTimer);
    closeTimer = setTimeout(close, 140);
  });
  trigger?.addEventListener("click", (ev) => {
    ev.stopPropagation();
    // A click right after hover-open should keep the menu open, not toggle it shut.
    if (dd.classList.contains("open") && performance.now() - openedAt > 350) close();
    else open();
  });
  for (const link of $$("a", dd)) link.addEventListener("click", () => closeAllDropdowns());
}

document.addEventListener("click", (ev) => {
  if (!ev.target.closest?.("[data-dropdown]")) closeAllDropdowns();
});
document.addEventListener("keydown", (ev) => {
  if (ev.key !== "Escape") return;
  const openDd = dropdowns.find((d) => d.classList.contains("open"));
  closeAllDropdowns();
  if (openDd) $(".nav-trigger", openDd)?.focus();
  setMobileNav(false);
});

const menuBtn = $("#menu-btn");
const mobileNav = $("#mobile-nav");
function setMobileNav(open) {
  if (!menuBtn || !mobileNav) return;
  menuBtn.setAttribute("aria-expanded", String(open));
  menuBtn.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  mobileNav.hidden = !open;
}
menuBtn?.addEventListener("click", () => setMobileNav(menuBtn.getAttribute("aria-expanded") !== "true"));
for (const link of $$("a", mobileNav ?? document.createElement("div"))) {
  link.addEventListener("click", () => setMobileNav(false));
}

// Deep links into playground tabs and architecture views
for (const link of $$("[data-jump-tab]")) {
  link.addEventListener("click", () => {
    $(`.tabbar [data-tab="${link.getAttribute("data-jump-tab")}"]`)?.click();
  });
}
for (const link of $$("[data-jump-viz]")) {
  link.addEventListener("click", () => {
    $$("#viz-tabs [data-viz-base]")[Number(link.getAttribute("data-jump-viz") || 0)]?.click();
  });
}

// Copy buttons
async function copyText(btn, text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    return;
  }
  const label = $("span", btn) ?? btn;
  const prev = label.textContent;
  btn.classList.add("copied");
  label.textContent = "Copied";
  setTimeout(() => {
    btn.classList.remove("copied");
    label.textContent = prev;
  }, 1400);
}
for (const btn of $$("[data-copy]")) {
  btn.addEventListener("click", () => copyText(btn, btn.getAttribute("data-copy") || ""));
}

// Segmented controls and tab groups share one pattern: mark the clicked one active.
function activate(btn, selector) {
  for (const b of $$(selector, btn.parentElement)) {
    const on = b === btn;
    b.classList.toggle("active", on);
    if (b.hasAttribute("aria-pressed")) b.setAttribute("aria-pressed", String(on));
    if (b.hasAttribute("aria-selected")) b.setAttribute("aria-selected", String(on));
  }
}

// ============================================================================
// Hero: dotted globe with edge locations and request arcs
// ============================================================================
// Dotted Earth for the hero: Fibonacci-sphere dots kept where there's land, slowly turning,
// with edge locations and request arcs. Land mask: Natural Earth 1:50m (public domain),
// precomputed offline into one bit per dot.
const LAND_N = 16000;
const LAND_BITS = "AAAAAAAAABAAQkJIAAhLIQMkJIWEhIAEEBJCAkDAAZk6IQNgYAAMhJAjMjJADsTYgRk5MkNi7sjMGplpMfEtZv3Mpr3WNvf6Sttf+ztff+Xt//2Vt7/+9t732tv5/ztvf+ft/P+dt/v2Vv7+ylv5eztv9++tvN21s/L3Vsbu31t5Oysn5e+snJ2Xk3J3VmbOzUm5OSMr5+ak7JyR03JzRn7OzUmZOSMv5+aE7Jy70zNzQn7OzInZOTG3Z+bE/Jyb03NzRm7Pzen5OTU35+bk3J6b03NzSm7Ozcm5OTW35+bU3Jybk3Nzak7Ozek5OTWn5+b0nJyb03Nzam7Pyak5OTW35+bUnJybU3Nyam7Ozam5OTWn4+bUnJybUXNyakbGzak5OTGj5ubUnIybUXNyakbNzeg5OTOj5uTEjIqRkXN6akbFyYgZNSOj5+TEjIqREXNqTk7FyYkZNScmZtSEnIqTE3NqRkzMyYk5FSMmZtSEmIiRE3NqRkzOiQk5FSMmZtSUmJyTE3NqRk7MqAk5ESOmZtSEjJ6RUzJiRkzNiAkZPSOmZuSEmJoREzJqRkzN6AkZNSOmZNSEmJoREzJqRkzJ6Ak5NSOmZNSEmJLRUzJqTkzJqAk5JaemZNSEmJJRU3JqTkzJqSkxJaem5NSUmJJTUnJqSk3JKSkxJaem5JSUmJJTUGJKSknJKSkxJaek9NSUkpJTUGJKSknJKSklJaekxFSckpJTUGpKSknJKCglJaekxBSUkpJTUEoKSkmJKCklBaek1BSckgJTUEoKSkmpKCklBaeklBSckgJTUkoKSkmpKCklBaamlBSUkkJTUkoKSEmpoSElBaaklBSQmkJBUkoKTEmhKSA1BYaElFSQkkJBQEoqDAkpISA1hYaklBSQkkJBQGoqDAmpKSAlhYaA1BQQklJBQGoKCgGpKSAkhYaA1BQQglJBQEoKCwGpISAEhYKA1BQUglJCQGgKCQGpKSAUhYCA0BQWglpCQCgKCQGpKSAEpYCAUBQWAlJCQCgKSQEhICAEpYCAUBQSAlJQQAgKCQEhICQEpICAUBQSAkJAQQgKCQUhISQEpISCUBQSAkJCQQhoCQUhoCwEhISCUFASCkJCQShICQUhqCwEpISCUFASCkJAUQgICQUhoCwUpISCEFASCkJAUQgICQUhoCQUhICCEFASCkJAUSgoSQUBoCQUlYCCEFASigJAQSgoQAUBoCQVFYCCAFAQCgJAQSgqQAUBoCAVFICCUFQACgJAQSgqAAUBqAAVBICCQFQACgJAQagqAAWBqAAVBICiUFQACgJRASgoAAWBqAAVBKACUFQACgJRASoqAEWgqAAVBKICUFAACgJRESooAAWgqAAVFKICUFAACoBRASooBAWgoAgVFKIiVFCECkhRESooBgWkoAgUEIICUFQMCkhBESooBgXkqAgUEIICUFQMCkhBESogBkWkoAgUEIICUFAMCkhBESogBkWkoAgUEIICUECMCkhBESogBAWgoAgVkIIiUECICkhBESggRAWgoBAUkIICUEAMCkBBASggBAWggBAUkKICUEAICkBBASggBAWggBAUgIICUEAICkBBASggBQWggBAUgIIiUEAICkABASgCBQWggBAUgYICUAQKCkABISgKBUWgiBAUgIICUAQKCkARISgABUWgiBQUgCICUBQKCkARISgCBUWgKBQUgCIDUAQKikBRCSgCRUSgKBQUgCICcASKiEBRCCgCRQSgKBQQgaICUASKiEBRKCgCRQSgCBQRgaIQUASKiEBRKCICRUSgCBQRgaIQVASKiEARKCICRQGoCBQRgaJQRASKiFARKCICRQGoCBQRoSJQRASKglARKCICRaGoCBQBoSJQRASKglARKAICReCICBQBoSJQBASKgBARKAJCRaAICBQBoSJQBASKgBERKAJCRaAICBQBISJQBASKQBERKAJCRaAICBQBIyJQBASKQBEQKAJCRKAICBQBIyBQBISKQBEQKAJGQKAICBQBIiBQBISIQBEQKAJGQKAICBABIiBQAISAQAEQIABEQKAACBGBIiAQAIiAQAEQIAAEQIAACAGAAiAAAAiAAAEQAAAEQIAAEAAAAiAAAAiAAAEQAAAEQIAAEAAAAiAAAAiEAAEgAAAEQgAAEAAAAgAAAAgEAAAgAAAEAAAAEAAAAEAAAAgAAAAgAAAEAAAAEAgAAEAAAACAAAAgEAAAgAAAEAAAAEAgAACAAAAgAAAAgEAAAAAAAEAAAAAAgQAgAAAAgAAAAAAAAEAAAAAAgQAAAAAAgAAAAAAAAEAAAAAAAQAAAAAAgAAAAAACAAAAAAAAAQAAAAAAgAAAAAACAAAAAAAAAQAAAAQAAAAAAAACAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAACAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAACAAAAAAAIASkRICCghISUgpISUgJASUlJCSkZJCSk9paWntLSWntPSWlpKS+9pKT0/p6f1/JSf3/N7fl7P7/v5Pb//9/X8vN6f//N7fn/v7/v9//////8=";

const CITIES = [
  [39.0, -77.5], [34.05, -118.24], [43.65, -79.38], [-23.55, -46.63], [-33.45, -70.67],
  [51.5, -0.12], [50.11, 8.68], [59.33, 18.07], [6.52, 3.38], [-26.2, 28.05], [-1.29, 36.82],
  [25.2, 55.27], [19.07, 72.88], [1.35, 103.82], [22.3, 114.2], [35.68, 139.69], [37.57, 126.98],
  [-33.87, 151.21], [64.15, -21.94], [19.43, -99.13],
];

function decodeLand() {
  const bin = atob(LAND_BITS);
  const GA = Math.PI * (3 - Math.sqrt(5));
  const X = [], Y = [], Z = [];
  for (let i = 0; i < LAND_N; i++) {
    if (!((bin.charCodeAt(i >> 3) >> (i & 7)) & 1)) continue;
    const y = 1 - ((i + 0.5) * 2) / LAND_N;
    const r = Math.sqrt(1 - y * y);
    const th = i * GA;
    const lat = Math.asin(y);
    const lon = Math.atan2(Math.sin(th) * r, Math.cos(th) * r);
    X.push(Math.cos(lat) * Math.sin(lon));
    Y.push(Math.sin(lat));
    Z.push(Math.cos(lat) * Math.cos(lon));
  }
  return { X: Float32Array.from(X), Y: Float32Array.from(Y), Z: Float32Array.from(Z) };
}

const toVec = (lat, lon) => {
  const p = (lat * Math.PI) / 180, l = (lon * Math.PI) / 180;
  return [Math.cos(p) * Math.sin(l), Math.sin(p), Math.cos(p) * Math.cos(l)];
};

function mountGlobe(canvas, { reduceMotion = false } = {}) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const land = decodeLand();
  const nodes = CITIES.map(([a, b]) => toVec(a, b));
  const TILT = 0.36;
  const cT = Math.cos(TILT), sT = Math.sin(TILT);
  let lon0 = -1.15; // start over the Atlantic so the Americas and Europe both show
  let W = 0, H = 0, R = 0, cx = 0, cy = 0, dot = 1.8;
  let running = false, raf = 0, last = 0;
  const arcs = [];
  const rings = [];
  let spawnAt = 0;
  const haloCanvas = document.createElement("canvas");
  const haloCtx = haloCanvas.getContext("2d");

  // rotate a world vector into view space for the current spin
  let cL = 1, sL = 0;
  const view = (X, Y, Z, out) => {
    const x = X * cL - Z * sL;
    const z1 = Z * cL + X * sL;
    out[0] = x;
    out[1] = Y * cT - z1 * sT;
    out[2] = Y * sT + z1 * cT;
    return out;
  };

  function bakeHalo(dpr) {
    if (!haloCtx || !W || !H || !R) return;
    haloCanvas.width = Math.round(W * dpr);
    haloCanvas.height = Math.round(H * dpr);
    haloCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    haloCtx.clearRect(0, 0, W, H);

    // Multi-stop orbital horizon glow: warm sunset-rose -> pink-magenta -> violet -> emerald -> sapphire blue
    haloCtx.save();
    if (typeof haloCtx.createConicGradient === "function") {
      const cg = haloCtx.createConicGradient(Math.PI * 0.86, cx, cy);
      cg.addColorStop(0.0, "rgba(242, 122, 86, 0.78)");
      cg.addColorStop(0.11, "rgba(255, 74, 162, 0.96)");
      cg.addColorStop(0.24, "rgba(202, 108, 255, 0.92)");
      cg.addColorStop(0.38, "rgba(62, 231, 155, 0.88)");
      cg.addColorStop(0.54, "rgba(48, 130, 255, 0.86)");
      cg.addColorStop(0.7, "rgba(24, 68, 120, 0.18)");
      cg.addColorStop(0.86, "rgba(12, 42, 32, 0.14)");
      cg.addColorStop(1.0, "rgba(242, 122, 86, 0.78)");
      haloCtx.fillStyle = cg;
    } else {
      haloCtx.fillStyle = "rgba(236, 82, 160, 0.65)";
    }
    haloCtx.beginPath();
    haloCtx.arc(cx, cy, R * 1.18, 0, Math.PI * 2);
    haloCtx.fill();

    // Mask radially so the bloom peaks right along the planet's atmospheric rim and fades cleanly to 0 inside the canvas
    haloCtx.globalCompositeOperation = "destination-in";
    const mask = haloCtx.createRadialGradient(cx, cy, R * 0.82, cx, cy, R * 1.18);
    mask.addColorStop(0.0, "rgba(0,0,0,0)");
    mask.addColorStop(0.4, "rgba(0,0,0,0.42)");
    mask.addColorStop(0.5, "rgba(0,0,0,0.98)");
    mask.addColorStop(0.62, "rgba(0,0,0,0.46)");
    mask.addColorStop(0.84, "rgba(0,0,0,0.12)");
    mask.addColorStop(1.0, "rgba(0,0,0,0)");
    haloCtx.fillStyle = mask;
    haloCtx.beginPath();
    haloCtx.arc(cx, cy, R * 1.18, 0, Math.PI * 2);
    haloCtx.fill();
    haloCtx.restore();
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = rect.width;
    H = rect.height;
    if (!W || !H) return;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (W / H > 1.25) {
      // wide, short box (phones): the globe rises from the bottom edge like a horizon
      R = Math.min(W * 0.62, H * 1.05);
      cx = W / 2;
      cy = H * 0.14 + R;
    } else {
      R = Math.min(W, H) * 0.415; // keeps the entire 1.18x aurora atmosphere cleanly inside the canvas
      cx = W / 2;
      cy = H / 2;
    }
    dot = Math.max(1.3, Math.min(2.4, R / 170));
    bakeHalo(dpr);
  }

  function spawnArc(now) {
    const v = [0, 0, 0];
    const visible = [];
    for (let i = 0; i < nodes.length; i++) if (view(...nodes[i], v)[2] > 0.15) visible.push(i);
    if (visible.length < 2) return;
    const a = visible[(Math.random() * visible.length) | 0];
    let b = a;
    for (let k = 0; k < 8 && b === a; k++) {
      const pool = Math.random() < 0.75 ? visible : nodes.map((_, i) => i);
      b = pool[(Math.random() * pool.length) | 0];
    }
    if (b === a) return;
    const A = nodes[a], B = nodes[b];
    const ang = Math.acos(Math.max(-1, Math.min(1, A[0] * B[0] + A[1] * B[1] + A[2] * B[2])));
    if (ang < 0.12) return;
    const r = Math.random();
    arcs.push({
      A, B, ang,
      t: 0,
      dur: 1300 + ang * 900,
      born: now,
      color: r < 0.56 ? "62,231,155" : r < 0.8 ? "244,92,165" : "122,162,255",
    });
  }

  // point along the great circle from A to B, lifted off the surface in the middle
  function arcPoint(arc, s, out) {
    const { A, B, ang } = arc;
    const so = Math.sin(ang);
    const k0 = Math.sin((1 - s) * ang) / so, k1 = Math.sin(s * ang) / so;
    const lift = 1 + 0.32 * (ang / Math.PI) * Math.sin(Math.PI * s) + 0.015;
    return view((A[0] * k0 + B[0] * k1) * lift, (A[1] * k0 + B[1] * k1) * lift, (A[2] * k0 + B[2] * k1) * lift, out);
  }
  const shown = (p) => p[2] > 0 || p[0] * p[0] + p[1] * p[1] > 1;

  function draw(now) {
    cL = Math.cos(lon0);
    sL = Math.sin(lon0);
    ctx.clearRect(0, 0, W, H);

    // multi-color aurora atmosphere & deep ink-emerald planet body
    if (haloCanvas.width > 0) ctx.drawImage(haloCanvas, 0, 0, W, H);
    const body = ctx.createRadialGradient(cx - R * 0.32, cy - R * 0.38, R * 0.08, cx, cy, R);
    body.addColorStop(0, "rgba(12, 38, 28, 0.92)");
    body.addColorStop(0.72, "rgba(5, 18, 14, 0.95)");
    body.addColorStop(1, "rgba(18, 36, 46, 0.92)");
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.fill();

    if (typeof ctx.createConicGradient === "function") {
      const rim = ctx.createConicGradient(Math.PI * 0.86, cx, cy);
      rim.addColorStop(0.0, "rgba(255, 168, 138, 0.65)");
      rim.addColorStop(0.12, "rgba(255, 142, 206, 0.92)");
      rim.addColorStop(0.25, "rgba(216, 162, 255, 0.88)");
      rim.addColorStop(0.4, "rgba(116, 245, 188, 0.86)");
      rim.addColorStop(0.55, "rgba(104, 170, 255, 0.82)");
      rim.addColorStop(0.75, "rgba(90, 150, 140, 0.2)");
      rim.addColorStop(1.0, "rgba(255, 168, 138, 0.65)");
      ctx.strokeStyle = rim;
    } else {
      ctx.strokeStyle = "rgba(62, 231, 155, 0.45)";
    }
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // graticule
    const v = [0, 0, 0];
    ctx.strokeStyle = "rgba(255,255,255,0.08)";
    ctx.beginPath();
    for (let m = 0; m < 12; m++) {
      const lon = (m / 12) * Math.PI * 2;
      let pen = false;
      for (let k = 0; k <= 48; k++) {
        const lat = -Math.PI / 2 + (k / 48) * Math.PI;
        view(Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon), v);
        if (v[2] > 0) {
          const x = cx + R * v[0], y = cy - R * v[1];
          pen ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
          pen = true;
        } else pen = false;
      }
    }
    for (const latDeg of [-60, -30, 0, 30, 60]) {
      const lat = (latDeg * Math.PI) / 180;
      let pen = false;
      for (let k = 0; k <= 96; k++) {
        const lon = (k / 96) * Math.PI * 2;
        view(Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon), v);
        if (v[2] > 0) {
          const x = cx + R * v[0], y = cy - R * v[1];
          pen ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
          pen = true;
        } else pen = false;
      }
    }
    ctx.stroke();

    // land dots: the far side shows faintly through the glass
    const { X, Y, Z } = land;
    ctx.fillStyle = "#ffffff";
    const half = dot / 2;
    for (let i = 0; i < X.length; i++) {
      view(X[i], Y[i], Z[i], v);
      const z = v[2];
      if (z < 0) {
        ctx.globalAlpha = 0.07;
        ctx.fillRect(cx + R * v[0] - 0.6, cy - R * v[1] - 0.6, 1.2, 1.2);
      } else {
        ctx.globalAlpha = 0.3 + 0.7 * z;
        ctx.fillRect(cx + R * v[0] - half, cy - R * v[1] - half, dot, dot);
      }
    }
    ctx.globalAlpha = 1;

    // arcs
    for (let i = arcs.length - 1; i >= 0; i--) {
      const arc = arcs[i];
      const t = (now - arc.born) / arc.dur;
      if (t > 1.45) {
        arcs.splice(i, 1);
        continue;
      }
      if (t >= 1 && !arc.landed) {
        arc.landed = true;
        rings.push({ P: arc.B, born: now, color: arc.color });
      }
      const head = Math.min(1, t);
      const tail = Math.max(0, Math.min(1, t - 0.45));
      const steps = 28;
      ctx.lineWidth = 1.6;
      let prev = null;
      for (let k = 0; k <= steps; k++) {
        const s = tail + ((head - tail) * k) / steps;
        const p = arcPoint(arc, s, [0, 0, 0]);
        if (prev && shown(p) && shown(prev)) {
          const fade = (k / steps) * (t > 1 ? Math.max(0, 1 - (t - 1) / 0.45) : 1);
          ctx.strokeStyle = `rgba(${arc.color},${(0.85 * fade).toFixed(3)})`;
          ctx.beginPath();
          ctx.moveTo(cx + R * prev[0], cy - R * prev[1]);
          ctx.lineTo(cx + R * p[0], cy - R * p[1]);
          ctx.stroke();
        }
        prev = p;
      }
      if (t < 1) {
        const p = arcPoint(arc, head, v);
        if (shown(p)) {
          ctx.fillStyle = `rgb(${arc.color})`;
          ctx.fillRect(cx + R * p[0] - 1.8, cy - R * p[1] - 1.8, 3.6, 3.6);
        }
      }
    }

    // landing pulses
    for (let i = rings.length - 1; i >= 0; i--) {
      const ring = rings[i];
      const t = (now - ring.born) / 900;
      if (t > 1) {
        rings.splice(i, 1);
        continue;
      }
      view(...ring.P, v);
      if (v[2] <= 0) continue;
      ctx.strokeStyle = `rgba(${ring.color},${(1 - t) * 0.8})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(cx + R * v[0], cy - R * v[1], 3 + t * 14, 0, Math.PI * 2);
      ctx.stroke();
    }

    // edge locations
    for (const n of nodes) {
      view(...n, v);
      if (v[2] <= 0.02) continue;
      const x = cx + R * v[0], y = cy - R * v[1];
      ctx.globalAlpha = 0.35 + 0.65 * v[2];
      ctx.fillStyle = "rgba(255,255,255,0.22)";
      ctx.beginPath();
      ctx.arc(x, y, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(x - 2, y - 2, 4, 4);
    }
    ctx.globalAlpha = 1;
  }

  function frame(now) {
    const dt = last ? Math.min(64, now - last) : 16;
    last = now;
    lon0 += dt * 0.000055;
    if (now > spawnAt && arcs.length < 9) {
      spawnArc(now);
      spawnAt = now + 260 + Math.random() * 420;
    }
    draw(now);
    if (running) raf = requestAnimationFrame(frame);
  }

  resize();
  const onResize = () => {
    resize();
    if (!running) draw(performance.now());
  };
  if ("ResizeObserver" in window) new ResizeObserver(onResize).observe(canvas);
  else window.addEventListener("resize", onResize);

  if (reduceMotion) {
    draw(performance.now());
    return;
  }
  const start = () => {
    if (running) return;
    running = true;
    last = 0;
    raf = requestAnimationFrame(frame);
  };
  const stop = () => {
    running = false;
    cancelAnimationFrame(raf);
  };
  if ("IntersectionObserver" in window) {
    new IntersectionObserver((es) => es.forEach((e) => (e.isIntersecting ? start() : stop())), { rootMargin: "80px" }).observe(canvas);
  } else start();
}

const globeEl = $("#globe");
if (globeEl) mountGlobe(globeEl, { reduceMotion });

// ============================================================================
// Trust: side-by-side network stage (Centralized CDN vs Counterflare).
// Pre-samples SVG path LUTs once and uses zero-GC pooled comet packets & FX.
// ============================================================================
function sampleSvgPath(el) {
  const len = el.getTotalLength();
  const n = Math.max(16, Math.ceil(len / 3));
  const xs = new Float32Array(n + 1);
  const ys = new Float32Array(n + 1);
  for (let i = 0; i <= n; i++) {
    const pt = el.getPointAtLength((len * i) / n);
    xs[i] = pt.x;
    ys[i] = pt.y;
  }
  return { len, n, xs, ys };
}

function lutPoint(lut, dist, out) {
  const clamped = dist <= 0 ? 0 : dist >= lut.len ? lut.len : dist;
  const f = (clamped / lut.len) * lut.n;
  const i = Math.min(lut.n - 1, f | 0);
  const u = f - i;
  out[0] = lut.xs[i] + (lut.xs[i + 1] - lut.xs[i]) * u;
  out[1] = lut.ys[i] + (lut.ys[i + 1] - lut.ys[i]) * u;
  return out;
}

function cometTailD(lut, dist, tailLen = 16) {
  const p = [0, 0];
  lutPoint(lut, dist, p);
  let d = `M${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
  for (let s = 1; s <= 3; s++) {
    lutPoint(lut, dist - (tailLen * s) / 3, p);
    d += `L${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
  }
  return d;
}

function mountTrust(stage, { reduceMotion = false } = {}) {
  const SCENES = ["uptime", "privacy", "billing"];
  const SCENE_MS = 8200;
  const EVENT_ON = 1150;
  const EVENT_OFF = 6900;
  const SPEED = 178; // viewBox units per second
  const PK_POOL_SIZE = 18;
  const FX_POOL_SIZE = 10;
  const NS = "http://www.w3.org/2000/svg";
  const tabs = $$("[data-trust-tab]", stage);
  const panel = $("#trust-panels", stage);
  let rerouteFlip = 0;

  const sides = $$("[data-trust-side]", stage).map((fig) => {
    const svg = $(".tr-svg", fig);
    const paths = {};
    for (const el of $$("[data-p]", svg)) paths[el.dataset.p] = sampleSvgPath(el);
    const origin = $('[data-node="origin"] rect', svg);
    const edgeNodes = [0, 1, 2, 3].map((i) => $(`[data-node="e${i}"]`, svg));
    const layer = $(".tr-packets", svg);
    const fxLayer = $(".tr-fx", svg);

    // Pre-allocate reusable comet packet pool (<g><path class="tr-tail"/><circle/></g>)
    const pkPool = Array.from({ length: PK_POOL_SIZE }, () => {
      const g = document.createElementNS(NS, "g");
      g.setAttribute("display", "none");
      const tail = document.createElementNS(NS, "path");
      const head = document.createElementNS(NS, "circle");
      head.setAttribute("r", "4.3");
      g.append(tail, head);
      layer.appendChild(g);
      return { active: false, g, tail, head, route: null, i: 0, d: 0, v: SPEED };
    });

    // Pre-allocate reusable ripple & floating text FX pools (driven purely by raf dt)
    const popPool = Array.from({ length: FX_POOL_SIZE }, () => {
      const c = document.createElementNS(NS, "circle");
      c.setAttribute("display", "none");
      fxLayer.appendChild(c);
      return { active: false, el: c, age: 0, dur: 520 };
    });
    const floatPool = Array.from({ length: FX_POOL_SIZE }, () => {
      const tx = document.createElementNS(NS, "text");
      tx.setAttribute("display", "none");
      fxLayer.appendChild(tx);
      return { active: false, el: tx, x: 0, y0: 0, age: 0, dur: 980 };
    });

    return {
      kind: fig.dataset.trustSide,
      svg,
      paths,
      edgeNodes,
      edgeHitLeft: [0, 0, 0, 0],
      pkPool,
      popPool,
      floatPool,
      meter: $("[data-meter]", fig),
      originAt: { x: +origin.getAttribute("x") + 30, y: +origin.getAttribute("y") - 8 },
      wait: 0,
      seq: 0,
      total: 0,
    };
  });
  if (sides.length !== 2) return;

  let scene = 0;
  let t = 0;
  let auto = !reduceMotion;
  let raf = 0;
  let last = 0;
  const ptScratch = [0, 0];

  const sceneName = () => SCENES[scene];
  const inEvent = () => sceneName() === "uptime" && (reduceMotion || (t >= EVENT_ON && t < EVENT_OFF));

  function setMeter(side) {
    if (!side.meter) return;
    side.meter.textContent = side.kind === "old" ? `$${fmt(Math.round(side.total))}` : `${side.total.toFixed(4)} QUAI`;
  }

  function buildOldRoute(ci) {
    const s = sceneName();
    if (s === "uptime") {
      return {
        segs: [`c${ci}`, "h"],
        cls: ["pk-ink", "pk-ink"],
        stopAtHub: () => inEvent(),
        dropLabel: "502",
        dropTone: "bad",
        pay: 0,
      };
    }
    if (s === "privacy") {
      return { segs: [`c${ci}`, "h"], cls: ["pk-proof", "pk-bad"], stopAtHub: null, pay: 0 };
    }
    // billing: VPN (ci===1) gets blocked by heuristic IP score; Bots & Agents pass and inflate your bill
    if (ci === 1) {
      return {
        segs: [`c1`, "h"],
        cls: ["pk-blue", "pk-blue"],
        stopAtHub: () => true,
        dropLabel: "403 VPN",
        dropTone: "bad",
        pay: 0,
      };
    }
    if (ci >= 2) {
      return { segs: [`c${ci}`, "h"], cls: ["pk-bad", "pk-bad"], stopAtHub: null, pay: 32 + Math.round(Math.random() * 28) };
    }
    return { segs: [`c${ci}`, "h"], cls: ["pk-ink", "pk-ink"], stopAtHub: null, pay: 0 };
  }

  function buildNewRoute(ci) {
    const s = sceneName();
    let edge = ci;
    let first = `c${ci}`;
    if (s === "uptime" && ci === 1 && inEvent()) {
      rerouteFlip = 1 - rerouteFlip;
      edge = rerouteFlip === 0 ? 0 : 2;
      first = rerouteFlip === 0 ? "a1" : "a2";
    }
    const relaySeg = `r${edge < 2 ? 0 : 1}`;
    if (s === "privacy") {
      return { segs: [first, `e${edge}`, relaySeg], cls: ["pk-proof", "pk-proof", "pk-proof"], edge, stopAtEdge: false, pay: 0 };
    }
    if (s === "billing") {
      // Unpaid scraper flood (ci===2) gets deflected in RAM at SIN edge before touching relays or origin
      if (ci === 2 && Math.random() < 0.72) {
        return {
          segs: [first],
          cls: ["pk-blue"],
          edge,
          stopAtEdge: true,
          dropLabel: "402 RAM",
          dropTone: "blue",
          pay: 0,
        };
      }
      // Paid AI agents & paying crawlers settle directly to your wallet
      if (ci >= 2) {
        return { segs: [first, `e${edge}`, relaySeg], cls: ["pk-voucher", "pk-voucher", "pk-voucher"], edge, stopAtEdge: false, pay: 0.0025 };
      }
      // Web & VPN browsers both verify cleanly via first-party WASM proof
      return { segs: [first, `e${edge}`, relaySeg], cls: ["pk-proof", "pk-proof", "pk-proof"], edge, stopAtEdge: false, pay: 0 };
    }
    return { segs: [first, `e${edge}`, relaySeg], cls: ["pk-blue", "pk-proof", "pk-proof"], edge, stopAtEdge: false, pay: 0 };
  }

  function activatePacket(side, route, segIndex = 0, frac = 0) {
    const slot = side.pkPool.find((s) => !s.active);
    if (!slot) return;
    const lut = side.paths[route.segs[segIndex]];
    if (!lut) return;
    const cls = route.cls[segIndex];
    slot.active = true;
    slot.route = route;
    slot.i = segIndex;
    slot.d = lut.len * frac;
    slot.v = SPEED * (0.92 + Math.random() * 0.18);
    lutPoint(lut, slot.d, ptScratch);
    slot.head.setAttribute("class", `tr-pk ${cls}`);
    slot.head.setAttribute("cx", ptScratch[0].toFixed(1));
    slot.head.setAttribute("cy", ptScratch[1].toFixed(1));
    slot.tail.setAttribute("class", `tr-tail ${cls}`);
    slot.tail.setAttribute("d", cometTailD(lut, slot.d));
    slot.g.removeAttribute("display");
  }

  function deactivatePacket(slot) {
    slot.active = false;
    slot.head.setAttribute("class", "tr-pk-idle");
    slot.g.setAttribute("display", "none");
  }

  function emitPop(side, x, y, tone = "bad") {
    const slot = side.popPool.find((s) => !s.active);
    if (!slot) return;
    slot.active = true;
    slot.age = 0;
    slot.el.setAttribute("class", `tr-pop ${tone}`);
    slot.el.setAttribute("cx", x.toFixed(1));
    slot.el.setAttribute("cy", y.toFixed(1));
    slot.el.setAttribute("r", "4");
    slot.el.setAttribute("opacity", "1");
    slot.el.removeAttribute("display");
  }

  function emitFloat(side, x, y, text, tone = "good") {
    for (const live of side.floatPool) {
      if (live.active && Math.abs(live.x - x) < 28 && live.age < 420) live.y0 -= 13;
    }
    const slot = side.floatPool.find((s) => !s.active);
    if (!slot) return;
    slot.active = true;
    slot.age = 0;
    slot.x = x;
    slot.y0 = y;
    slot.el.setAttribute("class", `tr-float ${tone}`);
    slot.el.setAttribute("x", slot.x.toFixed(1));
    slot.el.setAttribute("y", slot.y0.toFixed(1));
    slot.el.setAttribute("opacity", "1");
    slot.el.textContent = text;
    slot.el.removeAttribute("display");
  }

  function spawnNext(side) {
    const ci = side.seq++ % 4;
    const route = side.kind === "old" ? buildOldRoute(ci) : buildNewRoute(ci);
    activatePacket(side, route, 0, 0);
  }

  function resetPools(side) {
    for (const s of side.pkPool) deactivatePacket(s);
    for (const s of side.popPool) {
      s.active = false;
      s.el.setAttribute("display", "none");
    }
    for (const s of side.floatPool) {
      s.active = false;
      s.el.setAttribute("display", "none");
    }
    for (let i = 0; i < 4; i++) {
      side.edgeHitLeft[i] = 0;
      side.edgeNodes[i]?.classList.remove("hit");
    }
  }

  function seedMidFlight() {
    for (const side of sides) {
      for (let ci = 0; ci < 4; ci++) {
        const route = side.kind === "old" ? buildOldRoute(ci) : buildNewRoute(ci);
        activatePacket(side, route, 0, 0.25 + ci * 0.18);
      }
    }
  }

  function setScene(i, { byUser = false } = {}) {
    scene = (i + SCENES.length) % SCENES.length;
    t = 0;
    if (byUser) auto = false;
    stage.dataset.scene = sceneName();
    stage.dataset.phase = inEvent() ? "event" : "calm";
    stage.classList.toggle("is-manual", !auto);
    tabs.forEach((tab, j) => {
      const on = j === scene;
      tab.setAttribute("aria-selected", String(on));
      tab.tabIndex = on ? 0 : -1;
      tab.style.setProperty("--p", on && auto ? "0" : "1");
    });
    panel?.setAttribute("aria-labelledby", tabs[scene]?.id || "");
    for (const side of sides) {
      side.total = 0;
      side.wait = 90;
      setMeter(side);
      resetPools(side);
    }
    if (reduceMotion) drawStill();
    else seedMidFlight();
  }

  function stepSide(side, dt) {
    side.wait -= dt;
    if (side.wait <= 0) {
      spawnNext(side);
      side.wait = 165 + Math.random() * 120;
    }

    for (let i = 0; i < 4; i++) {
      if (side.edgeHitLeft[i] > 0) {
        side.edgeHitLeft[i] -= dt;
        if (side.edgeHitLeft[i] <= 0) side.edgeNodes[i]?.classList.remove("hit");
      }
    }

    for (const slot of side.pkPool) {
      if (!slot.active) continue;
      slot.d += (slot.v * dt) / 1000;
      let lut = side.paths[slot.route.segs[slot.i]];
      let alive = true;

      while (alive && slot.d >= lut.len) {
        slot.d -= lut.len;
        lutPoint(lut, lut.len, ptScratch);

        if (slot.i === 0 && slot.route.stopAtHub && slot.route.stopAtHub()) {
          emitPop(side, ptScratch[0], ptScratch[1], slot.route.dropTone || "bad");
          if (Math.random() < 0.45 && slot.route.dropLabel) {
            emitFloat(side, ptScratch[0] - 10, ptScratch[1] - 8, slot.route.dropLabel, slot.route.dropTone || "bad");
          }
          alive = false;
          break;
        }

        if (side.kind === "new" && slot.i === 0) {
          const edgeIdx = slot.route.edge;
          side.edgeNodes[edgeIdx]?.classList.add("hit");
          side.edgeHitLeft[edgeIdx] = 190;
          if (slot.route.stopAtEdge) {
            emitPop(side, ptScratch[0], ptScratch[1], slot.route.dropTone || "blue");
            emitFloat(side, ptScratch[0] - 8, ptScratch[1] - 10, slot.route.dropLabel || "402", slot.route.dropTone || "blue");
            alive = false;
            break;
          }
        }

        slot.i += 1;
        if (slot.i >= slot.route.segs.length) {
          if (slot.route.pay) {
            side.total += slot.route.pay;
            setMeter(side);
            emitFloat(
              side,
              side.originAt.x,
              side.originAt.y,
              side.kind === "old" ? `+$${Math.round(slot.route.pay)}` : `+${slot.route.pay.toFixed(4)}`,
              side.kind === "old" ? "bad" : "good",
            );
          }
          alive = false;
          break;
        }
        lut = side.paths[slot.route.segs[slot.i]];
        const nextCls = slot.route.cls[slot.i];
        slot.head.setAttribute("class", `tr-pk ${nextCls}`);
        slot.tail.setAttribute("class", `tr-tail ${nextCls}`);
      }

      if (!alive) {
        deactivatePacket(slot);
        continue;
      }
      lutPoint(lut, slot.d, ptScratch);
      slot.head.setAttribute("cx", ptScratch[0].toFixed(1));
      slot.head.setAttribute("cy", ptScratch[1].toFixed(1));
      slot.tail.setAttribute("d", cometTailD(lut, slot.d));
    }

    for (const pop of side.popPool) {
      if (!pop.active) continue;
      pop.age += dt;
      if (pop.age >= pop.dur) {
        pop.active = false;
        pop.el.setAttribute("display", "none");
        continue;
      }
      const u = pop.age / pop.dur;
      const ease = 1 - Math.pow(1 - u, 3);
      pop.el.setAttribute("r", (4 + ease * 13).toFixed(1));
      pop.el.setAttribute("opacity", (1 - u).toFixed(3));
    }

    for (const fl of side.floatPool) {
      if (!fl.active) continue;
      fl.age += dt;
      if (fl.age >= fl.dur) {
        fl.active = false;
        fl.el.setAttribute("display", "none");
        continue;
      }
      const u = fl.age / fl.dur;
      const alpha = u < 0.18 ? u / 0.18 : 1 - (u - 0.18) / 0.82;
      fl.el.setAttribute("y", (fl.y0 - u * 22).toFixed(1));
      fl.el.setAttribute("opacity", Math.max(0, alpha).toFixed(3));
    }
  }

  function frame(now) {
    const dt = Math.min(50, last ? now - last : 16);
    last = now;
    t += dt;
    if (t >= SCENE_MS) {
      if (auto) setScene(scene + 1);
      else t = 0;
    }
    stage.dataset.phase = inEvent() ? "event" : "calm";
    if (auto) tabs[scene]?.style.setProperty("--p", Math.min(1, t / SCENE_MS).toFixed(4));
    for (const side of sides) stepSide(side, dt);
    raf = requestAnimationFrame(frame);
  }

  function drawStill() {
    for (const side of sides) {
      resetPools(side);
      for (let ci = 0; ci < 4; ci++) {
        const route = side.kind === "old" ? buildOldRoute(ci) : buildNewRoute(ci);
        for (let i = 0; i < route.segs.length; i++) {
          if (i === 0 && route.stopAtHub && route.stopAtHub()) break;
          activatePacket(side, route, i, 0.56);
          if (i === 0 && route.stopAtEdge) break;
        }
      }
    }
  }

  tabs.forEach((tab, i) => {
    tab.addEventListener("click", () => setScene(i, { byUser: true }));
    tab.addEventListener("keydown", (e) => {
      const dir = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (!dir) return;
      e.preventDefault();
      setScene(scene + dir, { byUser: true });
      tabs[scene].focus();
    });
  });

  setScene(0);
  if (reduceMotion) return;
  whileVisible(
    stage,
    () => {
      if (!raf) {
        last = 0;
        raf = requestAnimationFrame(frame);
      }
    },
    () => {
      cancelAnimationFrame(raf);
      raf = 0;
    },
  );
}

const trustEl = $("#trust-stage");
if (trustEl) mountTrust(trustEl, { reduceMotion });

// ============================================================================
// Why: timeline bars grow cleanly once and stats ease up without bogus digits
// ============================================================================
const tlEl = $(".timeline");
if (tlEl && !reduceMotion) tlEl.classList.add("armed");
onceVisible(tlEl, () => tlEl?.classList.add("in"), 0.3);

onceVisible($("#stats"), () => {
  if (reduceMotion) return;
  for (const el of $$("#stats [data-count-to]")) {
    const target = Number(el.getAttribute("data-count-to") || 0);
    const decimals = Number(el.getAttribute("data-decimals") || 0);
    const prefix = el.getAttribute("data-prefix") || "";
    const startVal = target >= 100 ? Math.round(target * 0.35) : decimals ? 0.8 : 1;
    const start = performance.now();
    const dur = 520;
    const easeOut = (t) => 1 - Math.pow(1 - t, 3);
    const spin = (now) => {
      const p = Math.min(1, (now - start) / dur);
      const cur = startVal + (target - startVal) * easeOut(p);
      el.textContent = prefix + (decimals ? cur.toFixed(decimals) : String(Math.round(cur)));
      if (p < 1) requestAnimationFrame(spin);
      else el.textContent = prefix + (decimals ? target.toFixed(decimals) : String(target));
    };
    requestAnimationFrame(spin);
  }
}, 0.25);

// ============================================================================
// Products rail
// ============================================================================
(function productRail() {
  const rail = $("#product-rail");
  if (!rail) return;
  const prev = $('[data-rail="prev"]');
  const next = $('[data-rail="next"]');
  const update = () => {
    const max = rail.scrollWidth - rail.clientWidth - 2;
    if (prev) prev.disabled = rail.scrollLeft <= 2;
    if (next) next.disabled = rail.scrollLeft >= max;
  };
  const by = (dir) => {
    const card = $(".pcard", rail);
    const stepPx = card ? card.getBoundingClientRect().width + 16 : 340;
    rail.scrollBy({ left: dir * stepPx, behavior: reduceMotion ? "auto" : "smooth" });
  };
  prev?.addEventListener("click", () => by(-1));
  next?.addEventListener("click", () => by(1));
  rail.addEventListener("scroll", update, { passive: true });
  window.addEventListener("resize", update);
  update();
})();

// ============================================================================
// Explainer toggle
// ============================================================================
for (const btn of $$("[data-flow]")) {
  btn.addEventListener("click", () => {
    const mode = btn.getAttribute("data-flow");
    activate(btn, ".seg-btn");
    $("#flow-counterflare")?.classList.toggle("active", mode === "counterflare");
    $("#flow-legacy")?.classList.toggle("active", mode === "legacy");
  });
}

// ============================================================================
// Everyone pays: a field of hash attempts, a few of which land as shares
// ============================================================================
(function hashGrid() {
  const canvas = $("#hash-grid");
  const ctx = canvas?.getContext("2d");
  if (!canvas || !ctx) return;
  const CELL = 14;
  const GAP = 4;
  let cols = 0, rows = 0, W = 0, H = 0;
  let heat = new Float32Array(0);
  let kind = new Uint8Array(0); // 0 attempt, 1 share (flare), 2 verified (proof)
  let weight = new Float32Array(0);
  let running = false;
  let raf = 0;
  let last = 0;

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = rect.width;
    H = rect.height;
    if (!W || !H) return;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cols = Math.ceil(W / (CELL + GAP));
    rows = Math.ceil(H / (CELL + GAP));
    heat = new Float32Array(cols * rows);
    kind = new Uint8Array(cols * rows);
    weight = new Float32Array(cols * rows);
    // Keep the middle quiet so the copy stays readable; the field lives at the edges.
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const dx = (c / cols - 0.5) * 2;
        const dy = (r / rows - 0.5) * 2;
        const d = Math.sqrt(dx * dx * 0.9 + dy * dy * 0.35);
        weight[r * cols + c] = Math.max(0, Math.min(1, (d - 0.32) * 1.5));
      }
    }
    for (let i = 0; i < heat.length; i++) heat[i] = Math.random() * 0.4;
  }

  function paint() {
    ctx.clearRect(0, 0, W, H);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        const w = weight[i];
        if (w <= 0.02) continue;
        const v = heat[i];
        const x = c * (CELL + GAP);
        const y = r * (CELL + GAP);
        if (kind[i] === 1) ctx.fillStyle = `rgba(59,130,246,${(0.14 + v * 0.72) * w})`;
        else if (kind[i] === 2) ctx.fillStyle = `rgba(62,231,155,${(0.12 + v * 0.72) * w})`;
        else if (kind[i] === 3) ctx.fillStyle = `rgba(129,140,248,${(0.1 + v * 0.65) * w})`;
        else ctx.fillStyle = `rgba(255,255,255,${(0.035 + v * 0.09) * w})`;
        ctx.fillRect(x, y, CELL, CELL);
      }
    }
  }

  function tick(now) {
    if (now - last > 50) {
      last = now;
      for (let i = 0; i < heat.length; i++) {
        heat[i] *= kind[i] ? 0.965 : 0.9;
        if (kind[i] && heat[i] < 0.05) kind[i] = 0;
      }
      const sparks = Math.ceil(heat.length / 60);
      for (let s = 0; s < sparks; s++) heat[(Math.random() * heat.length) | 0] = 0.4 + Math.random() * 0.6;
      if (Math.random() < 0.24) {
        const i = (Math.random() * heat.length) | 0;
        const r = Math.random();
        kind[i] = r < 0.5 ? 2 : r < 0.8 ? 1 : 3;
        heat[i] = 1;
      }
      paint();
    }
    if (running) raf = requestAnimationFrame(tick);
  }

  resize();
  window.addEventListener("resize", () => {
    resize();
    paint();
  });
  paint();
  if (reduceMotion) return;
  whileVisible(
    canvas,
    () => {
      if (running) return;
      running = true;
      raf = requestAnimationFrame(tick);
    },
    () => {
      running = false;
      cancelAnimationFrame(raf);
    },
  );
})();

// ============================================================================
// Live arena
// ============================================================================
function setStatus(el, state, text) {
  if (!el) return;
  el.dataset.state = state;
  el.textContent = text;
}
function flash(el) {
  el.classList.remove("flash");
  void el.offsetWidth;
  el.classList.add("flash");
}

const btnHuman = $("#btn-human-unlock");
btnHuman?.addEventListener("click", async () => {
  btnHuman.disabled = true;
  const pill = $("#human-status-pill");
  const bar = $("#human-bar");
  const out = $("#human-receipt");
  setStatus(pill, "busy", "Solving");
  bar.style.width = "22%";
  out.textContent = "Got HTTP 402. Running solver.wasm (quai/scrypt-v1) in Web Workers…";
  try {
    let meta = null;
    const res = await counterflareFetch(
      "/sandbox/protected-page",
      { method: "GET", headers: { accept: "application/json" } },
      {
        onProgress: (hashes) => {
          bar.style.width = `${Math.min(92, 22 + Math.round((1 - Math.exp(-hashes / 512)) * 70))}%`;
          $("#human-hashes").textContent = fmt(hashes);
        },
        onSettled: (m) => {
          meta = m;
        },
      },
    );
    const data = await res.json();
    bar.style.width = "100%";
    setStatus(pill, "ok", "200 OK, verified");
    $("#human-ms").textContent = `${meta?.elapsedMs ?? 0} ms`;
    $("#human-hashes").textContent = fmt(meta?.guesses ?? 0);
    $("#human-cpu").textContent = "0%, idle";
    out.textContent = JSON.stringify(
      {
        httpStatus: res.status,
        profile: meta?.profile,
        elapsedMs: meta?.elapsedMs,
        guesses: meta?.guesses,
        quaiLottoTicket: data.quaiLottoOdds,
        payTo: data.payTo,
      },
      null,
      2,
    );
    flash(out);
  } catch (err) {
    setStatus(pill, "warn", "Failed");
    out.textContent = `The unlock didn't finish: ${err instanceof Error ? err.message : String(err)}. Run it again.`;
  } finally {
    btnHuman.disabled = false;
  }
});

const btnBot = $("#btn-bot-flood");
btnBot?.addEventListener("click", async () => {
  btnBot.disabled = true;
  const bar = $("#bot-bar");
  const out = $("#bot-log");
  setStatus($("#bot-status-pill"), "busy", "Flooding");
  bar.style.width = "35%";
  out.textContent = "Sending 220 unauthenticated scraper requests to the epoch controller…";
  try {
    const res = await fetch("/sandbox/simulate-flood", { method: "POST" });
    const data = await res.json();
    bar.style.width = "100%";
    $("#bot-price").textContent = `${fmt(data.finalAmount)} H`;
    $("#bot-origin").textContent = String(data.originHits);
    $("#bot-bill").textContent = "$0.00";
    setStatus($("#bot-status-pill"), "warn", `Stepped to tier ${data.finalTier}`);
    out.textContent = JSON.stringify(data, null, 2);
    flash(out);
  } catch (err) {
    setStatus($("#bot-status-pill"), "warn", "Failed");
    out.textContent = `The flood simulation didn't finish: ${err instanceof Error ? err.message : String(err)}. Run it again.`;
  } finally {
    btnBot.disabled = false;
  }
});

// ============================================================================
// Playground
// ============================================================================
for (const btn of $$(".tabbar [data-tab]")) {
  btn.addEventListener("click", () => {
    const target = btn.getAttribute("data-tab");
    activate(btn, ".tab-btn");
    for (const p of $$("#playground .tab-pane")) p.classList.toggle("active", p.id === target);
    if (target === "pg-tls") refreshGateStats();
  });
}

const show = (id, value) => {
  const el = $(id);
  el.textContent = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  flash(el);
};

$("#pg-signup-form")?.addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const fd = new FormData(ev.target);
  const token = fd.get("x402_verify") || "";
  if (!token) {
    show("#pg-form-out", "The widget is still finishing its proof. Wait a moment and submit again.");
    return;
  }
  const res = await fetch("/__counterflare/verify", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token, email: fd.get("email") }),
  });
  show("#pg-form-out", { status: res.status, verification: await res.json() });
});

$("#btn-inspect-me")?.addEventListener("click", async () => {
  const res = await fetch("/__counterflare/bot-inspect");
  show("#pg-bot-out", { caller: "Your browser", assessment: await res.json() });
});
$("#btn-inspect-scraper")?.addEventListener("click", async () => {
  const res = await fetch("/sandbox/bot-simulate-scraper");
  show("#pg-bot-out", await res.json());
});

$("#btn-api-work")?.addEventListener("click", async () => {
  $("#pg-api-out").textContent = "Paying POST /sandbox/api/search with browser work (quai/scrypt-v1)…";
  let meta;
  const res = await counterflareFetch(
    "/sandbox/api/search",
    {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ query: "zero-captcha bot protection" }),
    },
    { onSettled: (m) => { meta = m; } },
  );
  show("#pg-api-out", { status: res.status, payment: meta, body: await res.json() });
});

$("#btn-api-fast")?.addEventListener("click", async () => {
  $("#pg-api-out").textContent = "Requesting a signed QUAI voucher and settling with zero hashes…";
  const { voucher } = await (await fetch("/sandbox/mint-demo-voucher", { method: "POST" })).json();
  let meta;
  const res = await counterflareFetch(
    "/sandbox/api/search",
    {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ query: "instant QUAI channel fast-lane" }),
    },
    { fastLaneVoucher: voucher, onSettled: (m) => { meta = m; } },
  );
  show("#pg-api-out", { status: res.status, payment: meta, body: await res.json() });
});

const WAF_PAYLOADS = {
  clean: "/sandbox/waf-test?q=counterflare+documentation",
  sqli: "/sandbox/waf-test?id=1'%20OR%20'1'='1",
  xss: "/sandbox/waf-test?q=%3Cscript%3Ealert(1)%3C/script%3E",
  lfi: "/sandbox/waf-test?file=../../etc/passwd",
};
for (const btn of $$("[data-waf]")) {
  btn.addEventListener("click", async () => {
    const url = WAF_PAYLOADS[btn.getAttribute("data-waf")];
    $("#pg-waf-out").textContent = `Paying the 402, then inspecting ${url}…`;
    const res = await counterflareFetch(url, { headers: { accept: "application/json" } });
    show("#pg-waf-out", { url, httpStatus: res.status, result: await res.json() });
  });
}

$("#btn-wait-burst")?.addEventListener("click", async () => {
  $("#pg-wait-out").textContent = "Filling 2 Standard slots, queuing Browser #3, and cutting the line via Express Hardware Pass…";
  const res = await fetch("/sandbox/waiting-room-test", { method: "POST" });
  show("#pg-wait-out", await res.json());
});

async function refreshGateStats() {
  const box = $("#pg-stats-out");
  if (!box) return;
  const res = await fetch("/__counterflare/stats");
  show("#pg-stats-out", await res.json());
}

// /sandbox#pg-api opens that tab; a product page's single demo loads its data straight away.
function applyHashTab() {
  const hashTab = location.hash.slice(1);
  if (/^pg-[a-z]+$/.test(hashTab)) $(`.tabbar [data-tab="${hashTab}"]`)?.click();
}
applyHashTab();
window.addEventListener("hashchange", applyHashTab);
if (!$(".tabbar") && $("#pg-stats-out")?.closest(".tab-pane.active")) refreshGateStats();

// ============================================================================
// Economics calculator
// ============================================================================
for (const btn of $$("[data-calcmode]")) {
  btn.addEventListener("click", () => {
    const mode = btn.getAttribute("data-calcmode");
    activate(btn, ".seg-btn");
    $("#calc-site").hidden = mode !== "site";
    $("#calc-operator").hidden = mode !== "operator";
  });
}
function applyCalcHash() {
  if (location.hash === "#operator") $('[data-calcmode="operator"]')?.click();
}
applyCalcHash();
window.addEventListener("hashchange", applyCalcHash);

function syncRangeFill(input) {
  const min = Number(input.min || 0);
  const max = Number(input.max || 100);
  input.style.setProperty("--fill", `${((Number(input.value) - min) / (max - min)) * 100}%`);
}
for (const r of $$('input[type="range"]')) {
  syncRangeFill(r);
  r.addEventListener("input", () => syncRangeFill(r));
}

const money = (n) => `$${fmt(Math.abs(Math.round(n)))}`;

function updateSiteCalc() {
  const deploy = $("#c-deploy")?.value;
  if (!deploy) return;
  const bw = Number($("#c-bw").value);
  const botsM = Number($("#c-bots").value);
  const payPct = Number($("#c-paypct").value);
  const apiM = Number($("#c-api").value);

  $("#v-bw").textContent = `${bw} TB/mo`;
  $("#v-bots").textContent = `${botsM.toFixed(1)}M req/mo`;
  $("#v-paypct").textContent = `${payPct}%`;
  $("#v-api").textContent = `${apiM.toFixed(1)}M calls/mo`;

  const cfBill = Math.round(200 + bw * 55 + (botsM + apiM) * 1.2);
  const gross = deploy === "self" || deploy === "free" ? 0 : Math.round(bw * 6 + bw * 40 * 0.25 * 0.15);
  const rebate = deploy === "free" ? 0 : Math.round((botsM * (payPct / 100) + apiM) * 1000);
  const net = rebate - gross;
  const better = cfBill + net;

  $("#out-cf-bill").textContent = `${money(cfBill)}/mo`;
  $("#out-gross").textContent = `${money(gross)}/mo`;
  $("#out-rebate").textContent = `+${money(rebate)}/mo`;
  const big = $("#out-net");
  big.textContent = `${net >= 0 ? "+" : "−"}${money(net)}/mo`;
  big.classList.toggle("neg", net < 0);
  $("#out-net-note").textContent =
    net >= 0
      ? `net revenue, ${money(better)}/mo better than the cloud bill`
      : `net cost, ${money(Math.max(0, better))}/mo less than the cloud bill`;

  const top = Math.max(1, cfBill, gross, rebate);
  const pct = (v, floor) => `${v === 0 ? 0 : Math.max(floor, Math.round((v / top) * 100))}%`;
  $("#bar-cf-bill").style.width = pct(cfBill, 6);
  $("#bar-cf-gross").style.width = pct(gross, 4);
  $("#bar-cf-rebate").style.width = pct(rebate, 4);
}
for (const id of ["#c-deploy", "#c-bw", "#c-bots", "#c-paypct", "#c-api"]) $(id)?.addEventListener("input", updateSiteCalc);
updateSiteCalc();

const OP_MODELS = {
  pop10g: { cost: 1100, maxTb: 3000, ratePerTb: 5.4 },
  starter: { cost: 340, maxTb: 320, ratePerTb: 5.4 },
  carrier: { cost: 5400, maxTb: 16000, ratePerTb: 3.6 },
  dns: { cost: 120, maxTb: 150, ratePerTb: 3.2 },
  relay: { cost: 90, maxTb: 120, ratePerTb: 2.8 },
  watch: { cost: 24, maxTb: 90, ratePerTb: 3.0 },
};
function updateOpCalc() {
  const role = $("#op-role")?.value;
  if (!role) return;
  const fill = Number($("#op-fill").value);
  $("#v-opfill").textContent = `${fill}%`;
  const m = OP_MODELS[role];
  const gross = Math.round(m.maxTb * (fill / 100) * m.ratePerTb);
  const net = gross - m.cost;
  $("#op-cost").textContent = `${money(m.cost)}/mo`;
  $("#op-gross").textContent = `${money(gross)}/mo`;
  const el = $("#op-net");
  el.textContent = `${net >= 0 ? "+" : "−"}${money(net)}/mo net`;
  el.classList.toggle("neg", net < 0);
}
for (const id of ["#op-role", "#op-fill"]) $(id)?.addEventListener("input", updateOpCalc);
updateOpCalc();

// ============================================================================
// Architecture views (Nano Banana 3D renders + 4-station blueprint callout strip)
// ============================================================================
const ARCH_VIEWS_DATA = (() => {
  try {
    return JSON.parse($("#arch-views-data")?.textContent || "[]");
  } catch {
    return [];
  }
})();

// Preload sibling architecture WebP renders on idle so tab switching is instant
if (ARCH_VIEWS_DATA.length > 1) {
  const preload = () => {
    for (const v of ARCH_VIEWS_DATA.slice(1)) {
      const im = new Image();
      im.src = `/images/${v.base}.webp`;
    }
  };
  if ("requestIdleCallback" in window) window.requestIdleCallback(preload);
  else setTimeout(preload, 1200);
}

for (const btn of $$("#viz-tabs [data-viz-base]")) {
  btn.addEventListener("click", () => {
    activate(btn, ".arch-tab");
    const img = $("#arch-viz-img");
    if (!img) return;
    const base = btn.getAttribute("data-viz-base") || "arch-network";
    const meta = ARCH_VIEWS_DATA.find((v) => v.base === base);
    img.setAttribute("data-active-base", base);
    img.src = `/images/${base}.webp`;
    img.alt = meta?.alt || `${$("strong", btn)?.textContent ?? "Architecture"} diagram`;
    const legend = $("#arch-legend");
    if (legend && meta?.steps) {
      legend.innerHTML = meta.steps
        .map(([h, b]) => `<li><strong class="mono">${esc(h)}</strong><span>${esc(b)}</span></li>`)
        .join("");
    }
    img.classList.remove("swap");
    void img.offsetWidth;
    img.classList.add("swap");
  });
}

// ============================================================================
// Config generator
// ============================================================================
let activeStack = "docker";
const esc = (s) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
function highlight(src) {
  return esc(src).replace(/("(?:[^"\\\n]|\\.)*")|(^|\s)(\/\/[^\n]*|#[^\n]*)/gm, (m, str, pre, comment) =>
    str ? `<span class="s">${str}</span>` : `${pre}<span class="c">${comment}</span>`,
  );
}

function updateWizard() {
  const box = $("#wizard-code");
  if (!box) return;
  const domain = $("#w-domain").value.trim() || "app.example.com";
  const origin = $("#w-origin").value.trim() || "http://127.0.0.1:3000";
  const wallet = $("#w-wallet").value.trim();
  const mode = $("#w-mode").value;
  const payTo = wallet || "0x007f5ac8d9d06a27565172cb75f8e5589074f8e4";
  const payFlag = wallet ? ` \\\n  -e COUNTERFLARE_PAY_TO=${wallet}` : "";

  const snippets = {
    docker: `${wallet ? "" : "# No COUNTERFLARE_PAY_TO: a spendable Cyprus-1 keypair (.counterflare-wallet.json) is created on first boot\n"}docker run -d --name counterflare \\
  -p 80:80 -p 443:443 -p 443:443/udp \\
  -e COUNTERFLARE_DOMAIN=${domain} \\
  -e COUNTERFLARE_ORIGIN_URL=${origin} \\
  -e COUNTERFLARE_ENFORCEMENT=${mode}${payFlag} \\
  ghcr.io/dominant-strategies/counterflare:latest`,

    caddy: `${domain} {
  encode zstd gzip
  counterflare {
    network quai:9${wallet ? `\n    pay_to ${wallet}` : "\n    wallet_file /var/lib/caddy/.counterflare-wallet.json"}
    profile quai/scrypt-v1
    base_amount 1024
    mode always
    enforcement ${mode}
    max_origin_concurrent 256
  }
  reverse_proxy ${origin.replace(/^https?:\/\//, "")}
}`,

    next: `// middleware.ts (Next.js on Vercel — set COUNTERFLARE_COOKIE_SECRET >= 32 chars)
import { createCounterflareNextMiddleware } from "@counterflare/next";

const gate = createCounterflareNextMiddleware({
  payTo: "${payTo}",
  cookieSecret: process.env.COUNTERFLARE_COOKIE_SECRET!,
  amount: "1024",
  enforcement: "${mode}",
  protectedPrefixes: ["/docs", "/api"],
});

export async function middleware(req: Request) {
  const res = await gate(req);
  if (res instanceof Response) return res;
}`,

    worker: `// worker.js (Cloudflare Worker — bind COUNTERFLARE_COOKIE_SECRET >= 32 chars)
import { createCounterflareWorker } from "@counterflare/cloudflare";

export default {
  fetch(request, env) {
    const worker = createCounterflareWorker({
      payTo: "${payTo}",
      cookieSecret: env.COUNTERFLARE_COOKIE_SECRET,
      amount: "1024",
      enforcement: "${mode}",
    });
    return worker.fetch(request);
  },
};`,

    express: `import express from "express";
import { counterflareExpress } from "@counterflare/express";

const app = express();
app.use("/api", counterflareExpress({
  payTo: "${wallet}", // empty: generates a spendable Cyprus-1 keypair
  walletPath: "./.counterflare-wallet.json",
  amount: "1024",
  waf: true,
}));
app.listen(3000);`,
  };
  box.innerHTML = highlight(snippets[activeStack]);
}

for (const btn of $$("#wizard-tabs [data-stack]")) {
  btn.addEventListener("click", () => {
    activeStack = btn.getAttribute("data-stack");
    activate(btn, ".tab-btn");
    updateWizard();
  });
}
for (const id of ["#w-domain", "#w-origin", "#w-wallet", "#w-mode"]) $(id)?.addEventListener("input", updateWizard);
$("#btn-copy-wizard")?.addEventListener("click", (ev) => copyText(ev.currentTarget, $("#wizard-code")?.textContent || ""));
updateWizard();

// ============================================================================
// Docs: highlight the section in view
// ============================================================================
(function docsNav() {
  const links = $$(".docs-nav a[href^='#']");
  if (!links.length || !("IntersectionObserver" in window)) return;
  const byId = new Map(links.map((a) => [a.getAttribute("href").slice(1), a]));
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        for (const a of links) a.classList.toggle("active", a === byId.get(e.target.id));
      }
    },
    { rootMargin: "-20% 0px -70% 0px" },
  );
  for (const id of byId.keys()) {
    const h = document.getElementById(id);
    if (h) io.observe(h);
  }
})();
