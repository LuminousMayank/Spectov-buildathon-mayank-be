import { existsSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

if (!existsSync('.env')) {
  const keys = ['WAREHOUSE_COURIER_KEY', 'COURIER_WAREHOUSE_KEY', 'PAYMENT_WAREHOUSE_KEY',
    'INTENT_KEY', 'TRACKING_KEY', 'DEMO_ROLE_KEY', 'LEARNING_KEY'];
  writeFileSync('.env', 'DEMO_MODE=1\n' + keys.map(name =>
    `${name}=${randomBytes(32).toString('base64url')}\n`).join(''), { mode: 0o600, flag: 'wx' });
  console.log('Created the standalone local demo configuration.');
}
