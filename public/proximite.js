// La position du client reste dans son navigateur : elle n'est jamais envoyée au serveur.
const bouton = document.getElementById('near');
const message = document.getElementById('near-msg');
const km = (a, b, c, d) => {
  const r = x => x * Math.PI / 180;
  const h = Math.sin(r(c - a) / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(r(d - b) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};
bouton.addEventListener('click', () => {
  if (!navigator.geolocation) { message.textContent = 'Localisation non disponible.'; return; }
  message.textContent = 'Recherche…';
  navigator.geolocation.getCurrentPosition(({ coords }) => {
    const liste = document.getElementById('cooks');
    if (!liste) { message.textContent = ''; return; }
    [...liste.children].map(carte => {
      const d = km(coords.latitude, coords.longitude, Number(carte.dataset.lat), Number(carte.dataset.lng));
      let texte = carte.querySelector('.distance');
      if (!texte) { texte = carte.appendChild(document.createElement('p')); texte.className = 'distance'; }
      texte.textContent = d < 1 ? 'À environ 1 km ou moins' : `À environ ${Math.round(d)} km`;
      return [d, carte];
    }).sort((x, y) => x[0] - y[0]).forEach(([, carte]) => liste.appendChild(carte));
    message.textContent = 'Les plus proches en premier.';
  }, () => { message.textContent = 'Position refusée ou introuvable. Choisissez une ville.'; }, { timeout: 10000 });
});
