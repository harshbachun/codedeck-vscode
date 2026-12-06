import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOutputBatcher } from '../../extension/src/runner/outputBatcher';
import type { RunOutput } from '../../extension/src/runner/pythonRunner';

describe('output batcher', () => {
  let sent: RunOutput[];
  beforeEach(() => { vi.useFakeTimers(); sent = []; });
  afterEach(() => { vi.useRealTimers(); });

  it('coalesces many small chunks of one stream into one message after the delay', () => {
    const b = createOutputBatcher((o) => sent.push(o), 16);
    for (let i = 0; i < 1000; i++) b.push({ runId: 'r1', stream: 'stdout', data: `${i}\n` });
    expect(sent).toHaveLength(0);
    vi.advanceTimersByTime(16);
    expect(sent).toHaveLength(1);
    let want = '';
    for (let i = 0; i < 1000; i++) want += `${i}\n`;
    expect(sent[0]).toEqual({ runId: 'r1', stream: 'stdout', data: want });
  });

  it('keeps stdout/stderr order: a stream change flushes first', () => {
    const b = createOutputBatcher((o) => sent.push(o), 16);
    b.push({ runId: 'r1', stream: 'stdout', data: 'a' });
    b.push({ runId: 'r1', stream: 'stdout', data: 'b' });
    b.push({ runId: 'r1', stream: 'stderr', data: 'E' });
    b.push({ runId: 'r1', stream: 'stdout', data: 'c' });
    b.flush();
    expect(sent.map((o) => `${o.stream}:${o.data}`)).toEqual(['stdout:ab', 'stderr:E', 'stdout:c']);
  });

  it('never merges output of different runs', () => {
    const b = createOutputBatcher((o) => sent.push(o), 16);
    b.push({ runId: 'r1', stream: 'stdout', data: 'old' });
    b.push({ runId: 'r2', stream: 'stdout', data: 'new' });
    b.flush();
    expect(sent.map((o) => `${o.runId}:${o.data}`)).toEqual(['r1:old', 'r2:new']);
  });

  it('flushes early when the batch reaches maxChars, so messages stay small', () => {
    const b = createOutputBatcher((o) => sent.push(o), 16, 100);
    for (let i = 0; i < 30; i++) b.push({ runId: 'r1', stream: 'stdout', data: '0123456789' });
    expect(sent.length).toBe(3);
    for (const o of sent) expect(o.data.length).toBe(100);
    vi.advanceTimersByTime(16);
    expect(sent.map((o) => o.data).join('')).toBe('0123456789'.repeat(30));
  });

  it('flush with nothing pending sends nothing; empty chunks are ignored; dispose flushes', () => {
    const b = createOutputBatcher((o) => sent.push(o), 16);
    b.flush();
    b.push({ runId: 'r1', stream: 'stdout', data: '' });
    vi.advanceTimersByTime(50);
    expect(sent).toHaveLength(0);
    b.push({ runId: 'r1', stream: 'stdout', data: 'x' });
    b.dispose();
    expect(sent).toEqual([{ runId: 'r1', stream: 'stdout', data: 'x' }]);
    vi.advanceTimersByTime(50);
    expect(sent).toHaveLength(1);
  });

  it('keeps multi-byte text whole (only appends)', () => {
    const b = createOutputBatcher((o) => sent.push(o), 16, 3);
    b.push({ runId: 'r1', stream: 'stdout', data: 'é' });
    b.push({ runId: 'r1', stream: 'stdout', data: '😀' });
    b.flush();
    expect(sent.map((o) => o.data).join('')).toBe('é😀');
    for (const o of sent) expect(o.data).not.toMatch(/^[\udc00-\udfff]|[\ud800-\udbff]$/);
  });
});
