import fs from 'node:fs';
import pg from 'pg';
import { createApp } from './app.js';

const need = k => { if (!process.env[k]) { console.error(`Variable manquante : ${k}`); process.exit(1); } return process.env[k]; };
const config = {
  baseUrl: (process.env.BASE_URL || need('RENDER_EXTERNAL_URL')).replace(/\/$/, ''),
  adminPassword: need('ADMIN_PASSWORD'),
  ordersPerHour: Number(process.env.ORDERS_PER_HOUR || 5),
  leadHours: Number(process.env.LEAD_HOURS || 3),
  timeZone: process.env.TIME_ZONE || 'America/Montreal',
};
const db = new pg.Pool({ connectionString: need('DATABASE_URL') });
db.on('error', e => console.error('Base de données :', e.message));
await db.query(fs.readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));

// Courriel au cuisinier (facultatif, via Resend).
async function notify(cook, order) {
  if (!process.env.RESEND_API_KEY) return;
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: process.env.MAIL_FROM, to: cook.email, subject: `Nouvelle commande n° ${order.id}`,
      text: `Ramassage : ${order.pickup_at.replace('T', ' à ')}\nDétails : ${config.baseUrl}/c/${cook.token}` }),
    signal: AbortSignal.timeout(5000),
  });
  if (!r.ok) throw new Error(`Resend ${r.status}`);
}

const port = process.env.PORT || 3000;
createApp({ db, config, notify }).listen(port, () => console.log(`Prêt sur le port ${port}`));
