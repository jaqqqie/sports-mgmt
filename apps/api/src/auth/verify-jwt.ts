import { type CryptoKey, type JWTVerifyGetKey, jwtVerify } from "jose";

export interface VerifiedClaims {
  sub: string;
  role: "authenticated";
  sessionId: string;
  aal?: string;
  /** Expiry in seconds since the epoch (jose already checked it); the live socket closes with 4001 then. */
  exp: number;
}

/** Thrown for every rejected token. The message is fixed and never contains the token or its claims. */
export class UnauthenticatedError extends Error {
  readonly code = "unauthenticated" as const;
  constructor() {
    super("unauthenticated");
    this.name = "UnauthenticatedError";
  }
}

type VerifyKey = JWTVerifyGetKey | CryptoKey | Uint8Array;

export interface JwtVerifierOptions {
  issuer: string;
  /** A remote JWKS in production; a local key in tests. */
  getKey: VerifyKey;
  /** Default ["ES256"]. Only the local HS256 fallback passes ["HS256"] (with the secret as the key). */
  algorithms?: string[];
}

const AUDIENCE = "authenticated";

export function createJwtVerifier(
  opts: JwtVerifierOptions,
): (token: string) => Promise<VerifiedClaims> {
  const verifyOpts = {
    issuer: opts.issuer,
    audience: AUDIENCE,
    algorithms: opts.algorithms ?? ["ES256"],
    requiredClaims: ["exp", "sub", "iss"],
  };
  return async (token: string): Promise<VerifiedClaims> => {
    try {
      if (typeof token !== "string" || token === "") throw new UnauthenticatedError();
      const { payload } =
        typeof opts.getKey === "function"
          ? await jwtVerify(token, opts.getKey, verifyOpts)
          : await jwtVerify(token, opts.getKey, verifyOpts);
      const sessionId = payload.session_id;
      if (
        typeof payload.sub !== "string" ||
        payload.role !== "authenticated" ||
        typeof sessionId !== "string" ||
        sessionId === ""
      ) {
        throw new UnauthenticatedError();
      }
      const exp = payload.exp;
      if (typeof exp !== "number") throw new UnauthenticatedError();
      const aal = payload.aal;
      return {
        sub: payload.sub,
        role: "authenticated",
        sessionId,
        exp,
        ...(typeof aal === "string" ? { aal } : {}),
      };
    } catch {
      throw new UnauthenticatedError();
    }
  };
}
