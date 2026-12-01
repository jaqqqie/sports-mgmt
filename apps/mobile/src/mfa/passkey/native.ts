import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from "@sm/contracts";
import { Passkey, type PasskeyCreateRequest, type PasskeyGetRequest } from "react-native-passkey";
import { getConfig } from "@/config";
import { type PasskeyClient, PasskeyError } from "./types";

/**
 * The OS passkey sheet (iOS 15+, Android 9+) through react-native-passkey. This adapter is the one place to fix the
 * field shapes if a device test shows gotrue wants something else (research R9, UNVERIFIED until a real device).
 */

/** The library throws `{ error, message }` objects, not Errors. */
function toPasskeyError(e: unknown): PasskeyError {
  if (e instanceof PasskeyError) return e;
  const name = typeof e === "object" && e !== null ? (e as { error?: unknown }).error : undefined;
  if (name === "UserCancelled") return new PasskeyError("cancelled");
  if (name === "NotSupported") return new PasskeyError("not_supported");
  return new PasskeyError("failed");
}

type CreateExtras = Pick<
  PasskeyCreateRequest,
  "timeout" | "excludeCredentials" | "authenticatorSelection" | "attestation"
>;
type GetExtras = Pick<PasskeyGetRequest, "timeout" | "allowCredentials" | "userVerification">;

export const passkeyClient: PasskeyClient = {
  async isSupported() {
    try {
      return Passkey.isSupported();
    } catch {
      return false;
    }
  },

  async create(options: PublicKeyCredentialCreationOptionsJSON): Promise<RegistrationResponseJSON> {
    try {
      const extras = options as CreateExtras; // gotrue's own options: only these optional fields are read
      const result = await Passkey.create({
        challenge: options.challenge,
        rp: { id: options.rp.id ?? getConfig().linksHost, name: options.rp.name },
        user: options.user,
        pubKeyCredParams: options.pubKeyCredParams.map((p) => ({
          type: "public-key" as const,
          alg: p.alg,
        })),
        ...(extras.timeout !== undefined ? { timeout: extras.timeout } : null),
        ...(extras.excludeCredentials ? { excludeCredentials: extras.excludeCredentials } : null),
        ...(extras.authenticatorSelection
          ? { authenticatorSelection: extras.authenticatorSelection }
          : null),
        ...(extras.attestation ? { attestation: extras.attestation } : null),
      });
      return {
        id: result.id,
        rawId: result.rawId,
        type: "public-key",
        response: {
          clientDataJSON: result.response.clientDataJSON,
          attestationObject: result.response.attestationObject,
          ...(result.response.transports ? { transports: result.response.transports } : null),
        },
        clientExtensionResults: {},
        authenticatorAttachment: result.authenticatorAttachment ?? null,
      };
    } catch (e) {
      throw toPasskeyError(e);
    }
  },

  async get(options: PublicKeyCredentialRequestOptionsJSON): Promise<AuthenticationResponseJSON> {
    try {
      const extras = options as GetExtras;
      const result = await Passkey.get({
        challenge: options.challenge,
        rpId: options.rpId ?? getConfig().linksHost,
        ...(extras.timeout !== undefined ? { timeout: extras.timeout } : null),
        ...(options.allowCredentials ? { allowCredentials: extras.allowCredentials } : null),
        ...(extras.userVerification ? { userVerification: extras.userVerification } : null),
      });
      return {
        id: result.id,
        rawId: result.rawId ?? result.id,
        type: "public-key",
        response: {
          clientDataJSON: result.response.clientDataJSON,
          authenticatorData: result.response.authenticatorData,
          signature: result.response.signature,
          userHandle: result.response.userHandle ?? null,
        },
        clientExtensionResults: {},
        authenticatorAttachment: result.authenticatorAttachment ?? null,
      };
    } catch (e) {
      throw toPasskeyError(e);
    }
  },
};

/** The check screen starts the OS prompt on its own (plan "Flow: MFA check"). */
export const passkeyAutoStart = true;
