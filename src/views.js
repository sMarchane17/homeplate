import { TAGS, INGREDIENTS, ALLERGENS, DAYS } from './lists.js';

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = c => (c / 100).toLocaleString('fr-CA', { style: 'currency', currency: 'CAD' });
const when = s => new Date(`${s}:00Z`).toLocaleString('fr-CA', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });
const STATUS = { new: 'En attente', accepted: 'Acceptée', ready: 'Prête', done: 'Remise', refused: 'Refusée' };
const badge = (s, cancelled) => `<span class="badge ${s}">${cancelled ? 'Annulée' : STATUS[s]}</span>`;
const allergenLine = d => (d.allergens?.length ? `<p class="allergens">⚠️ Allergènes : ${esc(d.allergens.join(', '))}</p>`
  : `<p class="muted small">${d.allergens_declared ? 'Aucun allergène prioritaire déclaré' : 'Allergènes non précisés : demandez au cuisinier'}</p>`);
const hours = c => `${c.pickup_days.length === 7 ? 'Tous les jours' : [1, 2, 3, 4, 5, 6, 0].filter(d => c.pickup_days.includes(d)).map(d => DAYS[d]).join(', ')}, de ${esc(c.pickup_from)} à ${esc(c.pickup_to)}`;
const place = c => esc([c.neighborhood, c.city].filter(Boolean).join(', '));
const chips = a => (a?.length ? `<p class="chips">${a.map(t => `<span>${esc(t)}</span>`).join('')}</p>` : '');
const img = (photo, alt, cls = 'thumb') => (photo ? `<img class="${cls}" src="/photo/${Number(photo)}" alt="${esc(alt)}" loading="lazy">`
  : `<div class="${cls} placeholder" aria-hidden="true">🍲</div>`);
const post = (action, label, cls = '') => `<form method="post" action="${esc(action)}" class="inline"><button class="btn ${cls}">${label}</button></form>`;
const input = (label, name, value = '', attrs = '') => `<label>${label}<input name="${name}" value="${esc(value)}" ${attrs}></label>`;
const alert = error => (error ? `<p class="alert error" role="alert">${esc(error)}</p>` : '');
const empty = (text, extra = '') => `<div class="empty"><div>🍽️</div><p>${text}</p>${extra}</div>`;

function layout({ user, path = '', title, body, refresh, testEnv }) {
  const link = (href, label) => `<a href="${href}" ${path === href ? 'aria-current="page"' : ''}>${label}</a>`;
  const nav = [link('/', 'Explorer')];
  if (user?.role === 'client') nav.push(link('/mes-commandes', 'Mes commandes'));
  if (user?.role === 'cook') nav.push(link('/cuisine', 'Tableau de bord'), link('/cuisine/plats', 'Mes plats'), link('/cuisine/profil', 'Profil'), link('/mes-commandes', 'Mes achats'));
  if (user?.role === 'admin') nav.push(link('/admin', 'Administration'));
  if (user && user.role !== 'admin') nav.push(link('/compte', 'Mon compte'));
  nav.push(user ? post('/deconnexion', 'Déconnexion', 'ghost') : `${link('/connexion', 'Connexion')}${link('/inscription', 'Inscription')}`);
  return `<!doctype html><html lang="fr-CA"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
${refresh ? `<meta http-equiv="refresh" content="${refresh}">` : ''}<title>${esc(title)} · HomePlate</title><link rel="icon" href="/icon-192.png"><link rel="apple-touch-icon" href="/icon-192.png"><link rel="manifest" href="/manifest.webmanifest"><meta name="theme-color" content="#c2461f"><link rel="stylesheet" href="/style.css"><script src="/app.js" defer></script></head>
<body>${testEnv ? '<p class="test-banner">ENVIRONNEMENT DE TEST · aucune vraie commande, n’entrez aucune donnée réelle</p>' : ''}<header><div class="bar"><a class="logo" href="/">🍲 HomePlate</a><nav>${nav.join('')}</nav></div></header><main>${body}</main>
<footer>HomePlate · Des plats faits maison, à ramasser près de chez vous<br><a href="/conditions">Conditions</a> · <a href="/confidentialite">Confidentialité</a></footer></body></html>`;
}

