import { z } from 'zod';

export const pin = z.string().regex(/^[1-9][0-9]{5}$/);
export const id = z.uuid();
export const credential = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const warehouseId = z.enum(['WH-01', 'WH-02', 'WH-03']);
export const shipment = z.strictObject({ shipmentRef: id, warehouseId });
export const reference = z.strictObject({ shipmentRef: id });
export const deliveryStatuses = ['address_received', 'picked_up', 'out_for_delivery', 'delivered'] as const;
export const statusEvent = z.strictObject({ shipmentRef: id, eventId: id, status: z.enum(deliveryStatuses) });
export type StatusEvent = z.infer<typeof statusEvent>;

const embeddedContact = /[@\r\n]|(?:\d[ .()+-]*){10}/;
const street = z.string().trim().min(5).max(180).refine(value => !embeddedContact.test(value));
const city = z.string().trim().min(2).max(70).regex(/^[\p{L}\p{M} .'-]+$/u);
export const addressInput = z.strictObject({ addressLine: street, city, pin });
export const productId = z.string().regex(/^[a-z0-9-]{1,40}$/);
export const orderInput = z.strictObject({
  items: z.array(z.strictObject({ productId, quantity: z.number().int().min(1).max(20) })).min(1).max(10),
  warehouseId,
  requestId: id,
});
const money = z.number().int().min(1).max(20_000_000);
export const paymentInput = z.strictObject({ paymentIntentId: id, amount: money, currency: z.literal('INR') });
export const paymentResult = paymentInput.extend({ paymentRef: id });
export const paymentGrant = paymentInput.extend({ expiresAt: z.number().int() });
export function paymentBinding(grant: z.infer<typeof paymentGrant>) {
  return JSON.stringify(['payment', 'authorize', grant.paymentIntentId, grant.amount, grant.currency, grant.expiresAt]);
}
export const emptyPayload = z.strictObject({});
