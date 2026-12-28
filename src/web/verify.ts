import { shuffledDeck, sortCards, type Card } from '../engine/index.ts';
import { sha256 } from './sha256.ts';

function fromHex(hex: string): Uint8Array | null {
  if (hex.length % 2 !== 0 || !/^[0-9a-f]*$/i.test(hex)) return null;
  return Uint8Array.from({ length: hex.length / 2 }, (_, i) => parseInt(hex.slice(i * 2, i * 2 + 2), 16));
}
const toHex = (bytes: Uint8Array) => [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');

/** Whether a revealed seed is the one whose commitment was published before play. */
export async function verifySeed(seedHex: string, commitHex: string): Promise<boolean> {
  const seed = fromHex(seedHex);
  return seed !== null && seed.length > 0 && toHex(sha256(seed)) === commitHex.toLowerCase();
}

/**
 * Checks a finished game's deal: the revealed seed must hash to the commitment
 * published before play, and shuffling from it must give this seat the hand it
 * started with. The steps mirror the server: keystream block c is
 * SHA-256(seed ‖ c as 4 bytes big-endian); the deck is dealt card k to seat k % 4.
 */
export async function verifyDeal(
  seedHex: string,
  commitHex: string,
  seat: number,
  startingHand: readonly Card[],
): Promise<boolean> {
  if (!(await verifySeed(seedHex, commitHex))) return false;
  const seed = fromHex(seedHex)!;

  let block: Uint8Array = new Uint8Array();
  let offset = 0;
  let counter = 0;
  const deck = shuffledDeck(() => {
    if (offset >= block.length) {
      const input = new Uint8Array(seed.length + 4);
      input.set(seed);
      new DataView(input.buffer).setUint32(seed.length, counter++);
      block = sha256(input);
      offset = 0;
    }
    return block[offset++]!;
  });

  const dealt = sortCards(deck.filter((_, k) => k % 4 === seat));
  const expected = sortCards(startingHand);
  return dealt.length === expected.length && dealt.every((card, i) => card === expected[i]);
}
