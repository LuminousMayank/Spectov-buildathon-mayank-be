import { credential, id } from './contracts.ts';
import { disclosureOperations, publicEndpoints } from './disclosure.ts';
import type { DisclosureRequest, Recipient } from './disclosure.ts';
import { policyVersion, policyVersionHeader } from './execution-policy.ts';

export function approvedOrigin(value: string) {
  const url = new URL(value);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (value !== url.origin || (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback))) {
    throw new Error('Invalid disclosure recipient configuration');
  }
  return url.origin;
}

export function disclosureTransport(config: Record<Recipient, string>, fetchRequest = fetch) {
  const origins = Object.fromEntries(Object.entries(config).map(([recipient, value]) => [recipient, approvedOrigin(value)])) as Record<Recipient, string>;
  if (new Set(Object.values(origins)).size !== 4) throw new Error('Disclosure recipients must have distinct origins');
  return {
    confirmRecipient(recipient: Recipient, advertisedOrigin: string) {
      if (origins[recipient] !== advertisedOrigin) throw new Error('Unapproved disclosure recipient');
    },
    public(key: keyof typeof publicEndpoints) {
      const [recipient, target] = publicEndpoints[key];
      return fetchRequest(new URL(target, origins[recipient]), { credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(5000) });
    },
    send(request: DisclosureRequest) {
      if (!Object.hasOwn(disclosureOperations, request.operation)) throw new Error('Unapproved disclosure operation');
      const op = disclosureOperations[request.operation];
      if (request.destination !== op.destination || request.method !== op.method || request.policyVersion !== policyVersion) {
        throw new Error('Unapproved disclosure recipient or method');
      }
      const path = op.scope === 'none' ? op.path : op.path.replace(':ref', id.parse(request.path.split('/')[2]));
      if (request.path !== path) throw new Error('Unapproved disclosure path');
      if (op.scope === 'none' ? request.authorization !== undefined : !credential.safeParse(request.authorization).success) {
        throw new Error('Invalid disclosure credential');
      }
      const body = op.schema.parse(request.body);
      return fetchRequest(new URL(path, origins[op.destination]), {
        method: op.method, credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(8500),
        headers: {
          [policyVersionHeader]: String(request.policyVersion),
          ...(request.authorization ? { Authorization: `Bearer ${request.authorization}` } : {}),
          ...(request.operation === 'pay' && request.expiresAt ? { 'X-Payment-Expires': String(request.expiresAt) } : {}),
          ...(op.method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(op.method === 'POST' ? { body: JSON.stringify(body) } : {}),
      });
    },
  };
}
