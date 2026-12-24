import crypto from 'node:crypto';
import express from 'express';
import multer from 'multer';
import * as views from './views.js';
import { geocode as osm } from './geocode.js';
import { TAGS, ALLERGENS } from './lists.js';
import { legal } from './legal.js';
import { newToken, sha, same, hashPassword, checkPassword, limiter } from './auth.js';

const clean = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const list = v => [v ?? []].flat();
const uniq = a => [...new Set(a)];
const wrap = fn => (req, res, next) => fn(req, res, next).catch(next);
const id = v => (/^\d{1,9}$/.test(v) ? Number(v) : 0);
// Heure locale "AAAA-MM-JJTHH:MM", comparable comme du texte.
const localTime = (date, timeZone) => new Intl.DateTimeFormat('sv-SE', { timeZone, dateStyle: 'short', timeStyle: 'short' }).format(date).replace(' ', 'T');
// Redirection interne seulement.
const safePath = v => (/^\/(?![/\\])[\w\-/]*$/.test(v || '') ? v : '');
const imageType = b => (b.length > 12 && b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg'
  : b.subarray(0, 4).toString('hex') === '89504e47' ? 'image/png'
  : b.subarray(8, 12).toString() === 'WEBP' ? 'image/webp' : null);
const round = n => Math.round(n * 100) / 100; // environ 1 km : le domicile exact reste privé

