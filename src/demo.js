// Démo locale : base temporaire en mémoire, données fictives effacées à l'arrêt.
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { createApp } from './app.js';

const db = new PGlite();
await db.exec(fs.readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));

const cooks = [
  ['Awa (exemple)', 'Cuisine sénégalaise', 'Montréal', 'Villeray', 45.54, -73.62, 'demo-awa', 'Thiéboudienne', 1850],
  ['Karim (exemple)', 'Cuisine marocaine', 'Laval', 'Chomedey', 45.55, -73.75, 'demo-karim', 'Tajine au poulet', 1700],
];
for (const [name, specialty, city, area, lat, lng, token, dish, price] of cooks) {
  const { rows } = await db.query(`INSERT INTO cooks (name,specialty,city,neighborhood,pickup_address,email,permit,token,lat,lng)
    VALUES ($1,$2,$3,$4,'123 rue Exemple','demo@example.com','DÉMO',$5,$6,$7) RETURNING id`, [name, specialty, city, area, token, lat, lng]);
  await db.query('INSERT INTO dishes (cook_id,name,description,price_cents) VALUES ($1,$2,$3,$4)', [rows[0].id, dish, 'Plat d’exemple', price]);
}

const config = { baseUrl: 'http://localhost:3000', adminPassword: 'demo', ordersPerHour: 100, leadHours: 3, timeZone: 'America/Toronto' };
createApp({ db, config }).listen(3000, 'localhost', () => console.log(`
Démo prête (Ctrl+C pour arrêter)
  Client      : ${config.baseUrl}
  Cuisinière  : ${config.baseUrl}/c/demo-awa
  Admin       : ${config.baseUrl}/admin   (nom : admin, mot de passe : demo)
`));
