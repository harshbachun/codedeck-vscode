import type { RunOutput } from './pythonRunner';

/**
 * Coalesces run output into fewer, larger messages. Python runs unbuffered (-u), so a print loop
 * produces one tiny chunk per line; sending each as its own WebSocket message floods the tablet.
 * Order is kept: a change of run or stream flushes first, and callers flush before run.started /
 * run.exited. Text is only ever appended, never split, so multi-byte characters stay whole.
 */
export interface OutputBatcher {
  push(o: RunOutput): void;
  flush(): void;
  dispose(): void;
}

export function createOutputBatcher(send: (o: RunOutput) => void, delayMs = 16, maxChars = 16_384): OutputBatcher {
  let pending: RunOutput | null = null;
  let timer: NodeJS.Timeout | null = null;

  const flush = (): void => {
    if (timer) { clearTimeout(timer); timer = null; }
    if (!pending) return;
    const out = pending;
    pending = null;
    send(out);
  };

  return {
    push(o) {
      if (o.data.length === 0) return;
      if (pending && (pending.runId !== o.runId || pending.stream !== o.stream)) flush();
      if (pending) pending = { runId: pending.runId, stream: pending.stream, data: pending.data + o.data };
      else pending = { runId: o.runId, stream: o.stream, data: o.data };
      if (pending.data.length >= maxChars) flush();
      else if (!timer) timer = setTimeout(flush, delayMs);
    },
    flush,
    dispose() {
      flush();
    },
  };
}
