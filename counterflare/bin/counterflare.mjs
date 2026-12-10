#!/usr/bin/env node
import { randomBytes } from "node:crypto";
import path from "node:path";
import { parseArgs } from "node:util";
import { startDemoTraffic } from "../src/demo-traffic.mjs";
import { parseLocationString, startCounterflareServer } from "../src/server.mjs";
import { startLocalMinerBridge } from "../src/miner-bridge.mjs";

const rawArgs = process.argv.slice(2).map((a) => (a === "--p" ? "-p" : a.startsWith("--p=") ? `--port=${a.slice(4)}` : a));
const sub = ["demo", "run", "check", "miner", "help"].includes(rawArgs[0]) ? rawArgs.shift() : "run";

const { values, positionals } = parseArgs({
  args: rawArgs,
  allowPositionals: true,
  options: {
    help: { type: "boolean", short: "h", default: false },
    host: { type: "string", short: "H", default: process.env.HOST ?? "127.0.0.1" },
    port: { type: "string", short: "p", default: "" },
    origin: { type: "string", default: "" },
    "pay-to": { type: "string", default: "" },
    "wallet-file": { type: "string", default: process.env.COUNTERFLARE_WALLET_PATH ?? ".counterflare-wallet.json" },
    "admin-token": { type: "string", default: process.env.COUNTERFLARE_ADMIN_TOKEN ?? "" },
    stratum: { type: "string", default: "" },
    mode: { type: "string", default: "always" },
    enforcement: { type: "string", default: "enforce" },
    "base-amount": { type: "string", default: "1024" },
    "max-concurrent": { type: "string", default: "256" },
    "trust-proxy-headers": { type: "boolean", default: false },
    "allow-origin": { type: "string", default: "" },
    "miner-token": { type: "string", default: process.env.COUNTERFLARE_MINER_TOKEN ?? "" },
    location: { type: "string", default: process.env.COUNTERFLARE_LOCATION ?? "" },
    traffic: { type: "boolean", default: true },
    "no-traffic": { type: "boolean", default: false },
    "traffic-rate": { type: "string", default: "3" },
  },
});

const positionalPort = positionals.find((p) => /^\d+$/.test(p));
const resolvedPort = Number(values.port || positionalPort || process.env.PORT || process.env.npm_config_port || "8788");

if (sub === "help" || values.help) {
  console.log(`Usage: counterflare [demo|run|check|miner] [options]

Commands:
  demo                  Start the gate with the built-in demo origin and synthetic console traffic
  run                   Start the gate in front of --origin (default command)
  check                 Verify that --origin is reachable from this host
  miner                 Start the opt-in local Hardware Pass solver bridge on 127.0.0.1:8402

Options:
  -p, --port <port>     Listen port (default: 8788, or 8402 for miner; auto-increments if busy)
  -H, --host <host>     Listen address (default: 127.0.0.1)
  --origin <url>        Upstream origin URL to protect (e.g. http://127.0.0.1:3000)
  --pay-to <0x00...>    Quai Cyprus-1 payout address (auto-generates .counterflare-wallet.json if omitted)
  --admin-token <tok>   Bearer token for /__counterflare/admin and /__counterflare/stats
  --mode <mode>         Gate policy: always | adaptive (default: always)
  --enforcement <mode>  enforce | observe (default: enforce)
  --base-amount <n>     Standard browser work amount in hashes (default: 1024)
  --location <loc>      Pin node on console globe: "lat,lon[,label]" (e.g. "50.11,8.68,Frankfurt")
  --stratum <host:port> Live Quai StratumX TCP endpoint for share submission
  --trust-proxy-headers Trust X-Forwarded-For / CF-IPCountry / X-JA4-Fingerprint from upstream proxy
  --no-traffic          Disable synthetic background traffic in demo mode
  --traffic-rate <n>    Synthetic demo visitor rate (default: 3)
  -h, --help            Show this help message`);
  process.exit(0);
}

