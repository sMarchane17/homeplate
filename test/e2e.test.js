import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { createApp } from '../src/app.js';

const schema = fs.readFileSync('schema.sql', 'utf8');
const config = { baseUrl: 'http://127.0.0.1:4321', adminPassword: 'mot-de-passe-test', ordersPerHour: 5, leadHours: 3, timeZone: 'America/Montreal' };

test('mise à jour depuis la version 1 sans perte de données', async () => {
  const db = new PGlite();
  await db.exec(schema.split('-- Version 2')[0]);
  await db.exec(`INSERT INTO cooks (name,specialty,city,pickup_address,email,permit,token,lat,lng) VALUES ('Ancien','x','Laval','a','e@x.ca','p','tok',45.5,-73.7);
    INSERT INTO dishes (cook_id,name,price_cents) VALUES (1,'Vieux plat',1000)`);
  await db.exec(schema);
  await db.exec(schema); // relancer le serveur ne casse rien
  const { rows } = await db.query('SELECT c.approved, d.name, d.ingredients FROM cooks c JOIN dishes d ON d.cook_id=c.id');
  assert.deepEqual(rows, [{ approved: true, name: 'Vieux plat', ingredients: [] }]);
  await db.close();
});

test('parcours complet des trois rôles', async () => {
  const db = new PGlite();
  await db.exec(schema);
  const server = createApp({ db, config, mail: async m => { sent.push(m); }, geocode: async a => (a === 'inconnue' ? null : [45.5699, -73.692]) }).listen(4321);
  const sent = [];
  const row = async sql => (await db.query(sql)).rows[0];
  // Un « navigateur » par personne, avec son témoin de session.
  const browser = () => {
    let cookie = '';
    const call = async (path, body) => {
      const form = body instanceof FormData ? body : body && new URLSearchParams(body);
      const r = await fetch(config.baseUrl + path, { method: body ? 'POST' : 'GET', body: form, redirect: 'manual', headers: { cookie } });
      const set = r.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      return { status: r.status, to: r.headers.get('location'), text: await r.text() };
    };
    return call;
  };
  const cook = browser(), client = browser(), admin = browser(), other = browser();
  try {
    const account = { role: 'cook', name: 'Awa', email: 'awa@x.ca', phone: '514', password: 'secret-123', terms: 'oui', training: 'F-1', permit_expires: '2099-12-31', cook_name: 'Chez <b>Awa', city: 'Laval', pickup_address: '12 rue Secrète', permit: 'P-1' };
    const form = new URLSearchParams(account);
    form.append('tags', 'Africaine'); form.append('tags', 'Halal'); form.append('tags', 'Inventée');
    assert.equal((await cook('/inscription', [...form, ['pickup_address_x', '']].filter(([k]) => k !== 'pickup_address').concat([['pickup_address', 'inconnue']]))).status, 400);
    assert.equal((await cook('/inscription', form)).to, '/cuisine');
    assert.deepEqual((await row('SELECT tags FROM cooks')).tags, ['Africaine', 'Halal']);
    assert.ok(!(await client('/')).text.includes('Chez'), 'invisible avant vérification');

    const dish = new FormData();
    for (const [k, v] of [['name', 'Thiéb'], ['price', '18,50'], ['ingredients', 'Riz'], ['ingredients', 'Poisson'], ['ingredients', 'Guedj']]) dish.append(k, v);
    dish.append('photo', new Blob([Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')]), 'a.png');
    assert.equal((await cook('/cuisine/plats', dish)).to, '/cuisine/plats');
    const saved = await row('SELECT * FROM dishes');
    assert.deepEqual([saved.price_cents, saved.ingredients], [1850, ['Riz', 'Poisson', 'Guedj']]);
    const bad = new FormData(); bad.append('name', 'x'); bad.append('price', '5'); bad.append('photo', new Blob(['<svg onload=1>']), 'a.svg');
    assert.equal((await cook('/cuisine/plats', bad)).status, 400);
    assert.equal((await client(`/photo/${saved.photo_id}`)).status, 200);

    assert.equal((await other('/admin')).status, 303);
    assert.equal((await cook('/admin')).status, 403);
    assert.equal((await admin('/connexion', { email: 'admin', password: 'faux' })).status, 400);
    assert.equal((await admin('/connexion', { email: 'admin', password: config.adminPassword })).to, '/admin');
    assert.equal((await admin('/admin/cuisinier/1/approuver', {})).status, 400, 'liste de vérification obligatoire');
    await admin('/admin/cuisinier/1/approuver', { check_permit: 'oui', check_training: 'oui', check_identity: 'oui' });
    const list = (await client('/?tag=Halal&q=guedj')).text;
    assert.ok(list.includes('Chez &lt;b&gt;Awa'));

    assert.ok((await client('/cuisinier/1/commander', { qty_1: '2' })).to.startsWith('/connexion'));
    assert.equal((await client('/inscription', { role: 'client', name: 'Jean', email: 'jean@x.ca', phone: '438', password: 'secret-456', terms: 'oui', suite: '//mal.example' })).to, '/');
    const order = { qty_1: '2', phone: '438', pickup_at: new Date(Date.now() + 2 * 86400e3).toISOString().slice(0, 16) };
    const placed = await client('/cuisinier/1/commander', order);
    assert.equal((await row('SELECT total_cents FROM orders')).total_cents, 3700);
    assert.ok(!(await client(placed.to)).text.includes('rue Secrète'));
    assert.ok((await client('/mes-commandes')).text.includes('Thiéb'));
    assert.ok((await cook('/cuisine')).text.includes('Jean'));
    for (const s of ['accepted', 'ready', 'done']) await cook(`/cuisine/commande/1/${s}`, {});
    assert.equal((await row('SELECT status FROM orders')).status, 'done');
    assert.ok((await client(placed.to)).text.includes('rue Secrète'));
    const t = placed.to;
    assert.deepEqual(sent.map(m => m.to), ['awa@x.ca', 'jean@x.ca', 'jean@x.ca'], 'nouvelle commande, acceptée, prête');
    assert.equal((await other(`${t}/avis`, { rating: '5' })).status, 303, 'anonyme renvoyé à la connexion');
    await client(`${t}/avis`, { rating: '4', comment: 'Très bon <i>' });
    await client(`${t}/avis`, { rating: '1' });
    assert.deepEqual((await db.query('SELECT rating FROM reviews')).rows, [{ rating: 4 }]);
    assert.ok((await client('/cuisinier/1')).text.includes('Très bon &lt;i&gt;'));
    await client(`${t}/signaler`, { kind: 'sante', details: 'Malade' });
    assert.ok((await admin('/admin')).text.includes('Malade'));
    assert.equal((await cook(`${t}/signaler`, { details: 'x' })).status, 404, 'pas sa commande');
    await admin('/admin/signalement/1', { resolution: 'Remboursé' });
    assert.ok((await client(t)).text.includes('Remboursé'));

    const doc = new FormData();
    for (const [k, v] of form) if (!['role', 'email', 'password', 'terms', 'name', 'phone'].includes(k)) doc.append(k, v);
    doc.append('permit_doc', new Blob([Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')]), 'p.png');
    assert.equal((await cook('/cuisine/profil', doc)).status, 303);
    const { permit_doc_id: docId, approved } = await row('SELECT * FROM cooks');
    assert.equal(approved, false, 'un nouveau document demande une nouvelle vérification');
    assert.equal((await client(`/photo/${docId}`)).status, 404, 'le permis n’est pas public');
    assert.equal((await client('/admin/document/1')).status, 403);
    assert.equal((await admin('/admin/document/1')).status, 200);
    await admin('/admin/cuisinier/1/approuver', { check_permit: 'oui', check_training: 'oui', check_identity: 'oui' });
    await cook('/cuisine/pause', {});
    assert.equal((await client('/cuisinier/1')).status, 404);
    await cook('/cuisine/pause', {});
    await db.query("UPDATE cooks SET permit_expires='2000-01-01'");
    assert.equal((await client('/cuisinier/1')).status, 404, 'permis expiré = masqué');
    await db.query("UPDATE cooks SET permit_expires='2099-12-31'");
    for (let i = 0; i < 3; i++) await client('/cuisinier/1/commander', order);
    assert.equal((await client('/cuisinier/1/commander', order)).status, 400, 'maximum 3 en attente');
    const waiting = await row("SELECT public_token FROM orders WHERE status='new' LIMIT 1");
    await client(`/commande/${waiting.public_token}/annuler`, {});
    assert.equal((await db.query("SELECT 1 FROM orders WHERE status='new'")).rows.length, 2);
    sent.length = 0;

    for (const p of ['/', '/cuisine/plats?modifier=1', '/cuisine/profil']) assert.equal((await cook(p)).status, 200, p);
    assert.equal((await admin('/admin')).status, 200);

    for (const p of ['/conditions', '/confidentialite']) assert.equal((await other(p)).status, 200);
    assert.equal((await other('/inscription', { role: 'client', name: 'N', email: 'n@x.ca', phone: '1', password: 'secret-789' })).status, 400, 'conditions obligatoires');

    sent.length = 0;
    const unknown = await other('/mot-de-passe-oublie', { email: 'personne@x.ca' });
    assert.equal(sent.length, 0);
    assert.equal((await other('/mot-de-passe-oublie', { email: 'jean@x.ca' })).text, unknown.text, 'ne révèle pas les comptes');
    const link = new URL(sent[0].text.match(/http\S+/)[0]).pathname;
    assert.equal((await other(link, { password: 'court' })).status, 400);
    assert.equal((await other(link, { password: 'nouveau-mdp-1' })).status, 200);
    assert.equal((await other(link, { password: 'nouveau-mdp-2' })).status, 400, 'lien à usage unique');
    assert.equal((await client('/mes-commandes')).status, 303, 'ancienne session fermée');
    assert.equal((await client('/connexion', { email: 'jean@x.ca', password: 'nouveau-mdp-1' })).to, '/');
    assert.ok((await admin('/admin/reinitialisation', { email: 'awa@x.ca' })).text.includes('/reinitialiser/'));

    await client('/deconnexion', {});
    assert.equal((await client('/mes-commandes')).status, 303);
    assert.equal((await client('/connexion', { email: 'JEAN@x.ca', password: 'nouveau-mdp-1' })).to, '/');
  } finally { server.close(); await db.close(); }
});
