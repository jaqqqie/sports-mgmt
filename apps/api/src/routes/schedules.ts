import {
  AddEventsRequest,
  AdminEventParams,
  AdminTeamParams,
  CancelEventRequest,
  ChangeEventRequest,
  DeleteEventRequest,
  PreviewPracticesRequest,
  SeasonParams,
  SeasonScheduleQuery,
  TeamScheduleQuery,
} from "@sm/contracts";
import { Hono } from "hono";
import type { AppEnv } from "../context.js";
import { asCaller } from "../db/as-user.js";
import { canUse, requirePermission } from "../db/queries/authz.js";
import {
  addEvents,
  cancelEvent,
  changeEvent,
  decodeSeasonCursor,
  deleteEvent,
  eventDetail,
  eventForm,
  previewPractices,
  requireEventOnTeam,
  seasonSchedule,
  seasonScheduleSummary,
  teamSchedule,
} from "../db/queries/schedules.js";
import { requireSeasonInOrg } from "../db/queries/seasons.js";
import { requireTeamInSeason } from "../db/queries/teams.js";
import type { AppDeps } from "../deps.js";
import { parseJson, parseWith } from "../middleware/errors.js";
import { withEventConflict } from "./withConflict.js";

/**
 * contracts/api.md (011) "Admin". The gate first (`schedules.read` for reads, `schedules.manage` for writes and the form
 * reads: not held -> 404, no fresh second step -> 403), then the ids in the path (410), then the command, which repeats
 * the gate and decides every rule under its locks (`p_as = 'org'`). The dispatcher is kicked after a write: the notices
 * are queued.
 */
