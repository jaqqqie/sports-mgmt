import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from "@sm/contracts";

/**
 * One passkey client for the app (research R9). `native.ts` wraps the OS passkey sheet; `software.ts` is the e2e
 * build's authenticator. Metro picks one for `@/mfa/passkey/impl` by APP_VARIANT (metro.config.js), so the software
 * one is never in a non-e2e bundle.
 */
export interface PasskeyClient {
  isSupported(): Promise<boolean>;
  create(options: PublicKeyCredentialCreationOptionsJSON): Promise<RegistrationResponseJSON>;
  get(options: PublicKeyCredentialRequestOptionsJSON): Promise<AuthenticationResponseJSON>;
}

export type PasskeyErrorCode = "cancelled" | "not_supported" | "failed";

/** What a passkey create/get can fail with. Never carries credential material. */
export class PasskeyError extends Error {
  readonly code: PasskeyErrorCode;
  constructor(code: PasskeyErrorCode) {
    super(`Passkey ${code}`);
    this.name = "PasskeyError";
    this.code = code;
  }
}

export const isPasskeyError = (e: unknown, code?: PasskeyErrorCode): e is PasskeyError =>
  e instanceof PasskeyError && (code === undefined || e.code === code);
