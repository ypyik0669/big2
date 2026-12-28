import { useEffect, useRef, useState, type RefObject } from 'react';
import { mayPutUpAfresh } from '../stage/afresh.ts';
import type { Overlay } from '../stage/overlay.ts';

/**
 * Slams and celebrations over a page that is flat, for Big 2. The 3D library comes only if somebody at the table has
 * something to show with it; until it is there, or without a connection, the page simply does without.
 */
export function useEffectLayer(wanted: boolean, onReady?: (overlay: Overlay) => void): { holder: RefObject<HTMLDivElement | null>; overlay: RefObject<Overlay | null> } {
  const holder = useRef<HTMLDivElement>(null);
  const overlay = useRef<Overlay | null>(null);
  const ready = useRef(onReady);
  ready.current = onReady;
  const [afresh, setAfresh] = useState(0);
  useEffect(() => {
    if (!wanted) return;
    let current = true;
    const canvas = document.createElement('canvas');
    void import('../stage/overlay.ts').then(
      ({ Overlay }) => {
        if (!current || !holder.current) return;
        holder.current.append(canvas);
        overlay.current = new Overlay(canvas);
        // The phone has taken its picture away for good: another one, so that the next slam can be seen.
        overlay.current.onGone = () => mayPutUpAfresh() && setAfresh((n) => n + 1);
        ready.current?.(overlay.current);
      },
      () => {},
    );
    return () => {
      current = false;
      overlay.current?.dispose();
      overlay.current = null;
      canvas.remove();
    };
  }, [wanted, afresh]);
  return { holder, overlay };
}
