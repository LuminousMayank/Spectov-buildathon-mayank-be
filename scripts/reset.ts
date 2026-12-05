import { existsSync, renameSync } from 'node:fs';

if (process.argv[2] !== '--stopped') {
  console.error('Stop the new services first, then run npm run demo:reset -- --stopped.');
  process.exitCode = 1;
} else if (existsSync('data')) {
  const archive = `data/archive-${Date.now()}`;
  // Move only the four known demo databases and retain the previous seed run.
  const { mkdirSync } = await import('node:fs');
  mkdirSync(archive);
  for (const service of ['warehouse', 'courier', 'payment', 'learning']) {
    if (existsSync(`data/${service}`)) renameSync(`data/${service}`, `${archive}/${service}`);
  }
  console.log('Demo data archived. Restart to seed new data.');
}
