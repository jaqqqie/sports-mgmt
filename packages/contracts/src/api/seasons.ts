import {
  DIVISION_BASES,
  isCalendarDate,
  OFFER_DAYS_DEFAULT,
  PLACE_LIMIT_MAX,
  PLACE_LIMIT_MIN,
  SEASON_LIMITS,
  SPORTS,
  TEAM_LIMITS,
  validateDivisionFields,
} from "@sm/domain";
import { z } from "zod";
import { ChangedBy, IsoDate, IsoDateTime, SeasonStatus, Uuid } from "./common.js";
import { SeasonRegistration } from "./registrations.js";
import { TeamStaffEntry } from "./staff.js";

/** Seasons and divisions (004, contracts/api.md). This file must not import `../errors.js`. */

export const Sport = z.enum(SPORTS);
export type Sport = z.infer<typeof Sport>;
export const DivisionBasis = z.enum(DIVISION_BASES);
export type DivisionBasis = z.infer<typeof DivisionBasis>;

export const SeasonParams = z.object({ orgId: Uuid, seasonId: Uuid });
export const DivisionParams = z.object({ orgId: Uuid, seasonId: Uuid, divisionId: Uuid });

export const TeamParams = z.object({ orgId: Uuid, seasonId: Uuid, teamId: Uuid });

export const SeasonCard = z.object({
  id: Uuid,
  name: z.string(),
  sport: Sport,
  startDate: IsoDate,
  endDate: IsoDate,
  /** Computed by the API from the org's today (ADR 0013). */
  status: SeasonStatus,
  divisionCount: z.number().int().min(0),
});
export type SeasonCard = z.infer<typeof SeasonCard>;

export const SeasonsSummary = z.object({
  /** The org's today, America/Chicago. */
  today: IsoDate,
  /** Not archived; current, then upcoming, then ended; start descending within each. */
  items: z.array(SeasonCard),
  archivedCount: z.number().int().min(0),
});
export type SeasonsSummary = z.infer<typeof SeasonsSummary>;

export const ArchivedSeasonsResponse = z.object({ items: z.array(SeasonCard) });
export type ArchivedSeasonsResponse = z.infer<typeof ArchivedSeasonsResponse>;

export const Team = z.object({
  id: Uuid,
  name: z.string(),
  divisionId: Uuid,
  archived: z.object({ at: IsoDateTime, by: ChangedBy.nullable() }).nullable(),
  version: z.number().int().min(1),
  updatedAt: IsoDateTime,
  updatedBy: ChangedBy.nullable(),
  can: z.object({
    /** Rename and move: !seasonArchived && !archived. */
    edit: z.boolean(),
    archive: z.boolean(),
    /** FR-004: restore first, so false while archived. */
    delete: z.boolean(),
    restore: z.boolean(),
    /** 006: staff.manage && !seasonArchived && !archived. */
    addStaff: z.boolean(),
  }),
  /** 010: active registrations on the team; null without `registrations.read`. */
  playerCount: z.number().int().min(0).nullable(),
  /** 006: null without staff.read. Per role: head, then assistants by name, then open invites by created order. */
  staff: z.array(TeamStaffEntry).nullable(),
});
export type Team = z.infer<typeof Team>;

export const Division = z.object({
  id: Uuid,
  name: z.string(),
  basis: DivisionBasis,
  /** Grades: K = 0 … 12; ages: 3 … 19. */
  rangeFrom: z.number().int(),
  rangeTo: z.number().int(),
  weightLimitLb: z.number().int().nullable(),
  /** 009: active registrations; null without `registrations.read`. */
  registeredCount: z.number().int().min(0).nullable(),
  /** 010: active registrations placed in the division with no team; null without `registrations.read`. */
  noTeamCount: z.number().int().min(0).nullable(),
  /** 050: "Places"; null = no limit. */
  placeLimit: z.number().int().nullable().default(null),
  /** 050: active registrations plus running offers; null without `registrations.read`. */
  placesHeld: z.number().int().min(0).nullable().default(null),
  /** 050: how many wait in line; null without `registrations.read`. */
  waitingCount: z.number().int().min(0).nullable().default(null),
  version: z.number().int().min(1),
  updatedAt: IsoDateTime,
  updatedBy: ChangedBy.nullable(),
  /** Active and archived, natural name order (compareTeamNames), then id. */
  teams: z.array(Team),
  /** Active teams. */
  teamCount: z.number().int().min(0),
  archivedTeamCount: z.number().int().min(0),
  can: z.object({
    /** !seasonArchived && teams.length < 20 (archived included). */
    addTeam: z.boolean(),
    edit: z.boolean(),
    remove: z.boolean(),
  }),
});
export type Division = z.infer<typeof Division>;

