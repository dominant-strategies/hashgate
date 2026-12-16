// Local work policy. Keep this in sync with internal/adaptive/pressure.go.
import { createHmac, randomBytes } from "node:crypto";

export const DEFAULT_AI_PREFIXES = [
  "/api/ai", "/api/chat", "/api/generate", "/v1/chat/completions", "/v1/responses", "/v1/messages", "/v1/embeddings",
];
export const LEVELS = [12, 24, 48, 96];

export function createAdmission({ aiPrefixes, aiCostUsd }) {
  if (!Array.isArray(aiPrefixes) || aiPrefixes.some((p) => typeof p !== "string" || !/^\/[^/?#\s][^?#\s]*$/.test(p))) {
    throw Error("Expected absolute AI route prefixes, for example /api/chat");
  }
  const paths = [...new Set(aiPrefixes.map((p) => p.replace(/\/+$/, "")))];
  if (typeof aiCostUsd !== "number" || !Number.isFinite(aiCostUsd) || aiCostUsd < 0 || aiCostUsd > 1e6) {
    throw Error("AI cost per request must be a finite USD amount from 0 to 1000000");
  }
  const isAI = (path) => paths.some((p) => path === p || path.startsWith(p + "/"));
  const secret = randomBytes(32);
  const records = new Map();
  const counters = {
    verificationFailures: 0, invalidProofs: 0, staleOffers: 0, replays: 0,
    browserEscalations: 0, apiEscalations: 0, stepUps: 0,
    shortPasses: 0, earnedRenewals: 0, aiDenied: 0,
  };

  // A source changing user agent or discarding a cookie keeps its recent history.
  // Retain only keyed digests. Evict an old entry in O(1) at the hard cap.
  function pressure(host, ip, route, nowSec, add = 0) {
    const key = createHmac("sha256", secret).update(JSON.stringify([host, ip, route])).digest("hex");
    const prev = records.get(key);
    const tick = Math.floor(nowSec / 2);
    const points = Math.min(96, Math.max(0, (prev?.points ?? 0) - Math.max(0, tick - (prev?.tick ?? tick))) + add);
    if (prev) records.delete(key);
    if (points > 0) {
      if (records.size >= 8192) records.delete(records.keys().next().value);
      records.set(key, { points, tick });
    }
    return LEVELS.filter((threshold) => points >= threshold).length;
  }

  function denied(path, route, method, enforce, synthetic) {
    if (enforce && !synthetic && route === "metered_api" && method === "POST" && isAI(path)) counters.aiDenied++;
  }

  // Expired offers are useful diagnostics, but ordinary latency is not a strike.
  function failure(reason, path, route, method, enforce, synthetic) {
    if (!reason) return 1;
    if (reason === "work_step_up") {
      counters.stepUps++;
      return 0;
    }
    counters.verificationFailures++;
    if (reason === "invalid_work_stale") {
      counters.staleOffers++;
      return 0;
    }
    if (/^invalid_(work_settled|work_conflict|channel_replayed)$/.test(reason)) counters.replays++;
    else counters.invalidProofs++;
    denied(path, route, method, enforce, synthetic);
    return 8;
  }

  function report() {
    return {
      ...counters, aiPrefixes: paths, aiCostUsd: aiCostUsd || null,
      estimatedAvoidedUsd: aiCostUsd ? counters.aiDenied * aiCostUsd : null,
    };
  }
  return { pressure, counters, failure, denied, report, isAI };
}
