import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { id, paymentBinding, paymentGrant, paymentInput } from '../shared/contracts.ts';
import { acceptPolicyVersion, disclosureReceipt, pruneDisclosureReceipts } from '../shared/disclosure-enforcement.ts';
import { receiptHeader } from '../shared/execution-policy.ts';
import { appBase, checkpointRetention, errors, Fault, openDatabase, transaction } from '../shared/runtime.ts';
import { bearer, equal, mac, ServiceFailure, servicePost } from '../shared/service-auth.ts';

type Payment = { intent_id: string; payment_ref: string; amount: number; currency: 'INR'; expires_at: number;
  state: 'pending' | 'verified' | 'rejected'; receipt: string };
export function paymentDb(path: string) {
  const db = openDatabase(path, new URL('./schema.sql', import.meta.url));
  db.exec('PRAGMA secure_delete = ON');
  return db;
}

export function paymentApp(db: DatabaseSync, config: { warehouseOrigin: string; callbackSecret: string; intentSecret: string }) {
  const app = appBase();
  const select = (ref: string) => db.prepare('SELECT * FROM payments WHERE intent_id = ?').get(ref) as Payment | undefined;
  const inflight = new Map<string, Promise<void>>();
  function verify(row: Payment) {
    const existing = inflight.get(row.intent_id);
    if (existing) return existing;
    const work = (async () => {
      try {
        await servicePost(config.warehouseOrigin, '/internal/payment', config.callbackSecret, {
          paymentIntentId: row.intent_id, amount: row.amount, currency: row.currency, paymentRef: row.payment_ref,
        });
        db.prepare("UPDATE payments SET state = 'verified' WHERE intent_id = ? AND state = 'pending'").run(row.intent_id);
      } catch (error) {
        if (error instanceof ServiceFailure && [409, 422].includes(error.status)) {
          db.prepare("UPDATE payments SET state = 'rejected' WHERE intent_id = ? AND state = 'pending'").run(row.intent_id);
        }
      }
    })().finally(() => inflight.delete(row.intent_id));
    inflight.set(row.intent_id, work);
    return work;
  }

  app.post('/intents/:ref/authorize', async (req, res) => {
    acceptPolicyVersion(req);
    const ref = id.parse(req.params.ref);
    const input = paymentInput.parse(req.body);
    const grant = paymentGrant.parse({ ...input, expiresAt: Number(req.get('x-payment-expires')) });
    if (ref !== input.paymentIntentId || !equal(bearer(req), mac(config.intentSecret, paymentBinding(grant)))) {
      throw new Fault(403, 'invalid_payment_intent');
    }
    const row = transaction(db, () => {
      const previous = select(ref);
      if (previous) return previous;
      if (grant.expiresAt <= Date.now()) throw new Fault(409, 'payment_intent_expired');
      const receipt = disclosureReceipt(db, 'pay');
      db.prepare('INSERT INTO payments VALUES (?,?,?,?,?,?,?,?)')
        .run(ref, randomUUID(), input.amount, input.currency, grant.expiresAt, 'pending', receipt, Date.now());
      return select(ref)!;
    });
    if (row.state === 'pending') await verify(row);
    const latest = select(ref)!;
    if (latest.state === 'pending') throw new Fault(503, 'payment_verification_pending');
    if (latest.state === 'rejected') throw new Fault(409, 'reservation_unavailable');
    res.set(receiptHeader, latest.receipt).json({ paymentRef: latest.payment_ref,
      amount: latest.amount, currency: latest.currency, status: 'verified', simulated: true });
  });
  app.use(errors);
  return { app, async flush() {
    pruneDisclosureReceipts(db);
    const rows = db.prepare("SELECT * FROM payments WHERE state = 'pending' ORDER BY created_at LIMIT 10").all() as Payment[];
    for (const row of rows) await verify(row);
    const settled = db.prepare("SELECT * FROM payments WHERE state != 'pending'").all() as Payment[];
    for (const row of settled) {
      try {
        const result = await servicePost(config.warehouseOrigin, '/internal/payment-retention', config.callbackSecret,
          { paymentIntentId: row.intent_id }) as { purge?: boolean };
        if (result.purge) transaction(db, () => {
          db.prepare('DELETE FROM disclosure_receipts WHERE id=?').run(row.receipt);
          db.prepare('DELETE FROM payments WHERE intent_id=?').run(row.intent_id);
        });
      } catch { break; }
    }
    checkpointRetention(db);
  } };
}
