import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { createApp } from '../src/app.js';

test('parcours complet : cuisinier, menu, commande, acceptation, ramassage', async () => {
  const db = new PGlite();
  await db.exec(fs.readFileSync('schema.sql', 'utf8'));
  const config = { baseUrl: 'http://127.0.0.1:4321', adminPassword: 'mot-de-passe-test', ordersPerHour: 2, leadHours: 3, timeZone: 'America/Toronto' };
  let notified = 0;
  const server = createApp({ db, config, notify: async () => { notified++; }, geocode: async a => (a.includes('Secrète') ? [45.5699, -73.692] : null) }).listen(4321);
  const auth = { authorization: 'Basic ' + Buffer.from('a:mot-de-passe-test').toString('base64') };
  const get = (p, headers) => fetch(config.baseUrl + p, { headers });
  const post = (p, data = {}, headers = {}) => fetch(config.baseUrl + p, { method: 'POST', redirect: 'manual', headers, body: new URLSearchParams(data) });
  const row = async sql => (await db.query(sql)).rows[0];
  try {
    assert.equal((await get('/admin')).status, 401);
    const data = { name: 'Awa <script>x', specialty: 'Cuisine sénégalaise', city: 'Gatineau', pickup_address: '12 rue Secrète', email: 'a@example.com', permit: 'P-1', interac: 'a@example.com' };
    assert.equal((await post('/admin/cuisinier', { ...data, position: 'ici' }, auth)).status, 400);
    await post('/admin/cuisinier', { ...data, position: '45.428731, -75.713364' }, auth);
    const cook = await row('SELECT * FROM cooks');
    assert.equal(cook.lat, 45.43);
    await post('/admin/cuisinier', { ...data, name: 'Auto', position: '' }, auth);
    assert.equal((await row("SELECT lat FROM cooks WHERE name='Auto'")).lat, 45.57, 'position trouvée par l’adresse');
    assert.equal((await post('/admin/cuisinier', { ...data, pickup_address: 'inconnue', position: '' }, auth)).status, 400);
    await post(`/c/${cook.token}/plat`, { name: 'Thiéboudienne', price: '18.50' });
    const home = await (await get('/?q=thié')).text();
    assert.ok(home.includes('Awa &lt;script&gt;x') && home.includes('data-lat="45.43"'));
    assert.equal((await get('/proximite.js')).status, 200);

    const order = { qty_1: '2', name: 'Jean', phone: '819-555-0100', pickup_at: '2099-01-05T18:00' };
    assert.equal((await post(`/cuisinier/${cook.id}/commander`, { ...order, qty_1: '0' })).status, 400);
    assert.equal((await post(`/cuisinier/${cook.id}/commander`, order, { origin: 'https://evil.example' })).status, 403);
    const res = await post(`/cuisinier/${cook.id}/commander`, order);
    const page = res.headers.get('location');
    assert.equal((await row('SELECT * FROM orders')).total_cents, 3700);
    assert.equal(notified, 1);
    assert.ok(!(await (await get(page)).text()).includes('rue Secrète'), 'adresse cachée avant acceptation');

    const act = s => post(`/c/${cook.token}/commande/1/${s}`);
    await act('ready');
    assert.equal((await row('SELECT status FROM orders')).status, 'new', 'on ne saute pas d’étape');
    await act('accepted');
    const accepted = await (await get(page)).text();
    assert.ok(accepted.includes('rue Secrète') && accepted.includes('Interac'));
    await act('ready'); await act('done');
    assert.equal((await row('SELECT status FROM orders')).status, 'done');
    assert.equal((await get('/admin', auth)).status, 200);

    await post(`/cuisinier/${cook.id}/commander`, order);
    assert.equal((await post(`/cuisinier/${cook.id}/commander`, order)).status, 400, 'limite anti-abus');
  } finally { server.close(); await db.close(); }
});
