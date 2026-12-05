import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { after, before, test } from 'node:test';
import { warehouseApp } from '../src/warehouse/app.ts';
import { warehouseDb } from '../src/warehouse/db.ts';
import { courierApp } from '../src/courier/app.ts';
import { courierDb } from '../src/courier/db.ts';
import { paymentApp, paymentDb } from '../src/payment/app.ts';
import { learningApp, learningDb } from '../src/learning/app.ts';
import { policyVersion, policyVersionHeader } from '../src/shared/execution-policy.ts';
import { servicePost, token } from '../src/shared/service-auth.ts';

const location = { addressLine: '42 Fictional Lantern Lane', city: 'Demo City', pin: '560034' };
const keys = Object.fromEntries(['warehouseCourier','courierWarehouse','tracking','paymentWarehouse','intent','learning','role']
  .map(name => [name, token()]));
const workspace = mkdtempSync(join(tmpdir(), 'ds-quick-test-'));
const database = {
  warehouse: warehouseDb(join(workspace, 'warehouse.sqlite')), courier: courierDb(join(workspace, 'courier.sqlite')),
  payment: paymentDb(join(workspace, 'payment.sqlite')), learning: learningDb(join(workspace, 'learning.sqlite')),
};
const nameList = ['warehouse','courier','payment','learning'] as const;
const servers = Object.fromEntries(nameList.map(name => [name, createServer()])) as Record<typeof nameList[number], ReturnType<typeof createServer>>;
const origins = {} as Record<typeof nameList[number], string>;
const warehouseRequests: string[] = [];
const paymentRequests: string[] = [];
const courierRequests: string[] = [];
let warehouse: ReturnType<typeof warehouseApp>;
let payment: ReturnType<typeof paymentApp>;
let courier: ReturnType<typeof courierApp>;
let breakPaymentCallback = false;
let breakCourierCallback = false;
let slowCourierSetup = false;

before(async () => {
  await Promise.all(nameList.map(async name => {
    servers[name].listen(0, '127.0.0.1');
    await once(servers[name], 'listening');
    origins[name] = 'http://127.0.0.1:' + (servers[name].address() as AddressInfo).port;
  }));
  warehouse = warehouseApp(database.warehouse, {
    courierOrigin: origins.courier, courierPublicOrigin: origins.courier, requestSecret: keys.warehouseCourier,
    callbackSecret: keys.courierWarehouse, roleSecret: keys.role, demo: true,
    paymentCallbackSecret: keys.paymentWarehouse, intentSecret: keys.intent, trackingSecret: keys.tracking,
  });
  courier = courierApp(database.courier, {
    merchantOrigin: origins.warehouse, requestSecret: keys.warehouseCourier,
    callbackSecret: keys.courierWarehouse, driverSecret: keys.role, demo: true,
  });
  payment = paymentApp(database.payment, { warehouseOrigin: origins.warehouse,
    callbackSecret: keys.paymentWarehouse, intentSecret: keys.intent });
  const learning = learningApp(database.learning, keys.learning);
  servers.warehouse.on('request', (req, res) => {
    req.on('data', chunk => warehouseRequests.push(String(chunk)));
    if (req.url === '/internal/payment' && breakPaymentCallback || req.url === '/internal/status' && breakCourierCallback) {
      res.writeHead(503); res.end(); return;
    }
    warehouse.app(req, res);
  });
  servers.courier.on('request', (req, res) => {
    if (slowCourierSetup && req.url === '/internal/shipments') {
      setTimeout(() => courier.app(req, res), 60);
      return;
    }
    req.on('data', chunk => courierRequests.push(String(chunk)));
    courier.app(req, res);
  });
  servers.payment.on('request', (req, res) => { req.on('data', chunk => paymentRequests.push(String(chunk))); payment.app(req, res); });
  servers.learning.on('request', learning.app);
});
after(async () => {
  await Promise.all(Object.values(servers).map(server => new Promise<void>(resolve => {
    server.close(() => resolve()); server.closeAllConnections();
  })));
  Object.values(database).forEach(db => db.close());
  rmSync(workspace, { recursive: true, force: true });
});

