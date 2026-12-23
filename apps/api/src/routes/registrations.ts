import { randomBytes } from "node:crypto";
import {
  ChildIdParams,
  ChildRegistrationParams,
  OpenRegistrationRequest,
  PlaceRegistrationRequest,
  RegisterRequest,
  RegistrationCloseDateRequest,
  RegistrationLinkLookupRequest,
  RegistrationParams,
  SeasonParams,
  SetTeamRequest,
  VersionRequest,
  WindowVersionRequest,
} from "@sm/contracts";
import { Hono } from "hono";
import type { AppEnv } from "../context.js";
import { asCaller } from "../db/as-user.js";
import { requirePermission } from "../db/queries/authz.js";
import {
  closeRegistration,
  getRegistrationDetail,
  listChildRegistrations,
  listSeasonRegistrations,
  lookupRegistrationLink,
  openRegistration,
  placeRegistration,
  registerChild,
  registrationPowers,
  removeRegistration,
  requireChildsRegistration,
  requireMyChild,
  setRegistrationCloseDate,
  setRegistrationTeam,
  withdrawRegistration,
} from "../db/queries/registrations.js";
import { teamRef } from "../db/queries/rosters.js";
import { requireSeasonInOrg, seasonDetailOrGone } from "../db/queries/seasons.js";
import { myWaitlist } from "../db/queries/waitlist.js";
import { myEndedSignedSignUps } from "../db/queries/waivers.js";
import type { AppDeps } from "../deps.js";
import { linksOf } from "../links/config.js";
import { parseJson, parseWith } from "../middleware/errors.js";
import { INVITE_LOOKUP_RULES, REGISTER_RULES, rateLimit } from "../middleware/rate-limit.js";
import { withConflict, withRegistrationConflict, withRosterConflict } from "./withConflict.js";

/**
 * contracts/api.md (009). Guardian routes run as the caller and the database decides who may (a child that is not mine
 * is 404). Admin routes open one transaction with the permission gate (`registrations.read` for GETs, `.manage` for
 * writes: not held in the path org -> 404, no fresh check -> 403), then the season in the path (not in this org ->
 * 410), then the command, which repeats the gate. Notices are queued by the commands; the dispatcher is kicked after.
 */
