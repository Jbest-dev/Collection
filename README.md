# Collection Magic

Appli web installable pour suivre sa collection de cartes Magic: The Gathering.

- **Scanner** : la caméra lit le nom d’une carte (reconnaissance de texte dans le téléphone, Tesseract.js), puis Scryfall retrouve la carte, en anglais ou en français.
- **Coller une liste** : texte ou export CSV de Moxfield / Archidekt, vérifié sur Scryfall avant l’ajout.
- **Collection** : recherche, quantités, sauvegarde et restauration en fichier JSON.
- **Decks** : colle une decklist pour voir ce que tu as, ce qui manque et ce qui est déjà pris par un deck construit.

- **Compte** : connexion par lien e-mail ou mot de passe (Firebase). La collection et les decks se synchronisent sur tous les appareils, et l’appli reste utilisable hors connexion.

Sans compte, les données restent dans le navigateur de l’appareil (localStorage).

## Configurer Firebase (une fois)

1. Console Firebase → ton projet → **Ajouter une application** → Web. Copie l’objet `firebaseConfig` dans `firebase-config.js`.
2. **Authentication** → Commencer → Méthode de connexion → **Adresse e-mail/Mot de passe** : active les deux interrupteurs (mot de passe et « Lien envoyé par e-mail »).
3. **Authentication** → Paramètres → **Domaines autorisés** → ajoute ton domaine Vercel (ex. `mtg-collection.vercel.app`).
4. **Firestore Database** → Créer une base de données → mode production → emplacement en Europe.
5. **Firestore** → onglet **Règles** → colle le contenu de `firestore.rules` → Publier.

Offre gratuite : 5 e-mails de lien de connexion par jour pour tout le projet. Une fois connecté on le reste ; sinon, utilise le mot de passe.

## Mise en ligne

Aucun build : ce sont des fichiers statiques. Sur Vercel, importe le dépôt, choisis le preset « Other » et déploie.

## Mise à jour

Après une modification des fichiers, change `VERSION` dans `sw.js` pour que les téléphones récupèrent la nouvelle version.

Données de cartes et images : [Scryfall](https://scryfall.com). Cette appli n’est ni produite ni approuvée par Wizards of the Coast.
