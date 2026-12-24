// Démo locale : base temporaire en mémoire, données fictives effacées à l'arrêt.
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { createApp } from './app.js';
import { seedTest } from './seed.js';

const db = new PGlite();
await db.exec(fs.readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
await seedTest(db, 'demo1234');
const config = { baseUrl: 'http://localhost:3000', adminPassword: 'demo', ordersPerHour: 100, leadHours: 3, timeZone: 'America/Montreal', testEnv: true };
createApp({ db, config }).listen(3000, 'localhost', () => console.log(`
Démo prête sur ${config.baseUrl} (Ctrl+C pour arrêter)
  Client    : client@test.ca / demo1234
  Cuisinier : cuisinier@test.ca / demo1234
  Admin     : admin / demo
`));
