import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { servicePost } from '../shared/service-auth.ts';

const handoffOutput = z.strictObject({ handoffToken: z.string().regex(/^[A-Za-z0-9_-]{43}$/), expiresAt: z.number() });

export function courierClient(db: DatabaseSync, origin: string, secret: string) {
  let running: Promise<void> | undefined;

  async function drain() {
    for (let batch = 0; batch < 4; batch++) {
      const pending = db.prepare(`SELECT ref, shipment_ref, warehouse_id, shipment_synced, ready FROM orders
        WHERE state = 'paid' AND (shipment_synced = 0 OR (ready = 1 AND ready_synced = 0))
        ORDER BY created_at LIMIT 10`).all();
      if (!pending.length) return;
      for (const row of pending) {
        const shipmentRef = row.shipment_ref;
        try {
          if (!row.shipment_synced) {
            await servicePost(origin, '/internal/shipments', secret, { shipmentRef, warehouseId: row.warehouse_id });
            db.prepare(`UPDATE orders SET shipment_synced = 1,
              status = CASE WHEN status = 'awaiting_courier' THEN 'awaiting_address' ELSE status END
              WHERE ref = ?`).run(row.ref);
          }
          if (row.ready) {
            await servicePost(origin, '/internal/ready', secret, { shipmentRef });
            db.prepare('UPDATE orders SET ready_synced = 1 WHERE ref = ?').run(row.ref);
          }
        } catch {
          // Keep pending work in SQLite while the courier is unavailable.
          return;
        }
      }
    }
  }

  return {
    flush() {
      return running ??= drain().finally(() => { running = undefined; });
    },
    async handoff(shipmentRef: string) {
      return handoffOutput.parse(await servicePost(origin, '/internal/handoffs', secret, { shipmentRef }));
    },
  };
}
