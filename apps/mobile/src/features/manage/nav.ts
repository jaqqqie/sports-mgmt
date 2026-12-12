import type { RefObject } from "react";
import { where } from "@/features/schedules/routes";
import type { ResultTarget } from "./searchResults";
import type { TodoRow } from "./todoRows";

type Params = Record<string, string>;
export type Href = { pathname: string; params: Params };

/** Opens `href` in the Manage stack and remembers `opener`, so Back returns focus to it (the root owns `useReturnFocus`). */
export type Go = (opener: RefObject<unknown>, href: Href) => void;

const ORG = "/(tabs)/admin/[orgId]";
const SEASON = `${ORG}/seasons/[seasonId]`;

/** Where each control of the Manage root leads (020 spec "Navigation and focus contract"); every page is today's. */
export const to = {
  coachTeam: (teamId: string, section?: "roster"): Href => ({
    pathname: "/(tabs)/admin/teams/[teamId]",
    params: section ? { teamId, section } : { teamId },
  }),
  coachSchedule: (teamId: string): Href => where.schedule({ kind: "teams", teamId }),
  teamChat: (teamId: string): Href => ({
    pathname: "/(tabs)/admin/teams/[teamId]/chat",
    params: { teamId },
  }),
  org: (orgId: string, section?: "admins"): Href => ({
    pathname: ORG,
    params: section ? { orgId, section } : { orgId },
  }),
  staff: (orgId: string): Href => ({ pathname: `${ORG}/staff`, params: { orgId } }),
  league: (leagueId: string): Href => ({
    pathname: "/(tabs)/admin/league/[leagueId]",
    params: { leagueId },
  }),
  todo: (row: TodoRow): Href => {
    switch (row.kind) {
      case "signups":
        return {
          pathname: `${SEASON}/registrations`,
          params: { orgId: row.orgId, seasonId: row.seasonId },
        };
      case "confirm":
        return {
          pathname: `${ORG}/confirm/[inviteId]`,
          params: { orgId: row.orgId, inviteId: row.inviteId },
        };
      case "staffInvites":
        return to.staff(row.orgId);
    }
  },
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
