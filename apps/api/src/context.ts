import type { Context } from "hono";
import type { VerifiedClaims } from "./auth/verify-jwt.js";

/** Variables the middleware chain sets (contracts/api.md Conventions). */
export type AppEnv = {
  Variables: {
    requestId: string;
    /** The verified caller's uuid (the JWT `sub`); set once the token is verified. */
    adultId: string;
    errorCode: string;
    claims: VerifiedClaims;
    hasProfile: boolean;
  };
};

/** Untyped access to context variables for middleware that runs in apps with different `Variables`. */
interface VarContext {
  set(key: string, value: unknown): void;
  get(key: string): unknown;
}

export function vars(c: Context): VarContext {
  return c as unknown as VarContext;
}
