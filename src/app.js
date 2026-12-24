import express from 'express';
import crypto from 'node:crypto';
import * as views from './views.js';
import { geocode as osm } from './geocode.js';

const newToken = () => crypto.randomBytes(24).toString('base64url');
const clean = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const wrap = fn => (req, res, next) => fn(req, res, next).catch(next);
// Heure locale "AAAA-MM-JJTHH:MM", comparable comme du texte.
const localTime = (date, timeZone) => new Intl.DateTimeFormat('sv-SE', { timeZone, dateStyle: 'short', timeStyle: 'short' }).format(date).replace(' ', 'T');
const same = (a, b) => crypto.timingSafeEqual(crypto.createHash('sha256').update(a).digest(), crypto.createHash('sha256').update(b).digest());

export function createApp({ db, config, notify = async () => {}, geocode = osm }) {
  const app = express();
  const one = async (sql, p) => (await db.query(sql, p)).rows[0];
  const all = async (sql, p) => (await db.query(sql, p)).rows;
  const notFound = res => res.status(404).send(views.message('Introuvable', 'Cette page n’existe pas.'));
  const id = v => (/^\d{1,9}$/.test(v) ? Number(v) : 0);
  const minPickup = () => localTime(new Date(Date.now() + config.leadHours * 3600e3), config.timeZone);

  app.set('trust proxy', 1); // derrière l’hébergeur, pour connaître la vraie adresse IP
  const recent = new Map(); // limite anti-abus : commandes par adresse IP et par heure

  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin' });
    // Protection CSRF : refuser les formulaires envoyés depuis un autre site.
    const origin = req.get('origin');
    if (req.method === 'POST' && origin && origin !== new URL(config.baseUrl).origin) return res.status(403).send('Origine refusée');
    next();
  });
  app.use(express.static('public'));
  app.use(express.urlencoded({ extended: false, limit: '20kb' }));

  const visible = 'active';
  app.get('/', wrap(async (req, res) => {
    const city = clean(req.query.ville, 60), q = clean(req.query.q, 60);
    const cooks = await all(`SELECT * FROM cooks c WHERE ${visible} AND ($1='' OR city=$1)
      AND ($2='' OR specialty ILIKE '%'||$2||'%' OR EXISTS (SELECT 1 FROM dishes d WHERE d.cook_id=c.id AND d.available AND d.name ILIKE '%'||$2||'%'))
      ORDER BY name`, [city, q]);
    const cities = (await all(`SELECT DISTINCT city FROM cooks WHERE ${visible} ORDER BY city`)).map(r => r.city);
    res.send(views.home({ cooks, cities, city, q }));
  }));

  const showMenu = async (res, cookId, error) => {
    const cook = await one(`SELECT * FROM cooks WHERE id=$1 AND ${visible}`, [cookId]);
    if (!cook) return notFound(res);
    const dishes = await all('SELECT * FROM dishes WHERE cook_id=$1 AND available ORDER BY id', [cook.id]);
    res.status(error ? 400 : 200).send(views.menu({ cook, dishes, minPickup: minPickup(), error }));
  };
  app.get('/cuisinier/:id', wrap((req, res) => showMenu(res, id(req.params.id))));

  app.post('/cuisinier/:id/commander', wrap(async (req, res) => {
    const cook = await one(`SELECT * FROM cooks WHERE id=$1 AND ${visible}`, [id(req.params.id)]);
    if (!cook) return notFound(res);
    const dishes = await all('SELECT * FROM dishes WHERE cook_id=$1 AND available', [cook.id]);
    // Les prix viennent toujours de la base, jamais du navigateur.
    const items = dishes.map(d => ({ ...d, qty: Number(req.body[`qty_${d.id}`] || 0) })).filter(d => Number.isInteger(d.qty) && d.qty > 0 && d.qty <= 20);
    const name = clean(req.body.name, 80), phone = clean(req.body.phone, 30), pickup = clean(req.body.pickup_at, 16);
    if (!items.length) return showMenu(res, cook.id, 'Choisissez au moins un plat.');
    if (!name || !phone) return showMenu(res, cook.id, 'Indiquez votre nom et votre téléphone.');
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(pickup) || pickup < minPickup()) return showMenu(res, cook.id, `Choisissez un ramassage au moins ${config.leadHours} h à l’avance.`);

    const now = Date.now();
    const times = (recent.get(req.ip) || []).filter(t => now - t < 3600e3);
    if (times.length >= config.ordersPerHour) return showMenu(res, cook.id, 'Trop de commandes. Réessayez plus tard.');
    recent.set(req.ip, [...times, now]);

    const total = items.reduce((t, i) => t + i.price_cents * i.qty, 0);
    const token = newToken();
    // Une seule requête : la commande et ses articles sont enregistrés ensemble.
    const order = await one(`WITH o AS (
        INSERT INTO orders (cook_id, public_token, customer_name, customer_phone, pickup_at, note, total_cents)
        VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id),
      i AS (INSERT INTO order_items (order_id, name, price_cents, qty)
        SELECT o.id, x.name, x.price_cents, x.qty FROM o, jsonb_to_recordset($8::jsonb) AS x(name text, price_cents int, qty int))
      SELECT id FROM o`,
      [cook.id, token, name, phone, pickup, clean(req.body.note, 300), total,
       JSON.stringify(items.map(({ name, price_cents, qty }) => ({ name, price_cents, qty })))]);

    await notify(cook, { id: order.id, pickup_at: pickup }).catch(e => console.error('Avis non envoyé :', e.message));
    res.redirect(303, `/commande/${token}`);
  }));

  app.get('/commande/:token', wrap(async (req, res) => {
    const order = await one('SELECT o.*, c.pickup_address, c.city, c.interac FROM orders o JOIN cooks c ON c.id=o.cook_id WHERE public_token=$1', [req.params.token]);
    if (!order) return notFound(res);
    res.send(views.orderPage({ order, items: await all('SELECT * FROM order_items WHERE order_id=$1', [order.id]) }));
  }));

  // Espace privé du cuisinier (lien secret).
  const cookRouter = express.Router({ mergeParams: true });
  cookRouter.use(wrap(async (req, res, next) => {
    req.cook = await one('SELECT * FROM cooks WHERE token=$1 AND active', [req.params.token]);
    if (!req.cook) return notFound(res);
    next();
  }));
  const back = (req, res) => res.redirect(303, `/c/${req.cook.token}`);
  cookRouter.get('/', wrap(async (req, res) => {
    const cook = req.cook;
    const dishes = await all('SELECT * FROM dishes WHERE cook_id=$1 ORDER BY id', [cook.id]);
    const orders = await all(`SELECT * FROM orders WHERE cook_id=$1 AND status <> 'refused' ORDER BY (status='done'), pickup_at LIMIT 100`, [cook.id]);
    for (const o of orders) o.items = await all('SELECT * FROM order_items WHERE order_id=$1', [o.id]);
    res.send(views.cookPage({ cook, dishes, orders }));
  }));
  cookRouter.post('/plat', wrap(async (req, res) => {
    const name = clean(req.body.name, 80), cents = Math.round(Number(req.body.price) * 100);
    if (name && cents >= 100 && cents <= 50000) {
      await db.query('INSERT INTO dishes (cook_id, name, description, price_cents) VALUES ($1,$2,$3,$4)', [req.cook.id, name, clean(req.body.description, 300), cents]);
    }
    back(req, res);
  }));
  cookRouter.post('/plat/:dish', wrap(async (req, res) => {
    await db.query('UPDATE dishes SET available = NOT available WHERE id=$1 AND cook_id=$2', [id(req.params.dish), req.cook.id]);
    back(req, res);
  }));
  cookRouter.post('/commande/:order/:status', wrap(async (req, res) => {
    const from = { accepted: 'new', refused: 'new', ready: 'accepted', done: 'ready' }[req.params.status];
    if (from) await db.query('UPDATE orders SET status=$1 WHERE id=$2 AND cook_id=$3 AND status=$4', [req.params.status, id(req.params.order), req.cook.id, from]);
    back(req, res);
  }));
  app.use('/c/:token', cookRouter);

  // Administration (mot de passe).
  const admin = express.Router();
  admin.use((req, res, next) => {
    const pass = Buffer.from((req.get('authorization') || '').split(' ')[1] || '', 'base64').toString().split(':').slice(1).join(':');
    if (!same(pass, config.adminPassword)) return res.set('WWW-Authenticate', 'Basic realm="Admin", charset="UTF-8"').status(401).send('Accès refusé');
    next();
  });
  admin.get('/', wrap(async (req, res) => {
    const cooks = await all('SELECT * FROM cooks ORDER BY id DESC');
    const orders = await all('SELECT o.*, c.name AS cook_name FROM orders o JOIN cooks c ON c.id=o.cook_id ORDER BY o.id DESC LIMIT 100');
    res.send(views.adminPage({ cooks, orders, baseUrl: config.baseUrl }));
  }));
  admin.post('/cuisinier', wrap(async (req, res) => {
    const keys = ['name', 'specialty', 'city', 'neighborhood', 'pickup_address', 'email', 'permit'];
    const values = keys.map(k => clean(req.body[k]));
    const typed = clean(req.body.position, 60);
    const position = typed.match(/^\(?\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)?$/);
    let [lat, lng] = position ? [Number(position[1]), Number(position[2])] : [NaN, NaN];
    const [, , city, , address] = values;
    if (!typed && address && city) {
      const found = await geocode(address, city).catch(e => { console.error(e.message); return null; });
      if (found) [lat, lng] = found;
    }
    if (keys.some((k, i) => k !== 'neighborhood' && !values[i]) || !(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) {
      return res.status(400).send(views.message('Champs invalides', 'Remplissez les champs obligatoires. Si l’adresse n’est pas trouvée, ajoutez la position (ex. 45.57, -73.69).'));
    }
    // Arrondi à environ 1 km : le domicile exact n’est pas rendu public.
    const round = n => Math.round(n * 100) / 100;
    await db.query(`INSERT INTO cooks (${keys.join(',')}, interac, lat, lng, token) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, [...values, clean(req.body.interac), round(lat), round(lng), newToken()]);
    res.redirect(303, '/admin');
  }));
  admin.post('/cuisinier/:id/toggle', wrap(async (req, res) => {
    await db.query('UPDATE cooks SET active = NOT active WHERE id=$1', [id(req.params.id)]);
    res.redirect(303, '/admin');
  }));
  app.use('/admin', admin);

  app.use((req, res) => notFound(res));
  app.use((err, req, res, next) => {
    console.error(err.message);
    res.status(500).send(views.message('Erreur', 'Un problème est survenu. Réessayez dans un instant.'));
  });
  return app;
}
