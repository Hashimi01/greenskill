"use client";
import { useEffect, useState } from "react";

export function Panel({ lang }: { lang: string }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    // point d'accès pour les mesures : an apostrophe in a comment is not a string
    setN(1);
    /* block comment, no quote here */
  }, [lang]);
  useEffect(() => {
    setN((x) => x + 1);
  });
  return <p>{n}</p>;
}
