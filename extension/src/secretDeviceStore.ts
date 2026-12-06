import * as vscode from 'vscode';
import type { Device, DeviceStore } from './server/deviceStore';

const KEY = 'tabletCompanion.devices';

function isDevice(v: unknown): v is Device {
  const d = v as Device;
  return typeof d === 'object' && d !== null && typeof d.id === 'string' && typeof d.tokenHash === 'string'
    && typeof d.createdAt === 'number' && typeof d.label === 'string';
}

/** Device token hashes (never tokens) in VS Code SecretStorage, as JSON under one key. */
export class SecretDeviceStore implements DeviceStore {
  private chain: Promise<unknown> = Promise.resolve();

  constructor(private readonly secrets: vscode.SecretStorage) {}

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.chain.then(fn, fn);
    this.chain = next.catch(() => undefined);
    return next;
  }

  private async read(): Promise<Device[]> {
    const raw = await this.secrets.get(KEY);
    if (!raw) return [];
    try {
      const v: unknown = JSON.parse(raw);
      return Array.isArray(v) ? v.filter(isDevice) : [];
    } catch { return []; }
  }

  list(): Promise<Device[]> { return this.serial(() => this.read()); }

  add(d: Device): Promise<void> {
    return this.serial(async () => {
      const all = await this.read();
      all.push(d);
      await this.secrets.store(KEY, JSON.stringify(all));
    });
  }

  clear(): Promise<void> {
    return this.serial(() => Promise.resolve(this.secrets.delete(KEY)));
  }
}
