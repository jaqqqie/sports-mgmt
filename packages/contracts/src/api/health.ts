import { z } from "zod";

export const HealthResponse = z.object({ ok: z.literal(true), db: z.literal("ok") });
export type HealthResponse = z.infer<typeof HealthResponse>;
