import { ACCEPTED_SHARING_VERSIONS, DIVISION_BASES, SCHOOL_GRADES, SPORTS } from "@sm/domain";
import { z } from "zod";
import { ChangedBy, IsoDate, IsoDateTime, Uuid } from "./common.js";
import { RegisterDetails, RegistrationDetails, SignupItemKey } from "./details.js";
import { ChildRegistrationFee, LinkFee } from "./fees.js";
import { SignUpWaiver, WaiverSignatures } from "./waivers.js";

/**
 * Registration (009, contracts/api.md). Imports only `common.ts`: `seasons.ts` imports this file for
 * `SeasonRegistration`, so `Sport` and `DivisionBasis` are rebuilt here from `@sm/domain` (same members).
 */
const Sport = z.enum(SPORTS);
const DivisionBasis = z.enum(DIVISION_BASES);

/** The code is 22 base64url characters (`randomBytes(16)`); `links.ts` reuses this one definition. */
export const REGISTRATION_CODE_RE = /^[A-Za-z0-9_-]{22}$/;
export const RegistrationCode = z.string().regex(REGISTRATION_CODE_RE);
export const SchoolGrade = z.enum(SCHOOL_GRADES);
export type SchoolGrade = z.infer<typeof SchoolGrade>;
export const SharingWordingVersion = z.enum(ACCEPTED_SHARING_VERSIONS);

export const RegistrationDivision = z.object({
  id: Uuid,
  name: z.string(),
  basis: DivisionBasis,
  rangeFrom: z.number().int(),
  rangeTo: z.number().int(),
  weightLimitLb: z.number().int().nullable(),
});
export type RegistrationDivision = z.infer<typeof RegistrationDivision>;

/** 050: what the sign-up page says about a division's places. */
export const LinkPlaces = z.object({
  /** Places left, only when five or fewer and not full. */
  left: z.number().int().min(1).max(5).nullable(),
  /** No sign-up here: taken, someone is waiting, or sign-ups have closed. */
  full: z.boolean(),
  /** How many wait in line; only when full. */
  waiting: z.number().int().min(0).nullable(),
});
export type LinkPlaces = z.infer<typeof LinkPlaces>;
/** An older API sends no `places`: the division takes sign-ups. */
export const LinkDivision = RegistrationDivision.extend({
  places: LinkPlaces.default({ left: null, full: false, waiting: null }),
});
export type LinkDivision = z.infer<typeof LinkDivision>;
/** 050: the child's waitlist entry in this season. */
export const LinkWaitlist = z.object({
  entryId: Uuid,
  divisionId: Uuid,
  divisionName: z.string(),
  /** null while an offer is running. */
  position: z.number().int().min(1).nullable(),
  /** The offer's last day; null when there is no running offer. */
  offerUntil: IsoDate.nullable(),
});
export type LinkWaitlist = z.infer<typeof LinkWaitlist>;

// --- Guardian side ---
export const RegistrationLinkLookupRequest = z.object({ code: RegistrationCode });
export const LinkGuardian = z.object({
  firstName: z.string(),
  lastName: z.string(),
  isMe: z.boolean(),
});
export const LinkChild = z.object({
  id: Uuid,
  firstName: z.string(),
  lastName: z.string(),
  preferredName: z.string().nullable(),
  /** Whole years on the season's "as of" date, from the child's birth date (the date itself is not sent). */
  ageOnAsOf: z.number().int().min(0),
  /** The child's active registration in this season, or null. divisionName null = "Needs a division". */
  registration: z.object({ divisionName: z.string().nullable() }).nullable(),
  /** Current guardians, for the "what the org will see" lines (FR-007). */
  guardians: z.array(LinkGuardian).min(1),
  /** 050 */
  waitlist: LinkWaitlist.nullable().default(null),
});
export type LinkChild = z.infer<typeof LinkChild>;
export const RegistrationLinkPage = z.discriminatedUnion("state", [
  z.object({ state: z.literal("invalid") }),
  z.object({ state: z.literal("closed"), orgName: z.string(), seasonName: z.string() }),
  z.object({ state: z.literal("not_open"), orgName: z.string(), seasonName: z.string() }),
  z.object({
    state: z.literal("open"),
    orgName: z.string(),
    season: z.object({
      name: z.string(),
      sport: Sport,
      startDate: IsoDate,
      endDate: IsoDate,
      ageAsOf: IsoDate,
    }),
    closeDate: IsoDate.nullable(),
    /** FR-008 order (compareDivisions). */
    divisions: z.array(LinkDivision).min(1),
    /** 050: true when the page is open only to join the line or to accept an offer. */
    signUpsClosed: z.boolean().default(false),
    /** 050: a full division can be joined. */
    waitlistOpen: z.boolean().default(false),
    /** My active children, by first name, last name, id. [] when I have none. */
    children: z.array(LinkChild),
    /** 013: null = no fee set. */
    fee: LinkFee.nullable(),
    /** 047: what this season asks, the always-asked items included. */
    questions: z.object({ version: z.number().int().min(0), items: z.array(SignupItemKey) }),
    /** 049: the papers to read and sign, in WAIVER_KINDS order. */
    waivers: z.array(SignUpWaiver),
  }),
]);
export type RegistrationLinkPage = z.infer<typeof RegistrationLinkPage>;

