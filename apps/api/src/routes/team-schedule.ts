import {
  AddEventsRequest,
  CancelEventRequest,
  ChangeEventRequest,
  CoachEventParams,
  CoachTeamParams,
  DeleteEventRequest,
  PreviewPracticesRequest,
  TeamScheduleQuery,
} from "@sm/contracts";
import { Hono } from "hono";
import type { AppEnv } from "../context.js";
import { asCaller } from "../db/as-user.js";
import type { Tx } from "../db/pool.js";
import {
  addEvents,
  cancelEvent,
  changeEvent,
  coachTeamOrg,
  coachTeamSchedule,
  deleteEvent,
  eventDetail,
  eventForm,
  holdsPracticesOn,
  previewPractices,
  requireReadableEventOnTeam,
} from "../db/queries/schedules.js";
import type { AppDeps } from "../deps.js";
import { ApiProblem, parseJson, parseWith } from "../middleware/errors.js";
import { withEventConflict } from "./withConflict.js";

/**
 * contracts/api.md (011) "Coach". Profile gate only; the org id comes from `my_team_ids_with` (an ex-coach holds no
 * team: 404) and then `team_schedule_header`. Commands run with `p_as = 'coach'`, which decides the rest in the database: assistants, other teams and
 * games are all `404`, before the version is looked at.
 */
export function teamScheduleRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  /** The preview and the form are for the head coach only; the same 404 as an unknown team otherwise. */
  const requirePractices = async (tx: Tx, teamId: string): Promise<string> => {
    const orgId = await coachTeamOrg(tx, teamId);
    if (!(await holdsPracticesOn(tx, teamId))) throw ApiProblem.of("not_found");
    return orgId;
  };

  app.get("/teams/:teamId/schedule", async (c) => {
    const { teamId } = parseWith(CoachTeamParams, c.req.param());
    const q = parseWith(TeamScheduleQuery, c.req.query());
    return c.json(
      await asCaller(deps.sql, c, (tx) => coachTeamSchedule(tx, teamId, q.past === "true")),
    );
  });

  app.get("/teams/:teamId/event-form", async (c) => {
    const { teamId } = parseWith(CoachTeamParams, c.req.param());
    return c.json(
      await asCaller(deps.sql, c, async (tx) => {
        const orgId = await requirePractices(tx, teamId);
        return eventForm(tx, orgId, teamId, "coach"); // role-literal-ok: schedule actor path, not a role key
      }),
    );
  });

  app.post("/teams/:teamId/events/preview", async (c) => {
    const { teamId } = parseWith(CoachTeamParams, c.req.param());
    const rule = await parseJson(c, PreviewPracticesRequest);
    return c.json(
      await asCaller(deps.sql, c, async (tx) => {
        const orgId = await requirePractices(tx, teamId);
        return previewPractices(tx, orgId, teamId, rule);
      }),
    );
  });

  app.post("/teams/:teamId/events", async (c) => {
    const { teamId } = parseWith(CoachTeamParams, c.req.param());
    const body = await parseJson(c, AddEventsRequest);
    const out = await asCaller(deps.sql, c, async (tx) => {
      const orgId = await requirePractices(tx, teamId);
      // A coach sets practices only: a game is the same 404 as no permission (contracts "Coach").
      if (body.kind === "game") throw ApiProblem.of("not_found");
      return addEvents(tx, orgId, teamId, "coach", body); // role-literal-ok: schedule actor path, not a role key
    });
    deps.kickDispatcher();
    return c.json(out, out.replayed ? 200 : 201);
  });

  app.get("/teams/:teamId/events/:eventId", async (c) => {
    const { teamId, eventId } = parseWith(CoachEventParams, c.req.param());
    return c.json(
      await asCaller(deps.sql, c, async (tx) => {
        await coachTeamOrg(tx, teamId);
        return eventDetail(tx, teamId, eventId, { as: "coach" }); // role-literal-ok: schedule actor path, not a role key
      }),
    );
  });

  app.patch("/teams/:teamId/events/:eventId", async (c) => {
    const { teamId, eventId } = parseWith(CoachEventParams, c.req.param());
    const body = await parseJson(c, ChangeEventRequest);
    const out = await withEventConflict(deps, c, { eventId }, async (tx) => {
      const orgId = await coachTeamOrg(tx, teamId);
      await requireReadableEventOnTeam(tx, teamId, eventId);
      return changeEvent(tx, orgId, eventId, "coach", body); // role-literal-ok: schedule actor path, not a role key
    });
    deps.kickDispatcher();
    return c.json(out);
  });

  app.post("/teams/:teamId/events/:eventId/cancel", async (c) => {
    const { teamId, eventId } = parseWith(CoachEventParams, c.req.param());
    const body = await parseJson(c, CancelEventRequest);
    const out = await withEventConflict(deps, c, { eventId }, async (tx) => {
      const orgId = await coachTeamOrg(tx, teamId);
      await requireReadableEventOnTeam(tx, teamId, eventId);
      return cancelEvent(tx, orgId, eventId, "coach", body); // role-literal-ok: schedule actor path, not a role key
    });
    deps.kickDispatcher();
    return c.json(out);
  });

  app.post("/teams/:teamId/events/:eventId/delete", async (c) => {
    const { teamId, eventId } = parseWith(CoachEventParams, c.req.param());
    const body = await parseJson(c, DeleteEventRequest);
    await withEventConflict(deps, c, { eventId }, async (tx) => {
      const orgId = await coachTeamOrg(tx, teamId);
      await requireReadableEventOnTeam(tx, teamId, eventId);
      await deleteEvent(tx, orgId, eventId, "coach", body.expectedVersion); // role-literal-ok: schedule actor path, not a role key
    });
    deps.kickDispatcher();
    return c.body(null, 204);
  });

  return app;
}