/** 050: the season's waitlist switches. Version 0 = never set. */
export const WaitlistSetting = z.object({
  on: z.boolean(),
  afterClose: z.boolean(),
  offerDays: z.number().int(),
  version: z.number().int().min(0),
});
export type WaitlistSetting = z.infer<typeof WaitlistSetting>;

export const SeasonDetail = z.object({
  id: Uuid,
  organizationId: Uuid,
  name: z.string(),
  sport: Sport,
  startDate: IsoDate,
  endDate: IsoDate,
  ageAsOf: IsoDate,
  status: SeasonStatus,
  today: IsoDate,
  archived: z.object({ at: IsoDateTime, by: ChangedBy.nullable() }).nullable(),
  /** Null when not copied or the source was deleted. */
  copiedFrom: z.object({ id: Uuid, name: z.string() }).nullable(),
  version: z.number().int().min(1),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
  updatedBy: ChangedBy.nullable(),
  /** 009: null without `registrations.read`. */
  registration: SeasonRegistration.nullable(),
  /** 050 */
  waitlist: WaitlistSetting.default({
    on: true,
    afterClose: false,
    offerDays: OFFER_DAYS_DEFAULT,
    version: 0,
  }),
  /** FR-008 order: grade by rangeFrom, then age by rangeFrom, then name (case-insensitive), then id. */
  divisions: z.array(Division),
  /** Active teams in the season. */
  teamCount: z.number().int().min(0),
  limits: z.object({
    maxDivisions: z.number().int(),
    maxTeamsPerDivision: z.number().int(),
    /** 006: FR-011. */
    maxStaffPerTeam: z.number().int(),
  }),
  can: z.object({
    edit: z.boolean(),
    addDivision: z.boolean(),
    archive: z.boolean(),
    restore: z.boolean(),
    delete: z.boolean(),
  }),
});
export type SeasonDetail = z.infer<typeof SeasonDetail>;

export const EditConflict = z.object({
  changedBy: ChangedBy.nullable(),
  changedAt: IsoDateTime,
  current: SeasonDetail,
});
export type EditConflict = z.infer<typeof EditConflict>;

export const CopySource = z.object({
  id: Uuid,
  name: z.string(),
  startDate: IsoDate,
  archived: z.boolean(),
  /** Active teams of the source (archived ones aren't copied). */
  teamCount: z.number().int().min(0),
  divisions: z.array(
    Division.pick({
      name: true,
      basis: true,
      rangeFrom: true,
      rangeTo: true,
      weightLimitLb: true,
    }).extend({ teamCount: z.number().int().min(0) }),
  ),
});
export type CopySource = z.infer<typeof CopySource>;

export const CopySourcesResponse = z.object({
  /** Every season of the org (archived included) with at least one division; start desc, then name. */
  items: z.array(CopySource),
  preselectedId: Uuid.nullable(),
});
export type CopySourcesResponse = z.infer<typeof CopySourcesResponse>;

// --- Requests ---

const SeasonDate = IsoDate.refine(isCalendarDate, "invalid_date").refine(
  (d) => d >= SEASON_LIMITS.dateMin && d <= SEASON_LIMITS.dateMax,
  "out_of_range",
);

const SeasonFields = z.object({
  name: z.string().trim().min(1).max(SEASON_LIMITS.seasonNameMax),
  sport: Sport,
  startDate: SeasonDate,
  endDate: SeasonDate,
  ageAsOf: SeasonDate,
});

