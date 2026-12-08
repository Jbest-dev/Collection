# Collection Magic

Appli web installable pour suivre sa collection de cartes Magic: The Gathering.

- **Scanner** : la caméra lit le nom d’une carte (reconnaissance de texte dans le téléphone, Tesseract.js), puis Scryfall retrouve la carte, en anglais ou en français.
- **Coller une liste** : texte ou export CSV de Moxfield / Archidekt, vérifié sur Scryfall avant l’ajout.
- **Collection** : recherche, quantités, sauvegarde et restauration en fichier JSON.
- **Decks** : colle une decklist pour voir ce que tu as, ce qui manque et ce qui est déjà pris par un deck construit.

Les données restent dans le navigateur de l’appareil (localStorage). Pense à exporter une sauvegarde de temps en temps.

## Mise en ligne

Aucun build : ce sont des fichiers statiques. Sur Vercel, importe le dépôt, choisis le preset « Other » et déploie.

## Mise à jour

Après une modification des fichiers, change `VERSION` dans `sw.js` pour que les téléphones récupèrent la nouvelle version.

Données de cartes et images : [Scryfall](https://scryfall.com). Cette appli n’est ni produite ni approuvée par Wizards of the Coast.
