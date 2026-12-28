import { createHash, randomBytes } from 'node:crypto';

/** A fresh 32-byte seed from the operating system's CSPRNG. */
export const newSeed = (): Buffer => randomBytes(32);

/** Published before the game so the seed cannot be changed afterwards. */
export const commitOf = (seed: Buffer): string => createHash('sha256').update(seed).digest('hex');

/**
 * Expands a seed into the byte stream that drives the shuffle.
 * Block c (c = 0, 1, 2 …) is SHA-256(seed ‖ c as 4 bytes big-endian); bytes are used in order.
 */
export function keystream(seed: Buffer): () => number {
  let block: Buffer = Buffer.alloc(0);
  let offset = 0;
  let counter = 0;
  return () => {
    if (offset >= block.length) {
      const suffix = Buffer.alloc(4);
      suffix.writeUInt32BE(counter++);
      block = createHash('sha256').update(seed).update(suffix).digest();
      offset = 0;
    }
    return block[offset++]!;
  };
}
