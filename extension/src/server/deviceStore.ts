import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export interface Device { id: string; tokenHash: string; createdAt: number; label: string }

export interface DeviceStore {
  list(): Promise<Device[]>;
  add(d: Device): Promise<void>;
  clear(): Promise<void>;
}

export class InMemoryDeviceStore implements DeviceStore {
  private devices: Device[] = [];
  async list(): Promise<Device[]> { return this.devices.map((d) => ({ ...d })); }
  async add(d: Device): Promise<void> { this.devices.push({ ...d }); }
  async clear(): Promise<void> { this.devices = []; }
}

/** 32 random bytes, base64url. */
export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

function safeEqualHex(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

/** Constant-time lookup: every stored hash is compared, no early exit. */
export function findDeviceByToken(token: string, devices: readonly Device[]): Device | null {
  const hash = hashToken(token);
  let found: Device | null = null;
  for (const d of devices) {
    if (safeEqualHex(d.tokenHash, hash)) found = d;
  }
  return found;
}
