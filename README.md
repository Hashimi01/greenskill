# GreenSkill: `/greenskill-analyser`

**Défi Salvia Développement, Nuit de l'Info 2026, team maurinight.**

An AI skill that finds the code that wastes resources (network calls in loops, N+1 queries, repeated disk I/O, needless memory copies, heavy images, extra React re-renders, polling, big bundles). It fixes that code **without changing what it does**, and proves each gain with a before/after measurement.

It is triggered by `/greenskill-analyser` or by a sentence such as **«réduis la consommation de la galerie»**.

## Try it in 1 minute

```bash
cd greenskill
npm run demo            # scan the wasteful sample, scan the fixed one, measure both
```

Expected result: 19 findings → 0, and 80 HTTP requests → 2, 3.8 s → 0.1 s, with identical output (see [SAMPLE-REPORT.md](SAMPLE-REPORT.md)).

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
| `sample/` | Deliberately wasteful code (`before/`), its fixed version (`after/`), and a benchmark (`bench.mjs`) |
| [SAMPLE-REPORT.md](SAMPLE-REPORT.md) | Measured report on the sample |
| [APP-REPORT.md](APP-REPORT.md) | Measured report on our museum (maurinight/app) |

`npm i` installs `playwright` and `sharp`, which only `measure` and `optimize-images` need. Run `npx playwright install chromium-headless-shell` once.
