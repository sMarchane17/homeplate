const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money = c => (c / 100).toLocaleString('fr-CA', { style: 'currency', currency: 'CAD' });
const STATUS = { new: 'En attente du cuisinier', accepted: 'Acceptée', ready: 'Prête', done: 'Remise', refused: 'Refusée' };

const layout = (title, body) => `<!doctype html><html lang="fr-CA"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} · Plats Maison</title>
<link rel="stylesheet" href="/style.css"></head><body><header><a href="/">🍲 Plats Maison</a></header><main>${body}</main></body></html>`;

const field = (label, name, attrs = '') => `<label>${label}<input name="${name}" ${attrs}></label>`;
const button = (action, label, cls = '') => `<form method="post" action="${esc(action)}" class="inline"><button class="${cls}">${label}</button></form>`;

export const home = ({ cooks, cities, city, q }) => layout('Cuisiniers', `
<h1>Des plats faits par des cuisiniers d’ici</h1>
<form class="search"><select name="ville"><option value="">Toutes les villes</option>
${cities.map(c => `<option ${c === city ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
<input name="q" value="${esc(q)}" placeholder="Spécialité ou plat"><button>Chercher</button></form>
<p><button type="button" id="near">📍 Trier par distance</button> <span id="near-msg" role="status"></span></p>
${cooks.length ? `<div class="grid" id="cooks">${cooks.map(c => `<a class="card" href="/cuisinier/${c.id}" data-lat="${Number(c.lat)}" data-lng="${Number(c.lng)}"><h2>${esc(c.name)}</h2>
<p><b>${esc(c.specialty)}</b></p><p>📍 ${esc([c.neighborhood, c.city].filter(Boolean).join(', '))}</p></a>`).join('')}</div>` : '<p>Aucun cuisinier trouvé pour le moment.</p>'}<script src="/proximite.js"></script>`);

export const menu = ({ cook, dishes, minPickup, error }) => layout(cook.name, `
<h1>${esc(cook.name)}</h1><p><b>${esc(cook.specialty)}</b> · 📍 ${esc([cook.neighborhood, cook.city].filter(Boolean).join(', '))}</p>
${error ? `<p class="error">${esc(error)}</p>` : ''}
${dishes.length ? `<form method="post" action="/cuisinier/${cook.id}/commander">
${dishes.map(d => `<div class="row"><div><b>${esc(d.name)}</b><br><small>${esc(d.description)}</small><br>${money(d.price_cents)}</div>
<input type="number" name="qty_${d.id}" min="0" max="20" value="0" aria-label="Quantité : ${esc(d.name)}"></div>`).join('')}
<h2>Ramassage</h2>
${field('Votre nom', 'name', 'required maxlength="80"')}
${field('Téléphone', 'phone', 'type="tel" required maxlength="30"')}
${field('Date et heure de ramassage', 'pickup_at', `type="datetime-local" required min="${minPickup}"`)}
${field('Note ou allergie (facultatif)', 'note', 'maxlength="300"')}
<p><small>Vous payez le cuisinier directement. L’adresse s’affiche quand il accepte la commande. Votre nom, téléphone et note sont transmis au cuisinier.</small></p>
<button>Envoyer ma commande</button></form>` : '<p>Aucun plat offert pour le moment.</p>'}`);

const itemList = items => `<ul>${items.map(i => `<li>${i.qty} × ${esc(i.name)} (${money(i.price_cents * i.qty)})</li>`).join('')}</ul>`;

export const orderPage = ({ order, items }) => layout('Ma commande', `
<h1>Commande n° ${order.id}</h1><p class="badge">${STATUS[order.status]}</p>
${itemList(items)}<p><b>Total : ${money(order.total_cents)}</b></p><p>Ramassage : ${esc(order.pickup_at.replace('T', ' à '))}</p>
${['accepted', 'ready', 'done'].includes(order.status)
  ? `<p><b>Adresse :</b> ${esc(order.pickup_address)}, ${esc(order.city)}</p><p><b>Paiement :</b> ${order.interac ? `virement Interac à ${esc(order.interac)} ou ` : ''}en personne au ramassage.</p>`
  : order.status === 'new' ? '<p>Le cuisinier doit accepter votre commande. Gardez le lien de cette page et revenez voir. Ne payez rien pour le moment.</p>' : ''}`);

export const cookPage = ({ cook, dishes, orders }) => layout('Mon espace', `
<h1>Espace de ${esc(cook.name)}</h1><p><small>Ce lien est privé : ne le partagez pas.</small></p>
<h2>Commandes</h2>${orders.length ? orders.map(o => `<div class="card"><b>n° ${o.id}</b> · ${STATUS[o.status]} · ${esc(o.pickup_at.replace('T', ' à '))}
<br>${esc(o.customer_name)} · ${esc(o.customer_phone)}${o.note ? `<br>Note : ${esc(o.note)}` : ''}${itemList(o.items)}
${o.status === 'new' ? button(`/c/${cook.token}/commande/${o.id}/accepted`, 'Accepter') + ' ' + button(`/c/${cook.token}/commande/${o.id}/refused`, 'Refuser', 'alt') : ''}
${o.status === 'accepted' ? button(`/c/${cook.token}/commande/${o.id}/ready`, 'Marquer prête') : ''}
${o.status === 'ready' ? button(`/c/${cook.token}/commande/${o.id}/done`, 'Marquer remise') : ''}</div>`).join('') : '<p>Aucune commande.</p>'}
<h2>Mes plats</h2>${dishes.map(d => `<div class="row"><div>${esc(d.name)} · ${money(d.price_cents)} ${d.available ? '' : '(masqué)'}</div>
${button(`/c/${cook.token}/plat/${d.id}`, d.available ? 'Masquer' : 'Afficher', 'alt')}</div>`).join('')}
<form method="post" action="/c/${cook.token}/plat"><h3>Ajouter un plat</h3>
${field('Nom', 'name', 'required maxlength="80"')}${field('Description et allergènes', 'description', 'maxlength="300"')}
${field('Prix ($)', 'price', 'type="number" step="0.01" min="1" max="500" required')}<button>Ajouter</button></form>`);

export const adminPage = ({ cooks, orders, baseUrl }) => layout('Admin', `
<h1>Administration</h1><h2>Cuisiniers</h2>
${cooks.map(c => `<div class="card"><b>${esc(c.name)}</b> · ${esc(c.city)} · ${c.active ? 'actif' : 'désactivé'}
<br>Permis / avis : ${esc(c.permit)}<br>Lien privé à lui envoyer : <code>${esc(baseUrl)}/c/${c.token}</code><br>
${button(`/admin/cuisinier/${c.id}/toggle`, c.active ? 'Désactiver' : 'Activer', 'alt')}</div>`).join('')}
<form method="post" action="/admin/cuisinier"><h3>Ajouter un cuisinier vérifié</h3>
${field('Nom', 'name', 'required')}${field('Spécialité', 'specialty', 'required')}${field('Ville', 'city', 'required')}
${field('Quartier', 'neighborhood')}${field('Adresse de ramassage', 'pickup_address', 'required')}
${field('Position (facultatif : trouvée à partir de l’adresse)', 'position', 'placeholder="45.57, -73.69"')}
<p><small>Recherche d’adresse : © les contributeurs d’OpenStreetMap.</small></p>
${field('Courriel', 'email', 'type="email" required')}${field('Courriel ou téléphone Interac (facultatif)', 'interac')}${field('N° de permis ou preuve de l’avis à la santé publique', 'permit', 'required')}
<button>Ajouter</button></form>
<h2>Commandes récentes</h2>${orders.map(o => `<div class="row"><div>n° ${o.id} · ${esc(o.cook_name)} · ${money(o.total_cents)} · ${STATUS[o.status]}</div></div>`).join('')}`);

export const message = (title, text) => layout(title, `<h1>${esc(title)}</h1><p>${esc(text)}</p><p><a href="/">Retour à l’accueil</a></p>`);
