import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { cpus } from "node:os";
import { Readable } from "node:stream";

const standalone = true;
const root = new URL("../", import.meta.url);
const gatewaySource = new URL("src/server.mjs", root);
const clientSource = new URL("embedded/proofpass-fetch.mjs", root);
const { createProofPassHandler } = await import(gatewaySource);
const { proofPassFetch, encodeBase64Json, selectWorkOffer, solveWorkOffer } = await import(clientSource);

const site = "http://site.example";
const headers = { accept: "application/json" };
const payTo = "0x00112233445566778899aabbccddeeff00112233";
const price = "1000000000000000";

function makeGateway(options = {}) {
  return createProofPassHandler({
    payTo, walletPath: "", originUrl: "", stratumUrl: "", demoTraffic: false,
    trustProxyHeaders: false, wafEnabled: false, mode: "always",
    enforcement: "enforce", baseAmount: 8n, channelBasePrice: BigInt(price),
    ...options,
  });
}

// Exercise the production HTTP handler using request and response streams in process.
function transport(gateway) {
  return async (input, init = {}) => {
    const url = new URL(input);
    const req = Object.assign(Readable.from([]), {
      method: "GET", url: url.pathname + url.search, httpVersion: "1.1",
      headers: { ...Object.fromEntries(new Headers(init.headers)), host: url.host },
      socket: { encrypted: url.protocol === "https:", remoteAddress: "127.0.0.1" },
    });
    const responseHeaders = new Headers();
    const res = Object.assign(new EventEmitter(), {
      statusCode: 200, headersSent: false, response: null,
      setHeader(name, value) {
        responseHeaders.delete(name);
        for (const entry of [value].flat()) responseHeaders.append(name, entry);
        return this;
      },
      writeHead(status, values = {}) {
        this.statusCode = status;
        for (const [name, value] of Object.entries(values)) this.setHeader(name, value);
        this.headersSent = true;
        return this;
      },
      end(body) {
        this.response = new Response(body, { status: this.statusCode, headers: responseHeaders });
        this.emit("finish");
        return this;
      },
      destroy(error) { throw error ?? new Error("Response destroyed"); },
    });
    await gateway.handler(req, res);
    assert.ok(res.response, "handler must complete the response");
    return res.response;
  };
}

async function challenge(fetch, url) {
  const response = await fetch(url, { headers });
  assert.equal(response.status, 402);
  return response.json();
}

async function checkIsolation() {
  const a = makeGateway({ ownerId: "site-edge-a", baseAmount: 8n });
  const b = makeGateway({ ownerId: "site-edge-b", baseAmount: 16n });
  const fetchA = transport(a);
  const fetchB = transport(b);
  const url = site + "/api/status";
  const amounts = [];
  for (const fetch of [fetchA, fetchB]) {
    const offer = (await challenge(fetch, url)).accepts.find((item) => item.extra?.lane === "standard");
    amounts.push(Number(offer.amount));
  }
  assert.ok(amounts[0] >= 8 && amounts[0] <= 32);
  assert.equal(amounts[1], 2 * amounts[0]);

  let retry;
  const solved = await proofPassFetch(url, { headers }, {
    fetch(input, init) {
      if (new Headers(init.headers).has("payment-signature")) retry = init;
      return fetchA(input, init);
    },
  });
  assert.equal(solved.status, 200);
  assert.ok(retry);
  const [sameEdge, otherEdge] = await Promise.all([fetchA(url, retry), fetchB(url, retry)]);
  const ownProof = await proofPassFetch(url, { headers }, { fetch: fetchB });
  assert.equal(sameEdge.status, 402);
  assert.equal(otherEdge.status, 402);
  assert.equal(ownProof.status, 200);
  assert.equal(a.stats.proofsSettled, 1);
  assert.equal(b.stats.proofsSettled, 1);
  return { meteredWorkTargets: amounts, freshProofsAccepted: 2, sameEdgeReplay: 402, otherEdgeRetry: 402 };
}

