import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
const queries = {
  warehouse: "SELECT o.warehouse_id, o.packing_ref, o.state, o.ready, l.product_id, l.quantity FROM orders o JOIN order_lines l ON l.order_ref=o.ref ORDER BY o.created_at DESC LIMIT 12",
  courier: 'SELECT warehouse_id, ref AS shipment_ref, address_line, city, pin, status FROM shipments ORDER BY rowid DESC LIMIT 5',
  payment: 'SELECT payment_ref, amount, currency, state FROM payments ORDER BY created_at DESC LIMIT 5',
  learning: 'SELECT version, round_id, last_count, (SELECT count(*) FROM contributions) AS waiting FROM learning_state',
} as const;
const mode = process.argv[2];
for (const name of Object.keys(queries) as (keyof typeof queries)[]) {
  const path = mode === name && process.env.DB_FILE ? process.env.DB_FILE : `data/${name}/records.sqlite`;
  if ((mode && name !== mode) || !existsSync(path)) continue;
  console.log(name);
  const db = new DatabaseSync(path, { readOnly: true });
  console.table(db.prepare(queries[name]).all());
  db.close();
}
