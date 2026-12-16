#!/usr/bin/env node
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import path from "node:path";
import { finished } from "node:stream/promises";
import { parseArgs } from "node:util";
import { startDemoTraffic } from "../src/demo-traffic.mjs";
import { signFleetPolicy } from "../src/fleet-policy.mjs";
import { originSshArgs, requestPrivateOrigin, validateOriginSocket } from "../src/private-origin.mjs";
import { parseLocationString, startHashGateServer } from "../src/server.mjs";
import { startLocalMinerBridge } from "../src/miner-bridge.mjs";

const rawArgs = process.argv.slice(2).map((a) => (a === "--p" ? "-p" : a.startsWith("--p=") ? `--port=${a.slice(4)}` : a));
const sub = ["demo", "run", "check", "miner", "sign-policy", "connect-origin", "help"].includes(rawArgs[0]) ? rawArgs.shift() : "run";

const { values, positionals } = parseArgs({
  args: rawArgs,
  allowPositionals: true,
  options: {
    help: { type: "boolean", short: "h", default: false },
    host: { type: "string", short: "H", default: process.env.HOST ?? "127.0.0.1" },
    port: { type: "string", short: "p", default: "" },
    origin: { type: "string", default: "" },
    "origin-socket": { type: "string", default: "" },
    "origin-port": { type: "string" },
    "ssh-host": { type: "string" },
    "log-dir": { type: "string", default: "" },
    "policy-url": { type: "string" },
    "policy-fleet": { type: "string" },
    "policy-public-key": { type: "string" },
    "policy-state-file": { type: "string" },
    "policy-source": { type: "string" },
    "policy-private-key": { type: "string" },
    "pay-to": { type: "string", default: "" },
    "wallet-file": { type: "string", default: process.env.HASHGATE_WALLET_PATH ?? ".hashgate-wallet.json" },
    "admin-token": { type: "string", default: process.env.HASHGATE_ADMIN_TOKEN ?? "" },
    stratum: { type: "string", default: "" },
    mode: { type: "string", default: "always" },
    enforcement: { type: "string", default: process.env.HASHGATE_ENFORCEMENT ?? "enforce" },
    "base-amount": { type: "string", default: "1024" },
    "ai-prefixes": { type: "string" },
    "ai-cost-usd": { type: "string" },
    "max-concurrent": { type: "string", default: "256" },
    "trust-proxy-headers": { type: "boolean", default: false },
    "allow-origin": { type: "string", default: "" },
    "miner-token": { type: "string", default: process.env.HASHGATE_MINER_TOKEN ?? "" },
    location: { type: "string", default: process.env.HASHGATE_LOCATION ?? "" },
    traffic: { type: "boolean", default: true },
    "no-traffic": { type: "boolean", default: false },
    "traffic-rate": { type: "string", default: "3" },
  },
});

const positionalPort = positionals.find((p) => /^\d+$/.test(p));
const resolvedPort = Number(values.port || positionalPort || process.env.PORT || process.env.npm_config_port || "8788");

if (sub === "help" || values.help) {
  console.log(`Usage: hashgate [demo|run|check|miner|sign-policy|connect-origin] [options]

Commands:
  demo                  Start the gate with the built-in demo origin and synthetic console traffic
  run                   Start the gate in front of an origin (default command)
  check                 Check connectivity to --origin or --origin-socket
  miner                 Start the opt-in local Hardware Pass solver bridge on 127.0.0.1:8402
  sign-policy           Print a signed policy using --policy-source and --policy-private-key
  connect-origin        Forward --origin-port to --origin-socket on --ssh-host

Options:
  -p, --port <port>     Listen port (default: 8788, or 8402 for miner; auto-increments if busy)
  -H, --host <host>     Listen address (default: 127.0.0.1)
  --origin <url>        Upstream origin URL to protect (e.g. http://127.0.0.1:3000)
  --origin-socket <path> Unix socket for an SSH-forwarded HTTP origin, instead of --origin
  --origin-port <port>  HTTP port on 127.0.0.1 at the origin host for connect-origin
  --ssh-host <host>     SSH destination for connect-origin (host or user@host)
  --log-dir <path>      Persist rotating access, security, and audit JSONL logs
  --policy-url <url>    Poll a signed policy envelope over HTTPS
  --policy-fleet <name> Expected fleet ID in the signed policy
  --policy-public-key <file> Pinned Ed25519 public key in PEM format
  --policy-state-file <path> Local cache of the last accepted signed policy
  --pay-to <0x00...>    Quai Cyprus-1 payout address (auto-generates .hashgate-wallet.json if omitted)
  --admin-token <tok>   Bearer token for /__hashgate/admin and /__hashgate/stats
  --mode <mode>         Gate policy: always | adaptive (default: always)
  --enforcement <mode>  enforce | observe (default: enforce)
  --base-amount <n>     Standard browser work amount in hashes (default: 1024)
  --ai-prefixes <paths> Comma-separated metered AI routes (exact or child paths)
  --ai-cost-usd <usd>   Assumed cost per denied AI POST for estimates (off by default)
  --location <loc>      Pin node on console globe: "lat,lon[,label]" (e.g. "50.11,8.68,Frankfurt")
  --stratum <host:port> Live Quai StratumX TCP endpoint for share submission
  --trust-proxy-headers Trust X-Forwarded-For / CF-IPCountry / X-JA4-Fingerprint from upstream proxy
  --no-traffic          Disable synthetic background traffic in demo mode
  --traffic-rate <n>    Synthetic demo visitor rate (default: 3)
  -h, --help            Show this help message`);
  process.exit(0);
}

