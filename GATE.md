# GATE: GreenSkill (non-UI project), with proof for each box

## Official item (Salvia)
- [x] **One AI skill** that scans the national project's code and finds then fixes resource-hungry structures: memory, CPU, I/O, network calls in loops.
  Proof: `skills/greenskill-analyser/SKILL.md` (frontmatter `name: greenskill-analyser`; triggered by `/greenskill-analyser` or «réduis la consommation de …»).
- [x] **Run on the national project's code**: grandline (4 real fixes, measured) and maurinight (sober, justified). Proof: `APP-REPORT.md`, `proofs/grandline/`.

## Bonuses we added (not required)
- [x] Measured before/after on the sample. Proof: `SAMPLE-REPORT.md`, `proofs/demo-output.txt`.
  - Tour script: 80 → 2 requests, 3.75 s → 0.09 s, 40 → 0 file reads, identical output.
  - Gallery page: 35.5 MB → 227 KB, 23 → 11 requests, LCP −65 to −75 % depending on the run.
- [x] Measured before/after on real code (grandline):
  - `/api/exhibitions`: 21 → 2 SQL queries, −50 % time, identical output.
  - First visit: −71 % bytes with gzip.
  - Repeat visit: 50.6 KB → 0.
  - Proof: `APP-REPORT.md`, `proofs/grandline/bench-domain.ts`, `proofs/grandline/bench-transfer.mjs`.
- [x] CO2e per visit, labelled as an estimate, with its formula (CO2.js, SWD v4). Proof: last row of the web table.
- [x] Image optimiser (AVIF/WebP, never overwrites the originals): 3.8 MB → 97 KB. Proof: `scripts/optimize-images.mjs`.
- [x] One commit per step; proposals go to the owner of each path, who applies them.

## Every project
- [x] **Runs from a clean clone in ≤ 3 commands, README followed literally.** We ran `git clone` → `npm i && npx playwright install chromium-headless-shell` → `npm run demo`: it worked on the first try (install 13 s, demo 77 s the first time). Proof: `proofs/clean-clone-demo-output.txt`.
- [x] **Zero errors, tests green.** `npm test` passes 7/7 in the clean clone: the scanner finds every kind of waste, finds nothing on the fixed code, raises no false positive on `useEffect`, and catches the hidden N+1, missing compression and missing cache. The fixed output is identical, and wrong input gives a clear error. No TypeScript in the deliverable (plain ESM; `proofs/grandline/bench-domain.ts` runs through grandline's tsx).
- [x] **Small commits with clear messages; no secret in git.** Check: `git log -p | grep -iE "api[_-]?key|secret|password|sk-"` → empty. No `.env` and no `node_modules` in git.

## Non-UI
- [x] **Works on the first try for a judge**: one command, `npm run demo` (clean-clone proof above).
- [x] **Clear errors (what + fix)** in every script. For example `scan.mjs nope` prints `greenskill: folder not found: nope` and `fix: pass the folder to analyse…`; `measure.mjs` without a server prints `nothing answers at …` and `fix: start the app first…`.
- [x] **Measured proof**: the before/after tables above, from command output.

## Submission
- [x] **Short demo video (≤ 60 s)**: `video/greenskill-demo.webm`, about 15 s. It replays the real output of `npm run demo` (`npm run record` re-creates it).
- [ ] Submitted on the platform before 07:30: **the owner does it** (no account creation or publishing on our side).

## Still to do
- Re-measure grandline once b5 has applied the `green:` commits, then add the final table to `APP-REPORT.md`.
