import type { DatabaseSync } from 'node:sqlite';
import { servicePost } from '../shared/service-auth.ts';

export function merchantClient(db: DatabaseSync, origin: string, secret: string) {
  let running: Promise<void> | undefined;
  async function drain() {
    // New events can be queued while the request in the current batch is in flight.
    for (let batch = 0; batch < 4; batch++) {
      const pending = db.prepare('SELECT * FROM outbox WHERE sent_at IS NULL ORDER BY rowid LIMIT 25').all();
      if (!pending.length) return;
      for (const event of pending) {
        try {
          await servicePost(origin, '/internal/status', secret, {
            shipmentRef: event.shipment_ref, eventId: event.event_id, status: event.status,
          });
          db.prepare('DELETE FROM outbox WHERE event_id = ?').run(event.event_id);
        } catch {
          return;
        }
      }
    }
  }
  return () => running ??= drain().finally(() => { running = undefined; });
}
