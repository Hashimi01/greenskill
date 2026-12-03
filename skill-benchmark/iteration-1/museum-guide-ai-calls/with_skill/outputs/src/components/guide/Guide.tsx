"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { MAX_QUESTION_LENGTH, type GuideAnswer } from "@/lib/guide/types";
import { ConfidenceBadge } from "./ConfidenceBadge";
import styles from "./guide.module.css";

type Props = {
  /** Exhibit the visitor is looking at. Without it the guide asks to pick one. */
  exhibitId?: string;
  exhibitTitle?: string;
  /** Home page: the exhibit is not on screen, so the guide names it. */
  featured?: boolean;
};

type Status = "idle" | "loading" | "done" | "network_error";

/** One question box, one clear answer. */
export function Guide({ exhibitId, exhibitTitle, featured = false }: Props) {
  const [question, setQuestion] = useState("");
  const [asked, setAsked] = useState("");
  const [answer, setAnswer] = useState<GuideAnswer | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const abortRef = useRef<AbortController | null>(null);
  const replyRef = useRef<HTMLDivElement>(null);

  // Bring a new answer into view (above a sticky bottom bar, thanks to scroll-margin).
  useEffect(() => {
    if (status === "done") replyRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [status, answer]);
  const ids = { title: useId(), help: useId(), input: useId() };

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const text = question.trim();
    if (!text || status === "loading") return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setAsked(text);
    setStatus("loading");
    setAnswer(null);
    try {
      const res = await fetch("/api/guide", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ exhibitId, question: text }),
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(String(res.status));
      setAnswer((await res.json()) as GuideAnswer);
      setStatus("done");
      setQuestion("");
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      setStatus("network_error");
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Escape" && question) {
      e.preventDefault();
      setQuestion("");
    }
  }

  return (
    <section className={styles.guide} aria-labelledby={ids.title}>
      <h2 id={ids.title} className={styles.title}>
        <GuideMark />
        {exhibitTitle ? "Demandez au guide" : "Le guide"}
      </h2>
      <p id={ids.help} className={styles.sub}>
        {featured && exhibitTitle ? (
          <>
            Première œuvre de la visite&nbsp;: <strong className={styles.featured}>«{exhibitTitle}»</strong>. Le guide
            l&apos;explique et dit quand il n&apos;est pas sûr.
          </>
        ) : (
          <>Il explique {exhibitTitle ? "cette œuvre" : "l'œuvre que vous regardez"} et dit quand il n&apos;est pas sûr.</>
        )}{" "}
        <Link href="/copilote" className={styles.how} prefetch={false}>
          Comment ça marche ?
        </Link>
      </p>

      <form className={styles.form} onSubmit={onSubmit}>
        <label htmlFor={ids.input} className={styles.srOnly}>
          Votre question sur {exhibitTitle ?? "l'œuvre"}
        </label>
        <input
          id={ids.input}
          className={styles.input}
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={onKeyDown}
          maxLength={MAX_QUESTION_LENGTH}
          placeholder="Pourquoi est-ce important ?"
          aria-describedby={ids.help}
          autoComplete="off"
          enterKeyHint="send"
        />
        <button
          type="submit"
          className={styles.send}
          disabled={!question.trim() || status === "loading"}
          aria-label="Demander au guide"
        >
          <SendIcon />
        </button>
      </form>

      {/* Always in the DOM so screen readers announce every change. */}
      <div className={styles.answer} aria-live="polite" aria-busy={status === "loading"}>
        {status === "loading" && (
          <p className={styles.thinking}>
            <span className={styles.dot} aria-hidden="true" />
            Le guide relit la fiche…
          </p>
        )}

        {status === "network_error" && (
          <p className={styles.text}>Le guide ne répond pas pour l'instant. La fiche de l'œuvre reste lisible.</p>
        )}

        {status === "done" && answer && (
          <div className={styles.reply} ref={replyRef}>
            <p className={styles.asked}>
              <span className={styles.srOnly}>Votre question : </span>
              {asked}
            </p>
            <p className={styles.text}>{answer.answer}</p>
            <p className={styles.meta}>
              <ConfidenceBadge confidence={answer.confidence} />
              {answer.mode === "fallback" && <span className={styles.mode}>Réponse sans IA, tirée de la fiche</span>}
            </p>
          </div>
        )}
      </div>
    </section>
  );
}

function GuideMark() {
  return (
    <svg className={styles.mark} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="10.5" fill="none" stroke="currentColor" strokeWidth="1.25" />
      <circle cx="12" cy="12" r="2.25" fill="currentColor" />
    </svg>
  );
}

function SendIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
      <path
        d="M5 12h13M13 6l6 6-6 6"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
