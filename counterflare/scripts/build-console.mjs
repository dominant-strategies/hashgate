// Builds the admin console (served at /__counterflare/dashboard) into one self-contained HTML file.
//
//   node scripts/build-console.mjs
//
// Sources live in ui/: console.html (shell), console.css, and js/NN-*.js (concatenated in name order
// into one strict-mode IIFE). The page must be a single file because both runtimes serve it with
// `default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'` and no static assets.
//
// Outputs:
//   embedded/dashboard.html            read by the Node runtime (src/server.mjs)
//   internal/dashboard/console.html    go:embed'ed by the Go runtime (internal/dashboard/ui.go)
import assert from "node:assert/strict";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ui = path.join(root, "ui");

export function buildConsole({ write = true, quiet = false } = {}) {
  const shell = readFileSync(path.join(ui, "console.html"), "utf8");
  const css = readFileSync(path.join(ui, "console.css"), "utf8");
  const jsFiles = readdirSync(path.join(ui, "js"))
    .filter((f) => /^\d\d-.+\.js$/.test(f))
    .sort();
  assert.ok(jsFiles.length > 0, "ui/js has no NN-*.js sources");
  const js = `(() => {\n"use strict";\n${jsFiles.map((f) => `// ---- ${f} ----\n${readFileSync(path.join(ui, "js", f), "utf8")}`).join("\n")}\n})();`;

  // Syntax-check the bundle without running it (no DOM in Node).
  try {
    new Function(js);
  } catch (err) {
    throw new Error(`console bundle has a syntax error: ${err.message}`);
  }
  assert.ok(!/<\/script/i.test(js), "console JS must not contain </script");
  assert.ok(!/<\/style/i.test(css), "console CSS must not contain </style");
  assert.ok(shell.includes("/*INLINE:console.css*/") && shell.includes("/*INLINE:console.js*/"), "console.html is missing INLINE markers");
  assert.ok(!/GEO:BEGIN\*\/null\/\*GEO:END/.test(js), "geo raster missing: run scripts/gen-geo-dots.mjs (see its header)");

  // Function replacers so `$&`-style patterns in the sources are never interpreted.
  const html = shell.replace("/*INLINE:console.css*/", () => css).replace("/*INLINE:console.js*/", () => js);

  if (write) {
    writeFileSync(path.join(root, "embedded", "dashboard.html"), html);
    writeFileSync(path.join(root, "internal", "dashboard", "console.html"), html);
  }
  const raw = Buffer.byteLength(html);
  const gz = gzipSync(html).byteLength;
  if (!quiet) console.log(`  • dashboard.html (console): ${raw.toLocaleString()} bytes raw (${gz.toLocaleString()} bytes gzipped) from ${jsFiles.length} modules`);
  return { html, raw, gz };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  buildConsole();
}
