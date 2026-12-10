import { createRequire } from "node:module";
import { existsSync, readdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const planningDir = path.resolve(here, "..");

function loadPlaywright() {
  const candidates = [
    import.meta.url,
    process.env.PLAYWRIGHT_PKG_PATH,
    path.resolve(here, "../../../app/package.json"),
    path.resolve(here, "../../app/package.json"),
  ].filter(Boolean);
  for (const candidate of candidates) {
    try {
      if (typeof candidate === "string" && !candidate.startsWith("file:") && !existsSync(candidate)) continue;
      return createRequire(candidate)("playwright");
    } catch {
      // try next candidate
    }
  }
  throw new Error("playwright is required to render the visual explainer (npm i -D playwright)");
}

const { chromium } = loadPlaywright();

function detectChromiumExecutable() {
  if (process.env.CHROME_BIN && existsSync(process.env.CHROME_BIN)) return process.env.CHROME_BIN;
  const cacheDir = path.join(os.homedir(), ".cache", "ms-playwright");
  const entries = readdirSync(cacheDir).sort().reverse();
  for (const d of entries) {
    if (d.startsWith("chromium_headless_shell-")) {
      const p = path.join(cacheDir, d, "chrome-headless-shell-linux64", "chrome-headless-shell");
      if (existsSync(p)) return p;
    }
  }
  return undefined;
}

const browser = await chromium.launch({
  executablePath: detectChromiumExecutable(),
  args: ["--no-sandbox", "--disable-crash-reporter", "--disable-gpu"],
  env: { ...process.env, HOME: "/tmp" },
});

try {
  const context = await browser.newContext({ viewport: { width: 1120, height: 1400 }, deviceScaleFactor: 2.5 });
  const page = await context.newPage();
  const htmlUrl = pathToFileURL(path.join(planningDir, "COUNTERFLARE-VISUAL-EXPLAINER.html")).href;
  await page.goto(htmlUrl, { waitUntil: "load" });

  const figs = [
    ["#fig1", "plain_fig1_network.png"],
    ["#fig2", "plain_fig2_everyone_pays.png"],
    ["#fig3", "plain_fig3_dns_discovery.png"],
    ["#fig4", "plain_fig4_economics.png"],
  ];
  for (const [sel, outName] of figs) {
    await page.locator(sel).screenshot({ path: path.join(planningDir, "figures", outName) });
  }

  await page.pdf({
    path: path.join(planningDir, "COUNTERFLARE-VISUAL-EXPLAINER.pdf"),
    format: "Letter",
    printBackground: true,
    preferCSSPageSize: true,
  });
  console.log("Rendered 4 Retina PNG figures + COUNTERFLARE-VISUAL-EXPLAINER.pdf");
} finally {
  await browser.close();
}
