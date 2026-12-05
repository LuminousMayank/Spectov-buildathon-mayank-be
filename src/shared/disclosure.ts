import { addressInput, credential, emptyPayload, id, orderInput, paymentInput } from './contracts.ts';
import { modelUpdate } from './learning-contract.ts';
import { decideExecution, policyVersion } from './execution-policy.ts';
import type { PrivateTask } from './execution-policy.ts';

type RemoteTask = Extract<PrivateTask, { authorized: boolean }>['task'];
const operations = {
  reserve: { destination: 'warehouse', path: '/orders', purpose: 'Reserve current stock', scope: 'none', schema: orderInput, method: 'POST' },
  cancel: { destination: 'warehouse', path: '/orders/:ref/cancel', purpose: 'Release unpaid stock', scope: 'reference', schema: emptyPayload, method: 'POST' },
  track: { destination: 'warehouse', path: '/orders/:ref', purpose: 'Read verified order progress', scope: 'reference', schema: emptyPayload, method: 'GET' },
  handoff: { destination: 'warehouse', path: '/orders/:ref/handoff', purpose: 'Request one-time delivery grant', scope: 'reference', schema: emptyPayload, method: 'POST' },
  pay: { destination: 'payment', path: '/intents/:ref/authorize', purpose: 'Authorize simulated payment', scope: 'reference', schema: paymentInput, method: 'POST' },
  deliver: { destination: 'courier', path: '/shipments/:ref/address', purpose: 'Confirm delivery destination', scope: 'reference', schema: addressInput, method: 'POST' },
  contribute: { destination: 'learning', path: '/rounds/:ref/updates', purpose: 'Share bounded model update', scope: 'reference', schema: modelUpdate, method: 'POST' },
} as const;
for (const operation of Object.values(operations)) Object.freeze(operation);
export const disclosureOperations = Object.freeze(operations);
export type DisclosureOperation = keyof typeof operations;
export type Recipient = typeof operations[DisclosureOperation]['destination'];
export type DisclosureRequest = {
  operation: DisclosureOperation; destination: Recipient; method: 'POST' | 'GET';
  policyVersion: number; path: string; body: object;
  authorization?: string; expiresAt?: number;
};
export type Scope = { ref: string; credential: string; expiresAt?: number };
export const publicEndpoints = Object.freeze({ catalog: ['warehouse', '/catalog'], coverage: ['warehouse', '/coverage'],
  recommendation_model: ['learning', '/model'], roundGrant: ['learning', '/rounds/grant'] } as const);
export function describeDisclosureOperations() {
  return Object.fromEntries(Object.entries(operations).map(([name, operation]) => [
    name, { recipient: operation.destination, purpose: operation.purpose, sends: operation.schema.keyof().options },
  ]));
}

export async function runDisclosure<T>(input: { operation: DisclosureOperation; online: boolean; confirmed: boolean;
  payload: unknown; scope?: Scope }, send: (request: DisclosureRequest) => Promise<T>) {
  if (!Object.hasOwn(operations, input.operation)) return { action: 'blocked', reason: 'unknown_operation' } as const;
  const op = operations[input.operation];
  const scope = input.scope;
  const authorized = op.scope === 'none' ? scope === undefined
    : Boolean(scope && id.safeParse(scope.ref).success && credential.safeParse(scope.credential).success
      && (scope.expiresAt === undefined || scope.expiresAt > Date.now()));
  const task: RemoteTask = input.operation === 'cancel' ? 'handoff' : input.operation;
  const decision = decideExecution({ task, online: input.online, confirmed: input.confirmed, authorized });
  if (decision.action !== 'submit') return decision;
  const parsed = op.schema.safeParse(input.payload);
  if (!parsed.success || ('paymentIntentId' in parsed.data && parsed.data.paymentIntentId !== scope?.ref)
      || ('roundId' in parsed.data && parsed.data.roundId !== scope?.ref)) {
    return { action: 'blocked', reason: 'invalid_payload' } as const;
  }
  const request: DisclosureRequest = {
    operation: input.operation, destination: op.destination, method: op.method, policyVersion,
    path: scope ? op.path.replace(':ref', scope.ref) : op.path, body: parsed.data, authorization: scope?.credential, expiresAt: scope?.expiresAt,
  };
  return { action: 'sent', result: await send(request), audit: { policyVersion, purpose: op.purpose,
    destination: op.destination, operation: input.operation, bodyFields: Object.keys(parsed.data) } } as const;
}
