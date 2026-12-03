# Serveur du musée : moins de calcul, moins d'octets

`server.mjs` a été modifié directement. Les exports `start`, `handler`, `listExhibitions` et `db` sont toujours là. Les réponses ont le même statut, le même `content-type` et le même contenu (JSON et fichiers), et `listExhibitions()` renvoie exactement la même structure : je l'ai vérifié avec `deepStrictEqual`, qui compare aussi les prototypes des lignes SQLite.

## Ce qui coûtait cher

1. **Requêtes N+1 sur `/api/exhibitions`** : chaque appel faisait 1 + 20 + 120 = **141 requêtes SQL**. Il en faisait aussi autant de `db.prepare()`, puisque chaque requête préparait à nouveau sa commande SQL.
2. **Tout était recalculé à chaque requête**, même quand les données n'avaient pas changé : le JSON était reconstruit et resérialisé à chaque fois.
3. **Lecture synchrone du disque à chaque requête** : `readFileSync` sur `index.html` et les assets, plus `existsSync`. Cela bloquait la boucle d'événements.
4. **Pas de compression** : environ 111 Ko envoyés par visite, alors que le HTML, le CSS, le JS et le JSON se compressent très bien.
5. **Pas de cache HTTP** : un visiteur qui revient retéléchargeait tout.

## Ce qui a changé

- **Requêtes SQL préparées une seule fois.** `listExhibitions()` fait maintenant **2 requêtes** au lieu de 141 : la liste des expositions, puis une jointure `items` → `achievements` triée par position. Un `LEFT JOIN` garde le même comportement qu'avant quand une œuvre référencée n'existe pas (`undefined`, donc `null` dans le JSON).
- **JSON de l'API en cache.** Il est sérialisé une fois puis réutilisé. Le cache est invalidé dès que la base change : le serveur vérifie `SELECT total_changes()`, ce qui coûte environ 2 µs. Une écriture faite via l'export `db` est donc visible tout de suite (c'est testé).
- **Fichiers statiques en mémoire.** Un fichier n'est relu que si sa date de modification ou sa taille change. Le serveur ne vérifie le disque qu'**au plus une fois par seconde par fichier**, parce qu'un `stat` coûte environ 0,27 ms sur cette machine Windows. Un fichier modifié est donc servi au plus 1 s plus tard. Seuls les fichiers qui existent sont mis en cache, donc la mémoire reste limitée à ce que contient `public/`.
- **Compression brotli ou gzip calculée une seule fois** par version du contenu, au niveau maximal, et seulement si le client envoie `Accept-Encoding`. Les réponses de moins de 1 Ko ne sont pas compressées. Le serveur ajoute `Vary: Accept-Encoding` et `Content-Length`.
- **`ETag` et `304 Not Modified`** : un navigateur qui a déjà le contenu ne le retélécharge pas. Toutes les réponses ont `Cache-Control: no-cache`, donc le navigateur revérifie toujours et ne sert jamais une version périmée.
- **Données initiales insérées dans une seule transaction**, avec des requêtes préparées.

## Mesures (Node 22.14, Windows, `bench/load.mjs`)

Serveur lancé dans un processus séparé, 4000 requêtes réparties sur `/`, `/api/exhibitions`, `/assets/app.js` et `/assets/app.css`, 16 connexions en parallèle :

| | req/s | CPU serveur / requête | Données envoyées | Mémoire (RSS) |
|---|---|---|---|---|
| original, sans compression | 338 | 2 871 µs | 111 Mo | 90 Mo |
| **optimisé, sans compression** | **1 920** | **598 µs** | 111 Mo | 58 Mo |
| original, client br/gzip | 360 | 2 672 µs | 111 Mo | 93 Mo |
| **optimisé, client br/gzip** | **3 065** | **457 µs** | **2,1 Mo** | 58 Mo |

Données transférées par visite complète (4 ressources) :

| Cas | Original | Optimisé |
|---|---|---|
| Sans compression | 110 968 octets | 110 968 octets |
| Client avec br/gzip | 110 968 octets | 2 107 octets |
| Retour d'un visiteur (304) | 110 968 octets | 0 octet de contenu |

Le CPU du serveur par requête est divisé par 5 à 6, la bande passante par environ 50 pour un navigateur normal, et la mémoire baisse d'environ 35 %.

## Vérification

- `node bench/bench.mjs` compare l'original (copié dans `bench/server.orig.mjs`) et la version optimisée :
  - `listExhibitions` identique ;
  - statut, `content-type` et contenu décompressé identiques pour 7 chemins × 3 encodages : `/`, l'API, les deux assets, un asset absent (404), une route quelconque et une tentative avec `..` ;
  - invalidation du cache après une écriture en base ;
  - chiffres de transfert.
- `node bench/load.mjs` mesure le CPU côté serveur dans un processus séparé.

## Ce qui change dans les en-têtes

Le contenu des réponses ne change pas. En revanche :

- de nouveaux en-têtes sont ajoutés : `ETag`, `Cache-Control`, `Vary`, `Content-Length` et `Content-Encoding` ;
- la compression n'est utilisée que si le client la demande ; un client sans `Accept-Encoding` reçoit exactement les mêmes octets qu'avant.

Deux cas d'erreur, qui faisaient planter le processus, renvoient maintenant une réponse :

- `GET /assets/` (un dossier) renvoie 404 ;
- un `index.html` absent renvoie 500.

## Pour aller plus loin

Si les noms des assets contenaient un hash de version (`app.3f2a.js`), on pourrait mettre `Cache-Control: max-age=31536000, immutable` sur `/assets/`. Les visiteurs qui reviennent ne feraient alors même plus la requête de revalidation. Je ne l'ai pas fait parce qu'avec les noms actuels, un visiteur pourrait garder une ancienne version des fichiers.
