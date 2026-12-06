// The canvas: the real dashboard in a same-origin iframe at 1280x800, scaled to fit, with the overlay above it.
import { useEffect, useMemo, useRef, useState } from 'react';
import { VARIANT_GROUP_BY_ID } from '../../../shared/src/design';
import { Handles } from './Handles';
import { paintOverlay, resetOverlaySignature } from './overlay';
import { Picker } from './Picker';
import { handleFrameMessage, scheduleApply, sendHello, setFrameWindow, setProtoIndex, subscribe, useStudio } from './store';

export const FRAME_W = 1280;
export const FRAME_H = 800;

export function frameUrl(): string {
  const code = new URLSearchParams(location.hash.slice(1)).get('pair');
  return code ? `/#pair=${encodeURIComponent(code)}` : '/';
}

export function Canvas() {
  const scroll = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const boxes = useRef<HTMLDivElement>(null);
  const [avail, setAvail] = useState({ w: 900, h: 600 });
  const zoom = useStudio((s) => s.zoom);
  const proto = useStudio((s) => s.proto);
  const notice = useStudio((s) => s.notice);
  // Simulator only: ask for a fresh one-time pairing code, so the app pairs itself even after a
  // simulator restart (paired devices live in memory) or when the URL has no or an expired code.
  const [src, setSrc] = useState<string | undefined>(undefined);
  useEffect(() => {
    let live = true;
    fetch('/__studio/api/pair-code', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { code?: unknown } | null) => {
        const code = j && typeof j.code === 'string' && /^\d{6}$/.test(j.code) ? j.code : null;
        if (live) setSrc(code ? `/#pair=${code}` : frameUrl());
      })
      .catch(() => { if (live) setSrc(frameUrl()); });
    return () => { live = false; };
  }, []);

  const scale = zoom === 'fit' ? Math.max(0.2, Math.min(1.5, (avail.w - 32) / FRAME_W, (avail.h - 32) / FRAME_H)) : zoom;
  const scaleRef = useRef(scale);
  scaleRef.current = scale;

  useEffect(() => {
    const el = scroll.current; if (!el) return;
    const ro = new ResizeObserver(() => setAvail({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setAvail({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  // Bridge: accept only same-origin messages from our own iframe.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== location.origin || e.source !== frame.current?.contentWindow) return;
      handleFrameMessage(e.data);
    };
    window.addEventListener('message', onMessage);
    setFrameWindow(frame.current?.contentWindow ?? null);
    return () => { window.removeEventListener('message', onMessage); setFrameWindow(null); };
  }, []);

  // Overlay: one rAF per burst of changes.
  useEffect(() => {
    let raf = 0;
    const paint = () => { raf = 0; if (boxes.current) paintOverlay(boxes.current, scaleRef.current); };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(paint); };
    resetOverlaySignature();
    schedule();
    const unsub = subscribe(schedule);
    return () => { unsub(); cancelAnimationFrame(raf); };
  }, [scale]);

  const group = proto ? VARIANT_GROUP_BY_ID.get(proto.group) : undefined;
  return (
    <div className="canvas">
      <div className="canvas-scroll" ref={scroll}>
        <div className="stage" ref={stage} style={{ width: FRAME_W * scale, height: FRAME_H * scale }}>
          <iframe ref={frame} className="appframe" title="Dashboard" src={src} width={FRAME_W} height={FRAME_H}
            style={{ transform: `scale(${scale})` }}
            onLoad={() => { setFrameWindow(frame.current?.contentWindow ?? null); sendHello(); scheduleApply(); }} />
          <div className="overlay" aria-hidden="true">
            <div className="ov-boxes" ref={boxes} />
            <Handles stage={stage} scale={scale} />
          </div>
        </div>
      </div>
      {group && proto ? <Picker names={group.variants.map((v) => v.name)} current={proto.index} onSelect={setProtoIndex} /> : null}
      {notice ? <div className="toast" role="status" key={notice.id}>{notice.text}</div> : null}
    </div>
  );
}
