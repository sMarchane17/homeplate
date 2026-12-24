// Démo locale : base temporaire en mémoire, données fictives effacées à l'arrêt.
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { createApp } from './app.js';
import { hashPassword } from './auth.js';

const db = new PGlite();
await db.exec(fs.readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
const user = async (role, name, email) => (await db.query('INSERT INTO users (role,name,email,phone,password_hash) VALUES ($1,$2,$3,$4,$5) RETURNING id',
  [role, name, email, '514-555-0100', await hashPassword('demo1234')])).rows[0].id;
await user('client', 'Client Démo', 'client@demo.ca');
const cooks = [
  ['Chez Awa (exemple)', ['Africaine', 'Halal'], 'Montréal', 'Villeray', 45.54, -73.62, 'awa@demo.ca', 'Thiéboudienne', 1850, ['Riz', 'Poisson', 'Tomate']],
  ['Chez Karim (exemple)', ['Maghrébine'], 'Laval', 'Chomedey', 45.55, -73.75, 'karim@demo.ca', 'Tajine au poulet', 1700, ['Poulet', 'Citron', 'Cumin']],
];
for (const [name, tags, city, area, lat, lng, email, dish, price, ingredients] of cooks) {
  const { rows } = await db.query(`INSERT INTO cooks (user_id,email,name,specialty,city,neighborhood,pickup_address,permit,lat,lng,tags,approved)
    VALUES ($1,$2,$3,$4,$5,$6,'123 rue Exemple','DÉMO',$7,$8,$9,TRUE) RETURNING id`, [await user('cook', name, email), email, name, tags.join(' · '), city, area, lat, lng, tags]);
  await db.query('INSERT INTO dishes (cook_id,name,description,price_cents,ingredients) VALUES ($1,$2,$3,$4,$5)', [rows[0].id, dish, 'Plat d’exemple', price, ingredients]);
}

const config = { baseUrl: 'http://localhost:3000', adminPassword: 'demo', ordersPerHour: 100, leadHours: 3, timeZone: 'America/Montreal' };
createApp({ db, config }).listen(3000, 'localhost', () => console.log(`
Démo prête sur ${config.baseUrl} (Ctrl+C pour arrêter)
  Client    : client@demo.ca / demo1234
  Cuisinier : awa@demo.ca / demo1234
  Admin     : admin / demo
`));
