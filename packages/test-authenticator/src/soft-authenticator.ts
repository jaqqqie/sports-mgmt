import { p256 } from "@noble/curves/nist.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, concatBytes, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { type CborValue, cborEncode } from "./cbor.js";

// WebAuthn JSON shapes (the W3C `toJSON()` forms), declared here so this package has no dependency on
// `@sm/contracts`; they are structurally compatible with its `*JSON` schemas.
export type PublicKeyCredentialCreationOptionsJSON = {
  challenge: string;
  rp?: { id?: string; name?: string };
  excludeCredentials?: { id: string; type?: string }[];
  [k: string]: unknown;
};
export type PublicKeyCredentialRequestOptionsJSON = {
  challenge: string;
  rpId?: string;
  allowCredentials?: { id: string; type?: string }[];
  [k: string]: unknown;
};
export type RegistrationResponseJSON = {
  id: string;
  rawId: string;
  type: "public-key";
  response: { clientDataJSON: string; attestationObject: string; transports: string[] };
  clientExtensionResults: Record<string, never>;
  authenticatorAttachment: "platform";
};
export type AuthenticationResponseJSON = {
  id: string;
  rawId: string;
  type: "public-key";
  response: {
    clientDataJSON: string;
    authenticatorData: string;
    signature: string;
    userHandle: string | null;
  };
  clientExtensionResults: Record<string, never>;
  authenticatorAttachment: "platform";
};

/** Where the key lives between runs: SecureStore in the e2e app, memory (default) or a file in tests. */
export interface SoftAuthenticatorStore {
  load(): Promise<string | null>;
  save(value: string): Promise<void>;
  clear(): Promise<void>;
}

/** Serializable credential: the P-256 private scalar, the credential id and the signature counter. */
export type SoftAuthenticatorState = {
  v: 1;
  /** Hex of the 32-byte private scalar. A test key, never a real credential. */
  privateKey: string;
  /** base64url credential id (32 random bytes). */
  credentialId: string;
  signCount: number;
};

export type SoftAuthenticatorOptions = {
  /** Relying-party id the authenticator will bind to (`LINKS_HOST`). */
  rpId: string;
  /** Origin written to clientDataJSON (`https://{LINKS_HOST}`). */
  origin: string;
  store?: SoftAuthenticatorStore;
  /** Random source; defaults to `globalThis.crypto.getRandomValues` (Node 22, and RN with the expo-crypto polyfill). */
  randomBytes?: (n: number) => Uint8Array;
};

export class MemoryStore implements SoftAuthenticatorStore {
  private value: string | null = null;
  async load(): Promise<string | null> {
    return this.value;
  }
  async save(value: string): Promise<void> {
    this.value = value;
  }
  async clear(): Promise<void> {
    this.value = null;
  }
}

const B64U = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/** base64url without padding (pure JS: runs on Hermes). */
export function base64urlEncode(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i] as number;
    const b1 = bytes[i + 1];
    const b2 = bytes[i + 2];
    out += B64U[b0 >> 2];
    out += B64U[((b0 & 3) << 4) | ((b1 ?? 0) >> 4)];
    if (b1 !== undefined) out += B64U[((b1 & 15) << 2) | ((b2 ?? 0) >> 6)];
    if (b2 !== undefined) out += B64U[b2 & 63];
  }
  return out;
}

export function base64urlDecode(s: string): Uint8Array {
  const clean = s.replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
  const out: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const ch of clean) {
    const v = B64U.indexOf(ch);
    if (v < 0) throw new Error("base64url: invalid character");
    buffer = (buffer << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >>> bits) & 0xff);
      buffer &= (1 << bits) - 1;
    }
  }
  return Uint8Array.from(out);
}

function defaultRandomBytes(n: number): Uint8Array {
  const c = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (!c?.getRandomValues) {
    throw new Error("soft authenticator: no crypto.getRandomValues; pass `randomBytes`");
  }
  return c.getRandomValues(new Uint8Array(n));
}

const FLAG_UP = 0x01;
const FLAG_UV = 0x04;
const FLAG_AT = 0x40;

function uint32be(n: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n);
  return b;
}

/**
 * A software WebAuthn authenticator for tests and the e2e build: ES256, `none` attestation, user
 * verified. It emits what gotrue (go-webauthn) verifies: the signature is DER-encoded ECDSA over
 * `authenticatorData || SHA-256(clientDataJSON)`. One credential at a time; `create` replaces it.
 * Pure JS (noble), so it runs in Node and in React Native.
 */
export class SoftAuthenticator {
  private readonly rpId: string;
  private readonly origin: string;
  private readonly store: SoftAuthenticatorStore;
  private readonly random: (n: number) => Uint8Array;
  private state: SoftAuthenticatorState | null = null;
  private loaded = false;

  constructor(opts: SoftAuthenticatorOptions) {
    this.rpId = opts.rpId;
    this.origin = opts.origin;
    this.store = opts.store ?? new MemoryStore();
    this.random = opts.randomBytes ?? defaultRandomBytes;
  }

  private async load(): Promise<SoftAuthenticatorState | null> {
    if (!this.loaded) {
      const raw = await this.store.load();
      this.state = raw === null ? null : SoftAuthenticator.parseState(raw);
      this.loaded = true;
    }
    return this.state;
  }

  private static parseState(raw: string): SoftAuthenticatorState {
    const v = JSON.parse(raw) as Partial<SoftAuthenticatorState>;
    if (
      v.v !== 1 ||
      typeof v.privateKey !== "string" ||
      typeof v.credentialId !== "string" ||
      typeof v.signCount !== "number"
    ) {
      throw new Error("soft authenticator: unreadable stored state");
    }
    return { v: 1, privateKey: v.privateKey, credentialId: v.credentialId, signCount: v.signCount };
  }

