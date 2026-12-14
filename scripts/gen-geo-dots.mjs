#!/usr/bin/env node
// Regenerates the dotted-globe country raster embedded in the console (ui/js/20-viz.js).
//
// Inputs (not vendored; fetch once when you need to regenerate):
//   countries-50m.json  world-atlas@2 TopoJSON (Natural Earth 1:50m, public domain)
//                       https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-50m.json
//   codes.json          ISO 3166-1 [alpha2, alpha3, numeric] table from i18n-iso-countries (MIT)
//                       https://cdn.jsdelivr.net/npm/i18n-iso-countries@7.14.0/codes.json
//
// Usage: node scripts/gen-geo-dots.mjs countries-50m.json codes.json [ui/js/20-viz.js]
// Then rebuild the console: node scripts/build-console.mjs
//
// Output: rewrites the text between /*GEO:BEGIN*/ and /*GEO:END*/ in the target with
//   { step, lat0, lat1, codes, runs, extra }
// where every latitude row (step degrees apart) holds round(360 / (step / cos(lat))) evenly
// spaced dots, and `runs` is base64 of (countryIndex, runLength) byte pairs across all rows
// (index 0 = water, 1.. = position in `codes`). `extra` places one dot at the centroid of
// countries too small to catch a raster dot (Singapore, Hong Kong, Bahrain, ...).

import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const [topoPath, codesPath, htmlArg] = process.argv.slice(2);
if (!topoPath || !codesPath) {
  console.error("Usage: node scripts/gen-geo-dots.mjs countries-50m.json codes.json [ui/dashboard.html]");
  process.exit(1);
}
const htmlPath = htmlArg ?? path.resolve(here, "..", "ui", "js", "20-viz.js");

const STEP = 1.25;
const LAT0 = 83; // northernmost row
const LAT1 = -56; // southernmost row (Antarctica omitted)

const topo = JSON.parse(readFileSync(topoPath, "utf8"));
const codes = JSON.parse(readFileSync(codesPath, "utf8"));
const numericToAlpha2 = new Map(codes.map(([a2, , num]) => [String(num).padStart(3, "0"), a2]));
const NAME_FALLBACK = { Kosovo: "XK", Somaliland: "SO", "N. Cyprus": "CY" };

// --- minimal TopoJSON decoder (quantized arcs + transform) ---
const { scale, translate } = topo.transform;
const arcs = topo.arcs.map((arc) => {
  let x = 0;
  let y = 0;
  return arc.map(([dx, dy]) => {
    x += dx;
    y += dy;
    return [x * scale[0] + translate[0], y * scale[1] + translate[1]];
  });
});
function arcPoints(i) {
  return i >= 0 ? arcs[i] : arcs[~i].slice().reverse();
}
function ring(indices) {
  const pts = [];
  for (const i of indices) {
    const a = arcPoints(i);
    pts.push(...(pts.length ? a.slice(1) : a));
  }
  return pts;
}

const countries = [];
for (const g of topo.objects.countries.geometries) {
  const a2 = numericToAlpha2.get(String(g.id ?? "").padStart(3, "0")) ?? NAME_FALLBACK[g.properties?.name];
  if (!a2) continue;
  const polys = g.type === "Polygon" ? [g.arcs] : g.type === "MultiPolygon" ? g.arcs : [];
  for (const poly of polys) {
    let rings = poly.map(ring);
    // Rings that cross the antimeridian (Chukotka, Fiji, ...) jump from +180 to -180. Left as is,
    // the even-odd test fills a whole latitude band, so shift them onto a continuous 0..360 range.
    const wrap = rings.some((r) => r.some(([x], i) => i > 0 && Math.abs(x - r[i - 1][0]) > 180));
    if (wrap) rings = rings.map((r) => r.map(([x, y]) => [x < 0 ? x + 360 : x, y]));
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [x, y] of rings[0]) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    countries.push({ a2, rings, minX, minY, maxX, maxY, wrap });
  }
}

function inRing(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function countryAt(lon0, lat) {
  for (const c of countries) {
    const lon = c.wrap && lon0 < 0 ? lon0 + 360 : lon0;
    if (lon < c.minX || lon > c.maxX || lat < c.minY || lat > c.maxY) continue;
    if (!inRing(lon, lat, c.rings[0])) continue;
    if (c.rings.slice(1).some((h) => inRing(lon, lat, h))) continue;
    return c.a2;
  }
  return "";
}

const codeList = [];
const codeIndex = new Map();
const dotCount = new Map();
const bytes = [];
let curIdx = -1;
let curRun = 0;
const flush = () => {
  while (curRun > 0) {
    const n = Math.min(255, curRun);
    bytes.push(curIdx, n);
    curRun -= n;
  }
};
let totalDots = 0;
for (let lat = LAT0; lat >= LAT1 - 1e-9; lat -= STEP) {
  const lonStep = STEP / Math.max(0.05, Math.cos((lat * Math.PI) / 180));
  const n = Math.max(1, Math.round(360 / lonStep));
  for (let k = 0; k < n; k++) {
    const lon = -180 + ((k + 0.5) * 360) / n;
    const a2 = countryAt(lon, lat);
    let idx = 0;
    if (a2) {
      if (!codeIndex.has(a2)) {
        codeList.push(a2);
        codeIndex.set(a2, codeList.length);
      }
      idx = codeIndex.get(a2);
      dotCount.set(a2, (dotCount.get(a2) ?? 0) + 1);
    }
    if (idx !== curIdx) {
      flush();
      curIdx = idx;
    }
    curRun++;
    totalDots++;
  }
}
flush();
if (codeList.length > 254) throw new Error("too many countries for one-byte indices");

// One centroid dot for every country the raster missed.
function ringCentroid(pts) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const f = pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
    a += f;
    cx += (pts[j][0] + pts[i][0]) * f;
    cy += (pts[j][1] + pts[i][1]) * f;
  }
  if (Math.abs(a) < 1e-12) return [pts[0][0], pts[0][1], 0];
  return [cx / (3 * a), cy / (3 * a), Math.abs(a / 2)];
}
const extra = [];
const best = new Map();
for (const c of countries) {
  if (dotCount.has(c.a2)) continue;
  const [x, y, area] = ringCentroid(c.rings[0]);
  const prev = best.get(c.a2);
  if (!prev || area > prev[2]) best.set(c.a2, [x, y, area]);
}
for (const [a2, [x, y]] of [...best].sort()) extra.push(`${a2}:${y.toFixed(2)}:${x.toFixed(2)}`);

const payload = {
  step: STEP,
  lat0: LAT0,
  lat1: LAT1,
  codes: codeList.join(""),
  runs: Buffer.from(bytes).toString("base64"),
  extra: extra.join(","),
};
const literal = `/*GEO:BEGIN*/${JSON.stringify(payload)}/*GEO:END*/`;
const html = readFileSync(htmlPath, "utf8");
const re = /\/\*GEO:BEGIN\*\/[\s\S]*?\/\*GEO:END\*\//;
if (!re.test(html)) throw new Error(`${htmlPath} has no /*GEO:BEGIN*/ ... /*GEO:END*/ marker`);
writeFileSync(htmlPath, html.replace(re, () => literal));
console.log(
  `geo raster: ${totalDots} dots (${[...dotCount.values()].reduce((a, b) => a + b, 0)} land), ` +
    `${codeList.length} countries, ${extra.length} centroid-only, ${literal.length.toLocaleString()} chars`,
);
