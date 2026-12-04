import { z } from "zod";
import { IsoDateTime } from "./common.js";

/** gotrue factor types, as our wire names: `passkey` = WebAuthn, `totp` = authenticator app. */
export const MfaKind = z.enum(["passkey", "totp"]);
export type MfaKind = z.infer<typeof MfaKind>;

/** How an MFA state change happened (notice params and org activity). */
export const MfaMethod = z.enum(["passkey", "totp", "co_admin", "operator"]);
export type MfaMethod = z.infer<typeof MfaMethod>;

export const MfaStatus = z.object({
  adminOrgCount: z.number().int().min(0),
  adminLeagueCount: z.number().int().min(0),
  factor: z.object({ kind: MfaKind }).nullable(),
  check: z.discriminatedUnion("fresh", [
    z.object({ fresh: z.literal(true), expiresAt: IsoDateTime }),
    z.object({ fresh: z.literal(false), expiresAt: z.null() }),
  ]),
  lockedUntil: IsoDateTime.nullable(),
});
export type MfaStatus = z.infer<typeof MfaStatus>;

// WebAuthn JSON shapes (W3C `toJSON()` forms). Loose on purpose: gotrue's options are passed through
// unchanged, and the native libraries add fields we neither read nor strip.
const Base64Url = z.string().min(1);

export const PublicKeyCredentialCreationOptionsJSON = z.looseObject({
  rp: z.looseObject({ id: z.string().optional(), name: z.string() }),
  user: z.looseObject({ id: Base64Url, name: z.string(), displayName: z.string() }),
  challenge: Base64Url,
  pubKeyCredParams: z.array(z.looseObject({ type: z.string(), alg: z.number() })),
});
export type PublicKeyCredentialCreationOptionsJSON = z.infer<
  typeof PublicKeyCredentialCreationOptionsJSON
>;

export const PublicKeyCredentialRequestOptionsJSON = z.looseObject({
  challenge: Base64Url,
  rpId: z.string().optional(),
  allowCredentials: z.array(z.looseObject({ id: Base64Url, type: z.string() })).optional(),
});
export type PublicKeyCredentialRequestOptionsJSON = z.infer<
  typeof PublicKeyCredentialRequestOptionsJSON
>;

export const RegistrationResponseJSON = z.looseObject({
  id: Base64Url,
  rawId: Base64Url,
  type: z.literal("public-key"),
  response: z.looseObject({
    clientDataJSON: Base64Url,
    attestationObject: Base64Url,
    transports: z.array(z.string()).optional(),
  }),
  clientExtensionResults: z.looseObject({}),
  authenticatorAttachment: z.string().nullable().optional(),
});
export type RegistrationResponseJSON = z.infer<typeof RegistrationResponseJSON>;

export const AuthenticationResponseJSON = z.looseObject({
  id: Base64Url,
  rawId: Base64Url,
  type: z.literal("public-key"),
  response: z.looseObject({
    clientDataJSON: Base64Url,
    authenticatorData: Base64Url,
    signature: Base64Url,
    userHandle: z.string().nullable().optional(),
  }),
  clientExtensionResults: z.looseObject({}),
  authenticatorAttachment: z.string().nullable().optional(),
});
export type AuthenticationResponseJSON = z.infer<typeof AuthenticationResponseJSON>;

export const MfaEnrollRequest = z.object({ kind: MfaKind });
export type MfaEnrollRequest = z.infer<typeof MfaEnrollRequest>;

export const MfaEnrollResponse = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("passkey"),
    factorId: z.string().min(1),
    challengeId: z.string().min(1),
    creationOptions: PublicKeyCredentialCreationOptionsJSON,
  }),
  z.object({
    kind: z.literal("totp"),
    factorId: z.string().min(1),
    challengeId: z.string().min(1),
    totp: z.object({ uri: z.string().min(1), secret: z.string().min(1) }),
  }),
]);
export type MfaEnrollResponse = z.infer<typeof MfaEnrollResponse>;

export const MfaChallengeResponse = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("passkey"),
    factorId: z.string().min(1),
    challengeId: z.string().min(1),
    requestOptions: PublicKeyCredentialRequestOptionsJSON,
  }),
  z.object({
    kind: z.literal("totp"),
    factorId: z.string().min(1),
    challengeId: z.string().min(1),
  }),
]);
export type MfaChallengeResponse = z.infer<typeof MfaChallengeResponse>;

/** Exactly one of `passkey` / `code`. */
export const MfaVerifyRequest = z.union([
  z.object({
    factorId: z.string().min(1),
    challengeId: z.string().min(1),
    passkey: z.discriminatedUnion("type", [
      z.object({ type: z.literal("create"), credential: RegistrationResponseJSON }),
      z.object({ type: z.literal("request"), credential: AuthenticationResponseJSON }),
    ]),
  }),
  z.object({
    factorId: z.string().min(1),
    challengeId: z.string().min(1),
    code: z.string().regex(/^\d{6}$/),
  }),
]);
export type MfaVerifyRequest = z.infer<typeof MfaVerifyRequest>;

export const MfaVerifyResponse = z.object({
  session: z.object({
    accessToken: z.string().min(1),
    refreshToken: z.string().min(1),
    expiresAt: z.number().int(),
  }),
});
export type MfaVerifyResponse = z.infer<typeof MfaVerifyResponse>;
