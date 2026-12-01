import { utf8ToBytes } from "@noble/hashes/utils.js";

/**
 * Minimal CBOR (RFC 8949): what a WebAuthn `none` attestation and a COSE key need, plus a decoder
 * for tests. Supports unsigned/negative integers, byte strings, text strings, arrays, maps
 * (insertion order is preserved on encode), booleans and null. No floats, tags or indefinite lengths.
 */
export type CborValue =
  | number
  | string
  | boolean
  | null
  | Uint8Array
  | CborValue[]
  | Map<CborValue, CborValue>;

/** Strict UTF-8 decode without `TextDecoder` (not in every RN runtime / the ES lib). */
function utf8Decode(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; ) {
    const b = bytes[i++] as number;
    let cp: number;
    let extra: number;
    if (b < 0x80) {
      cp = b;
      extra = 0;
    } else if (b >= 0xc2 && b < 0xe0) {
      cp = b & 0x1f;
      extra = 1;
    } else if (b >= 0xe0 && b < 0xf0) {
      cp = b & 0x0f;
      extra = 2;
    } else if (b >= 0xf0 && b < 0xf5) {
      cp = b & 0x07;
      extra = 3;
    } else {
      throw new Error("cbor: invalid utf-8");
    }
    for (let k = 0; k < extra; k++) {
      const c = bytes[i++];
      if (c === undefined || (c & 0xc0) !== 0x80) throw new Error("cbor: invalid utf-8");
      cp = (cp << 6) | (c & 0x3f);
    }
    out += String.fromCodePoint(cp);
  }
  return out;
}

function head(major: number, n: number): Uint8Array {
  if (!Number.isSafeInteger(n) || n < 0) throw new Error("cbor: length or integer out of range");
  const m = major << 5;
  if (n < 24) return Uint8Array.of(m | n);
  if (n < 0x100) return Uint8Array.of(m | 24, n);
  if (n < 0x10000) return Uint8Array.of(m | 25, n >> 8, n & 0xff);
  if (n < 0x100000000) {
    return Uint8Array.of(m | 26, (n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff);
  }
  const hi = Math.floor(n / 0x100000000);
  const lo = n >>> 0;
  return Uint8Array.of(
    m | 27,
    (hi >>> 24) & 0xff,
    (hi >>> 16) & 0xff,
    (hi >>> 8) & 0xff,
    hi & 0xff,
    (lo >>> 24) & 0xff,
    (lo >>> 16) & 0xff,
    (lo >>> 8) & 0xff,
    lo & 0xff,
  );
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export function cborEncode(v: CborValue): Uint8Array {
  if (v === null) return Uint8Array.of(0xf6);
  if (v === true) return Uint8Array.of(0xf5);
  if (v === false) return Uint8Array.of(0xf4);
  if (v instanceof Uint8Array) return concat([head(2, v.length), v]);
  if (typeof v === "string") {
    const s = utf8ToBytes(v);
    return concat([head(3, s.length), s]);
  }
  if (typeof v === "number") {
    if (!Number.isInteger(v)) throw new Error("cbor: only integers are supported");
    return v >= 0 ? head(0, v) : head(1, -1 - v);
  }
  if (Array.isArray(v)) return concat([head(4, v.length), ...v.map(cborEncode)]);
  if (v instanceof Map) {
    const parts = [head(5, v.size)];
    for (const [k, val] of v) parts.push(cborEncode(k), cborEncode(val));
    return concat(parts);
  }
  throw new Error("cbor: unsupported value");
}

/** Decode one item; throws on trailing bytes or anything outside the supported subset. */
export function cborDecode(bytes: Uint8Array): CborValue {
  let at = 0;
  const take = (n: number): Uint8Array => {
    if (at + n > bytes.length) throw new Error("cbor: truncated");
    const out = bytes.subarray(at, at + n);
    at += n;
    return out;
  };
  const arg = (info: number): number => {
    if (info < 24) return info;
    const width = info === 24 ? 1 : info === 25 ? 2 : info === 26 ? 4 : info === 27 ? 8 : 0;
    if (width === 0) throw new Error("cbor: unsupported length encoding");
    let n = 0;
    for (const b of take(width)) n = n * 256 + b;
    if (!Number.isSafeInteger(n)) throw new Error("cbor: integer too large");
    return n;
  };
  const item = (): CborValue => {
    const first = take(1)[0] as number;
    const major = first >> 5;
    const info = first & 31;
    switch (major) {
      case 0:
        return arg(info);
      case 1:
        return -1 - arg(info);
      case 2:
        return Uint8Array.from(take(arg(info)));
      case 3:
        return utf8Decode(take(arg(info)));
      case 4: {
        const n = arg(info);
        const out: CborValue[] = [];
        for (let i = 0; i < n; i++) out.push(item());
        return out;
      }
      case 5: {
        const n = arg(info);
        const out = new Map<CborValue, CborValue>();
        for (let i = 0; i < n; i++) {
          const k = item();
          out.set(k, item());
        }
        return out;
      }
      case 7:
        if (info === 20) return false;
        if (info === 21) return true;
        if (info === 22) return null;
        throw new Error("cbor: unsupported simple value");
      default:
        throw new Error("cbor: unsupported major type");
    }
  };
  const v = item();
  if (at !== bytes.length) throw new Error("cbor: trailing bytes");
  return v;
}
