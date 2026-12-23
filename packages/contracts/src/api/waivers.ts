import {
  ACCEPTED_WAIVER_VERSIONS,
  EQUIPMENT_MAX_CENTS,
  EQUIPMENT_MIN_CENTS,
  WAIVER_KINDS,
} from "@sm/domain";
import { z } from "zod";
import { IsoDateTime, Uuid } from "./common.js";

/** Signed waivers (049, ADR 0031). PDFs travel as raw `application/pdf`, not JSON. Names typed here are never logged. */
export const WaiverKind = z.enum(WAIVER_KINDS);

/** A paper a season asks to be signed, as the sign-up page shows it. */
export const SignUpWaiver = z.object({
  kind: WaiverKind,
  fileId: Uuid,
  name: z.string(),
  byteSize: z.number().int(),
  /** This club asks for the child's signature on this paper. */
  childSigns: z.boolean(),
  /** `equipment` only. */
  amountCents: z.number().int().nullable(),
});
export type SignUpWaiver = z.infer<typeof SignUpWaiver>;

// --- Guardian side ---
export const OpenWaiverRequest = z.object({ code: z.string().max(100), fileId: Uuid });
export type OpenWaiverRequest = z.infer<typeof OpenWaiverRequest>;

/** What the parent was shown goes back with each answer: the database refuses it once the club has changed it. */
export const WaiverAnswer = z.strictObject({
  kind: WaiverKind,
  fileId: Uuid,
  childAsked: z.boolean(),
  amountCents: z.number().int().nullable(),
  /** `declined`: `photo` only. */
  answer: z.enum(["signed", "declined"]),
  typedName: z.string().max(200).nullable(),
  childTypedName: z.string().max(200).nullable(),
  childTooYoung: z.boolean(),
});
export type WaiverAnswer = z.infer<typeof WaiverAnswer>;
export const WaiverSignatures = z.strictObject({
  wordingVersion: z.enum(ACCEPTED_WAIVER_VERSIONS),
  papers: z.array(WaiverAnswer).max(WAIVER_KINDS.length),
});
export type WaiverSignatures = z.infer<typeof WaiverSignatures>;

export const SignedPaper = z.object({
  kind: WaiverKind,
  answer: z.enum(["signed", "declined"]),
  fileName: z.string(),
  typedName: z.string().nullable(),
  childTypedName: z.string().nullable(),
  childTooYoung: z.boolean(),
  amountCents: z.number().int().nullable(),
  /** The names at signing. */
  childName: z.string(),
  signerName: z.string(),
  openedAt: IsoDateTime.nullable(),
  signedAt: IsoDateTime,
  wordingVersion: z.string(),
  sha256: z.string(),
});
export type SignedPaper = z.infer<typeof SignedPaper>;
export const SignedPapersResponse = z.object({ papers: z.array(SignedPaper) });
export type SignedPapersResponse = z.infer<typeof SignedPapersResponse>;
export const ChildWaiverParams = z.object({
  childId: Uuid,
  registrationId: Uuid,
  kind: WaiverKind,
});

// --- Admin side ---
export const WaiverFileParams = z.object({ orgId: Uuid, fileId: Uuid });
export const WaiverFileResponse = z.object({ fileId: Uuid });
export type WaiverFileResponse = z.infer<typeof WaiverFileResponse>;

export const SeasonWaiver = SignUpWaiver.extend({
  version: z.number().int().min(1),
  updatedAt: IsoDateTime,
});
export type SeasonWaiver = z.infer<typeof SeasonWaiver>;
export const SeasonWaivers = z.object({ seasonName: z.string(), waivers: z.array(SeasonWaiver) });
export type SeasonWaivers = z.infer<typeof SeasonWaivers>;
export const SeasonWaiverParams = z.object({ orgId: Uuid, seasonId: Uuid, kind: WaiverKind });
export const SetSeasonWaiverRequest = z.object({
  /** 0: the season has none of this kind yet. */
  expectedVersion: z.number().int().min(0),
  fileId: Uuid,
  childSigns: z.boolean(),
  amountCents: z.number().int().min(EQUIPMENT_MIN_CENTS).max(EQUIPMENT_MAX_CENTS).nullable(),
});
export type SetSeasonWaiverRequest = z.infer<typeof SetSeasonWaiverRequest>;
export const RemoveSeasonWaiverQuery = z.object({
  expectedVersion: z.coerce.number().int().min(1),
});

export const SeasonSignaturesResponse = z.object({
  signUps: z.array(
    z.object({
      registrationId: Uuid,
      childName: z.string(),
      status: z.enum(["active", "withdrawn", "removed"]),
      papers: z.array(
        z.object({
          kind: WaiverKind,
          answer: z.enum(["signed", "declined"]),
          childSigned: z.enum(["typed", "too_young"]).nullable(),
          /** The season still uses the PDF that was signed. */
          current: z.boolean(),
          signedAt: IsoDateTime,
        }),
      ),
    }),
  ),
});
export type SeasonSignaturesResponse = z.infer<typeof SeasonSignaturesResponse>;
export const ClubSignedPaper = SignedPaper.extend({ signerEmail: z.string().nullable() });
export type ClubSignedPaper = z.infer<typeof ClubSignedPaper>;
export const ClubSignedPapersResponse = z.object({ papers: z.array(ClubSignedPaper) });
export type ClubSignedPapersResponse = z.infer<typeof ClubSignedPapersResponse>;
export const RegistrationWaiverParams = z.object({
  orgId: Uuid,
  seasonId: Uuid,
  registrationId: Uuid,
  kind: WaiverKind,
});
