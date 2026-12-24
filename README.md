# Plats Maison

Précommande de plats auprès de cuisiniers indépendants, avec ramassage.

## Paiement
Le client paie le cuisinier directement (Interac ou au ramassage). L'application ne manipule pas d'argent.

## Mise en ligne
1. Créer une base PostgreSQL (ex. Neon) et copier son adresse de connexion.
2. Sur Render, « New > Blueprint », choisir ce dépôt, puis saisir `DATABASE_URL` et `ADMIN_PASSWORD`.
3. Avec un domaine personnalisé, ajouter `BASE_URL=https://votre-domaine`.

La localisation du client exige HTTPS (fourni par Render).

## Essai
1. Sur `/admin` (nom d'utilisateur libre), ajouter un cuisinier. La position est trouvée à partir de l'adresse (OpenStreetMap) ; sinon, la saisir à la main.
2. Lui envoyer son lien privé ; il ajoute ses plats.
3. Commander depuis l'accueil, puis accepter la commande avec le lien du cuisinier.

## Démo rapide (sans base de données)
`npm install`, puis `npm run demo`, et ouvrir http://localhost:3000.

## En local
`npm install`, copier `.env.example` vers `.env`, puis `node --env-file=.env src/server.js`.
Il faut un PostgreSQL (local ou Neon). Tests : `npm test`.

## Avant le vrai lancement
- Vérifier le permis de chaque cuisinier et obtenir son accord pour publier son profil.
- Publier les conditions d'utilisation, la politique de confidentialité et un contact.
- Configurer les courriels (Resend) : sinon le cuisinier doit consulter son lien pour voir les commandes.

## Limites de cette version
Pas de paiement en ligne, de livraison, de photos ni de comptes clients. Le client n'est pas avisé par message :
il consulte la page de sa commande.
