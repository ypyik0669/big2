import { useLayoutEffect } from 'react';

/** A tap this soon after something has come up was meant for what was there before, like the second half of a double tap. */
const TAP_TOO_SOON_MS = 400;

/** Whenever `what` changes, and when it first comes up, clicks count for nothing for a moment. */
export function useNoTapTooSoon(what?: string): void {
  useLayoutEffect(() => {
    const ignore = (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener('click', ignore, true);
    const timer = window.setTimeout(() => window.removeEventListener('click', ignore, true), TAP_TOO_SOON_MS);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('click', ignore, true);
    };
  }, [what]);
}