export const RegisterRequest = z.object({
  /** Made when the form opens; the same on every retry (ADR 0014). */
  id: Uuid,
  code: RegistrationCode,
  childId: Uuid,
  grade: SchoolGrade,
  /** null = "Not sure: let <org> choose" (saved as Needs a division). */
  divisionId: Uuid.nullable(),
  sharingWordingVersion: SharingWordingVersion,
  /** 047: required with wording version 3, refused with an earlier one (the database checks). */
  details: RegisterDetails.optional(),
  /** 049: one answer for each of the season's waivers; left out when it has none. */
  signatures: WaiverSignatures.optional(),
});
export type RegisterRequest = z.infer<typeof RegisterRequest>;
export const RegisterResponse = z.object({ registrationId: Uuid, childId: Uuid });
export type RegisterResponse = z.infer<typeof RegisterResponse>;

/** Guardian view of the child's team (FR-013). Here, not in `rosters.ts`, which imports this file. */
export const ChildTeamStaffGroup = z.object({
  /** From role data (never a role key): "Coach" / "Coaches". */
  label: z.string(),
  pluralLabel: z.string(),
  /** Head first, then by first and last name. */
  people: z.array(z.object({ firstName: z.string(), lastName: z.string(), isHead: z.boolean() })),
});
export type ChildTeamStaffGroup = z.infer<typeof ChildTeamStaffGroup>;
export const ChildTeam = z.object({
  name: z.string(),
  /** By role sort order; [] when the team has no staff. */
  staffGroups: z.array(ChildTeamStaffGroup),
});
export type ChildTeam = z.infer<typeof ChildTeam>;

export const ChildRegistration = z.object({
  id: Uuid,
  seasonName: z.string(),
  orgName: z.string(),
  /** null = Needs a division. */
  division: z.object({ name: z.string() }).nullable(),
  registeredBy: z.object({ name: z.string(), isMe: z.boolean() }),
  registeredAt: IsoDateTime,
  seasonStartDate: IsoDate,
  /** org today < seasonStartDate (America/Chicago, computed by the API). */
  can: z.object({ withdraw: z.boolean() }),
  /** 010: null = on no team. */
  team: ChildTeam.nullable(),
  /** 013: null = no fee and no payment. */
  fee: ChildRegistrationFee.nullable(),
});
export type ChildRegistration = z.infer<typeof ChildRegistration>;
/** 050: a live waitlist entry on the child's page. */
export const ChildWaitlistEntry = z.object({
  entryId: Uuid,
  seasonName: z.string(),
  orgName: z.string(),
  divisionName: z.string(),
  joinedAt: IsoDateTime,
  joinedBy: z.object({ name: z.string(), isMe: z.boolean() }),
  /** null while an offer is running. */
  position: z.number().int().min(1).nullable(),
  offerUntil: IsoDate.nullable(),
  /** The season's sign-up code, for "Finish sign-up". */
  code: RegistrationCode,
});
export type ChildWaitlistEntry = z.infer<typeof ChildWaitlistEntry>;
export const ChildRegistrationsResponse = z.object({
  /** Newest season first. */
  items: z.array(ChildRegistration),
  /** 049: ended sign-ups that signed waivers: the family keeps those records. */
  endedSigned: z
    .array(z.object({ registrationId: Uuid, seasonName: z.string(), orgName: z.string() }))
    .default([]),
  /** 050 */
  waitlist: z.array(ChildWaitlistEntry).default([]),
});
export type ChildRegistrationsResponse = z.infer<typeof ChildRegistrationsResponse>;
export const ChildRegistrationParams = z.object({ childId: Uuid, registrationId: Uuid });

// --- Admin side ---
export const SeasonRegistration = z.object({
  state: z.enum(["not_opened", "open", "closed"]),
  /** Why it is closed; null unless state = closed. */
  closedReason: z.enum(["admin", "close_date", "season_ended", "season_archived"]).nullable(),
  closeDate: IsoDate.nullable(),
  /** The share link (`buildRegistrationUrl`); null until first opened. */
  link: z.string().nullable(),
  /** "Register for <org> <season>" (FR-003); null until first opened. */
  shareLine: z.string().nullable(),
  registeredCount: z.number().int().min(0),
  needsDivisionCount: z.number().int().min(0),
  /** registration_window.version; null when never opened (send it back as expectedVersion). */
  version: z.number().int().min(1).nullable(),
  updatedAt: IsoDateTime.nullable(),
  updatedBy: ChangedBy.nullable(),
  can: z.object({
    /** manage && state !== open && season not archived, not ended, has a division. */
    open: z.boolean(),
    /** manage && state === open. */
    close: z.boolean(),
    changeCloseDate: z.boolean(),
    /** read && state === open. */
    share: z.boolean(),
    /** read && (state !== not_opened || registeredCount > 0). */
    seeRegistrations: z.boolean(),
  }),
});
export type SeasonRegistration = z.infer<typeof SeasonRegistration>;

