# Plats Maison

Précommande de plats auprès de cuisiniers indépendants, avec ramassage.

## Paiement
Le client paie le cuisinier directement (Interac ou au ramassage). L'application ne manipule pas d'argent.

## Mise en ligne
1. Créer une base PostgreSQL (ex. Neon) et copier son adresse de connexion.
2. Sur Render, « New > Blueprint », choisir ce dépôt, puis saisir `DATABASE_URL` et `ADMIN_PASSWORD`.
3. Avec un domaine personnalisé, ajouter `BASE_URL=https://votre-domaine`.

La localisation du client exige HTTPS (fourni par Render).

## Les trois rôles
- **Client** : crée un compte, commande et suit ses commandes.
- **Cuisinier** : s'inscrit, gère son profil, ses plats (photo, ingrédients) et ses commandes.
- **Admin** : se connecte avec le courriel `admin` et `ADMIN_PASSWORD` ; vérifie les permis et approuve les cuisiniers.

La position est trouvée à partir de l'adresse (OpenStreetMap).

## En local
`npm install`, copier `.env.example` vers `.env`, puis `node --env-file=.env src/server.js`.
Il faut un PostgreSQL (local ou Neon). Tests : `npm test`.

## Avant le vrai lancement
- Vérifier le permis de chaque cuisinier et obtenir son accord pour publier son profil.
- Publier les conditions d'utilisation, la politique de confidentialité et un contact.
- Configurer les courriels (Resend) : sinon le cuisinier doit consulter son lien pour voir les commandes.

## Limites de cette version
Pas de paiement en ligne, de livraison, d'avis clients ni de suppression de compte en libre-service.

## Courriels et contact
`CONTACT_EMAIL` s'affiche dans les conditions. `RESEND_API_KEY` et `MAIL_FROM` (domaine vérifié chez Resend) activent les courriels.

## Environnement de test (équipe)
Créer une **base séparée**, puis un deuxième service Web sur Render (même dépôt, `npm ci --omit=dev`, `npm start`) avec
`DATABASE_URL`, `ADMIN_PASSWORD`, `APP_ENV=test` et `TEST_PASSWORD`. Comptes créés : `client@test.ca`,
`cuisinier@test.ca`, `cuisinier2@test.ca` (mot de passe `TEST_PASSWORD`). Aucun courriel n'est envoyé.

## Installer sur un téléphone
Une fois en ligne (HTTPS) : Safari > Partager > Sur l'écran d'accueil ; Chrome > Installer l'application.
