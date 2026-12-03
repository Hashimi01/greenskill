Je n'ai modifié aucun fichier de `src` : les propositions sont dans `PROPOSALS.md`. Le gain sur le nombre d'appels n'est mesuré qu'en simulation, et le coût en tokens ou en argent n'est pas mesuré du tout.

Le guide est déjà économe sur un point : un seul appel au modèle par question, sans nouvel essai. Ce qui coûte encore, c'est le prix de chaque appel et le nombre d'appels.

**Ce que je propose, du plus rentable au moins rentable :**

1. **Un modèle plus petit.** Le guide utilise par défaut `claude-opus-5-5`, le plus gros modèle, pour répondre à une question sur une fiche. Mettre `GUIDE_MODEL=claude-haiku-4-5` dans l'environnement suffit, sans toucher au code. Il faut d'abord vérifier que ce modèle accepte le paramètre `effort` et comparer les réponses sur de vraies questions de visiteurs.
2. **Un log du nombre de tokens par appel**, sans la question du visiteur. C'est ce qui permet de mesurer l'effet des autres changements.
3. **Limiter la longueur des réponses** : `max_tokens` passe de 2000 à environ 500, et une réponse coupée passe à la réponse écrite sans deuxième appel. Cela évite les réponses trop longues, mais ne réduit pas la longueur moyenne ; pour ça, il faut une consigne de longueur dans le prompt.
4. **Mémoriser les réponses aux questions répétées** (même œuvre, même question une fois normalisée), pendant 6 h maximum. Une réponse déjà en mémoire ne fait aucun appel.
5. **Ne pas appeler le modèle quand aucune œuvre n'est choisie.** C'est à décider par l'équipe produit, car l'interface promet d'expliquer « l'œuvre que vous regardez ».
6. **Deux points secondaires** : mettre le prompt système en cache côté API (utile seulement s'il est assez long) et arrêter l'appel quand le visiteur quitte la page (gain faible et incertain).

**Résultat de la simulation** (`bench/guide-calls.bench.mjs`, 10 000 questions, faux modèle qui compte les appels) : les points 4 et 5 évitent 6,5 % des appels si 20 % des questions reviennent souvent, 33 % à 50 % de questions répétées et 74 % à 80 %. Si 10 % des questions sont posées sans œuvre, on gagne environ 10 points de plus. Le gain dépend donc de la part réelle de questions répétées dans votre musée, à mesurer avant d'y compter. Sur un hébergement serverless, chaque instance a sa propre mémoire, donc le gain réel sera plus faible que dans la simulation.

**Ce que je n'ai pas pu vérifier** : `prompt.ts`, `types.ts`, `fallback.ts` et `exhibit-source.ts` n'étaient pas fournis. La taille du prompt, la nouvelle raison `no_exhibit` et ce que renvoie `findFacts` sans œuvre sont donc signalés « à vérifier » dans `PROPOSALS.md`. Je n'ai fait aucun vrai appel au modèle.

Fichiers :
- `PROPOSALS.md`
- `bench/guide-calls.bench.mjs` (lancer avec `node bench/guide-calls.bench.mjs`)
