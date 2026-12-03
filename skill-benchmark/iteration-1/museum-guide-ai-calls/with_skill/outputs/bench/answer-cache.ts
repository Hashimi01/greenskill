// PROPOSED new file: src/lib/guide/answer-cache.ts (server-side only).
// This copy is the exact code measured by bench/bench-guide.ts.
//
// Same exhibit facts + same question + same model => reuse the answer instead of
// calling the model again. Only successful answers are kept; failures are never
// cached, so a timeout or a refusal is retried by the next visitor as today.
import { createHash } from "node:crypto";
import type { GuideFacts } from "./exhibit-source";
import type { LlmResult } from "./llm";

const TTL_MS = 6 * 60 * 60 * 1000; // 6 h: a curator's edit of the facts changes the key anyway
const MAX_ENTRIES = 500; // bounded memory (a few hundred KB at most)

type Entry = { value: Promise<LlmResult>; expires: number };
const store = new Map<string, Entry>();

/** Case, spaces and final punctuation do not change the question. */
export function normalizeQuestion(q: string): string {
  return q
    .normalize("NFC")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[\s?!.…]+$/u, "")
    .trim();
}

/**
 * Key = hash(model, facts actually sent to the model, normalized question).
 * Hashing the facts (not only the exhibitId) means an edited fact sheet never
 * serves an old answer; hashing also keeps the visitor's text out of the key.
 */
export function answerKey(model: string, facts: GuideFacts | null, question: string): string {
  return createHash("sha256")
    .update(model)
    .update("\u0000")
    .update(JSON.stringify(facts ?? null))
    .update("\u0000")
    .update(normalizeQuestion(question))
    .digest("base64url");
}

/**
 * Returns the cached answer, or calls `ask` once. Identical questions arriving
 * while the first call is still running wait for that same call (a group in
 * front of the same artwork costs 1 call, not 20).
 */
export async function cachedAsk(
  key: string,
  ask: () => Promise<LlmResult>,
): Promise<{ result: LlmResult; hit: boolean }> {
  const now = Date.now();
  const found = store.get(key);
  if (found && found.expires > now) {
    store.delete(key); // refresh LRU position
    store.set(key, found);
    return { result: await found.value, hit: true };
  }

  const value = ask().catch((): LlmResult => ({ ok: false, reason: "error" }));
  store.set(key, { value, expires: now + TTL_MS });
  if (store.size > MAX_ENTRIES) store.delete(store.keys().next().value!);

  const result = await value;
  if (!result.ok && store.get(key)?.value === value) store.delete(key); // never cache a failure
  return { result, hit: false };
}

/** For tests. */
export function clearAnswerCache(): void {
  store.clear();
}