async function api(service: keyof typeof origins, path: string, body?: unknown, auth?: string,
  extra: Record<string,string> = {}) {
  const res = await fetch(origins[service] + path, { method: body === undefined ? 'GET' : 'POST', headers: {
    ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    ...(auth ? { Authorization: 'Bearer ' + auth } : {}),
    [policyVersionHeader]: String(policyVersion), ...extra,
  }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, data: res.status === 204 ? undefined : await res.json(), headers: res.headers };
}
const input = (productId = 'avocados', quantity = 1) => ({ warehouseId: 'WH-02', items: [{ productId, quantity }], requestId: randomUUID() });
async function order() {
  const response = await api('warehouse', '/orders', input());
  assert.equal(response.status, 201);
  return response.data;
}
const paymentBody = (order: { payment: { paymentIntentId: string; amount: number; currency: string } }) => ({
  paymentIntentId: order.payment.paymentIntentId, amount: order.payment.amount, currency: order.payment.currency,
});
const payPath = (order: { payment: { paymentIntentId: string } }) => `/intents/${order.payment.paymentIntentId}/authorize`;
const expiration = (order: { payment: { expiresAt: number } }) => ({ 'X-Payment-Expires': String(order.payment.expiresAt) });
const pay = (order: Parameters<typeof paymentBody>[0] & { payment: { token: string; expiresAt: number } }) =>
  api('payment', payPath(order), paymentBody(order), order.payment.token, expiration(order));

test('three independent services complete checkout, block cross-order and concurrent handoffs, and erase the destination', async () => {
  const orderA = await order();
  const orderB = await order();
  assert.equal(orderA.state, 'reserved');
  assert.equal(orderA.shipmentRef, undefined);
  assert.equal((await api('warehouse', `/orders/${orderA.orderRef}/handoff`, {}, orderA.deliveryToken)).status, 409);
  assert.equal((await api('warehouse', `/orders/${orderA.orderRef}/handoff`, {}, orderB.deliveryToken)).status, 404);
  const paid = await pay(orderA);
  assert.equal(paid.status, 200);
  assert.equal(paid.data.simulated, true);
  assert.equal((await pay(orderA)).data.paymentRef, paid.data.paymentRef);
  const grant = await api('warehouse', `/orders/${orderA.orderRef}/handoff`, {}, orderA.deliveryToken);
  assert.equal(grant.status, 200);
  const shipment = grant.data.shipmentRef;
  const addressPath = `/shipments/${shipment}/address`;
  assert.equal((await api('courier', addressPath, { ...location, pin: '110001' }, grant.data.handoffToken)).status, 422);
  assert.equal((await api('courier', addressPath, { ...location, items: [{ productId: 'injected-only-for-rejection', quantity: 1 }] }, grant.data.handoffToken)).status, 400);
  const accepted = await Promise.all(Array.from({ length: 24 }, () => api('courier', addressPath, location, grant.data.handoffToken)));
  assert.equal(accepted.filter(result => result.status === 204).length, 1);
  assert.equal(accepted.filter(result => result.status === 403).length, 23);
  assert.ok(accepted.find(result => result.status === 204)?.headers.get('X-Disclosure-Receipt'));
  assert.equal((await api('courier', addressPath, location, grant.data.handoffToken)).status, 403);
  assert.equal((await api('courier', `/driver/shipments/${shipment}/status`, { status: 'delivered' }, keys.role)).status, 409);
  assert.equal((await api('warehouse', `/demo/orders/${orderA.orderRef}/pack`, {}, keys.role)).status, 200);
  for (const status of ['picked_up', 'out_for_delivery', 'delivered']) {
    assert.equal((await api('courier', `/driver/shipments/${shipment}/status`, { status }, keys.role)).status, 200);
  }
  const result = await api('warehouse', `/orders/${orderA.orderRef}`, undefined, orderA.trackingToken);
  assert.equal(result.data.status, 'delivered');
  assert.equal(result.data.paymentRef, null);
  assert.deepEqual(result.data.items, []);
  assert.equal(result.data.totalPaise, 0);
  await payment.flush();
  assert.equal(database.payment.prepare('SELECT 1 FROM payments WHERE intent_id=?').get(orderA.payment.paymentIntentId), undefined);
  assert.equal(result.data.addressLine, undefined);
  const driver = await api('courier', `/driver/shipments/${shipment}`, undefined, keys.role);
  assert.deepEqual([driver.data.addressLine, driver.data.pin, driver.data.city], [null, null, null]);
  assert.equal(driver.data.items, undefined);
  assert.ok(!warehouseRequests.join('').includes(location.addressLine));
  assert.ok(!paymentRequests.join('').includes(location.addressLine));
  assert.ok(!paymentRequests.join('').includes('avocados'));
  assert.ok(!courierRequests.join('').includes('avocados'));
  assert.ok(courierRequests.join('').includes('injected-only-for-rejection'));
  assert.ok(!JSON.stringify(database.courier.prepare('SELECT * FROM shipments').all()).includes('injected-only-for-rejection'));
  for (const name of readdirSync(workspace).filter(path => path.startsWith('courier.sqlite') && !path.endsWith('-shm'))) {
    assert.ok(!readFileSync(join(workspace, name)).includes(Buffer.from(location.addressLine)));
  }
});

test('same reservation is idempotent and concurrent requests can never oversell', async () => {
  const draft = input('oats');
  const replies = await Promise.all([api('warehouse','/orders',draft), api('warehouse','/orders',draft)]);
  assert.deepEqual(replies.map(value => value.status).sort(), [200,201]);
  assert.equal(replies[0].data.orderRef, replies[1].data.orderRef);
  assert.equal((await api('warehouse','/orders',{ ...draft, items: [{ productId: 'oats', quantity: 2 }] })).status,409);
  database.warehouse.prepare("UPDATE stock SET quantity=2 WHERE warehouse_id='WH-02' AND product_id='basmati'").run();
  const race = await Promise.all(Array.from({ length: 5 }, () => api('warehouse','/orders',input('basmati',2))));
  assert.equal(race.filter(response => response.status === 201).length, 1);
  assert.equal(race.filter(response => response.status === 409).length, 4);
});

test('expire and cancel return the stock once and block payment', async () => {
  const draft = input('milk');
  const count = () => database.warehouse.prepare("SELECT quantity FROM stock WHERE warehouse_id='WH-02' AND product_id='milk'").get()?.quantity;
  const initial = count();
  const created = (await api('warehouse','/orders',draft)).data;
  assert.equal(Number(count()), Number(initial) - 1);
  const cancel = () => api('warehouse',`/orders/${created.orderRef}/cancel`,{},created.trackingToken);
  assert.equal((await cancel()).data.state,'canceled');
  assert.equal((await cancel()).data.state,'canceled');
  assert.equal(count(),initial);
  assert.equal((await pay(created)).status,409);
  const expiring = (await api('warehouse','/orders',{ ...draft, requestId: randomUUID() })).data;
  database.warehouse.prepare('UPDATE orders SET expires_at = 0 WHERE ref = ?').run(expiring.orderRef);
  await warehouse.flush();
  assert.equal(count(),initial);
  assert.equal((await api('warehouse',`/orders/${expiring.orderRef}`,undefined,expiring.trackingToken)).data.state,'expired');
});

test('warehouse and payment reject extra fields, manipulated totals, and forged callbacks', async () => {
  const created = await order();
  const draft = input();
  assert.equal((await api('warehouse','/orders',{...draft, ...location})).status,400);
  assert.equal((await api('warehouse','/orders',{...draft, items: [{ ...draft.items[0], profile: {} }] })).status,400);
  assert.equal((await api('warehouse','/orders',draft,undefined,{ [policyVersionHeader]:'3' })).status,409);
  assert.equal((await api('payment',payPath(created),{...paymentBody(created), amount: 1},created.payment.token,expiration(created))).status,403);
  assert.equal((await api('payment',payPath(created),{...paymentBody(created),...location},created.payment.token,expiration(created))).status,400);
  assert.equal((await api('warehouse','/internal/payment',{...paymentBody(created),paymentRef:randomUUID()})).status,401);
  assert.equal((await api('warehouse','/orders',draft,undefined,{Origin:'http://localhost:9999'})).status,403);
  assert.equal((await api('warehouse','/catalog',undefined,undefined,{Origin:'http://127.0.0.1:5195'})).headers.get('Access-Control-Allow-Origin'),
    'http://127.0.0.1:5195');
});

test('persisted payment and courier callback outboxes recover after a failed service call', async () => {
  const created = await order();
  breakPaymentCallback = true;
  try { assert.equal((await pay(created)).status,503); } finally { breakPaymentCallback = false; }
  const restartedPayment = paymentApp(database.payment,{ warehouseOrigin: origins.warehouse,
    callbackSecret: keys.paymentWarehouse, intentSecret: keys.intent });
  await restartedPayment.flush();
  const grant = await api('warehouse',`/orders/${created.orderRef}/handoff`,{},created.deliveryToken);
  assert.equal(grant.status,200);
  breakCourierCallback = true;
  try {
    const receipt = await api('courier',`/shipments/${grant.data.shipmentRef}/address`,location,grant.data.handoffToken);
    assert.equal(receipt.status,204);
    assert.equal((await api('warehouse',`/orders/${created.orderRef}`,undefined,created.trackingToken)).data.status,'awaiting_address');
  } finally { breakCourierCallback = false; }
  const restartedCourier = courierApp(database.courier,{ merchantOrigin: origins.warehouse, requestSecret: keys.warehouseCourier,
    callbackSecret: keys.courierWarehouse, driverSecret: keys.role, demo: true });
  await restartedCourier.flush();
  assert.equal((await api('warehouse',`/orders/${created.orderRef}`,undefined,created.trackingToken)).data.status,'address_received');
  const event = { shipmentRef: grant.data.shipmentRef, eventId: randomUUID(), status: 'address_received' };
  await servicePost(origins.warehouse,'/internal/status',keys.courierWarehouse,event);
  await servicePost(origins.warehouse,'/internal/status',keys.courierWarehouse,event);
  assert.equal(database.warehouse.prepare('SELECT count(*) AS n FROM receipts WHERE event_id=?').get(event.eventId)?.n,1);
});

test('handoff waits for shipment registration already started by the warehouse worker', async () => {
  const created = await order();
  assert.equal((await pay(created)).status, 200);
  slowCourierSetup = true;
  try {
    const [, handoff] = await Promise.all([warehouse.flush(),
      api('warehouse', `/orders/${created.orderRef}/handoff`, {}, created.deliveryToken)]);
    assert.equal(handoff.status, 200);
  } finally {
    slowCourierSetup = false;
  }
});

test('handoff expiration, replacement, scope and transaction rollback protect single-use credentials', async () => {
  const first = await order();
  const second = await order();
  await pay(first);
  await pay(second);
  const handoff = async (value: typeof first) => (await api('warehouse',`/orders/${value.orderRef}/handoff`,{},value.deliveryToken)).data;
  const a = await handoff(first);
  const b = await handoff(second);
  const path = `/shipments/${a.shipmentRef}/address`;
  assert.equal((await api('courier',path,location,b.handoffToken)).status,403);
  const newer = await handoff(first);
  assert.equal((await api('courier',path,location,a.handoffToken)).status,403);
  database.courier.prepare('UPDATE handoffs SET expires_at=0 WHERE shipment_ref=?').run(a.shipmentRef);
  assert.equal((await api('courier',path,location,newer.handoffToken)).status,403);
  const latest = await handoff(first);
  database.courier.exec("CREATE TRIGGER test_abort BEFORE INSERT ON outbox BEGIN SELECT RAISE(ABORT,'simulated write failure'); END");
  try { assert.equal((await api('courier',path,location,latest.handoffToken)).status,500); }
  finally { database.courier.exec('DROP TRIGGER test_abort'); }
  assert.equal(database.courier.prepare('SELECT address_line FROM shipments WHERE ref=?').get(a.shipmentRef)?.address_line,null);
  assert.equal((await api('courier',path,location,latest.handoffToken)).status,204);
});

test('learning aggregates two bounded fixture updates and rejects raw history, nonfinite values, oversized updates and replays', async () => {
  const state = (await api('learning','/model')).data;
  const grant = (await api('learning','/rounds/grant')).data;
  const grantB = (await api('learning','/rounds/grant')).data;
  const path = `/rounds/${grant.roundId}/updates`;
  const base = { roundId: grant.roundId, modelVersion: grant.modelVersion };
  const first = { ...base, update: [0.15, -0.04, -0.04, 0.01, -0.04, -0.04] };
  const second = { ...base, update: [0.16, 0.04, -0.05, -0.05, -0.05, -0.05] };
  assert.equal((await api('learning',path,{ ...first, rawHistory: ['bananas'] },grant.token)).status,400);
  assert.equal((await api('learning',path,{ ...first, update:[Infinity,0,0,0,0,0] },grant.token)).status,400);
  assert.equal((await api('learning',path,{ ...first, update:[1,0,0,0,0,0] },grant.token)).status,422);
  assert.equal((await api('learning',path,first,grant.token)).data.count,1);
  assert.equal((await api('learning',path,first,grant.token)).status,409);
  const result = await api('learning',path,second,grantB.token);
  assert.equal(result.status,200);
  assert.equal(result.data.lastCount,2);
  assert.equal(result.data.modelVersion,state.modelVersion+1);
  assert.deepEqual(result.data.weights, state.weights.map((value:number,index:number) => value + (first.update[index]+second.update[index])/2));
  assert.equal(database.learning.prepare('SELECT count(*) AS count FROM contributions').get()?.count,0);
  assert.equal((await api('learning',path,first,grant.token)).status,409);
});

test('demo workers advance packed, collected, out for delivery and delivered using elapsed time', async () => {
  const created = await order();
  await pay(created);
  const grant = (await api('warehouse', `/orders/${created.orderRef}/handoff`, {}, created.deliveryToken)).data;
  assert.equal((await api('courier', `/shipments/${grant.shipmentRef}/address`, location, grant.handoffToken)).status, 204);
  const age = (seconds: number) => {
    const instant = Date.now() - (seconds * 1000);
    database.warehouse.prepare('UPDATE orders SET delivery_started_at=? WHERE ref=?').run(instant, created.orderRef);
    database.courier.prepare('UPDATE shipments SET delivery_started_at=? WHERE ref=?').run(instant, grant.shipmentRef);
  };
  const status = async () => (await api('warehouse', `/orders/${created.orderRef}`, undefined, created.trackingToken)).data;
  age(11);
  await warehouse.flush();
  assert.equal((await status()).ready, true);
  age(21);
  await courier.flush();
  assert.equal((await status()).status, 'picked_up');
  age(29);
  await courier.flush();
  assert.equal((await status()).status, 'out_for_delivery');
  age(41);
  await courier.flush();
  assert.equal((await status()).status, 'delivered');
  await payment.flush();
  assert.equal(database.payment.prepare('SELECT 1 FROM payments WHERE intent_id=?').get(created.payment.paymentIntentId), undefined);
});
