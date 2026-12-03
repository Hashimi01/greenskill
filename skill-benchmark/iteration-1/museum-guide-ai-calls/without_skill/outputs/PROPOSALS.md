# Propositions : réduire la consommation du guide IA

Fichiers relus : `src/app/api/guide/route.ts`, `src/lib/guide/llm.ts`, `src/components/guide/Guide.tsx`.
Aucun de ces fichiers n'a été modifié. Les modules importés (`prompt.ts`, `exhibit-source.ts`, `fallback.ts`, `rate-limit.ts`, `types.ts`) n'étaient pas fournis : les points qui en dépendent sont signalés « à vérifier ».

## Ce qui est déjà bien (à garder)

- Un seul appel au modèle par question : `maxRetries: 0`, pas de deuxième appel après un refus, délai max de 12 s.
- Une limite de débit par visiteur est vérifiée **avant** l'appel.
- `effort: "low"`, le client Anthropic est créé une seule fois.
- Côté navigateur : pas de double envoi pendant le chargement, question limitée à `MAX_QUESTION_LENGTH`, `prefetch={false}` sur le lien.

Ce qui coûte encore, c'est surtout **le prix de chaque appel** (le modèle choisi) et **le nombre d'appels** (les questions répétées vont toutes au modèle). C'est là que les propositions ont le plus d'effet.

---

## P1 — Utiliser un modèle plus petit par défaut (gain le plus fort par appel)

`llm.ts` ligne 9 : `GUIDE_MODEL = process.env.GUIDE_MODEL ?? "claude-opus-5-5"`.
Répondre à une question courte à partir d'une fiche d'œuvre ne demande pas le plus gros modèle. Un modèle plus petit coûte beaucoup moins cher par token, répond plus vite et consomme moins d'énergie.

**Sans toucher au code :** définir la variable dans l'environnement de déploiement :

```
GUIDE_MODEL=claude-haiku-4-5
```

**Ou changer la valeur par défaut :**

```diff
-export const GUIDE_MODEL = process.env.GUIDE_MODEL ?? "claude-opus-5-5";
+export const GUIDE_MODEL = process.env.GUIDE_MODEL ?? "claude-haiku-4-5";
```

À vérifier avant de basculer :
- **Compatibilité** : tous les modèles n'acceptent pas tous les paramètres. Envoyer une requête de test avec `output_config.effort` et le format structuré (zod). Si `effort` est refusé, le retirer pour ce modèle. Sinon chaque question renverra une erreur et passera en réponse de secours.
- **Qualité** : passer 20 à 30 vraies questions de visiteurs sur les deux modèles. Comparer surtout le champ `confidence` : le petit modèle doit encore répondre « unsure » quand la fiche ne contient pas l'information.
- Je ne donne pas de chiffres de prix ici : prenez la grille tarifaire actuelle d'Anthropic.

## P2 — Baisser `max_tokens` (de 2000 à environ 500)

Une réponse lue sur un téléphone devant une œuvre tient en quelques phrases. Avec 2000 tokens, une réponse qui s'emballe peut coûter environ 4 fois plus que nécessaire.

```diff
-      max_tokens: 2000,
+      max_tokens: 500,
```

```diff
     if (response.stop_reason === "refusal") return { ok: false, reason: "refusal" };
+    // Réponse coupée : le JSON est incomplet, on passe à la réponse écrite sans faire de 2e appel.
+    if (response.stop_reason === "max_tokens") return { ok: false, reason: "invalid_output" };
```

Limites :
- Ce plafond ne protège que contre les réponses trop longues. Il ne réduit pas la longueur moyenne. Pour la réduire, la consigne de longueur doit être dans `SYSTEM_PROMPT` (par exemple « 3 phrases maximum »). `prompt.ts` n'était pas fourni, donc à vérifier.
- 500 est une estimation. Avant de figer la valeur, regarder `usage.output_tokens` sur de vraies réponses (voir P7) : le plafond doit rester nettement au-dessus de la réponse la plus longue jugée correcte.

## P3 — Mémoriser les réponses aux questions répétées (gain le plus fort en nombre d'appels)