async function checkCapacity() {
  const originEntered = Promise.withResolvers();
  const releaseOrigin = Promise.withResolvers();
  const losersArrived = Promise.withResolvers();
  let rejected = 0;
  let originCalls = 0;
  let peak = 0;
  let active = 0;
  const gateway = makeGateway({
    maxOriginConcurrent: 1, trustedReserveSlots: 0, expressReserveSlots: 0,
    async customOriginHandler(_req, res, _url, _body, extra) {
      originCalls++;
      peak = Math.max(peak, ++active);
      originEntered.resolve();
      try {
        await releaseOrigin.promise;
        res.writeHead(200, { ...extra, "content-type": "application/json" });
        res.end("{}");
      } finally {
        active--;
      }
    },
  });
  const fetch = transport(gateway);
  const url = site + "/api/limited";
  const offer = await challenge(fetch, url);
  const accepted = offer.accepts.find((item) => item.scheme === "channel");
  assert.ok(accepted);
  const attempts = Array.from({ length: 8 }, (_, index) => {
    const voucher = gateway.mintFastLaneVoucher("paper-" + index, price);
    const payload = { x402Version: 2, resource: offer.resource, accepted, payload: { voucher } };
    return { headers: { ...headers, "payment-signature": Buffer.from(JSON.stringify(payload)).toString("base64") } };
  });
  const race = attempts.map(async (request) => {
    const response = await fetch(url, request);
    if (response.status === 503 && ++rejected === 7) losersArrived.resolve();
    return { request, response };
  });
  const timeout = setTimeout(() => { releaseOrigin.resolve(); losersArrived.reject(new Error("Unexpected race outcome")); }, 5000);
  try {
    await Promise.all([originEntered.promise, losersArrived.promise]);
    assert.equal(gateway.stats.vouchersSettled, 1);
    assert.equal(originCalls, 1);
  } finally {
    clearTimeout(timeout);
    releaseOrigin.resolve();
  }
  const responses = await Promise.all(race);
  const deferred = responses.filter(({ response }) => response.status === 503);
  const completed = responses.filter(({ response }) => response.status === 200);
  assert.equal(completed.length, 1);
  assert.equal(deferred.length, 7);
  for (const { request, response } of deferred) {
    assert.equal(response.headers.has("payment-response"), false);
    assert.equal((await fetch(url, request)).status, 200);
  }
  assert.equal((await fetch(url, completed[0].request)).status, 402);
  assert.equal(peak, 1);
  assert.equal(originCalls, 8);
  assert.equal(gateway.stats.vouchersSettled, 8);
  return { contenders: 8, initialAccepted: 1, initialCapacityRejections: 7, successfulIdenticalRetries: 7, acceptedVoucherReplay: 402, peakOriginConcurrency: peak };
}

async function workRetry(fetch, url) {
  const required = await challenge(fetch, url);
  const accepted = selectWorkOffer(required);
  const { solution } = await solveWorkOffer(accepted);
  const signature = encodeBase64Json({
    x402Version: 2, resource: required.resource, accepted, payload: { solution },
  });
  return { ...headers, "payment-signature": signature };
}

function cookies(response) {
  return response.headers.getSetCookie().map(value => value.split(";")[0]).join("; ");
}

