import { feePaise, products } from '../../fixtures/catalog.ts';
import { warehouses } from '../../fixtures/coverage.ts';
import { openDatabase, transaction } from '../shared/runtime.ts';
export { feePaise };

export function warehouseDb(path: string) {
  const db = openDatabase(path, new URL('./schema.sql', import.meta.url));
  db.exec('PRAGMA secure_delete = ON');
  const columns = db.prepare("PRAGMA table_info(orders)").all();
  for (const field of ['delivery_started_at', 'closed_at']) {
    if (!columns.some(column => column.name === field)) db.exec(`ALTER TABLE orders ADD COLUMN ${field} INTEGER`);
  }

  db.prepare(`UPDATE orders SET delivery_started_at=? WHERE delivery_started_at IS NULL
    AND status IN ('address_received','picked_up','out_for_delivery')`).run(Date.now());
  transaction(db, () => {
    db.exec("DELETE FROM order_lines WHERE order_ref IN (SELECT ref FROM orders WHERE status IN ('delivered','expired','canceled'))");
    db.prepare(`UPDATE orders SET fingerprint='',warehouse_id='',packing_ref=ref,total_paise=0,payment_ref=NULL,
      delivery_started_at=NULL,closed_at=? WHERE closed_at IS NULL AND status IN ('delivered','canceled','expired')`).run(Date.now());
  });
  const add = db.prepare('INSERT OR IGNORE INTO products VALUES (?,?)');
  const stock = db.prepare('INSERT OR IGNORE INTO stock VALUES (?,?,?)');
  transaction(db, () => {
    products.forEach((product, index) => {
      add.run(product.id, product.pricePaise);
      warehouses.forEach((hub, location) => stock.run(
        hub.id, product.id, (index + location * 3) % 11 === 0 ? 0 : 45 + (index * 3 + location) % 22,
      ));
    });
  });
  return db;
}
