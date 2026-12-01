import { createHash, createPublicKey, randomBytes, verify } from "node:crypto";
import { describe, expect, it } from "vitest";
import { type CborValue, cborDecode } from "../src/cbor.js";
import {
  base64urlDecode,
  base64urlEncode,
  createSoftAuthenticator,
  MemoryStore,
  SoftAuthenticator,
} from "../src/soft-authenticator.js";

const RP_ID = "links.example.invalid";
const ORIGIN = `https://${RP_ID}`;
const make = (store = new MemoryStore()) =>
  new SoftAuthenticator({ rpId: RP_ID, origin: ORIGIN, store });
const sha256 = (b: Uint8Array | string) => createHash("sha256").update(b).digest();
const b = (s: string) => Buffer.from(base64urlDecode(s));

/** Parse authenticatorData (WebAuthn §6.1) and return the COSE public key when attested. */
function parseAuthData(ad: Buffer) {
  const flags = ad[32] as number;
  const out: {
    rpIdHash: Buffer;
    flags: number;
    signCount: number;
    credId?: Buffer;
    cose?: Map<CborValue, CborValue>;
  } = {
    rpIdHash: ad.subarray(0, 32),
    flags,
    signCount: ad.readUInt32BE(33),
  };
  if (flags & 0x40) {
    const len = ad.readUInt16BE(53);
    out.credId = ad.subarray(55, 55 + len);
    out.cose = cborDecode(ad.subarray(55 + len)) as Map<CborValue, CborValue>;
  }
  return out;
}

function publicKeyOf(cose: Map<CborValue, CborValue>) {
  const x = Buffer.from(cose.get(-2) as Uint8Array);
  const y = Buffer.from(cose.get(-3) as Uint8Array);
  return createPublicKey({
    key: { kty: "EC", crv: "P-256", x: x.toString("base64url"), y: y.toString("base64url") },
    format: "jwk",
  });
}

describe("base64url", () => {
  it("matches Buffer for every tail length", () => {
    for (let n = 0; n < 40; n++) {
      const bytes = randomBytes(n);
      expect(base64urlEncode(bytes)).toBe(bytes.toString("base64url"));
      expect(Buffer.from(base64urlDecode(bytes.toString("base64url")))).toEqual(bytes);
    }
    expect(() => base64urlDecode("a*b")).toThrow();
  });
});

describe("SoftAuthenticator.create", () => {
  it("emits a none attestation gotrue can parse", async () => {
    const auth = make();
    const res = await auth.create({
      challenge: "Y2hhbGxlbmdl",
      rp: { id: RP_ID, name: "Sports app" },
    });
    expect(res.type).toBe("public-key");
    expect(res.id).toBe(res.rawId);
    expect(b(res.id)).toHaveLength(32);

    const cd = JSON.parse(b(res.response.clientDataJSON).toString());
    expect(cd).toEqual({
      type: "webauthn.create",
      challenge: "Y2hhbGxlbmdl",
      origin: ORIGIN,
      crossOrigin: false,
    });

    const att = cborDecode(b(res.response.attestationObject)) as Map<CborValue, CborValue>;
    expect(att.get("fmt")).toBe("none");
    expect((att.get("attStmt") as Map<CborValue, CborValue>).size).toBe(0);
    const ad = parseAuthData(Buffer.from(att.get("authData") as Uint8Array));
    expect(ad.rpIdHash).toEqual(sha256(RP_ID));
    expect(ad.flags).toBe(0x45); // UP | UV | AT
    expect(ad.signCount).toBe(1);
    expect(ad.credId).toEqual(b(res.id));
    expect(ad.cose?.get(1)).toBe(2);
    expect(ad.cose?.get(3)).toBe(-7);
    expect(ad.cose?.get(-1)).toBe(1);
  });
  it("rejects a different relying party id", async () => {
    await expect(
      make().create({ challenge: "AA", rp: { id: "evil.example", name: "x" } }),
    ).rejects.toThrow(/mismatch/);
  });
});