// Hold the only origin lease independently of the client whose retry we observe.
async function checkWorkCapacity(interactive, polls = 0) {
  let now = Date.now();
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  const calls = [];
  const gateway = makeGateway({
    maxOriginConcurrent: 1, trustedReserveSlots: 0, expressReserveSlots: 0,
    bypassPrefixes: ["/static/"],
    nowFn: () => now,
    async customOriginHandler(_req, res, url, _body, extra) {
      calls.push(url.pathname);
      if (url.pathname === "/static/ready") {
        entered.resolve();
        await release.promise;
      }
      res.writeHead(200, extra);
      res.end("{}");
    },
  });
  const fetch = transport(gateway);
  const url = site + (interactive ? "/docs" : "/api/limited");
  async function queueDepth() {
    const result = await fetch(site + "/__proofpass/stats?view=console", {
      headers: { ...headers, authorization: "Bearer " + gateway.adminToken },
    });
    assert.equal(result.status, 200);
    return (await result.json()).console.waitingRoom.queueDepth;
  }
  let paid;
  let callbackCount = 0;
  const busy = fetch(site + "/static/ready", { headers });
  let hold;
  try {
    await Promise.race([entered.promise, busy.then(() => assert.fail("expected held origin lease"))]);
    hold = await proofPassFetch(url, { headers }, {
      fetch(input, init) {
        const sent = new Headers(init.headers);
        if (sent.has("payment-signature")) paid = Object.fromEntries(sent);
        return fetch(input, init);
      },
      onSettled() { callbackCount++; },
    });
    assert.ok(paid);
    assert.equal(hold.status, 503);
    assert.equal(hold.headers.has("payment-response"), interactive);
    assert.equal(callbackCount, Number(interactive));
    assert.equal(gateway.stats.proofsSettled, Number(interactive));
    assert.match(cookies(hold), /x402_queue=/);
    assert.equal(cookies(hold).includes("x402_access="), interactive);
    assert.ok(hold.headers.has("payment-required"));
    for (let i = 0; i < polls; i++) {
      now += 3000;
      const poll = await fetch(url, { headers: { ...paid, cookie: cookies(hold) } });
      assert.equal(poll.status, 503);
      assert.equal(poll.headers.has("payment-response"), false);
      assert.equal((await poll.json()).queuePosition, 1);
    }
    assert.deepEqual(calls, ["/static/ready"]);
  } finally {
    release.resolve();
    assert.equal((await busy).status, 200);
  }
  const depthBefore = await queueDepth();
  assert.equal(depthBefore, 1);
  const retried = await fetch(url, { headers: {
    ...(interactive ? { accept: "text/html" } : paid), cookie: cookies(hold),
  } });
  const expired = polls * 3 >= 20;
  assert.equal(retried.status, expired ? 402 : 200);
  assert.equal(gateway.stats.proofsSettled, expired ? 0 : 1);
  assert.equal(gateway.stats.cookiePasses, Number(interactive));
  assert.deepEqual(calls, expired ? ["/static/ready"] : ["/static/ready", new URL(url).pathname]);
  const depthAfter = await queueDepth();
  assert.equal(depthAfter, Number(expired));
  let recovery = null;
  if (expired) {
    const refreshed = await proofPassFetch(url, { headers: { ...headers, cookie: cookies(hold) } }, { fetch });
    assert.equal(refreshed.status, 200);
    assert.equal(gateway.stats.proofsSettled, 1);
    assert.equal(await queueDepth(), 0);
    recovery = { refreshedStatus: refreshed.status, depthAfterRefresh: 0 };
  }
  return {
    status: hold.status, settledWhileQueued: hold.headers.has("payment-response"),
    sdkSettledCallbacksWhileQueued: callbackCount,
    queueDepthBeforeRetry: depthBefore, queueDepthAfterRetry: depthAfter,
    retryWith: interactive ? "grant and queue cookies" : "same work signature and queue cookie",
    recovery, elapsedSeconds: polls * 3, retryStatus: retried.status, totalSettlements: gateway.stats.proofsSettled,
  };
}

// Simulate the interstitial's fetch followed by a top-level navigation.
async function checkNavigation() {
  const calls = [];
  const gateway = makeGateway({
    customOriginHandler(req, res, url, _body, extra) {
      calls.push([req.method, url.pathname, req.headers.accept]);
      res.writeHead(200, extra);
      res.end("OK");
    },
  });
  const fetch = transport(gateway);
  const url = site + "/docs";
  const paid = await fetch(url, { headers: await workRetry(fetch, url) });
  assert.equal(paid.status, 200);
  const navigation = await fetch(url, { headers: { accept: "text/html", cookie: cookies(paid) } });
  assert.equal(navigation.status, 200);
  assert.equal(gateway.stats.proofsSettled, 1);
  assert.deepEqual(calls, [["GET", "/docs", "application/json"], ["GET", "/docs", "text/html"]]);
  return { settlements: gateway.stats.proofsSettled, originCalls: calls };
}

