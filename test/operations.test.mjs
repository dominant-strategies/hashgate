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
import { createProofPassHandler } from "../src/server.mjs";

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
  return createProofPassHandler({ payTo, adminToken, walletPath: "", originUrl: "", stratumUrl: "", ...options });
}

async function directory(t) {
  const dir = await mkdtemp(path.join(tmpdir(), "proofpass-ops-"));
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
  const admin = await request(instance, "/__proofpass/admin", {
    admin: true, method: "POST", headers: { "content-type": "application/json" }, body: '{"enforcement":"enforce"}',
  });
  assert.equal(admin.statusCode, 409);
  const result = await request(instance, "/__proofpass/stats?view=console", { admin: true });
  assert.equal(JSON.parse(result.body).console.fleetPolicy.revision, 1);
  await request(instance, "/?passphrase=private", { headers: { "user-agent": "private" } });
  await instance.close();
  const logs = await readFile(path.join(dir, "proofpass.jsonl"), "utf8");
  const entries = logs.trim().split("\n").map(JSON.parse);
  assert.equal(entries.filter((entry) => entry.type === "audit" && entry.action === "fleet_policy").length, 1);
  assert.equal(entries.filter((entry) => entry.type === "access").length, 2);
  assert.doesNotMatch(logs, /passphrase|user-agent|"ip"|"ua"|"ja4"/);
});

test("durable logs rotate with a fixed file count and keep security event types", async (t) => {
  const dir = await directory(t);
  const file = path.join(dir, "proofpass.jsonl");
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
  const socket = "/run/proofpass/origin.sock";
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
