import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { EventEmitter } from "node:events";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable, Writable } from "node:stream";
import { finished } from "node:stream/promises";
import test from "node:test";
import { createDurableLogs } from "../src/durable-logs.mjs";
import { createFleetPolicy, signFleetPolicy } from "../src/fleet-policy.mjs";
import { originSshArgs } from "../src/private-origin.mjs";
import { encodeBase64Json, selectWorkOffer, solveWorkOffer } from "../embedded/hashgate-fetch.mjs";
import { createAdmission } from "../src/admission.mjs";
import { createHashGateHandler, inspectWaf } from "../src/server.mjs";

const payTo = "0x00112233445566778899aabbccddeeff00112233";
const adminToken = "test-operations-admin-token";
const policy = {
  enforcement: "enforce",
  mode: "always",
  wafEnabled: true,
  maxReqPerMin: 30,
  bypassPrefixes: [],
  disabledWafRules: [],
  accessRules: [],
};

function edge(options = {}) {
  return createHashGateHandler({ payTo, adminToken, walletPath: "", originUrl: "", stratumUrl: "", ...options });
}

async function directory(t) {
  const dir = await mkdtemp(path.join(tmpdir(), "hashgate-ops-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

async function request(instance, url, { method = "GET", headers = {}, body, admin = false } = {}) {
  const req = Object.assign(Readable.from(body ? [Buffer.from(body)] : []), {
    method, url, httpVersion: "1.1",
    headers: { host: "site.example", accept: "application/json", ...headers,
      ...(admin ? { authorization: "Bearer " + adminToken } : {}) },
    socket: { remoteAddress: "127.0.0.1" },
  });
  const chunks = [];
  const res = Object.assign(new Writable({
    write(chunk, _encoding, callback) { chunks.push(chunk); callback(); },
  }), {
    statusCode: 200, headersSent: false, headers: {},
    setHeader(key, value) { this.headers[key.toLowerCase()] = value; return this; },
    writeHead(status, values = {}) {
      this.statusCode = status;
      for (const [key, value] of Object.entries(values)) this.setHeader(key, value);
      this.headersSent = true;
      return this;
    },
  });
  await instance.handler(req, res);
  await finished(res);
  assert.ok(res.headersSent);
  res.body = Buffer.concat(chunks);
  return res;
}

function signingFixture() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  function envelope(revision, changes = {}, fleet = "sample", key = privateKey) {
    return signFleetPolicy(JSON.stringify({ fleet, revision, policy: { ...policy, ...changes } }), key);
  }
  return { publicKey, privateKey, envelope };
}

test("signed fleet revisions reject replay and boot from durable cache", async (t) => {
  const cacheFile = path.join(await directory(t), "policy.json");
  const { publicKey, envelope } = signingFixture();
  let response = envelope(1);
  let revision;
  const options = {
    cacheFile, publicKey, url: "https://updates.example/policy.json", fleet: "sample", fetchImpl: async (url, init) => {
      assert.equal(url.protocol, "https:");
      assert.equal(init.redirect, "error");
      if (!response) throw new Error("publisher unavailable");
      return new Response(response);
    },
  };
  const prepare = (_policy, next) => () => { revision = next; };
  const fleet = createFleetPolicy(options, prepare);
  t.after(() => fleet.close());
  await fleet.start();
  assert.equal(revision, 1);
  const verified = envelope(3, { maxReqPerMin: 80 });
  response = verified;
  assert.equal(await fleet.refresh(), true);
  assert.equal(revision, 3);
  for (const [invalid, reason] of [
    [envelope(2), /rollback/],
    [envelope(3), /different content/],
    [envelope(4, {}, "site-a"), /audience/],
    [envelope(4, {}, "sample", signingFixture().privateKey), /signature/],
  ]) {
    response = invalid;
    assert.equal(await fleet.refresh(), false);
    assert.match(fleet.status().lastError, reason);
    assert.equal(revision, 3);
  }
  assert.equal(await readFile(cacheFile, "utf8"), verified);
  assert.equal((await stat(cacheFile)).mode & 0o777, 0o600);
  await fleet.close();
  response = null;
  revision = 0;
  const restarted = createFleetPolicy(options, prepare);
  t.after(() => restarted.close());
  await restarted.start();
  assert.equal(revision, 3);
  assert.equal(await restarted.refresh(), false);
  assert.equal(restarted.status().revision, 3);
  const fresh = createFleetPolicy({ ...options, cacheFile: cacheFile + ".missing" }, prepare);
  t.after(() => fresh.close());
  await assert.rejects(fresh.start(), /No fleet policy available/);
});

test("fleet policy governs real admission and writes an audit record", async (t) => {
  const dir = await directory(t);
  const { publicKey, envelope } = signingFixture();
  const instance = edge({
    logDir: dir,
    fleetPolicy: { url: "https://updates.example/policy.json", fleet: "sample", publicKey,
      cacheFile: path.join(dir, "policy.json"), fetchImpl: async () => new Response(envelope(1, { enforcement: "observe" })) },
  });
  t.after(() => instance.close());
  await instance.startFleetPolicy();
  assert.equal((await request(instance, "/")).statusCode, 200);
  const admin = await request(instance, "/__hashgate/admin", {
    admin: true, method: "POST", headers: { "content-type": "application/json" }, body: '{"enforcement":"enforce"}',
  });
  assert.equal(admin.statusCode, 409);
  const result = await request(instance, "/__hashgate/stats?view=console", { admin: true });
  assert.equal(JSON.parse(result.body).console.fleetPolicy.revision, 1);
  await request(instance, "/?passphrase=private", { headers: { "user-agent": "private" } });
  await instance.close();
  const logs = await readFile(path.join(dir, "hashgate.jsonl"), "utf8");
  const entries = logs.trim().split("\n").map(JSON.parse);
  assert.equal(entries.filter((entry) => entry.type === "audit" && entry.action === "fleet_policy").length, 1);
  assert.equal(entries.filter((entry) => entry.type === "access").length, 2);
  assert.doesNotMatch(logs, /passphrase|user-agent|"ip"|"ua"|"ja4"/);
});

test("durable logs rotate with a fixed file count and keep security event types", async (t) => {
  const dir = await directory(t);
  const file = path.join(dir, "hashgate.jsonl");
  const options = { maxFileBytes: 86, files: 2 };
  for (let id = 1; id <= 3; id++) {
    const logs = createDurableLogs(dir, options);
    logs.append("security", { id, kind: "waf_block", path: "/api", ip: "192.0.2.1" });
    await logs.close();
    assert.equal(logs.status().written, 1);
  }
  assert.equal(JSON.parse(await readFile(file)).id, 3);
  assert.deepEqual(JSON.parse(await readFile(file + ".1")), { type: "security", id: 2, kind: "waf_block", path: "/api" });
  await assert.rejects(stat(file + ".2"), { code: "ENOENT" });
});

test("private origin sends an admitted request over the configured Unix socket", async (t) => {
  const socket = "/run/hashgate/origin.sock";
  const headers = { "content-type": "application/json", connection: "x-remove", "x-remove": "request hop" };
  const targets = [];
  let fail = false;
  t.mock.method(http, "request", (options, callback) => {
    const upstream = new EventEmitter();
    upstream.end = (body) => {
      targets.push({ options, body });
      queueMicrotask(() => {
        if (fail) return upstream.emit("error", new Error("connection refused"));
        callback(Object.assign(Readable.from([Buffer.from('{"upstream":true}')]), {
          statusCode: 202, headers: { connection: "x-remove", "x-remove": "response hop", "set-cookie": ["a=1", "b=2"] },
        }));
      });
    };
    return upstream;
  });
  assert.throws(() => edge({ originUrl: "http://origin.example", originSocket: socket }), /Choose either/);
  const instance = edge({ enforcement: "observe", originSocket: socket });
  t.after(() => instance.close());
  const result = await request(instance, "/upload?q=1", { method: "POST", body: '{"test":1}', headers });
  assert.equal(result.statusCode, 202);
  assert.equal(targets[0].options.socketPath, socket);
  assert.equal(targets[0].options.path, "/upload?q=1");
  assert.equal(targets[0].options.headers["x-remove"], undefined);
  assert.equal(targets[0].options.headers["content-length"], "10");
  assert.equal(targets[0].body.toString(), '{"test":1}');
  assert.equal(result.headers["x-remove"], undefined);
  assert.deepEqual(result.headers["set-cookie"], ["a=1", "b=2"]);
  fail = true;
  const badGateway = await request(instance, "/");
  assert.equal(badGateway.statusCode, 502);
  assert.equal(JSON.parse(badGateway.body).detail, "upstream_unreachable");
  const ssh = originSshArgs({ socket, host: "edge@example.com", port: 3000 });
  assert.deepEqual(ssh.slice(-4), ["-R", socket + ":127.0.0.1:3000", "--", "edge@example.com"]);
  assert.throws(() => originSshArgs({ socket, host: "-oProxyCommand=other", port: 3000 }), /SSH host/);
});

function protectedEdge(t, options = {}) {
  const gateway = edge({
    baseAmount: 4n, mode: "always", enforcement: "enforce", trustProxyHeaders: true,
    customOriginHandler(_req, res, _url, _body, extra) { res.writeHead(200, extra); res.end("ok"); },
    ...options,
  });
  t.after(() => gateway.close());
  return gateway;
}

const ua = { "user-agent": "ExampleBrowser/1" };
const bad = { ...ua, "payment-signature": "bad" };
const amount = (r) => Number(JSON.parse(r.body).accepts[0].amount);
const report = async (g) => JSON.parse((await request(g, "/__hashgate/stats", { admin: true })).body).admission;
async function solve(response) {
  const { resource, accepts } = JSON.parse(response.body);
  const accepted = selectWorkOffer({ x402Version: 2, resource, accepts });
  const { solution } = await solveWorkOffer(accepted);
  return { ...ua, "payment-signature": encodeBase64Json({ x402Version: 2, resource, accepted, payload: { solution } }) };
}

test("local activity decays, stays bounded, and separates API and browser history", () => {
  const a = createAdmission({ aiPrefixes: [], aiCostUsd: 0 });
  const tier = (at, n = 0) => a.pressure("example.org", "client", "interactive_app", at, n);
  assert.equal(tier(0, 8), 0);
  assert.equal(tier(0, 8), 1);
  assert.equal(tier(0, 8), 2);
  assert.equal(a.pressure("example.org", "client", "metered_api", 0), 0);
  assert.equal(tier(26), 0);
  assert.equal(tier(28, 96), 4);
  assert.equal(tier(220), 0);
  tier(220, 96);
  for (let i = 0; i < 8192; i++) a.pressure("example.org", String(i), "interactive_app", 220, 1);
  assert.equal(tier(220), 0);
});

test("default pricing escalates local failures, respects proxy trust and recovers after quiet time", async (t) => {
  let now = Date.now();
  const g = protectedEdge(t, { baseAmount: 1024n, nowFn: () => now });
  const get = (path, headers = ua) => request(g, path, { headers });
  assert.equal(amount(await get("/")), 1024);
  assert.equal(amount(await get("/", { ...ua, "x-asn-type": "datacenter" })), 2048);
  for (let i = 0; i < 12; i++) {
    const browser = await get("/", bad);
    const api = await get("/api/chat", bad);
    assert.equal(amount(browser), [1024, 2048, 4096][Math.min(i, 2)]);
    assert.equal(amount(api), 1024 * (i < 1 ? 1 : i < 2 ? 2 : i < 5 ? 4 : i < 11 ? 8 : 16));
  }
  assert.equal(amount(await get("/", { ...ua, "x-forwarded-for": "127.0.0.2" })), 1024);
  assert.equal(amount(await get("/api/other", { ...ua, host: "another.example" })), 1024);
  now += 200_000;
  assert.equal(amount(await get("/api/chat")), 1024);
  const direct = protectedEdge(t, { trustProxyHeaders: false });
  assert.equal(amount(await request(direct, "/", { headers: { ...ua, "x-asn-type": "datacenter" } })), 4);
  assert.equal(amount(await request(direct, "/", { headers: { "user-agent": "GPTBot/1.0" } })), 8);
});

test("a fresh signed pass earns renewal after three uses and never pays for metered AI calls", async (t) => {
  let now = Date.now();
  const g = protectedEdge(t, { nowFn: () => now });
  const paid = await solve(await request(g, "/", { headers: ua }));
  const pass = (await request(g, "/", { headers: paid })).headers["set-cookie"];
  assert.match(pass, /HttpOnly; SameSite=Lax; Max-Age=120/);
  const headers = { ...ua, cookie: pass.split(";")[0] };
  assert.equal((await request(g, "/v1/chat/completions", { method: "POST", headers })).statusCode, 402);
  assert.equal((await request(g, "/api/chat", { method: "POST", headers })).statusCode, 402);
  assert.equal((await request(g, "/v1/chat/completions-extra", { headers })).statusCode, 200);
  now += 100_000;
  assert.equal((await request(g, "/", { headers })).headers["set-cookie"], undefined);
  const renewed = (await request(g, "/", { headers })).headers["set-cookie"];
  assert.match(renewed, /Max-Age=600/);
  const claims = (str) => JSON.parse(Buffer.from(str.split("=")[1].split(".")[0], "base64url"));
  assert.equal(claims(renewed).gid, claims(pass).gid);
  assert.equal(claims(renewed).gexp, claims(pass).gexp);
  const elevated = await request(g, "/", { headers: { ...headers, "x-asn-type": "datacenter" } });
  assert.equal(elevated.headers["set-cookie"], undefined);
  assert.equal((await report(g)).earnedRenewals, 1);
  now += 21_000;
  assert.equal((await request(g, "/", { headers })).statusCode, 402);
});

test("an elevated source gets a restricted pass and cannot use adaptive free admission", async (t) => {
  let now = Date.now();
  const g = protectedEdge(t, { nowFn: () => now, mode: "adaptive" });
  assert.equal((await request(g, "/", { headers: ua })).statusCode, 200);
  for (let i = 0; i < 2; i++) await request(g, "/", { headers: bad });
  const initial = await request(g, "/", { headers: ua });
  assert.equal(initial.statusCode, 402);
  const result = await request(g, "/", { headers: await solve(initial) });
  const pass = result.headers["set-cookie"];
  assert.match(pass, /Max-Age=60/);
  now += 50_000;
  for (let i = 0; i < 3; i++) {
    const res = await request(g, "/", { headers: { ...ua, cookie: pass.split(";")[0] } });
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers["set-cookie"], undefined);
  }
});

test("AI estimates are admin-only and exclude first 402s, successful calls, ordinary paths and expired jobs", async (t) => {
  let now = Date.now();
  const g = protectedEdge(t, { nowFn: () => now, publicStats: true, aiCostUsd: 0.025, aiPrefixes: ["/predict/"] });
  const send = (headers = ua) => request(g, "/predict/text", { method: "POST", headers });
  const paid = await solve(await send());
  assert.equal((await send(paid)).statusCode, 200);
  assert.equal((await send(paid)).statusCode, 402);
  now += 30_000;
  assert.equal(JSON.parse((await send(paid)).body).error, "invalid_work_stale");
  await send(bad);
  await request(g, "/predictive", { method: "POST", headers: bad });
  await request(g, "/predict", { headers: bad });
  const a = await report(g);
  assert.equal(a.verificationFailures, 5);
  assert.equal(a.replays, 1);
  assert.equal(a.staleOffers, 1);
  assert.equal(a.invalidProofs, 3);
  assert.equal(a.aiDenied, 2);
  assert.equal(a.estimatedAvoidedUsd, 0.05);
  assert.equal(JSON.parse((await request(g, "/__hashgate/stats?view=console")).body).admission, undefined);
  assert.throws(() => edge({ aiCostUsd: -1 }), /AI cost/);
  assert.throws(() => edge({ aiPrefixes: ["/"] }), /AI route/);
});

test("AI counters skip synthetic traffic and observe mode and require an explicit cost", async (t) => {
  const g = protectedEdge(t, { syntheticTrafficToken: "demo", maxReqPerMin: 1 });
  const post = (headers) => request(g, "/api/ai", { method: "POST", headers });
  await post({ ...bad, "x-hashgate-synthetic": "demo" });
  assert.equal((await report(g)).aiDenied, 0);
  await post(ua);
  assert.equal((await post(ua)).statusCode, 429);
  assert.equal((await report(g)).aiDenied, 1);
  assert.equal((await report(g)).estimatedAvoidedUsd, null);
  const observe = protectedEdge(t, { enforcement: "observe", aiCostUsd: 1 });
  await request(observe, "/api/chat", { method: "POST", headers: bad });
  assert.equal((await report(observe)).aiDenied, 0);
});

test("metered price increases return a new offer without consuming or double counting the previous proof", async (t) => {
  const g = protectedEdge(t, { nowFn: () => 1800000000000 });
  const post = (headers) => request(g, "/api/chat", { method: "POST", headers });
  const signed = await solve(await post(ua));
  await post(bad);
  await post(bad);
  const step = await post(signed);
  assert.equal(JSON.parse(step.body).error, "work_step_up");
  assert.equal(amount(step), 8);
  assert.equal(g.stats.proofsSettled, 0);
  assert.equal((await post(await solve(step))).statusCode, 200);
  const metrics = await report(g);
  assert.equal(metrics.stepUps, 1);
  assert.equal(metrics.verificationFailures, 2);
  assert.equal(metrics.aiDenied, 2);
});

test("a metered waiter keeps its original signed price while newer offers rise", async (t) => {
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  const g = protectedEdge(t, {
    nowFn: () => 1800000000000, maxOriginConcurrent: 1, bypassPrefixes: ["/static/"],
    async customOriginHandler(_req, res, url, _body, extra) {
      if (url.pathname === "/static/hold") { entered.resolve(); await release.promise; }
      res.writeHead(200, extra);
      res.end("ok");
    },
  });
  const signed = await solve(await request(g, "/api/chat", { headers: ua }));
  const hold = request(g, "/static/hold");
  await entered.promise;
  const queued = await request(g, "/api/chat", { headers: signed });
  assert.equal(queued.statusCode, 503);
  const cookie = [queued.headers["set-cookie"]].flat()[0].split(";")[0];
  for (let i = 0; i < 14; i++) await request(g, "/api/chat", { headers: ua });
  release.resolve();
  await hold;
  const retried = await request(g, "/api/chat", { headers: { ...signed, cookie } });
  assert.equal(retried.statusCode, 200);
  assert.equal(g.stats.proofsSettled, 1);
  assert.equal((await report(g)).stepUps, 0);
});

test("request filter forwards ordinary text and still blocks attack patterns", () => {
  const forwarded = [
    "Thanks for the help!\n-- \nSam",
    "Intro\n\n---\n\nNext section",
    "Run npm test -- --watch to keep it open",
    "window.onload = function () { start(); };",
    "img.onerror = () => retry(img);",
  ];
  for (const body of forwarded) assert.equal(inspectWaf("/comment", "", body).blocked, false, body);

  const blocked = [
    ["admin'-- ", "OWASP-942100-SQLI"],
    ["1 -- ", "OWASP-942100-SQLI"],
    ["1) -- x", "OWASP-942100-SQLI"],
    ["1' OR '1'='1", "OWASP-942100-SQLI"],
    ["<img src=x onerror=alert(1)>", "OWASP-941100-XSS"],
    ["<svg/onload=alert(1)>", "OWASP-941100-XSS"],
    ['" onerror="alert(1)', "OWASP-941100-XSS"],
    ["x onload=alert(1)", "OWASP-941100-XSS"],
  ];
  for (const [value, ruleId] of blocked) {
    assert.equal(inspectWaf(`/search?q=${encodeURIComponent(value)}`, "").ruleId, ruleId, value);
    assert.equal(inspectWaf("/comment", "", value).ruleId, ruleId, value);
  }
});
