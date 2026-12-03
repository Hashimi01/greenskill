// Generates the heavy "before" images (8 PNG, 1600x1000) and lets the skill's optimizer produce the "after" ones.
// Synthetic "photos" with real detail (hundreds of shapes + grain), so compression figures stay realistic.
import sharp from "sharp";
import { mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
mkdirSync(here("before/img"), { recursive: true });
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
for (let k = 1; k <= 8; k++) {
  const w = 1600, h = 1000;
  const shapes = Array.from({ length: 600 }, () =>
    `<ellipse cx="${rnd() * w}" cy="${rnd() * h}" rx="${4 + rnd() * 90}" ry="${4 + rnd() * 60}" fill="hsl(${(k * 40 + rnd() * 80) | 0},${(30 + rnd() * 50) | 0}%,${(20 + rnd() * 60) | 0}%)" opacity="${0.3 + rnd() * 0.7}"/>`).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="hsl(${k * 40},30%,15%)"/>${shapes}</svg>`;
  const grain = Buffer.alloc(w * h * 3); for (let i = 0; i < grain.length; i++) grain[i] = 118 + rnd() * 20;
  const g = await sharp(grain, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
  await sharp(Buffer.from(svg)).composite([{ input: g, blend: "overlay" }]).png().toFile(here(`before/img/${k}.png`));
}
execFileSync(process.execPath, [here("../../skills/greenskill-analyser/scripts/optimize-images.mjs"), here("before/img"), here("after/img"), "--width", "640"], { stdio: "inherit" });
