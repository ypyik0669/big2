/**
 * The Fisher–Yates shuffle of `engine/shuffle.ts` for a list of any length up to 256, such as a wall of mahjong tiles.
 * Anyone holding the same bytes can repeat it.
 */
export function shuffled<T>(list: readonly T[], nextByte: () => number): T[] {
  if (list.length > 256) throw new Error('One byte cannot choose among more than 256');
  const out = [...list];
  for (let i = out.length - 1; i >= 1; i--) {
    const n = i + 1;
    // Bytes from the uneven end of the range would favour the first places.
    const limit = 256 - (256 % n);
    let byte = nextByte();
    while (byte >= limit) byte = nextByte();
    const j = byte % n;
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}
