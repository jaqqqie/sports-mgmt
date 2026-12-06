import { z } from "zod";
import { IsoDate, IsoDateTime, Uuid } from "./common.js";
import { SchoolGrade } from "./registrations.js";

/**
 * Rosters (010, specs/010-rosters/contracts/api.md). `ChildTeam` and `ChildTeamStaffGroup` live in
 * `registrations.ts` (`ChildRegistration.team` uses them; this file imports `registrations.ts`, so the
 * other direction would be an import cycle).
 */
export const ROSTER_ADD_MAX = 500; // configured per save, not a roster size limit (research R10); not measured

export const RosterPlayer = z.object({
  registrationId: Uuid,
  /** The registration's version: send it back as expectedVersion. */
  version: z.number().int().min(1),
  child: z.object({ firstName: z.string(), lastName: z.string() }),
  grade: SchoolGrade,
  /** Whole years on the season's as-of date (app.age_on); the birth date is not sent. */
  ageOnAsOf: z.number().int().min(0),
  registeredAt: IsoDateTime,
  /** isOutsideRange(division, grade, ageOnAsOf) (009). */
  outsideRange: z.boolean(),
  /** null = no team. */
  teamId: Uuid.nullable(),
});
export type RosterPlayer = z.infer<typeof RosterPlayer>;
export const RosterTeam = z.object({
  id: Uuid,
  name: z.string(),
  archived: z.boolean(),
  playerCount: z.number().int().min(0),
});
export type RosterTeam = z.infer<typeof RosterTeam>;
export const DivisionRoster = z.object({
  season: z.object({ id: Uuid, name: z.string(), ageAsOf: IsoDate, archived: z.boolean() }),
  orgName: z.string(),
  division: z.object({ id: Uuid, name: z.string() }),
  /** Every team of the division, archived included, compareTeamNames order (005). */
  teams: z.array(RosterTeam),
  /** Every active registration placed in the division, by last name, first name (case-insensitive), then id. */
  players: z.array(RosterPlayer),
  /** Active registrations placed in this division with no team (app.season_roster_counts). */
  noTeamCount: z.number().int().min(0),
  /** Active registrations of the season with no division (the picker's footer line; app.season_roster_counts). */
  needsDivisionCount: z.number().int().min(0),
  /** manage: rosters.manage held && season not archived (per-team archived is on RosterTeam). */
  can: z.object({ manage: z.boolean() }),
});
export type DivisionRoster = z.infer<typeof DivisionRoster>;
export const DivisionRosterParams = z.object({ orgId: Uuid, seasonId: Uuid, divisionId: Uuid });

export const AddPlayersRequest = z.object({
  items: z
    .array(
      z.object({ registrationId: Uuid, expectedVersion: z.number().int().min(1).max(2147483647) }),
    )
    .min(1)
    .max(ROSTER_ADD_MAX)
    .refine(
      (xs) => new Set(xs.map((x) => x.registrationId)).size === xs.length,
      "duplicate registrationId",
    ),
});
export type AddPlayersRequest = z.infer<typeof AddPlayersRequest>;

/** The save's per-row outcome from app.add_registrations_to_team; the announcement is built from it, not from the ticks. */
export const AddPlayersResponse = DivisionRoster.extend({
  result: z.object({
    added: z.number().int().min(0),
    moved: z.number().int().min(0),
    unchanged: z.number().int().min(0),
  }),
});
export type AddPlayersResponse = z.infer<typeof AddPlayersResponse>;

export const SetTeamRequest = z.object({
  expectedVersion: z.number().int().min(1).max(2147483647),
  /** null = No team (take off). */
  teamId: Uuid.nullable(),
});
export type SetTeamRequest = z.infer<typeof SetTeamRequest>;
export const SetTeamResponse = z.object({
  version: z.number().int().min(1),
  team: z.object({ id: Uuid, name: z.string() }).nullable(),
});
export type SetTeamResponse = z.infer<typeof SetTeamResponse>;

/** Coach roster row (FR-012): exactly these four fields. strictObject so a fifth key fails the API's own test parse. */
export const CoachRosterPlayer = z.strictObject({
  firstName: z.string(),
  lastName: z.string(),
  grade: SchoolGrade,
  ageOnAsOf: z.number().int().min(0),
});
export type CoachRosterPlayer = z.infer<typeof CoachRosterPlayer>;
export const CoachRoster = z.object({ players: z.array(CoachRosterPlayer) });
export type CoachRoster = z.infer<typeof CoachRoster>;
