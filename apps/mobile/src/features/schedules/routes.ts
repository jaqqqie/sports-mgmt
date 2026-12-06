import type { Scope } from "./scheduleApi";

const ADMIN = "/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]";
const COACH = "/(tabs)/teams/[teamId]";
const KIDS = "/(tabs)/kids/[childId]/teams/[teamId]";

type Params = Record<string, string>;
export type Where = { pathname: string; params: Params };

function base(scope: Scope): { path: string; params: Params } {
  switch (scope.kind) {
    case "admin":
      return {
        path: ADMIN,
        params: {
          orgId: scope.orgId,
          seasonId: scope.seasonId,
          divisionId: scope.divisionId,
          teamId: scope.teamId,
        },
      };
    case "teams":
      return { path: COACH, params: { teamId: scope.teamId } };
    case "guardian":
      return { path: KIDS, params: { childId: scope.childId, teamId: scope.teamId } };
  }
}

/** Where each 011 screen lives, for each of the three callers (contracts/api.md "Routes (mobile)"). */
export const where = {
  schedule: (scope: Scope): Where => {
    const b = base(scope);
    return { pathname: `${b.path}/schedule`, params: b.params };
  },
  /** Add event (admin) / Add practice (coach). */
  add: (scope: Scope): Where => {
    const b = base(scope);
    return {
      pathname: `${b.path}/${scope.kind === "teams" ? "add-practice" : "add-event"}`,
      params: b.params,
    };
  },
  event: (scope: Scope, eventId: string): Where => {
    const b = base(scope);
    return { pathname: `${b.path}/events/[eventId]`, params: { ...b.params, eventId } };
  },
  edit: (scope: Scope, eventId: string): Where => {
    const b = base(scope);
    return { pathname: `${b.path}/events/[eventId]/edit`, params: { ...b.params, eventId } };
  },
};