export function scheduleRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const base = "/admin/orgs/:orgId/seasons/:seasonId";

  app.get(`${base}/schedule/summary`, async (c) => {
    const { orgId, seasonId } = parseWith(SeasonParams, c.req.param());
    return c.json(
      await asCaller(deps.sql, c, async (tx) => {
        await requirePermission(tx, orgId, "schedules.read");
        await requireSeasonInOrg(tx, orgId, seasonId);
        return seasonScheduleSummary(tx, orgId, seasonId);
      }),
    );
  });

  app.get(`${base}/schedule`, async (c) => {
    const { orgId, seasonId } = parseWith(SeasonParams, c.req.param());
    const q = parseWith(SeasonScheduleQuery, c.req.query());
    const cursor = decodeSeasonCursor(q.cursor);
    return c.json(
      await asCaller(deps.sql, c, async (tx) => {
        await requirePermission(tx, orgId, "schedules.read");
        await requireSeasonInOrg(tx, orgId, seasonId);
        return seasonSchedule(tx, orgId, seasonId, {
          ...(q.divisionId ? { divisionId: q.divisionId } : {}),
          ...(q.teamId ? { teamId: q.teamId } : {}),
          past: q.past === "true",
          cursor,
        });
      }),
    );
  });

  app.get(`${base}/teams/:teamId/schedule`, async (c) => {
    const { orgId, seasonId, teamId } = parseWith(AdminTeamParams, c.req.param());
    const q = parseWith(TeamScheduleQuery, c.req.query());
    return c.json(
      await asCaller(deps.sql, c, async (tx) => {
        await requirePermission(tx, orgId, "schedules.read");
        await requireSeasonInOrg(tx, orgId, seasonId);
        await requireTeamInSeason(tx, orgId, seasonId, teamId);
        const manage = await canUse(tx, orgId, "schedules.manage");
        return teamSchedule(tx, teamId, q.past === "true", { manage });
      }),
    );
  });

  app.get(`${base}/teams/:teamId/event-form`, async (c) => {
    const { orgId, seasonId, teamId } = parseWith(AdminTeamParams, c.req.param());
    return c.json(
      await asCaller(deps.sql, c, async (tx) => {
        await requirePermission(tx, orgId, "schedules.manage");
        await requireSeasonInOrg(tx, orgId, seasonId);
        await requireTeamInSeason(tx, orgId, seasonId, teamId);
        return eventForm(tx, orgId, teamId, "org");
      }),
    );
  });

  app.post(`${base}/teams/:teamId/events/preview`, async (c) => {
    const { orgId, seasonId, teamId } = parseWith(AdminTeamParams, c.req.param());
    const rule = await parseJson(c, PreviewPracticesRequest);
    return c.json(
      await asCaller(deps.sql, c, async (tx) => {
        await requirePermission(tx, orgId, "schedules.manage");
        await requireSeasonInOrg(tx, orgId, seasonId);
        await requireTeamInSeason(tx, orgId, seasonId, teamId);
        return previewPractices(tx, orgId, teamId, rule);
      }),
    );
  });

  app.post(`${base}/teams/:teamId/events`, async (c) => {
    const { orgId, seasonId, teamId } = parseWith(AdminTeamParams, c.req.param());
    const body = await parseJson(c, AddEventsRequest);
    const out = await asCaller(deps.sql, c, async (tx) => {
      await requirePermission(tx, orgId, "schedules.manage");
      await requireSeasonInOrg(tx, orgId, seasonId);
      await requireTeamInSeason(tx, orgId, seasonId, teamId);
      return addEvents(tx, orgId, teamId, "org", body);
    });
    deps.kickDispatcher();
    return c.json(out, out.replayed ? 200 : 201);
  });

  app.get(`${base}/teams/:teamId/events/:eventId`, async (c) => {
    const { orgId, seasonId, teamId, eventId } = parseWith(AdminEventParams, c.req.param());
    return c.json(
      await asCaller(deps.sql, c, async (tx) => {
        await requirePermission(tx, orgId, "schedules.read");
        await requireSeasonInOrg(tx, orgId, seasonId);
        await requireTeamInSeason(tx, orgId, seasonId, teamId);
        await requireEventOnTeam(tx, teamId, eventId);
        return eventDetail(tx, teamId, eventId, { as: "org" });
      }),
    );
  });

  app.patch(`${base}/teams/:teamId/events/:eventId`, async (c) => {
    const { orgId, seasonId, teamId, eventId } = parseWith(AdminEventParams, c.req.param());
    const body = await parseJson(c, ChangeEventRequest);
    const out = await withEventConflict(deps, c, { eventId }, async (tx) => {
      await requirePermission(tx, orgId, "schedules.manage");
      await requireSeasonInOrg(tx, orgId, seasonId);
      await requireTeamInSeason(tx, orgId, seasonId, teamId);
      await requireEventOnTeam(tx, teamId, eventId);
      return changeEvent(tx, orgId, eventId, "org", body);
    });
    deps.kickDispatcher();
    return c.json(out);
  });

  app.post(`${base}/teams/:teamId/events/:eventId/cancel`, async (c) => {
    const { orgId, seasonId, teamId, eventId } = parseWith(AdminEventParams, c.req.param());
    const body = await parseJson(c, CancelEventRequest);
    const out = await withEventConflict(deps, c, { eventId }, async (tx) => {
      await requirePermission(tx, orgId, "schedules.manage");
      await requireSeasonInOrg(tx, orgId, seasonId);
      await requireTeamInSeason(tx, orgId, seasonId, teamId);
      await requireEventOnTeam(tx, teamId, eventId);
      return cancelEvent(tx, orgId, eventId, "org", body);
    });
    deps.kickDispatcher();
    return c.json(out);
  });

  app.post(`${base}/teams/:teamId/events/:eventId/delete`, async (c) => {
    const { orgId, seasonId, teamId, eventId } = parseWith(AdminEventParams, c.req.param());
    const body = await parseJson(c, DeleteEventRequest);
    await withEventConflict(deps, c, { eventId }, async (tx) => {
      await requirePermission(tx, orgId, "schedules.manage");
      await requireSeasonInOrg(tx, orgId, seasonId);
      await requireTeamInSeason(tx, orgId, seasonId, teamId);
      await requireEventOnTeam(tx, teamId, eventId);
      await deleteEvent(tx, orgId, eventId, "org", body.expectedVersion);
    });
    deps.kickDispatcher();
    return c.body(null, 204);
  });

  return app;
}
