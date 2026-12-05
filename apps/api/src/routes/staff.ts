import {
  MembershipParams,
  OrgIdParams,
  PersonParams,
  RemoveFromStaffRequest,
  RemovePersonFromStaffRequest,
  StaffAssignmentParams,
  StaffAssignRequest,
  StaffPositionRequest,
  StaffQuery,
  TeamParams,
  VersionRequest,
} from "@sm/contracts";
import { Hono } from "hono";
import type { AppEnv } from "../context.js";
import { asCaller } from "../db/as-user.js";
import { requirePermission } from "../db/queries/authz.js";
import { orgToday, requireSeasonInOrg, seasonDetailOrGone } from "../db/queries/seasons.js";
import {
  assignStaff,
  listRoles,
  removeFromStaff,
  removePersonFromStaff,
  requireAssignmentOnTeam,
  setStaffPosition,
  staffMember,
  staffPage,
  unassignStaff,
} from "../db/queries/staff.js";
import { requireTeamInSeason } from "../db/queries/teams.js";
import type { AppDeps } from "../deps.js";
import { linksOf } from "../links/config.js";
import { ApiProblem, parseJson, parseWith } from "../middleware/errors.js";
import { withConflict, withPersonConflict } from "./withConflict.js";

/**
 * contracts/api.md "Staff routes". Reads open `staff.read`; writes open `staff.manage`; the commands repeat the gate
 * and decide every rule under the org lock. Staff writes on a team sit under the season path as 005's team routes:
 * the team must be of that season (410), the assignment on that team (410). Every team answer is the whole
 * `SeasonDetail`. The staff person is notified by the command; the dispatcher is kicked after the commit.
 */
export function staffRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const team = "/admin/orgs/:orgId/seasons/:seasonId/teams/:teamId/staff";

  // Role definitions are public product data: any signed-in adult may read them (profile gate only).
  app.get("/roles", async (c) => c.json({ roles: await asCaller(deps.sql, c, listRoles) }));

  app.get("/admin/orgs/:orgId/staff", async (c) => {
    const { orgId } = parseWith(OrgIdParams, c.req.param());
    const { seasonId } = parseWith(StaffQuery, c.req.query());
    return c.json(
      await asCaller(deps.sql, c, async (tx) => {
        await requirePermission(tx, orgId, "staff.read");
        return staffPage(tx, orgId, await orgToday(tx, orgId), seasonId);
      }),
    );
  });

  app.get("/admin/orgs/:orgId/people/:adultId", async (c) => {
    const { orgId, adultId } = parseWith(PersonParams, c.req.param());
    const person = await asCaller(deps.sql, c, async (tx) => {
      await requirePermission(tx, orgId, "staff.read");
      return staffMember(tx, orgId, adultId, await orgToday(tx, orgId));
    });
    if (!person) throw ApiProblem.of("gone");
    return c.json(person);
  });

  app.post(team, async (c) => {
    const { orgId, seasonId, teamId } = parseWith(TeamParams, c.req.param());
    const body = await parseJson(c, StaffAssignRequest);
    const out = await withConflict(
      deps,
      c,
      { orgId, seasonId },
      { kind: "staff", teamId, assignmentId: body.id },
      async (tx) => {
        await requirePermission(tx, orgId, "staff.manage");
        await requireSeasonInOrg(tx, orgId, seasonId);
        await requireTeamInSeason(tx, orgId, seasonId, teamId);
        const { replayed } = await assignStaff(tx, orgId, teamId, body);
        return { replayed, detail: await seasonDetailOrGone(tx, orgId, seasonId, linksOf(deps)) };
      },
    );
    deps.kickDispatcher();
    return c.json(out.detail, out.replayed ? 200 : 201);
  });

  app.post(`${team}/:assignmentId/position`, async (c) => {
    const { orgId, seasonId, teamId, assignmentId } = parseWith(
      StaffAssignmentParams,
      c.req.param(),
    );
    const body = await parseJson(c, StaffPositionRequest);
    const detail = await withConflict(
      deps,
      c,
      { orgId, seasonId },
      { kind: "staff", teamId, assignmentId },
      async (tx) => {
        await requirePermission(tx, orgId, "staff.manage");
        await requireSeasonInOrg(tx, orgId, seasonId);
        await requireTeamInSeason(tx, orgId, seasonId, teamId);
        await requireAssignmentOnTeam(tx, orgId, teamId, assignmentId);
        await setStaffPosition(tx, orgId, assignmentId, body);
        return seasonDetailOrGone(tx, orgId, seasonId, linksOf(deps));
      },
    );
    deps.kickDispatcher();
    return c.json(detail);
  });

  app.post(`${team}/:assignmentId/remove`, async (c) => {
    const { orgId, seasonId, teamId, assignmentId } = parseWith(
      StaffAssignmentParams,
      c.req.param(),
    );
    const { expectedVersion } = await parseJson(c, VersionRequest);
    const detail = await withConflict(
      deps,
      c,
      { orgId, seasonId },
      { kind: "staff", teamId, assignmentId },
      async (tx) => {
        await requirePermission(tx, orgId, "staff.manage");
        await requireSeasonInOrg(tx, orgId, seasonId);
        await requireTeamInSeason(tx, orgId, seasonId, teamId);
        await requireAssignmentOnTeam(tx, orgId, teamId, assignmentId);
        await unassignStaff(tx, orgId, assignmentId, expectedVersion);
        return seasonDetailOrGone(tx, orgId, seasonId, linksOf(deps));
      },
    );
    deps.kickDispatcher();
    return c.json(detail);
  });

  // 007 (plan Q3): this is now "Remove as": it ends ONE role membership, and its assignments, and nothing else.
  // No season in the path, so a stale list of teams is `409 edit_conflict` with who and when (ADR 0014); the app
  // refetches the person.
  app.post("/admin/orgs/:orgId/memberships/:membershipId/remove-from-staff", async (c) => {
    const { orgId, membershipId } = parseWith(MembershipParams, c.req.param());
    const { expectedAssignmentIds } = await parseJson(c, RemoveFromStaffRequest);
    await withPersonConflict(deps, c, { orgId, adultId: null, membershipId }, async (tx) => {
      await requirePermission(tx, orgId, "staff.manage");
      await removeFromStaff(tx, orgId, membershipId, expectedAssignmentIds);
    });
    deps.kickDispatcher();
    return c.body(null, 204);
  });

  // 007: "Remove from staff" over every non-admin role of the person, in one entry and one notice. 410 when there
  // is none left (SM023), 409 when the roles or teams differ from what the admin saw (SM022).
  app.post("/admin/orgs/:orgId/people/:adultId/remove-from-staff", async (c) => {
    const { orgId, adultId } = parseWith(PersonParams, c.req.param());
    const body = await parseJson(c, RemovePersonFromStaffRequest);
    await withPersonConflict(deps, c, { orgId, adultId }, async (tx) => {
      await requirePermission(tx, orgId, "staff.manage");
      await removePersonFromStaff(tx, orgId, adultId, body);
    });
    deps.kickDispatcher();
    return c.body(null, 204);
  });

  return app;
}
