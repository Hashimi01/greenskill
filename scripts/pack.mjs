// Builds dist/greenskill-skill.zip: only the skill folder + a short install README. Zero dependencies
// (a minimal ZIP writer on node:zlib). Usage: npm run pack
import { readdirSync, readFileSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { deflateRawSync, crc32 } from "node:zlib";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const skill = join(root, "skills", "greenskill-analyser");
const outDir = join(root, "dist");
const out = join(outDir, "greenskill-skill.zip");
const { version } = JSON.parse(readFileSync(join(root, ".claude-plugin", "plugin.json"), "utf8"));

const INSTALL = `# GreenSkill ${version}: install the skill

Copy the folder \`greenskill-analyser/\` into one of:
- your project: \`.claude/skills/greenskill-analyser/\` (shared with the team through git)
- all your projects: \`~/.claude/skills/greenskill-analyser/\`

Then in Claude Code: \`/greenskill-analyser\` or «réduis la consommation de …».

The scanner needs only Node 18+. To measure pages in a browser, the project also needs
\`npm i -D playwright @tgwf/co2 sharp && npx playwright install chromium-headless-shell\`.
`;

const walk = (dir) => readdirSync(dir).filter((f) => f !== "evals").flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const files = [
  ...walk(skill).map((p) => ["greenskill-analyser/" + relative(skill, p).split("\\").join("/"), readFileSync(p)]),
  ["README.md", Buffer.from(INSTALL)],
];

// ZIP: local headers + data, then the central directory, then the end record. Fixed DOS date 2026-12-04.
const DOS_TIME = 0, DOS_DATE = ((2026 - 1980) << 9) | (12 << 5) | 4;
const locals = [], centrals = [];
let offset = 0;
for (const [name, data] of files) {
  const nameBuf = Buffer.from(name, "utf8");
  const comp = deflateRawSync(data, { level: 9 });
  const crc = crc32(data);
  const head = Buffer.alloc(30);
  head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6); head.writeUInt16LE(8, 8);
  head.writeUInt16LE(DOS_TIME, 10); head.writeUInt16LE(DOS_DATE, 12); head.writeUInt32LE(crc, 14);
  head.writeUInt32LE(comp.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(nameBuf.length, 26);
  locals.push(head, nameBuf, comp);
  const cen = Buffer.alloc(46);
  cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(0x0800, 8);
  cen.writeUInt16LE(8, 10); cen.writeUInt16LE(DOS_TIME, 12); cen.writeUInt16LE(DOS_DATE, 14); cen.writeUInt32LE(crc, 16);
  cen.writeUInt32LE(comp.length, 20); cen.writeUInt32LE(data.length, 24); cen.writeUInt16LE(nameBuf.length, 28);
  cen.writeUInt32LE(offset, 42);
  centrals.push(cen, nameBuf);
  offset += 30 + nameBuf.length + comp.length;
}
const cdSize = centrals.reduce((n, b) => n + b.length, 0);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
end.writeUInt32LE(cdSize, 12); end.writeUInt32LE(offset, 16);

mkdirSync(outDir, { recursive: true });
const zip = Buffer.concat([...locals, ...centrals, end]);
writeFileSync(out, zip);
console.log(`dist/greenskill-skill.zip: ${files.length} files, ${(zip.length / 1024).toFixed(1)} KB`);
for (const [name] of files) console.log(`  ${name}`);
