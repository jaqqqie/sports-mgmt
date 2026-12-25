import { z } from "zod";
import { IsoDateTime, Name, PhoneE164, Uuid } from "./common.js";

export const Profile = z.object({
  firstName: z.string(),
  lastName: z.string(),
  phone: PhoneE164,
  ageConfirmedAt: IsoDateTime,
});
export type Profile = z.infer<typeof Profile>;

export const MeResponse = z.object({
  authUserId: Uuid,
  email: z.string(),
  profile: Profile.nullable(),
  /** Orgs in the caller's Admin area (002; research R4). */
  admin: z.object({
    orgCount: z.number().int().min(0),
    /** 008b: leagues where I hold a league-area permission. */
    leagueCount: z.number().int().min(0),
    /** 007: I hold an active membership in an admin role (one that can manage staff) in some org. Admin updates go only to these. */
    receivesUpdates: z.boolean(),
  }),
  /** 006: `count` = my active team assignments with own_teams.read. */
  teams: z.object({
    count: z.number().int().min(0),
    /** 007: orgs where I hold an active NON-ADMIN role (team or org-wide). Was: team-scoped roles only. Drives Account's Staff notices toggle. */
    memberOrgCount: z.number().int().min(0),
  }),
});
export type MeResponse = z.infer<typeof MeResponse>;

export const AGE_ATTESTATION_VERSION = "age18.v1";

/** 058: the version of the terms wording (both sheets and the checkbox sentence) an adult agrees to. */
export const TERMS_VERSION = "account.terms.placeholder.v1";
export const ACCEPTED_TERMS_VERSIONS = [TERMS_VERSION] as const;
export const AcceptTermsRequest = z.object({ version: z.enum(ACCEPTED_TERMS_VERSIONS) });
export type AcceptTermsRequest = z.infer<typeof AcceptTermsRequest>;

export const CreateProfileRequest = z.object({
  firstName: Name,
  lastName: Name,
  phone: PhoneE164,
  isAdult: z.literal(true),
  ageAttestationVersion: z.literal(AGE_ATTESTATION_VERSION),
});
export type CreateProfileRequest = z.infer<typeof CreateProfileRequest>;

export const ProfileResponse = z.object({ profile: Profile });
export type ProfileResponse = z.infer<typeof ProfileResponse>;

export const UpdateMeRequest = z
  .object({
    firstName: Name.optional(),
    lastName: Name.optional(),
    phone: PhoneE164.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "at least one field" });
export type UpdateMeRequest = z.infer<typeof UpdateMeRequest>;
