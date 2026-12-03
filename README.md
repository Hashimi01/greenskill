# GreenSkill: `/greenskill-analyser`

**Défi Salvia Développement, Nuit de l'Info 2026, team maurinight.**

An AI skill that finds the code that wastes resources (network calls in loops, N+1 queries, repeated disk I/O, needless memory copies, heavy images, extra React re-renders, polling, big bundles). It fixes that code **without changing what it does**, and proves each gain with a before/after measurement.

It is triggered by `/greenskill-analyser` or by a sentence such as **«réduis la consommation de la galerie»**.

**One-page report:** open [report/index.html](report/index.html) in a browser (one 19 KB file, works offline).

[![GreenSkill report: −99 % bytes per visit, 35.5 MB → 227 KB](report/shots/report-1440-fold.png)](report/index.html)

## Try it in 1 minute

```bash
cd greenskill
npm i && npx playwright install chromium-headless-shell   # first time only
npm run demo                                               # about 45 s (75 s the first time: it generates the sample images)
```

You get three short tables:

| Measured on the wasteful sample | Before | After |
|---|---|---|
| Scanner findings | 34 | **0** |
| Tour script: requests / time | 80 / 3.9 s | **2 / 0.1 s** (same output) |
| Gallery page: bytes / LCP | 35.5 MB / 508 ms | **227 KB / 128 ms** |

Details: [SAMPLE-REPORT.md](SAMPLE-REPORT.md).

Then use the skill in Claude Code, from any project:

```bash
claude --plugin-dir path/to/greenskill        # load GreenSkill as a plugin
# or copy it as a project skill:
cp -r path/to/greenskill/skills/greenskill-analyser .claude/skills/
```

In Claude Code, type `/greenskill-analyser src` or write «réduis la consommation de la page d'accueil».

## What's inside

| Path | Role |
|---|---|
| [skills/greenskill-analyser/SKILL.md](skills/greenskill-analyser/SKILL.md) | The skill: the Measure → Detect → Fix → Measure → Report loop, its rules, and the fix for each |
| `skills/greenskill-analyser/scripts/scan.mjs` | Static detector with no dependencies: 20 rules, with file:line and the reason for each finding |
| `skills/greenskill-analyser/scripts/measure.mjs` | Measures a Next.js app: bundle JS/CSS (raw + gzip), images, and per page the requests, bytes, load time, LCP (headless Chromium, cold cache, mobile) |
| `skills/greenskill-analyser/scripts/compare.mjs` | Before/after table from two measurements |
| `skills/greenskill-analyser/scripts/optimize-images.mjs` | Converts images to AVIF/WebP at display width, without overwriting the originals |
| `sample/` | Deliberately wasteful script and web page (`before/`), their fixed versions (`after/`), and `demo.mjs` that measures both |
| [SAMPLE-REPORT.md](SAMPLE-REPORT.md) | Measured report on the sample |
| [APP-REPORT.md](APP-REPORT.md) | Read-only run on the national project: grandline (N+1 21 → 2 queries, −71 % transfer) and maurinight |
| `proofs/` | Benchmarks behind APP-REPORT (read-only, temporary database) + real demo output, incl. from a clean clone |
| `video/greenskill-demo.webm` | 15 s demo video for the submission |
| [GATE.md](GATE.md) | Quality checklist, each box with its proof |

`scan.mjs` needs nothing. Only `measure` and `optimize-images` need `playwright` and `sharp`.