describe("SoftAuthenticator.get", () => {
  it("signs authenticatorData || SHA-256(clientDataJSON); node:crypto verifies the DER signature", async () => {
    const auth = make();
    const reg = await auth.create({ challenge: "AAAA" });
    const att = cborDecode(b(reg.response.attestationObject)) as Map<CborValue, CborValue>;
    const pub = publicKeyOf(
      parseAuthData(Buffer.from(att.get("authData") as Uint8Array)).cose as Map<
        CborValue,
        CborValue
      >,
    );

    const res = await auth.get({
      challenge: "bm9uY2U",
      rpId: RP_ID,
      allowCredentials: [{ id: reg.id, type: "public-key" }],
    });
    expect(res.id).toBe(reg.id);
    expect(res.response.userHandle).toBeNull();
    const cdBytes = b(res.response.clientDataJSON);
    expect(JSON.parse(cdBytes.toString())).toEqual({
      type: "webauthn.get",
      challenge: "bm9uY2U",
      origin: ORIGIN,
      crossOrigin: false,
    });
    const ad = b(res.response.authenticatorData);
    expect(ad).toHaveLength(37);
    const parsed = parseAuthData(ad);
    expect(parsed.rpIdHash).toEqual(sha256(RP_ID));
    expect(parsed.flags).toBe(0x05); // UP | UV
    expect(parsed.signCount).toBe(2); // create used 1

    const sig = b(res.response.signature);
    expect(sig[0]).toBe(0x30); // ASN.1 SEQUENCE: DER, not 64-byte r||s
    const signed = Buffer.concat([ad, sha256(cdBytes)]);
    expect(verify("sha256", signed, pub, sig)).toBe(true);
    // negative checks: the verifier is really checking
    expect(verify("sha256", Buffer.concat([ad, sha256("other")]), pub, sig)).toBe(false);
    const tampered = Buffer.from(sig);
    tampered[tampered.length - 1] = (tampered[tampered.length - 1] as number) ^ 1;
    expect(verify("sha256", signed, pub, tampered)).toBe(false);
  });
  it("verifies across many signatures (varying DER lengths)", async () => {
    const auth = make();
    const reg = await auth.create({ challenge: "AAAA" });
    const att = cborDecode(b(reg.response.attestationObject)) as Map<CborValue, CborValue>;
    const pub = publicKeyOf(
      parseAuthData(Buffer.from(att.get("authData") as Uint8Array)).cose as Map<
        CborValue,
        CborValue
      >,
    );
    let last = 1;
    for (let i = 0; i < 40; i++) {
      const res = await auth.get({ challenge: base64urlEncode(randomBytes(32)) });
      const ad = b(res.response.authenticatorData);
      const signed = Buffer.concat([ad, sha256(b(res.response.clientDataJSON))]);
      expect(verify("sha256", signed, pub, b(res.response.signature))).toBe(true);
      expect(parseAuthData(ad).signCount).toBe(last + 1);
      last += 1;
    }
  });
  it("refuses without a credential, for another credential, or another rp", async () => {
    const auth = make();
    await expect(auth.get({ challenge: "AA" })).rejects.toThrow(/no credential/);
    await auth.create({ challenge: "AA" });
    await expect(auth.get({ challenge: "AA", allowCredentials: [{ id: "AAAA" }] })).rejects.toThrow(
      /NotAllowed/,
    );
    await expect(auth.get({ challenge: "AA", rpId: "evil.example" })).rejects.toThrow(/mismatch/);
    await expect(auth.get({ challenge: "AA", allowCredentials: [] })).resolves.toBeTruthy();
  });
});

describe("persistence and forgetting", () => {
  it("a new instance on the same store keeps the key, id and counter", async () => {
    const store = new MemoryStore();
    const a = make(store);
    const reg = await a.create({ challenge: "AA" });
    await a.get({ challenge: "AA" });
    const b2 = make(store);
    expect(await b2.hasCredential()).toBe(true);
    const res = await b2.get({ challenge: "AA" });
    expect(res.id).toBe(reg.id);
    expect(parseAuthData(b(res.response.authenticatorData)).signCount).toBe(3);
    expect(JSON.parse((await store.load()) as string)).toMatchObject({ v: 1, signCount: 3 });
  });
  it("export/import moves the credential; forget clears the store", async () => {
    const a = make();
    expect(await a.exportState()).toBeNull();
    const reg = await a.create({ challenge: "AA" });
    const state = (await a.exportState()) as string;
    const other = make();
    await other.importState(state);
    expect((await other.get({ challenge: "AA" })).id).toBe(reg.id);

    const store = new MemoryStore();
    const c = make(store);
    await c.create({ challenge: "AA" });
    await c.forget();
    expect(await store.load()).toBeNull();
    expect(await c.hasCredential()).toBe(false);
    await expect(c.get({ challenge: "AA" })).rejects.toThrow(/no credential/);
    expect(await make(store).hasCredential()).toBe(false);
  });
  it("a second create replaces the credential", async () => {
    const a = make();
    const r1 = await a.create({ challenge: "AA" });
    const r2 = await a.create({ challenge: "AA" });
    expect(r2.id).not.toBe(r1.id);
    await expect(a.get({ challenge: "AA", allowCredentials: [{ id: r1.id }] })).rejects.toThrow();
  });
  it("rejects unreadable stored state", async () => {
    const store = new MemoryStore();
    await store.save('{"v":2}');
    await expect(make(store).hasCredential()).rejects.toThrow(/unreadable/);
  });
  it("uses an injected random source and the factory", async () => {
    let calls = 0;
    const auth = createSoftAuthenticator({
      rpId: RP_ID,
      origin: ORIGIN,
      randomBytes: (n) => {
        calls += 1;
        return randomBytes(n);
      },
    });
    await auth.create({ challenge: "AA" });
    expect(calls).toBeGreaterThan(0);
  });
});

describe("portability", () => {
  it("src has no node: imports or Buffer (it must run on Hermes)", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    const dir = new URL("../src/", import.meta.url);
    for (const f of readdirSync(dir)) {
      const text = readFileSync(new URL(f, dir), "utf8");
      expect(text, f).not.toMatch(/from "node:|require\(|\bBuffer\b/);
    }
  });
});
