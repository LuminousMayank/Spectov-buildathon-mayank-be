import { checkpointRetention, openDatabase } from '../shared/runtime.ts';

export function courierDb(path: string) {
  const db = openDatabase(path, new URL('./schema.sql', import.meta.url));
  db.exec('PRAGMA secure_delete = ON');
  const columns = db.prepare("PRAGMA table_info(shipments)").all();
  for (const field of ['delivery_started_at', 'closed_at']) {
    if (!columns.some(column => column.name === field)) db.exec(`ALTER TABLE shipments ADD COLUMN ${field} INTEGER`);
  }

  db.prepare(`UPDATE shipments SET delivery_started_at=? WHERE delivery_started_at IS NULL
    AND status IN ('address_received','picked_up','out_for_delivery')`).run(Date.now());
  db.exec("INSERT OR IGNORE INTO drivers VALUES ('demo-driver', 'Demo driver');");
  db.exec("PRAGMA secure_delete = ON");
  db.exec("UPDATE shipments SET address_line = NULL, city = NULL, pin = NULL WHERE status = 'delivered' AND (address_line IS NOT NULL OR city IS NOT NULL OR pin IS NOT NULL)");
  db.prepare("UPDATE shipments SET warehouse_id='',driver_id=NULL,delivery_started_at=NULL,closed_at=? WHERE status='delivered' AND closed_at IS NULL").run(Date.now());
  db.exec('DELETE FROM outbox WHERE sent_at IS NOT NULL');
  checkpointRetention(db);
  return db;
}
