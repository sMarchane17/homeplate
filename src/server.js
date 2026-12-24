import fs from 'node:fs';
import pg from 'pg';
import { createApp } from './app.js';
import { sendMail } from './mail.js';
import { seedTest } from './seed.js';

const need = k => { if (!process.env[k]) { console.error(`Variable manquante : ${k}`); process.exit(1); } return process.env[k]; };
const config = {
  baseUrl: (process.env.BASE_URL || need('RENDER_EXTERNAL_URL')).replace(/\/$/, ''),
  adminPassword: need('ADMIN_PASSWORD'),
  testEnv: process.env.APP_ENV === 'test',
  sitePassword: process.env.SITE_PASSWORD,
  contactEmail: process.env.CONTACT_EMAIL,
  ordersPerHour: Number(process.env.ORDERS_PER_HOUR || 5),
  leadHours: Number(process.env.LEAD_HOURS || 3),
  timeZone: process.env.TIME_ZONE || 'America/Montreal',
};
const db = new pg.Pool({ connectionString: need('DATABASE_URL') });
db.on('error', e => console.error('Base de données :', e.message));
await db.query(fs.readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));

if (config.adminPassword.length < 12) console.warn('ATTENTION : ADMIN_PASSWORD devrait avoir au moins 12 caractères.');
if (config.testEnv) {
  if ((process.env.TEST_PASSWORD || '').length < 10) { console.error('TEST_PASSWORD (10 caractères ou plus) est requis en mode test.'); process.exit(1); }
  if (await seedTest(db, process.env.TEST_PASSWORD)) console.log('Comptes d’essai créés.');
}
const port = process.env.PORT || 3000;
createApp({ db, config, mail: config.testEnv ? undefined : sendMail }).listen(port, () => console.log(`Prêt sur le port ${port}`));
