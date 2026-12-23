import type { RefObject } from "react";
import { where } from "@/features/schedules/routes";
import type { ResultTarget } from "./searchResults";

type Params = Record<string, string>;
export type Href = { pathname: string; params: Params };

/** Opens `href` in this stack and remembers `opener`, so Back returns focus to it (the screen owns `useReturnFocus`). */
export type Go = (opener: RefObject<unknown>, href: Href) => void;

const ORG = "/(tabs)/admin/[orgId]";
const SEASON = `${ORG}/seasons/[seasonId]`;

/** Where the controls of admin mode's first pages and of My teams lead (020, 038). */
export const to = {
  coachTeam: (teamId: string, section?: "roster"): Href => ({
    pathname: "/(tabs)/teams/[teamId]",
    params: section ? { teamId, section } : { teamId },
  }),
  emergency: (): Href => ({ pathname: "/emergency", params: {} }),
  coachSchedule: (teamId: string): Href => where.schedule({ kind: "teams", teamId }),
  teamChat: (teamId: string): Href => ({
    pathname: "/(tabs)/teams/[teamId]/chat",
    params: { teamId },
  }),
  org: (orgId: string, section?: "admins"): Href => ({
    pathname: ORG,
    params: section ? { orgId, section } : { orgId },
  }),
  /** Admin mode's first pages (People, Sign-ups, Teams): opened from the Season screen they are the tabs themselves. */
  staff: (orgId: string, view?: "team"): Href => ({
    pathname: `${ORG}/staff`,
    params: view ? { orgId, view } : { orgId },
  }),
  signUps: (orgId: string, seasonId: string, filter?: "none"): Href => ({
    pathname: `${SEASON}/registrations`,
    params: filter ? { orgId, seasonId, filter } : { orgId, seasonId },
  }),
  teams: (orgId: string, seasonId: string): Href => ({
    pathname: `${SEASON}/teams`,
    params: { orgId, seasonId },
  }),
  league: (leagueId: string): Href => ({
    pathname: "/(tabs)/admin/league/[leagueId]",
    params: { leagueId },
  }),
  /** 046: "Who can find us". */
  listing: (orgId: string): Href => ({ pathname: `${ORG}/listing`, params: { orgId } }),
  newSeason: (orgId: string): Href => ({ pathname: `${ORG}/seasons/new`, params: { orgId } }),
  activity: (orgId: string): Href => ({ pathname: `${ORG}/activity`, params: { orgId } }),
  /** The season page (its cards: registration, fees, schedule, divisions; edit, archive, delete). `fees`: opened at the Fees card. */
  season: (orgId: string, seasonId: string, focus?: "fees"): Href => ({
    pathname: SEASON,
    params: focus ? { orgId, seasonId, focus } : { orgId, seasonId },
  }),
  editSeason: (orgId: string, seasonId: string): Href => ({
    pathname: `${SEASON}/edit`,
    params: { orgId, seasonId },
  }),
  seasonSchedule: (orgId: string, seasonId: string): Href => ({
    pathname: `${SEASON}/schedule`,
    params: { orgId, seasonId },
  }),
  waitlist: (orgId: string, seasonId: string): Href => ({
    pathname: `${SEASON}/waitlist`,
    params: { orgId, seasonId },
  }),
  payments: (orgId: string, seasonId: string): Href => ({
    pathname: `${SEASON}/payments`,
    params: { orgId, seasonId },
  }),
  newDivision: (orgId: string, seasonId: string): Href => ({
    pathname: `${SEASON}/divisions/new`,
    params: { orgId, seasonId },
  }),
  division: (orgId: string, seasonId: string, divisionId: string): Href => ({
    pathname: `${SEASON}/divisions/[divisionId]`,
    params: { orgId, seasonId, divisionId },
  }),
  result: (t: ResultTarget): Href => {
    switch (t.kind) {
      case "registration":
        return {
          pathname: `${SEASON}/registrations/[registrationId]`,
          params: { orgId: t.orgId, seasonId: t.seasonId, registrationId: t.registrationId },
        };
      case "adminTeam":
        return {
          pathname: `${SEASON}/divisions/[divisionId]/teams/[teamId]`,
          params: {
            orgId: t.orgId,
            seasonId: t.seasonId,
            divisionId: t.divisionId,
            teamId: t.teamId,
          },
        };
      case "coachTeam":
        return to.coachTeam(t.teamId);
    }
  },
};
