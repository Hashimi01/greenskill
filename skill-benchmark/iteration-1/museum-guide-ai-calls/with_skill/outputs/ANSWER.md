**En bref :** avec un cache des réponses (même fiche + même question), une journée simulée de 600 questions passe de **600 appels au modèle à 309** (−49 %, mélange médian). Une rafale de 20 questions identiques passe de **20 appels à 1**. Les réponses sont les mêmes. Aucun fichier de `src/` n'a été modifié : tout est dans `PROPOSALS.md`.

## Ce que j'ai trouvé

Votre guide est déjà sobre : un seul appel par question, aucune nouvelle tentative (`maxRetries: 0`), délai maximal de 12 s, `effort: "low"`, appel seulement à l'envoi du formulaire (pas à chaque frappe), double envoi bloqué. Il reste un gaspillage : **chaque visiteur qui pose la même question sur la même œuvre relance le modèle**. Le champ suggère lui-même «Pourquoi est-ce important ?», donc ce cas sera fréquent.

Le scanner n'a signalé qu'un point (`use-client-heavy` sur `Guide.tsx:1`). C'est un faux positif : le composant a besoin d'état et n'importe rien de lourd.

## Avant / après (mesuré par `bench/bench-guide.ts`, modèle simulé)

| Mesure | Avant | Après | Économie |
|---|---|---|---|
| Appels au modèle, journée de 600 questions, 60 % de questions libres | 600 | 415 | **31 %** |
| Idem, 40 % de questions libres | 600 | 309 | **49 %** |
| Idem, 20 % de questions libres | 600 | 163 | **73 %** |
| Idem, 100 % de questions uniques | 600 | 600 | 0 % |
| 20 questions identiques en même temps (un groupe devant une œuvre) | 20 appels | 1 appel | **95 %** |
| Coût d'une réponse servie par le cache | 1 appel au modèle | 20 µs, 0 appel | |
| Mémoire du cache plein (500 entrées) | | ~122 Ko | |

Le mélange de questions de la journée est une **hypothèse** : vous ne m'avez pas fourni de journaux réels. C'est pourquoi le gain est donné pour plusieurs mélanges, y compris le pire cas (0 %). La durée réelle d'un appel et les jetons consommés n'ont pas été mesurés (aucun vrai appel, `prompt.ts` non fourni). Chaque appel évité retire tout le coût de cet appel.

## Correctif proposé (P1, détails et diff complet dans `PROPOSALS.md`)

- Nouveau fichier `src/lib/guide/answer-cache.ts` : un cache LRU en mémoire (500 entrées, 6 h). La clé est un hash de (modèle, faits envoyés au modèle, question normalisée). Les questions identiques en cours partagent un seul appel.
- `src/app/api/guide/route.ts:36-39` : `askModel(...)` est enveloppé par `cachedAsk(...)`, et `aiCalls` vaut `0` quand la réponse vient du cache.
- Les échecs (délai dépassé, refus, sortie invalide) ne sont jamais gardés. Une fiche modifiée produit une nouvelle clé. La question du visiteur n'est ni journalisée ni gardée en clair. La limite de débit reste inchangée.
- **Sortie identique** : avec la clé stricte, `deepStrictEqual` passe sur les 600 réponses. La somme des `aiCalls` renvoyés égale le nombre réel d'appels.

## Non corrigé, et pourquoi

- **Décisions pour l'équipe propriétaire :**
  - Clé normalisée (ignore la casse, les espaces et le «?» final ; 6 à 10 points d'économie en plus) ou clé stricte.
  - Cache partagé si l'hébergement est serverless à plusieurs instances.
  - Modèle plus léger que `claude-opus-5-5` : cela touche à la qualité des réponses, et je n'ai pas pu le mesurer.
- **Non évalué :** la mise en cache du prompt système côté API. `prompt.ts` n'est pas fourni et le gain dépend de sa longueur ; à mesurer avec `usage.cache_read_input_tokens`.
- **Rien à gagner :** `max_tokens: 2000` est un plafond, pas une consommation.

## Relancer la mesure

```
node --experimental-strip-types --expose-gc bench/bench-guide.ts
```

Il faut Node 22.6 ou plus. Rien à installer, aucun appel réseau. Le résultat de ce passage est dans `bench/bench-result.md`.
