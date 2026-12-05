import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { paymentBinding } from '../src/shared/contracts.ts';
import { describeDisclosureOperations, runDisclosure } from '../src/shared/disclosure.ts';
import { approvedOrigin, disclosureTransport } from '../src/shared/disclosure-transport.ts';
import { decideExecution, policyVersion, policyVersionHeader } from '../src/shared/execution-policy.ts';

test('local and public tasks distinguish missing, fresh, stale and unavailable data', () => {
  assert.equal(decideExecution({ task: 'extract', ready: true }).action, 'run_locally');
  assert.equal(decideExecution({ task: 'extract', ready: false }).action, 'blocked');
  for (const [online, cached, fresh, action, reason] of [
    [true, true, true, 'run_locally', 'cache_available'],
    [false, true, false, 'run_locally', 'stale_cache_offline'],
    [true, true, false, 'fetch_public_data', 'public_data_refresh'],
    [true, false, false, 'fetch_public_data', 'public_data_refresh'],
    [false, false, false, 'wait', 'public_data_unavailable'],
  ] as const) {
    assert.deepEqual(decideExecution({ task: 'coverage', online, cached, fresh }), { action, reason });
  }
});

test('private requests require availability, confirmation and a valid scoped grant', async () => {
  const ref = randomUUID();
  const grant = { ref, credential: 'a'.repeat(43), expiresAt: Date.now() + 60_000 };
  const requests: unknown[] = [];
  const send = async (request: unknown) => { requests.push(request); return 'accepted'; };
  const input = { operation: 'track', online: true, confirmed: true, payload: {}, scope: grant } as const;
  assert.equal((await runDisclosure({ ...input, online: false }, send)).action, 'wait');
  assert.equal((await runDisclosure({ ...input, confirmed: false }, send)).action, 'review');
  for (const scope of [undefined, { ...grant, ref: 'invalid' }, { ...grant, credential: 'invalid' }, { ...grant, expiresAt: 1 }]) {
    assert.deepEqual(await runDisclosure({ ...input, scope }, send), { action: 'blocked', reason: 'invalid_scope' });
  }
  assert.deepEqual(await runDisclosure({ ...input, payload: { email: 'sample@example.test' } }, send),
    { action: 'blocked', reason: 'invalid_payload' });
  assert.equal(requests.length, 0);
  const accepted = await runDisclosure(input, send);
  assert.equal(accepted.action, 'sent');
  assert.equal(requests.length, 1);
  assert.ok(!JSON.stringify(accepted).includes(grant.credential));
  assert.deepEqual(describeDisclosureOperations().deliver.sends, ['addressLine', 'city', 'pin']);
});

test('transport keeps public queries credential-free and enforces payment scope and expiry', async () => {
  const origins = { warehouse: 'https://warehouse.example.test', courier: 'https://courier.example.test',
    payment: 'https://payment.example.test', learning: 'https://learning.example.test' };
  const requests: Request[] = [];
  const transport = disclosureTransport(origins, (async (target, init) => {
    requests.push(new Request(target, init));
    return new Response('{}');
  }) as typeof fetch);
  assert.equal(approvedOrigin('http://127.0.0.1:4191'), 'http://127.0.0.1:4191');
  for (const bad of ['http://public.example.test', 'https://example.test/path']) {
    assert.throws(() => approvedOrigin(bad), /Invalid/);
  }
  assert.throws(() => disclosureTransport({ ...origins, courier: origins.warehouse }), /distinct/);
  assert.throws(() => transport.confirmRecipient('courier', origins.warehouse), /Unapproved/);
  transport.confirmRecipient('courier', origins.courier);
  await transport.public('catalog');
  assert.equal(requests[0].url, origins.warehouse + '/catalog');
  assert.equal(requests[0].credentials, 'omit');
  assert.equal(requests[0].headers.has('Authorization'), false);
  const ref = randomUUID();
  const body = { paymentIntentId: ref, amount: 14800, currency: 'INR' } as const;
  const expiresAt = Date.now() + 60_000;
  assert.deepEqual(JSON.parse(paymentBinding({ ...body, expiresAt })), ['payment', 'authorize', ref, 14800, 'INR', expiresAt]);
  const payment = { operation: 'pay', destination: 'payment', method: 'POST', policyVersion,
    path: '/intents/' + ref + '/authorize', body, authorization: 'a'.repeat(43), expiresAt } as const;
  assert.throws(() => transport.send({ ...payment, destination: 'courier' }), /Unapproved/);
  assert.throws(() => transport.send({ ...payment, path: payment.path + '?extra=1' }), /Unapproved/);
  assert.throws(() => transport.send({ ...payment, authorization: undefined }), /Invalid/);
  await transport.send(payment);
  assert.equal(requests[1].url, origins.payment + payment.path);
  assert.equal(requests[1].redirect, 'error');
  assert.equal(requests[1].headers.get(policyVersionHeader), String(policyVersion));
  assert.equal(requests[1].headers.get('X-Payment-Expires'), String(expiresAt));
  assert.deepEqual(await requests[1].json(), body);
});
