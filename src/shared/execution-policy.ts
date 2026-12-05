export const policyVersion = 4;
export const policyVersionHeader = 'X-Disclosure-Policy-Version';
export const receiptHeader = 'X-Disclosure-Receipt';

export const dataRules = {
  search: 'local_only', preferences: 'local_only', budget: 'local_only', coordinates: 'local_only',
  deliveryNote: 'local_only', email: 'local_only', phone: 'local_only',
  confirmedItems: 'warehouse_only', warehouseId: 'warehouse_and_courier',
  streetAddress: 'courier_only', city: 'courier_only', deliveryPin: 'courier_only',
  amount: 'warehouse_and_payment', boundedUpdate: 'optional_learning',
} as const;

export type PrivateTask =
  | { task: 'search' | 'basket' | 'recommend' | 'extract' | 'train'; ready: boolean }
  | { task: 'catalog' | 'coverage' | 'recommendation_model'; online: boolean; cached: boolean; fresh: boolean }
  | { task: 'reserve' | 'pay' | 'deliver' | 'handoff' | 'track' | 'contribute'; online: boolean; confirmed: boolean; authorized: boolean };

export function decideExecution(input: PrivateTask) {
  if ('ready' in input) return input.ready
    ? { action: 'run_locally', reason: 'local_data_available' } as const
    : { action: 'blocked', reason: 'local_data_required' } as const;
  if ('cached' in input) {
    if (input.cached && (input.fresh || !input.online)) {
      return { action: 'run_locally', reason: input.fresh ? 'cache_available' : 'stale_cache_offline' } as const;
    }
    return input.online
      ? { action: 'fetch_public_data', reason: 'public_data_refresh' } as const
      : { action: 'wait', reason: 'public_data_unavailable' } as const;
  }
  if (!input.online) return { action: 'wait', reason: 'recipient_unreachable' } as const;
  if (!input.confirmed) return { action: 'review', reason: 'confirmation_required' } as const;
  if (!input.authorized) return { action: 'blocked', reason: 'invalid_scope' } as const;
  return { action: 'submit', reason: 'authoritative_recipient_required' } as const;
}
