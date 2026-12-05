import type { DatabaseSync } from 'node:sqlite';
import { addressInput, id, reference, shipment } from '../shared/contracts.ts';
import { appBase, checkpointRetention, errors } from '../shared/runtime.ts';
import { acceptPolicyVersion, disclosureReceipt, pruneDisclosureReceipts } from '../shared/disclosure-enforcement.ts';
import { bearer, requireRole, requireService } from '../shared/service-auth.ts';
import { shipments, driverStatus } from './shipments.ts';
import { merchantClient } from './merchant-client.ts';

export type CourierConfig = {
  merchantOrigin: string; requestSecret: string; callbackSecret: string; driverSecret: string; demo?: boolean;
};

export function courierApp(db: DatabaseSync, config: CourierConfig) {
  const app = appBase();
  const parcels = shipments(db);
  const sendCallbacks = merchantClient(db, config.merchantOrigin, config.callbackSecret);
  let retentionPending = true;
  async function flush() {
    if (retentionPending) retentionPending = !checkpointRetention(db);
    await sendCallbacks();
  }

  app.post('/internal/shipments', (req, res) => {
    requireService(req, config.requestSecret);
    const value = shipment.parse(req.body);
    const receipt = parcels.setup(value.shipmentRef, value.warehouseId, () => disclosureReceipt(db, 'createShipment'));
    if (receipt) res.set('X-Disclosure-Receipt', receipt);
    res.sendStatus(204);
  });
  app.post('/internal/ready', (req, res) => {
    requireService(req, config.requestSecret);
    parcels.ready(reference.parse(req.body).shipmentRef);
    res.set('X-Disclosure-Receipt', disclosureReceipt(db, 'markShipmentReady'));
    res.sendStatus(204);
  });
  app.post('/internal/handoffs', (req, res) => {
    requireService(req, config.requestSecret);
    res.json(parcels.handoff(reference.parse(req.body).shipmentRef));
  });
  app.post('/shipments/:ref/address', async (req, res) => {
    acceptPolicyVersion(req);
    const receipt = parcels.address(id.parse(req.params.ref), bearer(req), addressInput.parse(req.body),
      () => disclosureReceipt(db, 'deliver'));
    res.set('X-Disclosure-Receipt', receipt!);
    await flush();
    res.sendStatus(204);
  });
  if (config.demo) {
    app.get('/driver/shipments/:ref', (req, res) => {
      requireRole(req, config.driverSecret);
      res.json(parcels.driverView(id.parse(req.params.ref)));
    });
    app.post('/driver/shipments/:ref/status', async (req, res) => {
      requireRole(req, config.driverSecret);
      const ref = id.parse(req.params.ref);
      const { status } = driverStatus.parse(req.body);
      parcels.advance(ref, status);
      if (status === 'delivered') retentionPending = true;
      await flush();
      res.json({ status: parcels.driverView(ref).status });
    });
  }

  app.use(errors);
  return { app, async flush() {
    parcels.purgeExpiredHandoffs();
    if (config.demo) {
      const now = Date.now();
      const due = db.prepare(`SELECT ref,status,delivery_started_at FROM shipments
        WHERE ready=1 AND delivery_started_at <= ? AND closed_at IS NULL`).all(now - 20_000);
      for (const row of due) {
        const elapsed = now - Number(row.delivery_started_at);
        if (row.status === 'address_received') parcels.advance(String(row.ref), 'picked_up');
        if (row.status === 'picked_up' && elapsed >= 28_000) parcels.advance(String(row.ref), 'out_for_delivery');
        if (row.status === 'out_for_delivery' && elapsed >= 40_000) parcels.advance(String(row.ref), 'delivered');
      }
    }
    db.prepare('DELETE FROM shipments WHERE closed_at <= ? AND ref NOT IN (SELECT shipment_ref FROM outbox)').run(Date.now() - 10 * 60_000);
    retentionPending = true;
    pruneDisclosureReceipts(db);
    await flush();
  } };
}
