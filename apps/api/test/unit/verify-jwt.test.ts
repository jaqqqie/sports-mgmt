/**
 * T025 JWT verification (research R7, contracts/api.md "Auth"). Tests-first: `src/auth/verify-jwt.ts` does not exist yet.
 *
 * Interface these tests pin (the implementer may add to it):
 *   createJwtVerifier({ issuer: string, getKey: JWTVerifyGetKey | CryptoKey }): (token: string) => Promise<VerifiedClaims>
 *   VerifiedClaims = { sub: string; role: "authenticated"; sessionId: string; aal?: string }
 *   A rejected token throws an error with `code === "unauthenticated"` whose message never contains the token.
 * In production `getKey` is a remote JWKS (API_URL/auth/v1/.well-known/jwks.json); here it is a local ES256 key.
 */
import { generateKeyPair, SignJWT } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { createJwtVerifier } from "../../src/auth/verify-jwt.js";

const ISSUER = "http://127.0.0.1:54321/auth/v1";
const SUB = "5b1f6f0e-2f0e-4d7e-9d0a-3d6f0c2a9b11";
const SESSION = "0c9a5d0e-77b7-4d52-9a55-7a7d2d8d3b10";

type Key = Awaited<ReturnType<typeof generateKeyPair>>["publicKey"];
let privateKey: Key;
let publicKey: Key;
let otherPrivateKey: Key;
let verify: (token: string) => Promise<{ sub: string; role: string; sessionId: string }>;

type Claims = Record<string, unknown>;
async function sign(
  claims: Claims,
  opts: {
    key?: Key;
    alg?: string;
    iss?: string | null;
    aud?: string | null;
    exp?: string | number;
  } = {},
) {
  let jwt = new SignJWT(claims)
    .setProtectedHeader({ alg: opts.alg ?? "ES256", kid: "k1" })
    .setIssuedAt();
  if (opts.iss !== null) jwt = jwt.setIssuer(opts.iss ?? ISSUER);
  if (opts.aud !== null) jwt = jwt.setAudience(opts.aud ?? "authenticated");
  jwt = jwt.setSubject(String(claims.sub ?? SUB)).setExpirationTime(opts.exp ?? "1h");
  return jwt.sign(opts.key ?? privateKey);
}
const good: Claims = { role: "authenticated", session_id: SESSION, aal: "aal1", sub: SUB };

beforeAll(async () => {
  const a = await generateKeyPair("ES256");
  const b = await generateKeyPair("ES256");
  privateKey = a.privateKey;
  publicKey = a.publicKey;
  otherPrivateKey = b.privateKey;
  verify = createJwtVerifier({ issuer: ISSUER, getKey: async () => publicKey });
});

describe("JWT verification [FR-001, FR-005, research R7]", () => {
  it("accepts a good token and returns sub, role and sessionId", async () => {
    const claims = await verify(await sign(good));
    expect(claims.sub).toBe(SUB);
    expect(claims.role).toBe("authenticated");
    expect(claims.sessionId).toBe(SESSION);
  });

  it("rejects an expired token", async () => {
    const token = await sign(good, { exp: Math.floor(Date.now() / 1000) - 120 });
    await expect(verify(token)).rejects.toMatchObject({ code: "unauthenticated" });
  });

  it("rejects a token from the wrong issuer", async () => {
    const token = await sign(good, { iss: "https://evil.example.test/auth/v1" });
    await expect(verify(token)).rejects.toMatchObject({ code: "unauthenticated" });
  });

  it("rejects a token with no issuer", async () => {
    await expect(verify(await sign(good, { iss: null }))).rejects.toMatchObject({
      code: "unauthenticated",
    });
  });

  it("rejects the wrong audience", async () => {
    await expect(verify(await sign(good, { aud: "someone-else" }))).rejects.toMatchObject({
      code: "unauthenticated",
    });
  });

  it("rejects a token without session_id (the DB session check needs it)", async () => {
    const { session_id: _omit, ...noSession } = good;
    await expect(verify(await sign(noSession))).rejects.toMatchObject({ code: "unauthenticated" });
  });

  it("rejects a token whose role is not authenticated (anon key, service key)", async () => {
    await expect(verify(await sign({ ...good, role: "anon" }))).rejects.toMatchObject({
      code: "unauthenticated",
    });
    await expect(verify(await sign({ ...good, role: "service_role" }))).rejects.toMatchObject({
      code: "unauthenticated",
    });
  });

  it("rejects a token signed by another key", async () => {
    await expect(verify(await sign(good, { key: otherPrivateKey }))).rejects.toMatchObject({
      code: "unauthenticated",
    });
  });

  it("rejects an HS256 token (algorithm confusion) and an unsigned token", async () => {
    const hs = await new SignJWT(good)
      .setProtectedHeader({ alg: "HS256" })
      .setIssuer(ISSUER)
      .setAudience("authenticated")
      .setSubject(SUB)
      .setExpirationTime("1h")
      .sign(new TextEncoder().encode("a-shared-secret-of-at-least-32-bytes!!"));
    await expect(verify(hs)).rejects.toMatchObject({ code: "unauthenticated" });
    const unsigned = `${Buffer.from('{"alg":"none"}').toString("base64url")}.${Buffer.from(JSON.stringify({ ...good, iss: ISSUER, aud: "authenticated" })).toString("base64url")}.`;
    await expect(verify(unsigned)).rejects.toMatchObject({ code: "unauthenticated" });
  });

  it("rejects garbage and the empty string", async () => {
    await expect(verify("not-a-jwt")).rejects.toMatchObject({ code: "unauthenticated" });
    await expect(verify("")).rejects.toMatchObject({ code: "unauthenticated" });
  });

  it("[FR-029] the error never echoes the token", async () => {
    const token = await sign(good, { key: otherPrivateKey });
    const err = await verify(token).catch((e: unknown) => e);
    expect(String((err as Error).message)).not.toContain(token);
    expect(String((err as Error).message)).not.toContain(token.split(".")[1] as string);
  });
});
