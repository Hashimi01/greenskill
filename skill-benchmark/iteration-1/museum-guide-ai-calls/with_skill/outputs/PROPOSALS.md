# Propositions GreenSkill pour le guide IA (`src/`)

Ces fichiers appartiennent à une autre équipe : **aucun fichier de `src/` n'a été modifié**. Voici les changements proposés, avec le gain mesuré par `bench/bench-guide.ts` (appels au modèle simulés, aucun vrai appel).

Le code est déjà sobre sur la plupart des points : un seul appel par question, `maxRetries: 0`, délai maximal de 12 s, `effort: "low"`, appel seulement à l'envoi du formulaire (pas à chaque frappe), double envoi bloqué, requête précédente annulée. Il reste un gaspillage net : **la même question sur la même œuvre rappelle le modèle à chaque visiteur**. Or le champ propose lui-même «Pourquoi est-ce important ?», donc beaucoup de visiteurs poseront exactement cette question.

---

## P1. Garder en cache les réponses déjà données (même fiche + même question)

**Règle :** appels IA sans cache pour une même question (section «AI/LLM calls» du skill).
**Où :** `src/app/api/guide/route.ts:36-39`, plus un nouveau fichier `src/lib/guide/answer-cache.ts`.
**Changement d'API :** aucun. La réponse garde la même forme ; `aiCalls` vaut `0` quand la réponse vient du cache (c'est le vrai nombre d'appels faits pour cette requête).

### Nouveau fichier `src/lib/guide/answer-cache.ts`

Code complet, identique à `bench/answer-cache.ts` (celui qui est mesuré) :

```ts
// Server-side only.
import { createHash } from "node:crypto";
import type { GuideFacts } from "./exhibit-source";
import type { LlmResult } from "./llm";

const TTL_MS = 6 * 60 * 60 * 1000; // 6 h: a curator's edit of the facts changes the key anyway
const MAX_ENTRIES = 500; // bounded memory (a few hundred KB at most)

type Entry = { value: Promise<LlmResult>; expires: number };
const store = new Map<string, Entry>();

/** Case, spaces and final punctuation do not change the question. */
export function normalizeQuestion(q: string): string {
  return q
    .normalize("NFC")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[\s?!.…]+$/u, "")
    .trim();
}

/** Key = hash(model, facts actually sent to the model, normalized question). */
export function answerKey(model: string, facts: GuideFacts | null, question: string): string {
  return createHash("sha256")
    .update(model)
    .update("\u0000")
    .update(JSON.stringify(facts ?? null))
    .update("\u0000")
    .update(normalizeQuestion(question))
    .digest("base64url");
}

/** Cached answer, or ONE call to `ask`. Identical questions in flight share that call. */
export async function cachedAsk(
  key: string,
  ask: () => Promise<LlmResult>,
): Promise<{ result: LlmResult; hit: boolean }> {
  const now = Date.now();
  const found = store.get(key);
  if (found && found.expires > now) {
    store.delete(key); // refresh LRU position
    store.set(key, found);
    return { result: await found.value, hit: true };
  }

  const value = ask().catch((): LlmResult => ({ ok: false, reason: "error" }));
  store.set(key, { value, expires: now + TTL_MS });
  if (store.size > MAX_ENTRIES) store.delete(store.keys().next().value!);

  const result = await value;
  if (!result.ok && store.get(key)?.value === value) store.delete(key); // never cache a failure
  return { result, hit: false };
}
```

### Diff dans `src/app/api/guide/route.ts`

```diff
 import { NextResponse } from "next/server";
+import { answerKey, cachedAsk } from "@/lib/guide/answer-cache";
 import { findFacts } from "@/lib/guide/exhibit-source";
 import { fallbackAnswer } from "@/lib/guide/fallback";
-import { askModel } from "@/lib/guide/llm";
+import { GUIDE_MODEL, askModel } from "@/lib/guide/llm";
 import { allow } from "@/lib/guide/rate-limit";
@@
-  const result = await askModel(facts, q);
+  const { result, hit } = await cachedAsk(answerKey(GUIDE_MODEL, facts, q), () => askModel(facts, q));
   if (!result.ok) return reply(fallbackAnswer(facts, q, result.reason));
 
-  return reply({ answer: result.answer, confidence: result.confidence, mode: "ai", aiCalls: 1 });
+  return reply({ answer: result.answer, confidence: result.confidence, mode: "ai", aiCalls: hit ? 0 : 1 });
```

`llm.ts` et `Guide.tsx` ne changent pas.

### Garanties

- **Les échecs ne sont jamais gardés** (délai dépassé, refus, sortie invalide, pas de clé) : le visiteur suivant refait un appel, comme aujourd'hui. Vérifié dans le benchmark.
- **Fiche modifiée = nouvelle clé** : la clé contient les faits réellement envoyés au modèle, pas seulement `exhibitId`. Une correction d'un conservateur ne sert jamais une ancienne réponse. Changer `GUIDE_MODEL` change aussi la clé.
- **Mémoire bornée** : 500 entrées au plus (LRU), 6 h de durée de vie. Environ 122 Ko de tas mesurés pour 500 réponses de 800 caractères.
- **Confidentialité** : la clé est un hash. Le texte du visiteur n'est ni journalisé ni gardé en clair dans la clé. Seule la réponse du modèle est gardée, en mémoire du serveur.
- **Groupe devant une œuvre** : 20 questions identiques envoyées en même temps donnent **1 appel au lieu de 20**, car elles attendent le même appel en cours.
- La limite de débit (`allow`) reste avant le cache : son comportement ne change pas.