Beaucoup de visiteurs posent la même question sur la même œuvre (« Qui l'a peinte ? », « De quand date-t-elle ? »). Aujourd'hui, chacune déclenche un appel. Proposition : un cache en mémoire côté serveur, avec une clé `exhibitId + question normalisée` et une durée de vie limitée. Seules les réponses `mode: "ai"` sont gardées.

Nouveau fichier proposé `src/lib/guide/answer-cache.ts` :

```ts
import type { GuideAnswer } from "./types";

const TTL_MS = 6 * 60 * 60 * 1000; // 6 h : une fiche corrigée finit par être reprise
const MAX_ENTRIES = 500;
const store = new Map<string, { answer: GuideAnswer; at: number }>();

export function normalizeQuestion(q: string): string {
  return q
    .toLowerCase()
    .replace(/œ/g, "oe").replace(/æ/g, "ae")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function cacheKey(exhibitId: string, q: string) {
  return `${exhibitId}\u0000${normalizeQuestion(q)}`;
}

export function getCached(key: string): GuideAnswer | null {
  const hit = store.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > TTL_MS) { store.delete(key); return null; }
  store.delete(key); store.set(key, hit); // LRU : remis en fin de file
  return hit.answer;
}

export function setCached(key: string, answer: GuideAnswer) {
  store.set(key, { answer, at: Date.now() });
  if (store.size > MAX_ENTRIES) store.delete(store.keys().next().value!);
}
```

Dans `route.ts` :

```diff
   const q = question.trim().slice(0, MAX_QUESTION_LENGTH);
   const facts = findFacts(exhibitId);
+  const key = facts && exhibitId ? cacheKey(exhibitId, q) : null;
+  const cached = key ? getCached(key) : null;
+  if (cached) return reply({ ...cached, aiCalls: 0 });

   const clientId = ...
   if (!allow(clientId)) { ... }

   const result = await askModel(facts, q);
   if (!result.ok) return reply(fallbackAnswer(facts, q, result.reason));

-  return reply({ answer: result.answer, confidence: result.confidence, mode: "ai", aiCalls: 1 });
+  const answer: GuideAnswer = { answer: result.answer, confidence: result.confidence, mode: "ai", aiCalls: 1 };
+  if (key) setCached(key, answer);
+  return reply(answer);
```

Points d'attention :
- La lecture du cache se fait **avant** la limite de débit. Une réponse déjà en cache ne coûte rien, elle n'a donc pas à consommer le quota du visiteur.
- Le texte normalisé des questions reste en mémoire pendant 6 h au maximum. Pour ne pas le garder, utiliser un hachage (`crypto.createHash("sha256")`) comme clé.
- Sur un hébergement serverless (par exemple Vercel), chaque instance a sa propre mémoire, et cette mémoire disparaît quand l'instance s'arrête. Le taux de réussite du cache sera donc plus faible que dans la simulation. Un cache partagé (Redis/KV) ferait mieux, mais c'est un service de plus à gérer.
- Si une fiche est corrigée, ajouter sa version à la clé (si `GuideFacts` en a une). Sinon, attendre la fin de la durée de vie.
- Le champ `aiCalls` sert à l'interface et au suivi ; `aiCalls: 0` indique une réponse venue du cache.

Mesure (simulation, `bench/guide-calls.bench.mjs`) : sur 10 000 questions et 40 œuvres, P3 + P4 évitent **6,5 %** des appels si 20 % des questions sont des questions fréquentes, **33 %** à 50 %, **74 %** à 80 %. Le gain dépend entièrement de la part de questions répétées dans votre musée. Mesurez-la avant de compter dessus.

## P4 — Ne pas appeler le modèle sans fiche d'œuvre (décision produit)

Sans `exhibitId`, `findFacts` renvoie probablement `null` (à vérifier dans `exhibit-source.ts`). Le modèle est alors appelé sans aucune fiche : il paie le prompt complet pour répondre au mieux « hors sujet » ou « pas sûr ». Proposition : renvoyer directement la réponse écrite qui invite à choisir une œuvre.

```diff
   const facts = findFacts(exhibitId);
+  if (!facts) return reply(fallbackAnswer(null, q, "no_exhibit"));
```

À vérifier :
- La raison `"no_exhibit"` n'existe sans doute pas dans `FallbackReason` (`types.ts` non fourni). Il faudrait l'ajouter, avec un texte dans `fallback.ts`.
- **C'est un choix produit.** L'interface dit « Il explique l'œuvre que vous regardez » même sans titre d'œuvre. Si l'équipe veut que le guide réponde aussi à des questions générales, ne pas appliquer P4.

Gain simulé : autant d'appels évités que de questions posées sans œuvre (10 % dans la simulation → 10 % d'appels en moins).

## P5 — Arrêter l'appel au modèle quand le visiteur part

Si le visiteur quitte la page pendant le chargement, le navigateur ferme la requête, mais le serveur continue d'attendre et de payer la réponse du modèle.

`route.ts` → `llm.ts` : transmettre le signal d'annulation de la requête.

```diff
-  const result = await askModel(facts, q);
+  const result = await askModel(facts, q, req.signal);
```

