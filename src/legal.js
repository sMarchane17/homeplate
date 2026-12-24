// Modèles de départ, à faire relire avant le lancement. Ils décrivent ce que l'application fait réellement.
export const legal = contact => ({
  conditions: ['Conditions d’utilisation', [
    ['Le service', 'HomePlate met en relation des clients et des cuisiniers indépendants pour des repas à ramasser. HomePlate ne prépare pas les plats et ne fait pas de livraison.'],
    ['Cuisiniers', 'Chaque cuisinier déclare détenir les permis et avis exigés, respecter les règles d’hygiène, et indiquer honnêtement les ingrédients et allergènes. Il est responsable de ses plats, de ses prix et de ses taxes. L’approbation d’un profil ne garantit pas la qualité ni la salubrité des plats.'],
    ['Commandes et paiement', 'Une commande n’est confirmée que lorsque le cuisinier l’accepte. Le client paie directement le cuisinier. Le client peut annuler en ligne tant que la commande n’est pas acceptée, puis jusqu’au délai minimal avant le ramassage tant qu’elle n’est pas prête. Le cuisinier qui annule donne une raison et rembourse tout montant déjà reçu. Les autres remboursements se règlent avec le cuisinier.'],
    ['Allergies', 'En cas d’allergie, confirmez les ingrédients avec le cuisinier avant de commander. Les listes sont fournies par les cuisiniers.'],
    ['Comptes', 'Gardez votre mot de passe secret. Un compte peut être désactivé en cas de fausse information, d’abus ou de risque pour la santé.'],
    ['Contact', contact],
  ]],
  confidentialite: ['Politique de confidentialité', [
    ['Ce que nous recueillons', 'Nom, courriel, téléphone et mot de passe (conservé sous forme chiffrée à sens unique). Pour les commandes : plats, heure de ramassage et note. Pour les cuisiniers : adresse, permis, photos, coordonnées Interac et profil.'],
    ['À quoi ça sert', 'À gérer les comptes et les commandes, à vérifier les cuisiniers et à envoyer les courriels liés au service. Aucune publicité, aucune vente de données.'],
    ['Qui voit quoi', 'Le cuisinier reçoit le nom, le téléphone et la note du client. Le client voit l’adresse du cuisinier après acceptation. La page d’une commande est accessible à toute personne qui possède son lien. L’administration voit les comptes cuisiniers et les commandes.'],
    ['Position', 'Avec « Près de moi », votre position reste dans votre navigateur. La position publique d’un cuisinier est arrondie à environ 1 km.'],
    ['Fournisseurs', 'Les données sont traitées par nos fournisseurs d’hébergement, de base de données et de courriel, qui peuvent se trouver hors du Québec, notamment aux États-Unis. L’adresse des cuisiniers est envoyée à OpenStreetMap pour trouver sa position.'],
    ['Témoins', 'Un seul témoin, nécessaire pour garder la session ouverte (30 jours).'],
    ['Vos droits', `Vous pouvez corriger votre nom et votre téléphone et supprimer votre compte depuis « Mon compte » ; l’historique des commandes est alors conservé sans vos coordonnées. Vous pouvez aussi demander à consulter vos renseignements. Responsable de la protection des renseignements : ${contact}`],
  ]],
});
