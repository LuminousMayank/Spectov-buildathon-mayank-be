import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { runDisclosure } from '../src/shared/disclosure.ts';
import type { DisclosureRequest } from '../src/shared/disclosure.ts';
import { disclosureTransport } from '../src/shared/disclosure-transport.ts';
import { token } from '../src/shared/service-auth.ts';
import { policyVersion } from '../src/shared/execution-policy.ts';

const locations = { warehouse: 'http://127.0.0.1:4191', courier: 'http://127.0.0.1:4192', payment: 'http://127.0.0.1:4193', learning: 'http://127.0.0.1:4195' };
const order = { items: [{ productId: 'avocados', quantity: 2 }], requestId: randomUUID(), warehouseId: 'WH-02' };
const ref = randomUUID();
test('runner rejects excess fields and malformed nested data before sending', async () => {
  const sends: unknown[] = [];
  const send = async (payload: unknown) => sends.push(payload);
  for (const payload of [{ ...order, addressLine: 'Fictional street' }, { ...order, warehouseId: 'private-address' },
    { ...order, items: [{ ...order.items[0], email: 'fictional@example.com' }] }]) {
    assert.equal((await runDisclosure({ operation: 'reserve', online: true, confirmed: true, payload }, send)).action, 'blocked');
  }
  assert.equal(sends.length, 0);
});
test('runner previews use separate fields and distinct scope credentials', async () => {
  const scope = { ref, credential: token(), expiresAt: Date.now() + 1000 };
  const sends: DisclosureRequest[] = [];
  await runDisclosure({ operation: 'reserve', online: false, confirmed: true, payload: order }, async item => sends.push(item));
  await runDisclosure({ operation: 'reserve', online: true, confirmed: false, payload: order }, async item => sends.push(item));
  assert.equal(sends.length, 0);
  const payment = { paymentIntentId: ref, amount: 1, currency: 'INR' };
  assert.equal((await runDisclosure({ operation: 'pay', online: true, confirmed: true,
    payload: payment, scope: { ...scope, ref: randomUUID() } }, async item => sends.push(item))).action, 'blocked');
  const result = await runDisclosure({ operation: 'pay', online: true, confirmed: true,
    payload: payment, scope }, async item => sends.push(item));
  assert.equal(result.action, 'sent');
  assert.deepEqual(sends[0].body, payment);
  assert.equal(sends[0].destination, 'payment');
  assert.ok(!JSON.stringify(result).includes(scope.credential));
});
test('pinned transport rejects unapproved recipients and redirects', async () => {
  const requests: Request[] = [];
  const transport = disclosureTransport(locations, (async (input, init) => {
    requests.push(new Request(input, init)); return new Response('{}');
  }) as typeof fetch);
  assert.throws(() => transport.confirmRecipient('courier', locations.warehouse), /Unapproved/);
  assert.throws(() => disclosureTransport({ ...locations, warehouse: 'https://example.com/path' }), /Invalid/);
  const approved = { operation: 'reserve', destination: 'warehouse', path: '/orders', method: 'POST',
    body: order, policyVersion } as const;
  assert.throws(() => transport.send({ ...approved, destination: 'courier' }), /Unapproved/);
  assert.throws(() => transport.send({ ...approved, path: '/orders?next=other' }), /Unapproved/);
  await transport.send(approved);
  assert.equal(requests[0].url, locations.warehouse + '/orders');
  assert.equal(requests[0].redirect, 'error');
  assert.equal(requests[0].credentials, 'omit');
});
