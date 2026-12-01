import { z } from "zod";
import { Uuid } from "./common.js";

export const PUSH_CONSENT_WORDING_VERSION = "push.guardian_notices.v1";

export const PushRegistrationParams = z.object({ installationId: Uuid });

export const PutPushRegistrationRequest = z.object({
  expoPushToken: z.string().min(1),
  platform: z.enum(["ios", "android"]),
  consentWordingVersion: z.literal(PUSH_CONSENT_WORDING_VERSION).optional(),
});
export type PutPushRegistrationRequest = z.infer<typeof PutPushRegistrationRequest>;

export const DeletePushRegistrationQuery = z.object({
  optOut: z.enum(["true", "false"]).transform((v) => v === "true"),
});

/** POST /v1/consent: the user's "no" on the notifications pre-prompt, recorded without a push token (FR-034). */
export const RecordConsentRequest = z.object({
  installationId: Uuid,
  channel: z.literal("push"),
  purpose: z.literal("guardian_notices"),
  granted: z.literal(false),
  consentWordingVersion: z.literal(PUSH_CONSENT_WORDING_VERSION),
});
export type RecordConsentRequest = z.infer<typeof RecordConsentRequest>;
