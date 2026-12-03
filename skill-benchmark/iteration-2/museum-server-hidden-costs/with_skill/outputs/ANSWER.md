# Serveur du musée : rapport GreenSkill

**En bref :** l'API exécutait 282 opérations SQL par appel, elle en fait maintenant 1. Le disque était lu 3 fois par visite, il ne l'est plus du tout. Une visite transférait 110 968 octets, elle en transfère 2 107 (98 % de moins), et 0 octet quand le visiteur revient. **Les réponses sont identiques**, ce que les tests vérifient.

`server.mjs` a été modifié sur place. Les exports `start`, `handler`, `listExhibitions` et `db` sont conservés avec la même signature. La version d'origine est gardée dans `server.before.mjs`, pour pouvoir comparer.

## Avant / après (mesuré avec `node bench.mjs`, même machine, Node 22.14)

Une visite comprend 4 requêtes : `/`, `/assets/app.css`, `/assets/app.js` et `/api/exhibitions`.

| Mesure | Avant | Après | Gain |
|---|---|---|---|
| Opérations SQL par `/api/exhibitions` (prepare + exécution) | 282 | 1 | -99,6 % |
| Lectures de fichier par visite | 3 | 0 | -100 % |
| Octets envoyés par visite, navigateur (`br, gzip`) | 110 968 o | 2 107 o | -98 % |
| Octets envoyés par visite, client sans compression | 110 968 o | 110 968 o | 0 % |
| Octets envoyés par visite répétée (`If-None-Match`) | 110 968 o | 0 o (304) | -100 % |
| Durée totale, 300 visites | 6,3 à 7,2 s | 2,8 à 3,5 s | -45 à -58 % |
| Temps CPU, 300 visites | 5,8 à 6,2 s | 2,8 à 3,6 s | -38 à -51 % |
| API seule, 1 000 requêtes | 8,2 à 11,3 s | 1,8 à 2,5 s | -73 à -82 % |

Les durées sont des fourchettes, car j'ai lancé le benchmark 4 fois. Ces temps comptent aussi le travail du client de test (décompression), qui tourne dans le même processus. Ils montrent donc une tendance, pas une mesure exacte du serveur seul. Les nombres de requêtes, de lectures et d'octets, eux, sont exacts et ne varient pas d'un lancement à l'autre.

Le contenu du site est très répétitif, c'est pourquoi la compression atteint 98 %. Sur un contenu réel, le gain serait plus faible.

## Ce qui a été corrigé (du plus rentable au moins rentable)

1. **Requêtes N+1 dans l'API** (`n-plus-1-query`, anciennes lignes 29 à 44)
   - Avant : chaque appel faisait 1 requête pour les expositions, puis 20 pour leurs liens, puis 120 pour les avancées. Chaque requête était aussi recompilée à chaque fois (`db.prepare` à chaque appel).
   - Après : une seule requête avec des `LEFT JOIN`, préparée une seule fois au démarrage, triée par `e.id, i.position, i.rowid`. Les cas particuliers se comportent comme avant :
     - une exposition sans objet donne `items: []` ;
     - un lien vers une avancée qui n'existe pas donne `null` dans le JSON.
   - À lui seul, ce changement fait passer de 282 opérations à 2.

2. **Le JSON de l'API était recalculé à chaque requête**
   - Le texte JSON et ses versions compressées sont maintenant mis en cache.
   - Le cache est lié à une version des données : `total_changes()` + `schema_version` de SQLite. Toute écriture passant par `db` (insert, update, delete, drop ou create) invalide donc le cache, et l'API ne sert jamais de données périmées.
   - Vérifier cette version coûte 1 opération SQL par requête. C'est l'opération qui reste dans le tableau.
   - `listExhibitions()` renvoie toujours des objets neufs à chaque appel.

3. **Lecture des fichiers à chaque requête** (`sync-io-per-call`, anciennes lignes 57 et 59)
   - `index.html`, `app.css` et `app.js` sont lus une seule fois puis gardés en mémoire.
   - À chaque requête, un `statSync` (taille et date de modification) vérifie si le fichier a changé. S'il a été modifié sur le disque, il est relu. Une mise à jour du site est donc prise en compte sans redémarrer le serveur.

