import { NextResponse } from "next/server";
import { findFacts } from "@/lib/guide/exhibit-source";
import { fallbackAnswer } from "@/lib/guide/fallback";
import { askModel } from "@/lib/guide/llm";
import { allow } from "@/lib/guide/rate-limit";
import { MAX_QUESTION_LENGTH, type GuideAnswer } from "@/lib/guide/types";


// The API key lives only here, in process.env on the server.
// The browser sends { exhibitId, question } and gets back a GuideAnswer: never the key.

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON attendu." }, { status: 400 });
  }

  const { exhibitId, question } = (body ?? {}) as Record<string, unknown>;
  if (typeof question !== "string" || !question.trim()) {
    return NextResponse.json({ error: "Posez une question." }, { status: 400 });
  }
  if (exhibitId !== undefined && typeof exhibitId !== "string") {
    return NextResponse.json({ error: "Œuvre inconnue." }, { status: 400 });
  }

  const q = question.trim().slice(0, MAX_QUESTION_LENGTH);
  const facts = findFacts(exhibitId);

  const clientId = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (!allow(clientId)) {
    return reply(fallbackAnswer(facts, q, "rate_limited"));
  }

  const result = await askModel(facts, q);
  if (!result.ok) return reply(fallbackAnswer(facts, q, result.reason));

  return reply({ answer: result.answer, confidence: result.confidence, mode: "ai", aiCalls: 1 });
}

function reply(answer: GuideAnswer) {
  return NextResponse.json(answer, { headers: { "Cache-Control": "no-store" } });
}
