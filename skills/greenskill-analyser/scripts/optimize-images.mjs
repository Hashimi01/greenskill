#!/usr/bin/env node
// Converts heavy images to AVIF + WebP at a max display width. Writes NEXT TO a target folder, never over originals.
// Usage: node scripts/optimize-images.mjs <srcDir> <outDir> [--width 1200]
import sharp from "sharp";
import { readdirSync, statSync, mkdirSync, existsSync } from "node:fs";
import { join, relative, dirname, parse } from "node:path";

const [src, out] = process.argv.slice(2);
const wi = process.argv.indexOf("--width");
const WIDTH = wi > 0 ? Number(process.argv[wi + 1]) : 1200;
const fail = (what, fix) => { console.error(`greenskill: ${what}
  fix: ${fix}`); process.exit(1); };
if (!src || !out) fail("missing folders", "node optimize-images.mjs <images folder> <output folder> [--width 1200]");
if (!existsSync(src)) fail(`folder not found: ${src}`, "pass the folder that holds the images, e.g. ./public");

const walk = (d, a = []) => { for (const n of readdirSync(d)) { const p = join(d, n); statSync(p).isDirectory() ? walk(p, a) : a.push(p); } return a; };
let before = 0, after = 0;
console.log("| Image | Before | AVIF | WebP |\n|---|---|---|---|");
for (const f of walk(src).filter((f) => /\.(png|jpe?g|gif|bmp|webp)$/i.test(f))) {
  const rel = relative(src, f), { dir, name } = parse(rel);
  mkdirSync(join(out, dir), { recursive: true });
  const base = join(out, dir, name);
  const img = sharp(f).resize({ width: WIDTH, withoutEnlargement: true });
  const avif = await img.clone().avif({ quality: 55 }).toFile(base + ".avif");
  const webp = await img.clone().webp({ quality: 75 }).toFile(base + ".webp");
  const s = statSync(f).size; before += s; after += avif.size;
  console.log(`| ${rel.replaceAll("\\", "/")} | ${(s / 1024).toFixed(0)} KB | ${(avif.size / 1024).toFixed(0)} KB | ${(webp.size / 1024).toFixed(0)} KB |`);
}
console.log(`\nTotal: ${(before / 1024).toFixed(0)} KB -> ${(after / 1024).toFixed(0)} KB AVIF (-${before ? Math.round((1 - after / before) * 100) : 0} %)`);
