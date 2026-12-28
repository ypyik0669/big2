/**
 * True where the player has asked their phone for less motion. What tells them something still shows, and stays its
 * time; it just does not move about.
 */
export const calm = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** How a line says no where it must not shake its head: it blinks once. */
export const BLINK: Keyframe[] = [{ opacity: 0.3 }, { opacity: 1 }];