export const SeasonCreateRequest = SeasonFields.extend({
  /** Made by the app when the wizard opens; the same id on every retry. */
  id: Uuid,
  copyFromSeasonId: Uuid.nullable(),
  copyTeams: z.boolean().default(false),
}).superRefine((v, ctx) => {
  if (v.copyTeams && v.copyFromSeasonId === null) {
    ctx.addIssue({ code: "custom", path: ["copyTeams"], message: "needs_copy_source" });
  }
  if (v.endDate < v.startDate) {
    ctx.addIssue({ code: "custom", path: ["endDate"], message: "end_before_start" });
  }
});
export type SeasonCreateRequest = z.infer<typeof SeasonCreateRequest>;

export const SeasonUpdateRequest = SeasonFields.partial()
  .extend({ expectedVersion: z.number().int().min(1) })
  .refine(
    (v) =>
      Object.keys(v).some((k) => k !== "expectedVersion" && v[k as keyof typeof v] !== undefined),
    { message: "at_least_one_field" },
  );
export type SeasonUpdateRequest = z.infer<typeof SeasonUpdateRequest>;

export const VersionRequest = z.object({ expectedVersion: z.number().int().min(1) });
export type VersionRequest = z.infer<typeof VersionRequest>;

const DivisionFields = z.object({
  name: z.string().trim().min(1).max(SEASON_LIMITS.divisionNameMax),
  basis: DivisionBasis,
  rangeFrom: z.number().int(),
  rangeTo: z.number().int(),
  weightLimitLb: z
    .number()
    .int()
    .min(SEASON_LIMITS.weightMinLb)
    .max(SEASON_LIMITS.weightMaxLb)
    .nullable(),
  /** 050: left out = no limit on create, unchanged on update. */
  placeLimit: z.number().int().min(PLACE_LIMIT_MIN).max(PLACE_LIMIT_MAX).nullable().optional(),
});

/** Range within the basis bounds and from <= to: the domain rules, reported on the field they belong to. */
function addRangeIssues(
  v: { name?: string; basis: string; rangeFrom: number; rangeTo: number },
  ctx: z.RefinementCtx,
): void {
  const issues = validateDivisionFields({
    name: "x",
    basis: v.basis,
    rangeFrom: v.rangeFrom,
    rangeTo: v.rangeTo,
    weightLimitLb: null,
  });
  for (const field of ["basis", "rangeFrom", "rangeTo"] as const) {
    const message = issues[field];
    if (message) ctx.addIssue({ code: "custom", path: [field], message });
  }
}

export const DivisionCreateRequest = DivisionFields.extend({ id: Uuid }).superRefine(
  addRangeIssues,
);
export type DivisionCreateRequest = z.infer<typeof DivisionCreateRequest>;

export const DivisionUpdateRequest = DivisionFields.partial()
  .extend({ expectedVersion: z.number().int().min(1) })
  .superRefine((v, ctx) => {
    const changed = (
      ["name", "basis", "rangeFrom", "rangeTo", "weightLimitLb", "placeLimit"] as const
    ).some((k) => v[k] !== undefined);
    if (!changed) {
      ctx.addIssue({ code: "custom", path: [], message: "at_least_one_field" });
      return;
    }
    // basis, rangeFrom and rangeTo travel together when any of them changes.
    const range = [v.basis, v.rangeFrom, v.rangeTo];
    if (range.some((x) => x !== undefined)) {
      if (v.basis === undefined || v.rangeFrom === undefined || v.rangeTo === undefined) {
        ctx.addIssue({ code: "custom", path: ["basis"], message: "range_together" });
        return;
      }
      addRangeIssues({ basis: v.basis, rangeFrom: v.rangeFrom, rangeTo: v.rangeTo }, ctx);
    }
  });
export type DivisionUpdateRequest = z.infer<typeof DivisionUpdateRequest>;

export const TeamCreateRequest = z.object({
  /** Made when the Add team form opens; the same id on every retry. */
  id: Uuid,
  name: z.string().trim().min(1).max(TEAM_LIMITS.nameMax),
});
export type TeamCreateRequest = z.infer<typeof TeamCreateRequest>;

export const TeamUpdateRequest = z
  .object({
    expectedVersion: z.number().int().min(1),
    name: z.string().trim().min(1).max(TEAM_LIMITS.nameMax).optional(),
    divisionId: Uuid.optional(),
  })
  .refine((v) => v.name !== undefined || v.divisionId !== undefined, {
    message: "at_least_one_field",
  });
export type TeamUpdateRequest = z.infer<typeof TeamUpdateRequest>;
