"use client";
import { useEffect } from "react";
export function Ok() {
  useEffect(() => {
    window.addEventListener("scroll", () => {}, { passive: true });
  }, []);
  return null;
}
export function Bad() {
  useEffect(() => {
    document.title = "x";
  });
  return null;
}
