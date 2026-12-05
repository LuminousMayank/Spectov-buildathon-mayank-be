import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { z } from 'zod';
import { warehouses } from '../../fixtures/coverage.ts';
import { feePaise } from '../../fixtures/catalog.ts';
import { deliveryStatuses, paymentBinding } from '../shared/contracts.ts';
import type { orderInput, paymentResult, StatusEvent } from '../shared/contracts.ts';
import { Fault, transaction } from '../shared/runtime.ts';
import { digest, equal, mac } from '../shared/service-auth.ts';

type Purpose = 'tracking' | 'delivery';
type State = 'reserved' | 'paid' | 'expired' | 'canceled';
type Order = {
  ref: string; request_id: string; fingerprint: string; warehouse_id: string; packing_ref: string;
  shipment_ref: string; intent_id: string; payment_ref: string | null; total_paise: number;
  created_at: number; expires_at: number; state: State; shipment_synced: number; ready: number;
  status: string;
};
const expiryMs = 15 * 60_000;
const credentialLifetime = 30 * 86_400_000;

export function orders(db: DatabaseSync, trackingSecret: string, intentSecret: string) {
  function read(ref: string) {
    const row = db.prepare('SELECT * FROM orders WHERE ref = ?').get(ref) as Order | undefined;
    if (!row) throw new Fault(404, 'order_not_found');
    return row;
  }

  function tokenFor(row: Order, purpose: Purpose) {
    return mac(trackingSecret, JSON.stringify(['warehouse', purpose, row.ref, row.request_id, row.created_at]));
  }

  function closeReservation(ref: string, state: 'expired' | 'canceled') {
    db.prepare(`UPDATE stock SET quantity = quantity + (
      SELECT quantity FROM order_lines WHERE order_ref = ? AND product_id = stock.product_id
    ) WHERE warehouse_id = (SELECT warehouse_id FROM orders WHERE ref = ?)
    AND product_id IN (SELECT product_id FROM order_lines WHERE order_ref = ?)`).run(ref, ref, ref);
    db.prepare('DELETE FROM order_lines WHERE order_ref = ?').run(ref);
    db.prepare(`UPDATE orders SET state=?,status=?,fingerprint='',warehouse_id='',total_paise=0,
      packing_ref=ref,closed_at=? WHERE ref=?`).run(state,state,Date.now(),ref);
  }

  function expire(now = Date.now()) {
    return transaction(db, () => {
      const rows = db.prepare("SELECT ref FROM orders WHERE state = 'reserved' AND expires_at <= ?").all(now);
      for (const row of rows) closeReservation(String(row.ref), 'expired');
    });
  }

  function view(row: Order) {
    return { orderRef: row.ref, warehouseId: row.warehouse_id, packingRef: row.packing_ref,
      totalPaise: row.total_paise, feePaise, state: row.state, status: row.status, expiresAt: row.expires_at,
      ready: Boolean(row.ready), paymentRef: row.payment_ref,
      shipmentRef: row.state === 'paid' ? row.shipment_ref : undefined,
      items: db.prepare(`SELECT product_id AS productId, quantity, unit_price_paise AS unitPricePaise
        FROM order_lines WHERE order_ref = ? ORDER BY product_id`).all(row.ref) };
  }

  function authorized(ref: string, candidate: string, purpose: Purpose) {
    const row = read(ref);
    if (Date.now() >= row.created_at + credentialLifetime || !equal(tokenFor(row, purpose), candidate)
      || db.prepare('SELECT 1 FROM revoked_order_credentials WHERE order_ref = ? AND purpose = ?').get(ref, purpose)) {
      throw new Fault(404, 'order_not_found');
    }
    return row;
  }

  function details(row: Order) {
    const grant = { paymentIntentId: row.intent_id, amount: row.total_paise, currency: 'INR' as const, expiresAt: row.expires_at };
    return { ...view(row), trackingToken: tokenFor(row, 'tracking'), deliveryToken: tokenFor(row, 'delivery'),
      payment: row.state === 'reserved' ? { ...grant, token: mac(intentSecret, paymentBinding(grant)) } : undefined };
  }

  return {
    read, view, expire, authorized, details,
    packDemo(now = Date.now()) {
      db.prepare("UPDATE orders SET ready=1 WHERE state='paid' AND status='address_received' AND delivery_started_at <= ?").run(now - 10_000);
    },
    paymentCanBePurged(intentId: string) {
      const row = db.prepare('SELECT status FROM orders WHERE intent_id = ?').get(intentId);
      return !row || ['delivered','canceled','expired'].includes(String(row.status));
    },
    purge(now = Date.now()) {
      transaction(db, () => {
        const cutoff = now - 10 * 60_000;
        db.prepare('DELETE FROM receipts WHERE shipment_ref IN (SELECT shipment_ref FROM orders WHERE closed_at <= ?)').run(cutoff);
        db.prepare('DELETE FROM revoked_order_credentials WHERE order_ref IN (SELECT ref FROM orders WHERE closed_at <= ?)').run(cutoff);
        db.prepare('DELETE FROM orders WHERE closed_at <= ?').run(cutoff);
      });
    },
    catalog() {
      const rows = db.prepare('SELECT warehouse_id, product_id, quantity FROM stock').all();
      return Object.fromEntries(warehouses.map(hub => [hub.id,
        Object.fromEntries(rows.filter(row => row.warehouse_id === hub.id).map(row => [row.product_id, row.quantity]))]));
    },
    create(input: z.infer<typeof orderInput>, audit: () => string) {
      expire();
      const quantities = new Map<string, number>();
      for (const item of input.items) quantities.set(item.productId, (quantities.get(item.productId) ?? 0) + item.quantity);
      const lines = [...quantities].sort(([a], [b]) => a.localeCompare(b));
      if (lines.some(([, quantity]) => quantity > 20)) throw new Fault(400, 'quantity_limit');
      const fingerprint = digest(JSON.stringify([input.warehouseId, lines]));
      return transaction(db, () => {
        const previous = db.prepare('SELECT * FROM orders WHERE request_id = ?').get(input.requestId) as Order | undefined;
        if (previous) {
          if (['expired','canceled','delivered'].includes(previous.status)) throw new Fault(409, 'order_already_closed');
          if (previous.fingerprint !== fingerprint) throw new Fault(409, 'request_id_conflict');
          return { row: previous, created: false, receipt: audit() };
        }
        const priced = lines.map(([productId, quantity]) => {
          const product = db.prepare(`SELECT price_paise, quantity FROM products
            JOIN stock ON stock.product_id = products.id WHERE id = ? AND warehouse_id = ?`).get(productId, input.warehouseId);
          if (!product || Number(product.quantity) < quantity) throw new Fault(409, 'item_unavailable');
          return { productId, quantity, price: Number(product.price_paise) };
        });
        const total = priced.reduce((sum, line) => sum + line.quantity * line.price, feePaise);
        const ref = randomUUID();
        const now = Date.now();
        db.prepare(`INSERT INTO orders
          (ref,request_id,fingerprint,warehouse_id,packing_ref,shipment_ref,intent_id,total_paise,created_at,expires_at)
          VALUES (?,?,?,?,?,?,?,?,?,?)`).run(ref, input.requestId, fingerprint, input.warehouseId,
          randomUUID(), randomUUID(), randomUUID(), total, now, now + expiryMs);
        for (const line of priced) {
          db.prepare('UPDATE stock SET quantity = quantity - ? WHERE warehouse_id = ? AND product_id = ?')
            .run(line.quantity, input.warehouseId, line.productId);
          db.prepare('INSERT INTO order_lines VALUES (?,?,?,?)').run(ref, line.productId, line.quantity, line.price);
        }
        return { row: read(ref), created: true, receipt: audit() };
      });
    },
    cancel(ref: string) {
      expire();
      return transaction(db, () => {
        const row = read(ref);
        if (row.state === 'paid') throw new Fault(409, 'cannot_cancel_paid_order');
        if (row.state === 'reserved') closeReservation(ref, 'canceled');
        return view(read(ref));
      });
    },
    acceptPayment(event: z.infer<typeof paymentResult>, audit: () => string) {
      expire();
      return transaction(db, () => {
        const row = db.prepare('SELECT * FROM orders WHERE intent_id = ?').get(event.paymentIntentId) as Order | undefined;
        if (row?.status === 'delivered') return;
        if (!row || row.total_paise !== event.amount) throw new Fault(422, 'payment_intent_mismatch');
        if (row.state === 'paid' && row.payment_ref === event.paymentRef) return;
        if (row.state !== 'reserved' || row.expires_at <= Date.now()) throw new Fault(409, 'reservation_unavailable');
        db.prepare("UPDATE orders SET state = 'paid', status = 'awaiting_courier', payment_ref = ? WHERE ref = ?")
          .run(event.paymentRef, row.ref);
        return audit();
      });
    },
    markReady(ref: string) {
      if (read(ref).state !== 'paid') throw new Fault(409, 'payment_required');
      db.prepare('UPDATE orders SET ready = 1 WHERE ref = ?').run(ref);
    },
    applyStatus(event: StatusEvent, audit: () => string) {
      return transaction(db, () => {
        const row = db.prepare("SELECT status FROM orders WHERE shipment_ref = ? AND state = 'paid'").get(event.shipmentRef);
        if (!row) throw new Fault(404, 'shipment_not_found');
        const old = db.prepare('SELECT shipment_ref, status FROM receipts WHERE event_id = ?').get(event.eventId);
        if (old) {
          if (old.shipment_ref !== event.shipmentRef || old.status !== event.status) throw new Fault(409, 'event_id_conflict');
          return;
        }
        db.prepare('INSERT INTO receipts VALUES (?,?,?)').run(event.eventId, event.shipmentRef, event.status);
        if (deliveryStatuses.indexOf(event.status) > deliveryStatuses.findIndex(status => status === row.status)) {
          db.prepare('UPDATE orders SET status=?,delivery_started_at=COALESCE(delivery_started_at,?) WHERE shipment_ref=?')
            .run(event.status, Date.now(), event.shipmentRef);
          if (event.status === 'delivered') {
            db.prepare('DELETE FROM order_lines WHERE order_ref IN (SELECT ref FROM orders WHERE shipment_ref=?)').run(event.shipmentRef);
            db.prepare(`UPDATE orders SET fingerprint='',warehouse_id='',packing_ref=ref,total_paise=0,
              payment_ref=NULL,delivery_started_at=NULL,closed_at=? WHERE shipment_ref=?`).run(Date.now(), event.shipmentRef);
          }
        }
        return audit();
      });
    },
  };
}
