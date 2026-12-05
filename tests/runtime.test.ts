import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { appBase, errors, port, required, secret } from '../src/shared/runtime.ts';

test('runtime rejects missing or malformed configuration before listening', () => {
  const key = 'DATASHADOW_TEST_CONFIG';
  const old = process.env[key];
  try {
    delete process.env[key];
    assert.throws(() => required(key), /Missing configuration/);
    for (const value of ['0', '65536', '1.5', 'invalid']) {
      process.env[key] = value;
      assert.throws(() => port(key), /Invalid port/);
    }
    assert.throws(() => secret(key), /Invalid credential/);
    process.env[key] = 'a'.repeat(43);
    assert.equal(secret(key), 'a'.repeat(43));
    process.env[key] = '8080';
    assert.equal(port(key), 8080);
  } finally {
    if (old === undefined) delete process.env[key];
    else process.env[key] = old;
  }
});

test('CORS and request parsing reject unapproved origins and avoid echoing input', async () => {
  const allowed = 'https://shop.example.test';
  const app = appBase([allowed]);
  app.post('/sample', (_request, response) => response.sendStatus(204));
  app.use(errors);
  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const origin = 'http://127.0.0.1:' + address.port;
    const forbidden = await fetch(origin + '/health', { headers: { Origin: 'https://other.example.test' } });
    assert.equal(forbidden.status, 403);
    assert.equal(forbidden.headers.has('Access-Control-Allow-Origin'), false);
    const preflight = await fetch(origin + '/sample', { method: 'OPTIONS', headers: { Origin: allowed } });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), allowed);
    for (const [body, status, error] of [
      ['{invalid', 400, 'invalid_json'],
      [JSON.stringify({ value: 'x'.repeat(17_000) }), 413, 'body_too_large'],
    ] as const) {
      const rejected = await fetch(origin + '/sample', { method: 'POST',
        headers: { Origin: allowed, 'Content-Type': 'application/json' }, body });
      assert.equal(rejected.status, status);
      assert.deepEqual(await rejected.json(), { error });
    }
  } finally {
    server.close();
  }
});
