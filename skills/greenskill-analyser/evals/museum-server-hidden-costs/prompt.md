---
tags: [greenskill]
max_turns: 30
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

réduis la consommation de notre serveur (server.mjs) : c'est le serveur du musée, il sert le site (public/) et l'API /api/exhibitions. Garde exactement les mêmes réponses (même JSON, mêmes fichiers) et garde les exports start, handler, listExhibitions et db.

Input files: server.mjs, public/index.html, public/assets/app.js, public/assets/app.css