// Serialize only the documented HTTP/1.1 fields, excluding automatic server and transport framing.
async function measureWire() {
  const gateway = makeGateway({
    ownerId: "pp-edge", baseAmount: 1024n, maxNavigationsPerGrant: 1,
    customOriginHandler(_req, res, _url, _body, extra) {
      res.writeHead(200, extra);
      res.end("ok");
    },
  });
  const url = "https://site.example/docs";
  const fetch = transport(gateway);
  const nav = { accept: "text/html", "user-agent": "ProofPassFixture/1" };
  const bytes = (text) => Buffer.byteLength(text);
  const lines = (fields) => [...new Headers(fields)].map(([k, v]) => k + ": " + v + "\r\n").join("");
  let challengeBytes, retryBytes, bodyBytes, offerBytes;
  const paid = await proofPassFetch(url, { headers: nav }, {
    fetch: async (input, init) => {
      const res = await fetch(input, init);
      if (res.status === 402) {
        bodyBytes = (await res.clone().arrayBuffer()).byteLength;
        const offer = res.headers.get("payment-required");
        offerBytes = bytes(offer);
        const { accepts } = JSON.parse(Buffer.from(offer, "base64"));
        assert.equal(accepts[0].amount, "1024");
        assert.equal(res.headers.get("cache-control"), "private, no-store");
        assert.equal(res.headers.get("vary"), "Accept, Cookie, Payment-Signature");
        challengeBytes = bytes("HTTP/1.1 402 Payment Required\r\n" + lines(res.headers) + "\r\n") + bodyBytes;
      } else {
        retryBytes = bytes("GET /docs HTTP/1.1\r\nhost: site.example\r\n" + lines(init.headers) + "\r\n");
      }
      return res;
    },
  });
  assert.equal(paid.status, 200);
  const grant = paid.headers.get("set-cookie");
  assert.match(grant, /; Secure(?:;|$)/);
  const cookie = grant.split(";")[0];
  const grantBytes = bytes(lines({ "set-cookie": grant, "payment-response": paid.headers.get("payment-response") }));
  const cookieBytes = bytes(lines({ cookie }));
  const use = () => fetch(url, { headers: { ...nav, cookie } });
  assert.equal((await use()).status, 200);
  assert.equal((await use()).status, 429);
  const plain = await fetch(site + "/docs", { headers: { "x-forwarded-proto": "https" } });
  const offer = (await plain.json()).accepts[0];
  assert.equal(offer.amount, "1024");
  await gateway.close();
  return { challengeBytes, bodyBytes, offerBytes, retryBytes, grantBytes, cookieBytes };
}


const independentGateways = await checkIsolation();
const races = [];
for (let i = 0; i < 32; i++) races.push(await checkCapacity());
assert.ok(races.every((race) => JSON.stringify(race) === JSON.stringify(races[0])));
console.log(JSON.stringify({
  transport: "in-process production HTTP handler",
  profile: "quai/scrypt-v1",
  voucherSettlement: "local-hmac simulation",
  node: process.version,
  cpu: cpus()[0]?.model,
  source: standalone ? "proofpass" : "antiflare/proofpass",
  gatewaySourceSha256: createHash("sha256").update(readFileSync(gatewaySource)).digest("hex"),
  clientSourceSha256: createHash("sha256").update(readFileSync(clientSource)).digest("hex"),
  independentGateways,
  http1Fixture: await measureWire(),
  standardBrowserAtCapacity: await checkWorkCapacity(true),
  meteredApiAtCapacity: await checkWorkCapacity(false),
  meteredApiAfterExpiry: await checkWorkCapacity(false, 7),
  simulatedNavigation: await checkNavigation(),
  voucherRace: { repetitions: races.length, perRepetition: races[0] },
}, null, 2));
