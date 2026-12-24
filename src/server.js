import fs from 'node:fs';
import pg from 'pg';
import { createApp } from './app.js';
import { sendMail } from './mail.js';

const need = k => { if (!process.env[k]) { console.error(`Variable manquante : ${k}`); process.exit(1); } return process.env[k]; };
const config = {
  baseUrl: (process.env.BASE_URL || need('RENDER_EXTERNAL_URL')).replace(/\/$/, ''),
  adminPassword: need('ADMIN_PASSWORD'),
  contactEmail: process.env.CONTACT_EMAIL,
  ordersPerHour: Number(process.env.ORDERS_PER_HOUR || 5),
  leadHours: Number(process.env.LEAD_HOURS || 3),
  timeZone: process.env.TIME_ZONE || 'America/Montreal',
};
const db = new pg.Pool({ connectionString: need('DATABASE_URL') });
db.on('error', e => console.error('Base de données :', e.message));
await db.query(fs.readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));

const port = process.env.PORT || 3000;
createApp({ db, config, mail: sendMail }).listen(port, () => console.log(`Prêt sur le port ${port}`));
