/** Up to here a sound goes out as it is. */
export const STRAIGHT = 0.68;
/** And no further than this, however much comes together. A filter after it may still add a little. */
export const CEILING = 0.88;

/**
 * What is too loud for a loudspeaker is cut off square by it, and crackles. This bends it over instead: straight up to
 * `STRAIGHT`, then ever flatter towards `CEILING`. For a WaveShaper that is fed half of the signal, so that it sees up to twice full.
 */
export function roundingCurve(points = 2049): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(points);
  const room = CEILING - STRAIGHT;
  for (let i = 0; i < points; i++) {
    const x = ((i / (points - 1)) * 2 - 1) * 2;
    const size = Math.abs(x);
    curve[i] = Math.sign(x) * (size <= STRAIGHT ? size : STRAIGHT + room * Math.tanh((size - STRAIGHT) / room));
  }
  return curve;
}