export function createApp({ db, config, mail = async () => {}, geocode = osm }) {
  const app = express();
  const one = async (sql, p) => (await db.query(sql, p)).rows[0];
  const all = async (sql, p) => (await db.query(sql, p)).rows;
  const secure = config.baseUrl.startsWith('https:');
  const orderLimit = limiter(config.ordersPerHour, 3600e3);
  const loginLimit = limiter(10, 15 * 60e3);
  const accountLimit = limiter(8, 15 * 60e3);
  // Comparé quand le courriel n'existe pas, pour que la durée de réponse ne le révèle pas.
  const dummyHash = hashPassword(newToken());
  const audit = (action, target) => db.query('INSERT INTO audit_log (action, target) VALUES ($1,$2)', [action, String(target)]);
  const signupLimit = limiter(10, 3600e3);
  const resetLimit = limiter(5, 3600e3);
  // Un courriel qui échoue ne doit jamais bloquer une commande.
  const email = (to, subject, text) => mail({ to, subject, text }).catch(e => console.error('Courriel non envoyé :', e.message));
  const now = () => localTime(new Date(), config.timeZone);
  const minPickup = () => localTime(new Date(Date.now() + config.leadHours * 3600e3), config.timeZone);
  const send = (req, res, view, data = {}, status = 200) => {
    if (req.user) res.set('Cache-Control', 'no-store');
    res.status(status).send(view({ ...data, user: req.user, testEnv: config.testEnv, path: (req.baseUrl + req.path).replace(/(.)\/$/, '$1') }));
  };
  const message = (req, res, title, text, status = 200) => send(req, res, views.message, { title, text }, status);
  const notFound = (req, res) => message(req, res, 'Introuvable', 'Cette page n’existe pas.', 404);

  app.set('trust proxy', 1);
  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' blob: data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'",
      'Permissions-Policy': 'geolocation=(self), camera=(), microphone=()' });
    if (secure) res.set('Strict-Transport-Security', 'max-age=31536000');
    if (config.testEnv) res.set('X-Robots-Tag', 'noindex');
    if (req.method === 'POST' && req.get('sec-fetch-site') === 'cross-site') return res.status(403).send('Origine refusée');
    const origin = req.get('origin');
    if (req.method === 'POST' && origin && origin !== new URL(config.baseUrl).origin) return res.status(403).send('Origine refusée');
    next();
  });
  // Verrou facultatif : tout le site exige SITE_PASSWORD (essais privés).
  // Le manifeste et les icônes restent ouverts, sinon l'installation sur mobile échoue.
  if (config.sitePassword) {
    const open = new Set(['/manifest.webmanifest', '/sw.js', '/hors-ligne.html', '/icon-192.png', '/icon-512.png', '/style.css']);
    const hash = v => crypto.createHash('sha256').update(v).digest();
    const expected = hash(config.sitePassword);
    app.use((req, res, next) => {
      if (open.has(req.path)) return next();
      const [type, value] = (req.headers.authorization || '').split(' ');
      const given = type === 'Basic' ? Buffer.from(value || '', 'base64').toString().replace(/^[^:]*:/, '') : '';
      if (crypto.timingSafeEqual(hash(given), expected)) return next();
      res.set('WWW-Authenticate', 'Basic realm="HomePlate essais", charset="UTF-8"').status(401).send('Accès réservé aux essais.');
    });
  }
  app.use(express.static('public'));
  app.use(express.urlencoded({ extended: false, limit: '50kb' }));

  app.use(wrap(async (req, res, next) => {
    const token = /(?:^|;\s*)session=([\w-]+)/.exec(req.headers.cookie || '')?.[1];
    req.token = token;
    req.user = token && await one(`SELECT u.id, u.role, u.name, u.email, u.phone, u.blocked FROM sessions s JOIN users u ON u.id=s.user_id
      WHERE s.token_hash=$1 AND s.expires_at > now()`, [sha(token)]);
    next();
  }));
  const only = (...roles) => (req, res, next) => {
    if (!req.user) return res.redirect(303, `/connexion?suite=${encodeURIComponent(safePath(req.originalUrl))}`);
    if (!roles.includes(req.user.role)) return message(req, res, 'Accès refusé', 'Votre compte ne donne pas accès à cette page.', 403);
    next();
  };

  // Photos : gardées dans la base (le disque de l'hébergeur est effacé à chaque déploiement).
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 3 * 1024 * 1024, files: 2, fields: 80, fieldSize: 2000 } }).fields([{ name: 'photo', maxCount: 1 }, { name: 'permit_doc', maxCount: 1 }]);
  const fileOf = (req, name) => req.files?.[name]?.[0];
  const savePhoto = async (file, hidden = false) => {
    const mime = file && imageType(file.buffer);
    return mime ? (await one('INSERT INTO photos (mime, data, private) VALUES ($1,$2,$3) RETURNING id', [mime, file.buffer, hidden])).id : null;
  };
  app.get('/photo/:id', wrap(async (req, res) => {
    const p = await one('SELECT mime, data FROM photos WHERE id=$1 AND NOT private', [id(req.params.id)]);
    if (!p) return notFound(req, res);
    res.set('Cache-Control', 'public, max-age=31536000, immutable').type(p.mime).send(Buffer.from(p.data));
  }));

  // ---------- Comptes ----------
  const startSession = async (res, userId, hours = 720) => {
    const token = newToken();
    await db.query(`DELETE FROM sessions WHERE expires_at < now()`);
    await db.query(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1,$2, now() + make_interval(hours => $3::int))`, [sha(token), userId, hours]);
    res.cookie('session', token, { httpOnly: true, sameSite: 'lax', secure, maxAge: hours * 3600e3 });
  };
  const home = user => ({ admin: '/admin', cook: '/cuisine', client: '/' })[user.role];

  app.get('/connexion', (req, res) => send(req, res, views.login, { next: safePath(req.query.suite) }));
  app.post('/connexion', wrap(async (req, res) => {
    const email = clean(req.body.email, 120).toLowerCase(), password = String(req.body.password || '').slice(0, 200);
    const next = safePath(req.body.suite);
    const fail = error => send(req, res, views.login, { next, error, email }, 400);
    if (!loginLimit(req.ip) || !accountLimit(email)) return fail('Trop d’essais. Réessayez dans 15 minutes.');
    let user;
    if (email === 'admin') {
      if (same(password, config.adminPassword)) {
        user = await one(`INSERT INTO users (role, name, email, password_hash) VALUES ('admin','Administration','admin','')
          ON CONFLICT (email) DO UPDATE SET name=excluded.name RETURNING *`);
      }
    } else {
      const found = await one('SELECT * FROM users WHERE email=$1', [email]);
      const valid = await checkPassword(password, found?.password_hash || await dummyHash);
      if (found && valid) user = found;
    }
    if (!user) return fail('Courriel ou mot de passe incorrect.');
    await startSession(res, user.id, user.role === 'admin' ? 8 : 720);
    res.redirect(303, next || home(user));
  }));
  app.post('/deconnexion', wrap(async (req, res) => {
    if (req.token) await db.query('DELETE FROM sessions WHERE token_hash=$1', [sha(req.token)]);
    res.clearCookie('session').redirect(303, '/');
  }));

  const newReset = async (userId, hours) => {
    const token = newToken();
    await db.query('DELETE FROM password_resets WHERE user_id=$1 OR expires_at < now()', [userId]);
    await db.query(`INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES ($1,$2, now() + make_interval(hours => $3::int))`, [sha(token), userId, hours]);
    return `${config.baseUrl}/reinitialiser/${token}`;
  };
  const findReset = token => one('SELECT user_id FROM password_resets WHERE token_hash=$1 AND expires_at > now()', [sha(token)]);
  app.get('/mot-de-passe-oublie', (req, res) => send(req, res, views.forgot));
  app.post('/mot-de-passe-oublie', wrap(async (req, res) => {
    if (resetLimit(req.ip)) {
      const user = await one(`SELECT * FROM users WHERE email=$1 AND role <> 'admin'`, [clean(req.body.email, 120).toLowerCase()]);
      if (user) await email(user.email, 'Nouveau mot de passe HomePlate', `Choisissez un nouveau mot de passe (lien valide 1 heure) :\n${await newReset(user.id, 1)}\n\nSi vous n’avez rien demandé, ignorez ce message.`);
    }
    // Même réponse que le compte existe ou non.
    message(req, res, 'Vérifiez vos courriels', 'Si un compte existe avec ce courriel, un lien vient d’être envoyé. Sinon, ou s’il n’arrive pas, contactez-nous.');
  }));
  app.get('/reinitialiser/:token', wrap(async (req, res) => (await findReset(req.params.token)
    ? send(req, res, views.reset, { token: req.params.token })
    : message(req, res, 'Lien expiré', 'Demandez un nouveau lien.', 400))));
  app.post('/reinitialiser/:token', wrap(async (req, res) => {
    const reset = await findReset(req.params.token);
    if (!reset) return message(req, res, 'Lien expiré', 'Demandez un nouveau lien.', 400);
    const password = String(req.body.password || '').slice(0, 200);
    if (password.length < 8) return send(req, res, views.reset, { token: req.params.token, error: 'Au moins 8 caractères.' }, 400);
    await db.query('UPDATE users SET password_hash=$1 WHERE id=$2', [await hashPassword(password), reset.user_id]);
    await db.query('DELETE FROM password_resets WHERE user_id=$1', [reset.user_id]);
    await db.query('DELETE FROM sessions WHERE user_id=$1', [reset.user_id]); // déconnecte partout
    message(req, res, 'Mot de passe changé', 'Vous pouvez maintenant vous connecter.');
  }));

  // ---------- Mon compte ----------
  const signedIn = only('client', 'cook');
  const showAccount = (req, res, extra = {}) => send(req, res, views.account, extra, extra.error ? 400 : 200);
  app.get('/compte', signedIn, (req, res) => showAccount(req, res, { saved: req.query.ok === '1' }));
  app.post('/compte', signedIn, wrap(async (req, res) => {
    const name = clean(req.body.name, 80), phone = clean(req.body.phone, 30);
    if (!name || !phone) return showAccount(req, res, { error: 'Indiquez votre nom et votre téléphone.' });
    await db.query('UPDATE users SET name=$1, phone=$2 WHERE id=$3', [name, phone, req.user.id]);
    res.redirect(303, '/compte?ok=1');
  }));
  const passwordOk = async req => accountLimit(req.user.email)
    && checkPassword(String(req.body.current || '').slice(0, 200), (await one('SELECT password_hash FROM users WHERE id=$1', [req.user.id])).password_hash);
  app.post('/compte/mot-de-passe', signedIn, wrap(async (req, res) => {
    const password = String(req.body.password || '').slice(0, 200);
    if (password.length < 8) return showAccount(req, res, { error: 'Le nouveau mot de passe doit contenir au moins 8 caractères.' });
    if (!await passwordOk(req)) return showAccount(req, res, { error: 'Mot de passe actuel incorrect, ou trop d’essais.' });
    await db.query('UPDATE users SET password_hash=$1 WHERE id=$2', [await hashPassword(password), req.user.id]);
    await db.query('DELETE FROM password_resets WHERE user_id=$1', [req.user.id]);
    await db.query('DELETE FROM sessions WHERE user_id=$1 AND token_hash <> $2', [req.user.id, sha(req.token)]); // autres appareils
    res.redirect(303, '/compte?ok=1');
  }));
  // Suppression : les renseignements personnels sont effacés, l'historique des commandes reste anonyme.
  app.post('/compte/supprimer', signedIn, wrap(async (req, res) => {
    const userId = req.user.id;
    if (!await passwordOk(req)) return showAccount(req, res, { error: 'Mot de passe actuel incorrect, ou trop d’essais.' });
    if (req.user.blocked) return showAccount(req, res, { error: 'Ce compte est bloqué. Contactez-nous pour le supprimer.' });
    const cook = await one('SELECT * FROM cooks WHERE user_id=$1', [userId]);
    const busy = await one(`SELECT 1 FROM orders o LEFT JOIN reports r ON r.order_id=o.id
      WHERE (o.client_id=$1 OR o.cook_id=$2) AND (o.status IN ('new','accepted','ready') OR r.status='open') LIMIT 1`, [userId, cook?.id || 0]);
    if (busy) return showAccount(req, res, { error: 'Terminez ou annulez vos commandes en cours (et attendez la fin des signalements) avant de supprimer le compte.' });
    if (cook) {
      const photos = [cook.photo_id, cook.permit_doc_id, ...(await all('SELECT photo_id FROM dishes WHERE cook_id=$1', [cook.id])).map(d => d.photo_id)].filter(Boolean);
      await db.query(`UPDATE cooks SET active=FALSE, approved=FALSE, name='Cuisinier retiré', email='', pickup_address='', neighborhood='', interac='', bio='', photo_id=NULL, permit_doc_id=NULL, lat=0, lng=0 WHERE id=$1`, [cook.id]);
      await db.query('UPDATE dishes SET available=FALSE, photo_id=NULL WHERE cook_id=$1', [cook.id]);
      await db.query('DELETE FROM photos WHERE id = ANY($1::int[])', [photos]);
    }
    await db.query(`UPDATE orders SET customer_name='Compte supprimé', customer_phone='', note='' WHERE client_id=$1`, [userId]);
    await db.query(`UPDATE users SET name='Compte supprimé', email='supprime-'||id||'@invalide', phone='', password_hash='', deleted_at=now() WHERE id=$1`, [userId]);
    await db.query('DELETE FROM sessions WHERE user_id=$1', [userId]);
    await db.query('DELETE FROM password_resets WHERE user_id=$1', [userId]);
    res.clearCookie('session');
    req.user = null;
    message(req, res, 'Compte supprimé', 'Vos renseignements personnels ont été effacés.');
  }));

  const pages = legal(config.contactEmail || '[courriel de contact à configurer]');
  for (const [slug, [title, sections]] of Object.entries(pages)) {
    app.get(`/${slug}`, (req, res) => send(req, res, views.legalPage, { title, sections }));
  }

  app.get('/inscription', (req, res) => send(req, res, views.signup, { role: req.query.role === 'cuisinier' ? 'cook' : 'client', values: {}, next: safePath(req.query.suite) }));

  // Lit et valide le profil d'un cuisinier. La position vient de l'adresse.
  const readProfile = async (body, previous) => {
    const p = {
      name: clean(body.cook_name, 80), city: clean(body.city, 60), neighborhood: clean(body.neighborhood, 60),
      pickup_address: clean(body.pickup_address), permit: clean(body.permit), training: clean(body.training, 80), permit_expires: clean(body.permit_expires, 10), interac: clean(body.interac, 120), bio: clean(body.bio, 600),
      tags: uniq(list(body.tags).filter(t => TAGS.includes(t))),
    };
    if (!p.name || !p.city || !p.pickup_address || !p.permit) return { error: 'Remplissez tous les champs obligatoires.' };
    if (!p.training) return { error: 'Indiquez le numéro d’attestation de formation en hygiène et salubrité.' };
    if (!/^\d{4}-\d\d-\d\d$/.test(p.permit_expires) || p.permit_expires < now().slice(0, 10)) return { error: 'Indiquez la date d’expiration d’un permis encore valide.' };
    if (!p.tags.length) return { error: 'Choisissez au moins une spécialité.' };
    if (previous && previous.pickup_address === p.pickup_address && previous.city === p.city) Object.assign(p, { lat: previous.lat, lng: previous.lng });
    else {
      const found = await geocode(p.pickup_address, p.city).catch(e => { console.error(e.message); return null; });
      if (!found) return { error: 'Adresse introuvable. Vérifiez le numéro, la rue et la ville.' };
      [p.lat, p.lng] = found.map(round);
    }
    p.specialty = p.tags.join(' · ');
    return { profile: p };
  };

  app.post('/inscription', wrap(async (req, res) => {
    const role = req.body.role === 'cook' ? 'cook' : 'client';
    const next = safePath(req.body.suite);
    const fail = error => send(req, res, views.signup, { role, next, error, values: { ...req.body, password: '', tags: list(req.body.tags) } }, 400);
    if (!signupLimit(req.ip)) return fail('Trop d’inscriptions. Réessayez plus tard.');
    const name = clean(req.body.name, 80), email = clean(req.body.email, 120).toLowerCase(), phone = clean(req.body.phone, 30);
    const password = String(req.body.password || '').slice(0, 200);
    if (!name || !phone || !/^\S+@\S+\.\S+$/.test(email)) return fail('Indiquez votre nom, un courriel valide et votre téléphone.');
    if (req.body.terms !== 'oui') return fail('Acceptez les conditions pour créer un compte.');
    if (password.length < 8) return fail('Le mot de passe doit contenir au moins 8 caractères.');
    if (await one('SELECT 1 FROM users WHERE email=$1', [email])) return fail('Un compte existe déjà avec ce courriel.');
    let profile;
    if (role === 'cook') {
      const read = await readProfile(req.body);
      if (read.error) return fail(read.error);
      profile = read.profile;
    }
    const user = await one('INSERT INTO users (role, name, email, phone, password_hash, terms_accepted_at) VALUES ($1,$2,$3,$4,$5, now()) RETURNING *',
      [role, name, email, phone, await hashPassword(password)]);
    if (profile) {
      const p = profile;
      await db.query(`INSERT INTO cooks (user_id, email, name, specialty, city, neighborhood, pickup_address, permit, interac, bio, tags, lat, lng, training, permit_expires)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [user.id, email, p.name, p.specialty, p.city, p.neighborhood, p.pickup_address, p.permit, p.interac, p.bio, p.tags, p.lat, p.lng, p.training, p.permit_expires]);
    }
    await startSession(res, user.id);
    res.redirect(303, next || home(user));
  }));

  // ---------- Public et client ----------
  // La date est produite par le serveur (format fixe), jamais par l'utilisateur.
  const visible = () => `c.active AND c.approved AND NOT c.paused AND (c.permit_expires='' OR c.permit_expires >= '${now().slice(0, 10)}')`;
  app.get('/', wrap(async (req, res) => {
    const city = clean(req.query.ville, 60), q = clean(req.query.q, 60), tag = clean(req.query.tag, 40);
    const cooks = await all(`SELECT c.*, (SELECT round(avg(rating),1) FROM reviews r WHERE r.cook_id=c.id) AS rating, (SELECT count(*) FROM dishes d WHERE d.cook_id=c.id AND d.available)::int AS dish_count,
      (SELECT d.photo_id FROM dishes d WHERE d.cook_id=c.id AND d.available AND d.photo_id IS NOT NULL ORDER BY d.id DESC LIMIT 1) AS dish_photo
      FROM cooks c WHERE ${visible()} AND ($1='' OR c.city=$1) AND ($3='' OR $3 = ANY(c.tags))
      AND ($2='' OR c.name ILIKE '%'||$2||'%' OR c.specialty ILIKE '%'||$2||'%' OR EXISTS (SELECT 1 FROM dishes d WHERE d.cook_id=c.id AND d.available
        AND (d.name ILIKE '%'||$2||'%' OR array_to_string(d.ingredients, ' ') ILIKE '%'||$2||'%')))
      ORDER BY dish_count DESC, c.name`, [city, q, tag]);
    const cities = (await all(`SELECT DISTINCT c.city FROM cooks c WHERE ${visible()} ORDER BY c.city`)).map(r => r.city);
    send(req, res, views.home, { cooks, cities, city, q, tag });
  }));

  const findCook = cookId => one(`SELECT c.* FROM cooks c WHERE c.id=$1 AND ${visible()}`, [cookId]);
  const showMenu = async (req, res, cook, error) => {
    const dishes = await all('SELECT * FROM dishes WHERE cook_id=$1 AND available ORDER BY id', [cook.id]);
    const reviews = await all('SELECT rating, comment FROM reviews WHERE cook_id=$1 ORDER BY created_at DESC LIMIT 20', [cook.id]);
    const day = minPickup().slice(0, 10);
    const sold = await all(`SELECT i.dish_id, sum(i.qty)::int AS n FROM order_items i JOIN orders o ON o.id=i.order_id
      WHERE o.cook_id=$1 AND o.status <> 'refused' AND left(o.pickup_at, 10)=$2 GROUP BY i.dish_id`, [cook.id, day]);
    for (const d of dishes) d.left = d.daily_qty && Math.max(d.daily_qty - (sold.find(s => s.dish_id === d.id)?.n || 0), 0);
    send(req, res, views.menu, { cook, dishes, reviews, minPickup: minPickup(), day, error }, error ? 400 : 200);
  };
  app.get('/cuisinier/:id', wrap(async (req, res) => {
    const cook = await findCook(id(req.params.id));
    return cook ? showMenu(req, res, cook) : notFound(req, res);
  }));

  app.post('/cuisinier/:id/commander', only('client', 'cook', 'admin'), wrap(async (req, res) => {
    const cook = await findCook(id(req.params.id));
    if (!cook) return notFound(req, res);
    if (req.user.blocked) return showMenu(req, res, cook, 'Votre compte ne peut plus commander. Contactez-nous.');
    const dishes = await all('SELECT * FROM dishes WHERE cook_id=$1 AND available', [cook.id]);
    const items = dishes.map(d => ({ dish_id: d.id, name: d.name, price_cents: d.price_cents, qty: Number(req.body[`qty_${d.id}`] || 0) }))
      .filter(d => Number.isInteger(d.qty) && d.qty > 0 && d.qty <= 20);
    const phone = clean(req.body.phone, 30), pickup = clean(req.body.pickup_at, 16);
    if (!items.length) return showMenu(req, res, cook, 'Choisissez au moins un plat.');
    if (!phone) return showMenu(req, res, cook, 'Indiquez votre téléphone.');
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(pickup) || pickup < minPickup()) return showMenu(req, res, cook, `Choisissez un ramassage au moins ${config.leadHours} h à l’avance.`);
    if (pickup > localTime(new Date(Date.now() + 30 * 86400e3), config.timeZone)) return showMenu(req, res, cook, 'Choisissez un ramassage dans les 30 prochains jours.');
    const weekday = new Date(`${pickup.slice(0, 10)}T12:00Z`).getUTCDay(), time = pickup.slice(11);
    if (!cook.pickup_days.includes(weekday) || time < cook.pickup_from || time > cook.pickup_to) return showMenu(req, res, cook, 'Ce cuisinier n’offre pas le ramassage à ce moment. Consultez ses jours et heures.');
    const waiting = await one(`SELECT count(*)::int AS n FROM orders WHERE client_id=$1 AND status='new'`, [req.user.id]);
    if (waiting.n >= 3) return showMenu(req, res, cook, 'Vous avez déjà 3 commandes en attente.');
    if (!orderLimit(req.user.id)) return showMenu(req, res, cook, 'Trop de commandes. Réessayez plus tard.');
    const total = items.reduce((t, i) => t + i.price_cents * i.qty, 0);
    const token = newToken();
    let order;
    try {
      order = await one(`WITH o AS (
        INSERT INTO orders (cook_id, client_id, public_token, customer_name, customer_phone, pickup_at, note, total_cents)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id),
      i AS (INSERT INTO order_items (order_id, dish_id, name, price_cents, qty)
        SELECT o.id, x.dish_id, x.name, x.price_cents, x.qty FROM o, jsonb_to_recordset($9::jsonb) AS x(dish_id int, name text, price_cents int, qty int))
      SELECT id FROM o`,
      [cook.id, req.user.id, token, req.user.name, phone, pickup, clean(req.body.note, 300), total, JSON.stringify(items)]);
    } catch (e) {
      const full = /QUANTITE:(\d+):(\d+)/.exec(e.message);
      if (!full) throw e;
      const dish = dishes.find(d => d.id === Number(full[1]));
      return showMenu(req, res, cook, `« ${dish.name} » : il reste ${full[2]} portion(s) pour ce jour-là.`);
    }
    await email(cook.email, `Nouvelle commande n° ${order.id}`, `Ramassage : ${pickup.replace('T', ' à ')}\nAcceptez ou refusez : ${config.baseUrl}/cuisine`);
    res.redirect(303, `/commande/${token}`);
  }));

  const withItems = async orders => {
    const items = orders.length ? await all('SELECT * FROM order_items WHERE order_id = ANY($1::int[]) ORDER BY id', [orders.map(o => o.id)]) : [];
    return orders.map(o => ({ ...o, items: items.filter(i => i.order_id === o.id) }));
  };
  app.get('/commande/:token', wrap(async (req, res) => {
    const order = await one('SELECT o.*, c.name AS cook_name, c.pickup_address, c.city, c.interac FROM orders o JOIN cooks c ON c.id=o.cook_id WHERE public_token=$1', [req.params.token]);
    if (!order) return notFound(req, res);
    const report = await one('SELECT * FROM reports WHERE order_id=$1', [order.id]);
    const review = await one('SELECT * FROM reviews WHERE order_id=$1', [order.id]);
    const mine = Boolean(req.user) && req.user.id === order.client_id;
    const canCancel = mine && (order.status === 'new' || (order.status === 'accepted' && order.pickup_at >= minPickup()));
    send(req, res, views.order, { order: (await withItems([order]))[0], report, review, mine, canCancel });
  }));
  const myOrder = req => one('SELECT * FROM orders WHERE public_token=$1 AND client_id=$2', [req.params.token, req.user.id]);
  const anyone = only('client', 'cook', 'admin');
  app.post('/commande/:token/annuler', anyone, wrap(async (req, res) => {
    const o = await myOrder(req);
    if (!o) return notFound(req, res);
    // Après acceptation, le client peut annuler seulement avant le délai de préparation.
    const late = o.pickup_at < minPickup();
    const reason = clean(req.body.reason, 300);
    const done = await one(`UPDATE orders SET status='refused', cancelled_by='client', cancel_reason=$2
      WHERE id=$1 AND (status='new' OR (status='accepted' AND NOT $3::boolean)) RETURNING id`, [o.id, reason, late]);
    if (!done) return message(req, res, 'Annulation impossible', `Il est trop tard pour annuler en ligne (moins de ${config.leadHours} h, ou commande déjà prête). Appelez le cuisinier.`, 400);
    if (o.status === 'accepted') {
      const cook = await one('SELECT email FROM cooks WHERE id=$1', [o.cook_id]);
      await email(cook.email, `Commande n° ${o.id} annulée par le client`, `${reason}\n${config.baseUrl}/cuisine`);
    }
    res.redirect(303, `/commande/${o.public_token}`);
  }));
  app.post('/commande/:token/signaler', anyone, wrap(async (req, res) => {
    const o = await myOrder(req);
    const kind = ['sante', 'non_remis', 'remboursement', 'autre'].includes(req.body.kind) ? req.body.kind : 'autre';
    const details = clean(req.body.details, 1000);
    if (!o || o.status === 'new') return notFound(req, res);
    if (details) {
      await db.query('INSERT INTO reports (order_id, kind, details) VALUES ($1,$2,$3) ON CONFLICT (order_id) DO NOTHING', [o.id, kind, details]);
      if (config.contactEmail) await email(config.contactEmail, `Signalement (${kind}), commande n° ${o.id}`, `${config.baseUrl}/admin`);
    }
    res.redirect(303, `/commande/${o.public_token}`);
  }));
  app.post('/commande/:token/avis', anyone, wrap(async (req, res) => {
    const o = await myOrder(req);
    const rating = Number(req.body.rating);
    if (!o || o.status !== 'done' || !Number.isInteger(rating) || rating < 1 || rating > 5) return notFound(req, res);
    await db.query('INSERT INTO reviews (order_id, cook_id, rating, comment) VALUES ($1,$2,$3,$4) ON CONFLICT (order_id) DO NOTHING', [o.id, o.cook_id, rating, clean(req.body.comment, 500)]);
    res.redirect(303, `/commande/${o.public_token}`);
  }));
  app.get('/mes-commandes', only('client', 'cook', 'admin'), wrap(async (req, res) => {
    const orders = await all('SELECT o.*, c.name AS cook_name FROM orders o JOIN cooks c ON c.id=o.cook_id WHERE o.client_id=$1 ORDER BY o.id DESC LIMIT 50', [req.user.id]);
    send(req, res, views.myOrders, { orders: await withItems(orders) });
  }));

  // ---------- Cuisinier ----------
  const kitchen = express.Router();
  kitchen.use(only('cook'), wrap(async (req, res, next) => {
    req.cook = await one('SELECT * FROM cooks WHERE user_id=$1', [req.user.id]);
    return req.cook ? next() : notFound(req, res);
  }));
  const dishesOf = cook => all('SELECT * FROM dishes WHERE cook_id=$1 ORDER BY id DESC', [cook.id]);
  kitchen.get('/', wrap(async (req, res) => {
    const orders = await all(`SELECT * FROM orders WHERE cook_id=$1 ORDER BY pickup_at LIMIT 500`, [req.cook.id]);
    const month = now().slice(0, 7);
    const stats = {
      fresh: orders.filter(o => o.status === 'new').length,
      today: orders.filter(o => ['accepted', 'ready'].includes(o.status) && o.pickup_at.startsWith(now().slice(0, 10))).length,
      revenue: orders.filter(o => o.status === 'done' && o.pickup_at.startsWith(month)).reduce((t, o) => t + o.total_cents, 0),
      dishes: (await dishesOf(req.cook)).filter(d => d.available).length,
    };
    send(req, res, views.kitchenOrders, { cook: req.cook, stats, orders: await withItems(orders) });
  }));
  kitchen.post('/commande/:order/annuler', wrap(async (req, res) => {
    const reason = clean(req.body.reason, 300);
    if (!reason) return message(req, res, 'Raison obligatoire', 'Expliquez au client pourquoi vous annulez.', 400);
    const o = await one(`UPDATE orders SET status='refused', cancelled_by='cuisinier', cancel_reason=$3 WHERE id=$1 AND cook_id=$2 AND status IN ('accepted','ready') RETURNING *`,
      [id(req.params.order), req.cook.id, reason]);
    if (o) {
      const client = await one('SELECT email FROM users WHERE id=$1', [o.client_id]);
      if (client) await email(client.email, `Commande n° ${o.id} annulée`, `${req.cook.name} a annulé votre commande : ${reason}\nSi vous avez déjà payé, le cuisinier doit vous rembourser.\n${config.baseUrl}/commande/${o.public_token}`);
    }
    res.redirect(303, '/cuisine');
  }));

  kitchen.post('/commande/:order/:status', wrap(async (req, res) => {
    const from = { accepted: 'new', refused: 'new', ready: 'accepted', done: 'ready' }[req.params.status];
    const order = from && await one('UPDATE orders SET status=$1 WHERE id=$2 AND cook_id=$3 AND status=$4 RETURNING *', [req.params.status, id(req.params.order), req.cook.id, from]);
    const news = { accepted: 'a été acceptée', ready: 'est prête', refused: 'a été refusée. Ne payez rien' }[req.params.status];
    if (order && news) {
      const client = await one('SELECT email FROM users WHERE id=$1', [order.client_id]);
      if (client) await email(client.email, `Commande n° ${order.id}`, `Votre commande chez ${req.cook.name} ${news}.\n${config.baseUrl}/commande/${order.public_token}`);
    }
    res.redirect(303, '/cuisine');
  }));

  kitchen.post('/horaires', wrap(async (req, res) => {
    const days = uniq(list(req.body.days).map(Number)).filter(d => Number.isInteger(d) && d >= 0 && d <= 6);
    const from = clean(req.body.from, 5), to = clean(req.body.to, 5);
    const valid = v => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
    if (!days.length || !valid(from) || !valid(to) || from >= to) return message(req, res, 'Horaires invalides', 'Choisissez au moins un jour, et une heure de fin après l’heure de début.', 400);
    await db.query('UPDATE cooks SET pickup_days=$1, pickup_from=$2, pickup_to=$3 WHERE id=$4', [days, from, to, req.cook.id]);
    res.redirect(303, '/cuisine/profil?ok=1');
  }));

  const showDishes = async (req, res, extra = {}) => {
    const dishes = await dishesOf(req.cook);
    const editing = dishes.find(d => d.id === id(req.query.modifier));
    send(req, res, views.kitchenDishes, { cook: req.cook, dishes, editing, ...extra }, extra.error ? 400 : 200);
  };
  kitchen.get('/plats', wrap((req, res) => showDishes(req, res)));
  const saveDish = wrap(async (req, res) => {
    const dishId = id(req.params.dish);
    const name = clean(req.body.name, 80), description = clean(req.body.description, 300);
    const cents = Math.round(Number(String(req.body.price || '').replace(',', '.')) * 100);
    const ingredients = uniq(list(req.body.ingredients).map(i => clean(i, 40)).filter(Boolean)).slice(0, 30);
    if (!name || !(cents >= 100 && cents <= 50000)) return showDishes(req, res, { error: 'Indiquez un nom et un prix entre 1 $ et 500 $.' });
    const allergens = uniq(list(req.body.allergens).filter(a => ALLERGENS.includes(a)));
    if (!allergens.length && req.body.no_allergen !== 'oui') return showDishes(req, res, { error: 'Cochez les allergènes du plat, ou « Aucun de ces allergènes ».' });
    const qty = clean(req.body.daily_qty, 4);
    const dailyQty = qty === '' ? null : Number(qty);
    if (dailyQty !== null && !(Number.isInteger(dailyQty) && dailyQty >= 1 && dailyQty <= 500)) return showDishes(req, res, { error: 'La quantité par jour doit être entre 1 et 500, ou vide.' });
    const file = fileOf(req, 'photo');
    if (file && !imageType(file.buffer)) return showDishes(req, res, { error: 'La photo doit être en JPEG, PNG ou WebP.' });
    const photo = await savePhoto(file);
    if (dishId) {
      await db.query('UPDATE dishes SET name=$1, description=$2, price_cents=$3, ingredients=$4, photo_id=COALESCE($5, photo_id), allergens=$8, allergens_declared=TRUE, daily_qty=$9 WHERE id=$6 AND cook_id=$7',
        [name, description, cents, ingredients, photo, dishId, req.cook.id, allergens, dailyQty]);
    } else {
      await db.query('INSERT INTO dishes (cook_id, name, description, price_cents, ingredients, photo_id, allergens, allergens_declared, daily_qty) VALUES ($1,$2,$3,$4,$5,$6,$7,TRUE,$8)',
        [req.cook.id, name, description, cents, ingredients, photo, allergens, dailyQty]);
    }
    res.redirect(303, '/cuisine/plats');
  });
  kitchen.post('/plats', upload, saveDish);
  kitchen.post('/plats/:dish', upload, saveDish);
  kitchen.post('/plats/:dish/visibilite', wrap(async (req, res) => {
    await db.query('UPDATE dishes SET available = NOT available WHERE id=$1 AND cook_id=$2', [id(req.params.dish), req.cook.id]);
    res.redirect(303, '/cuisine/plats');
  }));

  kitchen.post('/pause', wrap(async (req, res) => {
    await db.query('UPDATE cooks SET paused = NOT paused WHERE id=$1', [req.cook.id]);
    res.redirect(303, '/cuisine');
  }));

  kitchen.get('/profil', (req, res) => send(req, res, views.kitchenProfile, { cook: req.cook, values: { ...req.cook, cook_name: req.cook.name }, saved: req.query.ok === '1' }));
  kitchen.post('/profil', upload, wrap(async (req, res) => {
    const fail = error => send(req, res, views.kitchenProfile, { cook: req.cook, values: { ...req.body, tags: list(req.body.tags) }, error }, 400);
    const photo = fileOf(req, 'photo'), doc = fileOf(req, 'permit_doc');
    if ([photo, doc].some(f => f && !imageType(f.buffer))) return fail('La photo doit être en JPEG, PNG ou WebP.');
    const { error, profile: p } = await readProfile(req.body, req.cook);
    if (error) return fail(error);
    // Une nouvelle adresse ou un nouveau permis doit être revérifié.
    const approved = req.cook.approved && !doc && ['permit', 'pickup_address', 'training', 'permit_expires'].every(k => p[k] === req.cook[k]);
    await db.query(`UPDATE cooks SET name=$1, specialty=$2, city=$3, neighborhood=$4, pickup_address=$5, permit=$6, interac=$7, bio=$8, tags=$9, lat=$10, lng=$11,
      photo_id=COALESCE($12, photo_id), approved=$13, training=$15, permit_expires=$16, permit_doc_id=COALESCE($17, permit_doc_id) WHERE id=$14`,
      [p.name, p.specialty, p.city, p.neighborhood, p.pickup_address, p.permit, p.interac, p.bio, p.tags, p.lat, p.lng, await savePhoto(photo), approved, req.cook.id, p.training, p.permit_expires, await savePhoto(doc, true)]);
    res.redirect(303, '/cuisine/profil?ok=1');
  }));
  app.use('/cuisine', kitchen);

  // ---------- Admin ----------
  const admin = express.Router();
  admin.use(only('admin'));
  admin.get('/', wrap(async (req, res) => {
    const cooks = await all('SELECT c.*, u.phone FROM cooks c LEFT JOIN users u ON u.id=c.user_id WHERE u.deleted_at IS NULL ORDER BY c.approved, c.id DESC');
    const orders = await all('SELECT o.*, c.name AS cook_name FROM orders o JOIN cooks c ON c.id=o.cook_id ORDER BY o.id DESC LIMIT 50');
    const stats = await one(`SELECT (SELECT count(*) FROM users WHERE role='client')::int AS clients, (SELECT count(*) FROM orders)::int AS orders,
      (SELECT coalesce(sum(total_cents),0) FROM orders WHERE status='done')::int AS sales`);
    const reports = await all(`SELECT r.*, o.total_cents, o.customer_name, o.customer_phone, c.name AS cook_name, c.id AS cook_id FROM reports r
      JOIN orders o ON o.id=r.order_id JOIN cooks c ON c.id=o.cook_id ORDER BY (r.status='open') DESC, (r.kind='sante') DESC, r.id DESC LIMIT 50`);
    const log = await all('SELECT * FROM audit_log ORDER BY id DESC LIMIT 30');
    const clients = await all(`SELECT u.id, u.name, u.email, u.phone, u.blocked, count(o.id)::int AS orders,
      count(o.id) FILTER (WHERE o.cancelled_by='client')::int AS cancelled FROM users u LEFT JOIN orders o ON o.client_id=u.id
      WHERE u.role='client' AND u.deleted_at IS NULL GROUP BY u.id ORDER BY u.blocked DESC, u.id DESC LIMIT 200`);
    send(req, res, views.admin, { cooks, orders, stats, reports, log, clients });
  }));
  admin.post('/cuisinier/:id/:action', wrap(async (req, res) => {
    const cookId = id(req.params.id), action = req.params.action, note = clean(req.body.note, 500);
    if (action === 'approuver') {
      if (!['check_permit', 'check_training', 'check_identity'].every(k => req.body[k] === 'oui')) {
        return message(req, res, 'Vérification incomplète', 'Cochez le permis, la formation et l’identité avant d’approuver.', 400);
      }
      await db.query('UPDATE cooks SET approved=TRUE, active=TRUE, review_note=$2 WHERE id=$1', [cookId, note]);
    } else if (action === 'corriger') {
      await db.query('UPDATE cooks SET approved=FALSE, review_note=$2 WHERE id=$1', [cookId, note]);
      const c = await one('SELECT email FROM cooks WHERE id=$1', [cookId]);
      if (c) await email(c.email, 'Votre profil HomePlate est à corriger', `${note}\n${config.baseUrl}/cuisine/profil`);
    } else if (action === 'toggle') await db.query('UPDATE cooks SET active = NOT active WHERE id=$1', [cookId]);
    else return notFound(req, res);
    await audit(`cuisinier:${action}`, cookId);
    res.redirect(303, '/admin');
  }));
  admin.post('/client/:id/blocage', wrap(async (req, res) => {
    const u = await one(`UPDATE users SET blocked = NOT blocked WHERE id=$1 AND role='client' RETURNING id, blocked`, [id(req.params.id)]);
    if (!u) return notFound(req, res);
    if (u.blocked) await db.query(`UPDATE orders SET status='refused', cancelled_by='admin' WHERE client_id=$1 AND status='new'`, [u.id]);
    await audit(u.blocked ? 'client:bloqué' : 'client:débloqué', u.id);
    res.redirect(303, '/admin');
  }));
  // Secours quand les courriels ne sont pas configurés : l'admin transmet lui-même le lien.
  admin.get('/document/:id', wrap(async (req, res) => {
    const doc = await one('SELECT p.mime, p.data FROM cooks c JOIN photos p ON p.id=c.permit_doc_id WHERE c.id=$1', [id(req.params.id)]);
    if (!doc) return notFound(req, res);
    await audit('document:consulté', req.params.id);
    res.set('Cache-Control', 'no-store').type(doc.mime).send(Buffer.from(doc.data));
  }));
  admin.post('/signalement/:id', wrap(async (req, res) => {
    const resolution = clean(req.body.resolution, 500);
    if (resolution) {
      await db.query(`UPDATE reports SET status='closed', resolution=$2 WHERE id=$1`, [id(req.params.id), resolution]);
      await audit('signalement:fermé', req.params.id);
    }
    res.redirect(303, '/admin');
  }));
  admin.post('/reinitialisation', wrap(async (req, res) => {
    const user = await one(`SELECT * FROM users WHERE email=$1 AND role <> 'admin'`, [clean(req.body.email, 120).toLowerCase()]);
    if (!user) return message(req, res, 'Introuvable', 'Aucun compte avec ce courriel.', 404);
    await audit('mot-de-passe:lien', user.id);
    message(req, res, 'Lien à transmettre (24 h)', await newReset(user.id, 24));
  }));
  app.use('/admin', admin);

  app.use(notFound);
  app.use((err, req, res, next) => {
    if (err instanceof multer.MulterError) return message(req, res, 'Photo trop lourde', 'Choisissez une image de moins de 3 Mo.', 400);
    console.error(err.message);
    message(req, res, 'Erreur', 'Un problème est survenu. Réessayez dans un instant.', 500);
  });
  return app;
}
