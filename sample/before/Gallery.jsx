"use client";
// DELIBERATELY WASTEFUL React component (scanned, not run).
import { useEffect, useState } from "react";
import _ from "lodash";

export default function Gallery({ ids }) {
  const [items, setItems] = useState([]);
  useEffect(() => {
    // no dependency array: runs after EVERY render, and setItems triggers another render
    Promise.all(ids.map((id) => fetch(`/api/exhibits/${id}`).then((r) => r.json()))).then(setItems);
  });
  useEffect(() => {
    const t = setInterval(() => fetch("/api/visitors").then((r) => r.json()).then(console.log), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <ul style={{ display: "grid", gap: 16 }}>
      {_.sortBy(items, "year").map((e) => (
        <li key={e.id}>
          <img src={`/images/${e.id}.png`} alt={e.title} />
          {e.title}
        </li>
      ))}
    </ul>
  );
}
