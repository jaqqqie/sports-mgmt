import { z } from "zod";
import { Uuid } from "./common.js";

export const PUSH_CONSENT_WORDING_VERSION = "push.guardian_notices.v2";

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

/** 026: v3 drops the second sign-in step from the wording; v2 consents stay valid (v2 named more). */
export const ADMIN_PUSH_CONSENT_WORDING_VERSION = "push.admin_notices.v3";

export const STAFF_PUSH_CONSENT_WORDING_VERSION = "push.staff_notices.v3";
/** Asked on the invite acceptance screen (D19). */
export const STAFF_INVITE_PUSH_CONSENT_WORDING_VERSION = "push.staff_notices.invite.v3";
/** 007: asked on accepting an org-wide non-admin role (registrar, treasurer). */
export const STAFF_INVITE_ORG_PUSH_CONSENT_WORDING_VERSION = "push.staff_notices.invite_org.v2";

/** 011: the wording versions that cover schedule pushes; the same list as `app.notice_wordings`. */
export const SCHEDULE_PUSH_WORDINGS = [
  "push.staff_notices.v2",
  "push.staff_notices.invite.v2",
  "push.staff_notices.v3",
  "push.staff_notices.invite.v3",
] as const;

/** 012: the wording versions that cover chat pushes, per purpose; the same lists as `app.chat_push_wordings`. */
export const CHAT_PUSH_WORDINGS = {
  guardian_notices: ["push.guardian_notices.v2"],
  staff_notices: ["push.staff_notices.v3", "push.staff_notices.invite.v3"],
  admin_notices: ["push.admin_notices.v2", "push.admin_notices.v3"],
} as const;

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
    /** v3 (026) is current; v2 is still taken from app builds made before 026 (the database accepts both). */
    consentWordingVersion: z.enum(["push.admin_notices.v2", ADMIN_PUSH_CONSENT_WORDING_VERSION]),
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