export function registrationRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const lookupLimit = rateLimit(deps.limiter, "registration-lookup", INVITE_LOOKUP_RULES);
  const registerLimit = rateLimit(deps.limiter, "register", REGISTER_RULES);
  const links = linksOf(deps);

  // --- Guardian side -------------------------------------------------------------------------------------------

  app.post("/registration-links/lookup", lookupLimit, async (c) => {
    const { code } = await parseJson(c, RegistrationLinkLookupRequest);
    return c.json(
      await asCaller(deps.sql, c, (tx) => lookupRegistrationLink(tx, code, deps.payments !== null)),
    );
  });

  app.post("/registrations", registerLimit, async (c) => {
    const body = await parseJson(c, RegisterRequest);
    const out = await asCaller(deps.sql, c, (tx) => registerChild(tx, body));
    deps.kickDispatcher();
    return c.json(
      { registrationId: out.registrationId, childId: body.childId },
      out.replayed ? 200 : 201,
    );
  });

  app.get("/children/:childId/registrations", async (c) => {
    const { childId } = parseWith(ChildIdParams, c.req.param());
    return c.json(
      await asCaller(deps.sql, c, async (tx) => ({
        items: await listChildRegistrations(tx, childId, deps.payments !== null),
        endedSigned: await myEndedSignedSignUps(tx, childId),
        waitlist: await myWaitlist(tx, childId),
      })),
    );
  });

  app.post("/children/:childId/registrations/:registrationId/withdraw", async (c) => {
    const { childId, registrationId } = parseWith(ChildRegistrationParams, c.req.param());
    await asCaller(deps.sql, c, async (tx) => {
      await requireMyChild(tx, childId);
      await requireChildsRegistration(tx, childId, registrationId);
      await withdrawRegistration(tx, registrationId);
    });
    deps.kickDispatcher();
    return c.body(null, 204);
  });

  // --- Admin side: the window ----------------------------------------------------------------------------------

  const base = "/admin/orgs/:orgId/seasons/:seasonId";

  app.post(`${base}/registration/open`, async (c) => {
    const { orgId, seasonId } = parseWith(SeasonParams, c.req.param());
    const body = await parseJson(c, OpenRegistrationRequest);
    // Generated here for the first open; a later open passes a fresh one the database ignores.
    const code = randomBytes(16).toString("base64url");
    const detail = await withConflict(
      deps,
      c,
      { orgId, seasonId },
      { kind: "registration_window" },
      async (tx) => {
        await requirePermission(tx, orgId, "registrations.manage");
        await requireSeasonInOrg(tx, orgId, seasonId);
        await openRegistration(tx, orgId, seasonId, body.expectedVersion, body.closeDate, code);
        return seasonDetailOrGone(tx, orgId, seasonId, links);
      },
    );
    return c.json(detail);
  });

  app.post(`${base}/registration/close`, async (c) => {
    const { orgId, seasonId } = parseWith(SeasonParams, c.req.param());
    const body = await parseJson(c, WindowVersionRequest);
    const detail = await withConflict(
      deps,
      c,
      { orgId, seasonId },
      { kind: "registration_window" },
      async (tx) => {
        await requirePermission(tx, orgId, "registrations.manage");
        await requireSeasonInOrg(tx, orgId, seasonId);
        await closeRegistration(tx, orgId, seasonId, body.expectedVersion);
        return seasonDetailOrGone(tx, orgId, seasonId, links);
      },
    );
    return c.json(detail);
  });

  app.post(`${base}/registration/close-date`, async (c) => {
    const { orgId, seasonId } = parseWith(SeasonParams, c.req.param());
    const body = await parseJson(c, RegistrationCloseDateRequest);
    const detail = await withConflict(
      deps,
      c,
      { orgId, seasonId },
      { kind: "registration_window" },
      async (tx) => {
        await requirePermission(tx, orgId, "registrations.manage");
        await requireSeasonInOrg(tx, orgId, seasonId);
        await setRegistrationCloseDate(tx, orgId, seasonId, body.expectedVersion, body.closeDate);
        return seasonDetailOrGone(tx, orgId, seasonId, links);
      },
    );
    return c.json(detail);
  });

  // --- Admin side: the registrations ---------------------------------------------------------------------------

  app.get(`${base}/registrations`, async (c) => {
    const { orgId, seasonId } = parseWith(SeasonParams, c.req.param());
    return c.json(
      await asCaller(deps.sql, c, async (tx) => {
        await requirePermission(tx, orgId, "registrations.read");
        await requireSeasonInOrg(tx, orgId, seasonId);
        return listSeasonRegistrations(tx, orgId, seasonId);
      }),
    );
  });

  app.get(`${base}/registrations/:registrationId`, async (c) => {
    const { orgId, seasonId, registrationId } = parseWith(RegistrationParams, c.req.param());
    return c.json(
      await asCaller(deps.sql, c, async (tx) => {
        await requirePermission(tx, orgId, "registrations.read");
        await requireSeasonInOrg(tx, orgId, seasonId);
        const powers = await registrationPowers(tx, orgId);
        return getRegistrationDetail(tx, orgId, seasonId, registrationId, powers);
      }),
    );
  });

  app.post(`${base}/registrations/:registrationId/division`, async (c) => {
    const { orgId, seasonId, registrationId } = parseWith(RegistrationParams, c.req.param());
    const body = await parseJson(c, PlaceRegistrationRequest);
    const detail = await withRegistrationConflict(
      deps,
      c,
      { orgId, registrationId },
      async (tx) => {
        await requirePermission(tx, orgId, "registrations.manage");
        await requireSeasonInOrg(tx, orgId, seasonId);
        await placeRegistration(
          tx,
          orgId,
          registrationId,
          body.expectedVersion,
          body.divisionId,
          body.overLimit ?? false,
        );
        const powers = await registrationPowers(tx, orgId);
        return getRegistrationDetail(tx, orgId, seasonId, registrationId, powers);
      },
    );
    deps.kickDispatcher();
    return c.json(detail);
  });

  // 010: put on a team, move to another, or take off (teamId null). Version first; the response names the team.
  app.post(`${base}/registrations/:registrationId/team`, async (c) => {
    const { orgId, seasonId, registrationId } = parseWith(RegistrationParams, c.req.param());
    const body = await parseJson(c, SetTeamRequest);
    // withRosterConflict, not 009's: a stale version on a registration that has ended meanwhile is still a 409
    // (version first), where 009's place/remove answer 410.
    const out = await withRosterConflict(deps, c, { orgId }, async (tx) => {
      await requirePermission(tx, orgId, "rosters.manage");
      await requireSeasonInOrg(tx, orgId, seasonId);
      const version = await setRegistrationTeam(
        tx,
        orgId,
        seasonId,
        registrationId,
        body.expectedVersion,
        body.teamId,
      );
      return { version, team: await teamRef(tx, orgId, body.teamId) };
    });
    deps.kickDispatcher();
    return c.json(out);
  });

  app.post(`${base}/registrations/:registrationId/remove`, async (c) => {
    const { orgId, seasonId, registrationId } = parseWith(RegistrationParams, c.req.param());
    const { expectedVersion } = await parseJson(c, VersionRequest);
    await withRegistrationConflict(deps, c, { orgId, registrationId }, async (tx) => {
      await requirePermission(tx, orgId, "registrations.manage");
      await requireSeasonInOrg(tx, orgId, seasonId);
      await removeRegistration(tx, orgId, seasonId, registrationId, expectedVersion);
    });
    deps.kickDispatcher();
    return c.body(null, 204);
  });

  return app;
}
