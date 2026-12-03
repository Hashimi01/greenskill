# GreenSkill : src/build-tour.mjs

**Verdict : 80 requêtes → 2, 3,8 s → 0,1 s, 40 lectures disque → 1, résultat identique.**

## Avant / après (mesuré, `node bench/bench.mjs`, API locale à 30 ms par requête)

| Cas | Mesure | Avant | Après | Gain |
|---|---|---|---|---|
| 40 œuvres | requêtes HTTP | 80 | 2 | -98 % |
| 40 œuvres | temps (médiane de 5) | 3761 ms | 100 ms | -97 % |
| 40 œuvres | lectures de `labels.json` | 40 | 1 | -98 % |
| 40 œuvres | octets reçus | 83 462 o | 82 669 o | -1 % |
| ordre mélangé + doublons (7 ids) | requêtes | 14 | 2 | -86 % |
| ordre mélangé + doublons | octets reçus | 14 599 o | 10 416 o | -29 % |

La sortie est vérifiée avec `deepStrictEqual` contre l'ancienne version sur 4 cas : les 40 œuvres, un ordre mélangé avec doublons, des ids en chaînes (`"5"`), et une liste vide. Les quatre sont identiques. Le tableau complet est dans `bench/results.md`.

Les octets ne baissent presque pas pour les 40 œuvres : le corps de 2 Ko de chaque œuvre est toujours envoyé par l'API. Le gain vient du nombre d'allers-retours, pas du volume.

## Corrections (de la plus utile à la moins utile)

1. **`network-in-loop` / `await-in-sequence` (ligne 8)** : 40 `fetch /exhibits/:id` attendus un par un sont remplacés par **un seul** `GET /exhibits?ids=…`. Comme l'API renvoie les œuvres dans son propre ordre et une seule fois par id, je les indexe dans une `Map` puis je reparcours `ids`. L'ordre et les doublons restent donc ceux de l'appel d'origine.
2. **`n-plus-1` (ligne 10)** : 40 `fetch /rooms/:id` pour seulement 5 salles distinctes sont remplacés par **un seul** `GET /rooms?ids=…` sur les salles distinctes.
3. **`sync-io-in-loop` / `repeated-parse-in-loop` (ligne 12)** : `labels.json` était lu et parsé 40 fois. Il est maintenant lu **une fois par appel** de `buildTour`.
4. **`deep-clone-json` / `copy-in-loop` (lignes 14-17)** : il n'y a plus de `JSON.parse(JSON.stringify())` de chaque œuvre (corps de 2 Ko compris), plus de `{...copy}`, et plus de `tour = [...tour, stop]`, qui coûtait O(n²) en mémoire. Un seul `map` construit directement les 5 champs renvoyés.

## Non corrigé, et pourquoi

- **`sync-io-per-call`** (le scanner le signale encore) : je lis `labels.json` une fois par appel et non une fois au chargement du module. Ainsi, si le fichier change entre deux constructions de la visite, le résultat le prend en compte comme avant. Le mettre en cache au niveau du module retirerait encore une lecture par appel, mais seulement si le fichier ne change jamais pendant l'exécution. C'est à vous de décider.
- **Le corps de 2 Ko des œuvres** : il est transféré alors que la visite ne l'utilise pas. Pour le supprimer, il faudrait changer l'API (par exemple `?fields=id,title,year,roomId`). Je ne l'ai pas fait parce que c'est hors du périmètre du script.
- **Les cas d'erreur** : si un id ou une salle n'existe pas, l'ancienne version levait un `TypeError`, et la nouvelle aussi. En revanche, l'erreur arrive maintenant après 1 ou 2 requêtes au lieu d'arriver au milieu de la boucle.
- Les 40 ids tiennent largement dans une seule URL. Pour plusieurs milliers d'œuvres, il faudrait découper la requête en paquets.

## Relancer la mesure

```
node bench/bench.mjs
node <skill>/scripts/scan.mjs src
```

`bench/build-tour.before.mjs` est une copie de la version d'origine. Le benchmark s'en sert comme référence pour la comparaison et pour le contrôle d'égalité.
