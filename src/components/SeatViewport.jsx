import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Minus, Plus, Maximize2, MoveHorizontal } from 'lucide-react';

// Presentation only. One-finger scrolling is always handled by the browser.
export default function SeatViewport({ children, columns }) {
  const viewport = useRef(null);
  const mouse = useRef(null);
  const dragged = useRef(false);
  const anchorRef = useRef(null);
  const sizeRef = useRef(null);
  const [size, setSize] = useState(null);
  const fitSize = useCallback(() => Math.max(36, ((viewport.current?.clientWidth || 360) - 32 - (columns - 1) * 6) / columns), [columns]);
  const resize = useCallback((next, anchor) => {
    const el = viewport.current;
    if (!el) return;
    const minimum = fitSize();
    const bounded = next === null || next <= minimum ? null : Math.min(72, next);
    if (bounded === sizeRef.current) return;
    const canvas = el.firstElementChild;
    const rect = el.getBoundingClientRect();
    const x = anchor ? anchor.x - rect.left : el.clientWidth / 2;
    anchorRef.current = {
      x, fx: (el.scrollLeft + x) / canvas.offsetWidth,
      height: canvas.offsetHeight,
      fraction: anchor ? Math.max(0, Math.min(1, (anchor.y - rect.top) / canvas.offsetHeight)) : 1,
    };
    sizeRef.current = bounded;
    setSize(bounded);
  }, [fitSize]);

  useLayoutEffect(() => {
    const el = viewport.current;
    const anchor = anchorRef.current;
    if (!el || !anchor) return;
    el.scrollLeft = anchor.fx * el.firstElementChild.offsetWidth - anchor.x;
    window.scrollBy({ top: (el.firstElementChild.offsetHeight - anchor.height) * anchor.fraction, behavior: 'instant' });
    anchorRef.current = null;
  }, [size]);

  useEffect(() => {
    const el = viewport.current;
    let pinch = null;
    let frame = 0;
    const distance = touches => Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);
    const start = event => {
      if (event.touches.length === 1) { dragged.current = false; return; }
      if (event.touches.length !== 2) return;
      // Intercept two fingers only: a single-finger swipe must remain native.
      if (event.cancelable) event.preventDefault();
      dragged.current = true;
      pinch = { distance: Math.max(1, distance(event.touches)), size: sizeRef.current ?? fitSize() };
    };
    const move = event => {
      if (!pinch || event.touches.length !== 2) return;
      if (event.cancelable) event.preventDefault();
      const next = pinch.size * distance(event.touches) / pinch.distance;
      const anchor = { x: (event.touches[0].clientX + event.touches[1].clientX) / 2, y: (event.touches[0].clientY + event.touches[1].clientY) / 2 };
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => resize(next, anchor));
    };
    const end = event => { if (event.touches.length < 2) pinch = null; };
    el.addEventListener('touchstart', start, { passive: false });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end, { passive: true });
    el.addEventListener('touchcancel', end, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', end);
    };
  }, [fitSize, resize]);

  useLayoutEffect(() => {
    const el = viewport.current;
    if (el) el.scrollLeft = Math.max(0, (el.scrollWidth - el.clientWidth) / 2);
  }, [columns]);

  return (
    <div className="seat-explorer">
      <div className="seat-explorer-heading"><span>Tocca i posti</span><MoveHorizontal size={16} aria-hidden="true" /></div>
      <div
        className="seat-viewport"
        ref={viewport}
        role="region"
        aria-label="Mappa dei posti. Scorri lateralmente per esplorare; scorri in verticale per proseguire nella pagina."
        tabIndex={0}
        onPointerDown={event => {
          if (event.pointerType !== 'mouse' || event.button !== 0) return;
          dragged.current = false;
          mouse.current = { id: event.pointerId, x: event.clientX, left: event.currentTarget.scrollLeft };
        }}
        onPointerMove={event => {
          if (event.pointerType !== 'mouse' || mouse.current?.id !== event.pointerId) return;
          const dx = event.clientX - mouse.current.x;
          if (Math.abs(dx) < 6) return;
          dragged.current = true;
          event.currentTarget.setPointerCapture(event.pointerId);
          event.currentTarget.scrollLeft = mouse.current.left - dx;
        }}
        onPointerUp={() => { mouse.current = null; }}
        onPointerCancel={() => { mouse.current = null; }}
        onLostPointerCapture={() => { mouse.current = null; }}
        onClickCapture={event => {
          if (dragged.current && event.detail !== 0) { event.preventDefault(); event.stopPropagation(); }
        }}
      >
        <div className="seat-canvas" style={{ width: size === null ? '100%' : `max(100%, ${columns * size + (columns - 1) * 6 + 32}px)`, '--seat-min-width': (columns * 36 + (columns - 1) * 6 + 32) + 'px', '--seat-label-size': size === null ? 'clamp(6px, 1.8vw, 11px)' : `${Math.max(10, Math.min(15, size * .27))}px` }}>{children}</div>
      </div>
      <div className="seat-toolbar" aria-label="Controlli ingrandimento mappa">
        <button type="button" aria-label="Riduci mappa" disabled={size === null} onClick={() => resize((size ?? fitSize()) - 8)}><Minus size={18} /></button>
        <button type="button" className="precision-button" onClick={() => resize(null)} aria-label="Ripristina ingrandimento"><Maximize2 size={16} /><span>Ripristina</span></button>
        <button type="button" aria-label="Ingrandisci mappa" disabled={size !== null && size >= 72} onClick={() => resize((size ?? fitSize()) + 8)}><Plus size={18} /></button>
      </div>
      <p className="seat-help">Scorri la mappa · Pizzica per ingrandire</p>
    </div>
  );
}