export const home = ({ cooks, cities, city, q, tag, user, path, testEnv }) => layout({ user, path, testEnv, title: 'Explorer', body: `
<section class="hero"><h1>Le goût du fait maison,<br>près de chez vous</h1><p>Commandez chez des cuisiniers indépendants et passez chercher votre repas.</p>
<form class="search"><input name="q" value="${esc(q)}" placeholder="Plat, ingrédient, cuisinier…" aria-label="Recherche">
<select name="ville" aria-label="Ville"><option value="">Toutes les villes</option>${cities.map(c => `<option ${c === city ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
${tag ? `<input type="hidden" name="tag" value="${esc(tag)}">` : ''}<button class="btn">Chercher</button></form></section>
<nav class="filters" aria-label="Spécialités"><a href="/" ${tag ? '' : 'class="on"'}>Tout</a>${TAGS.map(t => `<a href="/?tag=${encodeURIComponent(t)}" ${t === tag ? 'class="on"' : ''}>${t}</a>`).join('')}</nav>
<div class="head"><h2>${cooks.length} cuisinier${cooks.length > 1 ? 's' : ''}</h2><div><span id="near-msg" role="status"></span> <button type="button" class="btn ghost" id="near">📍 Près de moi</button></div></div>
${cooks.length ? `<div class="grid" id="cooks">${cooks.map(c => `<a class="card cook" href="/cuisinier/${c.id}" data-lat="${Number(c.lat)}" data-lng="${Number(c.lng)}">
${img(c.photo_id || c.dish_photo, c.name, 'cover')}<div class="pad"><h3>${esc(c.name)}</h3>${c.rating ? `<p>★ ${Number(c.rating).toFixed(1)}</p>` : ''}<p class="muted">📍 ${place(c)} · ${c.dish_count} plat${c.dish_count > 1 ? 's' : ''}</p>
${c.tags.length ? chips(c.tags.slice(0, 3)) : `<p>${esc(c.specialty)}</p>`}</div></a>`).join('')}</div>` : empty('Aucun cuisinier ne correspond pour le moment.', '<a class="btn" href="/inscription?role=cuisinier">Devenir cuisinier</a>')}` });

export const menu = ({ cook, dishes, reviews = [], minPickup, day, error, user, path, testEnv }) => layout({ user, path, testEnv, title: cook.name, body: `
<section class="profile">${img(cook.photo_id, cook.name, 'avatar')}<div><h1>${esc(cook.name)}</h1><p class="muted">📍 ${place(cook)}</p>${chips(cook.tags)}<p>${esc(cook.bio)}</p><p>🕒 Ramassage : <b>${hours(cook)}</b></p></div></section>
${alert(error)}${dishes.length ? `<form method="post" action="/cuisinier/${cook.id}/commander" class="order-layout"><div>
${dishes.map(d => `<article class="card dish">${img(d.photo_id, d.name)}<div class="grow"><h3>${esc(d.name)}</h3><p class="muted">${esc(d.description)}</p>${chips(d.ingredients)}${allergenLine(d)}<b>${money(d.price_cents)}</b>${d.daily_qty ? `<p class="muted small">${d.left ? `Reste ${d.left}` : 'Épuisé'} pour le ${new Date(`${day}T12:00Z`).toLocaleDateString('fr-CA', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' })} · ${d.daily_qty} par jour</p>` : ''}</div>
<div class="qty"><button type="button" data-step="-1" aria-label="Retirer un ${esc(d.name)}">−</button><input type="number" name="qty_${d.id}" min="0" max="20" value="0" data-price="${Number(d.price_cents)}" aria-label="Quantité : ${esc(d.name)}"><button type="button" data-step="1" aria-label="Ajouter un ${esc(d.name)}">+</button></div></article>`).join('')}</div>
<aside class="card pad summary"><h2>Votre commande</h2><p class="total">Total : <b id="total">0,00 $</b></p>
${user ? `${input('Téléphone', 'phone', user.phone, 'type="tel" required maxlength="30"')}${input('Ramassage (heure de Montréal)', 'pickup_at', '', `type="datetime-local" required min="${minPickup}"`)}
<label>Note ou allergies<textarea name="note" maxlength="300" rows="2"></textarea></label><button class="btn wide">Envoyer la commande</button>
<p class="muted small">Vous payez le cuisinier directement. L’adresse s’affiche quand il accepte.</p>`
  : `<p>Connectez-vous pour commander.</p><a class="btn wide" href="/connexion?suite=/cuisinier/${cook.id}">Connexion</a><p><a href="/inscription?suite=/cuisinier/${cook.id}">Créer un compte</a></p>`}</aside></form>` : empty('Aucun plat offert pour le moment.')}
${reviews.length ? `<h2>Avis de clients</h2><div class="grid">${reviews.map(r => `<div class="card pad"><p>${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}</p><p>${esc(r.comment)}</p></div>`).join('')}</div>` : ''}` });

const items = o => `<ul class="items">${o.items.map(i => `<li><span>${i.qty} × ${esc(i.name)}</span><span>${money(i.price_cents * i.qty)}</span></li>`).join('')}<li><b>Total</b><b>${money(o.total_cents)}</b></li></ul>`;

export const order = ({ order: o, report, review, mine, canCancel, user, path, testEnv }) => layout({ user, path, testEnv, title: `Commande n° ${o.id}`, refresh: ['new', 'accepted'].includes(o.status) ? 30 : 0, body: `
<div class="narrow card pad"><h1>Commande n° ${o.id}</h1><p>${esc(o.cook_name)} ${badge(o.status, o.cancelled_by)}</p>
${o.status !== 'refused' ? `<ol class="steps">${['new', 'accepted', 'ready', 'done'].map((s, i) => `<li class="${i <= ['new', 'accepted', 'ready', 'done'].indexOf(o.status) ? 'on' : ''}">${['Envoyée', 'Acceptée', 'Prête', 'Remise'][i]}</li>`).join('')}</ol>` : `<p class="alert error">${o.cancelled_by ? `Commande annulée par ${{ client: 'le client', cuisinier: 'le cuisinier', admin: 'l’administration' }[o.cancelled_by]}${o.cancel_reason ? ` : ${esc(o.cancel_reason)}` : ''}. Ne payez rien. Si vous avez déjà payé, le cuisinier doit vous rembourser.` : 'Le cuisinier ne peut pas préparer cette commande. Ne payez rien.'}</p>`}
${items(o)}<p>🕒 Ramassage : <b>${when(o.pickup_at)}</b></p>
${['accepted', 'ready', 'done'].includes(o.status) ? `<p>📍 <b>${esc(o.pickup_address)}, ${esc(o.city)}</b></p><p>💵 ${o.interac ? `Virement Interac à <b>${esc(o.interac)}</b> ou ` : ''}paiement au ramassage.</p>`
  : o.status === 'new' ? '<p class="alert">En attente du cuisinier. La page se met à jour toute seule.</p>' : ''}
${canCancel ? `<form method="post" action="/commande/${esc(o.public_token)}/annuler">${o.status === 'accepted' ? input('Raison (facultatif)', 'reason', '', 'maxlength="300"') : ''}<button class="btn ghost">Annuler ma commande</button></form>` : ''}
${mine && o.status === 'done' ? (review ? `<p>Votre avis : ${'★'.repeat(review.rating)}</p>` : `<form method="post" action="/commande/${esc(o.public_token)}/avis"><h2>Votre avis</h2><label>Note<select name="rating" required><option value="">Choisir…</option>${[5, 4, 3, 2, 1].map(n => `<option value="${n}">${'★'.repeat(n)}</option>`).join('')}</select></label><label>Commentaire<textarea name="comment" maxlength="500" rows="2"></textarea></label><button class="btn">Publier</button></form>`) : ''}
${mine && (['accepted', 'ready', 'done'].includes(o.status) || o.cancelled_by === 'cuisinier') ? (report ? `<p class="alert">Signalement ${report.status === 'open' ? 'en cours de traitement' : `fermé : ${esc(report.resolution)}`}.</p>` : `<details><summary>Signaler un problème ou demander un remboursement</summary><form method="post" action="/commande/${esc(o.public_token)}/signaler"><label>Type<select name="kind"><option value="sante">Santé ou salubrité</option><option value="non_remis">Commande non remise</option><option value="remboursement">Demande de remboursement</option><option value="autre">Autre</option></select></label><label>Que s’est-il passé ?<textarea name="details" required maxlength="1000" rows="3"></textarea></label><p class="muted small">Malaise ou symptômes graves : appelez le 811 ou le 911.</p><button class="btn">Envoyer</button></form></details>`) : ''}</div>` });

export const myOrders = ({ orders, user, path, testEnv }) => layout({ user, path, testEnv, title: 'Mes commandes', body: `<h1>Mes commandes</h1>
${orders.length ? `<div class="grid">${orders.map(o => `<a class="card pad" href="/commande/${esc(o.public_token)}"><p>${badge(o.status, o.cancelled_by)}</p><h3>${esc(o.cook_name)}</h3><p class="muted">${when(o.pickup_at)}</p>
<p>${o.items.map(i => `${i.qty} × ${esc(i.name)}`).join(', ')}</p><b>${money(o.total_cents)}</b></a>`).join('')}</div>` : empty('Vous n’avez pas encore commandé.', '<a class="btn" href="/">Explorer les cuisiniers</a>')}` });

export const login = ({ next, error, email, user, path, testEnv }) => layout({ user, path, testEnv, title: 'Connexion', body: `<div class="narrow card pad"><h1>Connexion</h1>${alert(error)}
<form method="post" action="/connexion"><input type="hidden" name="suite" value="${esc(next)}">${input('Courriel', 'email', email, 'required autocomplete="username"')}
<label>Mot de passe<input type="password" name="password" required autocomplete="current-password"></label><button class="btn wide">Se connecter</button></form>
<p><a href="/mot-de-passe-oublie">Mot de passe oublié ?</a></p><p>Pas de compte ? <a href="/inscription">Client</a> · <a href="/inscription?role=cuisinier">Cuisinier</a></p></div>` });

const photoField = label => `<label>${label}<input type="file" name="photo" accept="image/jpeg,image/png,image/webp" data-photo></label><img class="preview" alt="" hidden>`;
const tagPicker = selected => `<fieldset><legend>Spécialités</legend><div class="pick">${TAGS.map(t => `<label><input type="checkbox" name="tags" value="${t}" ${selected?.includes(t) ? 'checked' : ''}><span>${t}</span></label>`).join('')}</div></fieldset>`;
const profileFields = v => `${input('Nom affiché de votre cuisine', 'cook_name', v.cook_name, 'required maxlength="80"')}${tagPicker(v.tags)}
<label>Présentation<textarea name="bio" maxlength="600" rows="3">${esc(v.bio)}</textarea></label>
${input('Adresse de ramassage', 'pickup_address', v.pickup_address, 'required autocomplete="street-address"')}
<div class="two">${input('Ville', 'city', v.city, 'required')}${input('Quartier', 'neighborhood', v.neighborhood)}</div>
<p class="muted small">La position est trouvée à partir de l’adresse, puis arrondie à environ 1 km. © contributeurs d’OpenStreetMap.</p>
${input('N° de permis MAPAQ', 'permit', v.permit, 'required')}${input('Date d’expiration du permis', 'permit_expires', v.permit_expires, 'type="date" required')}
${input('N° d’attestation de formation en hygiène et salubrité', 'training', v.training, 'required')}${input('Courriel ou téléphone Interac (facultatif)', 'interac', v.interac)}`;

export const signup = ({ role, values: v, next, error, user, path, testEnv }) => layout({ user, path, testEnv, title: 'Inscription', body: `<div class="narrow card pad"><h1>Créer un compte</h1>
<nav class="filters"><a href="/inscription" class="${role === 'client' ? 'on' : ''}">Je veux commander</a><a href="/inscription?role=cuisinier" class="${role === 'cook' ? 'on' : ''}">Je veux cuisiner</a></nav>${alert(error)}
<form method="post" action="/inscription"><input type="hidden" name="role" value="${role}"><input type="hidden" name="suite" value="${esc(next)}">
${input('Votre nom', 'name', v.name, 'required autocomplete="name"')}${input('Courriel', 'email', v.email, 'type="email" required autocomplete="email"')}${input('Téléphone', 'phone', v.phone, 'type="tel" required autocomplete="tel"')}
<label>Mot de passe (8 caractères ou plus)<input type="password" name="password" minlength="8" required autocomplete="new-password"></label>
${role === 'cook' ? `<h2>Votre cuisine</h2>${profileFields(v)}<p class="alert">Votre profil sera visible après vérification de votre permis.</p>` : ''}<label><input type="checkbox" name="terms" value="oui" required> J’accepte les <a href="/conditions" target="_blank">conditions</a> et la <a href="/confidentialite" target="_blank">politique de confidentialité</a>.</label><button class="btn wide">Créer mon compte</button></form></div>` });

const stat = (value, label) => `<div class="card stat"><b>${value}</b><span>${label}</span></div>`;
const review = cook => (!cook.active ? '<p class="alert error">Votre profil est désactivé. Contactez l’administration.</p>'
  : cook.approved ? '' : '<p class="alert">⏳ Profil en cours de vérification. Ajoutez vos plats en attendant.</p>');

export const kitchenOrders = ({ cook, stats, orders, user, path, testEnv }) => {
  const card = o => `<article class="card pad"><div class="head"><b>n° ${o.id}</b>${badge(o.status, o.cancelled_by)}</div><p>🕒 <b>${when(o.pickup_at)}</b><br>${esc(o.customer_name)} · <a href="tel:${esc(o.customer_phone)}">${esc(o.customer_phone)}</a></p>
${o.note ? `<p class="alert">${esc(o.note)}</p>` : ''}${items(o)}
${o.status === 'new' ? post(`/cuisine/commande/${o.id}/accepted`, 'Accepter') + post(`/cuisine/commande/${o.id}/refused`, 'Refuser', 'ghost') : ''}
${o.status === 'accepted' ? post(`/cuisine/commande/${o.id}/ready`, 'Marquer prête') : ''}${o.status === 'ready' ? post(`/cuisine/commande/${o.id}/done`, 'Marquer remise') : ''}
${['accepted', 'ready'].includes(o.status) ? `<details><summary>Annuler cette commande</summary><form method="post" action="/cuisine/commande/${o.id}/annuler">${input('Raison envoyée au client', 'reason', '', 'required maxlength="300"')}<button class="btn ghost">Confirmer l’annulation</button></form></details>` : ''}${o.cancel_reason ? `<p class="muted">Raison : ${esc(o.cancel_reason)}</p>` : ''}</article>`;
  const group = (title, statuses, none) => { const l = orders.filter(o => statuses.includes(o.status)); return `<h2>${title} (${l.length})</h2>${l.length ? `<div class="grid">${l.map(card).join('')}</div>` : `<p class="muted">${none}</p>`}`; };
  return layout({ user, path, testEnv, title: 'Tableau de bord', refresh: 60, body: `<h1>Bonjour, ${esc(cook.name)}</h1>${review(cook)}${cook.review_note && !cook.approved ? `<p class="alert error">À corriger : ${esc(cook.review_note)}</p>` : ''}
${cook.paused ? '<p class="alert">Commandes en pause : vous n’apparaissez pas sur le site.</p>' : ''}${post('/cuisine/pause', cook.paused ? 'Reprendre les commandes' : 'Mettre en pause', 'ghost')}
<div class="stats">${stat(stats.fresh, 'à confirmer')}${stat(stats.today, 'ramassages aujourd’hui')}${stat(money(stats.revenue), 'remis ce mois-ci')}${stat(stats.dishes, 'plats en ligne')}</div>
${group('À confirmer', ['new'], 'Aucune nouvelle commande.')}${group('En préparation', ['accepted', 'ready'], 'Rien à préparer.')}
<details><summary>Historique</summary>${group('Terminées', ['done', 'refused'], 'Aucune.')}</details>` });
};

export const kitchenDishes = ({ cook, dishes, editing, error, user, path, testEnv }) => {
  const d = editing || {};
  const chosen = d.ingredients || [];
  const options = [...new Set([...INGREDIENTS, ...dishes.flatMap(x => x.ingredients)])].sort((a, b) => a.localeCompare(b, 'fr'));
  return layout({ user, path, testEnv, title: 'Mes plats', body: `<h1>Mes plats</h1>${review(cook)}${alert(error)}<div class="order-layout"><div>
${dishes.length ? dishes.map(x => `<article class="card dish">${img(x.photo_id, x.name)}<div class="grow"><h3>${esc(x.name)} ${x.available ? '' : '<span class="badge">Masqué</span>'}</h3><b>${money(x.price_cents)}</b>${chips(x.ingredients)}${allergenLine(x)}${x.daily_qty ? `<p class="muted small">${x.daily_qty} portions par jour</p>` : ''}
<a class="btn ghost" href="/cuisine/plats?modifier=${x.id}#form">Modifier</a> ${post(`/cuisine/plats/${x.id}/visibilite`, x.available ? 'Masquer' : 'Afficher', 'ghost')}</div></article>`).join('') : empty('Ajoutez votre premier plat.')}</div>
<form id="form" class="card pad summary" method="post" enctype="multipart/form-data" action="/cuisine/plats${editing ? `/${d.id}` : ''}"><h2>${editing ? 'Modifier le plat' : 'Nouveau plat'}</h2>
${input('Nom', 'name', d.name, 'required maxlength="80"')}${input('Prix ($)', 'price', d.price_cents ? (d.price_cents / 100).toFixed(2) : '', 'type="number" step="0.01" min="1" max="500" required')}
${input('Portions par jour (vide = sans limite)', 'daily_qty', d.daily_qty, 'type="number" min="1" max="500" step="1"')}<label>Description<textarea name="description" maxlength="300" rows="2">${esc(d.description)}</textarea></label>${photoField(editing ? 'Remplacer la photo' : 'Photo')}
<fieldset><legend>Ingrédients</legend><select id="ingredient-list" aria-label="Choisir un ingrédient"><option value="">Choisir dans la liste…</option>${options.map(i => `<option>${esc(i)}</option>`).join('')}</select>
<div class="add"><input id="ingredient-new" maxlength="40" placeholder="Autre ingrédient" aria-label="Autre ingrédient"><button type="button" class="btn ghost" id="ingredient-add">Ajouter</button></div>
<p class="chips" id="ingredients">${chosen.map(i => `<span>${esc(i)}<input type="hidden" name="ingredients" value="${esc(i)}"><button type="button" aria-label="Retirer ${esc(i)}">×</button></span>`).join('')}</p></fieldset>
<fieldset><legend>Allergènes (obligatoire)</legend><div class="pick">${ALLERGENS.map(a => `<label><input type="checkbox" name="allergens" value="${a}" ${d.allergens?.includes(a) ? 'checked' : ''}><span>${a}</span></label>`).join('')}</div>
<label><input type="checkbox" name="no_allergen" value="oui" ${d.allergens_declared && !d.allergens.length ? 'checked' : ''}> Aucun de ces allergènes</label></fieldset>
<button class="btn wide">${editing ? 'Enregistrer' : 'Ajouter le plat'}</button>${editing ? '<a href="/cuisine/plats">Annuler</a>' : ''}</form></div>` });
};

export const kitchenProfile = ({ cook, values, error, saved, user, path, testEnv }) => layout({ user, path, testEnv, title: 'Mon profil', body: `<div class="narrow card pad"><h1>Mon profil</h1>${review(cook)}${alert(error)}${saved ? '<p class="alert ok">Profil enregistré.</p>' : ''}
<form method="post" action="/cuisine/profil" enctype="multipart/form-data">${img(cook.photo_id, cook.name, 'avatar')}${photoField('Photo de profil')}<label>Photo de votre permis (visible par l’administration seulement)<input type="file" name="permit_doc" accept="image/jpeg,image/png,image/webp"></label>${cook.permit_doc_id ? '<p class="muted small">✅ Document reçu.</p>' : ''}${profileFields(values)}
<p class="muted small">Changer l’adresse, le permis ou la formation demande une nouvelle vérification.</p><button class="btn wide">Enregistrer</button></form>
<form method="post" action="/cuisine/horaires"><h2>Jours et heures de ramassage</h2><div class="pick">${[1, 2, 3, 4, 5, 6, 0].map(n => `<label><input type="checkbox" name="days" value="${n}" ${cook.pickup_days.includes(n) ? 'checked' : ''}><span>${DAYS[n]}</span></label>`).join('')}</div>
<div class="two">${input('De', 'from', cook.pickup_from, 'type="time" required')}${input('À', 'to', cook.pickup_to, 'type="time" required')}</div><button class="btn wide">Enregistrer les horaires</button></form></div>` });

export const account = ({ error, saved, user, path, testEnv }) => layout({ user, path, testEnv, title: 'Mon compte', body: `<div class="narrow card pad"><h1>Mon compte</h1>${alert(error)}${saved ? '<p class="alert ok">Enregistré.</p>' : ''}<p class="muted">${esc(user.email)}</p>
<form method="post" action="/compte">${input('Nom', 'name', user.name, 'required maxlength="80"')}${input('Téléphone', 'phone', user.phone, 'type="tel" required maxlength="30"')}<button class="btn wide">Enregistrer</button></form>
<h2>Changer le mot de passe</h2><form method="post" action="/compte/mot-de-passe">${input('Mot de passe actuel', 'current', '', 'type="password" required autocomplete="current-password"')}${input('Nouveau mot de passe (8 caractères ou plus)', 'password', '', 'type="password" minlength="8" required autocomplete="new-password"')}<button class="btn wide">Changer</button></form>
<details><summary>Supprimer mon compte</summary><p>Vos renseignements personnels sont effacés. Cette action est définitive.</p><form method="post" action="/compte/supprimer">${input('Mot de passe actuel', 'current', '', 'type="password" required autocomplete="current-password"')}<button class="btn ghost">Supprimer définitivement</button></form></details></div>` });

export const admin = ({ cooks, orders, stats, reports = [], log = [], clients = [], user, path, testEnv }) => layout({ user, path, testEnv, title: 'Administration', body: `<h1>Administration</h1>
<div class="stats">${stat(cooks.filter(c => !c.approved).length, 'à vérifier')}${stat(cooks.filter(c => c.approved && c.active).length, 'cuisiniers en ligne')}${stat(stats.clients, 'clients')}${stat(stats.orders, 'commandes')}${stat(money(stats.sales), 'ventes remises')}</div>
<h2>Signalements</h2>${reports.length ? `<div class="grid">${reports.map(r => `<article class="card pad"><p><span class="badge ${r.status === 'open' ? 'refused' : ''}">${r.status === 'open' ? 'Ouvert' : 'Fermé'}</span> <b>${esc({ sante: 'Santé ou salubrité', non_remis: 'Non remise', remboursement: 'Remboursement', autre: 'Autre' }[r.kind] || r.kind)}</b></p><p>Commande n° ${r.order_id} · ${esc(r.cook_name)} · ${money(r.total_cents)}<br>${esc(r.customer_name)} · ${esc(r.customer_phone)}</p><p>${esc(r.details)}</p>
${r.status === 'open' ? `<form method="post" action="/admin/signalement/${r.id}">${input('Décision (remboursement, suspension…)', 'resolution', '', 'required maxlength="500"')}<button class="btn">Fermer</button></form>${post(`/admin/cuisinier/${r.cook_id}/toggle`, 'Activer / désactiver le cuisinier', 'ghost')}` : `<p>Décision : ${esc(r.resolution)}</p>`}</article>`).join('')}</div>` : '<p class="muted">Aucun signalement.</p>'}
<h2>Cuisiniers</h2>${cooks.length ? `<div class="grid">${cooks.map(c => `<article class="card pad"><h3>${esc(c.name)}</h3><p><span class="badge ${c.approved && c.active ? 'ready' : 'new'}">${!c.active ? 'Désactivé' : c.approved ? 'En ligne' : 'À vérifier'}</span></p>
<p class="muted">${esc(c.pickup_address)}, ${esc(c.city)}<br>${esc(c.email)} ${esc(c.phone)}</p><p>Permis : <b>${esc(c.permit)}</b></p>
<p>Expire : ${esc(c.permit_expires || 'non indiqué')}<br>Formation : ${esc(c.training || 'non indiquée')}</p>${c.permit_doc_id ? `<p><a href="/admin/document/${c.id}" target="_blank">Voir le permis</a></p>` : ''}
${c.approved ? '' : `<form method="post" action="/admin/cuisinier/${c.id}/approuver">${[['check_permit', 'Permis vérifié auprès du MAPAQ'], ['check_training', 'Formation vérifiée'], ['check_identity', 'Identité vérifiée (appel vidéo ou visite)']].map(([n, l]) => `<label><input type="checkbox" name="${n}" value="oui" required> ${l}</label>`).join('')}${input('Notes (date de visite, constats)', 'note', c.review_note, 'maxlength="500"')}<button class="btn">Approuver</button></form>
<form method="post" action="/admin/cuisinier/${c.id}/corriger">${input('À corriger', 'note', '', 'required maxlength="500"')}<button class="btn ghost">Demander une correction</button></form>`}${post(`/admin/cuisinier/${c.id}/toggle`, c.active ? 'Désactiver' : 'Réactiver', 'ghost')}</article>`).join('')}</div>` : empty('Aucune inscription.')}
<h2>Clients</h2><div class="card pad">${clients.length ? clients.map(c => `<div class="line"><span>${esc(c.name)} · ${esc(c.email)} · ${esc(c.phone)}<br>${c.orders} commande(s), ${c.cancelled} annulée(s) par le client ${c.blocked ? '<span class="badge refused">Bloqué</span>' : ''}</span>${post(`/admin/client/${c.id}/blocage`, c.blocked ? 'Débloquer' : 'Bloquer', 'ghost')}</div>`).join('') : 'Aucun client.'}</div>
<h2>Mot de passe oublié d’un utilisateur</h2><form method="post" action="/admin/reinitialisation" class="card pad">${input('Courriel du compte', 'email', '', 'type="email" required')}<button class="btn">Créer un lien</button></form>
<h2>Journal des actions</h2><div class="card pad">${log.length ? log.map(l => `<div class="line"><span>${esc(l.action)} · ${esc(l.target)}</span><span>${new Date(l.created_at).toLocaleString('fr-CA', { timeZone: 'America/Montreal' })}</span></div>`).join('') : 'Vide.'}</div>
<h2>Commandes récentes</h2><div class="card pad">${orders.length ? orders.map(o => `<div class="line"><span>n° ${o.id} · ${esc(o.cook_name)} · ${when(o.pickup_at)}</span><span>${money(o.total_cents)} ${badge(o.status, o.cancelled_by)}</span></div>`).join('') : 'Aucune commande.'}</div>` });

export const message = ({ title, text, user, path, testEnv }) => layout({ user, path, testEnv, title, body: `<div class="narrow card pad"><h1>${esc(title)}</h1><p>${esc(text)}</p><a class="btn" href="/">Accueil</a></div>` });

export const forgot = ({ user, path, testEnv }) => layout({ user, path, testEnv, title: 'Mot de passe oublié', body: `<div class="narrow card pad"><h1>Mot de passe oublié</h1>
<form method="post" action="/mot-de-passe-oublie">${input('Courriel', 'email', '', 'type="email" required')}<button class="btn wide">Recevoir un lien</button></form></div>` });

export const reset = ({ token, error, user, path, testEnv }) => layout({ user, path, testEnv, title: 'Nouveau mot de passe', body: `<div class="narrow card pad"><h1>Nouveau mot de passe</h1>${alert(error)}
<form method="post" action="/reinitialiser/${esc(token)}"><label>Mot de passe (8 caractères ou plus)<input type="password" name="password" minlength="8" required autocomplete="new-password"></label><button class="btn wide">Enregistrer</button></form></div>` });

export const legalPage = ({ title, sections, user, path, testEnv }) => layout({ user, path, testEnv, title, body: `<div class="narrow card pad"><h1>${esc(title)}</h1>${sections.map(([h, t]) => `<h2>${esc(h)}</h2><p>${esc(t)}</p>`).join('')}</div>` });
