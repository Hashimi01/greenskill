// Server-side only: imported by src/app/api/guide/route.ts, never by a client component.
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import type { GuideFacts } from "./exhibit-source";
import { SYSTEM_PROMPT, buildUserMessage } from "./prompt";
import type { Confidence, FallbackReason } from "./types";

export const GUIDE_MODEL = process.env.GUIDE_MODEL ?? "claude-opus-5-5";
const TIMEOUT_MS = 12_000;

const AnswerSchema = z.object({
  answer: z.string(),
  confidence: z.enum(["sure", "unsure", "out_of_scope"]),
});

export type LlmResult =
  | { ok: true; answer: string; confidence: Confidence }
  | { ok: false; reason: FallbackReason };

let client: Anthropic | null = null;

/**
 * Exactly ONE model call per question. No retries (a retry would hide cost
 * and slowness from the visitor); any failure goes to the written fallback.
 * Server-side refusal fallbacks are deliberately not enabled: a refusal
 * also goes to the written fallback, so a question never costs 2 calls.
 */
export async function askModel(facts: GuideFacts | null, question: string): Promise<LlmResult> {
  if (!process.env.ANTHROPIC_API_KEY) return { ok: false, reason: "no_key" };
  client ??= new Anthropic({ timeout: TIMEOUT_MS, maxRetries: 0 });

  try {
    const response = await client.messages.parse({
      model: GUIDE_MODEL,
      max_tokens: 2000,
      output_config: { effort: "low", format: zodOutputFormat(AnswerSchema) },
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: buildUserMessage(facts, question) }],
    });

    if (response.stop_reason === "refusal") return { ok: false, reason: "refusal" };
    const parsed = response.parsed_output;
    if (!parsed || !parsed.answer.trim()) return { ok: false, reason: "invalid_output" };
    return { ok: true, answer: parsed.answer.trim(), confidence: parsed.confidence };
  } catch (error) {
    if (error instanceof Anthropic.APIConnectionTimeoutError) return { ok: false, reason: "timeout" };
    if (error instanceof Anthropic.AuthenticationError) return { ok: false, reason: "no_key" };
    if (error instanceof Anthropic.RateLimitError) return { ok: false, reason: "rate_limited" };
    // Log the class and status only: never the key, never the visitor's question.
    const status = error instanceof Anthropic.APIError ? error.status : undefined;
    console.error("[guide] model call failed", (error as Error)?.name, status ?? "");
    return { ok: false, reason: "error" };
  }
}
