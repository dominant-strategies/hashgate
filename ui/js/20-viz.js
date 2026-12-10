// ---------- charts ----------
const SERIES = [
  { key: "passed", label: "Passed", color: "var(--s-passed)", pick: (sr, i) => (sr.passed[i] ?? 0) + (sr.observed[i] ?? 0) },
  { key: "settled", label: "Proof settled", color: "var(--s-settled)", pick: (sr, i) => sr.settled[i] ?? 0 },
  { key: "challenged", label: "Challenged (402)", color: "var(--s-challenged)", pick: (sr, i) => sr.challenged[i] ?? 0 },
  { key: "mitigated", label: "Mitigated", color: "var(--s-mitigated)", pick: (sr, i) => (sr.blocked[i] ?? 0) + (sr.rate_limited[i] ?? 0) },
  { key: "other", label: "Queued / errors", color: "var(--s-other)", pick: (sr, i) => (sr.queued[i] ?? 0) + (sr.error[i] ?? 0) },
];
// Axis scale with round steps (1, 2, 2.5, 5 × 10^k) so gridlines land on readable values.
function niceScale(v, { integer = false, maxTicks = 4 } = {}) {
  const top = v > 0 ? v : 1;
  const raw = top / maxTicks;
  const p = 10 ** Math.floor(Math.log10(raw));
  let step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((st) => st >= raw - 1e-12) ?? 10 * p;
  if (integer) step = Math.max(1, Math.ceil(step));
  const count = Math.max(1, Math.ceil(top / step - 1e-9));
  return { max: step * count, step, count };
}
function niceMax(v) {
  return niceScale(v).max;
}
function bucketLabel(t, bucketSec) {
  const end = t + bucketSec * 1000;
  return bucketSec <= 60 ? fmtClock(t, false) : `${fmtClock(t, false)}–${fmtClock(end, false)}`;
}
function legendEl(items) {
  return h(
    "div",
    { class: "legend" },
    items.map((it) => h("span", {}, h("i", { class: "sw", style: { background: it.color } }), it.label, it.value !== undefined ? h("span", { class: "v", text: it.value }) : null)),
  );
}

// Stacked bars over time. series: [{label,color,values[]}]
function stackedBars(host, { t, bucketSec, series, height = 230, unit = "requests" }) {
  host.classList.add("chart");
  const W = Math.max(280, host.clientWidth || 600);
  const n = t.length;
  const M = { l: 44, r: 8, t: 10, b: 26 };
  const iw = W - M.l - M.r;
  const ih = height - M.t - M.b;
  const totals = t.map((_, i) => series.reduce((a, sr) => a + (sr.values[i] || 0), 0));
  const sc = niceScale(Math.max(1, ...totals), { integer: true });
  const max = sc.max;
  const svg = s("svg", { viewBox: `0 0 ${W} ${height}`, height, role: "img", "aria-label": `Stacked ${unit} per ${bucketSec / 60} min` });
  for (let k = 0; k <= sc.count; k++) {
    const y = M.t + ih - (ih * k) / sc.count;
    svg.append(s("line", { class: "grid-line", x1: M.l, x2: W - M.r, y1: y, y2: y }));
    svg.append(s("text", { class: "axis", x: M.l - 8, y: y + 4, "text-anchor": "end" }, fmtCompact(sc.step * k)));
  }
  const bw = iw / Math.max(1, n);
  const gap = bw > 6 ? 2 : bw > 3 ? 1 : 0;
  const barW = Math.max(1, bw - gap);
  for (let i = 0; i < n; i++) {
    let y = M.t + ih;
    const x = M.l + i * bw + gap / 2;
    const segs = series.map((sr) => sr.values[i] || 0);
    const topIdx = segs.reduce((acc, v, j) => (v > 0 ? j : acc), -1);
    segs.forEach((v, j) => {
      if (v <= 0) return;
      const hgt = Math.max(1, (v / max) * ih);
      y -= hgt;
      const r = j === topIdx && barW >= 6 ? Math.min(3, barW / 3, hgt) : 0;
      const d = r
        ? `M${x},${y + hgt}V${y + r}Q${x},${y} ${x + r},${y}H${x + barW - r}Q${x + barW},${y} ${x + barW},${y + r}V${y + hgt}Z`
        : `M${x},${y + hgt}V${y}H${x + barW}V${y + hgt}Z`;
      svg.append(s("path", { d, fill: series[j].color }));
      if (segs.slice(j + 1).some((vv) => vv > 0) && hgt > 2) svg.append(s("rect", { x, y: y - 0.5, width: barW, height: 1, fill: "var(--panel)" }));
    });
  }
  const ticks = Math.min(6, n);
  for (let k = 0; k < ticks; k++) {
    const i = Math.round((k * (n - 1)) / Math.max(1, ticks - 1));
    const x = M.l + i * bw + bw / 2;
    svg.append(s("text", { class: "axis", x, y: height - 6, "text-anchor": k === 0 ? "start" : k === ticks - 1 ? "end" : "middle" }, fmtClock(t[i], false)));
  }
  const tip = h("div", { class: "tip", hidden: true });
  const cols = [];
  for (let i = 0; i < n; i++) {
    const col = s("rect", { class: "hover-col", x: M.l + i * bw, y: M.t, width: bw, height: ih });
    cols.push(col);
    svg.append(col);
  }
  const onMove = (ev) => {
    const rect = svg.getBoundingClientRect();
    const scale = W / rect.width;
    const x = (ev.clientX - rect.left) * scale;
    const i = Math.max(0, Math.min(n - 1, Math.floor((x - M.l) / bw)));
    cols.forEach((c, j) => c.classList.toggle("on", j === i));
    fill(
      tip,
      h("div", { class: "t", text: bucketLabel(t[i], bucketSec) }),
      series.map((sr) => h("div", { class: "r" }, h("span", {}, h("i", { class: "sw", style: { background: sr.color } }), sr.label), h("b", { text: fmtInt(sr.values[i] || 0) }))),
      h("div", { class: "r", style: { borderTop: "1px solid var(--line)", marginTop: "4px", paddingTop: "4px" } }, h("span", { text: "Total" }), h("b", { text: fmtInt(totals[i]) })),
    );
    tip.hidden = false;
    const hostRect = host.getBoundingClientRect();
    const px = ev.clientX - hostRect.left;
    tip.style.left = `${Math.min(hostRect.width - 190, Math.max(0, px + 14))}px`;
    tip.style.top = `${Math.max(0, ev.clientY - hostRect.top - 40)}px`;
  };
  svg.addEventListener("pointermove", onMove);
  svg.addEventListener("pointerleave", () => {
    tip.hidden = true;
    cols.forEach((c) => c.classList.remove("on"));
  });
  fill(host, svg, tip);
}