  private async persist(): Promise<void> {
    if (this.state) await this.store.save(JSON.stringify(this.state));
  }

  /** True when a credential exists (after `create`, or loaded from the store). */
  async hasCredential(): Promise<boolean> {
    return (await this.load()) !== null;
  }

  /** The serialized credential, for callers that persist it themselves; null when none. */
  async exportState(): Promise<string | null> {
    const s = await this.load();
    return s === null ? null : JSON.stringify(s);
  }

  /** Replace the credential with a previously exported one. */
  async importState(raw: string): Promise<void> {
    this.state = SoftAuthenticator.parseState(raw);
    this.loaded = true;
    await this.persist();
  }

  /** Delete the credential: a "new phone without sync". */
  async forget(): Promise<void> {
    this.state = null;
    this.loaded = true;
    await this.store.clear();
  }

  private authData(state: SoftAuthenticatorState, attested: boolean): Uint8Array {
    state.signCount += 1;
    const flags = FLAG_UP | FLAG_UV | (attested ? FLAG_AT : 0);
    const parts: Uint8Array[] = [
      sha256(utf8ToBytes(this.rpId)),
      Uint8Array.of(flags),
      uint32be(state.signCount),
    ];
    if (attested) {
      const credId = base64urlDecode(state.credentialId);
      const pub = p256.getPublicKey(hexToBytes(state.privateKey), false); // 0x04 || X || Y
      const cose = cborEncode(
        new Map<CborValue, CborValue>([
          [1, 2], // kty EC2
          [3, -7], // alg ES256
          [-1, 1], // crv P-256
          [-2, pub.slice(1, 33)],
          [-3, pub.slice(33, 65)],
        ]),
      );
      const len = new Uint8Array(2);
      new DataView(len.buffer).setUint16(0, credId.length);
      parts.push(new Uint8Array(16), len, credId, cose); // AAGUID = zeros
    }
    return concatBytes(...parts);
  }

  private clientData(type: "webauthn.create" | "webauthn.get", challenge: string): Uint8Array {
    return utf8ToBytes(
      JSON.stringify({ type, challenge, origin: this.origin, crossOrigin: false }),
    );
  }

  /** `navigator.credentials.create` for gotrue's `credential_options.publicKey`. */
  async create(options: PublicKeyCredentialCreationOptionsJSON): Promise<RegistrationResponseJSON> {
    if (options.rp?.id !== undefined && options.rp.id !== this.rpId) {
      throw new Error("soft authenticator: relying party id mismatch");
    }
    const state: SoftAuthenticatorState = {
      v: 1,
      privateKey: bytesToHex(p256.utils.randomSecretKey(this.random(48))),
      credentialId: base64urlEncode(this.random(32)),
      signCount: 0,
    };
    this.state = state;
    this.loaded = true;
    const clientData = this.clientData("webauthn.create", options.challenge);
    const attestation = cborEncode(
      new Map<CborValue, CborValue>([
        ["fmt", "none"],
        ["attStmt", new Map<CborValue, CborValue>()],
        ["authData", this.authData(state, true)],
      ]),
    );
    await this.persist();
    return {
      id: state.credentialId,
      rawId: state.credentialId,
      type: "public-key",
      response: {
        clientDataJSON: base64urlEncode(clientData),
        attestationObject: base64urlEncode(attestation),
        transports: ["internal"],
      },
      clientExtensionResults: {},
      authenticatorAttachment: "platform",
    };
  }

  /** `navigator.credentials.get` for gotrue's `credential_options.publicKey`. */
  async get(options: PublicKeyCredentialRequestOptionsJSON): Promise<AuthenticationResponseJSON> {
    const state = await this.load();
    if (state === null) throw new Error("soft authenticator: no credential (NotAllowedError)");
    if (options.rpId !== undefined && options.rpId !== this.rpId) {
      throw new Error("soft authenticator: relying party id mismatch");
    }
    const allowed = options.allowCredentials;
    if (allowed && allowed.length > 0 && !allowed.some((c) => c.id === state.credentialId)) {
      throw new Error("soft authenticator: no allowed credential (NotAllowedError)");
    }
    const clientData = this.clientData("webauthn.get", options.challenge);
    const authData = this.authData(state, false);
    const signature = p256.sign(
      concatBytes(authData, sha256(clientData)),
      hexToBytes(state.privateKey),
      {
        prehash: true, // SHA-256 over (authenticatorData || SHA-256(clientDataJSON))
        format: "der", // WebAuthn requires ASN.1 DER, not the compact r||s
        lowS: false,
      },
    );
    await this.persist();
    return {
      id: state.credentialId,
      rawId: state.credentialId,
      type: "public-key",
      response: {
        clientDataJSON: base64urlEncode(clientData),
        authenticatorData: base64urlEncode(authData),
        signature: base64urlEncode(signature),
        userHandle: null,
      },
      clientExtensionResults: {},
      authenticatorAttachment: "platform",
    };
  }
}

/** Lets the release-bundle check prove the software authenticator is (or is not) in a bundle; used once so it survives tree-shaking. */
export const SOFT_AUTHENTICATOR_MARKER = "SOFT_AUTHENTICATOR_v1";

export function createSoftAuthenticator(opts: SoftAuthenticatorOptions): SoftAuthenticator {
  const authenticator = new SoftAuthenticator(opts);
  // A real use of the string, so a minifier cannot drop it.
  Object.defineProperty(authenticator, "marker", { value: SOFT_AUTHENTICATOR_MARKER });
  return authenticator;
}
