# Conformity with the official GreenSkill challenge

Source: https://www.nuitdelinfo.com/defis/01a21f23-42c9-7c60-89c8-11ec0c8b6ee4, read on 2026-12-03 (HTTP 200, text in the server HTML).

## The official text

**A note on quotes.** Our fetch tool limits verbatim copying to short quotes (125 characters or fewer). So the text below gives **exact quotes** in «…» and marks every **paraphrase** as such. The page itself remains the authoritative text. We invented nothing: when a section is absent from the page, we say so.

| Section of the page | What it says |
|---|---|
| Title | GreenSkill. Partner: **Salvia Développement**, «un éditeur de logiciel français» (property-management software). Theme: Éco-conception |
| Goal | «Le but de ce défi est de produire un ou plusieurs skills d'IA permettant, …» «… de détecter et corriger des structures de code qui provoquent de la surconsommation de ressources» |
| Examples | «le skill permettra de détecter des boucles de concaténation de chaînes au lieu d'un StringBuilder en C#,» «… ou bien des appels en boucle à un service web, etc.» |
| **Target code** | «Le skill visé doit permettre de détecter et corriger les structures du code développé …» «… dans le cadre de la réponse au sujet national.» |
| What a skill is | «Le skill est à prendre au sens de l'IA Claude ; il s'agit d'un ensemble de compétences qu'on décrit à l'IA» «… et qui les stocke sous forme de fichiers, de façon à les réappliquer à chaque fois qu'elle a besoin.» |
| Éléments attendus | *Paraphrase:* the deliverable is an AI skill. Claude activates it when asked to reduce the consumption of a portion of code (wording like «réduis la consommation de …»), or when it is called explicitly. Exact command quoted: «/greenskill-analyser» |
| Prize | «Une seule équipe gagnante», «e-cartes illicado d'une valeur de 600€» |
| Bonus | **None on the page** |
| Evaluation criteria | **None on the page** |
| Deadline / format | **None on the page** (only «L'inscription/désinscription aux défis est fermée.») |

## Each official line → proof → status

| # | Official requirement | Our proof | Status |
|---|---|---|---|
| 1 | «un ou plusieurs skills d'IA», «au sens de l'IA Claude», stored «sous forme de fichiers» | [skills/greenskill-analyser/SKILL.md](skills/greenskill-analyser/SKILL.md) in the official Agent Skills format: frontmatter with `name` + `description` only. The skill-creator validator (`quick_validate`) gives «Skill is valid!» and `claude plugin validate .` gives «✔ Validation passed». Its scripts sit beside it in `scripts/` | ✅ |
| 2 | «détecter … des structures de code qui provoquent de la surconsommation de ressources» | `scripts/scan.mjs`: 20 rules covering memory, CPU, I/O and network, each reported with file:line and its reason. SKILL.md adds checks the scanner cannot do by itself (AI calls, duplicated fetches, fonts…). 8/8 tests, including false-positive tests | ✅ |
| 3 | «… et corriger» | SKILL.md step 3 «Fix»: one finding = one small change, identical behaviour, measured before/after. Fixes applied and measured on the sample ([SAMPLE-REPORT.md](SAMPLE-REPORT.md)). In real code, fixes become proposals to the file's owner, who applies them (grandline: 4 applied; Musée 2046: the guide cache, `bd82184`) | ✅ |
| 4 | Example «appels en boucle à un service web» | `network-in-loop` + `n-plus-1-query` (also behind helper functions). Tour script: 80 → 2 requests; grandline: 21 → 2 SQL queries per list | ✅ |
| 5 | Example «concaténation de chaînes au lieu d'un StringBuilder en C#» | The JS equivalent is covered by `copy-in-loop` (`[...arr, x]`, `+=` copies). **C# itself is not scanned**: our two national projects are JavaScript/TypeScript, and the challenge targets the code of the national subject. SKILL.md's reading step applies to any language, but the automated rules are JS/TS | ⚠️ partial (JS/TS only, by choice) |
| 6 | **«les structures du code développé dans le cadre de la réponse au sujet national»** | **Our national project = Musée 2046 (maurinight/app)**. GreenSkill ran on it: [APP-REPORT.md § Musée 2046](APP-REPORT.md). One real fix was measured on the real route: the guide's AI calls, 50 → 4 model calls (−92 %). Its owner applied it (`bd82184`) and the committed code was re-measured: same −92 % ([proofs/maurinight/guide-f77ff32-bd82184.txt](proofs/maurinight/guide-f77ff32-bd82184.txt)). The page weight measurement is in the same report. The other team's national code (grandline) was also covered: 4 fixes applied and measured | ✅ |
| 7 | Triggered by «réduis la consommation de …» | SKILL.md `description` contains «réduis la consommation de …». Benchmark test case 1 uses exactly that sentence and the skill triggered (below) | ✅ |
| 8 | Triggered by «/greenskill-analyser» | Skill name `greenskill-analyser` → `/greenskill-analyser`. Benchmark test case 2 starts with `/greenskill-analyser src` | ✅ |
| — | Bonus | none on the page | — |

## Method and benchmark (owner's rule: official skills invoked)

- **skill-creator** (`anthropic-skills:skill-creator`) and **writing-skills** (`superpowers-extended-cc:writing-skills`) were invoked with the Skill tool and followed:
  - `quick_validate` is green. It rejected `argument-hint`, which is not in the official spec, so it was removed.
  - The tests are in the official layout: `skills/greenskill-analyser/evals/<case>/` with `prompt.md`, `case.yaml` and `graders/`, readable by `claude plugin eval`.
  - Each case was run **with and without the skill**, in parallel.
  - Grading: scripted where possible (`skill-benchmark/grade.mjs`), and quoted evidence otherwise.
  - Aggregation used `aggregate_benchmark`. The official viewer is [skill-benchmark/iteration-1/review.html](skill-benchmark/iteration-1/review.html).
- **Honest result** ([benchmark.md](skill-benchmark/iteration-1/benchmark.md)):
  - Pass rate: 100 % with the skill and 100 % without. These two cases do not separate the two configurations.
  - The skill costs +51 s and +7.5k tokens per run.
  - The differences are qualitative (notes in benchmark.json). With the skill, the run rejected a false positive of its own scanner, and keyed the cache on the facts and the model so that it never serves a stale answer. Without the skill, the run recommended an outdated model id.
  - **Iteration 2** ([benchmark.md](skill-benchmark/iteration-2/benchmark.md), [review.html](skill-benchmark/iteration-2/review.html)): a harder case, a server with an N+1 hidden behind 2 helpers, plus no compression and no cache.
    - Both configurations scored 4/5 with the same measured results: 141 → 1 SQL execution, 10 → 0 disk reads, JSON 40 357 → 424 B.
    - Both failed the same assertion (`max-age > 0`) for a sound reason: the asset names carry no version hash, so `ETag` + `no-cache` is the right choice. The assertion was too narrow and is kept as written. The lesson went into SKILL.md.
  - **Conclusion:** on targets named in the prompt, the base model already applies these techniques. The added value of the skill (trigger phrases, the measure-first contract, the scanner on a whole repo) still has to be proven on tasks where the target is not named.
- **writing-skills, TDD:** the false positive found on the museum (`console-in-prod` in a test file) was first written as a **failing test**, then fixed in the scanner: 8/8 pass.

## Gaps (what is not done)

1. **Closed: the museum fix is applied and re-measured.** The guide's owner committed it (`bd82184`, branch `chemin`); GreenSkill re-measured the committed code: 50 → 4 model calls, 92.7 → 7.4 KB (−92 %), same answers ([proofs/maurinight/guide-f77ff32-bd82184.txt](proofs/maurinight/guide-f77ff32-bd82184.txt)). It is on the `chemin` branch until the team merges it.
2. **C#** is not scanned automatically (row 5). The challenge targets our national code, which is JS/TS.
3. **The quotes are partial** (tool limit): the full text of «Éléments attendus» should be pasted from the page by a human if a verbatim copy is required.
4. **The benchmark does not separate the two configurations** on its 2 cases (see above): more cases are needed to prove the skill's added value by numbers.
