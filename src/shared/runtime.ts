import express from 'express';
import type { ErrorRequestHandler, Request } from 'express';
import { ZodError } from 'zod';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';

export class Fault extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export function appBase(allowedOrigins = (process.env.FRONTEND_ORIGINS ?? "http://127.0.0.1:5195,http://localhost:5195").split(",")) {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    });
    const origin = req.get('origin');
    res.vary('Origin');
    if (origin && !allowedOrigins.includes(origin)) {
      res.status(403).json({ error: 'origin_forbidden' });
      return;
    }
    if (origin) res.set({
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Disclosure-Policy-Version, X-Payment-Expires',
      'Access-Control-Expose-Headers': 'X-Disclosure-Receipt',
    });
    if (req.method === 'OPTIONS') { res.sendStatus(204); return; }
    next();
  });
  app.use(express.json({
    limit: '16kb',
    verify(req, _res, buffer) {
      (req as Request & { rawBody?: string }).rawBody = buffer.toString('utf8');
    },
  }));
  app.get('/health', (_req, res) => { res.json({ ok: true }); });
  return app;
}

export const errors: ErrorRequestHandler = (err: unknown, _req, res, _next) => {
  if (err instanceof Fault) {
    res.status(err.status).json({ error: err.code });
  } else if (err instanceof ZodError) {
    res.status(400).json({ error: 'invalid_request' });
  } else if (typeof err === 'object' && err !== null && 'type' in err &&
             (err.type === 'entity.parse.failed' || err.type === 'entity.too.large')) {
    const tooLarge = err.type === 'entity.too.large';
    res.status(tooLarge ? 413 : 400).json({ error: tooLarge ? 'body_too_large' : 'invalid_json' });
  } else {
    console.error('Unexpected request failure');
    res.status(500).json({ error: 'internal_error' });
  }
};

export function openDatabase(path: string, schema: URL) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  db.exec(readFileSync(schema, 'utf8'));
  db.exec(`CREATE TABLE IF NOT EXISTS disclosure_receipts (
    id TEXT PRIMARY KEY, policy_version INTEGER NOT NULL, operation TEXT NOT NULL,
    recipient TEXT NOT NULL, purpose TEXT NOT NULL, field_names TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );`);
  return db;
}

export function checkpointRetention(db: DatabaseSync) {
  // secure_delete clears the updated pages. Truncation removes superseded WAL frames.
  const result = db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get() as { busy: number };
  return result.busy === 0;
}

export function transaction<T>(db: DatabaseSync, change: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = change();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing configuration: ${name}`);
  return value;
}

export function secret(name: string) {
  const value = required(name);
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(value)) throw new Error(`Invalid credential: ${name}`);
  return value;
}

export function port(name: string) {
  const value = Number(required(name));
  if (!Number.isInteger(value) || value < 1 || value > 65535) throw new Error(`Invalid port: ${name}`);
  return value;
}

export function startWorker(work: () => Promise<void>) {
  const interval = setInterval(() => {
    void work().catch(() => console.error('Background work failed'));
  }, 1500);
  interval.unref();
  return () => clearInterval(interval);
}
