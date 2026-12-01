import { hmac } from "@noble/hashes/hmac.js";
import { sha1 } from "@noble/hashes/legacy.js";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** RFC 4648 base32 → bytes. Ignores case, spaces, dashes and `=` padding; throws on other characters. */
export function base32Decode(input: string): Uint8Array {
  const clean = input.replace(/[\s=-]+/g, "").toUpperCase();
  const out: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const ch of clean) {
    const v = ALPHABET.indexOf(ch);
    if (v < 0) throw new Error("totp: invalid base32 character");
    buffer = (buffer << 5) | v;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >>> bits) & 0xff);
      buffer &= (1 << bits) - 1;
    }
  }
  return Uint8Array.from(out);
}

/** RFC 6238 TOTP: HMAC-SHA1, 30-second step, 6 digits (what gotrue and every authenticator app use). */
export function totpCode(secretBase32: string, atMs: number = Date.now()): string {
  const key = base32Decode(secretBase32);
  const counter = Math.floor(atMs / 30000);
  const msg = new Uint8Array(8);
  const view = new DataView(msg.buffer);
  view.setUint32(0, Math.floor(counter / 0x100000000));
  view.setUint32(4, counter >>> 0);
  const h = hmac(sha1, key, msg);
  const offset = (h[19] as number) & 15;
  const code = new DataView(h.buffer, h.byteOffset, h.byteLength).getUint32(offset) & 0x7fffffff;
  return String(code % 1_000_000).padStart(6, "0");
}
