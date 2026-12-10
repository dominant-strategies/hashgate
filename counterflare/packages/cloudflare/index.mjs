import { createCounterflareNextMiddleware } from "../next/index.mjs";

/**
 * Drop-in Cloudflare Worker fetch handler wrapping an origin behind Counterflare.
 */
export function createCounterflareWorker(config = {}) {
  const gate = createCounterflareNextMiddleware(config);
  const fetchImpl = config.fetchImpl ?? globalThis.fetch;

  return {
    async fetch(request) {
      const decision = await gate(request);
      if (decision instanceof Response) {
        return decision;
      }
      const upstream = await fetchImpl(request);
      if (!decision?.headers) return upstream;
      const headers = new Headers(upstream.headers);
      for (const [k, v] of Object.entries(decision.headers)) headers.set(k, v);
      return new Response(upstream.body, { status: upstream.status, headers });
    },
  };
}
