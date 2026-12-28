import { useEffect, useState } from 'react';

type Painters = typeof import('./stage/pictures.ts');
let painters: Promise<Painters> | null = null;
/** A picture that the page paints itself. Null until it is there; the painters come only when somebody wants one. */
export function usePainted(paint: ((with_: Painters) => string) | null, key: string): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!paint) return setUrl(null);
    let current = true;
    painters ??= import('./stage/pictures.ts');
    painters.then(
      (made) => current && setUrl(paint(made)),
      // Without a connection there is no picture, and nothing else is lost. The next one is another try.
      () => (painters = null),
    );
    return () => {
      current = false;
    };
  }, [key, paint === null]);
  return url;
}
