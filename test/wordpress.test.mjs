import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const js = readFileSync(new URL("../wordpress/proofpass/assets/forms.js", import.meta.url), "utf8");
const wasm = readFileSync(new URL("../embedded/solver.wasm", import.meta.url));
const sha = (input) => createHash("sha256").update(input).digest();
const prefix = "ab".repeat(76);
const ticket = "1800000000." + prefix + "." + "b".repeat(64);

// Run the shipped classic script. Capture the fields at the instant of form submission.
function fixture(mode, broken = false) {
  const controls = new Set();
  const requests = [];
  const submissions = [];
  let submit;
  const form = {
    dataset: {},
    addEventListener(name, listener) { if (name === "submit") submit = listener; },
    append(node) { controls.add(node); },
    requestSubmit(button) {
      const event = { submitter: button, preventDefault() { this.defaultPrevented = true; } };
      submit(event);
      if (!event.defaultPrevented) {
        submissions.push({ button, ...Object.fromEntries([...controls].map((c) => [c.name, c.value])) });
      }
    },
  };
  const status = {
    dataset: { mode, proofpass: "login", endpoint: "/ajax", wasm: "/solver.wasm" },
    closest() { return form; },
  };
  vm.runInNewContext(js, {
    WebAssembly, setTimeout, clearTimeout, URLSearchParams, AbortController,
    document: {
      querySelectorAll() { return [status]; },
      createElement() { return { remove() { controls.delete(this); } }; },
    },
    async fetch(url, init) {
      requests.push([url, init.body?.toString()]);
      if (broken) throw Error("offline");
      return { async json() { return { data: { ticket } }; }, async arrayBuffer() { return wasm; } };
    },
  });
  return { requests, submissions, status, controls, send: () => submit({ submitter: "sign-in", preventDefault() {} }) };
}

test("WordPress submits once with the original button and a valid 14-bit SHA-256d answer", async () => {
  const f = fixture("enforce");
  assert.equal(f.requests.length, 0);
  await Promise.all([f.send(), f.send()]);
  assert.deepEqual(f.requests, [["/ajax", "action=proofpass_challenge&form=login"], ["/solver.wasm", undefined]]);
  assert.equal(f.submissions.length, 1);
  const [post] = f.submissions;
  assert.equal(post.button, "sign-in");
  assert.equal(post.proofpass_ticket, ticket);
  assert.match(post.proofpass_answer, /^[a-f0-9]{8}$/);
  const digest = sha(sha(Buffer.from(prefix + post.proofpass_answer, "hex")));
  assert.ok(digest.readUInt16LE(30) < 4);
  assert.equal(f.controls.size, 0);
});

test("WordPress permits failure only in Observe and lets the visitor retry", async () => {
  for (const mode of ["observe", "enforce"]) {
    const f = fixture(mode, true);
    await f.send();
    await f.send();
    assert.equal(f.submissions.length, mode === "observe" ? 2 : 0);
    if (mode === "enforce") assert.match(f.status.textContent, /submit again/);
  }
});
