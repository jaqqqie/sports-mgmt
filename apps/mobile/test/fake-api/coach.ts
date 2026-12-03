/**
 * /v1/teams* handlers for the fake API (contracts/api.md "Coach routes", 006). World: `FakeWorld.coach`
 * `{ teams: MyTeamsResponse; details: Record<teamId, CoachTeamDetail> }`, stored as the service would answer them.
 * A team without a `details` entry answers 404 (not one of mine now). `me.teams` is the test's to set; step down does not
 * change it (the Teams tab stays until the next `me` load).
 */
import { type MyTeamsResponse, StepDownRequest } from "@sm/contracts";
import { fail, ok, type RouteTable } from "./engine";
import { validation } from "./seasons";

const EMPTY: MyTeamsResponse = { orgs: [] };

export function installCoach(t: RouteTable): void {
  t.route("GET", "/v1/teams", ({ world }) => ok(world.coach?.teams ?? EMPTY));

  t.route("GET", "/v1/teams/:teamId", ({ world, params }) => {
    const detail = world.coach?.details[params.teamId as string];
    return detail ? ok(detail) : fail(404, "not_found");
  });

  t.route("POST", "/v1/teams/:teamId/step-down", ({ world, params, body }) => {
    const teamId = params.teamId as string;
    const coach = world.coach;
    const detail = coach?.details[teamId];
    if (!coach || !detail) return fail(404, "not_found");
    const parsed = StepDownRequest.safeParse(body);
    if (!parsed.success) return validation(parsed.error.issues);
    if (
      parsed.data.assignmentId !== detail.me.assignmentId ||
      parsed.data.expectedVersion !== detail.me.version
    )
      return fail(409, "edit_conflict"); // no `current`: the app refetches
    const { [teamId]: _left, ...details } = coach.details;
    const teams: MyTeamsResponse = {
      orgs: coach.teams.orgs.map((o) => ({
        ...o,
        seasons: o.seasons
          .map((s) => ({ ...s, teams: s.teams.filter((x) => x.teamId !== teamId) }))
          .filter((s) => s.teams.length > 0),
      })),
    };
    world.coach = { teams, details };
    return ok(teams);
  });
}
