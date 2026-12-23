/**
 * `expo-crypto`: `randomUUID` and the AES-GCM calls (048), done for real with node's crypto, so a test can prove that what is
 * saved is encrypted and that a changed byte or another key does not decrypt.
 */
import { createCipheriv, createDecipheriv, randomUUID as nodeUuid, randomBytes } from "node:crypto";

export const randomUUID = (): string => nodeUuid();
export const getRandomBytes = (n: number): Uint8Array => new Uint8Array(randomBytes(n));
export const getRandomBytesAsync = async (n: number): Promise<Uint8Array> => getRandomBytes(n);

type Binary = string | Uint8Array | ArrayBuffer;
type Encoding = "bytes" | "base64";

/** As in the real module, a string is base64. */
const bytesOf = (input: Binary): Buffer =>
  typeof input === "string"
    ? Buffer.from(input, "base64")
    : Buffer.from(input instanceof ArrayBuffer ? new Uint8Array(input) : input);
const out = (b: Buffer, encoding: Encoding = "bytes") =>
  encoding === "base64" ? b.toString("base64") : new Uint8Array(b);

export enum AESKeySize {
  AES128 = 128,
  AES192 = 192,
  AES256 = 256,
}

export class AESEncryptionKey {
  private constructor(readonly raw: Buffer) {}
  get size(): number {
    return this.raw.length * 8;
  }
  static async generate(size: AESKeySize = AESKeySize.AES256) {
    return new AESEncryptionKey(randomBytes(size / 8));
  }
  static async import(input: string | Uint8Array, encoding: "hex" | "base64" = "base64") {
    const raw = typeof input === "string" ? Buffer.from(input, encoding) : Buffer.from(input);
    if (![16, 24, 32].includes(raw.length)) throw new Error("Invalid key size");
    return new AESEncryptionKey(raw);
  }
  async bytes() {
    return new Uint8Array(this.raw);
  }
  async encoded(encoding: "hex" | "base64") {
    return this.raw.toString(encoding);
  }
}

export class AESSealedData {
  private constructor(
    private readonly nonce: Buffer,
    private readonly text: Buffer,
    private readonly authTag: Buffer,
  ) {}
  static fromParts(iv: Binary, ciphertext: Binary, tag?: Binary | number) {
    if (tag !== undefined && typeof tag !== "number")
      return new AESSealedData(bytesOf(iv), bytesOf(ciphertext), bytesOf(tag));
    const all = bytesOf(ciphertext);
    const cut = all.length - (tag ?? 16);
    return new AESSealedData(bytesOf(iv), all.subarray(0, cut), all.subarray(cut));
  }
  static fromCombined(combined: Binary, config = { ivLength: 12, tagLength: 16 }) {
    const all = bytesOf(combined);
    if (all.length < config.ivLength + config.tagLength) throw new Error("Invalid sealed data");
    return new AESSealedData(
      all.subarray(0, config.ivLength),
      all.subarray(config.ivLength, all.length - config.tagLength),
      all.subarray(all.length - config.tagLength),
    );
  }
  get ivSize() {
    return this.nonce.length;
  }
  get tagSize() {
    return this.authTag.length;
  }
  get combinedSize() {
    return this.nonce.length + this.text.length + this.authTag.length;
  }
  async iv(encoding?: Encoding) {
    return out(this.nonce, encoding);
  }
  async tag(encoding?: Encoding) {
    return out(this.authTag, encoding);
  }
  async ciphertext(options: { includeTag?: boolean; encoding?: Encoding } = {}) {
    const b = options.includeTag ? Buffer.concat([this.text, this.authTag]) : this.text;
    return out(b, options.encoding);
  }
  async combined(encoding?: Encoding) {
    return out(Buffer.concat([this.nonce, this.text, this.authTag]), encoding);
  }
}

const algorithm = (key: AESEncryptionKey) => `aes-${key.size as 128 | 192 | 256}-gcm` as const;

export async function aesEncryptAsync(
  plaintext: Binary,
  key: AESEncryptionKey,
  options: { nonce?: { length?: number; bytes?: Binary }; additionalData?: Binary } = {},
) {
  const iv = options.nonce?.bytes
    ? bytesOf(options.nonce.bytes)
    : randomBytes(options.nonce?.length ?? 12);
  const cipher = createCipheriv(algorithm(key), key.raw, iv);
  if (options.additionalData) cipher.setAAD(bytesOf(options.additionalData));
  const text = Buffer.concat([cipher.update(bytesOf(plaintext)), cipher.final()]);
  return AESSealedData.fromParts(
    new Uint8Array(iv),
    new Uint8Array(text),
    new Uint8Array(cipher.getAuthTag()),
  );
}

export async function aesDecryptAsync(
  sealed: AESSealedData,
  key: AESEncryptionKey,
  options: { output?: Encoding; additionalData?: Binary } = {},
) {
  const decipher = createDecipheriv(algorithm(key), key.raw, (await sealed.iv()) as Uint8Array);
  if (options.additionalData) decipher.setAAD(bytesOf(options.additionalData));
  decipher.setAuthTag((await sealed.tag()) as Uint8Array);
  const plain = Buffer.concat([
    decipher.update((await sealed.ciphertext()) as Uint8Array),
    decipher.final(),
  ]);
  return out(plain, options.output);
}
