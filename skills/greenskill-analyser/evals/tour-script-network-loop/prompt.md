---
tags: [greenskill]
max_turns: 30
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

réduis la consommation de src/build-tour.mjs. C'est le script qui construit la visite guidée du musée (40 œuvres). L'API de test locale est dans api/server.mjs : en plus de /exhibits/:id et /rooms/:id, elle accepte /exhibits?ids=1,2,3 et /rooms?ids=1,2. Le résultat de buildTour doit rester exactement le même.

Input files: src/build-tour.mjs, data/labels.json, api/server.mjs
