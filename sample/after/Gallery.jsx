// FIXED by GreenSkill: Server Component, one query, optimised images, no polling.
import Image from "next/image";
import { getExhibits } from "@/lib/exhibits";

const listStyle = { display: "grid", gap: 16 };

export default async function Gallery({ ids }) {
  const items = (await getExhibits(ids)).toSorted((a, b) => a.year - b.year);
  return (
    <ul style={listStyle}>
      {items.map((e) => (
        <li key={e.id}>
          <Image src={`/images/${e.id}.avif`} alt={e.title} width={480} height={320} sizes="(max-width: 600px) 100vw, 480px" />
          {e.title}
        </li>
      ))}
    </ul>
  );
}
