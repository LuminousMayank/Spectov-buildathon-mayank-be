import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { warehouses } from '../../fixtures/coverage.ts';
import type { addressInput } from '../shared/contracts.ts';
import { policyVersion } from '../shared/execution-policy.ts';
import { Fault, transaction } from '../shared/runtime.ts';
import { digest, equal, token } from '../shared/service-auth.ts';

export const driverStatus = z.strictObject({
  status: z.enum(['picked_up', 'out_for_delivery', 'delivered']),
});

type Shipment = {
  ref: string; warehouse_id: string; pin: string | null; address_line: string | null; city: string | null;
  driver_id: string | null; ready: number; status: string; delivery_started_at: number | null;
};
const nextStatus: Record<string, string> = {
  address_received: 'picked_up', picked_up: 'out_for_delivery', out_for_delivery: 'delivered',
};

export function shipments(db: DatabaseSync) {
  const select = (ref: string) => {
    const row = db.prepare('SELECT * FROM shipments WHERE ref = ?').get(ref) as Shipment | undefined;
    if (!row) throw new Fault(404, 'shipment_not_found');
    return row;
  };
  const enqueue = (ref: string, status: string) => {
    db.prepare('INSERT INTO outbox (event_id,shipment_ref,status) VALUES (?,?,?)').run(randomUUID(), ref, status);
  };
  const handoffHash = (ref: string, credential: string) =>
    digest(JSON.stringify(['courier', 'submit_address', policyVersion, ref, credential]));
  return {
    purgeExpiredHandoffs(now = Date.now()) {
      db.prepare('DELETE FROM handoffs WHERE expires_at <= ?').run(now);
    },
    setup(ref: string, warehouseId: string, audit?: () => string) {
      return transaction(db, () => {
        const existing = db.prepare('SELECT warehouse_id FROM shipments WHERE ref = ?').get(ref);
        if (existing) {
          if (existing.warehouse_id && existing.warehouse_id !== warehouseId) throw new Fault(409, 'shipment_warehouse_conflict');
          return;
        }
        db.prepare('INSERT INTO shipments (ref,warehouse_id) VALUES (?,?)').run(ref, warehouseId);
        return audit?.();
      });
    },
    handoff(ref: string) {
      return transaction(db, () => {
        if (select(ref).status !== 'awaiting_address') throw new Fault(409, 'address_already_received');
        const handoffToken = token();
        const expiresAt = Date.now() + 15 * 60_000;
        db.prepare(`INSERT INTO handoffs VALUES (?,?,?) ON CONFLICT(shipment_ref) DO UPDATE SET
          token_hash = excluded.token_hash, expires_at = excluded.expires_at`).run(ref, handoffHash(ref, handoffToken), expiresAt);
        return { handoffToken, expiresAt };
      });
    },
    address(ref: string, credential: string, address: z.infer<typeof addressInput>, audit?: () => string) {
      return transaction(db, () => {
        const row = select(ref);
        const handoff = db.prepare('SELECT * FROM handoffs WHERE shipment_ref = ?').get(ref);
        if (row.status !== 'awaiting_address' || !handoff || !equal(String(handoff.token_hash), handoffHash(ref, credential)) ||
            Number(handoff.expires_at) <= Date.now()) throw new Fault(403, 'invalid_or_expired_handoff');
        if (!warehouses.find(hub => hub.id === row.warehouse_id)?.pins.includes(address.pin)) {
          throw new Fault(422, 'address_outside_warehouse_coverage');
        }
        db.prepare(`UPDATE shipments SET address_line = ?, city = ?, pin = ?, driver_id = 'demo-driver',
          status = 'address_received', delivery_started_at = ? WHERE ref = ?`).run(address.addressLine, address.city, address.pin, Date.now(), ref);
        db.prepare('DELETE FROM handoffs WHERE shipment_ref = ?').run(ref);
        enqueue(ref, 'address_received');
        return audit?.();
      });
    },
    ready(ref: string) {
      select(ref);
      db.prepare('UPDATE shipments SET ready = 1 WHERE ref = ?').run(ref);
    },
    driverView(ref: string) {
      const row = select(ref);
      if (row.driver_id !== 'demo-driver' && row.status !== 'delivered') throw new Fault(404, 'driver_shipment_not_found');
      return { shipmentRef: row.ref, pin: row.pin, addressLine: row.address_line, city: row.city,
        pickup: warehouses.find(hub => hub.id === row.warehouse_id)?.pickup,
        driverId: row.driver_id, ready: Boolean(row.ready), status: row.status };
    },
    advance(ref: string, status: string) {
      transaction(db, () => {
        const row = select(ref);
        if (row.status === status) return;
        if (row.driver_id !== 'demo-driver') throw new Fault(404, 'driver_shipment_not_found');
        if (!row.ready || nextStatus[row.status] !== status) throw new Fault(409, 'invalid_status_transition');
        db.prepare(`UPDATE shipments SET status = ?,
          address_line = CASE WHEN ? = 'delivered' THEN NULL ELSE address_line END,
          city = CASE WHEN ? = 'delivered' THEN NULL ELSE city END,
          pin = CASE WHEN ? = 'delivered' THEN NULL ELSE pin END
          WHERE ref = ?`).run(status, status, status, status, ref);
        if (status === 'delivered') {
          db.prepare("UPDATE shipments SET warehouse_id='', driver_id=NULL,delivery_started_at=NULL,closed_at=? WHERE ref=?").run(Date.now(),ref);
          db.prepare('DELETE FROM handoffs WHERE shipment_ref=?').run(ref);
        }
        enqueue(ref, status);
      });
    },
  };
}
