---
tags: [greenskill]
max_turns: 30
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

/greenskill-analyser src

C'est le guide IA de notre musée (Next.js) : le visiteur pose une question sur une œuvre et le serveur appelle le modèle. Ces fichiers appartiennent à une autre équipe, donc ne les modifie pas : écris tes changements comme des propositions dans PROPOSALS.md.

Input files: src/app/api/guide/route.ts, src/lib/guide/llm.ts, src/components/guide/Guide.tsx
