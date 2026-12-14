import test from "node:test";
import assert from "node:assert/strict";
import { proofPassFetch, encodeBase64Json } from "../embedded/proofpass-fetch.mjs";

test("voucher callback requires a matching successful receipt, independently of application status", async () => {
  const offer = { network: "local-hmac", scheme: "channel", asset: "QUAI-LOCAL-VOUCHER",
    amount: "42", extra: { lane: "express", authorizedPopId: "example" } };
  const challenge = encodeBase64Json({ x402Version: 2, accepts: [offer] });
  const receipt = { network: offer.network, success: true, transaction: "id", asset: offer.asset,
    amount: offer.amount, extra: { lane: "express", scheme: "channel", ownerId: "example" } };
  for (const [status, value, expected] of [
    [503, null, 0], [200, "!invalid", 0], [200, { ...receipt, success: false }, 0],
    [200, { ...receipt, amount: "43" }, 0], [200, { ...receipt, extra: {} }, 0],
    [503, receipt, 1], [200, receipt, 1],
  ]) {
    let calls = 0;
    const reply = await proofPassFetch("https://example.org", {}, {
      fastLaneVoucher: "demo",
      onSettled() { calls++; },
      fetch(_url, init) {
        if (!init.headers) return new Response(null, { status: 402, headers: { "payment-required": challenge } });
        return new Response(null, { status, headers: value === null ? {} :
          { "payment-response": typeof value === "string" ? value : encodeBase64Json(value) } });
      },
    });
    assert.equal(reply.status, status);
    assert.equal(calls, expected);
  }
});