4. **Pas de compression**
   - Brotli (qualité 11) ou gzip (niveau 9) est choisi selon l'en-tête `Accept-Encoding`, avec `Vary: Accept-Encoding`.
   - La compression est faite une seule fois par fichier ou par version de l'API. Les réponses de moins de 512 octets ne sont pas compressées (le 404, par exemple).
   - Un client qui n'annonce aucun encodage reçoit exactement les mêmes octets qu'avant.

5. **Pas de cache HTTP**
   - Chaque réponse porte maintenant un `ETag` (sha1 du contenu) et `Cache-Control: no-cache`.
   - Quand un visiteur revient, le navigateur demande si le contenu a changé et reçoit `304` sans corps. `no-cache` oblige quand même à revalider : un visiteur ne voit donc jamais une version périmée.

6. **Initialisation de la base** (petit gain, au démarrage seulement) : les instructions d'insertion sont préparées 3 fois au lieu de 180, et les insertions sont regroupées dans une seule transaction.

## Ce qui a changé dans les réponses (tout le reste est identique)

- **Nouveaux en-têtes :** `etag`, `cache-control`, `vary`, `content-length`, et `content-encoding` quand le client accepte la compression. Une fois décompressé, le corps est identique octet pour octet.
- **Nouveau cas : 304.** Il n'apparaît que si le client envoie `If-None-Match`.
- **Un plantage corrigé :** `GET /assets/` (un dossier) faisait planter l'ancien serveur, car `readFileSync` lève une erreur sur un dossier et cette erreur n'était pas rattrapée. Il répond maintenant `404 not found`, comme pour un fichier absent.

## Vérifications

- `node bench.mjs` compare les deux versions en direct. Il vérifie avec `deepStrictEqual` que le sha256 de chaque corps décompressé, le code de statut et le `content-type` sont identiques. Le test couvre 3 types de client (sans compression, br, gzip) et les chemins `/`, les 2 fichiers d'assets, l'API, un 404 et une adresse de repli (`/salle/espace?x=1`). Il vérifie aussi la sortie de `listExhibitions()`.
- `node check-same-json.mjs` vérifie que l'API reste identique à l'original dans 8 scénarios où les données changent pendant que le serveur tourne : ajout d'une exposition vide, lien vers une avancée inexistante, update, réordonnancement, `DELETE`, `DROP` + `CREATE` de table, unicode et guillemets. Chaque scénario est testé deux fois, sans puis avec le cache. Résultat : `OK: 8 scenarios`.

## Non corrigé, et pourquoi

- **Signalements du scanner restants dans `server.mjs` :**
  - `readFileSync` (lignes 128 et 129) : faux positif. La lecture n'a lieu que si le cache est vide ou si le fichier a changé ; le benchmark mesure 0 lecture par visite.
  - `console.log` (ligne 156) : faux positif. Il s'exécute une seule fois, au démarrage.
- **Un `statSync` reste à chaque requête de fichier.** Il coûte beaucoup moins qu'une lecture complète et permet de voir les mises à jour sans redémarrer. Si le site ne change jamais pendant que le serveur tourne, on peut le supprimer.
- **Cache long sur les assets** (`max-age`, `immutable`) : non activé, car les noms `app.js` et `app.css` ne contiennent pas d'empreinte de version. Les visiteurs garderaient une version périmée. Pour l'activer, il faudrait d'abord renommer les fichiers avec une empreinte (par exemple `app.3f2a.js`). C'est à décider par l'équipe front.
- **Le front (`public/`)** n'a pas été modifié, comme demandé (« mêmes fichiers »). Il ne fait de toute façon aucun `fetch` ni `setInterval`.
- **Le filtre `replace(/\.\./g, "")` sur les chemins** a été gardé tel quel pour ne rien changer au comportement. Ce n'est pas une question de consommation, mais une vraie protection contre la sortie du dossier `public/` (path traversal) devrait vérifier que le chemin final reste dans `public/assets`.

## Relancer les mesures

```
node bench.mjs              # compare server.before.mjs et server.mjs, écrit bench-result.json
node check-same-json.mjs    # vérifie que le JSON reste identique quand les données changent
```
