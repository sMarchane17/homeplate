const $ = s => document.querySelector(s);

// Quantités et total.
const total = () => {
  const cents = [...document.querySelectorAll('[data-price]')].reduce((t, i) => t + Number(i.dataset.price) * (Number(i.value) || 0), 0);
  if ($('#total')) $('#total').textContent = (cents / 100).toLocaleString('fr-CA', { style: 'currency', currency: 'CAD' });
};
document.addEventListener('input', e => { if (e.target.matches('[data-price]')) total(); });
document.addEventListener('click', e => {
  const step = e.target.closest('[data-step]');
  if (step) {
    const input = step.parentElement.querySelector('input');
    input.value = Math.min(20, Math.max(0, (Number(input.value) || 0) + Number(step.dataset.step)));
    total();
  }
  if (e.target.closest('#ingredients button')) e.target.closest('span').remove();
});

// Ingrédients : choisir dans la liste ou en ajouter.
const addIngredient = name => {
  name = name.trim();
  const box = $('#ingredients');
  if (!name || [...box.querySelectorAll('input')].some(i => i.value.toLowerCase() === name.toLowerCase())) return;
  const chip = document.createElement('span');
  const hidden = Object.assign(document.createElement('input'), { type: 'hidden', name: 'ingredients', value: name });
  const remove = Object.assign(document.createElement('button'), { type: 'button', textContent: '×' });
  remove.setAttribute('aria-label', `Retirer ${name}`);
  chip.append(name, hidden, remove);
  box.append(chip);
};
$('#ingredient-list')?.addEventListener('change', e => { addIngredient(e.target.value); e.target.value = ''; });
const addTyped = () => { addIngredient($('#ingredient-new').value); $('#ingredient-new').value = ''; };
$('#ingredient-add')?.addEventListener('click', addTyped);
$('#ingredient-new')?.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addTyped(); } });

// Photos : réduites dans le navigateur avant l'envoi (les photos de téléphone sont lourdes).
document.querySelectorAll('[data-photo]').forEach(field => field.addEventListener('change', async () => {
  const file = field.files[0];
  if (!file) return;
  const button = field.form.querySelector('button.wide');
  button.disabled = true;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(done => canvas.toBlob(done, 'image/jpeg', 0.82));
    const data = new DataTransfer();
    data.items.add(new File([blob], 'photo.jpg', { type: 'image/jpeg' }));
    field.files = data.files;
  } catch { /* format non lisible ici : le serveur vérifiera */ }
  const preview = field.closest('label').nextElementSibling;
  preview.src = URL.createObjectURL(field.files[0]);
  preview.hidden = false;
  button.disabled = false;
}));

// Près de moi : la position reste dans le navigateur.
const km = (a, b, c, d) => {
  const r = x => x * Math.PI / 180;
  const h = Math.sin(r(c - a) / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(r(d - b) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};
$('#near')?.addEventListener('click', () => {
  const say = t => { $('#near-msg').textContent = t; };
  if (!navigator.geolocation) return say('Localisation non disponible.');
  say('Recherche…');
  navigator.geolocation.getCurrentPosition(({ coords }) => {
    const list = $('#cooks');
    if (!list) return say('');
    [...list.children].map(card => {
      const d = km(coords.latitude, coords.longitude, Number(card.dataset.lat), Number(card.dataset.lng));
      const text = card.querySelector('.distance') || card.querySelector('.pad').appendChild(Object.assign(document.createElement('p'), { className: 'distance' }));
      text.textContent = d < 1 ? 'À environ 1 km ou moins' : `À environ ${Math.round(d)} km`;
      return [d, card];
    }).sort((x, y) => x[0] - y[0]).forEach(([, card]) => list.append(card));
    say('Les plus proches en premier.');
  }, () => say('Position refusée ou introuvable.'), { timeout: 10000 });
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
