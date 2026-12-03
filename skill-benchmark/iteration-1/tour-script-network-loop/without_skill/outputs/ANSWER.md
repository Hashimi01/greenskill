# Réduction de la consommation de `src/build-tour.mjs`

## Ce qui a changé

| Avant | Après |
|---|---|
| 2 requêtes HTTP par œuvre, attendues une par une (80 requêtes pour 40 œuvres) | 2 requêtes au total : `/exhibits?ids=…` puis `/rooms?ids=…` avec les salles distinctes seulement |
| Requête N+1 : la salle est redemandée pour chaque œuvre (5 salles distinctes seulement) | Salles dédoublonnées, demandées en un seul appel, puis lues dans une `Map` |
| `labels.json` relu sur disque et re-parsé 40 fois | Lu une seule fois par processus (asynchrone, en cache), en parallèle avec la requête des œuvres |
| Copie profonde de chaque œuvre (`JSON.parse(JSON.stringify())`, body de 2 Ko compris) | Aucune copie : on ne garde que les 5 champs utiles |
| `tour = [...tour, stop]` : tout le tableau recopié à chaque tour (O(n²)) | Un seul `ids.map(...)` |

Le résultat reste identique : même ordre que `ids`, doublons conservés, mêmes champs (`id, title, year, roomName, badge`). Si une œuvre ou une salle est introuvable, la fonction lève une erreur explicite, là où l'ancienne version plantait sur un `TypeError`.

## Mesures (`node bench/bench.mjs`, API locale à 30 ms de latence)

| Cas | Avant | Après |
|---|---|---|
| 40 œuvres | 80 requêtes, ~3 700 ms | **2 requêtes, ~92 ms** (environ 40 fois plus rapide) |
| `[3, 7, 3, 12]` | 8 requêtes, 368 ms, 8,1 Ko | 2 requêtes, 90 ms, 6,1 Ko |
| 1 œuvre | 2 requêtes, 90 ms | 2 requêtes, 90 ms (inchangé) |

Sur les 5 cas testés (ordre normal, ordre inverse, doublons, une seule œuvre, liste vide), le benchmark compare les deux sorties avec `isDeepStrictEqual` : elles sont identiques.

## Limite restante

Le volume transféré ne baisse presque pas pour 40 œuvres (~81 Ko → ~81 Ko). Chaque œuvre renvoie son `body` de 2 Ko alors que la visite ne s'en sert pas. Pour réduire aussi le volume (d'environ 95 %), il faudrait que l'API accepte une sélection de champs (par exemple `/exhibits?ids=…&fields=id,title,year,roomId`). Ce paramètre n'existe pas aujourd'hui dans `api/server.mjs`.

## Fichiers

- `src/build-tour.mjs` : version optimisée.
- `bench/bench.mjs` : benchmark qui compare les sorties et compte requêtes, octets et temps.
- `bench/build-tour.original.mjs` : copie de la version d'origine, gardée pour la comparaison.
