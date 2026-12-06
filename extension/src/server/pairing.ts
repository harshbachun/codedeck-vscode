import { randomInt, timingSafeEqual } from 'node:crypto';

export interface PairingOptions {
  ttlMs: number;
  maxAttempts: number;
  now?: () => number;
}

/** One current pairing code: 6 digits, single use, expiring, locked out after too many wrong tries. */
export class PairingManager {
  private code: string | null = null;
  private expiresAt = 0;
  private attempts = 0;
  private readonly now: () => number;

  constructor(private readonly opts: PairingOptions) {
    this.now = opts.now ?? Date.now;
  }

  /** Creates a new code; the previous one is replaced. */
  create(): { code: string; expiresAt: number } {
    this.code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    this.expiresAt = this.now() + this.opts.ttlMs;
    this.attempts = 0;
    return { code: this.code, expiresAt: this.expiresAt };
  }

  clear(): void {
    this.code = null;
    this.attempts = 0;
  }

  /** True (and the code is consumed) only for the correct, unexpired, unused code. */
  redeem(candidate: string): boolean {
    if (this.code === null) return false;
    if (this.now() > this.expiresAt) { this.code = null; return false; }
    const a = Buffer.from(candidate, 'utf8');
    const b = Buffer.from(this.code, 'utf8');
    if (a.length === b.length && timingSafeEqual(a, b)) {
      this.code = null;
      return true;
    }
    this.attempts += 1;
    if (this.attempts >= this.opts.maxAttempts) this.code = null;
    return false;
  }
}
