/**
 * The little of node that the fakes and tests use (048). The app has no node types on purpose, so only what is used here is
 * declared; jest provides the real things.
 */
type NodeEncoding = "utf8" | "utf16le" | "latin1" | "base64" | "hex";

interface Buffer extends Uint8Array {
  toString(encoding?: NodeEncoding): string;
  subarray(start?: number, end?: number): Buffer;
}

declare const Buffer: {
  from(data: string, encoding?: NodeEncoding): Buffer;
  from(data: Uint8Array | ArrayBuffer): Buffer;
  concat(list: readonly Uint8Array[]): Buffer;
};

declare module "node:crypto" {
  interface Cipher {
    update(data: Uint8Array): Buffer;
    final(): Buffer;
    setAAD(data: Uint8Array): void;
    getAuthTag(): Buffer;
    setAuthTag(tag: Uint8Array): void;
  }
  export function createHash(algorithm: string): {
    update(data: string): { digest(encoding: "hex"): string };
  };
  export function createCipheriv(algorithm: string, key: Uint8Array, iv: Uint8Array): Cipher;
  export function createDecipheriv(algorithm: string, key: Uint8Array, iv: Uint8Array): Cipher;
  export function randomBytes(size: number): Buffer;
  export function randomUUID(): `${string}-${string}-${string}-${string}-${string}`;
}
