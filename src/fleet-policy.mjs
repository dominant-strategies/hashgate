import { createPrivateKey, createPublicKey, randomUUID, sign, verify } from "node:crypto";
import { open, rename, unlink } from "node:fs/promises";

const MAX_BYTES = 256 * 1024;
const DOMAIN = "proofpass-fleet-policy-v1\0";

function keyFor(pem, type) {
  const key = type === "private" ? createPrivateKey(pem) : createPublicKey(pem);
  if (key.asymmetricKeyType !== "ed25519") throw new Error("Fleet policy keys must be Ed25519");
  return key;
}

function payloadFrom(bytes) {
  const payload = JSON.parse(bytes);
  if (!payload || typeof payload.fleet !== "string" || !/^[a-zA-Z0-9._-]{1,80}$/.test(payload.fleet) ||
      !Number.isSafeInteger(payload.revision) || payload.revision < 1 ||
      !payload.policy || typeof payload.policy !== "object" || Array.isArray(payload.policy)) {
    throw new Error("Expected a fleet name, positive integer revision, and policy object");
  }
  return payload;
}

function signedBytes(bytes) {
  return Buffer.concat([Buffer.from(DOMAIN), bytes]);
}

export function signFleetPolicy(source, privateKey) {
  const payload = Buffer.from(JSON.stringify(payloadFrom(source)));
  const signature = sign(null, signedBytes(payload), keyFor(privateKey, "private"));
  const envelope = JSON.stringify({ payload: payload.toString("base64url"), signature: signature.toString("base64url") }) + "\n";
  if (Buffer.byteLength(envelope) > MAX_BYTES) throw new Error("Fleet policy exceeds 256 KiB");
  return envelope;
}

function verifyEnvelope(body, publicKey, fleet) {
  if (body.length > MAX_BYTES) throw new Error("Fleet policy exceeds 256 KiB");
  const envelope = JSON.parse(body);
  if (typeof envelope?.payload !== "string" || typeof envelope?.signature !== "string") throw new Error("Invalid signed fleet policy");
  const bytes = Buffer.from(envelope.payload, "base64url");
  const signature = Buffer.from(envelope.signature, "base64url");
  if (signature.length !== 64 || !verify(null, signedBytes(bytes), publicKey, signature)) {
    throw new Error("Invalid fleet policy signature");
  }
  const payload = payloadFrom(bytes);
  if (payload.fleet !== fleet) throw new Error("Fleet policy audience does not match");
  return { ...payload, bytes };
}

async function readCached(file) {
  let handle;
  try {
    handle = await open(file, "r");
    if ((await handle.stat()).size > MAX_BYTES) throw new Error("Cached fleet policy exceeds 256 KiB");
    return await handle.readFile();
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  } finally {
    await handle?.close();
  }
}

async function saveCache(file, body) {
  const next = file + "." + randomUUID() + ".tmp";
  try {
    const handle = await open(next, "wx", 0o600);
    try {
      await handle.writeFile(body);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(next, file);
  } finally {
    await unlink(next).catch(() => {});
  }
}

async function readResponse(response) {
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error("Fleet policy publisher returned HTTP " + response.status);
  }
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return Buffer.concat(chunks, size);
      size += value.byteLength;
      if (size > MAX_BYTES) {
        await reader.cancel();
        throw new Error("Fleet policy exceeds 256 KiB");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
}

export function createFleetPolicy({ url, fleet, cacheFile, publicKey, intervalMs = 30_000, fetchImpl = globalThis.fetch }, prepare) {
  const publisher = new URL(url);
  if (publisher.protocol !== "https:" || publisher.username || publisher.password || publisher.hash) {
    throw new Error("Fleet policy URL must use HTTPS without embedded credentials or a fragment");
  }
  if (typeof fleet !== "string" || !/^[a-zA-Z0-9._-]{1,80}$/.test(fleet) || !cacheFile) {
    throw new Error("Fleet policy needs a fleet name and a cache file");
  }
  if (!Number.isSafeInteger(intervalMs) || intervalMs < 1000 || intervalMs > 86400000) throw new Error("Invalid fleet poll interval");
  const key = keyFor(publicKey, "public");
  const stop = new AbortController();
  let revision = 0;
  let appliedBytes = null;
  let interval;
  let poll;
  let starting;
  let lastError = null;
  let updatedAt = null;

  async function accept(body, cached) {
    const next = verifyEnvelope(body, key, fleet);
    if (next.revision < revision) throw new Error("Fleet policy rollback rejected");
    if (next.revision === revision) {
      if (!next.bytes.equals(appliedBytes)) throw new Error("Fleet revision already has different content");
      return;
    }
    const apply = prepare(next.policy, next.revision);
    if (!cached) await saveCache(cacheFile, body);
    apply();
    revision = next.revision;
    appliedBytes = next.bytes;
    updatedAt = Date.now();
  }

  function refresh() {
    if (stop.signal.aborted) return Promise.resolve(false);
    poll ??= (async () => {
      try {
        const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(5000)]);
        const response = await fetchImpl(publisher, { signal, redirect: "error", cache: "no-store" });
        await accept(await readResponse(response), false);
        lastError = null;
        return true;
      } catch (error) {
        if (!stop.signal.aborted) lastError = String(error.message).slice(0, 160);
        return false;
      }
    })().finally(() => { poll = null; });
    return poll;
  }

  function schedule(delay) {
    if (stop.signal.aborted) return;
    interval = setTimeout(async () => {
      await refresh();
      schedule(intervalMs);
    }, delay);
    interval.unref();
  }

  return {
    start() {
      starting ??= (async () => {
        const cached = await readCached(cacheFile);
        if (stop.signal.aborted) return;
        if (cached) await accept(cached, true);
        else if (!await refresh() && !stop.signal.aborted) throw new Error("No fleet policy available: " + lastError);
        schedule(cached ? 0 : intervalMs);
      })();
      return starting;
    },
    refresh,
    status: () => ({ fleet, revision, updatedAt, lastError }),
    async close() {
      stop.abort();
      clearTimeout(interval);
      await Promise.allSettled([starting, poll]);
    },
  };
}
