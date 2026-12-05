import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Request } from 'express';
import { paymentResult, reference, shipment, statusEvent } from './contracts.ts';
import { disclosureOperations } from './disclosure.ts';
import type { DisclosureOperation } from './disclosure.ts';
import { Fault } from './runtime.ts';
import { policyVersion, policyVersionHeader } from './execution-policy.ts';

export const serviceDisclosures = {
  createShipment: { destination: 'courier', purpose: 'register_shipment', path: '/internal/shipments', schema: shipment },
  markShipmentReady: { destination: 'courier', purpose: 'coordinate_pickup', path: '/internal/ready', schema: reference },
  confirmPayment: { destination: 'warehouse', purpose: 'verify_simulated_payment', path: '/internal/payment', schema: paymentResult },
  updateStatus: { destination: 'warehouse', purpose: 'update_delivery_progress', path: '/internal/status', schema: statusEvent },
} as const;

export function acceptPolicyVersion(req: Request) {
  if (req.get(policyVersionHeader) !== String(policyVersion)) {
    throw new Fault(409, 'disclosure_policy_mismatch');
  }
}

export function disclosureReceipt(db: DatabaseSync, name: DisclosureOperation | keyof typeof serviceDisclosures) {
  const id = randomUUID();
  const operation = { ...disclosureOperations, ...serviceDisclosures }[name];
  db.prepare(`INSERT INTO disclosure_receipts
    (id, policy_version, operation, recipient, purpose, field_names, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(id, policyVersion, name, operation.destination, operation.purpose,
    JSON.stringify(operation.schema.keyof().options), Date.now());
  return id;
}

export function pruneDisclosureReceipts(db: DatabaseSync, now = Date.now()) {
  db.prepare('DELETE FROM disclosure_receipts WHERE created_at <= ?').run(now - 30 * 86_400_000);
}
