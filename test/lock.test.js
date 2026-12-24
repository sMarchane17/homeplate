import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';

test('verrou du site', async () => {
  const db = { query: async () => ({ rows: [], rowCount: 0 }) };
  const server = createApp({ db, config: { baseUrl: 'http://localhost', adminPassword: 'x', sitePassword: 'secret-essai', timeZone: 'America/Montreal' } }).listen(0);
  const url = `http://localhost:${server.address().port}`;
  const get = (path, password) => fetch(url + path, password ? { headers: { authorization: 'Basic ' + Buffer.from('essai:' + password).toString('base64') } } : {});
  try {
    assert.equal((await get('/')).status, 401);
    assert.equal((await get('/', 'mauvais')).status, 401);
    assert.equal((await get('/app.js')).status, 401);
    assert.equal((await get('/conditions', 'secret-essai')).status, 200);
    assert.equal((await get('/manifest.webmanifest')).status, 200);
  } finally { server.close(); }
});
