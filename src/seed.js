// Données d'essai pour l'environnement de test seulement (APP_ENV=test).
import { hashPassword } from './auth.js';

export async function seedTest(db, password) {
  if ((await db.query('SELECT 1 FROM users LIMIT 1')).rows.length) return false;
  const hash = await hashPassword(password);
  const user = async (role, name, email) => (await db.query(`INSERT INTO users (role,name,email,phone,password_hash,terms_accepted_at)
    VALUES ($1,$2,$3,'514-555-0100',$4,now()) RETURNING id`, [role, name, email, hash])).rows[0].id;
  await user('client', 'Client Test', 'client@test.ca');
  const cooks = [
    ['Chez Awa (test)', ['Africaine', 'Halal'], 'Montréal', 'Villeray', 45.54, -73.62, 'cuisinier@test.ca', 'Thiéboudienne', 1850, ['Riz', 'Poisson', 'Tomate']],
    ['Chez Karim (test)', ['Maghrébine'], 'Laval', 'Chomedey', 45.55, -73.75, 'cuisinier2@test.ca', 'Tajine au poulet', 1700, ['Poulet', 'Citron', 'Cumin']],
  ];
  for (const [name, tags, city, area, lat, lng, email, dish, price, ingredients] of cooks) {
    const { rows } = await db.query(`INSERT INTO cooks (user_id,email,name,specialty,city,neighborhood,pickup_address,permit,training,lat,lng,tags,approved)
      VALUES ($1,$2,$3,$4,$5,$6,'123 rue Exemple','TEST','TEST',$7,$8,$9,TRUE) RETURNING id`,
      [await user('cook', name, email), email, name, tags.join(' · '), city, area, lat, lng, tags]);
    await db.query('INSERT INTO dishes (cook_id,name,description,price_cents,ingredients) VALUES ($1,$2,$3,$4,$5)', [rows[0].id, dish, 'Plat d’essai', price, ingredients]);
  }
  return true;
}
