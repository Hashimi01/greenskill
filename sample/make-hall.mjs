// Generates sample/before/hall.png: a deliberately heavy PNG (1400x900 noise, about 3.8 MB) that the scanner must
// flag as heavy-image. Generated on demand, not stored in git, so that cloning the repo stays light.
// No dependency: node:zlib only. Same seed, same bytes.
import { deflateSync, crc32 } from "node:zlib";
import { existsSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const HALL = fileURLToPath(new URL("before/hall.png", import.meta.url));

export function makeHall(file = HALL) {
  if (existsSync(file)) return file;
  const w = 1400, h = 900;
  let seed = 7;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    const row = y * (w * 3 + 1); // filter byte 0, then RGB
    for (let i = 1; i <= w * 3; i++) raw[row + i] = (seed = (seed * 16807) % 2147483647) & 255;
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
  writeFileSync(file, Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0)),
  ]));
  return file;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) console.log(`wrote ${makeHall()}`);
