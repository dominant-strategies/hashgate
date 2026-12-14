import { mkdirSync } from "node:fs";
import { open, rename } from "node:fs/promises";
import path from "node:path";

export function createDurableLogs(directory, { maxFileBytes = 16 * 1024 * 1024, files = 5, maxPendingBytes = 1024 * 1024 } = {}) {
  if (!Number.isSafeInteger(maxFileBytes) || maxFileBytes <= 0 || !Number.isInteger(files) || files < 2 || files > 30 ||
      !Number.isSafeInteger(maxPendingBytes) || maxPendingBytes <= 0) throw new Error("Invalid log retention limits");
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const base = path.join(directory, "proofpass.jsonl");
  let pending = [];
  let bytes = 0;
  let running;
  let timer;
  let closed = false;
  let written = 0;
  let dropped = 0;
  let lastError = null;

  async function write(batch, batchBytes) {
    let file = await open(base, "a", 0o600);
    try {
      const { size } = await file.stat();
      if (size > 0 && size + batchBytes > maxFileBytes) {
        await file.close();
        file = null;
        for (let i = files - 2; i >= 0; i--) {
          await rename(i === 0 ? base : base + "." + i, base + "." + (i + 1)).catch((error) => {
            if (error.code !== "ENOENT") throw error;
          });
        }
        file = await open(base, "a", 0o600);
      }
      await file.writeFile(batch.join(""));
      await file.sync();
    } finally {
      await file?.close();
    }
  }

  function schedule() {
    if (timer || running || closed) return;
    timer = setTimeout(() => {
      timer = null;
      void flush();
    }, 250);
    timer.unref();
  }

  function flush() {
    if (running || !pending.length) return running;
    const batch = pending;
    const batchBytes = bytes;
    pending = [];
    bytes = 0;
    running = write(batch, batchBytes).then(() => {
      written += batch.length;
      lastError = null;
    }, (error) => {
      dropped += batch.length;
      lastError = error.code ?? "write_failed";
    }).finally(() => {
      running = null;
      if (pending.length) schedule();
    });
    return running;
  }

  return {
    append(kind, record) {
      if (closed) return;
      const { ip, query, ua, ja4, ...entry } = record;
      const line = JSON.stringify({ type: kind, ...entry }) + "\n";
      const length = Buffer.byteLength(line);
      if (bytes + length > Math.min(maxFileBytes, maxPendingBytes)) {
        dropped++;
        return;
      }
      pending.push(line);
      bytes += length;
      schedule();
    },
    status: () => ({ written, dropped, pending: pending.length, lastError }),
    async close() {
      closed = true;
      clearTimeout(timer);
      while (running || pending.length) await flush();
    },
  };
}