```diff
-export async function askModel(facts: GuideFacts | null, question: string): Promise<LlmResult> {
+export async function askModel(facts: GuideFacts | null, question: string, signal?: AbortSignal): Promise<LlmResult> {
 ...
-    const response = await client.messages.parse({ ... });
+    const response = await client.messages.parse({ ... }, { signal });
   } catch (error) {
+    // L'annulation lève une erreur : personne n'attend la réponse, donc pas de log d'erreur.
+    if (signal?.aborted) return { ok: false, reason: "error" };
     if (error instanceof Anthropic.APIConnectionTimeoutError) ...
```

`Guide.tsx` : annuler la requête quand le composant est retiré de la page.

```diff
+  useEffect(() => () => abortRef.current?.abort(), []);
```

Limite : le gain est petit et incertain. Je n'ai pas pu vérifier si fermer la connexion arrête bien la génération côté API, et donc la facturation, pour un appel sans streaming. Cette proposition passe après P1 à P3.

## P6 — Mettre en cache le prompt système côté API (sous condition)

Si `SYSTEM_PROMPT` est long et identique d'une question à l'autre, le cache de prompt d'Anthropic réduit le coût de cette partie à chaque appel :

```diff
-      system: SYSTEM_PROMPT,
+      system: [{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
```

À vérifier : ce cache ne s'active qu'au-dessus d'une taille minimale de prompt, qui dépend du modèle, et il expire après quelques minutes sans utilisation. Je n'ai pas vu `prompt.ts`. Si le prompt est court, cette ligne n'a aucun effet. Pour savoir si elle marche, regarder `usage.cache_read_input_tokens` dans les réponses (voir P7).

## P7 — Mesurer avant et après (pour prouver les gains)

Aujourd'hui, rien ne montre ce que coûte une question. Proposition : un log par appel, avec des chiffres uniquement, jamais la question ni la clé API :

```diff
+    const u = response.usage;
+    console.info("[guide] usage", GUIDE_MODEL, u.input_tokens, u.output_tokens, u.cache_read_input_tokens ?? 0);
```

Ce log permet de choisir `max_tokens` (P2), de comparer les modèles (P1) et de vérifier si le cache de prompt marche (P6). Combiné au compteur `aiCalls`, il donne aussi le taux de réussite du cache de réponses (P3).

---

## Ordre conseillé

| # | Changement | Effort | Gain attendu | Certitude |
|---|---|---|---|---|
| P1 | Modèle plus petit (variable d'environnement) | Très faible | Fort, sur chaque appel | À valider sur la qualité et la compatibilité des paramètres |
| P7 | Log de `usage` | Très faible | Aucun gain direct, mais permet de mesurer les autres | Sûr |
| P2 | `max_tokens` 500 et cas `max_tokens` | Très faible | Limite les réponses trop longues | Sûr ; valeur à ajuster |
| P3 | Cache des réponses | Moyen | 0 à 75 % d'appels en moins selon la part de questions répétées | Mesuré en simulation seulement |
| P4 | Pas d'appel sans fiche | Faible | Autant d'appels en moins que de questions sans œuvre | Décision produit |
| P6 | Cache du prompt système | Très faible | Dépend de la taille du prompt | Inconnu sans `prompt.ts` |
| P5 | Annulation | Faible | Faible | Incertain |

## Benchmark

`bench/guide-calls.bench.mjs` (Node 22, sans dépendance, sans réseau) : `node bench/guide-calls.bench.mjs`.
Le script simule le nombre d'appels de la logique actuelle et de la logique proposée (P3 + P4), avec un faux modèle qui compte les appels. Il teste plusieurs parts de questions répétées au lieu d'annoncer un seul chiffre. Il vérifie aussi la normalisation : œ/oe, accents, ponctuation, majuscules et espaces sont fusionnés, et deux questions différentes restent distinctes.
Ce qu'il ne mesure pas : les tokens ni l'argent (il faudrait de vrais appels, voir P7), ni l'effet de P1, P2, P5 et P6.

| Questions répétées | Sans œuvre | Appels actuels | Appels proposés | Évités |
|---|---|---|---|---|
| 0 % | 0 % | 10 000 | 10 000 | 0 % |
| 0 % | 10 % | 10 000 | 8 998 | 10,0 % |
| 20 % | 0 % | 10 000 | 9 348 | 6,5 % |
| 20 % | 10 % | 10 000 | 8 414 | 15,9 % |
| 50 % | 0 % | 10 000 | 6 698 | 33,0 % |
| 50 % | 10 % | 10 000 | 6 078 | 39,2 % |
| 80 % | 0 % | 10 000 | 2 576 | 74,2 % |
| 80 % | 10 % | 10 000 | 2 421 | 75,8 % |