### Gain mesuré (`node --experimental-strip-types --expose-gc bench/bench-guide.ts`)

Journée simulée : 600 questions sur 12 œuvres. **Le mélange de questions est une hypothèse** (aucun journal réel n'était fourni), donc le gain est donné pour plusieurs mélanges :

| Mélange (libres / suggestion du champ / questions courantes) | Appels avant | Après, clé stricte | Après, clé normalisée | Économie (normalisée) |
|---|---|---|---|---|
| 100 % / 0 % / 0 % (que des questions uniques) | 600 | 600 | 600 | **0 %** |
| 60 % / 15 % / 25 % | 600 | 453 | 415 | **31 %** |
| 40 % / 30 % / 30 % | 600 | 362 | 309 | **49 %** |
| 20 % / 40 % / 40 % | 600 | 223 | 163 | **73 %** |

| Autre mesure | Avant | Après |
|---|---|---|
| Rafale : 20 questions identiques en même temps | 20 appels | 1 appel |
| Coût d'une réponse servie par le cache (hash + lecture, route simulée) | 1 appel au modèle | 20 µs, 0 appel |

Chaque appel évité, c'est un aller-retour vers l'API, des jetons d'entrée (prompt système + fiche) et de sortie générés par le modèle, et l'attente du visiteur en moins. La durée réelle d'un appel et le nombre de jetons n'ont pas été mesurés ici (pas de vrai appel, `prompt.ts` non fourni).

**Sortie identique :** avec la clé stricte, le benchmark vérifie (`deepStrictEqual`) que les 600 réponses sont exactement celles d'aujourd'hui, à `aiCalls` près. Il vérifie aussi que la somme des `aiCalls` renvoyés égale le nombre réel d'appels.

### Décision à prendre par l'équipe propriétaire

1. **Clé stricte ou normalisée.** La clé normalisée ignore la casse, les espaces et la ponctuation finale («pourquoi est-ce important?» = «Pourquoi est-ce important ?»). Elle évite 38 à 60 appels de plus sur 600 (6 à 10 points de plus que la clé stricte), mais une variante d'écriture reçoit la réponse déjà donnée à la première écriture. Puisque le modèle donne déjà des textes différents à deux appels identiques, c'est le même contrat. Pour la clé stricte, remplacer `normalizeQuestion(question)` par `question` dans `answerKey`.
2. **Hébergement serverless à plusieurs instances** : le cache est en mémoire, par instance. Le gain réel sera plus bas si les instances redémarrent souvent. Un cache partagé (Redis, cache d'exécution de la plateforme) est possible avec la même clé, mais c'est une décision d'infrastructure.
3. **Suivre le gain en production** : compter les `aiCalls: 0` / `aiCalls: 1`, sans journaliser la question.

---

## Non retenu, et pourquoi

| Piste | Décision |
|---|---|
| `use-client-heavy` sur `Guide.tsx:1` (signalé par le scanner) | **Faux positif.** Le composant a besoin d'état (saisie, envoi). Il n'importe que `next/link`, des types, un module CSS et `ConfidenceBadge`, rien de lourd. Le passer côté serveur ne ferait rien gagner. |
| Un appel à chaque frappe ? | **Non.** `fetch` est seulement dans `onSubmit`, le bouton est désactivé pendant le chargement, et la requête précédente est annulée. |
| Nouvelles tentatives cachées ? | **Non.** `maxRetries: 0` et un seul appel par question, c'est déjà voulu et documenté dans `llm.ts`. |
| Mise en cache du prompt côté API (`cache_control` sur `SYSTEM_PROMPT`) | **Non évalué.** `prompt.ts` n'est pas fourni. Le cache de prompt n'agit qu'au-delà d'une longueur minimale qui dépend du modèle. À mesurer avec `usage.cache_read_input_tokens` sur de vrais appels. |
| Modèle plus léger que `claude-opus-5-5` pour des réponses courtes tirées d'une fiche | **Décision du propriétaire.** Probablement bien moins coûteux par appel, mais cela touche à la qualité des réponses. Impossible à mesurer sans vrais appels. `GUIDE_MODEL` se règle déjà par variable d'environnement, sans changer le code. |
| `max_tokens: 2000` | **Rien à gagner de mesurable.** C'est un plafond, pas une consommation : avec `effort: "low"` et une sortie structurée courte, il n'est en principe pas atteint. |
| Servir les réponses du cache même aux visiteurs bloqués par la limite de débit | **Non proposé**, car cela change le comportement de la limite. Possible plus tard : une réponse en cache ne coûte aucun appel. |
