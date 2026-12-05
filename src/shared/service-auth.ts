import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import { Fault } from './runtime.ts';

export const token = () => randomBytes(32).toString('base64url');
export const digest = (value: string) => createHash('sha256').update(value).digest('hex');
export const mac = (secret: string, value: string) =>
  createHmac('sha256', secret).update(value).digest('base64url');

export function equal(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function bearer(req: Request) {
  const match = /^Bearer ([A-Za-z0-9_-]{16,128})$/.exec(req.get('authorization') ?? '');
  if (!match) throw new Fault(401, 'credential_required');
  return match[1];
}

export function requireRole(req: Request, secret: string) {
  if (!equal(bearer(req), secret)) throw new Fault(403, 'forbidden');
}

function signature(secret: string, time: string, path: string, body: string) {
  return mac(secret, ['POST', path, time, body].join('\n'));
}

export function requireService(req: Request, secret: string) {
  const time = req.get('x-service-time') ?? '';
  const signed = req.get('x-service-signature') ?? '';
  const body = (req as Request & { rawBody?: string }).rawBody ?? '';
  if (!/^\d{13}$/.test(time) || Math.abs(Date.now() - Number(time)) > 60_000 ||
      !equal(signature(secret, time, req.path, body), signed)) {
    throw new Fault(401, 'invalid_service_signature');
  }
}

export class ServiceFailure extends Error {
  readonly status: number;
  constructor(status: number) { super("Service request failed"); this.status = status; }
}

export async function servicePost(origin: string, path: string, secret: string, value: unknown) {
  const time = String(Date.now());
  const body = JSON.stringify(value);
  const response = await fetch(new URL(path, origin), {
    method: 'POST',
    redirect: 'error',
    headers: {
      'content-type': 'application/json',
      'x-service-time': time,
      'x-service-signature': signature(secret, time, path, body),
    },
    body,
    signal: AbortSignal.timeout(2500),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new ServiceFailure(response.status);
  }
  if (response.status === 204) return undefined;
  return response.json();
}
