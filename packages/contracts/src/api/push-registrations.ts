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

export const ADMIN_PUSH_CONSENT_WORDING_VERSION = "push.admin_notices.v1";

export const STAFF_PUSH_CONSENT_WORDING_VERSION = "push.staff_notices.v2";
/** Asked on the invite acceptance screen (D19). */
export const STAFF_INVITE_PUSH_CONSENT_WORDING_VERSION = "push.staff_notices.invite.v2";
/** 007: asked on accepting an org-wide non-admin role (registrar, treasurer). */
export const STAFF_INVITE_ORG_PUSH_CONSENT_WORDING_VERSION = "push.staff_notices.invite_org.v1";

/** 011: the wording versions that cover schedule pushes; the same list as `app.notice_wordings`. */
export const SCHEDULE_PUSH_WORDINGS = [
  "push.staff_notices.v2",
  "push.staff_notices.invite.v2",
] as const;

/**
 * POST /v1/consent. Guardian purpose: only the user's "no" on the pre-prompt, recorded without a push
 * token (001 FR-034). Admin purpose (002): yes or no (FR-020). Staff purpose (006): yes or no, with either
 * wording version.
 */
export const RecordConsentRequest = z.discriminatedUnion("purpose", [
  z.object({
    installationId: Uuid,
    channel: z.literal("push"),
    purpose: z.literal("guardian_notices"),
    granted: z.literal(false),
    consentWordingVersion: z.literal(PUSH_CONSENT_WORDING_VERSION),
  }),
  z.object({
    installationId: Uuid,
    channel: z.literal("push"),
    purpose: z.literal("admin_notices"),
    granted: z.boolean(),
    consentWordingVersion: z.literal(ADMIN_PUSH_CONSENT_WORDING_VERSION),
  }),
  z.object({
    installationId: Uuid,
    channel: z.literal("push"),
    purpose: z.literal("staff_notices"),
    granted: z.boolean(),
    consentWordingVersion: z.enum([
      STAFF_PUSH_CONSENT_WORDING_VERSION,
      STAFF_INVITE_PUSH_CONSENT_WORDING_VERSION,
      STAFF_INVITE_ORG_PUSH_CONSENT_WORDING_VERSION,
    ]),
  }),
]);
export type RecordConsentRequest = z.infer<typeof RecordConsentRequest>;
