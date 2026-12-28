/** The part of node:crypto and of Buffer that the server's code uses, for a browser. */

class Bytes extends Uint8Array<ArrayBuffer> {
  constructor(size: number) {
    super(new ArrayBuffer(size));
  }
  static alloc(size: number): Bytes {
    return new Bytes(size);
  }
  writeUInt32BE(value: number) {
    new DataView(this.buffer, this.byteOffset).setUint32(0, value);
  }
  override toString(form?: string): string {
    if (form === 'hex') return Array.from(this, (byte) => byte.toString(16).padStart(2, '0')).join('');
    if (form === 'base64url') return btoa(String.fromCharCode(...this)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return new TextDecoder().decode(this);
  }
}
Object.assign(globalThis, { Buffer: Bytes });

export const randomBytes = (size: number): Bytes => crypto.getRandomValues(new Bytes(size));
export const randomUUID = (): string => {
  const hex = randomBytes(16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20)}`;
};
/** Every number equally likely: whatever would tip the balance is drawn again. */
export function randomInt(below: number): number {
  const limit = 2 ** 32 - (2 ** 32 % below);
  for (;;) {
    const [drawn] = crypto.getRandomValues(new Uint32Array(1));
    if (drawn! < limit) return drawn! % below;
  }
}

const primes = Array.from({ length: 312 }, (_, n) => n).filter((n) => n > 1 && !Array.from({ length: n }, (_, d) => d).some((d) => d > 1 && n % d === 0));
const fraction = (value: number) => ((value - Math.floor(value)) * 2 ** 32) | 0;
const ROOTS = primes.slice(0, 64).map((p) => fraction(Math.cbrt(p)));
const START = primes.slice(0, 8).map((p) => fraction(Math.sqrt(p)));
/** SHA-256, at once: the browser's own only answers later, and the shuffle cannot wait. */
export function sha256(data: Uint8Array): Bytes {
  const padded = new Uint8Array((((data.length + 8) >> 6) + 1) * 64);
  padded.set(data);
  padded[data.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor((data.length * 8) / 2 ** 32));
  view.setUint32(padded.length - 4, (data.length * 8) >>> 0);
  const hash = [...START];
  const words = new Int32Array(64);
  const turn = (value: number, by: number) => (value >>> by) | (value << (32 - by));
  for (let at = 0; at < padded.length; at += 64) {
    for (let i = 0; i < 64; i++) {
      if (i < 16) words[i] = view.getInt32(at + i * 4);
      else {
        const [a, b] = [words[i - 15]!, words[i - 2]!];
        words[i] = words[i - 16]! + (turn(a, 7) ^ turn(a, 18) ^ (a >>> 3)) + words[i - 7]! + (turn(b, 17) ^ turn(b, 19) ^ (b >>> 10));
      }
    }
    let [a, b, c, d, e, f, g, h] = hash as [number, number, number, number, number, number, number, number];
    for (let i = 0; i < 64; i++) {
      const one = (h + (turn(e, 6) ^ turn(e, 11) ^ turn(e, 25)) + ((e & f) ^ (~e & g)) + ROOTS[i]! + words[i]!) | 0;
      const two = ((turn(a, 2) ^ turn(a, 13) ^ turn(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      [h, g, f, e, d, c, b, a] = [g, f, e, (d + one) | 0, c, b, a, (one + two) | 0];
    }
    [a, b, c, d, e, f, g, h].forEach((value, i) => (hash[i] = (hash[i]! + value) | 0));
  }
  const out = new Bytes(32);
  const write = new DataView(out.buffer);
  hash.forEach((value, i) => write.setInt32(i * 4, value));
  return out;
}
export function createHash(_name: 'sha256') {
  let all = new Uint8Array(0);
  const hash = {
    update(part: Uint8Array | string) {
      const more = typeof part === 'string' ? new TextEncoder().encode(part) : part;
      const next = new Uint8Array(all.length + more.length);
      next.set(all);
      next.set(more, all.length);
      all = next;
      return hash;
    },
    digest(form?: 'hex') {
      const made = sha256(all);
      return form ? made.toString(form) : made;
    },
  };
  return hash;
}