if (sub === "sign-policy") {
  if (!values["policy-source"] || !values["policy-private-key"]) {
    throw new Error("Supply --policy-source and --policy-private-key");
  }
  const envelope = signFleetPolicy(readFileSync(values["policy-source"]), readFileSync(values["policy-private-key"]));
  await new Promise((resolve, reject) => process.stdout.write(envelope, (error) => error ? reject(error) : resolve()));
  process.exit(0);
}

if (sub === "connect-origin") {
  const args = originSshArgs({
    host: values["ssh-host"],
    socket: values["origin-socket"],
    port: Number(values["origin-port"]),
  });
  const ssh = spawn("ssh", args, { stdio: "inherit" });
  const stop = (signal) => ssh.kill(signal);
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  try {
    const [code, signal] = await once(ssh, "exit");
    process.exitCode = code ?? (signal === "SIGINT" ? 130 : 1);
  } finally {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
  }
  process.exit();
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
  console.log(`HashGate Local Hardware Pass listening on ${bridge.url} (loopback only, opt-in pairing)`);
  console.log(`  • Pairing token:    ${bridge.pairingToken} (enter once on trusted HTTPS sites)`);
  console.log(`  • Approved origins: ${allowedOrigins.length ? allowedOrigins.join(", ") : "(none yet — pair interactively via /pair)"}`);
  await new Promise(() => {});
}

if (sub === "check") {
  const socket = values["origin-socket"];
  if (Boolean(values.origin) === Boolean(socket)) {
    throw new Error("Supply exactly one of --origin and --origin-socket");
  }
  const signal = AbortSignal.timeout(5000);
  let status;
  if (socket) {
    const res = await requestPrivateOrigin(validateOriginSocket(socket), { pathname: "/", method: "HEAD", signal });
    res.resume();
    await finished(res);
    status = res.statusCode;
  } else {
    const res = await fetch(values.origin, { signal });
    status = res.status;
    await res.body?.cancel();
  }
  console.log(`Origin ${socket || values.origin} reachable (HTTP ${status})`);
  process.exit(0);
}

const policyOptions = ["policy-url", "policy-fleet", "policy-public-key", "policy-state-file"];
if (policyOptions.some((name) => values[name]) && !policyOptions.every((name) => values[name])) {
  throw new Error("Supply --policy-url, --policy-fleet, --policy-public-key and --policy-state-file together");
}
const fleetPolicy = values["policy-url"] ? {
  url: values["policy-url"],
  fleet: values["policy-fleet"],
  publicKey: readFileSync(values["policy-public-key"]),
  cacheFile: values["policy-state-file"],
} : null;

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
    running = await startHashGateServer({
      host: values.host,
      port: tryPort,
      originUrl: sub === "demo" ? "" : values.origin,
      originSocket: sub === "demo" ? "" : values["origin-socket"],
      fleetPolicy,
      logDir: values["log-dir"],
      payTo: values["pay-to"],
      walletPath: resolvedWalletPath,
      adminToken: values["admin-token"],
      stratumUrl: values.stratum,
      mode: values.mode,
      enforcement: values.enforcement,
      baseAmount: BigInt(values["base-amount"]),
      aiPrefixes: values["ai-prefixes"]?.split(",").map((p) => p.trim()).filter(Boolean),
      aiCostUsd: values["ai-cost-usd"] === undefined ? undefined : Number(values["ai-cost-usd"]),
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

console.log(`HashGate (${fleetPolicy ? "fleet " + fleetPolicy.fleet : values.enforcement + " / policy:" + values.mode}) listening on ${running.url}`);
console.log(`  • Protected site:         ${running.url}/`);
console.log(`  • Admin console:          ${running.url}/__hashgate/dashboard (loopback only)`);
console.log(`  • Signed-in console link: ${running.url}/__hashgate/dashboard#token=${running.adminToken}`);
console.log(`  • Admin bearer token:     ${running.adminToken}`);
console.log(`  • Payout wallet:          ${running.payTo}${running.autoGeneratedWallet ? " (auto-generated Cyprus-1 keypair)" : ""}`);
if (running.walletPath) {
  console.log(`  • Wallet keyfile (0600):  ${running.walletPath}`);
}

let traffic;
if (demoTrafficOn) {
  traffic = startDemoTraffic({
    baseUrl: running.url,
    token: syntheticTrafficToken,
    rate: Math.max(0.2, Math.min(50, Number(values["traffic-rate"]) || 3)),
    mintVoucher: running.mintFastLaneVoucher,
  });
  console.log(`  • Demo traffic:           synthetic visitors from ~50 countries (tagged "synthetic" in the console; --no-traffic to disable)`);
}
let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  await traffic?.stop();
  await running.close();
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
