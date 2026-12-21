import { z } from "zod";

/**
 * How a second-sign-in-step change happened. The step was removed in 026 (ADR 0026); this stays only to read the
 * activity entries and notices written before then.
 */
export const MfaMethod = z.enum(["passkey", "totp", "co_admin", "operator"]);
export type MfaMethod = z.infer<typeof MfaMethod>;