// Single-series area/line over time.
function lineChart(host, { t, values, height = 200, color = "var(--s-passed)", format = (v) => fmtInt(v), label = "value", bucketSec = 60 }) {
  host.classList.add("chart");
  const W = Math.max(280, host.clientWidth || 600);
  const n = t.length;
  const M = { l: 44, r: 10, t: 10, b: 26 };
  const iw = W - M.l - M.r;
  const ih = height - M.t - M.b;
  const sc = niceScale(Math.max(...values, 0) * 1.05, { integer: values.every(Number.isInteger) });
  const max = sc.max;
  const X = (i) => M.l + (n <= 1 ? iw / 2 : (i * iw) / (n - 1));
  const Y = (v) => M.t + ih - (v / max) * ih;
  const svg = s("svg", { viewBox: `0 0 ${W} ${height}`, height, role: "img", "aria-label": label });
  for (let k = 0; k <= sc.count; k++) {
    const y = M.t + ih - (ih * k) / sc.count;
    svg.append(s("line", { class: "grid-line", x1: M.l, x2: W - M.r, y1: y, y2: y }));
    svg.append(s("text", { class: "axis", x: M.l - 8, y: y + 4, "text-anchor": "end" }, format(sc.step * k)));
  }
  if (n) {
    const pts = values.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`);
    svg.append(s("path", { d: `M${X(0)},${M.t + ih}L${pts.join("L")}L${X(n - 1)},${M.t + ih}Z`, fill: color, opacity: 0.12 }));
    svg.append(s("path", { d: `M${pts.join("L")}`, fill: "none", stroke: color, "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }));
  }
  const ticks = Math.min(6, n);
  for (let k = 0; k < ticks; k++) {
    const i = Math.round((k * (n - 1)) / Math.max(1, ticks - 1));
    svg.append(s("text", { class: "axis", x: X(i), y: height - 6, "text-anchor": k === 0 ? "start" : k === ticks - 1 ? "end" : "middle" }, fmtClock(t[i], false)));
  }
  const cross = s("line", { x1: 0, x2: 0, y1: M.t, y2: M.t + ih, stroke: "var(--line-2)", "stroke-dasharray": "3 3", visibility: "hidden" });
  const dot = s("circle", { r: 4.5, fill: color, stroke: "var(--panel)", "stroke-width": 2, visibility: "hidden" });
  svg.append(cross, dot);
  const tip = h("div", { class: "tip", hidden: true });
  svg.addEventListener("pointermove", (ev) => {
    if (!n) return;
    const rect = svg.getBoundingClientRect();
    const x = (ev.clientX - rect.left) * (W / rect.width);
    const i = Math.max(0, Math.min(n - 1, Math.round(((x - M.l) / iw) * (n - 1))));
    cross.setAttribute("x1", X(i));
    cross.setAttribute("x2", X(i));
    cross.setAttribute("visibility", "visible");
    dot.setAttribute("cx", X(i));
    dot.setAttribute("cy", Y(values[i]));
    dot.setAttribute("visibility", "visible");
    fill(tip, h("div", { class: "t", text: bucketLabel(t[i], bucketSec) }), h("div", { class: "r" }, h("span", { text: label }), h("b", { text: format(values[i]) })));
    tip.hidden = false;
    const hr = host.getBoundingClientRect();
    tip.style.left = `${Math.min(hr.width - 190, Math.max(0, ev.clientX - hr.left + 14))}px`;
    tip.style.top = `${Math.max(0, ev.clientY - hr.top - 40)}px`;
  });
  svg.addEventListener("pointerleave", () => {
    tip.hidden = true;
    cross.setAttribute("visibility", "hidden");
    dot.setAttribute("visibility", "hidden");
  });
  fill(host, svg, tip);
}

function sparkline(values, color = "var(--data)") {
  const W = 84;
  const H = 26;
  const max = Math.max(1, ...values);
  const n = values.length;
  const svg = s("svg", { class: "spark", viewBox: `0 0 ${W} ${H}`, "aria-hidden": "true" });
  if (n > 1) {
    const pts = values.map((v, i) => `${((i * W) / (n - 1)).toFixed(1)},${(H - 2 - (v / max) * (H - 4)).toFixed(1)}`);
    svg.append(s("path", { d: `M${pts.join("L")}`, fill: "none", stroke: color, "stroke-width": 1.6, "stroke-linejoin": "round" }));
  }
  return svg;
}

// Horizontal bar list like "Top source countries".
function hbarList(rows, { compact = false, empty = "No data yet", onClick } = {}) {
  if (!rows.length) return h("div", { class: "empty" }, empty);
  const max = Math.max(1, ...rows.map((r) => r.value));
  return h(
    "div",
    { class: `hbar-list${compact ? " tight" : ""}` },
    rows.map((r) =>
      h(
        "div",
        { class: `hbar${compact ? " compact" : ""}`, style: onClick ? { cursor: "pointer" } : null, onclick: onClick ? () => onClick(r) : null, title: r.title ?? null },
        h("div", { class: "top" }, h("span", { class: "name" }, r.label), h("span", { class: "n", text: r.display ?? fmtInt(r.value) })),
        h("div", { class: "track" }, h("div", { class: "fill", style: { width: `${(100 * r.value) / max}%`, background: r.color ?? null } })),
      ),
    ),
  );
}
function mixBar(parts) {
  const total = parts.reduce((a, p) => a + p.value, 0);
  if (!total) return h("div", { class: "mix" });
  return h(
    "div",
    { class: "mix", role: "img", "aria-label": parts.map((p) => `${p.label} ${fmtPct(p.value, total, 1)}`).join(", ") },
    parts.filter((p) => p.value > 0).map((p) => h("i", { style: { width: `${(100 * p.value) / total}%`, background: p.color }, title: `${p.label}: ${fmtInt(p.value)} (${fmtPct(p.value, total, 1)})` })),
  );
}
function seriesFromTelemetry(tel) {
  const sr = tel.series;
  return SERIES.map((d) => ({ ...d, values: sr.t.map((_, i) => d.pick(sr, i)) }));
}

// ---------- dotted globe / flat map ----------
const GEO = /*GEO:BEGIN*/{"step":1.25,"lat0":83,"lat1":-56,"codes":"CAGLRUNOUSFISEISEEGBDKLVLTBYIEDEPLKZNLCNUAFRBECZMNSKATHUMDCHITROSIHRRSBAUZJPESMEBGGEPTALMKTRAZTMKGKPGRAMTJIRKRDZTNSYIQAFPKMAINMXLYPSJOSAEGKWNPBTEHMRMMAEBDMLOMCUNETDTWSDLAVNHTDOTHBZJMPRYEPHGTERHNSNSVNIBFETKHNGCMCOGWGNBJSSDJCRVETTCIGHCFSOPASLTGLKGYLRSRIDMYBRCDKECGUGGQGAECPERWTZPGBIAOZMSBBOMWAUMZMGZWNABWFJCLPYNCARZALSUYNZTFFK","runs":"AAoBAQACAgIAHgEDAAECBAAiAQEAAQECAgcACAMBAAUDAQAWAQEAAQEDAAECBwAFBAIACgMBABcBAQABAQEAAgEBAAECCAAGBAEAJgEBAAMBBAABAgkAEAMBAAYDAQAaAQIAAQEBAAEBAgAEAggAEAMBAAUDBQAEAwEAFAECAA0CCAAQAwEABgMGAAUDAQAVAQIABQEEAAUCCAARAwEABQMKAAEDAQAaAQUAAQECAAEBAwAFAggAEwMBAAMDAwABAwsAAwMCAA0FAwAKAQMAAQEBAAEBBgAEAgYADgQCAAoDAQABAxcACgUGAQEAAgEDAAIBAwABAQIAAgEBAAIBAgAFAgcACwQDBgEDAQAIAwEAAQMhAAMFCAEHAAMBAQACAQQAAwEDAAMCBgAPBwIGAgMDAAEDAQABAyoAAwUGARMAAwEEAAICBgAPBAEHAwYBAwEAAQMuAAEDAgABBQkBEgAEAQIAAQEBAAMCBAAFCAEAAQgCAAkHAwABBgEDAgACAy4ABwUHARIAAQEBAAMBAwAEAgQABwgCAAkEAQcDAAEGAgMCAAEDMAAHBQgBEgAIAQIABQIDABMEAQcCAAEGBAM2AAUFCgESAAYBAgAIAgMAEgQDBwIAAQYDAzAAAgMFAAgFCQETAAYBAwACAQEABwIBABMEAwcCAAIGAgMyAAMDAgAMBQUABQESAAcBAwACAQEAHAQCBwMAAgkCAy8ABAMBAAIDAQARBQIABgUCAREABwEGABgKAQAGBwMAAwkBAzAABwMCABEFAQAKBQEBEwAFAQcAGAoCAAULAQABBwEAAgwDAzEABwMDABAFAQANBQEBFAADAQgAGQoCAAQLAQABBwEAAw0DDgEDMAAJAwMAHwEXAAEBCgAWDwEKAQABCgIABBABAAIRBA0BDgMDDxIDAx8AAgMBAAYDAgAhARgAAQELABYPAgoDAAITARADEQUOBAMOEggDFBQDAwcACAMBAAYFAQAdARcAAQELABcPAQABCgMAAhMBEAQRBRUBDgIVAgMNEgkDFBQEAwgABgMBACUBIwABAQEAGgoBAAIWARcCEAMYAhEEFQYDBhISAwQZAQMCGQMDCBQEAwcAAQMBAC4BAQABARwAAwEBAAIBAgAbFgQQBBgCGgIRARUJAwQSFAMBGQsDARkDFAcDBQABAwEAMQUSAQEFAQELAAQBAwAaFgcQAhsDGgEcAhUCHQEVBgMEEhQUAxkNFAkDARQBAwIANQUVAQgFAQECACIWBR4CHwEbAhwDIAQdARUDAAIDBRIBAAISEBQEGRAUCAMCAAIDAQAzBRcBBQABAQEFAgEBAAEBAgAiFgQfAwABIQEiAiMBIAQVAQABAwIAAQMGAAMSEBQFGQ4UCgMCAAYDAQAxBRgBAwUFAAEBAQAkFgUfAwACJAIjAiADAAYDBQACEgMlAxILFAkZCRQLAwMAAyYBAAEDAQA0BRgBAgUFACQnBRYCAAUfAgACKAEjAikDAAcqAgMCAAMSAiUGEgkUCRkIFAwDAgAEJgIANgUgACUrAicFAAYfAgACLAEtASkCLgEAAy4CAAMqAwMBLwEAAxIBJQEwASUEEgIlATEFFB0yAQBABR4AKCsBJwUACR8CLAEzAgADLgk0AS8DAAIwBSUHMQEUHAABFAIyAgAHJgEAOgUeACkrAScEAAofAQACMwIAAi4LLwMAAzAGJQI1BBQcAAQyAQAIJgEAPAUdACsrAScEAAgfAwADMwIAAi4KNgMAAzABNgIwBSUCNQQUHAADMgE3AgAGJgEAPgUeACwnAgAEOAQ5AgAKLgIAAS4CAAEuAjoBOwI2BAABNgUwAzwENQE9AhQdAAM3AwAEJgMAPwUeAC0+AQACOAY5AgAIMwEABzoEOwM2CjABPAY9AxQcAAQ3AgACJgUAQgUcAC8+AzgGOQIAEToDOwM2CjwHPQI/AxQcAAUmAQACJgIARwUZADA+BTgGOQMAEDoCOwU2CjwGPQM/AxQcAAYmAgBLQAEAAUABBQNAAQURADE+BDgJOQFBAwADQQQABkIBQwFEAjsFNgk8Bj0DPwMUHQAGJgEATUABAAFABgUQADE+BDgKQQYAAUEDRQdDAkQEOwM2CTwEPQU/BBQcAFZACAUBQAEFBAAJBQEAMT4COAxBC0UHQwFEBjsBRgEAAjYHPQg/BUcDFAc/AhQSAFZAAQACQAcFAwAKBQEAMD4DOA1BC0UGAAFECQACNgg9Bz8HRwMUAT8BSAI/BBQQAFpAAQABQAgFAQALBQEAMD4BSQJKATgNQQpFBwABRAoAAzYBAAE2BT0EPwxHAT8BSAE/BEsCFA8AXEABAAFACQALBQEALz4CSgU4C0ELRQcAAkQJAARMAQACNgI9Bj8NTQE/A0sDFBAAXUABAAJABwA8PgJJAUoETgI4C0EKRQcAAkQKAAJMAU8BAAg9Aj8NTQM/AUsDFA8AYEABAAJABwAKUAIAMD4BSQFKBU4DOApRAkEBUgFBBkUIAAJECkwCTwMABz8PTQI/AUsFFAwAA1MBAGJABgANUAIALT4CSQFKBU4FOAZRBVIDQQRUCQABRA1PAwAHPw8AAksGFAFVAVYDFAMAa0AGAAVAAwAHUAIALEoHTgY4BFEHUgRBA1QJAAJEC08DAAs/CgAESwZVA1YCAAIUAQBGBQEAJkAGAARAAwALVwFYAgAoSghOBjgCUQhSBlQKAANECU8EAAs/CQAHSwNZAlUDVgEAAhQCAG9ACloBAAhbAQADWAEAA1wBACZKCE4HUQlSBlQLAANEBV0DTwMADT8IAAhLAlkFVQFWAQALXgEAakAGXwIAN0oJTgdRCVIGVApgAgADXQgADz8HAAlLAgABWQVVAgAKXgIAb0ABXwNhAwA0YgNKBk4HUQhSB1QKYAMAAl0HABE/BQANSwFZBlUBVgEACV4BAHFfAmMBYQJkAgAzYgROCGUCUQpSB1QLZgNgAQABXQQAFD8FAA1LAVkDZwJVAWcBVgEACV4CAHRhAWQCADRiBU4FZQRRA2gDUQFoA2kBUgZUC2YEYAFdAgAXPwQADksBWQJnBFYCAIBkAgAJagEALGsBbAROA2UGbQFoCGkBUgZUB24BVAFmBm8BABk/BAAOSwEAA2cCVgMAgXACAAZqAnEGAAFxAQABcgEAJGwFTgFzAWUCdANtAmgIaQFSBnUBVAduAWYHdgEAAXYFABM/AwAPWQEABFYCAAleAQACXgEAeHABAAJ3AQACagJxAQABcQgAJWwBeAJsAnMEdAJ5AW0BaAhpAVIFdQNuCGYHdgYAFD8CAAF6AQATVgEAD14BAHh3AQABdwFqBHEKewEAJHgCfAFsAXMEdAN5AW0BaAdpA1ICdQVuB2YLdgIAGHoBAA5ZAQARXgQAe2oGcQh7AQAmfAJzBHQDeQFtAWgGaQR1CW4GZgp2AgAYegIADlkCABJeAQB9aghxBXsDfQIWAQAjfAJzA3QCAAVoA2kEdQpuB2YIdgIAJX4BAAR/AgAKfwIAg2oHcQWAAnsBfQMWAoABADBpBXUCgQluBIICZgR2BQAmfgIAAn8CAAh/An4BAIRqCHEDgAN7An0DFgGAAQAxaQWDAoEKhAOCBXYEACl+AgABfwIAB38CfgIAg2oIgAFxA4ADewKABgAwhQGGAoMDgQuEA4IFdgMAK34CAAF/AQAEfgEAAX8DfgIAgocCagaAEAAwhgODA4EKhAOCBnYCACx+AwAFfgcAA34DAAJ+AQBxhwEAB4cEiAFqA4ARAC6GBYMCgQqEA4IGdgEALn4DAAR+BwAEfgEABn4CAAF+AQByhwSIAmoDgBAAAYADACyGA4MCgQqJAooEggQAMH4EAAN+BQACfgIACX4BAAN+AQAGiwEAaocCiAaAGQAnhgGDBIEKjAKKBYICADF+BAAEfgEAAX4CAAJ+AQABfgEAA34BAAF+AgABfgeLAQAHiwEAZYgBhwGIBYAbACiDAYEBgwGBC4oIADN+AgAMfgIACn4EiwMABYsCAGSIBoAeACaBDooHAEt+AQAEfgKLBAABiwMAZ4gEgB8AJo0DgQuKBwA2fgQAAX4BABN+AosFAGqIBIAfACaNB4EHigcAOX4DAAZ+AgAKfgKLAgACiwIAaYgFgB0AJo0HgQaOA4oFAD9+AQADfgEAEYsCAAiPAQBfiAaAApACgBcAJ40HgQWOBJEBigQAUJIBAG6IBpADgBYAKI0IjgeRAZMFAEiSAQAGkgEAbogFkAaAEgAojQeOCZEBkwUABpQBAD6SBQAEkgIAbYgFkAeAEAAojQiOB5MCkQGTBAAGlAEAOpIDAAGSBQAEkgMAbIgEkAeAEQAnjQeOBpUBkwORAZMEAASUAwA5kgoAA5IDAG2IA5AIgA8AJo0BlgGNB44ElQSTBAAElAQAOJINAAGSBABtiAGQCYAOACeWB5cDlQaTAwAGlAQAN5ISABiYAQBUmQGQBpoBkAGADgAnlgaXBJUFkwIAB5QDADeSFABqmQGQBZoDgA0AKJYGlwWVBJMCAAaUBAAzkhgAC5sBAAGbAQBamQKQAZwBkAKaBIAMACmWBJcHlQKTAwAGlAMAMZIaAGiZApwEmgWACAArlgSXBp0DkwMABpQDADCSHABlmQGcB5oDgAYALZYElwSdBJMDAAaUAgAxkhwAY5kBnAiaApwBgAQALZYElwKdAZcBnQSTAQA7khwAYZkCnAeaApwBgAQALZYEnQkAOpIcAGCZAZwKgAUALZYDnQkAOpIbAF+ZAZwJgAUALp0IngGdAQA7khoAXpkBnAifAYAEAC+dCQA6khoAXZwJnwKAAgAvnQgAOpIJAAOSDQBbmQKcB58EADCdBgA7kgYAB5IBAAGSCQBamQGcCAABnwIAMJ0BAD+SAgAKkgEAApIIAFmZAZwJAH6SCQBXmQKcCQB9kgcAVpkBnAkAfZIEABGgAgBDmQGcBgCRoAIAQpkBnAYAjqABAAGgAQBCnAQAfZICAA6gAQBCmQGcBAB7kgEADaACAEGZAZwDAIWgAgBAmQGcAwCDoAIAP5kBnAMAf6ABAD6ZAZwEALmZAZwDAEehAQBvnAIAspkCnAEABKIBAKiZAgCpmQKcAQD/ABU=","extra":"AD:42.54:1.56,AG:17.08:-61.79,AI:18.22:-63.07,AQ:-79.44:-47.80,AS:-14.30:-170.72,AW:12.52:-69.98,AX:60.23:19.94,BB:13.18:-59.56,BH:26.04:50.54,BL:17.90:-62.84,BM:32.31:-64.76,BN:4.49:114.59,BS:24.70:-78.04,CK:-21.22:-159.79,CV:15.08:-23.64,CW:12.20:-68.97,CY:34.92:33.01,DM:15.44:-61.36,FM:6.89:158.23,FO:62.17:-6.88,GD:12.12:-61.68,GG:49.47:-2.57,GM:13.45:-15.40,GS:-54.36:-36.69,GU:13.44:144.77,HK:22.44:114.14,HM:-53.09:73.52,IL:31.46:35.00,IM:54.22:-4.54,IO:-7.33:72.45,JE:49.22:-2.13,KI:1.85:-157.37,KM:-11.65:43.34,KN:17.33:-62.75,KY:19.32:-81.29,LB:33.92:35.88,LC:13.89:-60.97,LI:47.14:9.54,LU:49.77:6.07,MC:43.75:7.41,MF:18.09:-63.06,MH:7.11:171.19,MO:22.22:113.51,MP:15.18:145.74,MS:16.74:-62.19,MT:35.89:14.44,MU:-20.28:57.57,MV:4.20:73.50,NF:-29.05:167.95,NR:-0.52:166.93,NU:-19.05:-169.87,PF:-17.66:-149.42,PM:46.94:-56.33,PN:-24.36:-128.32,PW:7.51:134.58,QA:25.31:51.18,SC:-4.66:55.48,SG:1.36:103.82,SH:-15.96:-5.72,SM:43.94:12.46,ST:0.24:6.61,SX:18.05:-63.06,SZ:-26.56:31.48,TC:21.81:-71.74,TL:-8.81:125.92,TO:-21.17:-175.22,VA:41.90:12.43,VC:13.25:-61.20,VG:18.42:-64.62,VI:17.74:-64.77,VU:-15.23:166.85,WF:-14.29:-178.13,WS:-13.63:-172.44,XK:42.57:20.87"}/*GEO:END*/;
let GEO_CACHE = null;
function geoDots() {
  if (GEO_CACHE || !GEO) return GEO_CACHE;
  const bin = atob(GEO.runs);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const codes = [];
  for (let i = 0; i < GEO.codes.length; i += 2) codes.push(GEO.codes.slice(i, i + 2));
  const lat = [];
  const lon = [];
  const cc = [];
  // Flat map: the equal-area rows resampled onto a uniform lat/lon grid, so the equirectangular
  // view gets evenly spaced dots instead of sparse, smeared rows near the poles.
  const flat = { lat: [], lon: [], cc: [] };
  const cols = Math.round(360 / GEO.step);
  let bi = 0;
  let remain = 0;
  let cur = 0;
  for (let la = GEO.lat0; la >= GEO.lat1 - 1e-9; la -= GEO.step) {
    const lonStep = GEO.step / Math.max(0.05, Math.cos((la * Math.PI) / 180));
    const n = Math.max(1, Math.round(360 / lonStep));
    const row = new Int16Array(n);
    for (let k = 0; k < n; k++) {
      if (remain === 0) {
        cur = bytes[bi++];
        remain = bytes[bi++];
      }
      remain--;
      row[k] = cur - 1;
      if (cur) {
        lat.push(la);
        lon.push(-180 + ((k + 0.5) * 360) / n);
        cc.push(cur - 1);
      }
    }
    for (let k = 0; k < cols; k++) {
      const c = row[Math.min(n - 1, Math.floor(((k + 0.5) / cols) * n))];
      if (c >= 0) {
        flat.lat.push(la);
        flat.lon.push(-180 + (k + 0.5) * GEO.step);
        flat.cc.push(c);
      }
    }
  }
  for (const e of GEO.extra ? GEO.extra.split(",") : []) {
    const [code, a, o] = e.split(":");
    let idx = codes.indexOf(code);
    if (idx === -1) {
      codes.push(code);
      idx = codes.length - 1;
    }
    lat.push(Number(a));
    lon.push(Number(o));
    cc.push(idx);
    flat.lat.push(Number(a));
    flat.lon.push(Number(o));
    flat.cc.push(idx);
  }
  const N = lat.length;
  const X = new Float32Array(N);
  const Y = new Float32Array(N);
  const Z = new Float32Array(N);
  const sums = codes.map(() => [0, 0, 0, 0]);
  for (let i = 0; i < N; i++) {
    const p = (lat[i] * Math.PI) / 180;
    const l = (lon[i] * Math.PI) / 180;
    X[i] = Math.cos(p) * Math.sin(l);
    Y[i] = Math.sin(p);
    Z[i] = Math.cos(p) * Math.cos(l);
    const sm = sums[cc[i]];
    sm[0] += X[i];
    sm[1] += Y[i];
    sm[2] += Z[i];
    sm[3]++;
  }
  const centroid = new Map();
  codes.forEach((code, i) => {
    const [x, y, z] = sums[i];
    const r = Math.hypot(x, y, z) || 1;
    centroid.set(code, { lat: (Math.asin(y / r) * 180) / Math.PI, lon: (Math.atan2(x, z) * 180) / Math.PI });
  });
  GEO_CACHE = {
    N,
    X,
    Y,
    Z,
    lat: Float32Array.from(lat),
    lon: Float32Array.from(lon),
    cc: Uint16Array.from(cc),
    codes,
    centroid,
    flat: { N: flat.lat.length, lat: Float32Array.from(flat.lat), lon: Float32Array.from(flat.lon), cc: Uint16Array.from(flat.cc), step: GEO.step },
  };
  return GEO_CACHE;
}
function cssColor(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "#888";
}
function parseHex(c) {
  const m = c.replace("#", "");
  const v = m.length === 3 ? m.split("").map((x) => x + x).join("") : m;
  return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
}
const mixRgb = (a, b, t) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(",")})`;

function createGlobe(wrap, { onHover } = {}) {
  const geo = geoDots();
  const canvas = h("canvas", { role: "img", "aria-label": "Globe of request sources by country" });
  wrap.append(canvas);
  const ctx = canvas.getContext("2d");
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const st = {
    mode: "globe",
    lon0: -98,
    lat0: 28,
    traffic: new Map(),
    max: 1,
    nodes: [],
    points: [],
    pings: [],
    dragging: false,
    lastInteract: 0,
    raf: 0,
    visible: true,
    colors: null,
    centered: false,
    hoverCode: "",
  };
  function readColors() {
    st.colors = {
      land: parseHex(cssColor("--land")),
      data: parseHex(cssColor("--geo") || cssColor("--data")),
      s1: cssColor("--sphere-1"),
      s2: cssColor("--sphere-2"),
      line: cssColor("--line"),
      ok: cssColor("--ok"),
      warn: cssColor("--warn"),
      bad: cssColor("--bad"),
      dataHex: cssColor("--data"),
    };
    st.palette = Array.from({ length: 11 }, (_, k) => mixRgb(st.colors.land, st.colors.data, 0.3 + 0.7 * (k / 10)));
  }
  readColors();
  function size() {
    const r = wrap.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.round(r.width * dpr));
    canvas.height = Math.max(1, Math.round(r.height * dpr));
    st.w = r.width;
    st.h = r.height;
    st.dpr = dpr;
  }
  function layout() {
    if (st.mode === "globe") {
      const R = Math.min(st.w, st.h) * 0.46;
      return { R, cx: st.w / 2, cy: st.h / 2 + 4 };
    }
    const mw = Math.min(st.w - 24, (st.h - 24) * (360 / 139));
    const mh = (mw * 139) / 360;
    return { mw, mh, x0: (st.w - mw) / 2, y0: (st.h - mh) / 2 };
  }
  function project(lat, lon, L) {
    if (st.mode === "flat") return { x: L.x0 + ((lon + 180) / 360) * L.mw, y: L.y0 + ((83 - lat) / 139) * L.mh, front: lat <= 84 && lat >= -57 };
    const p = (lat * Math.PI) / 180;
    const l = ((lon - st.lon0) * Math.PI) / 180;
    const p0 = (st.lat0 * Math.PI) / 180;
    const cp = Math.cos(p);
    const x = cp * Math.sin(l);
    const y = Math.cos(p0) * Math.sin(p) - Math.sin(p0) * cp * Math.cos(l);
    const z = Math.sin(p0) * Math.sin(p) + Math.cos(p0) * cp * Math.cos(l);
    return { x: L.cx + L.R * x, y: L.cy - L.R * y, front: z > 0 };
  }
  function draw(now) {
    const { w, h: H, dpr } = st;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, H);
    const L = layout();
    const col = st.colors;
    if (st.mode === "globe") {
      const g = ctx.createRadialGradient(L.cx - L.R * 0.35, L.cy - L.R * 0.4, L.R * 0.1, L.cx, L.cy, L.R);
      g.addColorStop(0, col.s1);
      g.addColorStop(1, col.s2);
      ctx.beginPath();
      ctx.arc(L.cx, L.cy, L.R, 0, Math.PI * 2);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = col.line;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(L.cx, L.cy, L.R * 1.06, 0, Math.PI * 2);
      ctx.setLineDash([2, 5]);
      ctx.strokeStyle = col.line;
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (geo) {
      const flatMode = st.mode !== "globe";
      const src = flatMode ? geo.flat : geo;
      const { N, cc } = src;
      const { X, Y, Z, codes } = geo;
      const c0 = Math.cos((st.lon0 * Math.PI) / 180);
      const s0 = Math.sin((st.lon0 * Math.PI) / 180);
      const cp0 = Math.cos((st.lat0 * Math.PI) / 180);
      const sp0 = Math.sin((st.lat0 * Math.PI) / 180);
      const spacing = flatMode ? (L.mw * geo.flat.step) / 360 : 0;
      const base = flatMode ? Math.max(0.6, spacing * 0.3) : Math.max(0.8, L.R * 0.0058);
      const hiScale = flatMode ? 1.3 : 1.35;
      const landStyle = mixRgb(col.land, col.land, 0);
      const maxLog = Math.log1p(st.max);
      // two passes so highlighted countries draw on top
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < N; i++) {
          const code = codes[cc[i]];
          const n = st.traffic.get(code) ?? 0;
          if ((pass === 0) !== (n === 0)) continue;
          let sx;
          let sy;
          let fade = 1;
          if (st.mode === "globe") {
            const W2 = Z[i] * c0 + X[i] * s0;
            const z = sp0 * Y[i] + cp0 * W2;
            if (z <= 0.02) continue;
            sx = L.cx + L.R * (X[i] * c0 - Z[i] * s0);
            sy = L.cy - L.R * (cp0 * Y[i] - sp0 * W2);
            fade = Math.min(1, z * 2.2);
          } else {
            sx = L.x0 + ((src.lon[i] + 180) / 360) * L.mw;
            sy = L.y0 + ((83 - src.lat[i]) / 139) * L.mh;
          }
          const k = n ? Math.max(1, Math.round((Math.log1p(n) / maxLog) * 10)) : 0;
          ctx.globalAlpha = fade * (n ? 1 : 0.9);
          ctx.fillStyle = n ? st.palette[k] : landStyle;
          const r = n ? base * (st.hoverCode === code ? hiScale * 1.4 : hiScale) : base;
          ctx.fillRect(sx - r, sy - r, r * 2, r * 2);
        }
      }
      ctx.globalAlpha = 1;
    }
    // precise source points (when the edge supplies coordinates)
    for (const p of st.points) {
      const q = project(p.lat, p.lon, L);
      if (!q.front) continue;
      ctx.beginPath();
      ctx.arc(q.x, q.y, 2.4, 0, Math.PI * 2);
      ctx.fillStyle = col.dataHex;
      ctx.fill();
    }
    // pings
    st.pings = st.pings.filter((pg) => now - pg.t0 < 1400);
    for (const pg of st.pings) {
      const q = project(pg.lat, pg.lon, L);
      if (!q.front) continue;
      const a = (now - pg.t0) / 1400;
      if (a < 0) continue;
      ctx.beginPath();
      ctx.arc(q.x, q.y, 3 + a * 16, 0, Math.PI * 2);
      ctx.strokeStyle = col.dataHex;
      ctx.globalAlpha = 0.55 * (1 - a);
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    // nodes
    for (const nd of st.nodes) {
      const q = project(nd.lat, nd.lon, L);
      if (!q.front) continue;
      const c = nd.health === "unhealthy" ? col.bad : nd.health === "under_load" ? col.warn : col.ok;
      const a = ((now / 1800) % 1 + 1) % 1;
      ctx.beginPath();
      ctx.arc(q.x, q.y, 7 + (reduce ? 4 : a * 12), 0, Math.PI * 2);
      ctx.fillStyle = c;
      ctx.globalAlpha = reduce ? 0.18 : 0.28 * (1 - a);
      ctx.fill();
      ctx.globalAlpha = 0.25;
      ctx.beginPath();
      ctx.arc(q.x, q.y, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(q.x, q.y, 5, 0, Math.PI * 2);
      ctx.fillStyle = c;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = cssColor("--panel");
      ctx.stroke();
    }
  }
  let lastFrame = performance.now();
  function frame(now) {
    st.raf = 0;
    const dt = Math.min(64, now - lastFrame);
    lastFrame = now;
    const idle = now - st.lastInteract > 2500;
    if (st.mode === "globe" && !reduce && !st.dragging && idle) st.lon0 += dt * 0.004;
    draw(now);
    if (st.visible && !document.hidden && (!reduce || st.pings.length || st.dragging)) st.raf = requestAnimationFrame(frame);
  }
  function kick() {
    if (!st.raf && st.visible) {
      lastFrame = performance.now();
      st.raf = requestAnimationFrame(frame);
    }
  }
  // interaction
  let drag = null;
  wrap.addEventListener("pointerdown", (e) => {
    drag = { x: e.clientX, y: e.clientY, lon0: st.lon0, lat0: st.lat0 };
    st.dragging = true;
    wrap.classList.add("dragging");
    wrap.setPointerCapture(e.pointerId);
  });
  wrap.addEventListener("pointerup", () => {
    drag = null;
    st.dragging = false;
    st.lastInteract = performance.now();
    wrap.classList.remove("dragging");
  });
  wrap.addEventListener("pointermove", (e) => {
    if (drag && st.mode === "globe") {
      const L = layout();
      st.lon0 = drag.lon0 - ((e.clientX - drag.x) / L.R) * 57.3;
      st.lat0 = Math.max(-70, Math.min(70, drag.lat0 + ((e.clientY - drag.y) / L.R) * 57.3));
      st.lastInteract = performance.now();
      kick();
      return;
    }
    hoverAt(e);
  });
  wrap.addEventListener("pointerleave", () => {
    st.hoverCode = "";
    onHover?.(null);
  });
  function hoverAt(e) {
    if (!geo) return;
    const r = wrap.getBoundingClientRect();
    const px = e.clientX - r.left;
    const py = e.clientY - r.top;
    const L = layout();
    let best = -1;
    if (st.mode === "globe") {
      const x = (px - L.cx) / L.R;
      const y = -(py - L.cy) / L.R;
      if (x * x + y * y > 1) {
        st.hoverCode = "";
        onHover?.(null);
        return;
      }
      const z = Math.sqrt(1 - x * x - y * y);
      const p0 = (st.lat0 * Math.PI) / 180;
      const l0 = (st.lon0 * Math.PI) / 180;
      const Yv = Math.sin(p0) * z + Math.cos(p0) * y;
      const Wv = Math.cos(p0) * z - Math.sin(p0) * y;
      const Xv = x * Math.cos(l0) + Wv * Math.sin(l0);
      const Zv = Wv * Math.cos(l0) - x * Math.sin(l0);
      let bestDot = 0.9992;
      for (let i = 0; i < geo.N; i++) {
        const d = geo.X[i] * Xv + geo.Y[i] * Yv + geo.Z[i] * Zv;
        if (d > bestDot) {
          bestDot = d;
          best = i;
        }
      }
    } else {
      const lon = ((px - L.x0) / L.mw) * 360 - 180;
      const lat = 83 - ((py - L.y0) / L.mh) * 139;
      const f = geo.flat;
      let bestD = 2.2 * 2.2;
      for (let i = 0; i < f.N; i++) {
        const d = (f.lat[i] - lat) ** 2 + (f.lon[i] - lon) ** 2;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
    }
    const code = best >= 0 ? geo.codes[(st.mode === "globe" ? geo.cc : geo.flat.cc)[best]] : "";
    st.hoverCode = code;
    onHover?.(code ? { code, x: px, y: py, n: st.traffic.get(code) ?? 0 } : null);
    kick();
  }
  const ro = new ResizeObserver(() => {
    size();
    kick();
  });
  ro.observe(wrap);
  const io = new IntersectionObserver((ents) => {
    st.visible = ents.some((x) => x.isIntersecting);
    kick();
  });
  io.observe(wrap);
  const onTheme = () => {
    readColors();
    kick();
  };
  window.addEventListener("cf-theme", onTheme);
  size();
  kick();
  return {
    setMode(m) {
      st.mode = m;
      kick();
    },
    get mode() {
      return st.mode;
    },
    setData({ countries = [], nodes = [], points = [] }) {
      const prev = st.traffic;
      const next = new Map();
      let max = 1;
      for (const c of countries) {
        next.set(c.code, c.n);
        if (c.n > max) max = c.n;
      }
      if (geo && prev.size) {
        for (const [code, n] of next) {
          if (n > (prev.get(code) ?? 0) && st.pings.length < 14) {
            const cen = geo.centroid.get(code);
            if (cen) st.pings.push({ lat: cen.lat, lon: cen.lon, t0: performance.now() + Math.random() * 900 });
          }
        }
      }
      st.traffic = next;
      st.max = max;
      st.nodes = nodes;
      st.points = points;
      if (!st.centered && geo) {
        const anchor = nodes[0] ?? (countries[0] && geo.centroid.get(countries[0].code));
        if (anchor) {
          st.lon0 = anchor.lon;
          st.lat0 = Math.max(-35, Math.min(45, anchor.lat * 0.8));
          st.centered = true;
        }
      }
      kick();
    },
    focus(code) {
      const cen = geo?.centroid.get(code);
      if (!cen) return;
      st.lon0 = cen.lon;
      st.lat0 = Math.max(-60, Math.min(60, cen.lat));
      st.lastInteract = performance.now() + 4000;
      kick();
    },
    destroy() {
      cancelAnimationFrame(st.raf);
      ro.disconnect();
      io.disconnect();
      window.removeEventListener("cf-theme", onTheme);
    },
  };
}
