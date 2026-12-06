import { describe, expect, it } from 'vitest';
import * as QRCode from 'qrcode';
import jsQR from 'jsqr';
import { pairingLink } from '../../extension/src/pairLink';

describe('pairing QR link', () => {
  it('puts LAN addresses first and 127.0.0.1 (adb reverse) last', () => {
    const link = pairingLink(['http://127.0.0.1:47615/', 'http://192.168.137.1:47615/', 'http://192.168.100.243:47615/'], 47615, '123456');
    expect(link).toBe('http://192.168.137.1:47615/#pair=123456&hosts=192.168.100.243:47615,127.0.0.1:47615');
  });
  it('falls back to 127.0.0.1 alone when the server is loopback only', () => {
    expect(pairingLink(['http://127.0.0.1:47615/'], 47615, '654321')).toBe('http://127.0.0.1:47615/#pair=654321');
  });
  it('round-trips through a real QR code and the tablet decoder (jsQR)', () => {
    const link = pairingLink(['http://192.168.137.1:47615/', 'http://127.0.0.1:47615/'], 47615, '482913');
    const qr = QRCode.create(link, { errorCorrectionLevel: 'M' });
    const n = qr.modules.size;
    const scale = 6;
    const margin = 4;
    const size = (n + margin * 2) * scale;
    const rgba = new Uint8ClampedArray(size * size * 4).fill(255);
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        if (!qr.modules.get(y, x)) continue;
        for (let dy = 0; dy < scale; dy++) {
          for (let dx = 0; dx < scale; dx++) {
            const i = (((y + margin) * scale + dy) * size + (x + margin) * scale + dx) * 4;
            rgba[i] = rgba[i + 1] = rgba[i + 2] = 0;
          }
        }
      }
    }
    expect(jsQR(rgba, size, size)?.data).toBe(link);
  });
});
