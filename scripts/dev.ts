import './setup.ts';
import { spawn } from 'node:child_process';
import { loadEnvFile } from 'node:process';

loadEnvFile();
const programs = [
  ['warehouse', 4191, ['WAREHOUSE_COURIER_KEY', 'COURIER_WAREHOUSE_KEY', 'PAYMENT_WAREHOUSE_KEY', 'INTENT_KEY', 'TRACKING_KEY', 'DEMO_ROLE_KEY']],
  ['courier', 4192, ['WAREHOUSE_COURIER_KEY', 'COURIER_WAREHOUSE_KEY', 'DEMO_ROLE_KEY']],
  ['payment', 4193, ['PAYMENT_WAREHOUSE_KEY', 'INTENT_KEY']],
  ['learning', 4195, ['LEARNING_KEY']],
] as const;
const services = { WAREHOUSE_ORIGIN: 'http://127.0.0.1:4191', COURIER_ORIGIN: 'http://127.0.0.1:4192',
  COURIER_PUBLIC_ORIGIN: 'http://127.0.0.1:4192' };
const children = programs.map(([name, port, keys]) => spawn(process.execPath, ['src/service.ts', name], {
  stdio: 'inherit', env: { PATH: process.env.PATH, ...services, DEMO_MODE: process.env.DEMO_MODE,
    PORT: String(port), DB_FILE: `data/${name}/records.sqlite`,
    ...Object.fromEntries(keys.map(key => [key, process.env[key]])) },
}));
let stopping = false;
function stop(code: number) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) child.kill();
}
for (const child of children) {
  child.on('exit', code => stop(code ?? 1));
  child.on('error', () => stop(1));
}
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
