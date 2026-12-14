(() => {
  "use strict";

  // Bound both the time and the number of trials. Yield between batches on slow devices.
  async function solve(ticket, bytes, signal) {
    if (!/^\d{10}\.[a-f0-9]{152}\.[a-f0-9]{64}$/.test(ticket)) throw Error("Bad ticket");
    const { instance } = await WebAssembly.instantiate(bytes);
    const wasm = instance.exports;
    const ram = new Uint8Array(wasm.memory.buffer);
    const prefix = ticket.split(".")[1].match(/../g);
    ram.set(prefix.map((b) => parseInt(b, 16)), wasm.header_ptr());
    const target = ram.subarray(wasm.target_ptr(), wasm.target_ptr() + 32);
    target.fill(255);
    target[31] = 0;
    target[30] = 3;
    for (let start = 0; start < 262144 && !signal.aborted; start += 2048) {
      const result = wasm.solve_work_batch(0, start, 2048);
      if (result !== 0n) {
        const nonce = new DataView(new ArrayBuffer(4));
        nonce.setUint32(0, Number(result & 0xffffffffn), true);
        return Array.from(new Uint8Array(nonce.buffer), (b) => b.toString(16).padStart(2, "0")).join("");
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    throw Error("Work budget exhausted");
  }

  for (const status of document.querySelectorAll("[data-proofpass]")) {
    const form = status.closest("form");
    if (!form || form.dataset.proofpassReady) continue;
    form.dataset.proofpassReady = "1";
    const config = status.dataset;
    let checking = false;
    let resubmitting = false;
    form.addEventListener("submit", async (event) => {
      if (resubmitting || event.defaultPrevented) return;
      if (typeof form.requestSubmit !== "function" && config.mode === "observe") return;
      event.preventDefault();
      if (checking) return;
      checking = true;
      const controls = [];
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      status.textContent = "Checking your browser…";
      let proceed = config.mode === "observe";
      try {
        const { signal } = controller;
        const [job, bytes] = await Promise.all([
          fetch(config.endpoint, {
            method: "POST", signal, cache: "no-store", credentials: "same-origin",
            body: new URLSearchParams({ action: "proofpass_challenge", form: config.proofpass }),
          }).then((r) => r.json()),
          fetch(config.wasm, { signal, credentials: "same-origin" }).then((r) => r.arrayBuffer()),
        ]);
        const ticket = job.data.ticket;
        const answer = await solve(ticket, bytes, signal);
        for (const [key, value] of Object.entries({ ticket, answer })) {
          const input = document.createElement("input");
          input.type = "hidden";
          input.name = "proofpass_" + key;
          input.value = value;
          form.append(input);
          controls.push(input);
        }
        status.textContent = "Browser check complete.";
        proceed = true;
      } catch {
        status.textContent = proceed ? "" : "Browser check failed. Check your connection and submit again.";
      } finally {
        clearTimeout(timer);
        try {
          if (proceed) {
            resubmitting = true;
            form.requestSubmit(event.submitter ?? undefined);
          }
        } finally {
          resubmitting = checking = false;
          for (const input of controls) input.remove();
        }
      }
    });
  }
})();
