import { courierApp } from './courier/app.ts';
import { courierDb } from './courier/db.ts';
import { learningApp, learningDb } from './learning/app.ts';
import { paymentApp, paymentDb } from './payment/app.ts';
import { warehouseApp } from './warehouse/app.ts';
import { warehouseDb } from './warehouse/db.ts';
import { port, required, secret, startWorker } from './shared/runtime.ts';

const name = process.argv[2];
const demo = process.env.DEMO_MODE === '1';
function service() {
  switch (name) {
    case 'warehouse':
      return warehouseApp(warehouseDb(required('DB_FILE')), {
        courierOrigin: required('COURIER_ORIGIN'), courierPublicOrigin: required('COURIER_PUBLIC_ORIGIN'),
        requestSecret: secret('WAREHOUSE_COURIER_KEY'), callbackSecret: secret('COURIER_WAREHOUSE_KEY'),
        paymentCallbackSecret: secret('PAYMENT_WAREHOUSE_KEY'), intentSecret: secret('INTENT_KEY'),
        trackingSecret: secret('TRACKING_KEY'), roleSecret: demo ? secret('DEMO_ROLE_KEY') : '', demo,
      });
    case 'courier':
      return courierApp(courierDb(required('DB_FILE')), {
        merchantOrigin: required('WAREHOUSE_ORIGIN'), requestSecret: secret('WAREHOUSE_COURIER_KEY'),
        callbackSecret: secret('COURIER_WAREHOUSE_KEY'), driverSecret: demo ? secret('DEMO_ROLE_KEY') : '', demo,
      });
    case 'payment':
      return paymentApp(paymentDb(required('DB_FILE')), {
        warehouseOrigin: required('WAREHOUSE_ORIGIN'), callbackSecret: secret('PAYMENT_WAREHOUSE_KEY'),
        intentSecret: secret('INTENT_KEY'),
      });
    case 'learning':
      return learningApp(learningDb(required('DB_FILE')), secret('LEARNING_KEY'));
    default:
      throw new Error('Expected warehouse, courier, payment or learning');
  }
}
const running = service();
const listenPort = port('PORT');
const listener = running.app.listen(listenPort, process.env.BIND_HOST ?? '127.0.0.1', () => {
  console.log(`${name} ready on port ${listenPort}`);
});
const stop = startWorker(running.flush);
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => { stop(); listener.close(() => process.exit()); });
}