export const OpenRegistrationRequest = z.object({
  expectedVersion: z.number().int().min(1).nullable(),
  closeDate: IsoDate.nullable(),
});
export type OpenRegistrationRequest = z.infer<typeof OpenRegistrationRequest>;
export const WindowVersionRequest = z.object({
  expectedVersion: z.number().int().min(1).nullable(),
});
export type WindowVersionRequest = z.infer<typeof WindowVersionRequest>;
export const RegistrationCloseDateRequest = z.object({
  expectedVersion: z.number().int().min(1),
  closeDate: IsoDate.nullable(),
});
export type RegistrationCloseDateRequest = z.infer<typeof RegistrationCloseDateRequest>;

export const RegistrationRow = z.object({
  id: Uuid,
  child: z.object({ firstName: z.string(), lastName: z.string() }),
  grade: SchoolGrade,
  guardianNames: z.array(z.string()),
  registeredAt: IsoDateTime,
  /** isOutsideRange(current division range, grade, age on as-of); false in Needs a division. */
  outsideRange: z.boolean(),
  /** 010: null = no team. */
  team: z.object({ id: Uuid, name: z.string() }).nullable(),
});
export type RegistrationRow = z.infer<typeof RegistrationRow>;
export const SeasonRegistrationsResponse = z.object({
  season: z.object({ id: Uuid, name: z.string(), ageAsOf: IsoDate }),
  orgName: z.string(),
  /** Newest first. */
  needsDivision: z.array(RegistrationRow),
  /** Every division of the season in FR-008 order (empty ones too), rows newest first. */
  divisions: z.array(
    z.object({
      division: RegistrationDivision,
      rows: z.array(RegistrationRow),
      /** 010: active registrations placed in this division with no team. */
      noTeamCount: z.number().int().min(0),
    }),
  ),
  total: z.number().int().min(0),
  /** 010: needsDivision.length + every placed row with no team. */
  noTeamTotal: z.number().int().min(0),
});
export type SeasonRegistrationsResponse = z.infer<typeof SeasonRegistrationsResponse>;
export const RegistrationParams = z.object({ orgId: Uuid, seasonId: Uuid, registrationId: Uuid });

export const RegistrationDetail = z.object({
  id: Uuid,
  version: z.number().int().min(1),
  season: z.object({ id: Uuid, name: z.string(), ageAsOf: IsoDate, archived: z.boolean() }),
  orgName: z.string(),
  child: z.object({
    firstName: z.string(),
    lastName: z.string(),
    dateOfBirth: IsoDate,
    ageOnAsOf: z.number().int().min(0),
  }),
  grade: SchoolGrade,
  division: RegistrationDivision.nullable(),
  outsideRange: z.boolean(),
  /** 010: null = no team. */
  team: z.object({ id: Uuid, name: z.string() }).nullable(),
  /** 010: active teams of the current division, compareTeamNames order; [] in Needs a division. */
  teamChoices: z.array(
    z.object({ id: Uuid, name: z.string(), playerCount: z.number().int().min(0) }),
  ),
  /** recommendDivisions(...) over the season's divisions, FR-008 order. */
  recommended: z.array(z.object({ id: Uuid, name: z.string() })),
  guardians: z.array(
    z.object({
      id: Uuid,
      firstName: z.string(),
      lastName: z.string(),
      /** E.164; the app formats it with @sm/domain phone helpers. */
      phone: z.string(),
      email: z.string().nullable(),
      isRegistrant: z.boolean(),
    }),
  ),
  registeredBy: z.object({ name: z.string(), isMe: z.boolean() }),
  registeredAt: IsoDateTime,
  /** For the place/move picker, FR-008 order. */
  divisions: z.array(z.object({ id: Uuid, name: z.string() })),
  updatedAt: IsoDateTime,
  updatedBy: ChangedBy.nullable(),
  can: z.object({
    place: z.boolean(),
    remove: z.boolean(),
    /** 010: rosters.manage && !season.archived && division !== null. */
    setTeam: z.boolean(),
    /** 047. */
    openPrivate: z.boolean(),
    hideAddress: z.boolean(),
    /** 049: registration_details.read, also after `details` has closed: the club keeps seeing signatures. */
    seeWaivers: z.boolean(),
  }),
  /** 047: null = nothing shared (an earlier sign-up), not allowed, or 30 days past the season. */
  details: RegistrationDetails.nullable(),
});
export type RegistrationDetail = z.infer<typeof RegistrationDetail>;
export const PlaceRegistrationRequest = z.object({
  expectedVersion: z.number().int().min(1),
  divisionId: Uuid,
  /** 050: the admin confirmed going over the division's limit. */
  overLimit: z.boolean().optional(),
});
export type PlaceRegistrationRequest = z.infer<typeof PlaceRegistrationRequest>;