if (sub === "miner") {
  const minerPort = Number(values.port || positionalPort || "8402");
  const allowedOrigins = values["allow-origin"]
    ? values["allow-origin"].split(",").map((s) => s.trim()).filter(Boolean)
    : [];
  const bridge = await startLocalMinerBridge({
    host: values.host,
    port: minerPort,
    pairingToken: values["miner-token"],
    allowedOrigins,
  });
  console.log(`Counterflare Local Hardware Pass listening on ${bridge.url} (loopback only, opt-in pairing)`);
  console.log(`  • Pairing token:    ${bridge.pairingToken} (enter once on trusted HTTPS sites)`);
  console.log(`  • Approved origins: ${allowedOrigins.length ? allowedOrigins.join(", ") : "(none yet — pair interactively via /pair)"}`);
  await new Promise(() => {});
}

if (sub === "check") {
  if (!values.origin) {
    console.error("Usage: counterflare check --origin https://your-upstream.internal");
    process.exit(1);
  }
  const res = await fetch(values.origin);
  console.log(`Origin ${values.origin} reachable (HTTP ${res.status})`);
  process.exit(0);
}

const demoTrafficOn = sub === "demo" && values.traffic && !values["no-traffic"];
const syntheticTrafficToken = demoTrafficOn ? randomBytes(18).toString("base64url") : "";
const location = values.location ? parseLocationString(values.location) : null;
if (values.location && !location) {
  console.error('Invalid --location. Use "lat,lon[,label]", e.g. --location "50.11,8.68,Frankfurt".');
  process.exit(1);
}

const hasExplicitPort = Boolean(values.port || positionalPort || process.env.PORT || process.env.npm_config_port);
const resolvedWalletPath = values["wallet-file"] ? path.resolve(process.cwd(), values["wallet-file"]) : "";
let running = null;
let tryPort = resolvedPort;
for (let attempt = 0; attempt < (hasExplicitPort ? 1 : 10); attempt++) {
  try {
    running = await startCounterflareServer({
      host: values.host,
      port: tryPort,
      originUrl: sub === "demo" ? "" : values.origin,
      payTo: values["pay-to"],
      walletPath: resolvedWalletPath,
      adminToken: values["admin-token"],
      stratumUrl: values.stratum,
      mode: values.mode,
      enforcement: values.enforcement,
      baseAmount: BigInt(values["base-amount"]),
      maxOriginConcurrent: Number(values["max-concurrent"]),
      trustProxyHeaders: Boolean(values["trust-proxy-headers"]),
      location,
      syntheticTrafficToken,
      demoTraffic: demoTrafficOn,
    });
    if (attempt > 0) console.log(`Default port ${resolvedPort} was busy; bound to ${tryPort} instead.`);
    break;
  } catch (err) {
    if (err && err.code === "EADDRINUSE") {
      if (!hasExplicitPort && attempt < 9) {
        tryPort++;
        continue;
      }
      console.error(`Port ${tryPort} is already in use on ${values.host}. Try another port with \`-p <port>\`.`);
      process.exit(1);
    }
    throw err;
  }
}

console.log(`Counterflare (${values.enforcement} / policy:${values.mode}) listening on ${running.url}`);
console.log(`  • Protected site:         ${running.url}/`);
console.log(`  • Admin console:          ${running.url}/__counterflare/dashboard (loopback only)`);
console.log(`  • Signed-in console link: ${running.url}/__counterflare/dashboard#token=${running.adminToken}`);
console.log(`  • Admin bearer token:     ${running.adminToken}`);
console.log(`  • Payout wallet:          ${running.payTo}${running.autoGeneratedWallet ? " (auto-generated Cyprus-1 keypair)" : ""}`);
if (running.walletPath) {
  console.log(`  • Wallet keyfile (0600):  ${running.walletPath}`);
}

if (demoTrafficOn) {
  startDemoTraffic({
    baseUrl: running.url,
    token: syntheticTrafficToken,
    rate: Math.max(0.2, Math.min(50, Number(values["traffic-rate"]) || 3)),
    mintVoucher: running.mintFastLaneVoucher,
  });
  console.log(`  • Demo traffic:           synthetic visitors from ~50 countries (tagged "synthetic" in the console; --no-traffic to disable)`);
}
