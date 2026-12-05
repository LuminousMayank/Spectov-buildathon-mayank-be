import type { DatabaseSync } from 'node:sqlite';
import { products, feePaise } from '../../fixtures/catalog.ts';
import { areas, coverageVersion, warehouses } from '../../fixtures/coverage.ts';
import { emptyPayload, id, orderInput, paymentResult, statusEvent } from '../shared/contracts.ts';
import { appBase, checkpointRetention, errors, Fault } from '../shared/runtime.ts';
import { bearer, requireRole, requireService } from '../shared/service-auth.ts';
import { acceptPolicyVersion, disclosureReceipt, pruneDisclosureReceipts } from '../shared/disclosure-enforcement.ts';
import { describeDisclosureOperations } from '../shared/disclosure.ts';
import { dataRules, policyVersion, receiptHeader } from '../shared/execution-policy.ts';
import { orders } from './orders.ts';
import { courierClient } from './courier-client.ts';

type Config = { courierOrigin: string; courierPublicOrigin: string; requestSecret: string; callbackSecret: string;
  paymentCallbackSecret: string; intentSecret: string; trackingSecret: string; demo?: boolean; roleSecret: string };

export function warehouseApp(db: DatabaseSync, config: Config) {
  const app = appBase();
  const order = orders(db, config.trackingSecret, config.intentSecret);
  const courier = courierClient(db, config.courierOrigin, config.requestSecret);
  app.get('/catalog', (_req, res) => {
    order.expire();
    const prices = new Map(db.prepare('SELECT id, price_paise FROM products').all().map(row => [row.id, Number(row.price_paise)]));
    res.json({ products: products.map(item => ({ ...item, pricePaise: prices.get(item.id) ?? item.pricePaise })),
      feePaise, stock: order.catalog(), expiresAt: Date.now() + 5 * 60_000 });
  });
  app.get('/coverage', (_req, res) => {
    res.json({ version: coverageVersion, areas, warehouses, expiresAt: Date.now() + 24 * 60 * 60_000 });
  });
  app.get('/privacy-policy', (_req, res) => {
    res.json({ version: policyVersion, classification: dataRules, operations: describeDisclosureOperations() });
  });
  app.post('/orders', (req, res) => {
    acceptPolicyVersion(req);
    const reservation = order.create(orderInput.parse(req.body), () => disclosureReceipt(db, 'reserve'));
    res.set(receiptHeader, reservation.receipt).status(reservation.created ? 201 : 200).json(order.details(reservation.row));
  });
  app.get('/orders/:ref', (req, res) => {
    acceptPolicyVersion(req);
    const ref = id.parse(req.params.ref);
    order.authorized(ref, bearer(req), 'tracking');
    order.expire();
    res.json(order.view(order.read(ref)));
  });
  app.post('/orders/:ref/cancel', (req, res) => {
    acceptPolicyVersion(req);
    emptyPayload.parse(req.body);
    const ref = id.parse(req.params.ref);
    order.authorized(ref, bearer(req), 'tracking');
    res.json(order.cancel(ref));
  });
  app.post('/orders/:ref/handoff', async (req, res) => {
    acceptPolicyVersion(req);
    const ref = id.parse(req.params.ref);
    const row = order.authorized(ref, bearer(req), 'delivery');
    emptyPayload.parse(req.body);
    if (row.state !== 'paid') throw new Fault(409, 'payment_required');
    if (['address_received', 'picked_up', 'out_for_delivery', 'delivered'].includes(row.status)) throw new Fault(409, 'address_already_received');
    await courier.flush();
    if (!order.read(ref).shipment_synced) throw new Fault(503, 'awaiting_courier');
    try {
      const grant = await courier.handoff(row.shipment_ref);
      res.json({ courierOrigin: config.courierPublicOrigin, shipmentRef: row.shipment_ref, ...grant });
    } catch {
      throw new Fault(503, 'handoff_unavailable');
    }
  });
  app.post('/internal/payment', async (req, res) => {
    requireService(req, config.paymentCallbackSecret);
    const receipt = order.acceptPayment(paymentResult.parse(req.body), () => disclosureReceipt(db, 'confirmPayment'));
    if (receipt) res.set(receiptHeader, receipt);
    res.sendStatus(204);
  });
  app.post('/internal/payment-retention', (req, res) => {
    requireService(req, config.paymentCallbackSecret);
    const intentId = id.parse(req.body?.paymentIntentId);
    res.json({ purge: order.paymentCanBePurged(intentId) });
  });
  app.post('/internal/status', (req, res) => {
    requireService(req, config.callbackSecret);
    const event = statusEvent.parse(req.body);
    const receipt = order.applyStatus(event, () => disclosureReceipt(db, 'updateStatus'));
    if (receipt) res.set(receiptHeader, receipt);
    if (event.status === 'delivered') checkpointRetention(db);
    res.sendStatus(204);
  });
  if (config.demo) {
    app.post('/demo/orders/:ref/pack', async (req, res) => {
      requireRole(req, config.roleSecret);
      emptyPayload.parse(req.body);
      const ref = id.parse(req.params.ref);
      order.markReady(ref);
      await courier.flush();
      res.json(order.view(order.read(ref)));
    });
  }
  app.use(errors);
  return { app, async flush() { order.expire(); order.purge(); if (config.demo) order.packDemo(); pruneDisclosureReceipts(db); await courier.flush(); checkpointRetention(db); } };
}
